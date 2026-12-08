import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  deriveVoiceAcousticProfile,
  estimateFundamentalFreqHz,
  parseWavPcmSamples,
  synthesizeVoiceSampleWav,
} from '../agent/voiceprint-generator';
import {
  inspectVoiceprintEngine,
  resolveKokoroSpeaker,
  resolveVoiceprintTtsRoot,
} from '../agent/voiceprint-tts-manager';
import { designVoiceByCloudProvider } from '../agent/voice-design-provider';
import {
  cloneAndSynthesizeOpenSource,
  designVoiceByOpenSourcePrompt,
} from './opensource-zeroshot-provider';
import {
  selectVolcengineCandidates,
  synthesizeWithVolcengine,
} from './volcengine-voice-provider';
import { applySpeedAndPitchWav, measureWavDurationMs } from './wav-dsp';
import type {
  CharacterVoiceProvider,
  DialogueSynthesisItem,
  DialogueSynthesisResult,
  PreferredVoiceEngineMode,
  VoiceDesignCandidate,
  VoiceDesignPreviewRequest,
  VoiceEngineCredentials,
} from './types';
export interface CachedVoicePreviewEntry {
  readonly previewToken: string;
  readonly projectId: string;
  readonly characterId: string;
  readonly stateId: string;
  readonly designPrompt: string;
  readonly sampleLine: string;
  readonly defaultEmotion?: string;
  readonly gender: 'male' | 'female';
  readonly candidates: readonly VoiceDesignCandidate[];
  readonly expiresAt: number;
}
const PREVIEW_TTL_MS = 15 * 60 * 1000;
const MAX_PREVIEW_ENTRIES = 20;
export class VoicePreviewCache {
  private readonly store = new Map<string, CachedVoicePreviewEntry>();
  put(entry: Omit<CachedVoicePreviewEntry, 'expiresAt'>): CachedVoicePreviewEntry {
    const now = Date.now();
    for (const [key, item] of this.store) {
      if (item.expiresAt <= now) this.store.delete(key);
    }
    while (this.store.size >= MAX_PREVIEW_ENTRIES) {
      const oldest = this.store.keys().next().value;
      if (!oldest) break;
      this.store.delete(oldest);
    }
    const saved: CachedVoicePreviewEntry = { ...entry, expiresAt: now + PREVIEW_TTL_MS };
    this.store.set(entry.previewToken, saved);
    return saved;
  }
  getCandidate(
    previewToken: string,
    candidateId: string,
    projectId: string,
    characterId: string,
  ): { readonly entry: CachedVoicePreviewEntry; readonly candidate: VoiceDesignCandidate } | null {
    const entry = this.store.get(previewToken);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(previewToken);
      return null;
    }
    if (entry.projectId !== projectId || entry.characterId !== characterId) {
      return null;
    }
    const candidate = entry.candidates.find((c) => c.candidateId === candidateId);
    if (!candidate) return null;
    return { entry, candidate };
  }
}
export const sharedVoicePreviewCache = new VoicePreviewCache();
export class VoiceProviderRegistry {
  constructor(
    private readonly credentials: VoiceEngineCredentials,
    private readonly options: {
      readonly ttsRoot?: string | null;
      readonly userDataPath?: string | null;
      readonly fetchImpl?: typeof fetch;
    } = {},
  ) {}
  private isCloudDesignReady(): boolean {
    const c = this.credentials.cloudVoiceDesign;
    return Boolean(c?.enabled && c.apiKey?.trim());
  }
  private isVolcengineReady(): boolean {
    const v = this.credentials.volcengine;
    return v.enabled && Boolean(v.appId.trim() && v.accessToken?.trim());
  }
  private isOpenSourceReady(): boolean {
    const os = this.credentials.openSource;
    return os.enabled && Boolean(os.apiMode === 'comfyui' ? (os.comfyEndpointUrl ?? this.credentials.comfyEndpointUrl)?.trim() : os.baseUrl.trim());
  }
  private resolveDesignOrder(
    override?: PreferredVoiceEngineMode,
  ): readonly ('cloud_design' | 'volcengine' | 'opensource' | 'kokoro')[] {
    const mode = override && override !== 'auto' ? override : this.credentials.preferredProvider;
    if (
      mode === 'minimax_voice_design' ||
      mode === 'elevenlabs_voice_design' ||
      mode === 'openai_audio_cloud'
    ) {
      return ['cloud_design', 'volcengine', 'opensource', 'kokoro'];
    }
    if (mode === 'volcengine_seed_tts') return ['volcengine', 'cloud_design', 'kokoro'];
    if (mode === 'cosyvoice2_local' || mode === 'indextts_local') return ['opensource', 'kokoro'];
    if (mode === 'kokoro_local') return ['kokoro'];
    const order: ('cloud_design' | 'volcengine' | 'opensource' | 'kokoro')[] = [];
    if (this.isCloudDesignReady()) order.push('cloud_design');
    if (this.isVolcengineReady()) order.push('volcengine');
    if (this.isOpenSourceReady()) order.push('opensource');
    order.push('kokoro');
    return order;
  }
  async designVoiceCandidates(req: VoiceDesignPreviewRequest): Promise<readonly VoiceDesignCandidate[]> {
    const speedRatio = Math.max(0.7, Math.min(1.4, req.speedRatio ?? 1.0));
    const pitchShiftSemitones = Math.max(-4, Math.min(4, req.pitchShiftSemitones ?? 0));
    const ageLabelMap: Readonly<Record<string, string>> = {
      child: '幼童',
      teen: '少年',
      young: '青年',
      middle: '中年',
      elder: '老年',
    };
    const ageTag = req.ageGroup ? ageLabelMap[req.ageGroup] : undefined;
    const effectivePrompt =
      ageTag && !req.designPrompt.includes(ageTag)
        ? `${ageTag}${req.gender === 'male' ? '男声' : '女声'}，${req.designPrompt}`
        : req.designPrompt;
    const order = this.resolveDesignOrder(req.providerOverride);
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const fallbackWarnings: string[] = [];
    for (const target of order) {
      if (target === 'cloud_design' && this.isCloudDesignReady() && this.credentials.cloudVoiceDesign) {
        try {
          return await designVoiceByCloudProvider(
            this.credentials.cloudVoiceDesign,
            {
              designPrompt: effectivePrompt,
              sampleText: req.sampleLine,
              gender: req.gender,
              ...(req.ageGroup ? { ageGroup: req.ageGroup } : {}),
              speedRatio,
              pitchShiftSemitones,
              userDataPath: this.options.userDataPath,
              signal: req.signal,
            },
            fetchImpl,
          );
        } catch (err) {
          if (req.signal?.aborted) throw err;
          fallbackWarnings.push(
            err instanceof Error
              ? `云端音色设计暂不可用（${err.message}），已切换其他通道。`
              : '云端音色设计暂不可用，已切换其他通道。',
          );
        }
      }
      if (target === 'volcengine' && this.isVolcengineReady()) {
        try {
          const specs = selectVolcengineCandidates(
            effectivePrompt,
            req.gender,
            req.externalVoiceId,
            speedRatio,
            pitchShiftSemitones,
          );
          const out: VoiceDesignCandidate[] = [];
          for (let i = 0; i < specs.length; i += 1) {
            const spec = specs[i]!;
            const res = await synthesizeWithVolcengine(
              this.credentials.volcengine,
              {
                text: req.sampleLine,
                speakerName: req.name,
                gender: req.gender,
                emotionInstruction: req.defaultEmotion,
                designPrompt: effectivePrompt,
                externalVoiceId: spec.voiceType,
                speedRatio: spec.speedRatio,
                pitchShiftSemitones: spec.pitchShiftSemitones,
                signal: req.signal,
              },
              fetchImpl,
            );
            const { samples, sampleRate } = parseWavPcmSamples(res.wavBytes, 15);
            const baseFreqHz = estimateFundamentalFreqHz(
              samples,
              sampleRate,
              req.gender === 'male' ? 122 : 208,
              req.gender,
            );
            out.push({
              candidateId: `cand-${String.fromCharCode(65 + i)}`,
              label: `候选 ${String.fromCharCode(65 + i)} · ${spec.label}`,
              directionHint: spec.directionHint,
              provider: 'volcengine_seed_tts',
              audioSource: 'volcengine-seed-tts',
              wavBytes: res.wavBytes,
              durationMs: measureWavDurationMs(res.wavBytes),
              baseFreqHz,
              speakerLabel: res.speakerLabel,
              externalVoiceId: res.voiceType,
              isPlaceholder: false,
              speedRatio: spec.speedRatio,
              pitchShiftSemitones: spec.pitchShiftSemitones,
              voiceGender: req.gender,
            });
          }
          return out;
        } catch (err) {
          if (req.signal?.aborted) throw err;
          fallbackWarnings.push(
            err instanceof Error
              ? `豆包语音捏声暂不可用（${err.message}），已自动切换本地候选音色。`
              : '豆包语音捏声暂不可用，已自动切换本地候选音色。',
          );
        }
      }
      if (target === 'opensource' && this.isOpenSourceReady()) {
        try {
          return await designVoiceByOpenSourcePrompt(
            { ...this.credentials.openSource, comfyEndpointUrl: this.credentials.openSource.comfyEndpointUrl ?? this.credentials.comfyEndpointUrl ?? null },
            {
              designPrompt: effectivePrompt,
              sampleText: req.sampleLine,
              gender: req.gender,
              speedRatio,
              pitchShiftSemitones,
              signal: req.signal,
            },
            fetchImpl,
          );
        } catch (err) {
          if (req.signal?.aborted) throw err;
          fallbackWarnings.push(
            err instanceof Error
              ? `本地开源捏声服务暂不可用（${err.message}），已回退本地基础声线。`
              : '本地开源捏声服务暂不可用，已回退本地基础声线。',
          );
        }
      }
    }
    const ttsRoot =
      this.options.ttsRoot !== undefined ? this.options.ttsRoot : resolveVoiceprintTtsRoot();
    const kokoroInstalled = Boolean(ttsRoot && inspectVoiceprintEngine(ttsRoot).installed);
    const baseSeed = req.seed ?? (req.name.length * 131 + effectivePrompt.length * 17);
    const localVariants = [
      { tag: '自然原声', hint: '标准稳健声线，适合日常与叙事对白', seedOffset: 0, dSpeed: 0, dPitch: 0 },
      { tag: '沉稳厚重', hint: '低沉略慢更有质感与威压感', seedOffset: 7, dSpeed: -0.06, dPitch: -1.1 },
      { tag: '清亮干脆', hint: '明快利落，情绪与节奏更紧凑', seedOffset: 19, dSpeed: 0.06, dPitch: 1.0 },
    ];
    const candidates: VoiceDesignCandidate[] = [];
    for (let i = 0; i < localVariants.length; i += 1) {
      const v = localVariants[i]!;
      const spd = Math.max(0.7, Math.min(1.4, Number((speedRatio + v.dSpeed).toFixed(2))));
      const pitch = Math.max(-4, Math.min(4, Number((pitchShiftSemitones + v.dPitch).toFixed(1))));
      const profile = deriveVoiceAcousticProfile({
        name: req.name,
        gender: req.gender,
        voiceTimbre: effectivePrompt,
        speechPace: spd < 0.92 ? '慢' : spd > 1.08 ? '快' : '中',
        customPrompt: req.sampleLine,
      });
      const speaker = kokoroInstalled
        ? resolveKokoroSpeaker({ gender: req.gender, seed: baseSeed + v.seedOffset })
        : null;
      const synth = await synthesizeVoiceSampleWav(
        {
          ...profile,
          seed: baseSeed + v.seedOffset,
          ...(speaker ? { preferredSpeakerId: speaker.name } : {}),
        },
        {
          ttsRoot,
          allowFormantFallback: Boolean(process.env['VITEST']),
          signal: req.signal,
        },
      );
      const tunedWav = applySpeedAndPitchWav(synth.wavBytes, {
        speedRatio: spd,
        pitchShiftSemitones: pitch,
      });
      const { samples, sampleRate } = parseWavPcmSamples(tunedWav, 15);
      const baseFreqHz = estimateFundamentalFreqHz(samples, sampleRate, profile.baseFreqHz, req.gender);
      const placeholderNote =
        '基础朗读占位 · 建议在「总设置 → API 管理」配置角色音色设计引擎（MiniMax / 火山 / 本地 CosyVoice 2）生成专属声纹';
      const combinedWarning = [...fallbackWarnings, synth.warning, placeholderNote]
        .filter(Boolean)
        .join(' ');
      candidates.push({
        candidateId: `cand-${String.fromCharCode(65 + i)}`,
        label: `候选 ${String.fromCharCode(65 + i)} · ${v.tag}`,
        directionHint: v.hint,
        provider: 'kokoro_local',
        audioSource: synth.source,
        wavBytes: tunedWav,
        durationMs: measureWavDurationMs(tunedWav),
        baseFreqHz,
        ...(synth.speakerId ? { speakerId: synth.speakerId } : {}),
        speakerLabel: `${synth.speakerLabel} · ${v.tag}`,
        isPlaceholder: true,
        speedRatio: spd,
        pitchShiftSemitones: pitch,
        voiceGender: synth.voiceGender,
        warning: combinedWarning,
      });
    }
    return candidates;
  }
  async synthesizeDialogueLine(item: DialogueSynthesisItem): Promise<DialogueSynthesisResult> {
    const fetchImpl = this.options.fetchImpl ?? fetch;
    let seedBytes = item.seedAudioBytes;
    if (!seedBytes && item.seedAudioPath && existsSync(item.seedAudioPath)) {
      try {
        const size = statSync(item.seedAudioPath).size;
        if (size <= 32 * 1024 * 1024) {
          seedBytes = readFileSync(item.seedAudioPath);
        }
      } catch {
        seedBytes = undefined;
      }
    }
    const prefer = item.preferredProvider;
    const tryVolcengine =
      this.isVolcengineReady() &&
      (prefer === 'volcengine_seed_tts' ||
        (!prefer && this.credentials.preferredProvider !== 'kokoro_local') ||
        Boolean(item.externalVoiceId));
    const tryOpenSource =
      this.isOpenSourceReady() &&
      (prefer === 'cosyvoice2_local' ||
        prefer === 'indextts_local' ||
        prefer === 'uploaded_seed' ||
        this.credentials.preferredProvider === 'cosyvoice2_local' ||
        this.credentials.preferredProvider === 'indextts_local' ||
        (this.credentials.preferredProvider === 'auto' && Boolean(seedBytes)));
    const warnings: string[] = [];
    if (tryVolcengine) {
      try {
        const res = await synthesizeWithVolcengine(this.credentials.volcengine, item, fetchImpl);
        return {
          wavBytes: res.wavBytes,
          provider: 'volcengine_seed_tts',
          speakerLabel: res.speakerLabel,
        };
      } catch (err) {
        if (item.signal?.aborted) throw err;
        warnings.push(err instanceof Error ? err.message : '豆包语音合成失败，已回退本地声线。');
      }
    }
    if (tryOpenSource) {
      try {
        const res = await cloneAndSynthesizeOpenSource(
          { ...this.credentials.openSource, comfyEndpointUrl: this.credentials.openSource.comfyEndpointUrl ?? this.credentials.comfyEndpointUrl ?? null },
          { ...item, ...(seedBytes ? { seedAudioBytes: seedBytes } : {}) },
          fetchImpl,
        );
        const warning = warnings.length ? warnings.join(' ') : undefined;
        return {
          wavBytes: res.wavBytes,
          provider:
            this.credentials.openSource.engine === 'indextts'
              ? 'indextts_local'
              : 'cosyvoice2_local',
          speakerLabel: res.speakerLabel,
          ...(warning ? { warning } : {}),
        };
      } catch (err) {
        if (item.signal?.aborted) throw err;
        warnings.push(err instanceof Error ? err.message : '开源零样本克隆失败，已回退本地基础声线。');
      }
    }
    const ttsRoot =
      this.options.ttsRoot !== undefined ? this.options.ttsRoot : resolveVoiceprintTtsRoot();
    const speedRatio = Math.max(0.7, Math.min(1.4, item.speedRatio ?? 1.0));
    const pitchSemis = Math.max(-4, Math.min(4, item.pitchShiftSemitones ?? 0));
    const profile = deriveVoiceAcousticProfile({
      name: item.speakerName,
      gender: item.gender,
      voiceTimbre: item.designPrompt ?? null,
      speechPace: speedRatio < 0.92 ? '慢' : speedRatio > 1.08 ? '快' : '中',
      customPrompt: item.text,
      speakerId: item.speakerId ?? null,
    });
    const synth = await synthesizeVoiceSampleWav(
      { ...profile, ...(item.seed !== undefined ? { seed: item.seed } : {}) },
      { ttsRoot, signal: item.signal },
    );
    const wavBytes = applySpeedAndPitchWav(synth.wavBytes, {
      speedRatio,
      pitchShiftSemitones: pitchSemis,
    });
    const provider: CharacterVoiceProvider =
      prefer === 'uploaded_seed' ? 'uploaded_seed' : 'kokoro_local';
    const combinedWarning = [...warnings, synth.warning].filter(Boolean).join(' ') || undefined;
    return {
      wavBytes,
      provider,
      speakerLabel: synth.speakerLabel,
      ...(combinedWarning ? { warning: combinedWarning } : {}),
    };
  }
}
