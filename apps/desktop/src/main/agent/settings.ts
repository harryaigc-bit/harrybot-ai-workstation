import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { CredentialVault } from '@hairuibo/database';
import { AGENT_TOOLS, type AgentTool, type AssistantApiProvider } from '../../shared/agent';
import {
  AgentError,
  assistantApiProviderSchema,
  assistantApiSettingsSchema,
  imageSettingsSchema,
  projectIdentifier,
} from './contracts';

const handle = z.string().regex(/^hairuibo-safe-storage:[a-f0-9-]{36}$/i);
const savedSchema = z
  .object({
    port: z.number().int().min(1024).max(65535),
    image: z.object({ baseUrl: z.string(), model: z.string(), handle: handle.nullable() }),
    assistantApi: z
      .object({
        provider: assistantApiProviderSchema,
        baseUrl: z.string(),
        model: z.string(),
        handle: handle.nullable(),
      })
      .optional(),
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
  })
  .strict()
  .transform(({ assistantPromptRoute: _retiredPromptRoute, ...settings }) => settings);
type Saved = z.infer<typeof savedSchema>;
export type AgentPrincipal = Pick<Saved['clients'][number], 'id' | 'tools' | 'projectId'>;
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
    for (const client of this.saved.clients) {
      const secret = this.vault.read(client.handle);
      if (
        secret &&
        Buffer.byteLength(secret) === bytes.length &&
        timingSafeEqual(bytes, Buffer.from(secret))
      )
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
    // A saved secret must never silently travel to a changed host.
    if (
      requireKeyOnOriginChange &&
      new URL(prior.baseUrl).origin !== new URL(nextBaseUrl).origin &&
      !apiKey
    ) {
      throw new AgentError('IMAGE_KEY_REQUIRED', '更换接口域名时，请重新填写该接口的 API Key。');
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
    const isLoopback = new URL(parsed.baseUrl).protocol === 'http:';
    const originChanged = new URL(prior.baseUrl).origin !== new URL(parsed.baseUrl).origin;
    const nextHandle =
      originChanged && isLoopback && !parsed.apiKey
        ? null
        : this.updateEndpointCredential(prior, parsed.baseUrl, parsed.apiKey, !isLoopback);
    try {
      this.persist({
        ...this.saved,
        assistantApi: {
          provider: parsed.provider,
          baseUrl: parsed.baseUrl.replace(/\/+$/, ''),
          model: parsed.model,
          handle: nextHandle,
        },
      });
    } catch (error) {
      if (nextHandle && nextHandle !== prior.handle) this.vault.remove(nextHandle);
      throw error;
    }
    if (prior.handle && prior.handle !== nextHandle) this.vault.remove(prior.handle);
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
    const secret = saved.handle ? this.vault.read(saved.handle) : null;
    if (new URL(saved.baseUrl).protocol === 'https:' && !secret) {
      throw new AgentError('ASSISTANT_API_KEY_REQUIRED', '公网 AI 助手接口需要先填写 API Key。');
    }
    return {
      provider: saved.provider,
      baseUrl: saved.baseUrl,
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
    return { baseUrl, model, secret };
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
}
