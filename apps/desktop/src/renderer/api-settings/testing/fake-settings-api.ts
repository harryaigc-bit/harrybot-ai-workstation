/**
 * Stateful in-memory stand-in for the AI settings Preload methods, with the contract's shapes and the
 * main-process rules that matter to the UI (https unless a loopback LOCAL provider, deletion needs
 * confirm, keys are write-only and only a status comes back). Test support only.
 */
import { vi } from 'vitest';
import type {
  SettingsConnectionStatus,
  SettingsModelView,
  SettingsProviderMode,
  SettingsProviderView,
} from '@hairuibo/ipc-contracts';

const LABELS: Readonly<Record<SettingsConnectionStatus, string>> = {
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

export function rejection(message: string): Error {
  return new Error(JSON.stringify({ code: 'HAIRUIBO_AI_E_0001', message }));
}

interface Stored {
  providerId: string;
  purpose: 'PROMPT' | 'VIDEO';
  providerType: string;
  displayName: string;
  baseUrl: string | null;
  providerMode: SettingsProviderMode;
  enabled: boolean;
  defaultModelId: string | null;
  models: SettingsModelView[];
  status: SettingsConnectionStatus;
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- test helper; the mock shape is the inferred type
export function createFakeSettingsApi(options: { secureStorage?: boolean } = {}) {
  const records: Stored[] = [];
  const secrets = new Map<string, string>();
  let defaultVideo: string | null = null;
  let sequence = 0;
  const secure = options.secureStorage !== false;

  const view = (record: Stored): SettingsProviderView => ({
    providerId: record.providerId,
    purpose: record.purpose,
    providerType: record.providerType,
    displayName: record.displayName,
    baseUrl: record.baseUrl,
    providerMode: record.providerMode,
    enabled: record.enabled,
    isDefault: record.purpose === 'VIDEO' && defaultVideo === record.providerId,
    defaultModelId: record.defaultModelId,
    models: record.models,
    credential: secrets.has(record.providerId)
      ? { configured: true, status: 'PENDING', updatedAt: '2026-10-20T00:00:00.000Z' }
      : { configured: false, status: null, updatedAt: null },
    credentialRequired: record.providerMode !== 'LOCAL',
    connection: { status: record.status, label: LABELS[record.status], testedAt: null },
    updatedAt: '2026-10-20T00:00:00.000Z',
  });

  const find = (providerId: string): Stored => {
    const record = records.find((item) => item.providerId === providerId);
    if (!record) throw rejection('服务商配置不存在');
    return record;
  };

  function checkUrl(raw: string, mode: SettingsProviderMode): string {
    let url: URL;
    try {
      url = new URL(raw.trim());
    } catch {
      throw rejection('API 地址格式不正确');
    }
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (mode === 'LOCAL' && !loopback)
      throw rejection('本地模型的地址必须指向本机（localhost 或 127.0.0.1）');
    if (url.protocol === 'http:' && !(mode === 'LOCAL' && loopback)) {
      throw rejection('云端服务必须使用 https 地址；仅本地模型可使用本机 http 地址');
    }
    return url.toString().replace(/\/$/, '');
  }

  const api = {
    getPromptApiConfig: vi.fn(async () => ({
      config: (() => {
        const prompt = records.find((item) => item.purpose === 'PROMPT');
        return prompt ? view(prompt) : null;
      })(),
      secureStorageAvailable: secure,
    })),
    savePromptApiConfig: vi.fn(
      async (request: { baseUrl: string; modelName: string; local?: boolean }) => {
        const mode: SettingsProviderMode = request.local === true ? 'LOCAL' : 'CLOUD';
        const baseUrl = checkUrl(request.baseUrl, mode);
        let record = records.find((item) => item.purpose === 'PROMPT');
        const changed = !record || record.baseUrl !== baseUrl;
        if (!record) {
          record = {
            providerId: `prompt-${++sequence}`,
            purpose: 'PROMPT',
            providerType: 'OPENAI_COMPATIBLE',
            displayName: '语言模型',
            baseUrl,
            providerMode: mode,
            enabled: true,
            defaultModelId: null,
            models: [],
            status: 'UNTESTED',
          };
          records.push(record);
        }
        record.baseUrl = baseUrl;
        record.providerMode = mode;
        const profile: SettingsModelView = {
          modelProfileId: `m-${++sequence}`,
          modelId: request.modelName,
          displayName: request.modelName,
          capabilities: ['TEXT_GENERATION'],
          enabled: true,
        };
        record.models = [profile];
        record.defaultModelId = profile.modelProfileId;
        if (changed) record.status = 'UNTESTED';
        return view(record);
      },
    ),
    clearPromptApiConfig: vi.fn(async () => ({ removed: true })),
    listAiProviders: vi.fn(async () => ({
      records: records.filter((item) => item.purpose === 'VIDEO').map(view),
    })),
    saveAiVideoProvider: vi.fn(
      async (request: {
        providerId?: string;
        providerType: string;
        displayName: string;
        baseUrl: string | null;
        providerMode?: SettingsProviderMode;
        enabled?: boolean;
      }) => {
        const mode = request.providerMode ?? 'CLOUD';
        const baseUrl = request.baseUrl === null ? null : checkUrl(request.baseUrl, mode);
        if (request.providerId) {
          const record = find(request.providerId);
          record.displayName = request.displayName;
          record.baseUrl = baseUrl;
          record.providerMode = mode;
          return view(record);
        }
        const record: Stored = {
          providerId: `video-${++sequence}`,
          purpose: 'VIDEO',
          providerType: request.providerType,
          displayName: request.displayName,
          baseUrl,
          providerMode: mode,
          enabled: request.enabled !== false,
          defaultModelId: null,
          models: [],
          status: 'UNTESTED',
        };
        records.push(record);
        if (defaultVideo === null) defaultVideo = record.providerId;
        return view(record);
      },
    ),
    setAiProviderEnabled: vi.fn(async (request: { providerId: string; enabled: boolean }) => {
      const record = find(request.providerId);
      record.enabled = request.enabled;
      return view(record);
    }),
    setAiDefaultVideoProvider: vi.fn(async (request: { providerId: string }) => {
      const record = find(request.providerId);
      if (!record.enabled) throw rejection('已停用的服务商不能设为默认');
      defaultVideo = record.providerId;
      return view(record);
    }),
    deleteAiProvider: vi.fn(async (request: { providerId: string; confirm: boolean }) => {
      if (request.confirm !== true) throw rejection('删除配置需要二次确认');
      const index = records.findIndex((item) => item.providerId === request.providerId);
      if (index < 0) throw rejection('服务商配置不存在');
      records.splice(index, 1);
      secrets.delete(request.providerId);
      if (defaultVideo === request.providerId) defaultVideo = null;
      return { removed: true };
    }),
    testAiProvider: vi.fn(async (request: { providerId: string }) => {
      const record = find(request.providerId);
      const key = secrets.get(request.providerId);
      let status: SettingsConnectionStatus = 'CONNECTED';
      // Like the real tester: only OpenAI-compatible protocol types have a probe.
      if (!['OPENAI', 'OPENAI_COMPATIBLE', 'LM_STUDIO'].includes(record.providerType)) {
        status = 'UNSUPPORTED_PROTOCOL';
      } else if (record.providerMode !== 'LOCAL' && key === undefined) status = 'NO_CREDENTIAL';
      else if (key === 'bad-key') status = 'AUTH_INVALID';
      record.status = status;
      return { provider: view(record), status, label: LABELS[status], reportedModelCount: 1 };
    }),
    listAiModels: vi.fn(async (request: { providerId: string }) => ({
      providerId: request.providerId,
      records: find(request.providerId).models,
    })),
    saveAiModel: vi.fn(
      async (request: {
        providerId: string;
        modelProfileId?: string;
        modelId: string;
        displayName: string;
        capabilities: readonly string[];
        enabled?: boolean;
      }) => {
        const record = find(request.providerId);
        const profile: SettingsModelView = {
          modelProfileId: request.modelProfileId ?? `m-${++sequence}`,
          modelId: request.modelId,
          displayName: request.displayName,
          capabilities: request.capabilities,
          enabled: request.enabled !== false,
        };
        record.models = [
          ...record.models.filter((item) => item.modelProfileId !== profile.modelProfileId),
          profile,
        ];
        return profile;
      },
    ),
    setAiModelEnabled: vi.fn(),
    setAiDefaultModel: vi.fn(async (request: { providerId: string; modelProfileId: string }) => {
      const record = find(request.providerId);
      record.defaultModelId = request.modelProfileId;
      return view(record);
    }),
    deleteAiModel: vi.fn(),
    setAiCredential: vi.fn(async (request: { providerId: string; secret: string }) => {
      if (!secure) throw rejection('当前系统无法加密保存 API Key');
      find(request.providerId);
      secrets.set(request.providerId, request.secret);
      return {
        providerId: request.providerId,
        configured: true,
        status: 'PENDING',
        updatedAt: null,
      };
    }),
    clearAiCredential: vi.fn(),
    getAiCredentialStatus: vi.fn(),
    getSecureStorageStatus: vi.fn(async () => ({ available: secure })),
  };

  return { api, secrets, records };
}
