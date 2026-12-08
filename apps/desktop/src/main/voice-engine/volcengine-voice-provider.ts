import { readVoiceResponse } from './response-body';
import { randomUUID } from 'node:crypto';
import type { DialogueSynthesisItem, VolcengineVoiceCredentials } from './types';
import { applySpeedAndPitchWav, isValidRiffWave } from './wav-dsp';
export interface VolcengineVoicePreset {
  readonly voiceType: string;
  readonly label: string;
  readonly gender: 'male' | 'female';
  readonly tags: readonly string[];
  readonly defaultEmotion?: string;
}
export const VOLCENGINE_FILM_VOICES: readonly VolcengineVoicePreset[] = [
  {
    voiceType: 'zh_male_shenyeboke_moon_bigtts',
    label: '豆包 · 深夜沉稳男声',
    gender: 'male',
    tags: ['低沉', '烟嗓', '沧桑', '中年', '冷峻', '疲惫', '大叔', '压迫'],
    defaultEmotion: 'calm',
  },
  {
    voiceType: 'zh_male_yuanboxiaoshu_moon_bigtts',
    label: '豆包 · 浑厚磁感男声',
    gender: 'male',
    tags: ['浑厚', '威严', '老成', '长辈', '沉稳', '慢', '老年', '稳重'],
    defaultEmotion: 'neutral',
  },
  {
    voiceType: 'zh_male_aojiaobazong_moon_bigtts',
    label: '豆包 · 冷峻锐利男声',
    gender: 'male',
    tags: ['冷酷', '霸总', '阴鸷', '反派', '锐利', '干脆', '青年'],
    defaultEmotion: 'cold',
  },
  {
    voiceType: 'zh_male_yangguangqingnian_moon_bigtts',
    label: '豆包 · 清朗青年男声',
    gender: 'male',
    tags: ['阳光', '少年', '清朗', '热情', '年轻', '活泼', '快'],
    defaultEmotion: 'happy',
  },
  {
    voiceType: 'zh_female_gaolengyujie_moon_bigtts',
    label: '豆包 · 清冷御姐女声',
    gender: 'female',
    tags: ['清冷', '御姐', '克制', '冷漠', '干脆', '微哑', '知性', '法医'],
    defaultEmotion: 'cold',
  },
  {
    voiceType: 'zh_female_shuangkuaisisi_moon_bigtts',
    label: '豆包 · 利落飒爽女声',
    gender: 'female',
    tags: ['爽快', '飒', '利落', '坚定', '青年', '快', '干练'],
    defaultEmotion: 'neutral',
  },
  {
    voiceType: 'zh_female_wanwanxiaohe_moon_bigtts',
    label: '豆包 · 灵动少女女声',
    gender: 'female',
    tags: ['少女', '灵动', '甜美', '清亮', '年轻', '活泼', '儿童'],
    defaultEmotion: 'happy',
  },
  {
    voiceType: 'zh_female_linjia_moon_bigtts',
    label: '豆包 · 温柔叙事女声',
    gender: 'female',
    tags: ['温柔', '柔和', '气声', '细腻', '悲伤', '中年', '温暖'],
    defaultEmotion: 'gentle',
  },
];
const EMOTION_CUES: readonly { readonly pattern: RegExp; readonly emotion: string }[] = [
  { pattern: /怒|咆哮|吼|呵斥|质问|咬牙|恨|狠/, emotion: 'angry' },
  { pattern: /哭|哽咽|悲|泣|痛|绝望|低落|叹/, emotion: 'sad' },
  { pattern: /冷|讽|嗤|冷笑|冰|漠|威压|阴沉/, emotion: 'cold' },
  { pattern: /笑|喜|欣喜|开心|欢快|轻笑/, emotion: 'happy' },
  { pattern: /惊|怕|恐|慌|颤|紧张|喘/, emotion: 'fear' },
  { pattern: /轻|耳语|低声|压低|温柔|安抚|气声|柔/, emotion: 'gentle' },
  { pattern: /疲惫|倦|虚弱|无奈/, emotion: 'tired' },
];
export function mapChineseEmotionCue(emotionInstruction?: string | null): {
  readonly emotion: string;
  readonly contextInstruction: string;
} {
  const raw = (emotionInstruction ?? '').trim();
  if (!raw) {
    return { emotion: 'neutral', contextInstruction: '' };
  }
  const hit = EMOTION_CUES.find((entry) => entry.pattern.test(raw));
  return {
    emotion: hit?.emotion ?? 'neutral',
    contextInstruction: raw,
  };
}
export function selectVolcengineCandidates(
  designPrompt: string,
  gender: 'male' | 'female',
  externalVoiceId?: string | null,
  baseSpeed = 1.0,
  basePitch = 0,
): readonly {
  readonly voiceType: string;
  readonly label: string;
  readonly directionHint: string;
  readonly speedRatio: number;
  readonly pitchShiftSemitones: number;
}[] {
  const trimmedExt = externalVoiceId?.trim();
  if (trimmedExt) {
    return [
      {
        voiceType: trimmedExt,
        label: `复刻音色 (${trimmedExt}) · 标准还原`,
        directionHint: '贴近指定音色自然演绎',
        speedRatio: baseSpeed,
        pitchShiftSemitones: basePitch,
      },
      {
        voiceType: trimmedExt,
        label: `复刻音色 (${trimmedExt}) · 沉稳厚重`,
        directionHint: '略放慢语速并微降音高，增强戏剧张力',
        speedRatio: Math.max(0.75, Number((baseSpeed - 0.06).toFixed(2))),
        pitchShiftSemitones: Math.max(-4, basePitch - 1),
      },
      {
        voiceType: trimmedExt,
        label: `复刻音色 (${trimmedExt}) · 锐利干脆`,
        directionHint: '略提速并提升明亮度，适合对手戏交锋',
        speedRatio: Math.min(1.35, Number((baseSpeed + 0.06).toFixed(2))),
        pitchShiftSemitones: Math.min(4, basePitch + 1),
      },
    ];
  }
  const pool = VOLCENGINE_FILM_VOICES.filter((v) => v.gender === gender);
  const scored = pool
    .map((preset, idx) => {
      const hits = preset.tags.reduce((acc, tag) => acc + (designPrompt.includes(tag) ? 2 : 0), 0);
      return { preset, score: hits * 10 - idx };
    })
    .sort((a, b) => b.score - a.score)
    .map((item) => item.preset);
  const picked = scored.slice(0, 3);
  const variations = [
    { hint: '主匹配音色 · 贴合人设基调', dSpeed: 0, dPitch: 0 },
    { hint: '质感变体 · 更低沉克制微颗粒', dSpeed: -0.05, dPitch: -0.8 },
    { hint: '质感变体 · 更清亮富有爆发力', dSpeed: 0.05, dPitch: 0.8 },
  ];
  return picked.map((preset, idx) => {
    const v = variations[idx] ?? variations[0]!;
    return {
      voiceType: preset.voiceType,
      label: preset.label,
      directionHint: v.hint,
      speedRatio: Math.max(0.7, Math.min(1.4, Number((baseSpeed + v.dSpeed).toFixed(2)))),
      pitchShiftSemitones: Math.max(-4, Math.min(4, Number((basePitch + v.dPitch).toFixed(1)))),
    };
  });
}
export async function synthesizeWithVolcengine(
  credentials: VolcengineVoiceCredentials,
  item: DialogueSynthesisItem,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly wavBytes: Buffer; readonly speakerLabel: string; readonly voiceType: string }> {
  if (!credentials.enabled || !credentials.appId.trim() || !credentials.accessToken?.trim()) {
    throw new Error('字节火山语音引擎未启用或缺少 AppID / Access Token。');
  }
  const voiceType =
    item.externalVoiceId?.trim() ||
    credentials.iclSpeakerId?.trim() ||
    selectVolcengineCandidates(item.designPrompt ?? '', item.gender)[0]!.voiceType;
  const { emotion, contextInstruction } = mapChineseEmotionCue(item.emotionInstruction);
  const speedRatio = Math.max(0.7, Math.min(1.4, item.speedRatio ?? 1.0));
  const pitchSemis = Math.max(-4, Math.min(4, item.pitchShiftSemitones ?? 0));
  const pitchRatio = Number(Math.pow(2, pitchSemis / 12).toFixed(3));
  const cluster =
    voiceType.startsWith('S_') && credentials.cluster === 'volcano_tts'
      ? 'volcano_icl'
      : credentials.cluster || 'volcano_tts';
  const body = {
    app: {
      appid: credentials.appId.trim(),
      token: 'access_token',
      cluster,
    },
    user: {
      uid: 'hairuibo-workstation',
    },
    audio: {
      voice_type: voiceType,
      encoding: 'wav',
      rate: 24000,
      speed_ratio: speedRatio,
      pitch_ratio: pitchRatio,
      ...(emotion !== 'neutral' ? { emotion, enable_emotion: true } : {}),
    },
    request: {
      reqid: randomUUID(),
      text: item.text,
      text_type: 'plain',
      operation: 'query',
      ...(contextInstruction || item.designPrompt
        ? {
            extra_param: JSON.stringify({
              ...(contextInstruction ? { context_instruction: contextInstruction } : {}),
              ...(item.designPrompt ? { voice_design_hint: item.designPrompt } : {}),
            }),
          }
        : {}),
    },
  };
  const rawEndpoint = credentials.endpoint.trim() || 'https://openspeech.bytedance.com/api/v1/tts';
  let parsedEndpoint: URL;
  try {
    parsedEndpoint = new URL(rawEndpoint);
  } catch {
    throw new Error('字节火山语音接口地址格式无效。');
  }
  const host = parsedEndpoint.hostname.toLowerCase();
  if (
    parsedEndpoint.username !== '' || parsedEndpoint.password !== '' ||
    parsedEndpoint.search !== '' || parsedEndpoint.hash !== '' ||
    parsedEndpoint.protocol !== 'https:' ||
    (host !== 'openspeech.bytedance.com' && !host.endsWith('.bytedance.com') && !host.endsWith('.volces.com'))
  ) {
    throw new Error('字节火山语音接口地址必须为官方 HTTPS 域名（bytedance.com / volces.com）。');
  }
  const endpoint = rawEndpoint;
  const timeout = AbortSignal.timeout(30_000);
  const signal = item.signal ? AbortSignal.any([item.signal, timeout]) : timeout;
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer;${credentials.accessToken.trim()}`,
      ...(credentials.resourceId?.trim()
        ? { 'X-Api-Resource-Id': credentials.resourceId.trim() }
        : {}),
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    throw new Error(`字节火山语音接口请求失败（HTTP ${res.status}）。`);
  }
  const json = (JSON.parse((await readVoiceResponse(res)).toString('utf8'))) as { code?: number; message?: string; data?: string };
  if (json.code !== undefined && json.code !== 3000) {
    throw new Error(`字节火山语音合成失败（错误码 ${json.code}：${json.message ?? '未知错误'}）。`);
  }
  if (typeof json.data !== 'string' || !json.data) {
    const codeHint = json.code !== undefined ? `错误码 ${json.code}` : '返回空音频';
    throw new Error(`字节火山语音合成未返回音频数据（${codeHint}）。`);
  }
  let wavBytes: Buffer = Buffer.from(json.data, 'base64');
  if (!isValidRiffWave(wavBytes)) {
    throw new Error('字节火山语音返回的不是有效 WAV 音频。');
  }
  if (Math.abs(pitchSemis) >= 0.25 && Math.abs(pitchRatio - 1) < 0.01) {
    wavBytes = applySpeedAndPitchWav(wavBytes, { pitchShiftSemitones: pitchSemis });
  }
  const preset = VOLCENGINE_FILM_VOICES.find((v) => v.voiceType === voiceType);
  return {
    wavBytes,
    voiceType,
    speakerLabel: preset ? preset.label : `字节火山复刻声纹 (${voiceType})`,
  };
}
export async function testVolcengineConnection(
  credentials: VolcengineVoiceCredentials,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly ok: boolean; readonly message: string }> {
  if (!credentials.appId.trim() || !credentials.accessToken?.trim()) {
    return { ok: false, message: '请先填写字节火山 AppID 与 Access Token。' };
  }
  try {
    const res = await synthesizeWithVolcengine(
      { ...credentials, enabled: true },
      {
        text: '测试连接成功。',
        speakerName: '测试角色',
        gender: 'male',
      },
      fetchImpl,
    );
    return {
      ok: res.wavBytes.length > 44,
      message: `连接成功！豆包语音返回有效 WAV（${Math.round(res.wavBytes.length / 1024)} KB）。`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : '无法连接字节火山语音服务。',
    };
  }
}
