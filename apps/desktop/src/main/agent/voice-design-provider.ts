import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { estimateFundamentalFreqHz, parseWavPcmSamples } from './voiceprint-generator';
import { resolveFfmpegRuntime } from '../post-production/ffmpeg-runtime';
import { readVoiceResponse } from '../voice-engine/response-body';
import type { CloudVoiceDesignCredentials, VoiceDesignCandidate } from '../voice-engine/types';
import { applySpeedAndPitchWav, isValidRiffWave, measureWavDurationMs } from '../voice-engine/wav-dsp';
const execFileAsync = promisify(execFile);
function isPrivateOrRestrictedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}
export function validateCloudVoiceEndpoint(rawUrl: string): string {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new Error('云端音色设计端点地址格式无效。');
  }
  if (url.protocol !== 'https:') {
    throw new Error('云端音色设计端点地址必须使用 HTTPS 协议。');
  }
  if (url.username || url.password || url.hash) {
    throw new Error('云端音色设计端点地址不允许包含内嵌账号密码或片段标识。');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost')) {
    throw new Error('云端音色设计端点地址不允许指向本地环回或内网主机。');
  }
  const ipVer = isIP(host);
  if (ipVer === 4 && isPrivateOrRestrictedIpv4(host)) {
    throw new Error('云端音色设计端点地址不允许指向内网、环回或元数据 IP。');
  }
  if (ipVer === 6) {
    const mappedV4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(host)?.[1];
    if (
      host === '::1' ||
      host === '::' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab]/i.test(host) ||
      (mappedV4 !== undefined && isPrivateOrRestrictedIpv4(mappedV4))
    ) {
      throw new Error('云端音色设计端点地址不允许指向内网、环回或链路本地 IPv6。');
    }
  }
  return url.toString().replace(/\/+$/, '');
}
function extFromMimeOrMagic(bytes: Buffer, mimeType?: string | null): string {
  const lower = (mimeType ?? '').toLowerCase();
  if (lower.includes('mp3') || lower.includes('mpeg')) return '.mp3';
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return '.m4a';
  if (lower.includes('ogg')) return '.ogg';
  if (lower.includes('flac')) return '.flac';
  if (bytes.length >= 3 && bytes.toString('ascii', 0, 3) === 'ID3') return '.mp3';
  if (bytes.length >= 2 && bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0) return '.mp3';
  if (bytes.length >= 8 && bytes.toString('ascii', 4, 8) === 'ftyp') return '.m4a';
  return '.audio';
}
export async function convertAudioBufferToWavIfNeeded(
  bytes: Buffer,
  options: {
    readonly mimeType?: string | null;
    readonly userDataPath?: string | null;
    readonly signal?: AbortSignal;
  } = {},
): Promise<Buffer> {
  if (isValidRiffWave(bytes)) return bytes;
  const runtime = resolveFfmpegRuntime({
    ...(options.userDataPath !== undefined ? { userDataPath: options.userDataPath } : {}),
  });
  if (!runtime.found || !runtime.path) {
    return bytes;
  }
  const workDir = mkdtempSync(join(tmpdir(), 'hairuibo-voice-conv-'));
  const ext = extFromMimeOrMagic(bytes, options.mimeType);
  const inPath = join(workDir, `input${ext}`);
  const outPath = join(workDir, 'output.wav');
  try {
    writeFileSync(inPath, bytes);
    await execFileAsync(
      runtime.path,
      ['-y', '-i', inPath, '-ac', '1', '-ar', '24000', '-sample_fmt', 's16', outPath],
      {
        timeout: 20_000,
        windowsHide: true,
        ...(options.signal ? { signal: options.signal } : {}),
      },
    );
    const wav = readFileSync(outPath);
    return isValidRiffWave(wav) ? wav : bytes;
  } catch {
    return bytes;
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}
export function decodeEncodedAudioPayload(raw: string, encoding: 'hex' | 'base64'): Buffer {
  const cleaned = raw.trim();
  if (!cleaned) {
    throw new Error('音色设计接口未返回音频数据。');
  }
  // The provider contract selects the encoding; hexadecimal-looking base64
  // must never be guessed as hex. Validate hex before Buffer can truncate it.
  if (encoding === 'hex' && /^(?:[0-9a-f]{2})+$/i.test(cleaned)) {
    return Buffer.from(cleaned, 'hex');
  }
  const stripped = cleaned.replace(/^data:audio\/[a-z0-9.+-]+;base64,/i, '');
  return Buffer.from(stripped, 'base64');
}
function defaultCloudEndpoint(kind: CloudVoiceDesignCredentials['providerKind']): string {
  if (kind === 'elevenlabs_voice_design') {
    return 'https://api.elevenlabs.io/v1/text-to-voice/create-previews';
  }
  if (kind === 'openai_audio_cloud') {
    return 'https://api.openai.com/v1/audio/speech';
  }
  return 'https://api.minimaxi.com/v1/voice_design';
}
function measureWavF0AndDuration(
  wavBytes: Buffer,
  gender: 'male' | 'female',
): { readonly baseFreqHz: number; readonly durationMs: number } {
  const fallbackHz = gender === 'male' ? 122 : 208;
  if (!isValidRiffWave(wavBytes)) {
    return { baseFreqHz: fallbackHz, durationMs: 3000 };
  }
  const { samples, sampleRate } = parseWavPcmSamples(wavBytes, 15);
  return {
    baseFreqHz: estimateFundamentalFreqHz(samples, sampleRate, fallbackHz, gender),
    durationMs: measureWavDurationMs(wavBytes),
  };
}
const DESIGN_VARIANTS = [
  { tag: '自然贴合', append: '声音自然贴合人设，吐字清晰真实' },
  { tag: '低沉质感', append: '声线更沉稳厚重，略带呼吸颗粒与压迫感' },
  { tag: '清冷克制', append: '情绪克制有张力，咬字干净利落' },
] as const;
export async function designVoiceByCloudProvider(
  config: CloudVoiceDesignCredentials,
  params: {
    readonly designPrompt: string;
    readonly sampleText: string;
    readonly gender: 'male' | 'female';
    readonly ageGroup?: string;
    readonly speedRatio: number;
    readonly pitchShiftSemitones: number;
    readonly userDataPath?: string | null;
    readonly signal?: AbortSignal;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<readonly VoiceDesignCandidate[]> {
  if (!config.enabled) {
    throw new Error('云端角色音色设计引擎尚未启用。');
  }
  const apiKey = config.apiKey?.trim();
  if (!apiKey) {
    throw new Error('请先在「总设置 → API 管理 → 角色音色设计引擎」填写 API Key。');
  }
  const endpoint = validateCloudVoiceEndpoint(
    config.endpoint.trim() || defaultCloudEndpoint(config.providerKind),
  );
  const speedRatio = Math.max(0.7, Math.min(1.4, params.speedRatio));
  const pitchShiftSemitones = Math.max(-4, Math.min(4, params.pitchShiftSemitones));
  if (config.providerKind === 'minimax_voice_design') {
    const reqUrl = config.groupId?.trim()
      ? `${endpoint}${endpoint.includes('?') ? '&' : '?'}GroupId=${encodeURIComponent(config.groupId.trim())}`
      : endpoint;
    const out: VoiceDesignCandidate[] = [];
    for (let i = 0; i < DESIGN_VARIANTS.length; i += 1) {
      const variant = DESIGN_VARIANTS[i]!;
      const timeout = AbortSignal.timeout(45_000);
      const signal = params.signal ? AbortSignal.any([params.signal, timeout]) : timeout;
      const promptText = `${params.designPrompt}，${variant.append}`;
      const res = await fetchImpl(reqUrl, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          prompt: promptText,
          preview_text: params.sampleText,
          aigc_watermark: false,
        }),
        signal,
      });
      if (!res.ok) {
        const body = (await readVoiceResponse(res).catch(() => Buffer.alloc(0))).toString('utf8');
        throw new Error(`MiniMax Voice Design 请求失败 (HTTP ${res.status})${body ? `: ${body.slice(0, 140)}` : ''}`);
      }
      const json = JSON.parse((await readVoiceResponse(res)).toString('utf8')) as {
        readonly base_resp?: { readonly status_code?: number; readonly status_msg?: string };
        readonly trial_audio?: string;
        readonly voice_id?: string;
        readonly data?: { readonly trial_audio?: string; readonly voice_id?: string };
      };
      if (json.base_resp?.status_code && json.base_resp.status_code !== 0) {
        throw new Error(
          `MiniMax Voice Design 错误 (${json.base_resp.status_code}): ${json.base_resp.status_msg ?? '接口调用失败'}`,
        );
      }
      const trialRaw = json.trial_audio ?? json.data?.trial_audio;
      if (typeof trialRaw !== 'string' || !trialRaw) {
        throw new Error('MiniMax Voice Design 未返回 trial_audio 试听音频。');
      }
      const voiceId = json.voice_id ?? json.data?.voice_id;
      const decoded = decodeEncodedAudioPayload(trialRaw, 'hex');
      let wavBytes = await convertAudioBufferToWavIfNeeded(decoded, {
        mimeType: 'audio/mp3',
        userDataPath: params.userDataPath,
        signal: params.signal,
      });
      if (!isValidRiffWave(wavBytes)) {
        throw new Error('MiniMax 返回音频转换 WAV 失败，请检查内置或系统 FFmpeg 是否可用。');
      }
      wavBytes = applySpeedAndPitchWav(wavBytes, { speedRatio, pitchShiftSemitones });
      const { baseFreqHz, durationMs } = measureWavF0AndDuration(wavBytes, params.gender);
      out.push({
        candidateId: `cand-${String.fromCharCode(65 + i)}`,
        label: `候选 ${String.fromCharCode(65 + i)} · ${variant.tag}`,
        directionHint: variant.append,
        provider: 'minimax_voice_design',
        audioSource: 'minimax-voice-design',
        wavBytes,
        durationMs,
        baseFreqHz,
        speakerLabel: `MiniMax 捏声 (${variant.tag})`,
        ...(typeof voiceId === 'string' && voiceId.trim() ? { externalVoiceId: voiceId.trim() } : {}),
        isPlaceholder: false,
        speedRatio,
        pitchShiftSemitones,
        voiceGender: params.gender,
      });
    }
    return out;
  }
  if (config.providerKind === 'elevenlabs_voice_design') {
    const timeout = AbortSignal.timeout(45_000);
    const signal = params.signal ? AbortSignal.any([params.signal, timeout]) : timeout;
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        'xi-api-key': apiKey,
      },
      body: JSON.stringify({
        voice_description: params.designPrompt,
        text: params.sampleText,
      }),
      signal,
    });
    if (!res.ok) {
      throw new Error(`ElevenLabs Voice Design 请求失败 (HTTP ${res.status})`);
    }
    const json = JSON.parse((await readVoiceResponse(res)).toString('utf8')) as {
      readonly previews?: readonly {
        readonly audio_base_64?: string;
        readonly generated_voice_id?: string;
      }[];
    };
    const previews = (json.previews ?? []).slice(0, 3);
    if (previews.length === 0) {
      throw new Error('ElevenLabs 未返回可用的音色试听预览。');
    }
    const out: VoiceDesignCandidate[] = [];
    for (let i = 0; i < previews.length; i += 1) {
      const preview = previews[i]!;
      const b64 = preview.audio_base_64;
      if (!b64) continue;
      const decoded = decodeEncodedAudioPayload(b64, 'base64');
      let wavBytes = await convertAudioBufferToWavIfNeeded(decoded, {
        mimeType: 'audio/mp3',
        userDataPath: params.userDataPath,
        signal: params.signal,
      });
      if (!isValidRiffWave(wavBytes)) {
        throw new Error('ElevenLabs 返回音频转换 WAV 失败，请先安装 FFmpeg。');
      }
      wavBytes = applySpeedAndPitchWav(wavBytes, { speedRatio, pitchShiftSemitones });
      const { baseFreqHz, durationMs } = measureWavF0AndDuration(wavBytes, params.gender);
      const variant = DESIGN_VARIANTS[i] ?? DESIGN_VARIANTS[0]!;
      out.push({
        candidateId: `cand-${String.fromCharCode(65 + out.length)}`,
        label: `候选 ${String.fromCharCode(65 + out.length)} · ${variant.tag}`,
        directionHint: variant.append,
        provider: 'elevenlabs_voice_design',
        audioSource: 'elevenlabs-voice-design',
        wavBytes,
        durationMs,
        baseFreqHz,
        speakerLabel: `ElevenLabs 捏声 (${variant.tag})`,
        ...(preview.generated_voice_id ? { externalVoiceId: preview.generated_voice_id } : {}),
        isPlaceholder: false,
        speedRatio,
        pitchShiftSemitones,
        voiceGender: params.gender,
      });
    }
    if (out.length === 0) {
      throw new Error('ElevenLabs 未返回有效音频字节流。');
    }
    return out;
  }
  const voices = params.gender === 'male' ? ['onyx', 'echo', 'ash'] : ['nova', 'shimmer', 'coral'];
  const out: VoiceDesignCandidate[] = [];
  for (let i = 0; i < voices.length; i += 1) {
    const voice = voices[i]!;
    const variant = DESIGN_VARIANTS[i]!;
    const timeout = AbortSignal.timeout(45_000);
    const signal = params.signal ? AbortSignal.any([params.signal, timeout]) : timeout;
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: config.model?.trim() || 'gpt-4o-mini-tts',
        input: params.sampleText,
        voice,
        instructions: `${params.designPrompt}，${variant.append}`,
        response_format: 'wav',
        speed: speedRatio,
      }),
      signal,
    });
    if (!res.ok) {
      throw new Error(`OpenAI 音频捏声接口返回 HTTP ${res.status}`);
    }
    const raw = await readVoiceResponse(res);
    let wavBytes = await convertAudioBufferToWavIfNeeded(raw, {
      mimeType: res.headers.get('content-type'),
      userDataPath: params.userDataPath,
      signal: params.signal,
    });
    if (!isValidRiffWave(wavBytes)) {
      throw new Error('云端音频接口返回的不是有效 WAV 音频。');
    }
    wavBytes = applySpeedAndPitchWav(wavBytes, { pitchShiftSemitones });
    const { baseFreqHz, durationMs } = measureWavF0AndDuration(wavBytes, params.gender);
    out.push({
      candidateId: `cand-${String.fromCharCode(65 + i)}`,
      label: `候选 ${String.fromCharCode(65 + i)} · ${variant.tag}`,
      directionHint: variant.append,
      provider: 'openai_audio_cloud',
      audioSource: 'openai-audio-cloud',
      wavBytes,
      durationMs,
      baseFreqHz,
      speakerId: voice,
      speakerLabel: `OpenAI 语音 (${voice})`,
      externalVoiceId: voice,
      isPlaceholder: false,
      speedRatio,
      pitchShiftSemitones,
      voiceGender: params.gender,
    });
  }
  return out;
}
export async function testCloudVoiceDesignConnection(
  config: CloudVoiceDesignCredentials | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly ok: boolean; readonly message: string }> {
  if (!config || !config.apiKey?.trim()) {
    return { ok: false, message: '请先填写并保存云端音色设计引擎的 API Key。' };
  }
  try {
    const endpoint = validateCloudVoiceEndpoint(
      config.endpoint.trim() || defaultCloudEndpoint(config.providerKind),
    );
    const res = await fetchImpl(endpoint, {
      method: 'OPTIONS',
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null);
    await res?.body?.cancel().catch(() => undefined);
    if (!res) {
      return { ok: false, message: `无法连接到 ${endpoint}，请检查网络或代理设置。` };
    }
    return {
      ok: true,
      message: `云端音色设计端点可达（${new URL(endpoint).host}，HTTP ${res.status}）。`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : '云端音色设计接口连通性测试失败。',
    };
  }
}
