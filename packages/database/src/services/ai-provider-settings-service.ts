/**
 * AI Provider Settings Service — Pre-M14 G-03
 *
 * Management of AI providers, models and credentials for the approved 总设置 → API 管理
 * design, on top of the EXISTING M02 AppRegistry tables (t_ai_provider_profile,
 * t_ai_model_profile, t_credential_reference, t_app_setting). No new tables.
 *
 * Product rules (api-management-design.md):
 * - Prompt API and Video API are independent. Prompt API = ONE language-model configuration
 *   (Base URL, optional key, one model name, a connection status). Video API = several
 *   providers, each with models, one default, enable/disable and delete.
 * - Saving does not mean tested: any change to the address, key or model returns the
 *   connection state to "not tested".
 * - A cloud provider without a key is never "connected".
 *
 * Security rules:
 * - The secret never touches SQLite, logs, errors or any returned view. Only a
 *   `hairuibo-safe-storage:<uuid>` handle is stored (the exact handle the Prompt credential
 *   reader consumes); the bytes live in an OS-encrypted file written by the injected vault.
 * - If secure storage is unavailable the key is refused — there is no plaintext fallback.
 * - Base URLs follow the planning gateway's rules: https, or http only for a LOCAL provider on
 *   a loopback host; no user-info, query or fragment.
 */

import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { AI_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import {
  AI_MODEL_CAPABILITIES,
  isCloudProviderHost,
  requiresPublicProviderHost,
  type AICredentialStatus,
  type AIModelCapability,
  type AIProviderMode,
} from '@hairuibo/shared-types';
import { AIModelProfileRepository } from '../registry/ai-model-profile-repository';
import { AIProviderProfileRepository } from '../registry/ai-provider-profile-repository';
import { AppSettingRepository, SETTING_KEYS } from '../registry/app-setting-repository';
import { CredentialReferenceRepository } from '../registry/credential-reference-repository';

// ---- Public types ------------------------------------------------------------

export type AiSettingsPurpose = 'PROMPT' | 'VIDEO';

/** Connection state shown next to a provider (Simplified Chinese labels live in the UI contract). */
export const AI_CONNECTION_STATUSES = [
  'UNTESTED',
  'CONNECTED',
  'AUTH_INVALID',
  'PERMISSION_DENIED',
  'URL_INVALID',
  'NETWORK_ERROR',
  'MODEL_UNAVAILABLE',
  'QUOTA_EXCEEDED',
  'NO_CREDENTIAL',
  'UNSUPPORTED_PROTOCOL',
] as const;
export type AiConnectionStatus = (typeof AI_CONNECTION_STATUSES)[number];

/** Chinese label for each connection state. */
export const AI_CONNECTION_LABELS: Readonly<Record<AiConnectionStatus, string>> = {
  UNTESTED: '未测试',
  CONNECTED: '已连接',
  AUTH_INVALID: 'API Key 无效',
  PERMISSION_DENIED: '权限不足',
  URL_INVALID: 'API 地址错误',
  NETWORK_ERROR: '网络异常',
  MODEL_UNAVAILABLE: '模型不可用',
  QUOTA_EXCEEDED: '余额或配额异常',
  NO_CREDENTIAL: '未填写 API Key',
  UNSUPPORTED_PROTOCOL: '该类型暂不支持自动连接测试',
};

/** OS-protected secret storage (implemented in the main process with Electron safeStorage). */
export interface CredentialVault {
  isAvailable(): boolean;
  /** Encrypt and persist; returns the handle stored in t_credential_reference. */
  store(secret: string): string;
  /** Decrypt; null when missing/unreadable. Main process only. */
  read(handle: string): string | null;
  /** Remove the stored bytes (idempotent). */
  remove(handle: string): void;
}

export interface ModelSettingsView {
  readonly modelProfileId: string;
  readonly modelId: string;
  readonly displayName: string;
  readonly capabilities: readonly AIModelCapability[];
  readonly enabled: boolean;
}

export interface CredentialStatusView {
  /** A key is stored (never the key itself). */
  readonly configured: boolean;
  readonly status: AICredentialStatus | null;
  readonly updatedAt: string | null;
}

export interface ProviderSettingsView {
  readonly providerId: string;
  readonly purpose: AiSettingsPurpose;
  readonly providerType: string;
  readonly displayName: string;
  readonly baseUrl: string | null;
  readonly providerMode: AIProviderMode;
  readonly enabled: boolean;
  readonly isDefault: boolean;
  readonly defaultModelId: string | null;
  readonly models: readonly ModelSettingsView[];
  readonly credential: CredentialStatusView;
  /** A key is required for this provider to be "connected" (everything except LOCAL). */
  readonly credentialRequired: boolean;
  readonly connection: {
    readonly status: AiConnectionStatus;
    readonly label: string;
    readonly testedAt: string | null;
  };
  readonly updatedAt: string;
}

export interface SaveVideoProviderInput {
  readonly providerId?: string;
  readonly providerType: string;
  readonly displayName: string;
  readonly baseUrl: string | null;
  readonly providerMode?: AIProviderMode;
  readonly enabled?: boolean;
}

export interface SavePromptApiInput {
  readonly baseUrl: string;
  readonly modelName: string;
  /** Local models do not need a key. Default: false (cloud). */
  readonly local?: boolean;
  readonly providerType?: 'OPENAI' | 'OPENAI_COMPATIBLE' | 'LM_STUDIO';
}

export interface SaveModelInput {
  readonly providerId: string;
  readonly modelProfileId?: string;
  readonly modelId: string;
  readonly displayName: string;
  readonly capabilities: readonly AIModelCapability[];
  readonly enabled?: boolean;
}

export interface ConnectionTestContext {
  readonly providerId: string;
  readonly purpose: AiSettingsPurpose;
  readonly providerType: string;
  readonly providerMode: AIProviderMode;
  readonly baseUrl: string | null;
  readonly credentialRequired: boolean;
  /** Main process only. Never returned across IPC. */
  readonly secret: string | null;
  readonly modelIds: readonly string[];
  readonly testedModelId: string | null;
}

export interface ConnectionTestResult {
  readonly status: AiConnectionStatus;
  /** Number of models the endpoint reported (bounded), when known. */
  readonly reportedModelCount: number | null;
}

// ---- Constants -----------------------------------------------------------------

/** Provider types the planning gateway speaks (and the only ones with an automatic test). */
export const PROMPT_PROTOCOL_PROVIDER_TYPES = ['OPENAI', 'OPENAI_COMPATIBLE', 'LM_STUDIO'] as const;

const CREDENTIAL_PREFIX = 'hairuibo-safe-storage:';
const MAX_NAME = 80;
const MAX_MODEL_ID = 160;
const MAX_URL = 300;
const MAX_SECRET = 4096;
const PROVIDER_TYPE_PATTERN = /^[A-Z][A-Z0-9_]{1,31}$/;
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const PROMPT_REQUIRED_CAPABILITIES: readonly AIModelCapability[] = [
  'TEXT_GENERATION',
  'STRUCTURED_OUTPUT',
];

interface ProviderMeta {
  purpose?: AiSettingsPurpose;
  defaultModelId?: string;
  connection?: { status: AiConnectionStatus; testedAt: string; fingerprint: string };
}

// ---- Errors -----------------------------------------------------------------------

function invalid(message: string, field?: string): HairuiboError {
  return new HairuiboError(
    AI_ERROR_CODES.AI_SETTINGS_REQUEST_INVALID,
    message,
    field ? { field } : undefined,
  );
}

function notFound(providerId: string): HairuiboError {
  return new HairuiboError(AI_ERROR_CODES.AI_PROVIDER_NOT_FOUND, '服务商配置不存在', {
    providerId,
  });
}

// ---- Validation (exported for the IPC layer and tests) -----------------------------------

/** Validate and normalize a provider base URL (same rules as the planning gateway). */
export function validateProviderBaseUrl(raw: unknown, mode: AIProviderMode): string {
  const bad = (message: string): HairuiboError =>
    new HairuiboError(AI_ERROR_CODES.AI_PROVIDER_BASE_URL_INVALID, message, {
      field: 'baseUrl',
    });
  if (typeof raw !== 'string' || raw.trim().length === 0) throw bad('请填写 API 地址');
  const text = raw.trim();
  if (text.length > MAX_URL) throw bad('API 地址过长');
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw bad('API 地址格式不正确');
  }
  if (url.username || url.password) throw bad('API 地址中不能包含用户名或密码');
  if (text.includes('?') || text.includes('#')) throw bad('API 地址中不能包含查询参数或锚点');
  const loopback = LOOPBACK_HOSTS.includes(url.hostname);
  if (requiresPublicProviderHost(mode) && !isCloudProviderHost(url.hostname)) {
    throw bad('内网服务需要使用私有部署模式。');
  }
  if (mode === 'LOCAL' && !loopback) {
    throw bad('本地模型的地址必须指向本机（localhost 或 127.0.0.1）');
  }
  if (url.protocol === 'http:') {
    if (!(mode === 'LOCAL' && loopback)) {
      throw bad('云端服务必须使用 https 地址；仅本地模型可使用本机 http 地址');
    }
  } else if (url.protocol !== 'https:') {
    throw bad('API 地址必须以 https:// 开头');
  }
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url.toString().replace(/\/$/, '');
}

/** Endpoint paths people paste instead of the Base URL (the docs show the full call address). */
const PROMPT_ENDPOINT_SUFFIX = /\/(?:chat\/completions|messages|models)$/i;

/**
 * The Base URL of a Prompt API (OpenAI-compatible): the same validation, but a pasted call address
 * such as `https://modelservice.jdcloud.com/v1/chat/completions` is reduced to its Base URL
 * (`https://modelservice.jdcloud.com/v1`), so both spellings configure the same service.
 */
export function normalizePromptApiBaseUrl(raw: unknown, mode: AIProviderMode): string {
  return normalizeCompatibleApiBaseUrl(raw, mode, 'PROMPT');
}

/** Shared address validation for the OpenAI-compatible connection probe. */
export function normalizeCompatibleApiBaseUrl(
  raw: unknown,
  mode: AIProviderMode,
  _purpose: AiSettingsPurpose,
): string {
  const base = validateProviderBaseUrl(raw, mode);
  const url = new URL(base);
  url.pathname = url.pathname.replace(PROMPT_ENDPOINT_SUFFIX, '');
  return url.toString().replace(/\/$/, '');
}

function validateText(value: unknown, field: string, label: string, max: number): string {
  if (typeof value !== 'string') throw invalid(`${label}必须是文字`, field);
  const text = value.trim();
  if (text.length === 0) throw invalid(`${label}不能为空`, field);
  if (text.length > max) throw invalid(`${label}不能超过 ${max} 个字符`, field);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(text)) throw invalid(`${label}包含不允许的控制字符`, field);
  return text;
}

function validateCapabilities(value: unknown): AIModelCapability[] {
  if (!Array.isArray(value) || value.length === 0)
    throw invalid('请至少选择一项模型能力', 'capabilities');
  const result: AIModelCapability[] = [];
  for (const item of value) {
    if (!(AI_MODEL_CAPABILITIES as readonly unknown[]).includes(item)) {
      throw new HairuiboError(AI_ERROR_CODES.AI_MODEL_CAPABILITY_INVALID, '模型能力无效', {
        field: 'capabilities',
      });
    }
    if (!result.includes(item as AIModelCapability)) result.push(item as AIModelCapability);
  }
  return result;
}

function validateSecret(value: unknown): string {
  if (typeof value !== 'string') throw invalid('API Key 必须是文字', 'secret');
  const secret = value.trim();
  if (secret.length === 0) {
    throw new HairuiboError(AI_ERROR_CODES.AI_CREDENTIAL_INVALID, 'API Key 不能为空', {
      field: 'secret',
    });
  }
  // eslint-disable-next-line no-control-regex
  if (secret.length > MAX_SECRET || /[\r\n\u0000]/.test(secret)) {
    throw new HairuiboError(AI_ERROR_CODES.AI_CREDENTIAL_INVALID, 'API Key 格式不正确', {
      field: 'secret',
    });
  }
  return secret;
}

function parseMeta(metadata: string | null): ProviderMeta {
  if (metadata === null) return {};
  try {
    const parsed: unknown = JSON.parse(metadata);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

// ---- Service ------------------------------------------------------------------------

type ProviderRow = NonNullable<ReturnType<AIProviderProfileRepository['findById']>>;

export class AiProviderSettingsService {
  private readonly providers: AIProviderProfileRepository;
  private readonly models: AIModelProfileRepository;
  private readonly credentials: CredentialReferenceRepository;
  private readonly settings: AppSettingRepository;

  constructor(
    private readonly db: Database.Database,
    private readonly vault: CredentialVault,
  ) {
    this.providers = new AIProviderProfileRepository(db);
    this.models = new AIModelProfileRepository(db);
    this.credentials = new CredentialReferenceRepository(db);
    this.settings = new AppSettingRepository(db);
  }

  secureStorageAvailable(): boolean {
    return this.vault.isAvailable();
  }

  // ---- Prompt API (single language-model configuration) ----

  /** The single Prompt API configuration, or null when none is configured. */
  getPromptApi(): ProviderSettingsView | null {
    const row = this.allProviders().find((p) => this.purposeOf(p) === 'PROMPT');
    return row === undefined ? null : this.view(row);
  }

  /** Create or update the single Prompt API configuration; resets the connection state. */
  savePromptApi(input: SavePromptApiInput): ProviderSettingsView {
    const local = input.local === true;
    const mode: AIProviderMode = local ? 'LOCAL' : 'CLOUD';
    const providerType = input.providerType ?? 'OPENAI_COMPATIBLE';
    if (!(PROMPT_PROTOCOL_PROVIDER_TYPES as readonly string[]).includes(providerType)) {
      throw invalid('语言模型接口类型不受支持', 'providerType');
    }
    const baseUrl = normalizePromptApiBaseUrl(input.baseUrl, mode);
    const modelName = validateText(input.modelName, 'modelName', '模型名称', MAX_MODEL_ID);

    return this.changeCredentialReferences((detach) => {
      const existing = this.allProviders().find((p) => this.purposeOf(p) === 'PROMPT');
      const keepConnection =
        existing !== undefined &&
        existing.providerType === providerType &&
        existing.baseUrl === baseUrl &&
        existing.providerMode === mode &&
        this.models.findByProviderId(existing.id).some((m) => m.modelId === modelName);
      let provider: ProviderRow;
      if (existing === undefined) {
        provider = this.providers.create({
          providerType,
          name: this.uniqueName('prompt'),
          displayName: '语言模型',
          baseUrl,
          providerMode: mode,
          enabled: true,
          metadata: JSON.stringify({ purpose: 'PROMPT' } satisfies ProviderMeta),
        });
      } else {
        if (this.credentialDestinationChanged(existing, baseUrl, mode)) detach(existing.id);
        provider = this.providers.update(existing.id, {
          providerType,
          baseUrl,
          providerMode: mode,
          enabled: true,
        });
      }
      this.replaceSingleModel(provider.id, modelName);
      if (!keepConnection) this.resetConnection(provider.id);
      return this.view(this.requireProvider(provider.id));
    });
  }

  /** Remove the Prompt API configuration completely (provider, model, key). */
  clearPromptApi(): { readonly removed: boolean } {
    const existing = this.allProviders().find((p) => this.purposeOf(p) === 'PROMPT');
    if (existing === undefined) return { removed: false };
    this.removeProviderInternal(existing.id);
    return { removed: true };
  }

  // ---- Video API (several providers) ----

  listProviders(purpose?: AiSettingsPurpose): readonly ProviderSettingsView[] {
    return this.allProviders()
      .filter((p) => purpose === undefined || this.purposeOf(p) === purpose)
      .map((p) => this.view(p));
  }

  getProvider(providerId: string): ProviderSettingsView {
    return this.view(this.requireProvider(providerId));
  }

  saveVideoProvider(input: SaveVideoProviderInput): ProviderSettingsView {
    const displayName = validateText(input.displayName, 'displayName', '服务商名称', MAX_NAME);
    if (typeof input.providerType !== 'string' || !PROVIDER_TYPE_PATTERN.test(input.providerType)) {
      throw invalid('服务商类型无效', 'providerType');
    }
    const mode: AIProviderMode = input.providerMode ?? 'CLOUD';
    if (!['CLOUD', 'LOCAL', 'PRIVATE', 'PARTNER', 'CUSTOM'].includes(mode)) {
      throw new HairuiboError(AI_ERROR_CODES.AI_PROVIDER_MODE_INVALID, '服务商模式无效');
    }
    const baseUrl = input.baseUrl === null ? null : validateProviderBaseUrl(input.baseUrl, mode);

    return this.changeCredentialReferences((detach) => {
      if (input.providerId === undefined) {
        const created = this.providers.create({
          providerType: input.providerType,
          name: this.uniqueName('video'),
          displayName,
          ...(baseUrl !== null ? { baseUrl } : {}),
          providerMode: mode,
          enabled: input.enabled !== false,
          metadata: JSON.stringify({ purpose: 'VIDEO' } satisfies ProviderMeta),
        });
        if (this.listProviders('VIDEO').filter((p) => p.enabled).length === 1 && created.enabled) {
          this.settings.set(SETTING_KEYS.AI_DEFAULT_VIDEO_PROVIDER, created.id);
        }
        return this.view(this.requireProvider(created.id));
      }
      const existing = this.requireProvider(input.providerId);
      if (this.purposeOf(existing) !== 'VIDEO') {
        throw new HairuiboError(
          AI_ERROR_CODES.AI_PROVIDER_PURPOSE_INVALID,
          '语言模型配置请通过“语言模型”设置修改',
        );
      }
      if (this.credentialDestinationChanged(existing, baseUrl, mode)) detach(existing.id);
      const changedEndpoint =
        existing.providerType !== input.providerType ||
        existing.baseUrl !== baseUrl ||
        existing.providerMode !== mode;
      this.providers.update(existing.id, {
        providerType: input.providerType,
        displayName,
        baseUrl,
        providerMode: mode,
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      });
      if (changedEndpoint) this.resetConnection(existing.id);
      this.repairDefault();
      return this.view(this.requireProvider(existing.id));
    });
  }

  setProviderEnabled(providerId: string, enabled: boolean): ProviderSettingsView {
    const provider = this.requireProvider(providerId);
    this.providers.setEnabled(provider.id, enabled);
    if (this.purposeOf(provider) === 'VIDEO') this.repairDefault();
    return this.view(this.requireProvider(providerId));
  }

  /** Make an ENABLED video provider the default. */
  setDefaultVideoProvider(providerId: string): ProviderSettingsView {
    const provider = this.requireProvider(providerId);
    if (this.purposeOf(provider) !== 'VIDEO') {
      throw new HairuiboError(
        AI_ERROR_CODES.AI_PROVIDER_PURPOSE_INVALID,
        '只有视频服务商可以设为默认',
      );
    }
    if (!provider.enabled) {
      throw new HairuiboError(AI_ERROR_CODES.AI_PROVIDER_DISABLED, '已停用的服务商不能设为默认', {
        providerId,
      });
    }
    this.settings.set(SETTING_KEYS.AI_DEFAULT_VIDEO_PROVIDER, provider.id);
    return this.view(provider);
  }

  /** Delete a provider with its models and key. `confirmed` must be true (explicit operation). */
  deleteProvider(providerId: string, confirmed: boolean): { readonly removed: boolean } {
    if (confirmed !== true) {
      throw new HairuiboError(
        AI_ERROR_CODES.AI_SETTINGS_CONFIRMATION_REQUIRED,
        '删除配置需要二次确认',
        { providerId },
      );
    }
    const provider = this.requireProvider(providerId);
    const purpose = this.purposeOf(provider);
    this.removeProviderInternal(provider.id);
    if (purpose === 'VIDEO') this.repairDefault();
    return { removed: true };
  }

  // ---- Models ----

  listModels(providerId: string): readonly ModelSettingsView[] {
    this.requireProvider(providerId);
    return this.modelViews(providerId);
  }

  saveModel(input: SaveModelInput): ModelSettingsView {
    const provider = this.requireProvider(input.providerId);
    const purpose = this.purposeOf(provider);
    if (purpose === 'PROMPT') {
      throw new HairuiboError(
        AI_ERROR_CODES.AI_PROVIDER_PURPOSE_INVALID,
        '语言模型只有一个模型名称，请通过“语言模型”设置修改',
      );
    }
    const modelId = validateText(input.modelId, 'modelId', '模型名称', MAX_MODEL_ID);
    const displayName = validateText(input.displayName, 'displayName', '显示名称', MAX_NAME);
    const capabilities = validateCapabilities(input.capabilities);
    return this.transaction(() => {
      const existing =
        input.modelProfileId !== undefined
          ? this.models.findById(input.modelProfileId)
          : this.models.findByProviderAndModelId(provider.id, modelId, true);
      let saved;
      if (input.modelProfileId !== undefined && existing === null) {
        throw new HairuiboError(AI_ERROR_CODES.AI_MODEL_NOT_FOUND, '模型不存在', {
          modelProfileId: input.modelProfileId,
        });
      }
      if (existing !== null && existing.providerId !== provider.id) {
        throw new HairuiboError(AI_ERROR_CODES.AI_MODEL_NOT_FOUND, '模型不存在', {
          modelProfileId: input.modelProfileId,
        });
      }
      if (existing === null) {
        saved = this.models.create({
          providerId: provider.id,
          modelId,
          displayName,
          capabilities,
          enabled: input.enabled !== false,
        });
        this.resetConnection(provider.id);
      } else {
        if (existing.modelId !== modelId) {
          const conflict = this.models.findByProviderAndModelId(provider.id, modelId, true);
          if (conflict !== null && conflict.id !== existing.id) {
            throw invalid('该服务商下已存在同名模型', 'modelId');
          }
        }
        const modelIdentityOrAvailabilityChanged =
          existing.deletedAt !== null ||
          existing.modelId !== modelId ||
          (input.enabled !== undefined && input.enabled !== existing.enabled);
        if (existing.deletedAt !== null) this.models.restore(existing.id);
        saved = this.models.update(existing.id, {
          modelId,
          displayName,
          capabilities,
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        });
        if (modelIdentityOrAvailabilityChanged) this.resetConnection(provider.id);
      }
      return this.toModelView(saved);
    });
  }

  setModelEnabled(modelProfileId: string, enabled: boolean): ModelSettingsView {
    const model = this.requireModel(modelProfileId);
    this.models.setEnabled(model.id, enabled);
    if (model.enabled !== enabled) this.resetConnection(model.providerId);
    return this.toModelView(this.requireModel(modelProfileId));
  }

  deleteModel(modelProfileId: string): { readonly removed: boolean } {
    const model = this.requireModel(modelProfileId);
    const provider = this.requireProvider(model.providerId);
    if (this.purposeOf(provider) === 'PROMPT') {
      throw new HairuiboError(
        AI_ERROR_CODES.AI_PROVIDER_PURPOSE_INVALID,
        '语言模型配置必须保留一个模型，请直接修改模型名称',
      );
    }
    this.models.softDelete(model.id);
    const meta = parseMeta(provider.metadata);
    if (meta.defaultModelId === model.id) {
      this.writeMeta(provider, { ...meta, defaultModelId: undefined });
    }
    this.resetConnection(provider.id);
    return { removed: true };
  }

  /** Choose the default model of a (video) provider; it must belong to it and be enabled. */
  setDefaultModel(providerId: string, modelProfileId: string): ProviderSettingsView {
    const provider = this.requireProvider(providerId);
    const model = this.requireModel(modelProfileId);
    if (model.providerId !== provider.id || !model.enabled) {
      throw new HairuiboError(AI_ERROR_CODES.AI_MODEL_NOT_FOUND, '该服务商下没有可用的此模型');
    }
    const meta = parseMeta(provider.metadata);
    this.writeMeta(provider, { ...meta, defaultModelId: model.id });
    this.resetConnection(provider.id);
    return this.view(this.requireProvider(providerId));
  }

  // ---- Credentials (the secret is accepted once and never returned) ----

  credentialStatus(providerId: string): CredentialStatusView {
    this.requireProvider(providerId);
    return this.credentialView(providerId);
  }

  setCredential(providerId: string, secretInput: unknown): CredentialStatusView {
    const provider = this.requireProvider(providerId);
    const secret = validateSecret(secretInput);
    if (!this.vault.isAvailable()) {
      throw new HairuiboError(
        AI_ERROR_CODES.AI_CREDENTIAL_STORAGE_UNAVAILABLE,
        '系统安全存储不可用，无法保存 API Key',
      );
    }
    // Store first; only after the bytes are safe is the reference switched over.
    const handle = this.vault.store(secret);
    try {
      this.changeCredentialReferences((detach) => {
        detach(provider.id);
        this.credentials.create({
          providerId: provider.id,
          credentialType: 'API_KEY',
          credentialRef: handle,
          status: 'PENDING',
        });
        this.resetConnection(provider.id);
      });
    } catch (error) {
      this.vault.remove(handle);
      throw error;
    }
    return this.credentialView(provider.id);
  }

  clearCredential(providerId: string): CredentialStatusView {
    const provider = this.requireProvider(providerId);
    this.changeCredentialReferences((detach) => {
      detach(provider.id);
      this.resetConnection(provider.id);
    });
    return this.credentialView(provider.id);
  }

  // ---- Connection testing support ----

  /** What the main-process tester needs. The secret stays in the main process. */
  getTestContext(providerId: string): ConnectionTestContext {
    const provider = this.requireProvider(providerId);
    const credential = this.credentials.findByProviderId(provider.id)[0] ?? null;
    const meta = parseMeta(provider.metadata);
    const models = this.models.findByProviderId(provider.id).filter((m) => m.enabled);
    const defaultModel = models.find((m) => m.id === meta.defaultModelId) ?? models[0] ?? null;
    return {
      providerId: provider.id,
      purpose: this.purposeOf(provider),
      providerType: provider.providerType,
      providerMode: provider.providerMode,
      baseUrl: provider.baseUrl,
      credentialRequired: provider.providerMode !== 'LOCAL',
      secret: credential === null ? null : this.vault.read(credential.credentialRef),
      modelIds: models.map((m) => m.modelId),
      testedModelId: defaultModel?.modelId ?? null,
    };
  }

  /** Store the result of a connection test; VERIFIED/INVALID on the key when it is meaningful. */
  recordConnectionResult(providerId: string, result: ConnectionTestResult): ProviderSettingsView {
    const provider = this.requireProvider(providerId);
    const meta = parseMeta(provider.metadata);
    this.writeMeta(provider, {
      ...meta,
      connection: {
        status: result.status,
        testedAt: new Date().toISOString(),
        fingerprint: this.fingerprint(provider.id),
      },
    });
    const credential = this.credentials.findByProviderId(provider.id)[0];
    if (credential !== undefined) {
      if (result.status === 'CONNECTED') this.credentials.updateStatus(credential.id, 'VERIFIED');
      else if (result.status === 'AUTH_INVALID' || result.status === 'PERMISSION_DENIED') {
        this.credentials.updateStatus(credential.id, 'INVALID');
      } else this.credentials.updateStatus(credential.id, 'PENDING');
    }
    return this.view(this.requireProvider(providerId));
  }

  // ---- Internals ----

  private allProviders(): ProviderRow[] {
    return this.providers.findMany({ limit: 500, orderBy: 'rowid ASC' }).records.slice();
  }

  private purposeOf(provider: ProviderRow): AiSettingsPurpose {
    const meta = parseMeta(provider.metadata);
    if (meta.purpose === 'PROMPT' || meta.purpose === 'VIDEO') return meta.purpose;
    const caps = this.models
      .findByProviderId(provider.id)
      .flatMap((m) => this.models.parseCapabilities(m));
    return caps.includes('VIDEO_GENERATION') ? 'VIDEO' : 'PROMPT';
  }

  private requireProvider(providerId: string): ProviderRow {
    const provider =
      typeof providerId === 'string' && providerId.length > 0
        ? this.providers.findById(providerId)
        : null;
    if (provider === null) throw notFound(String(providerId).slice(0, 64));
    return provider;
  }

  private requireModel(
    modelProfileId: string,
  ): NonNullable<ReturnType<AIModelProfileRepository['findById']>> {
    const model = typeof modelProfileId === 'string' ? this.models.findById(modelProfileId) : null;
    if (model === null) {
      throw new HairuiboError(AI_ERROR_CODES.AI_MODEL_NOT_FOUND, '模型不存在', {
        modelProfileId: String(modelProfileId).slice(0, 64),
      });
    }
    return model;
  }

  private uniqueName(prefix: string): string {
    return `${prefix}-${randomUUID().slice(0, 8)}`;
  }

  private credentialDestinationChanged(existing: ProviderRow, baseUrl: string | null, mode: AIProviderMode): boolean {
    if (existing.providerMode !== mode) return true;
    if (existing.baseUrl === baseUrl) return false;
    if (!existing.baseUrl || !baseUrl || !URL.canParse(existing.baseUrl)) return true;
    return new URL(existing.baseUrl).origin !== new URL(baseUrl).origin;
  }

  private changeCredentialReferences<T>(operation: (detach: (providerId: string) => void) => T): T {
    const retired: string[] = [];
    const result = this.transaction(() => operation((providerId) => {
      for (const old of this.credentials.findByProviderId(providerId)) {
        this.credentials.softDelete(old.id);
        retired.push(old.credentialRef);
      }
    }));
    for (const handle of retired) {
      try {
        this.vault.remove(handle);
      } catch {
        console.warn('Unable to remove a retired provider credential from secure storage.');
      }
    }
    return result;
  }

  private transaction<T>(run: () => T): T {
    return this.db.transaction(run)();
  }

  /** Exactly one live model with this name (re-using a soft-deleted row if present). */
  private replaceSingleModel(providerId: string, modelName: string): void {
    for (const model of this.models.findByProviderId(providerId)) {
      if (model.modelId !== modelName) this.models.softDelete(model.id);
    }
    const existing = this.models.findByProviderAndModelId(providerId, modelName, true);
    if (existing === null) {
      this.models.create({
        providerId,
        modelId: modelName,
        displayName: modelName,
        capabilities: PROMPT_REQUIRED_CAPABILITIES,
        enabled: true,
      });
    } else {
      if (existing.deletedAt !== null) this.models.restore(existing.id);
      this.models.update(existing.id, {
        enabled: true,
        capabilities: PROMPT_REQUIRED_CAPABILITIES,
      });
    }
  }

  private removeProviderInternal(providerId: string): void {
    this.changeCredentialReferences((detach) => {
      detach(providerId);
      for (const model of this.models.findByProviderId(providerId))
        this.models.softDelete(model.id);
      this.providers.softDelete(providerId);
    });
  }

  /** Keep the default video provider valid: enabled, existing; otherwise the next enabled one. */
  private repairDefault(): void {
    const video = this.allProviders().filter((p) => this.purposeOf(p) === 'VIDEO' && p.enabled);
    const current = this.settings.get(SETTING_KEYS.AI_DEFAULT_VIDEO_PROVIDER);
    if (current !== null && video.some((p) => p.id === current)) return;
    const next = video[0];
    if (next === undefined) this.settings.delete(SETTING_KEYS.AI_DEFAULT_VIDEO_PROVIDER);
    else this.settings.set(SETTING_KEYS.AI_DEFAULT_VIDEO_PROVIDER, next.id);
  }

  private writeMeta(provider: ProviderRow, meta: ProviderMeta): void {
    this.providers.update(provider.id, { metadata: JSON.stringify(meta) });
  }

  /** Changing address / key / model returns the state to "not tested" and un-verifies the key. */
  private resetConnection(providerId: string): void {
    const provider = this.requireProvider(providerId);
    const meta = parseMeta(provider.metadata);
    if (meta.connection !== undefined) {
      const rest: ProviderMeta = { ...meta };
      delete rest.connection;
      this.writeMeta(provider, rest);
    }
    for (const credential of this.credentials.findByProviderId(providerId)) {
      if (credential.status !== 'PENDING') this.credentials.updateStatus(credential.id, 'PENDING');
    }
  }

  private fingerprint(providerId: string): string {
    const provider = this.requireProvider(providerId);
    const credential = this.credentials.findByProviderId(providerId)[0];
    const models = this.models
      .findByProviderId(providerId)
      .filter((m) => m.enabled)
      .map((m) => m.modelId)
      .sort();
    return createHash('sha256')
      .update(
        JSON.stringify([
          provider.providerType,
          provider.baseUrl,
          provider.providerMode,
          credential?.id ?? null,
          models,
        ]),
      )
      .digest('hex');
  }

  private credentialView(providerId: string): CredentialStatusView {
    const credential = this.credentials.findByProviderId(providerId)[0];
    return credential === undefined
      ? { configured: false, status: null, updatedAt: null }
      : { configured: true, status: credential.status, updatedAt: credential.updatedAt };
  }

  private modelViews(providerId: string): ModelSettingsView[] {
    return this.models.findByProviderId(providerId).map((m) => this.toModelView(m));
  }

  private toModelView(
    model: NonNullable<ReturnType<AIModelProfileRepository['findById']>>,
  ): ModelSettingsView {
    return {
      modelProfileId: model.id,
      modelId: model.modelId,
      displayName: model.displayName,
      capabilities: this.models.parseCapabilities(model),
      enabled: model.enabled,
    };
  }

  private view(provider: ProviderRow): ProviderSettingsView {
    const meta = parseMeta(provider.metadata);
    const purpose = this.purposeOf(provider);
    const credential = this.credentialView(provider.id);
    const credentialRequired = provider.providerMode !== 'LOCAL';
    const models = this.modelViews(provider.id);
    let status: AiConnectionStatus = 'UNTESTED';
    let testedAt: string | null = null;
    if (
      meta.connection !== undefined &&
      meta.connection.fingerprint === this.fingerprint(provider.id)
    ) {
      status = meta.connection.status;
      testedAt = meta.connection.testedAt;
    }
    // A cloud provider without a key is never "connected".
    if (credentialRequired && !credential.configured && status === 'CONNECTED')
      status = 'NO_CREDENTIAL';
    const defaultVideo = this.settings.get(SETTING_KEYS.AI_DEFAULT_VIDEO_PROVIDER);
    return {
      providerId: provider.id,
      purpose,
      providerType: provider.providerType,
      displayName: provider.displayName,
      baseUrl: provider.baseUrl,
      providerMode: provider.providerMode,
      enabled: provider.enabled,
      isDefault: purpose === 'PROMPT' ? true : defaultVideo === provider.id,
      defaultModelId:
        meta.defaultModelId !== undefined &&
        models.some((m) => m.modelProfileId === meta.defaultModelId)
          ? meta.defaultModelId
          : null,
      models,
      credential,
      credentialRequired,
      connection: { status, label: AI_CONNECTION_LABELS[status], testedAt },
      updatedAt: provider.updatedAt,
    };
  }
}

/** The handle format shared with the Prompt credential reader. */
export function credentialHandleFor(id: string): string {
  return `${CREDENTIAL_PREFIX}${id}`;
}
