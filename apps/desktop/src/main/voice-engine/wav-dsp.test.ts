import { describe, expect, it } from 'vitest';
import { applySpeedAndPitchWav, encodeMono16Wav, measureWavDurationMs } from './wav-dsp';

function makeTestWav(durationSec = 2, sampleRate = 16000): Buffer {
  const count = Math.round(durationSec * sampleRate);
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    samples[i] = Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 0.4;
  }
  return encodeMono16Wav(samples, sampleRate);
}

describe('M2 applySpeedAndPitchWav relative speed range', () => {
  it('supports 0.5x relative slowdown when allowRelativeRange is true (candidate 1.4 -> target 0.7)', () => {
    const input = makeTestWav(2, 16000);
    const inputMs = measureWavDurationMs(input);
    const relativeOut = applySpeedAndPitchWav(input, {
      speedRatio: 0.7 / 1.4,
      pitchShiftSemitones: 0,
      allowRelativeRange: true,
    });
    const clampedOut = applySpeedAndPitchWav(input, {
      speedRatio: 0.7 / 1.4,
      pitchShiftSemitones: 0,
    });
    const relativeMs = measureWavDurationMs(relativeOut);
    const clampedMs = measureWavDurationMs(clampedOut);

    // 0.5x speed doubles duration (~4000ms), whereas clamped 0.7x yields ~2857ms
    expect(relativeMs).toBeGreaterThan(3600);
    expect(relativeMs).toBeLessThan(4400);
    expect(clampedMs).toBeLessThan(3200);
    expect(relativeMs).toBeGreaterThan(inputMs * 1.7);
  });
});
