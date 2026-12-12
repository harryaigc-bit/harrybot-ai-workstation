import { isCloudProviderHost } from '@hairuibo/shared-types';
import { HairuiboError } from '@hairuibo/error-codes';
import { localizeIpcErrorMessage } from '@hairuibo/ipc-contracts';
import { z } from 'zod';
import { AGENT_TOOLS } from '../../shared/agent';
import { CREATIVE_AUTO_DRIVERS } from '../../shared/gemini-creative-run';
export const identifier = z.string().uuid();
export const projectIdentifier = z.union([identifier, z.literal('general-character-library')]);
export const threeViewSchema = z
  .object({
    projectId: projectIdentifier,
    stateId: identifier,
    requestId: identifier,
    description: z.string().trim().max(4000).optional(),
    referenceAssetId: identifier.optional(),
    useExistingReference: z.boolean().optional(),
  })
  .strict();
export const workReferenceSchema = z
  .object({
    projectId: identifier,
    workId: identifier,
    workEntryId: identifier,
    description: z.string().trim().min(1).max(4000),
  })
  .strict();
export const voiceAgeGroupSchema = z.enum(['child', 'teen', 'young', 'middle', 'elder']);
export const cloudVoiceDesignKindSchema = z.enum([
  'minimax_voice_design',
  'elevenlabs_voice_design',
  'openai_audio_cloud',
]);
export const preferredVoiceEngineModeSchema = z.enum([
  'auto',
  'minimax_voice_design',
  'elevenlabs_voice_design',
  'openai_audio_cloud',
  'volcengine_seed_tts',
  'cosyvoice2_local',
  'indextts_local',
  'kokoro_local',
]);
export const openSourceVoiceEngineSchema = z.enum(['cosyvoice2', 'indextts', 'f5tts']);
export const openSourceVoiceApiModeSchema = z.enum(['cosyvoice', 'openai_audio', 'comfyui']);
export const voiceEngineSaveSchema = z
  .object({
    preferredProvider: preferredVoiceEngineModeSchema.optional(),
    cloudVoiceDesign: z
      .object({
        enabled: z.boolean(),
        providerKind: cloudVoiceDesignKindSchema,
        apiKey: z
          .string()
          .trim()
          .min(1)
          .max(4096)
          .regex(/^[^\r\n]+$/)
          .optional(),
        groupId: z.string().trim().max(120).optional(),
        endpoint: z
          .string()
          .trim()
          .max(2048)
          .refine((value) => !value || isAllowedVolcengineEndpoint(value))
          .optional(),
        model: z.string().trim().max(120).optional(),
      })
      .strict()
      .optional(),
    volcengine: z
      .object({
        enabled: z.boolean(),
        appId: z.string().trim().max(120),
        accessToken: z
          .string()
          .trim()
          .min(1)
          .max(4096)
          .regex(/^[^\r\n]+$/)
          .optional(),
        cluster: z.string().trim().max(120).optional(),
        resourceId: z.string().trim().max(120).optional(),
        endpoint: z
          .string()
          .trim()
          .max(2048)
          .refine((value) => !value || isAllowedVolcengineEndpoint(value))
          .optional(),
        iclSpeakerId: z.string().trim().max(120).optional(),
      })
      .strict()
      .optional(),
    openSource: z
      .object({
        enabled: z.boolean(),
        engine: openSourceVoiceEngineSchema,
        baseUrl: z
          .string()
          .trim()
          .max(2048)
          .refine((value) => isAllowedEndpointUrl(value, true)),
        apiMode: openSourceVoiceApiModeSchema.optional(),
        comfyEndpointUrl: z.string().trim().max(2048).refine((value) => isAllowedEndpointUrl(value, true)).nullable().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export const voiceDesignPreviewSchema = z
  .object({
    projectId: projectIdentifier,
    characterId: identifier,
    stateId: identifier.optional(),
    gender: z.enum(['male', 'female']).optional(),
    ageGroup: voiceAgeGroupSchema.optional(),
    designPrompt: z.string().trim().min(1).max(1000),
    sampleLine: z.string().trim().min(1).max(500),
    defaultEmotion: z.string().trim().max(120).optional(),
    speedRatio: z.number().min(0.7).max(1.4).optional(),
    pitchShiftSemitones: z.number().min(-4).max(4).optional(),
    providerOverride: preferredVoiceEngineModeSchema.optional(),
    externalVoiceId: z.string().trim().max(120).optional(),
  })
  .strict();
export const voiceLockCharacterSeedSchema = z
  .object({
    projectId: projectIdentifier,
    characterId: identifier,
    stateId: identifier.optional(),
    workId: identifier.optional(),
    previewToken: z.string().trim().min(1).max(120).optional(),
    candidateId: z.string().trim().min(1).max(40).optional(),
    uploadedAudioAssetId: identifier.optional(),
    designPrompt: z.string().trim().max(1000).optional(),
    sampleLine: z.string().trim().max(500).optional(),
    defaultEmotion: z.string().trim().max(120).optional(),
    externalVoiceId: z.string().trim().max(120).optional(),
    speedRatio: z.number().min(0.7).max(1.4).optional(),
    pitchShiftSemitones: z.number().min(-4).max(4).optional(),
    gender: z.enum(['male', 'female']).optional(),
    ageGroup: voiceAgeGroupSchema.optional(),
  })
  .strict();
export const exportVoiceSampleSchema = z
  .object({
    projectId: projectIdentifier,
    assetId: identifier,
    suggestedFileName: z.string().trim().min(1).max(160).optional(),
  })
  .strict();
export const voiceprintSchema = z
  .object({
    projectId: projectIdentifier,
    characterId: identifier,
    stateId: identifier.optional(),
    sampleText: z.string().trim().min(1).max(500).optional(),
    voiceDesignPrompt: z.string().trim().min(1).max(1000).optional(),
    workId: identifier.optional(),
    gender: z.enum(['male', 'female']).optional(),
    ageGroup: voiceAgeGroupSchema.optional(),
    speakerId: z.string().trim().min(1).max(80).optional(),
    audioAssetId: identifier.optional(),
  })
  .strict();
export const productionRefineSchema = z.union([
  z.object({ projectId: identifier, stateId: identifier }).strict(),
  z.object({ projectId: identifier, workId: identifier, workEntryId: identifier }).strict(),
]);
function isAllowedVolcengineEndpoint(value: string): boolean {
  try {
    const u = new URL(value);
    if (u.username || u.password || /[?#]/.test(u.href) || u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return host === 'openspeech.bytedance.com' || host.endsWith('.bytedance.com') || host.endsWith('.volces.com');
  } catch {
    return false;
  }
}
function isAllowedEndpointUrl(value: string, allowLoopbackHttp: boolean): boolean {
  try {
    const u = new URL(value);
    if (u.username || u.password || /[?#]/.test(u.href)) return false;
    if (u.protocol === 'https:' && isCloudProviderHost(u.hostname)) return true;
    return (
      allowLoopbackHttp &&
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]')
    );
  } catch {
    return false;
  }
}
export const imageSettingsSchema = z
  .object({
    baseUrl: z
      .string()
      .max(2048)
      .refine((value) => isAllowedEndpointUrl(value, true))
      .transform((value) => new URL(value).href.replace(/\/+$/, '')),
    model: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[a-zA-Z0-9._:/-]+$/),
    apiKey: z
      .string()
      .trim()
      .min(1)
      .max(8192)
      .regex(/^[^\r\n]+$/)
      .optional(),
  })
  .strict();
export const assistantApiProviderSchema = z.enum([
  'openai',
  'deepseek',
  'gemini',
  'anthropic',
  'custom',
]);
export const assistantApiSettingsSchema = z
  .object({
    provider: assistantApiProviderSchema,
    baseUrl: z
      .string()
      .max(2048)
      .refine((value) => isAllowedEndpointUrl(value, true))
      .transform((value) => new URL(value).href.replace(/\/+$/, '')),
    model: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[a-zA-Z0-9._:/-]+$/),
    apiKey: z
      .string()
      .trim()
      .min(1)
      .max(8192)
      .regex(/^[^\r\n]+$/)
      .optional(),
  })
  .strict();
export const nanoRefineModeSchema = z.enum(['sheet_and_closeup', 'all_views']);
export const refineSheetSchema = z
  .object({
    projectId: projectIdentifier,
    stateId: identifier,
    mode: nanoRefineModeSchema.optional(),
    guidance: z.string().trim().max(2000).optional(),
  })
  .strict();
export const creativeRunBriefSchema = z.object({
  title: z.string().trim().min(1).max(180),
  platform: z.enum(['MOVIE', 'SHORT_DRAMA']),
  requirements: z.string().trim().min(1).max(4_000),
  characterCount: z.number().int().min(0).max(150),
  sceneCount: z.number().int().min(1).max(1_000),
});
const creativeAutoDriverSchema = z.enum(CREATIVE_AUTO_DRIVERS);
export const commandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }).strict(),
  z.object({ action: z.literal('geminiActivity'), projectId: identifier }).strict(),
  creativeRunBriefSchema.extend({ action: z.literal('startAutoCreativeRun'), projectId: identifier, driver: creativeAutoDriverSchema }).strict(),
  z.object({ action: z.literal('resumeAutoCreativeRun'), projectId: identifier, jobId: identifier, driver: creativeAutoDriverSchema.optional() }).strict(),
  z.object({ action: z.literal('controlGeminiRun'), projectId: identifier, command: z.union([
    z.object({ action: z.enum(['pause', 'resume', 'discard', 'dismiss']), jobId: z.string().uuid() }).strict(),
    z.object({ action: z.literal('note'), jobId: z.string().uuid(), text: z.string().trim().min(1).max(500) }).strict(),
    z.object({ action: z.literal('redo'), jobId: z.string().uuid(), sceneId: identifier }).strict(),
    z.object({ action: z.literal('reconcile'), jobId: z.string().uuid(), expectedRevision: z.number().int().safe().nonnegative() }).strict(),
  ]) }).strict(),
  z
    .object({
      action: z.literal('start'),
      host: z.string().max(64),
      port: z.number().int().min(1024).max(65535),
    })
    .strict(),
  z.object({ action: z.literal('stop') }).strict(),
  z.object({ action: z.literal('startGeminiMcp'), origin: z.string().trim().min(1).max(512),
    production: z.boolean(), projectId: identifier }).strict(),
  z.object({ action: z.literal('approveGeminiMcp'), requestId: z.string().regex(/^[A-Za-z0-9_-]{43}$/u) }).strict(),
  z.object({ action: z.literal('stopGeminiMcp') }).strict(),
  z.object({ action: z.literal('refreshTailscale') }).strict(),
  z.object({ action: z.literal('installTailscale') }).strict(),
  z.object({ action: z.literal('loginTailscale') }).strict(),
  z.object({ action: z.literal('enableTailscaleFunnel') }).strict(),
  z.object({ action: z.literal('openTailscaleFunnelConsent') }).strict(),
  z.object({ action: z.literal('testGeminiMcp') }).strict(),
  z
    .object({
      action: z.literal('issue'),
      name: z.string().trim().min(1).max(80),
      tools: z.array(z.enum(AGENT_TOOLS)).min(1).max(AGENT_TOOLS.length),
      projectId: projectIdentifier,
    })
    .strict(),
  z.object({ action: z.literal('revoke'), id: identifier }).strict(),
  z.object({ action: z.literal('doubao'), projectId: projectIdentifier, mode: z.enum(['readonly', 'full', 'test']) }).strict(),
  imageSettingsSchema.extend({ action: z.literal('image') }).strict(),
  assistantApiSettingsSchema.extend({ action: z.literal('saveAssistantApi') }).strict(),
  z.object({ action: z.literal('testAssistantApi') }).strict(),
  z.object({ action: z.literal('imageTasks'), projectId: projectIdentifier }).strict(),
  z.object({ action: z.literal('generate'), input: threeViewSchema }).strict(),
  z
    .object({
      action: z.literal('nanoRefineSettings'),
      autoAfterSheet: z.boolean(),
      mode: nanoRefineModeSchema,
    })
    .strict(),
  z.object({ action: z.literal('refineSheet'), input: refineSheetSchema }).strict(),
  z.object({ action: z.literal('cancelRefineSheet') }).strict(),
  z
    .object({
      action: z.literal('revertRefinedSheet'),
      projectId: projectIdentifier,
      stateId: identifier,
    })
    .strict(),
  z.object({ action: z.literal('generateVoiceprint'), input: voiceprintSchema }).strict(),
  z.object({ action: z.literal('voiceDesignPreview'), input: voiceDesignPreviewSchema }).strict(),
  z.object({ action: z.literal('voiceLockCharacterSeed'), input: voiceLockCharacterSeedSchema }).strict(),
  z.object({ action: z.literal('exportVoiceSample'), input: exportVoiceSampleSchema }).strict(),
  voiceEngineSaveSchema.extend({ action: z.literal('saveVoiceEngine') }).strict(),
  z
    .object({
      action: z.literal('testVoiceEngine'),
      target: z.enum(['cloud_design', 'volcengine', 'opensource']),
    })
    .strict(),
  z.object({ action: z.literal('voiceprintEngineStatus') }).strict(),
  z.object({ action: z.literal('installVoiceprintEngine') }).strict(),
  z
    .object({
      action: z.literal('installCli'),
      provider: z.enum(['codex', 'antigravity', 'claude', 'qwen', 'opencode', 'cursor', 'kimi']),
    })
    .strict(),
]);
export class AgentError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export function safeAgentError(error: unknown): { code: string; message: string } {
  if (error instanceof HairuiboError)
    return { code: error.code, message: localizeIpcErrorMessage(error.code, error.message) };
  return error instanceof AgentError
    ? { code: error.code, message: error.message }
    : { code: 'AGENT_OPERATION_FAILED', message: '操作未完成；请在应用内检查项目与接口配置。' };
}
