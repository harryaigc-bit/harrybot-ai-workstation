import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { CredentialVault } from '@hairuibo/database';
import {
  AGENT_TOOLS,
  type AgentTool,
  type AssistantApiProvider,
  type SaveVoiceEngineInput,
  type VoiceEngineStatusView,
} from '../../shared/agent';
import type { VoiceEngineCredentials } from '../voice-engine/types';
import {
  AgentError,
  assistantApiProviderSchema,
  assistantApiSettingsSchema,
  imageSettingsSchema,
  projectIdentifier,
  voiceEngineSaveSchema,
} from './contracts';
const handle = z.string().regex(/^hairuibo-safe-storage:[a-f0-9-]{36}$/i);
export const GEMINI_REDIRECT_LIMIT = 12;
export const GEMINI_GRANT_LIMIT = 16;
export const GEMINI_ACCESS_TOKEN_LIMIT = 16;
const geminiTokenHash = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);
const geminiTokenExpiry = z.number().int().nonnegative();
const geminiGrantSchema = z.object({
  clientId: geminiTokenHash,
  redirects: z.array(z.string().url()).min(1).max(GEMINI_REDIRECT_LIMIT).optional(),
  accessHash: geminiTokenHash,
  accessExpires: geminiTokenExpiry,
  earlierAccess: z.array(z.object({ hash: geminiTokenHash, expires: geminiTokenExpiry }).strict())
    .max(GEMINI_ACCESS_TOKEN_LIMIT - 1).optional(),
  refreshHash: geminiTokenHash,
  refreshExpires: geminiTokenExpiry,
}).strict();
const geminiMcpSchema = z.object({
  origin: z.string().url(),
  projectId: projectIdentifier,
  production: z.boolean(),
  id: z.string().uuid(),
  grant: geminiGrantSchema.optional(),
  grants: z.array(geminiGrantSchema).max(GEMINI_GRANT_LIMIT).optional(),
}).strict();
export type GeminiGrant = z.infer<typeof geminiGrantSchema>;
export type GeminiMcpSettings = z.infer<typeof geminiMcpSchema>;
const savedSchema = z
  .object({
    port: z.number().int().min(1024).max(65535),
    geminiMcp: geminiMcpSchema.optional(),
    image: z.object({ baseUrl: z.string(), model: z.string(), handle: handle.nullable() }),
    assistantApi: z
      .object({
        provider: assistantApiProviderSchema,
        baseUrl: z.string(),
        model: z.string(),
        handle: handle.nullable(),
      })
      .optional(),
    previousCloudKey: z.object({ origin: z.string(), provider: assistantApiProviderSchema, handle }).optional(),
    assistantPromptRoute: z.enum(['assistant', 'prompt_config']).optional(),
    clients: z
      .array(
        z.object({
          id: z.string().uuid(),
          name: z.string().max(80),
          projectId: projectIdentifier,
          tools: z.array(z.enum(AGENT_TOOLS)),
          handle,
        }),
      )
      .max(32),
    nanoRefine: z
      .object({
        autoAfterSheet: z.boolean(),
        mode: z.enum(['sheet_and_closeup', 'all_views']),
      })
      .optional(),
    voiceEngine: z
      .object({
        preferredProvider: z.enum([
          'auto',
          'minimax_voice_design',
          'elevenlabs_voice_design',
          'openai_audio_cloud',
          'volcengine_seed_tts',
          'cosyvoice2_local',
          'indextts_local',
          'kokoro_local',
        ]),
        cloudVoiceDesign: z
          .object({
            enabled: z.boolean(),
            providerKind: z.enum([
              'minimax_voice_design',
              'elevenlabs_voice_design',
              'openai_audio_cloud',
            ]),
            apiKeyHandle: handle.nullable(),
            groupId: z.string().optional(),
            endpoint: z.string(),
            model: z.string().optional(),
          })
          .optional(),
        volcengine: z.object({
          enabled: z.boolean(),
          appId: z.string(),
          cluster: z.string(),
          resourceId: z.string(),
          endpoint: z.string(),
          iclSpeakerId: z.string().optional(),
          tokenHandle: handle.nullable(),
        }),
        openSource: z.object({
          enabled: z.boolean(),
          engine: z.enum(['cosyvoice2', 'indextts', 'f5tts']),
          baseUrl: z.string(),
          apiMode: z.enum(['cosyvoice', 'openai_audio', 'comfyui']),
          comfyEndpointUrl: z.string().nullable().optional(),
        }),
      })
      .optional(),
  })
  .strict()
  .transform(({ assistantPromptRoute: _retiredPromptRoute, ...settings }) => settings);
type Saved = z.infer<typeof savedSchema>;
export type AgentPrincipal = Pick<Saved['clients'][number], 'id' | 'projectId'> & {
  tools: (AgentTool | 'report_creative_progress' | 'gemini_creative_run')[];
  creativeScope?: 'gemini';
};
export class AgentSettings {
  private saved: Saved;
  constructor(
    private readonly storage: { read(): string | null; write(value: string): void },
    private readonly vault: CredentialVault,
  ) {
    const raw = storage.read();
    this.saved = raw
      ? savedSchema.parse(JSON.parse(raw))
      : {
          port: 43127,
          image: { baseUrl: 'https://api.openai.com/v1', model: '', handle: null },
          clients: [],
        };
  }
  view() {
    const assistant = this.saved.assistantApi;
    return {
      port: this.saved.port,
      clients: this.saved.clients.map(({ handle: _handle, ...client }) => client),
      image: {
        baseUrl: this.saved.image.baseUrl,
        model: this.saved.image.model,
        configured:
          this.saved.image.handle !== null && this.vault.read(this.saved.image.handle) !== null,
      },
      assistantApi: {
        provider: assistant?.provider ?? ('openai' as AssistantApiProvider),
        baseUrl: assistant?.baseUrl ?? 'https://api.openai.com/v1',
        model: assistant?.model ?? '',
        configured:
          assistant !== undefined &&
          assistant.handle !== null &&
          this.vault.read(assistant.handle) !== null,
      },
    };
  }
  private persist(next: Saved): void {
    this.storage.write(JSON.stringify(next));
    this.saved = next;
  }
  setPort(port: number): void {
    this.persist({ ...this.saved, port });
  }
  geminiMcp(): GeminiMcpSettings | undefined {
    return this.saved.geminiMcp;
  }
  setGeminiMcp(geminiMcp: GeminiMcpSettings | undefined): void {
    this.persist({ ...this.saved, geminiMcp });
  }
  issue(name: string, tools: AgentTool[], projectId: string): string {
    if (this.saved.clients.length >= 32)
      throw new AgentError('CLIENT_LIMIT', '最多保存 32 个客户端，请先撤销不用的令牌。');
    const token = randomBytes(32).toString('base64url');
    const encrypted = this.vault.store(token);
    try {
      this.persist({
        ...this.saved,
        clients: [
          ...this.saved.clients,
          { id: randomUUID(), name, tools: [...new Set(tools)], projectId, handle: encrypted },
        ],
      });
    } catch (error) {
      this.vault.remove(encrypted);
      throw error;
    }
    return token;
  }
  revoke(id: string): void {
    const client = this.saved.clients.find((c) => c.id === id);
    this.persist({ ...this.saved, clients: this.saved.clients.filter((c) => c.id !== id) });
    if (client) this.vault.remove(client.handle);
  }
  authenticate(token: string): AgentPrincipal | null {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const bytes = Buffer.from(token);
    return this.matchLocalCredential((secret) =>
      Buffer.byteLength(secret) === bytes.length && timingSafeEqual(bytes, Buffer.from(secret)),
    );
  }
  matchLocalCredential(matches: (secret: string) => boolean): AgentPrincipal | null {
    for (const client of this.saved.clients) {
      const secret = this.vault.read(client.handle);
      if (secret && matches(secret))
        return { id: client.id, tools: [...client.tools], projectId: client.projectId };
    }
    return null;
  }
  private updateEndpointCredential(
    prior: { baseUrl: string; handle: string | null },
    nextBaseUrl: string,
    apiKey: string | undefined,
    requireKeyOnOriginChange: boolean,
  ): string | null {
    const endpointKey = (raw: string): string => {
      const u = new URL(raw);
      return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
    };
    if (
      requireKeyOnOriginChange &&
      endpointKey(prior.baseUrl) !== endpointKey(nextBaseUrl) &&
      !apiKey
    ) {
      throw new AgentError('IMAGE_KEY_REQUIRED', '更换接口地址或路径时，请重新填写该接口的 API Key。');
    }
    return apiKey ? this.vault.store(apiKey) : prior.handle;
  }
  saveImage(input: z.infer<typeof imageSettingsSchema>): void {
    const parsed = imageSettingsSchema.parse(input);
    const prior = this.saved.image;
    const encrypted = this.updateEndpointCredential(prior, parsed.baseUrl, parsed.apiKey, true);
    try {
      this.persist({
        ...this.saved,
        image: {
          baseUrl: parsed.baseUrl.replace(/\/+$/, ''),
          model: parsed.model,
          handle: encrypted,
        },
      });
    } catch (error) {
      if (encrypted && encrypted !== prior.handle) this.vault.remove(encrypted);
      throw error;
    }
    if (prior.handle && prior.handle !== encrypted) this.vault.remove(prior.handle);
  }
  saveAssistantApi(input: z.infer<typeof assistantApiSettingsSchema>): void {
    const parsed = assistantApiSettingsSchema.parse(input);
    const prior = this.saved.assistantApi ?? {
      provider: 'openai' as AssistantApiProvider,
      baseUrl: 'https://api.openai.com/v1',
      model: '',
      handle: null,
    };
    const url = new URL(parsed.baseUrl);
    const endpointOf = (u: URL): string => `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
    const nextEndpoint = endpointOf(url);
    const isLocal = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
    const priorUrl = new URL(prior.baseUrl);
    const priorEndpoint = endpointOf(priorUrl);
    const priorIsCloud = !['127.0.0.1', '[::1]', 'localhost'].includes(priorUrl.hostname);
    const previous = this.saved.previousCloudKey;
    const sameEndpoint = priorEndpoint === nextEndpoint && prior.provider === parsed.provider;
    const reusable = sameEndpoint ? prior.handle :
      previous?.origin === nextEndpoint && previous.provider === parsed.provider ? previous.handle : null;
    if (!isLocal && !sameEndpoint && !reusable && !parsed.apiKey)
      throw new AgentError('ASSISTANT_API_KEY_REQUIRED', '更换服务商或接口地址时，请重新填写 API Key。');
    const nextHandle = parsed.apiKey ? this.vault.store(parsed.apiKey) : reusable;
    const previousCloudKey = isLocal
      ? priorIsCloud && prior.handle
        ? { origin: priorEndpoint, provider: prior.provider, handle: prior.handle }
        : previous
      : undefined;
    try {
      this.persist({
        ...this.saved,
        previousCloudKey,
        assistantApi: {
          provider: parsed.provider,
          baseUrl: parsed.baseUrl.replace(/\/+$/, ''),
          model: parsed.model,
          handle: nextHandle,
        },
      });
    } catch (error) {
      if (parsed.apiKey && nextHandle) this.vault.remove(nextHandle);
      throw error;
    }
    for (const old of new Set([prior.handle, previous?.handle])) {
      if (old && old !== nextHandle && old !== previousCloudKey?.handle) this.vault.remove(old);
    }
  }
  assistantApiConnection(): {
    provider: AssistantApiProvider;
    baseUrl: string;
    model: string;
    secret: string | null;
  } {
    const saved = this.saved.assistantApi;
    if (!saved || !saved.model) {
      throw new AgentError('ASSISTANT_API_NOT_CONFIGURED', '请先填写并保存 AI 助手 API 地址和模型。');
    }
    const parsed = assistantApiSettingsSchema.parse({ provider: saved.provider, baseUrl: saved.baseUrl, model: saved.model });
    const secret = saved.handle ? this.vault.read(saved.handle) : null;
    if (!['127.0.0.1', '[::1]', 'localhost'].includes(new URL(saved.baseUrl).hostname) && !secret) {
      throw new AgentError('ASSISTANT_API_KEY_REQUIRED', '公网 AI 助手接口需要先填写 API Key。');
    }
    return {
      provider: saved.provider,
      baseUrl: parsed.baseUrl,
      model: saved.model,
      secret,
    };
  }
  imageConnection(): { baseUrl: string; model: string; secret: string } {
    const { baseUrl, model, handle: encrypted } = this.saved.image;
    const secret = encrypted ? this.vault.read(encrypted) : null;
    if (!model || !secret)
      throw new AgentError(
        'IMAGE_NOT_CONFIGURED',
        '请在总设置 → Agent 入口配置 GPT 生图地址、模型和 API Key。',
      );
    const parsed = imageSettingsSchema.parse({ baseUrl, model });
    return { baseUrl: parsed.baseUrl, model, secret };
  }
  nanoRefine(): { autoAfterSheet: boolean; mode: 'sheet_and_closeup' | 'all_views' } {
    return this.saved.nanoRefine ?? { autoAfterSheet: true, mode: 'sheet_and_closeup' };
  }
  saveNanoRefine(input: { autoAfterSheet: boolean; mode: 'sheet_and_closeup' | 'all_views' }): void {
    this.persist({
      ...this.saved,
      nanoRefine: { autoAfterSheet: input.autoAfterSheet, mode: input.mode },
    });
  }
  voiceEngineView(): VoiceEngineStatusView {
    const saved = this.saved.voiceEngine;
    const cloudKeyConfigured =
      saved?.cloudVoiceDesign?.apiKeyHandle !== null &&
      saved?.cloudVoiceDesign?.apiKeyHandle !== undefined &&
      this.vault.read(saved.cloudVoiceDesign.apiKeyHandle) !== null;
    const tokenConfigured =
      saved?.volcengine.tokenHandle !== null &&
      saved?.volcengine.tokenHandle !== undefined &&
      this.vault.read(saved.volcengine.tokenHandle) !== null;
    return {
      preferredProvider: saved?.preferredProvider ?? 'auto',
      cloudVoiceDesign: {
        enabled: saved?.cloudVoiceDesign?.enabled ?? false,
        configured: cloudKeyConfigured,
        providerKind: saved?.cloudVoiceDesign?.providerKind ?? 'minimax_voice_design',
        ...(saved?.cloudVoiceDesign?.groupId ? { groupId: saved.cloudVoiceDesign.groupId } : {}),
        endpoint: saved?.cloudVoiceDesign?.endpoint ?? 'https://api.minimaxi.com/v1/voice_design',
        ...(saved?.cloudVoiceDesign?.model ? { model: saved.cloudVoiceDesign.model } : {}),
      },
      volcengine: {
        enabled: saved?.volcengine.enabled ?? false,
        configured: Boolean(saved?.volcengine.appId.trim() && tokenConfigured),
        appId: saved?.volcengine.appId ?? '',
        cluster: saved?.volcengine.cluster ?? 'volcano_tts',
        resourceId: saved?.volcengine.resourceId ?? 'volc.service_type.10029',
        endpoint: saved?.volcengine.endpoint ?? 'https://openspeech.bytedance.com/api/v1/tts',
        ...(saved?.volcengine.iclSpeakerId ? { iclSpeakerId: saved.volcengine.iclSpeakerId } : {}),
      },
      openSource: {
        enabled: saved?.openSource.enabled ?? false,
        engine: saved?.openSource.engine ?? 'cosyvoice2',
        baseUrl: saved?.openSource.baseUrl ?? 'http://127.0.0.1:9880',
        apiMode: saved?.openSource.apiMode ?? 'cosyvoice',
        comfyEndpointUrl: saved?.openSource.comfyEndpointUrl ?? null,
      },
    };
  }
  voiceEngineCredentials(): VoiceEngineCredentials {
    const view = this.voiceEngineView();
    const cloudHandle = this.saved.voiceEngine?.cloudVoiceDesign?.apiKeyHandle ?? null;
    const cloudApiKey = cloudHandle ? this.vault.read(cloudHandle) : null;
    const tokenHandle = this.saved.voiceEngine?.volcengine.tokenHandle ?? null;
    const accessToken = tokenHandle ? this.vault.read(tokenHandle) : null;
    return {
      preferredProvider: view.preferredProvider,
      ...(view.cloudVoiceDesign
        ? {
            cloudVoiceDesign: {
              ...view.cloudVoiceDesign,
              apiKey: cloudApiKey,
            },
          }
        : {}),
      volcengine: {
        ...view.volcengine,
        accessToken,
      },
      openSource: view.openSource,
    };
  }
  saveVoiceEngine(input: SaveVoiceEngineInput): void {
    const parsed = voiceEngineSaveSchema.parse(input);
    const prior = this.saved.voiceEngine ?? {
      preferredProvider: 'auto' as const,
      cloudVoiceDesign: {
        enabled: false,
        providerKind: 'minimax_voice_design' as const,
        apiKeyHandle: null,
        endpoint: 'https://api.minimaxi.com/v1/voice_design',
      },
      volcengine: {
        enabled: false,
        appId: '',
        cluster: 'volcano_tts',
        resourceId: 'volc.service_type.10029',
        endpoint: 'https://openspeech.bytedance.com/api/v1/tts',
        tokenHandle: null,
      },
      openSource: {
        enabled: false,
        engine: 'cosyvoice2' as const,
        baseUrl: 'http://127.0.0.1:9880',
        apiMode: 'cosyvoice' as const,
      },
    };
    const priorCloud = prior.cloudVoiceDesign ?? {
      enabled: false,
      providerKind: 'minimax_voice_design' as const,
      apiKeyHandle: null,
      endpoint: 'https://api.minimaxi.com/v1/voice_design',
    };
    const nextCloudKeyHandle = parsed.cloudVoiceDesign?.apiKey
      ? this.vault.store(parsed.cloudVoiceDesign.apiKey)
      : priorCloud.apiKeyHandle;
    const nextTokenHandle = parsed.volcengine?.accessToken
      ? this.vault.store(parsed.volcengine.accessToken)
      : prior.volcengine.tokenHandle;
    const nextVoiceEngine = {
      preferredProvider: parsed.preferredProvider ?? prior.preferredProvider,
      cloudVoiceDesign: parsed.cloudVoiceDesign
        ? {
            enabled: parsed.cloudVoiceDesign.enabled,
            providerKind: parsed.cloudVoiceDesign.providerKind,
            apiKeyHandle: nextCloudKeyHandle,
            ...(parsed.cloudVoiceDesign.groupId?.trim()
              ? { groupId: parsed.cloudVoiceDesign.groupId.trim() }
              : {}),
            endpoint:
              parsed.cloudVoiceDesign.endpoint?.trim().replace(/\/+$/, '') ||
              priorCloud.endpoint ||
              'https://api.minimaxi.com/v1/voice_design',
            ...(parsed.cloudVoiceDesign.model?.trim()
              ? { model: parsed.cloudVoiceDesign.model.trim() }
              : {}),
          }
        : prior.cloudVoiceDesign,
      volcengine: parsed.volcengine
        ? {
            enabled: parsed.volcengine.enabled,
            appId: parsed.volcengine.appId.trim(),
            cluster: parsed.volcengine.cluster?.trim() || prior.volcengine.cluster || 'volcano_tts',
            resourceId:
              parsed.volcengine.resourceId?.trim() ||
              prior.volcengine.resourceId ||
              'volc.service_type.10029',
            endpoint:
              parsed.volcengine.endpoint?.trim().replace(/\/+$/, '') ||
              prior.volcengine.endpoint ||
              'https://openspeech.bytedance.com/api/v1/tts',
            ...(parsed.volcengine.iclSpeakerId?.trim()
              ? { iclSpeakerId: parsed.volcengine.iclSpeakerId.trim() }
              : {}),
            tokenHandle: nextTokenHandle,
          }
        : prior.volcengine,
      openSource: parsed.openSource
        ? {
            enabled: parsed.openSource.enabled,
            engine: parsed.openSource.engine,
            baseUrl: parsed.openSource.baseUrl.trim().replace(/\/+$/, '') || 'http://127.0.0.1:9880',
            apiMode: parsed.openSource.apiMode ?? prior.openSource.apiMode ?? 'cosyvoice',
            comfyEndpointUrl: parsed.openSource.comfyEndpointUrl === undefined ? (prior.openSource.comfyEndpointUrl ?? null) : parsed.openSource.comfyEndpointUrl,
          }
        : prior.openSource,
    };
    try {
      this.persist({ ...this.saved, voiceEngine: nextVoiceEngine });
    } catch (error) {
      if (nextTokenHandle && nextTokenHandle !== prior.volcengine.tokenHandle) {
        this.vault.remove(nextTokenHandle);
      }
      if (nextCloudKeyHandle && nextCloudKeyHandle !== priorCloud.apiKeyHandle) {
        this.vault.remove(nextCloudKeyHandle);
      }
      throw error;
    }
    if (prior.volcengine.tokenHandle && prior.volcengine.tokenHandle !== nextTokenHandle) {
      this.vault.remove(prior.volcengine.tokenHandle);
    }
    if (priorCloud.apiKeyHandle && priorCloud.apiKeyHandle !== nextCloudKeyHandle) {
      this.vault.remove(priorCloud.apiKeyHandle);
    }
  }
}
