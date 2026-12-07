import { describe, expect, it, vi } from 'vitest';
import {
  encodeMono16Wav,
  isValidRiffWave,
  measureWavDurationMs,
  applySpeedAndPitchWav,
  trimSilenceAndNormalizeWav,
} from './wav-dsp';
import { designVoiceByCloudProvider } from '../agent/voice-design-provider';
import { designVoiceByOpenSourcePrompt } from './opensource-zeroshot-provider';
import { mapChineseEmotionCue, selectVolcengineCandidates, synthesizeWithVolcengine } from './volcengine-voice-provider';
import { VoicePreviewCache, VoiceProviderRegistry } from './registry';
import type { VoiceEngineCredentials } from './types';

function makeSineWav(durationMs: number, freqHz = 220, sampleRate = 24000): Buffer {
  const count = Math.max(240, Math.round((durationMs / 1000) * sampleRate));
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    samples[i] = 0.45 * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return encodeMono16Wav(samples, sampleRate);
}

const DISABLED_CREDS: VoiceEngineCredentials = {
  preferredProvider: 'auto',
  volcengine: {
    enabled: false,
    appId: '',
    accessToken: null,
    cluster: 'volcano_tts',
    resourceId: 'volc.service_type.10029',
    endpoint: 'https://openspeech.bytedance.com/api/v1/tts',
  },
  openSource: {
    enabled: false,
    engine: 'cosyvoice2',
    baseUrl: '',
    apiMode: 'cosyvoice',
  },
  comfyEndpointUrl: null,
};

describe('Voice Engine drivers, DSP, and registry fallback', () => {
  it('encodes valid RIFF/WAVE and applies speed/pitch DSP deterministically', () => {
    const wav = makeSineWav(1000, 180);
    expect(isValidRiffWave(wav)).toBe(true);
    expect(measureWavDurationMs(wav)).toBe(1000);

    const faster = applySpeedAndPitchWav(wav, { speedRatio: 1.25, pitchShiftSemitones: 2 });
    expect(isValidRiffWave(faster)).toBe(true);
    expect(measureWavDurationMs(faster)).toBeLessThan(950);
  });

  it('maps Chinese emotion cues and ranks Volcengine candidates by design tags + gender', () => {
    expect(mapChineseEmotionCue('冷笑、压抑声音').emotion).toBe('cold');
    expect(mapChineseEmotionCue('哽咽落泪').emotion).toBe('sad');
    expect(mapChineseEmotionCue('怒吼警告').emotion).toBe('angry');

    const malePicked = selectVolcengineCandidates('低沉沧桑的深夜审讯声线', 'male');
    expect(malePicked).toHaveLength(3);
    expect(malePicked[0]?.voiceType).toContain('male');
    expect(malePicked[0]?.voiceType).toBe('zh_male_shenyeboke_moon_bigtts');

    const femalePicked = selectVolcengineCandidates('清冷御姐法医，语速克制', 'female');
    expect(femalePicked).toHaveLength(3);
    expect(femalePicked[0]?.voiceType).toBe('zh_female_gaolengyujie_moon_bigtts');
  });

  it('calls Volcengine Seed-TTS HTTP API and falls back to Kokoro if cloud fails', async () => {
    const sampleWav = makeSineWav(800, 210);
    const okFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 3000, data: sampleWav.toString('base64') }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const creds: VoiceEngineCredentials = {
      ...DISABLED_CREDS,
      preferredProvider: 'volcengine_seed_tts',
      volcengine: {
        enabled: true,
        appId: 'app-123',
        accessToken: 'tok-xyz',
        cluster: 'volcano_tts',
        resourceId: 'volc.service_type.10029',
        endpoint: 'https://openspeech.bytedance.com/api/v1/tts',
      },
    };

    const single = await synthesizeWithVolcengine(
      creds.volcengine,
      { text: '风停了。', speakerName: '沈砚', gender: 'male', emotionInstruction: '低沉' },
      okFetch as unknown as typeof fetch,
    );
    expect(isValidRiffWave(single.wavBytes)).toBe(true);
    expect(okFetch).toHaveBeenCalledTimes(1);

    const failFetch = vi.fn().mockRejectedValue(new Error('network timeout'));
    const registry = new VoiceProviderRegistry(creds, {
      ttsRoot: '',
      fetchImpl: failFetch as unknown as typeof fetch,
    });
    const fallbackRes = await registry.synthesizeDialogueLine({
      text: '风停了，我们该出发了。',
      speakerName: '沈砚',
      gender: 'male',
    });
    expect(fallbackRes.provider).toBe('kokoro_local');
    expect(isValidRiffWave(fallbackRes.wavBytes)).toBe(true);
  });

  it('stores and retrieves candidate previews in VoicePreviewCache', () => {
    const cache = new VoicePreviewCache();
    const wav = makeSineWav(600, 190);
    cache.put({
      previewToken: 'tok-1',
      projectId: 'proj-1',
      characterId: 'char-1',
      stateId: 'st-1',
      designPrompt: '沉稳',
      sampleLine: '你好',
      gender: 'female',
      candidates: [
        {
          candidateId: 'cand-A',
          label: '候选 A',
          directionHint: '主匹配',
          provider: 'kokoro_local',
          audioSource: 'formant-synth',
          wavBytes: wav,
          durationMs: 600,
          baseFreqHz: 190,
          speakerLabel: '女声 A',
          speedRatio: 1,
          pitchShiftSemitones: 0,
          voiceGender: 'female',
        },
      ],
    });

    const hit = cache.getCandidate('tok-1', 'cand-A', 'proj-1', 'char-1');
    expect(hit?.candidate.label).toBe('候选 A');
    expect(cache.getCandidate('tok-1', 'cand-A', 'other-proj', 'char-1')).toBeNull();
  });

  it('trims leading/trailing silence and normalizes RMS via trimSilenceAndNormalizeWav', () => {
    const sampleRate = 24000;
    const total = sampleRate * 2;
    const samples = new Float32Array(total);
    // 0..0.5s silence, 0.5..1.5s quiet 200Hz tone (0.04 amplitude), 1.5..2.0s silence
    for (let i = Math.round(sampleRate * 0.5); i < Math.round(sampleRate * 1.5); i += 1) {
      samples[i] = 0.04 * Math.sin((2 * Math.PI * 200 * i) / sampleRate);
    }
    const raw = encodeMono16Wav(samples, sampleRate);
    const trimmed = trimSilenceAndNormalizeWav(raw);
    expect(isValidRiffWave(trimmed)).toBe(true);
    const dur = measureWavDurationMs(trimmed);
    expect(dur).toBeLessThan(1350);
    expect(dur).toBeGreaterThan(850);
  });

  it('supports MiniMax cloud voice design with hex trial_audio & voice_id capture', async () => {
    const wav = makeSineWav(700, 145);
    const mockFetch = vi.fn().mockImplementation(async () =>
      new Response(
        JSON.stringify({
          base_resp: { status_code: 0, status_msg: 'success' },
          voice_id: 'voice_mm_custom_01',
          trial_audio: wav.toString('hex'),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const candidates = await designVoiceByCloudProvider(
      {
        enabled: true,
        providerKind: 'minimax_voice_design',
        apiKey: 'mm-test-key',
        endpoint: 'https://api.minimaxi.com/v1/voice_design',
      },
      {
        designPrompt: '38岁冷峻刑警，低沉烟嗓',
        sampleText: '账本交出来。',
        gender: 'male',
        speedRatio: 1,
        pitchShiftSemitones: 0,
      },
      mockFetch as unknown as typeof fetch,
    );

    expect(candidates).toHaveLength(3);
    expect(candidates[0]?.provider).toBe('minimax_voice_design');
    expect(candidates[0]?.externalVoiceId).toBe('voice_mm_custom_01');
    expect(candidates[0]?.isPlaceholder).toBe(false);
    expect(isValidRiffWave(candidates[0]!.wavBytes)).toBe(true);
  });

  it('falls back from /inference_instruct2 to /inference_instruct on 404 and flags Kokoro placeholder', async () => {
    const wav = makeSineWav(600, 210);
    const osFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith('/inference_instruct2')) {
        return new Response('not found', { status: 404 });
      }
      return new Response(new Uint8Array(wav), {
        status: 200,
        headers: { 'content-type': 'audio/wav' },
      });
    });

    const osCandidates = await designVoiceByOpenSourcePrompt(
      {
        enabled: true,
        engine: 'cosyvoice2',
        baseUrl: 'http://127.0.0.1:50000',
        apiMode: 'cosyvoice',
      },
      {
        designPrompt: '清冷疏离女法医',
        sampleText: '死亡时间在凌晨两点。',
        gender: 'female',
        speedRatio: 1,
        pitchShiftSemitones: 0,
      },
      osFetch as unknown as typeof fetch,
    );
    expect(osCandidates).toHaveLength(3);
    expect(osCandidates[0]?.isPlaceholder).toBe(false);

    const reg = new VoiceProviderRegistry(DISABLED_CREDS, { ttsRoot: '' });
    const fallbackCands = await reg.designVoiceCandidates({
      projectId: 'p-1',
      characterId: 'c-1',
      name: '沈渡',
      gender: 'male',
      ageGroup: 'middle',
      designPrompt: '微哑烟嗓',
      sampleLine: '今晚不出船。',
    });
    expect(fallbackCands).toHaveLength(3);
    expect(fallbackCands.every((c) => c.isPlaceholder === true)).toBe(true);
  });
});
