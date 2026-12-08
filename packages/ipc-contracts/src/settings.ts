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
  readonly credentialRequired: boolean;
  readonly connection: {
    readonly status: SettingsConnectionStatus;
    readonly label: string;
    readonly testedAt: string | null;
  };
  readonly updatedAt: string;
}
export type SettingsPromptApiGetRequest = Record<string, never>;
export interface SettingsPromptApiSaveRequest {
  readonly baseUrl: string;
  readonly modelName: string;
  readonly local?: boolean;
  readonly providerType?: 'OPENAI' | 'OPENAI_COMPATIBLE' | 'LM_STUDIO';
}
export type SettingsPromptApiClearRequest = Record<string, never>;
export interface SettingsProviderListRequest {
  readonly purpose?: SettingsPurpose;
}
export interface SettingsProviderSaveRequest {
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
  readonly confirm: boolean;
}
export interface SettingsModelSaveRequest {
  readonly providerId: string;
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
  readonly secret: string;
}
export interface SettingsPromptApiGetResponse {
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
