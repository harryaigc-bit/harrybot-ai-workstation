import { parseWavPcmSamples } from '../agent/voiceprint-generator';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function isValidRiffWave(buf: Uint8Array): boolean {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  return (
    b.length >= 44 &&
    b.toString('ascii', 0, 4) === 'RIFF' &&
    b.toString('ascii', 8, 12) === 'WAVE'
  );
}

export function encodeMono16Wav(samples: Float32Array, sampleRate: number): Buffer {
  const safeRate = Math.max(8000, Math.min(96000, Math.round(sampleRate)));
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = safeRate * blockAlign;
  const dataSize = samples.length * blockAlign;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(safeRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i += 1) {
    const s = clamp(samples[i] ?? 0, -1, 1);
    buffer.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return buffer;
}

export function measureWavDurationMs(wavBytes: Uint8Array): number {
  const buf = Buffer.from(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  if (!isValidRiffWave(buf)) {
    throw new Error('音频不是有效的 RIFF/WAVE 格式。');
  }
  let pos = 12;
  let byteRate = 0;
  let dataSize = 0;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === 'fmt ' && pos + 24 <= buf.length) {
      byteRate = buf.readUInt32LE(pos + 16);
    } else if (id === 'data') {
      dataSize = Math.min(size, Math.max(0, buf.length - (pos + 8)));
      break;
    }
    pos += 8 + size + (size % 2);
  }
  if (byteRate <= 0 || dataSize <= 0) {
    throw new Error('WAV 文件缺少有效的 fmt/data 块。');
  }
  return Math.max(100, Math.round((dataSize / byteRate) * 1000));
}

function resampleLinear(samples: Float32Array, factor: number): Float32Array {
  if (samples.length < 4 || Math.abs(factor - 1) < 0.002) return samples;
  const outLen = Math.max(256, Math.round(samples.length / factor));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const pos = i * factor;
    const i0 = Math.floor(pos);
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const frac = pos - i0;
    out[i] = (samples[i0] ?? 0) * (1 - frac) + (samples[i1] ?? 0) * frac;
  }
  return out;
}

/**
 * Overlap-add time stretch (WSOLA-lite) preserving pitch while changing tempo by `rate`.
 * rate > 1 speeds up (shorter duration); rate < 1 slows down (longer duration).
 */
function timeStretchOla(samples: Float32Array, sampleRate: number, rate: number): Float32Array {
  if (samples.length < 1024 || Math.abs(rate - 1) < 0.01) return samples;
  const winSize = Math.max(512, Math.min(2048, Math.round(sampleRate * 0.036)));
  const hopOut = Math.floor(winSize / 2);
  const hopIn = Math.max(64, Math.round(hopOut * rate));
  if (samples.length <= winSize) return samples;

  const estOutLen = Math.max(winSize, Math.ceil((samples.length - winSize) / hopIn) * hopOut + winSize);
  const out = new Float32Array(estOutLen);
  const weight = new Float32Array(estOutLen);

  const hann = new Float32Array(winSize);
  for (let i = 0; i < winSize; i += 1) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winSize - 1)));
  }

  let inPos = 0;
  let outPos = 0;
  while (inPos + winSize <= samples.length && outPos + winSize <= out.length) {
    for (let i = 0; i < winSize; i += 1) {
      const w = hann[i]!;
      out[outPos + i] = (out[outPos + i] ?? 0) + (samples[inPos + i] ?? 0) * w;
      weight[outPos + i] = (weight[outPos + i] ?? 0) + w;
    }
    inPos += hopIn;
    outPos += hopOut;
  }

  const finalLen = Math.min(out.length, Math.max(256, outPos + hopOut));
  const normalized = new Float32Array(finalLen);
  for (let i = 0; i < finalLen; i += 1) {
    const w = weight[i] ?? 0;
    normalized[i] = w > 1e-4 ? clamp((out[i] ?? 0) / w, -0.98, 0.98) : (out[i] ?? 0);
  }
  return normalized;
}

/**
 * Applies pitch shift (semitones) and speed scaling to a PCM WAV buffer cleanly without external binaries.
 */
export function applySpeedAndPitchWav(
  wavBytes: Buffer,
  options: { readonly speedRatio?: number; readonly pitchShiftSemitones?: number },
): Buffer {
  const speed = clamp(options.speedRatio ?? 1, 0.7, 1.4);
  const semis = clamp(options.pitchShiftSemitones ?? 0, -4, 4);
  if (Math.abs(speed - 1) < 0.01 && Math.abs(semis) < 0.05) {
    return wavBytes;
  }
  if (!isValidRiffWave(wavBytes)) return wavBytes;

  const { samples, sampleRate } = parseWavPcmSamples(wavBytes);
  if (samples.length < 512) return wavBytes;

  const pitchRatio = Math.pow(2, semis / 12);
  // Resample by pitchRatio shifts pitch by +semis and changes length by 1/pitchRatio.
  // Compensate duration with timeStretchOla so final tempo equals `speed`.
  let processed = samples;
  if (Math.abs(pitchRatio - 1) >= 0.005) {
    processed = resampleLinear(processed, pitchRatio);
  }
  const stretchRate = speed / pitchRatio;
  if (Math.abs(stretchRate - 1) >= 0.015) {
    processed = timeStretchOla(processed, sampleRate, stretchRate);
  }
  return encodeMono16Wav(processed, sampleRate);
}

/**
 * Trims leading/trailing silence, enforces clean edges with fade-in/out, caps duration, and
 * normalizes RMS loudness for reference voice cloning samples.
 */
export function trimSilenceAndNormalizeWav(
  wavBytes: Buffer,
  options: {
    readonly targetRms?: number;
    readonly silenceThreshold?: number;
    readonly padMs?: number;
    readonly maxDurationMs?: number;
  } = {},
): Buffer {
  if (!isValidRiffWave(wavBytes)) return wavBytes;
  const { samples, sampleRate } = parseWavPcmSamples(wavBytes, 30);
  if (samples.length < 256) return wavBytes;

  const targetRms = options.targetRms ?? 0.18;
  const silenceThreshold = options.silenceThreshold ?? 0.012;
  const padSamples = Math.max(0, Math.round(((options.padMs ?? 80) / 1000) * sampleRate));
  const maxSamples = Math.max(
    sampleRate,
    Math.round(((options.maxDurationMs ?? 15000) / 1000) * sampleRate),
  );

  let firstActive = -1;
  let lastActive = -1;
  for (let i = 0; i < samples.length; i += 1) {
    if (Math.abs(samples[i] ?? 0) >= silenceThreshold) {
      if (firstActive === -1) firstActive = i;
      lastActive = i;
    }
  }
  if (firstActive === -1 || lastActive <= firstActive) {
    return wavBytes;
  }

  const start = Math.max(0, firstActive - padSamples);
  const end = Math.min(samples.length, Math.min(lastActive + 1 + padSamples, start + maxSamples));
  if (end - start < 256) {
    return wavBytes;
  }

  const sliced = new Float32Array(end - start);
  let energySum = 0;
  let peak = 0;
  for (let i = 0; i < sliced.length; i += 1) {
    const val = samples[start + i] ?? 0;
    sliced[i] = val;
    energySum += val * val;
    const abs = Math.abs(val);
    if (abs > peak) peak = abs;
  }

  const rms = Math.sqrt(energySum / sliced.length);
  if (rms > 1e-5 && peak > 1e-5) {
    const gain = Math.min(targetRms / rms, 0.92 / peak, 8.0);
    if (Math.abs(gain - 1) > 0.03) {
      for (let i = 0; i < sliced.length; i += 1) {
        sliced[i] = clamp((sliced[i] ?? 0) * gain, -0.95, 0.95);
      }
    }
  }

  const fadeSamples = Math.min(Math.floor(sliced.length / 4), Math.round(0.012 * sampleRate));
  for (let i = 0; i < fadeSamples; i += 1) {
    const k = i / fadeSamples;
    sliced[i] = (sliced[i] ?? 0) * k;
    const tail = sliced.length - 1 - i;
    sliced[tail] = (sliced[tail] ?? 0) * k;
  }

  return encodeMono16Wav(sliced, sampleRate);
}
