/**
 * Settings IPC contracts — Pre-M14 G-03 (AI provider / model / credential management).
 *
 * Product source: 总设置 → API 管理 (api-management-design.md).
 * - Prompt API = ONE language-model configuration (address, optional key, one model name).
 * - Video API = several providers, each with models, one default, enable/disable, delete.
 *
 * Rules enforced by this contract:
 * - A secret travels Renderer → Main exactly once (`credential-set`) and is never returned,
 *   logged or exported; views only say whether a key is configured and its status.
 * - Every channel requires a trusted sender. All errors are structured with Chinese messages.
 * - Nothing here is project-scoped: provider settings live in the AppRegistry database.
 */

export const SETTINGS_CHANNELS = {
  PROMPT_API_GET: 'hairuibo:settings:prompt-api-get',
  PROMPT_API_SAVE: 'hairuibo:settings:prompt-api-save',
  PROMPT_API_CLEAR: 'hairuibo:settings:prompt-api-clear',
  PROVIDER_LIST: 'hairuibo:settings:provider-list',
  PROVIDER_SAVE: 'hairuibo:settings:provider-save',
  PROVIDER_SET_ENABLED: 'hairuibo:settings:provider-set-enabled',
  PROVIDER_SET_DEFAULT: 'hairuibo:settings:provider-set-default',
  PROVIDER_DELETE: 'hairuibo:settings:provider-delete',
  PROVIDER_TEST: 'hairuibo:settings:provider-test',
  MODEL_LIST: 'hairuibo:settings:model-list',
  MODEL_SAVE: 'hairuibo:settings:model-save',
  MODEL_SET_ENABLED: 'hairuibo:settings:model-set-enabled',
  MODEL_SET_DEFAULT: 'hairuibo:settings:model-set-default',
  MODEL_DELETE: 'hairuibo:settings:model-delete',
  CREDENTIAL_SET: 'hairuibo:settings:credential-set',
  CREDENTIAL_CLEAR: 'hairuibo:settings:credential-clear',
  CREDENTIAL_STATUS: 'hairuibo:settings:credential-status',
  SECURE_STORAGE_STATUS: 'hairuibo:settings:secure-storage-status',
} as const;

/** Channels that change stored configuration. */
export const SETTINGS_WRITE_CHANNELS: readonly string[] = [
  SETTINGS_CHANNELS.PROMPT_API_SAVE,
  SETTINGS_CHANNELS.PROMPT_API_CLEAR,
  SETTINGS_CHANNELS.PROVIDER_SAVE,
  SETTINGS_CHANNELS.PROVIDER_SET_ENABLED,
  SETTINGS_CHANNELS.PROVIDER_SET_DEFAULT,
  SETTINGS_CHANNELS.PROVIDER_DELETE,
  SETTINGS_CHANNELS.MODEL_SAVE,
  SETTINGS_CHANNELS.MODEL_SET_ENABLED,
  SETTINGS_CHANNELS.MODEL_SET_DEFAULT,
  SETTINGS_CHANNELS.MODEL_DELETE,
  SETTINGS_CHANNELS.CREDENTIAL_SET,
  SETTINGS_CHANNELS.CREDENTIAL_CLEAR,
];

export type SettingsPurpose = 'PROMPT' | 'VIDEO';
export type SettingsProviderMode = 'CLOUD' | 'LOCAL' | 'PRIVATE' | 'PARTNER' | 'CUSTOM';
export type SettingsConnectionStatus =
  | 'UNTESTED'
  | 'CONNECTED'
  | 'AUTH_INVALID'
  | 'PERMISSION_DENIED'
  | 'URL_INVALID'
  | 'NETWORK_ERROR'
  | 'MODEL_UNAVAILABLE'
  | 'QUOTA_EXCEEDED'
  | 'NO_CREDENTIAL'
  | 'UNSUPPORTED_PROTOCOL';

export interface SettingsModelView {
  readonly modelProfileId: string;
  readonly modelId: string;
  readonly displayName: string;
  readonly capabilities: readonly string[];
  readonly enabled: boolean;
}

export interface SettingsCredentialStatus {
  /** A key is stored. The key itself is never returned. */
  readonly configured: boolean;
  readonly status: 'PENDING' | 'VERIFIED' | 'INVALID' | 'EXPIRED' | null;
  readonly updatedAt: string | null;
}

export interface SettingsProviderView {
  readonly providerId: string;
  readonly purpose: SettingsPurpose;
  readonly providerType: string;
  readonly displayName: string;
  readonly baseUrl: string | null;
  readonly providerMode: SettingsProviderMode;
  readonly enabled: boolean;
  readonly isDefault: boolean;
  readonly defaultModelId: string | null;
  readonly models: readonly SettingsModelView[];
  readonly credential: SettingsCredentialStatus;
  /** A key is needed for this provider to count as connected (everything except LOCAL). */
  readonly credentialRequired: boolean;
  readonly connection: {
    readonly status: SettingsConnectionStatus;
    /** Simplified Chinese label of the status. */
    readonly label: string;
    readonly testedAt: string | null;
  };
  readonly updatedAt: string;
}

// ---- Requests ---------------------------------------------------------------------

export type SettingsPromptApiGetRequest = Record<string, never>;

export interface SettingsPromptApiSaveRequest {
  readonly baseUrl: string;
  readonly modelName: string;
  /** A local model on this machine: no key needed. Default false. */
  readonly local?: boolean;
  readonly providerType?: 'OPENAI' | 'OPENAI_COMPATIBLE' | 'LM_STUDIO';
}

export type SettingsPromptApiClearRequest = Record<string, never>;

export interface SettingsProviderListRequest {
  readonly purpose?: SettingsPurpose;
}

export interface SettingsProviderSaveRequest {
  /** Omit to create; give it to update a Video API provider. */
  readonly providerId?: string;
  readonly providerType: string;
  readonly displayName: string;
  readonly baseUrl: string | null;
  readonly providerMode?: SettingsProviderMode;
  readonly enabled?: boolean;
}

export interface SettingsProviderSetEnabledRequest {
  readonly providerId: string;
  readonly enabled: boolean;
}

export interface SettingsProviderIdRequest {
  readonly providerId: string;
}

export interface SettingsProviderDeleteRequest {
  readonly providerId: string;
  /** Must be `true`: deleting is an explicit, confirmed operation. */
  readonly confirm: boolean;
}

export interface SettingsModelSaveRequest {
  readonly providerId: string;
  /** Give it to rename/update an existing model. */
  readonly modelProfileId?: string;
  readonly modelId: string;
  readonly displayName: string;
  readonly capabilities: readonly string[];
  readonly enabled?: boolean;
}

export interface SettingsModelSetEnabledRequest {
  readonly modelProfileId: string;
  readonly enabled: boolean;
}

export interface SettingsModelSetDefaultRequest {
  readonly providerId: string;
  readonly modelProfileId: string;
}

export interface SettingsModelIdRequest {
  readonly modelProfileId: string;
}

export interface SettingsCredentialSetRequest {
  readonly providerId: string;
  /** The API key. Accepted once, stored in OS-protected storage, never returned. */
  readonly secret: string;
}

// ---- Responses ----------------------------------------------------------------------

export interface SettingsPromptApiGetResponse {
  /** null = no language model configured yet. */
  readonly config: SettingsProviderView | null;
  readonly secureStorageAvailable: boolean;
}

export interface SettingsProviderListResponse {
  readonly records: readonly SettingsProviderView[];
}

export interface SettingsRemovedResponse {
  readonly removed: boolean;
}

export interface SettingsModelListResponse {
  readonly providerId: string;
  readonly records: readonly SettingsModelView[];
}

export interface SettingsCredentialStatusResponse extends SettingsCredentialStatus {
  readonly providerId: string;
}

export interface SettingsProviderTestResponse {
  readonly provider: SettingsProviderView;
  readonly status: SettingsConnectionStatus;
  readonly label: string;
  /** How many models the endpoint reported, when it answered. */
  readonly reportedModelCount: number | null;
}

export interface SettingsSecureStorageStatusResponse {
  readonly available: boolean;
}

export interface SettingsIpcRequestMap {
  'hairuibo:settings:prompt-api-get': SettingsPromptApiGetRequest;
  'hairuibo:settings:prompt-api-save': SettingsPromptApiSaveRequest;
  'hairuibo:settings:prompt-api-clear': SettingsPromptApiClearRequest;
  'hairuibo:settings:provider-list': SettingsProviderListRequest;
  'hairuibo:settings:provider-save': SettingsProviderSaveRequest;
  'hairuibo:settings:provider-set-enabled': SettingsProviderSetEnabledRequest;
  'hairuibo:settings:provider-set-default': SettingsProviderIdRequest;
  'hairuibo:settings:provider-delete': SettingsProviderDeleteRequest;
  'hairuibo:settings:provider-test': SettingsProviderIdRequest;
  'hairuibo:settings:model-list': SettingsProviderIdRequest;
  'hairuibo:settings:model-save': SettingsModelSaveRequest;
  'hairuibo:settings:model-set-enabled': SettingsModelSetEnabledRequest;
  'hairuibo:settings:model-set-default': SettingsModelSetDefaultRequest;
  'hairuibo:settings:model-delete': SettingsModelIdRequest;
  'hairuibo:settings:credential-set': SettingsCredentialSetRequest;
  'hairuibo:settings:credential-clear': SettingsProviderIdRequest;
  'hairuibo:settings:credential-status': SettingsProviderIdRequest;
  'hairuibo:settings:secure-storage-status': Record<string, never>;
}

export interface SettingsIpcResponseMap {
  'hairuibo:settings:prompt-api-get': SettingsPromptApiGetResponse;
  'hairuibo:settings:prompt-api-save': SettingsProviderView;
  'hairuibo:settings:prompt-api-clear': SettingsRemovedResponse;
  'hairuibo:settings:provider-list': SettingsProviderListResponse;
  'hairuibo:settings:provider-save': SettingsProviderView;
  'hairuibo:settings:provider-set-enabled': SettingsProviderView;
  'hairuibo:settings:provider-set-default': SettingsProviderView;
  'hairuibo:settings:provider-delete': SettingsRemovedResponse;
  'hairuibo:settings:provider-test': SettingsProviderTestResponse;
  'hairuibo:settings:model-list': SettingsModelListResponse;
  'hairuibo:settings:model-save': SettingsModelView;
  'hairuibo:settings:model-set-enabled': SettingsModelView;
  'hairuibo:settings:model-set-default': SettingsProviderView;
  'hairuibo:settings:model-delete': SettingsRemovedResponse;
  'hairuibo:settings:credential-set': SettingsCredentialStatusResponse;
  'hairuibo:settings:credential-clear': SettingsCredentialStatusResponse;
  'hairuibo:settings:credential-status': SettingsCredentialStatusResponse;
  'hairuibo:settings:secure-storage-status': SettingsSecureStorageStatusResponse;
}
