/** Presentation helpers for AI provider connection state (labels come from the main process). */
import type {
  SettingsConnectionStatus,
  SettingsModelView,
  SettingsProviderView,
} from '@hairuibo/ipc-contracts';

export type ApiStatusTone = 'ok' | 'idle' | 'bad';

export function statusTone(status: SettingsConnectionStatus): ApiStatusTone {
  if (status === 'CONNECTED') return 'ok';
  if (status === 'UNTESTED' || status === 'NO_CREDENTIAL') return 'idle';
  return 'bad';
}

/** One-line explanation shown under a failed test; the label itself comes from the backend. */
const STATUS_HINTS: Readonly<Record<SettingsConnectionStatus, string>> = {
  UNTESTED: '',
  CONNECTED: '',
  AUTH_INVALID: '请检查 API Key 是否填写完整、是否已被停用',
  URL_INVALID: '接口没有认出这个地址，请检查 API 地址（填 Base URL，或完整的调用地址）',
  NETWORK_ERROR: '网络连接失败，请检查网络或代理后重试',
  MODEL_UNAVAILABLE:
    '接口已连通，但它当前不提供这个模型：模型名称不对，或该 Key 无权使用 / 模型尚未开放。设置已保存',
  PERMISSION_DENIED: '当前 Key 没有使用该模型的权限',
  QUOTA_EXCEEDED: '账户余额不足或已超出配额，请到厂商控制台查看',
  NO_CREDENTIAL: '请先填写 API Key',
  UNSUPPORTED_PROTOCOL: '该接口协议暂不受支持',
};

export function statusHint(status: SettingsConnectionStatus): string {
  return STATUS_HINTS[status];
}

/** The model the provider uses by default (its default model profile, else the first one). */
export function defaultModelOf(provider: SettingsProviderView): SettingsModelView | null {
  return (
    provider.models.find((model) => model.modelProfileId === provider.defaultModelId) ??
    provider.models[0] ??
    null
  );
}

/** `host` of an API address for compact display. */
export function hostOf(baseUrl: string | null): string {
  return (baseUrl ?? '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** A plain-http address to this machine is a local model; everything else follows the cloud rules. */
export function isLocalAddress(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl.trim());
    return url.protocol === 'http:' && LOOPBACK.has(url.hostname);
  } catch {
    return false;
  }
}

export function sameApiOrigin(saved: string | undefined, edited: string): boolean {
  if (!saved) return false;
  try { return new URL(saved).origin === new URL(edited).origin; } catch { return false; }
}
