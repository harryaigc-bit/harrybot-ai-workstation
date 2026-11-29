/**
 * Settings IPC handlers — Pre-M14 G-03 (AI provider / model / credential management).
 *
 * Thin handlers over AiProviderSettingsService (existing M02 AppRegistry tables):
 * - every channel requires an application window as sender;
 * - every request is validated against an exact schema (unknown fields are refused);
 * - the API key enters once through `credential-set`, goes straight into OS-protected storage
 *   and is never returned, logged or placed in an error;
 * - connection tests run in the main process only, against the address the user configured;
 * - errors leave as IpcRejectionError (code + Chinese message + bounded context).
 */

import { BrowserWindow, app, net, safeStorage, type IpcMainInvokeEvent } from 'electron';
import {
  SETTINGS_CHANNELS as C,
  toIpcRejection,
  type SettingsIpcRequestMap,
  type SettingsIpcResponseMap,
} from '@hairuibo/ipc-contracts';
import { AI_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import {
  AiProviderSettingsService,
  type ConnectionTestContext,
  type ConnectionTestResult,
  type CredentialVault,
} from '@hairuibo/database';
import { legacyIpcMain as ipcMain } from './legacy-ipc-boundary';
import { getRegistryDatabase } from './project-session-access';
import { createCredentialVault } from '../settings/credential-vault';
import { testProviderConnection } from '../settings/provider-connection-tester';

type RegistryDb = Awaited<ReturnType<typeof getRegistryDatabase>>;

export interface SettingsIpcDeps {
  isTrustedSender(sender: unknown): boolean;
  getRegistryDb(): Promise<RegistryDb>;
  vault(): CredentialVault;
  testConnection(context: ConnectionTestContext): Promise<ConnectionTestResult>;
}

function defaultDeps(): SettingsIpcDeps {
  let vault: CredentialVault | null = null;
  return {
    isTrustedSender: (sender) =>
      BrowserWindow.getAllWindows().some(
        (window) => !window.isDestroyed() && window.webContents === sender,
      ),
    getRegistryDb: getRegistryDatabase,
    vault: () => {
      vault ??= createCredentialVault({
        safeStorage,
        userDataPath: () => app.getPath('userData'),
      });
      return vault;
    },
    testConnection: (context) =>
      testProviderConnection(context, { fetchImpl: (url, init) => net.fetch(url, init) }),
  };
}

// ---- Exact request schemas -----------------------------------------------------------

type FieldKind = 'string' | 'boolean' | 'object' | 'stringOrNull' | 'stringArray';
interface Schema {
  readonly required?: Readonly<Record<string, FieldKind>>;
  readonly optional?: Readonly<Record<string, FieldKind>>;
}

function bad(message: string, field?: string): HairuiboError {
  return new HairuiboError(
    AI_ERROR_CODES.AI_SETTINGS_REQUEST_INVALID,
    message,
    field ? { field } : undefined,
  );
}

function matches(kind: FieldKind, value: unknown): boolean {
  switch (kind) {
    case 'string':
      return typeof value === 'string';
    case 'boolean':
      return typeof value === 'boolean';
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'stringOrNull':
      return value === null || typeof value === 'string';
    case 'stringArray':
      return Array.isArray(value) && value.every((item) => typeof item === 'string');
  }
}

function validate(request: unknown, schema: Schema): Record<string, unknown> {
  if (typeof request !== 'object' || request === null || Array.isArray(request)) {
    throw bad('请求参数无效：必须是对象');
  }
  const record = request as Record<string, unknown>;
  const required = schema.required ?? {};
  const optional = schema.optional ?? {};
  for (const key of Object.keys(record)) {
    if (!(key in required) && !(key in optional)) {
      throw bad('请求参数无效：包含不支持的字段', key.slice(0, 48));
    }
  }
  for (const [key, kind] of Object.entries(required)) {
    if (!matches(kind, record[key])) throw bad(`请求参数无效：${key} 缺失或类型不正确`, key);
  }
  for (const [key, kind] of Object.entries(optional)) {
    if (record[key] !== undefined && !matches(kind, record[key])) {
      throw bad(`请求参数无效：${key} 类型不正确`, key);
    }
  }
  return record;
}

const NONE: Schema = {};
const PROVIDER_ID: Schema = { required: { providerId: 'string' } };
const MODEL_ID: Schema = { required: { modelProfileId: 'string' } };

// ---- Registration ----------------------------------------------------------------------

type Channel = keyof SettingsIpcRequestMap & string;

/** Register the settings channels. Returns a disposer (tests). */
export function registerSettingsHandlers(deps: SettingsIpcDeps = defaultDeps()): () => void {
  const handle = <TChannel extends Channel>(
    channel: TChannel,
    schema: Schema,
    run: (
      service: AiProviderSettingsService,
      request: SettingsIpcRequestMap[TChannel],
    ) => Promise<SettingsIpcResponseMap[TChannel]> | SettingsIpcResponseMap[TChannel],
  ): void => {
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, rawRequest: unknown) => {
      try {
        if (!deps.isTrustedSender(event.sender)) {
          throw new HairuiboError(AI_ERROR_CODES.AI_SETTINGS_SENDER_INVALID, '请求来源无效');
        }
        const request = validate(rawRequest ?? {}, schema);
        const service = new AiProviderSettingsService(await deps.getRegistryDb(), deps.vault());
        return await run(service, request as unknown as SettingsIpcRequestMap[TChannel]);
      } catch (error) {
        throw toIpcRejection(error);
      }
    });
  };

  handle(C.PROMPT_API_GET, NONE, (service) => ({
    config: service.getPromptApi(),
    secureStorageAvailable: service.secureStorageAvailable(),
  }));
  handle(
    C.PROMPT_API_SAVE,
    {
      required: { baseUrl: 'string', modelName: 'string' },
      optional: { local: 'boolean', providerType: 'string' },
    },
    (service, r) => service.savePromptApi(r),
  );
  handle(C.PROMPT_API_CLEAR, NONE, (service) => service.clearPromptApi());

  handle(C.PROVIDER_LIST, { optional: { purpose: 'string' } }, (service, r) => {
    const purpose: unknown = r.purpose;
    if (purpose !== undefined && purpose !== 'PROMPT' && purpose !== 'VIDEO') {
      throw bad('请求参数无效：purpose 只能是 PROMPT 或 VIDEO', 'purpose');
    }
    return { records: service.listProviders(r.purpose) };
  });
  handle(
    C.PROVIDER_SAVE,
    {
      required: { providerType: 'string', displayName: 'string', baseUrl: 'stringOrNull' },
      optional: { providerId: 'string', providerMode: 'string', enabled: 'boolean' },
    },
    (service, r) => service.saveVideoProvider(r as never),
  );
  handle(
    C.PROVIDER_SET_ENABLED,
    { required: { providerId: 'string', enabled: 'boolean' } },
    (service, r) => service.setProviderEnabled(r.providerId, r.enabled),
  );
  handle(C.PROVIDER_SET_DEFAULT, PROVIDER_ID, (service, r) =>
    service.setDefaultVideoProvider(r.providerId),
  );
  handle(
    C.PROVIDER_DELETE,
    { required: { providerId: 'string', confirm: 'boolean' } },
    (service, r) => service.deleteProvider(r.providerId, r.confirm),
  );
  handle(C.PROVIDER_TEST, PROVIDER_ID, async (service, r) => {
    const context = service.getTestContext(r.providerId);
    const result = await deps.testConnection(context);
    const provider = service.recordConnectionResult(r.providerId, result);
    return {
      provider,
      status: provider.connection.status,
      label: provider.connection.label,
      reportedModelCount: result.reportedModelCount,
    };
  });

  handle(C.MODEL_LIST, PROVIDER_ID, (service, r) => ({
    providerId: r.providerId,
    records: service.listModels(r.providerId),
  }));
  handle(
    C.MODEL_SAVE,
    {
      required: {
        providerId: 'string',
        modelId: 'string',
        displayName: 'string',
        capabilities: 'stringArray',
      },
      optional: { modelProfileId: 'string', enabled: 'boolean' },
    },
    (service, r) => service.saveModel(r as never),
  );
  handle(
    C.MODEL_SET_ENABLED,
    { required: { modelProfileId: 'string', enabled: 'boolean' } },
    (service, r) => service.setModelEnabled(r.modelProfileId, r.enabled),
  );
  handle(
    C.MODEL_SET_DEFAULT,
    { required: { providerId: 'string', modelProfileId: 'string' } },
    (service, r) => service.setDefaultModel(r.providerId, r.modelProfileId),
  );
  handle(C.MODEL_DELETE, MODEL_ID, (service, r) => service.deleteModel(r.modelProfileId));

  handle(
    C.CREDENTIAL_SET,
    { required: { providerId: 'string', secret: 'string' } },
    (service, r) => ({
      providerId: r.providerId,
      ...service.setCredential(r.providerId, r.secret),
    }),
  );
  handle(C.CREDENTIAL_CLEAR, PROVIDER_ID, (service, r) => ({
    providerId: r.providerId,
    ...service.clearCredential(r.providerId),
  }));
  handle(C.CREDENTIAL_STATUS, PROVIDER_ID, (service, r) => ({
    providerId: r.providerId,
    ...service.credentialStatus(r.providerId),
  }));
  handle(C.SECURE_STORAGE_STATUS, NONE, (service) => ({
    available: service.secureStorageAvailable(),
  }));

  return () => {
    for (const channel of Object.values(C)) ipcMain.removeHandler(channel);
  };
}
