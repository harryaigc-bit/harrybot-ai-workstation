export type CharacterVoiceProvider =
  | 'minimax_voice_design'
  | 'elevenlabs_voice_design'
  | 'openai_audio_cloud'
  | 'volcengine_seed_tts'
  | 'cosyvoice2_local'
  | 'indextts_local'
  | 'kokoro_local'
  | 'uploaded_seed';
export type PreferredVoiceEngineMode =
  | 'auto'
  | 'minimax_voice_design'
  | 'elevenlabs_voice_design'
  | 'openai_audio_cloud'
  | 'volcengine_seed_tts'
  | 'cosyvoice2_local'
  | 'indextts_local'
  | 'kokoro_local';
export type CloudVoiceDesignKind =
  | 'minimax_voice_design'
  | 'elevenlabs_voice_design'
  | 'openai_audio_cloud';
export type OpenSourceVoiceEngineKind = 'cosyvoice2' | 'indextts' | 'f5tts';
export type OpenSourceVoiceApiMode = 'cosyvoice' | 'openai_audio' | 'comfyui';
export interface CharacterVoiceIdentity {
  readonly provider: CharacterVoiceProvider;
  readonly designPrompt: string;
  readonly seedAudioAssetId: string;
  readonly voiceprintImageAssetId: string;
  readonly externalVoiceId?: string;
  readonly defaultEmotion?: string;
  readonly speedRatio: number;
  readonly pitchShiftSemitones: number;
  readonly sampleLine: string;
  readonly baseFreqHz: number;
  readonly speakerLabel?: string;
  readonly voiceGender?: 'male' | 'female';
  readonly ageGroup?: string;
  readonly designSeed?: number;
  readonly isPlaceholder?: boolean;
  readonly lockedAt?: string;
}
export interface VoiceDesignCandidate {
  readonly candidateId: string;
  readonly label: string;
  readonly directionHint: string;
  readonly provider: CharacterVoiceProvider;
  readonly audioSource:
    | 'minimax-voice-design'
    | 'elevenlabs-voice-design'
    | 'openai-audio-cloud'
    | 'volcengine-seed-tts'
    | 'cosyvoice2-local'
    | 'indextts-local'
    | 'f5tts-local'
    | 'kokoro-onnx'
    | 'windows-onecore'
    | 'windows-sapi'
    | 'uploaded-audio'
    | 'formant-synth';
  readonly wavBytes: Buffer;
  readonly durationMs: number;
  readonly baseFreqHz: number;
  readonly speakerId?: string;
  readonly speakerLabel: string;
  readonly externalVoiceId?: string;
  readonly designSeed?: number;
  readonly isPlaceholder?: boolean;
  readonly speedRatio: number;
  readonly pitchShiftSemitones: number;
  readonly voiceGender: 'male' | 'female';
  readonly warning?: string;
}
export interface VoiceDesignPreviewRequest {
  readonly projectId: string;
  readonly characterId: string;
  readonly stateId?: string;
  readonly name: string;
  readonly gender: 'male' | 'female';
  readonly ageGroup?: string;
  readonly designPrompt: string;
  readonly sampleLine: string;
  readonly defaultEmotion?: string;
  readonly speedRatio?: number;
  readonly pitchShiftSemitones?: number;
  readonly providerOverride?: PreferredVoiceEngineMode;
  readonly externalVoiceId?: string;
  readonly seed?: number;
  readonly signal?: AbortSignal;
}
export interface DialogueSynthesisItem {
  readonly text: string;
  readonly speakerName: string;
  readonly gender: 'male' | 'female';
  readonly emotionInstruction?: string | null;
  readonly speedRatio?: number;
  readonly pitchShiftSemitones?: number;
  readonly designPrompt?: string;
  readonly seedAudioPath?: string;
  readonly seedAudioBytes?: Buffer;
  readonly seedSampleText?: string;
  readonly externalVoiceId?: string;
  readonly speakerId?: string;
  readonly preferredProvider?: CharacterVoiceProvider;
  readonly seed?: number;
  readonly signal?: AbortSignal;
}
export interface DialogueSynthesisResult {
  readonly wavBytes: Buffer;
  readonly provider: CharacterVoiceProvider;
  readonly speakerLabel: string;
  readonly warning?: string;
}
export interface VolcengineVoiceCredentials {
  readonly enabled: boolean;
  readonly appId: string;
  readonly accessToken: string | null;
  readonly cluster: string;
  readonly resourceId: string;
  readonly endpoint: string;
  readonly iclSpeakerId?: string;
}
export interface OpenSourceVoiceConfig {
  readonly comfyEndpointUrl?: string | null;
  readonly enabled: boolean;
  readonly engine: OpenSourceVoiceEngineKind;
  readonly baseUrl: string;
  readonly apiMode: OpenSourceVoiceApiMode;
}
export interface CloudVoiceDesignCredentials {
  readonly enabled: boolean;
  readonly providerKind: CloudVoiceDesignKind;
  readonly apiKey: string | null;
  readonly groupId?: string;
  readonly endpoint: string;
  readonly model?: string;
}
export interface VoiceEngineCredentials {
  readonly preferredProvider: PreferredVoiceEngineMode;
  readonly cloudVoiceDesign?: CloudVoiceDesignCredentials;
  readonly volcengine: VolcengineVoiceCredentials;
  readonly openSource: OpenSourceVoiceConfig;
  readonly comfyEndpointUrl?: string | null;
}
export interface VoiceEngineProvider {
  readonly id: CharacterVoiceProvider;
  isAvailable(): boolean;
  synthesizeLine(item: DialogueSynthesisItem): Promise<DialogueSynthesisResult>;
}
const VALID_PROVIDERS = new Set<CharacterVoiceProvider>([
  'minimax_voice_design',
  'elevenlabs_voice_design',
  'openai_audio_cloud',
  'volcengine_seed_tts',
  'cosyvoice2_local',
  'indextts_local',
  'kokoro_local',
  'uploaded_seed',
]);
export function readCharacterVoiceIdentity(
  metadataJson: string | null | undefined,
): CharacterVoiceIdentity | null {
  if (!metadataJson) return null;
  try {
    const parsed = JSON.parse(metadataJson) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const raw = (parsed as Record<string, unknown>)['voiceIdentity'];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const rec = raw as Record<string, unknown>;
    const provider = rec['provider'];
    const seedAudioAssetId = rec['seedAudioAssetId'];
    const voiceprintImageAssetId = rec['voiceprintImageAssetId'];
    if (
      typeof provider !== 'string' ||
      !VALID_PROVIDERS.has(provider as CharacterVoiceProvider) ||
      typeof seedAudioAssetId !== 'string' ||
      !seedAudioAssetId
    ) {
      return null;
    }
    return {
      provider: provider as CharacterVoiceProvider,
      designPrompt: typeof rec['designPrompt'] === 'string' ? rec['designPrompt'] : '',
      seedAudioAssetId,
      voiceprintImageAssetId:
        typeof voiceprintImageAssetId === 'string' ? voiceprintImageAssetId : '',
      ...(typeof rec['externalVoiceId'] === 'string' && rec['externalVoiceId'].trim()
        ? { externalVoiceId: rec['externalVoiceId'].trim() }
        : {}),
      ...(typeof rec['defaultEmotion'] === 'string' && rec['defaultEmotion'].trim()
        ? { defaultEmotion: rec['defaultEmotion'].trim() }
        : {}),
      speedRatio:
        typeof rec['speedRatio'] === 'number' && Number.isFinite(rec['speedRatio'])
          ? Math.max(0.7, Math.min(1.4, rec['speedRatio']))
          : 1.0,
      pitchShiftSemitones:
        typeof rec['pitchShiftSemitones'] === 'number' &&
        Number.isFinite(rec['pitchShiftSemitones'])
          ? Math.max(-4, Math.min(4, rec['pitchShiftSemitones']))
          : 0,
      sampleLine: typeof rec['sampleLine'] === 'string' ? rec['sampleLine'] : '',
      baseFreqHz:
        typeof rec['baseFreqHz'] === 'number' && Number.isFinite(rec['baseFreqHz'])
          ? rec['baseFreqHz']
          : 160,
      ...(typeof rec['speakerLabel'] === 'string' ? { speakerLabel: rec['speakerLabel'] } : {}),
      ...(rec['voiceGender'] === 'male' || rec['voiceGender'] === 'female'
        ? { voiceGender: rec['voiceGender'] }
        : {}),
      ...(typeof rec['ageGroup'] === 'string' ? { ageGroup: rec['ageGroup'] } : {}),
      ...(typeof rec['designSeed'] === 'number' && Number.isFinite(rec['designSeed'])
        ? { designSeed: rec['designSeed'] }
        : {}),
      ...(typeof rec['isPlaceholder'] === 'boolean'
        ? { isPlaceholder: rec['isPlaceholder'] }
        : {}),
      ...(typeof rec['lockedAt'] === 'string' ? { lockedAt: rec['lockedAt'] } : {}),
    };
  } catch {
    return null;
  }
}
export function withCharacterVoiceIdentity(
  metadataJson: string | null | undefined,
  identity: CharacterVoiceIdentity,
): string {
  let base: Record<string, unknown> = {};
  if (metadataJson) {
    try {
      const parsed = JSON.parse(metadataJson) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        base = { ...(parsed as Record<string, unknown>) };
      }
    } catch {
      base = {};
    }
  }
  return JSON.stringify({
    ...base,
    voiceIdentity: identity,
  });
}
