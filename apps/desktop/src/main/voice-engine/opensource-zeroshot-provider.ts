import { readVoiceResponse } from './response-body';
import type {
  DialogueSynthesisItem,
  OpenSourceVoiceConfig,
  VoiceDesignCandidate,
} from './types';
import { applySpeedAndPitchWav, isValidRiffWave, measureWavDurationMs } from './wav-dsp';
import { estimateFundamentalFreqHz, parseWavPcmSamples } from '../agent/voiceprint-generator';
function validateHttpServiceUrl(raw: string, label: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error(`${label}地址格式无效。`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${label}地址仅允许 http: 或 https: 协议。`);
  }
  if (url.username || url.password || url.hash) {
    throw new Error(`${label}地址不允许包含内嵌账号密码或片段标识。`);
  }
  return url.toString().replace(/\/+$/, '');
}
function normalizeBaseUrl(raw: string): string {
  const candidate = raw.trim() || 'http://127.0.0.1:9880';
  return validateHttpServiceUrl(candidate, '本地开源语音服务');
}
function engineLabel(config: OpenSourceVoiceConfig): string {
  if (config.engine === 'indextts') return 'IndexTTS 1.5';
  if (config.engine === 'f5tts') return 'F5-TTS';
  return 'CosyVoice 2';
}
function audioSourceForEngine(
  config: OpenSourceVoiceConfig,
): VoiceDesignCandidate['audioSource'] {
  if (config.engine === 'indextts') return 'indextts-local';
  if (config.engine === 'f5tts') return 'f5tts-local';
  return 'cosyvoice2-local';
}
async function readWavResponse(res: Response): Promise<Buffer> {
  if (!res.ok) {
    throw new Error(`本地开源语音接口返回 HTTP ${res.status}。`);
  }
  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  if (contentType.includes('application/json')) {
    const json = (JSON.parse((await readVoiceResponse(res)).toString('utf8'))) as { audio_base64?: string; audio?: string; data?: string };
    const b64 = json.audio_base64 ?? json.audio ?? json.data;
    if (typeof b64 === 'string' && b64.length > 0) {
      const buf = Buffer.from(b64, 'base64');
      if (isValidRiffWave(buf)) return buf;
    }
    throw new Error('本地开源语音 JSON 响应中未包含有效 WAV 数据。');
  }
  const buf = await readVoiceResponse(res);
  if (!isValidRiffWave(buf)) {
    throw new Error('本地开源语音服务返回的不是有效 WAV 文件。');
  }
  return buf;
}
async function synthesizeComfyVoice(
  config: OpenSourceVoiceConfig, item: DialogueSynthesisItem, signal: AbortSignal, fetchImpl: typeof fetch,
): Promise<Buffer> {
  const rawEndpoint = config.comfyEndpointUrl?.trim();
  if (!rawEndpoint) throw new Error('请配置 ComfyUI 语音端点。');
  const endpoint = validateHttpServiceUrl(rawEndpoint, 'ComfyUI 语音端点');
  const response = await fetchImpl(endpoint, {
    method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({
      text: item.text, instructions: [item.designPrompt, item.emotionInstruction].filter(Boolean).join('；'),
      gender: item.gender, speed: item.speedRatio ?? 1, seed: item.seed,
      reference_audio_base64: item.seedAudioBytes?.toString('base64'), reference_text: item.seedSampleText,
      response_format: 'wav',
    }),
  });
  return readWavResponse(response);
}
export async function designVoiceByOpenSourcePrompt(
  config: OpenSourceVoiceConfig,
  params: {
    readonly designPrompt: string;
    readonly sampleText: string;
    readonly gender: 'male' | 'female';
    readonly speedRatio: number;
    readonly pitchShiftSemitones: number;
    readonly signal?: AbortSignal;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<readonly VoiceDesignCandidate[]> {
  if (!config.enabled) {
    throw new Error('本地开源零样本语音引擎未启用。');
  }
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const name = engineLabel(config);
  const src = audioSourceForEngine(config);
  const directions = [
    { suffix: '自然本真', instructAppend: '自然克制、呼吸感真实', dSpeed: 0, dPitch: 0, seedOffset: 11 },
    { suffix: '磁性低沉', instructAppend: '声音略低沉带微颗粒感，富有叙事张力', dSpeed: -0.05, dPitch: -0.6, seedOffset: 29 },
    { suffix: '清亮干脆', instructAppend: '吐字清晰干脆，情绪更有穿透力', dSpeed: 0.05, dPitch: 0.6, seedOffset: 47 },
  ];
  const candidates: VoiceDesignCandidate[] = [];
  for (let i = 0; i < directions.length; i += 1) {
    const dir = directions[i]!;
    const speed = Math.max(0.7, Math.min(1.4, Number((params.speedRatio + dir.dSpeed).toFixed(2))));
    const pitch = Math.max(-4, Math.min(4, Number((params.pitchShiftSemitones + dir.dPitch).toFixed(1))));
    const instructText = `${params.designPrompt}；${dir.instructAppend}`;
    let wavBytes: Buffer;
    const timeout = AbortSignal.timeout(45_000);
    const signal = params.signal ? AbortSignal.any([params.signal, timeout]) : timeout;
    if (config.apiMode === 'comfyui') {
      wavBytes = await synthesizeComfyVoice(config, { text: params.sampleText, speakerName: name, gender: params.gender, designPrompt: instructText, speedRatio: speed, seed: 1000 + dir.seedOffset }, signal, fetchImpl);
    } else if (config.apiMode === 'openai_audio') {
      const res = await fetchImpl(`${baseUrl}/v1/audio/speech`, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.engine,
          input: params.sampleText,
          voice: params.gender === 'male' ? 'male' : 'female',
          instructions: instructText,
          response_format: 'wav',
          speed,
          seed: 1000 + dir.seedOffset,
        }),
        signal,
      });
      wavBytes = await readWavResponse(res);
    } else {
      const form = new FormData();
      form.append('tts_text', params.sampleText);
      form.append('instruct_text', instructText);
      form.append('speed', String(speed));
      form.append('seed', String(1000 + dir.seedOffset));
      let res = await fetchImpl(`${baseUrl}/inference_instruct2`, {
        method: 'POST',
        redirect: 'error',
        body: form,
        signal,
      });
      if (res.status === 404 || res.status === 405) {
        const fallbackForm = new FormData();
        fallbackForm.append('tts_text', params.sampleText);
        fallbackForm.append('instruct_text', instructText);
        fallbackForm.append('speed', String(speed));
        fallbackForm.append('seed', String(1000 + dir.seedOffset));
        res = await fetchImpl(`${baseUrl}/inference_instruct`, {
          method: 'POST',
          redirect: 'error',
          body: fallbackForm,
          signal,
        });
      }
      wavBytes = await readWavResponse(res);
    }
    wavBytes = applySpeedAndPitchWav(wavBytes, { pitchShiftSemitones: pitch });
    const { samples, sampleRate } = parseWavPcmSamples(wavBytes, 15);
    const f0 = estimateFundamentalFreqHz(samples, sampleRate, params.gender === 'male' ? 122 : 208, params.gender);
    candidates.push({
      candidateId: `cand-${String.fromCharCode(65 + i)}`,
      label: `候选 ${String.fromCharCode(65 + i)} · ${dir.suffix}`,
      directionHint: dir.instructAppend,
      provider: config.engine === 'indextts' ? 'indextts_local' : 'cosyvoice2_local',
      audioSource: src,
      wavBytes,
      durationMs: measureWavDurationMs(wavBytes),
      baseFreqHz: f0,
      speakerLabel: `${name} 捏声 (${dir.suffix})`,
      designSeed: 1000 + dir.seedOffset,
      isPlaceholder: false,
      speedRatio: speed,
      pitchShiftSemitones: pitch,
      voiceGender: params.gender,
    });
  }
  return candidates;
}
export async function cloneAndSynthesizeOpenSource(
  config: OpenSourceVoiceConfig,
  item: DialogueSynthesisItem,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly wavBytes: Buffer; readonly speakerLabel: string }> {
  if (!config.enabled) {
    throw new Error('本地开源零样本语音引擎未启用。');
  }
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const name = engineLabel(config);
  const speed = Math.max(0.7, Math.min(1.4, item.speedRatio ?? 1.0));
  const pitch = Math.max(-4, Math.min(4, item.pitchShiftSemitones ?? 0));
  const timeout = AbortSignal.timeout(45_000);
  const signal = item.signal ? AbortSignal.any([item.signal, timeout]) : timeout;
  let wavBytes: Buffer;
  if (config.apiMode === 'comfyui') {
    wavBytes = await synthesizeComfyVoice(config, item, signal, fetchImpl);
  } else if (config.apiMode === 'openai_audio') {
    const res = await fetchImpl(`${baseUrl}/v1/audio/speech`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.engine,
        input: item.text,
        voice: item.gender,
        ...(item.emotionInstruction ? { instructions: item.emotionInstruction } : {}),
        ...(item.seedAudioBytes
          ? {
              reference_audio_base64: item.seedAudioBytes.toString('base64'),
              reference_text: item.seedSampleText ?? '',
            }
          : {}),
        response_format: 'wav',
        speed,
      }),
      signal,
    });
    wavBytes = await readWavResponse(res);
  } else if (item.seedAudioBytes) {
    const form = new FormData();
    form.append('tts_text', item.text);
    form.append('prompt_text', item.seedSampleText ?? '');
    if (item.emotionInstruction) {
      form.append('instruct_text', item.emotionInstruction);
    }
    form.append(
      'prompt_wav',
      new Blob([new Uint8Array(item.seedAudioBytes)], { type: 'audio/wav' }),
      'voice_seed.wav',
    );
    form.append('speed', String(speed));
    const endpoint = item.emotionInstruction
      ? `${baseUrl}/inference_instruct2`
      : `${baseUrl}/inference_zero_shot`;
    const res = await fetchImpl(endpoint, { method: 'POST', redirect: 'error', body: form, signal });
    wavBytes = await readWavResponse(res);
  } else {
    const form = new FormData();
    form.append('tts_text', item.text);
    form.append(
      'instruct_text',
      [item.designPrompt, item.emotionInstruction].filter(Boolean).join('；') || '自然真实人声',
    );
    form.append('speed', String(speed));
    const res = await fetchImpl(`${baseUrl}/inference_instruct`, {
      method: 'POST',
      redirect: 'error',
      body: form,
      signal,
    });
    wavBytes = await readWavResponse(res);
  }
  wavBytes = applySpeedAndPitchWav(wavBytes, { pitchShiftSemitones: pitch });
  return {
    wavBytes,
    speakerLabel: item.seedAudioBytes ? `${name} 零样本克隆` : `${name} 提示词演绎`,
  };
}
export async function testOpenSourceVoiceConnection(
  config: OpenSourceVoiceConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly ok: boolean; readonly message: string }> {
  try {
    const baseUrl = normalizeBaseUrl(config.baseUrl);
    const probeUrls = [`${baseUrl}/health`, `${baseUrl}/v1/models`, baseUrl];
    for (const url of probeUrls) {
      try {
        const res = await fetchImpl(url, {
          method: 'GET',
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        });
        await res.body?.cancel().catch(() => undefined);
        if (res.status < 500) {
          return {
            ok: true,
            message: `已连接本机 ${engineLabel(config)} 服务（${baseUrl}，HTTP ${res.status}）。`,
          };
        }
      } catch {
        // try next probe URL
      }
    }
    return {
      ok: false,
      message: `无法连接到 ${baseUrl}，请确认本机 ${engineLabel(config)} 服务已启动。`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : `连接 ${config.baseUrl.trim() || 'http://127.0.0.1:9880'} 失败。`,
    };
  }
}
