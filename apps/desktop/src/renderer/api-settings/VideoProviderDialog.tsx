/**
 * Video API provider: 新增配置 / 配置详情. Providers are free-form (name, address, optional key, one
 * default model): the backend has no catalogue of official vendors, so the dialog offers a custom
 * (https) interface and a local (loopback) service. The connection test is bound to the SAVED
 * configuration, so 测试连接 saves what is filled in first.
 */
import { useState } from 'react';
import type {
  SettingsConnectionStatus,
  SettingsProviderMode,
  SettingsProviderView,
} from '@hairuibo/ipc-contracts';
import { Dialog } from '../shell/Dialog';
import { describeIpcError } from '../shell/ipc-error';
import { useApiSettings } from './ApiSettingsProvider';
import { ApiStatus } from './ApiStatus';
import { defaultModelOf, sameApiOrigin, statusHint } from './api-status';
import './api-settings.css';

const VIDEO_CAPABILITIES: readonly string[] = ['VIDEO_GENERATION'];

interface VideoKind {
  readonly id: 'CUSTOM' | 'LOCAL';
  readonly label: string;
  readonly providerType: string;
  readonly mode: SettingsProviderMode;
  readonly addressHint: string;
  readonly placeholder: string;
}

const CUSTOM_KIND: VideoKind = {
  id: 'CUSTOM',
  label: '自定义视频接口',
  providerType: 'CUSTOM_VIDEO',
  mode: 'CUSTOM',
  addressHint: '必须使用 https 地址，接口需兼容该服务商的视频生成协议。',
  placeholder: 'https://your-gateway.example.com/v1',
};

const LOCAL_KIND: VideoKind = {
  id: 'LOCAL',
  label: '本地视频服务',
  providerType: 'LOCAL_VIDEO',
  mode: 'LOCAL',
  addressHint: '本地服务的地址必须指向本机（localhost 或 127.0.0.1）。',
  placeholder: 'http://127.0.0.1:8188',
};

const VIDEO_KINDS: readonly VideoKind[] = [CUSTOM_KIND, LOCAL_KIND];

function kindOf(provider: SettingsProviderView | null): VideoKind {
  return provider?.providerMode === 'LOCAL' ? LOCAL_KIND : CUSTOM_KIND;
}

interface TestResult {
  readonly status: SettingsConnectionStatus;
  readonly label: string;
}

export interface VideoProviderDialogProps {
  /** The provider to manage, or null to add a new one. */
  readonly providerId: string | null;
  readonly onClose: () => void;
}

export function VideoProviderDialog({
  providerId,
  onClose,
}: VideoProviderDialogProps): React.ReactElement {
  const { reload, secureStorageAvailable, video } = useApiSettings();
  // A provider created by an earlier 保存并测试 in this dialog: later saves update it, never duplicate it.
  const [createdId, setCreatedId] = useState<string | null>(null);
  const activeId = providerId ?? createdId;
  // Re-resolved on every render so enabling / choosing the default shows the fresh state.
  const existing = video.find((item) => item.providerId === activeId) ?? null;
  const savedModel = existing ? defaultModelOf(existing) : null;
  const [kind, setKind] = useState<VideoKind>(kindOf(existing));
  const [name, setName] = useState(existing?.displayName ?? '');
  const [base, setBase] = useState(existing?.baseUrl ?? '');
  const [model, setModel] = useState(savedModel?.modelId ?? '');
  const [key, setKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<TestResult | null>(null);

  const local = kind.id === 'LOCAL';
  const dirty =
    !existing ||
    name.trim() !== existing.displayName ||
    base.trim() !== (existing.baseUrl ?? '') ||
    model.trim() !== (savedModel?.modelId ?? '') ||
    key !== '';
  const busy = testing || saving;
  const shown: TestResult | null = result ?? (dirty ? null : existing.connection);

  /** Validates the form and stores provider, key and default model; resolves the provider id. */
  const persist = async (): Promise<string | null> => {
    if (!name.trim()) {
      setError('请填写配置名称');
      return null;
    }
    if (!base.trim()) {
      setError('请填写 API 地址');
      return null;
    }
    const api = window.hairuiboAPI;
    const saved = await api.saveAiVideoProvider({
      ...(activeId ? { providerId: activeId } : {}),
      providerType: existing?.providerType ?? kind.providerType,
      displayName: name.trim(),
      baseUrl: base.trim(),
      providerMode: existing ? existing.providerMode : kind.mode,
    });
    setCreatedId(saved.providerId);
    if (key) {
      await api.setAiCredential({ providerId: saved.providerId, secret: key });
      setKey('');
    }
    const wanted = model.trim();
    if (wanted && wanted !== savedModel?.modelId) {
      const modelView = await api.saveAiModel({
        providerId: saved.providerId,
        ...(savedModel ? { modelProfileId: savedModel.modelProfileId } : {}),
        modelId: wanted,
        displayName: wanted,
        capabilities: savedModel?.capabilities.length
          ? savedModel.capabilities
          : VIDEO_CAPABILITIES,
        enabled: true,
      });
      await api.setAiDefaultModel({
        providerId: saved.providerId,
        modelProfileId: modelView.modelProfileId,
      });
    }
    return saved.providerId;
  };

  const run = (task: () => Promise<void>, flag: (value: boolean) => void): void => {
    setError('');
    flag(true);
    task()
      .catch((reason: unknown) => setError(describeIpcError(reason)))
      .finally(() => flag(false));
  };

  const save = (): void =>
    run(async () => {
      const providerId = await persist();
      if (providerId === null) return;
      await reload();
      onClose();
    }, setSaving);

  const test = (): void =>
    run(async () => {
      const providerId = await persist();
      if (providerId === null) return;
      const tested = await window.hairuiboAPI.testAiProvider({ providerId });
      setResult({ status: tested.status, label: tested.label });
      await reload();
    }, setTesting);

  const toggleEnabled = (enabled: boolean): void =>
    run(async () => {
      if (!existing) return;
      await window.hairuiboAPI.setAiProviderEnabled({ providerId: existing.providerId, enabled });
      await reload();
    }, setSaving);

  const makeDefault = (): void =>
    run(async () => {
      if (!existing) return;
      await window.hairuiboAPI.setAiDefaultVideoProvider({ providerId: existing.providerId });
      await reload();
    }, setSaving);

  const remove = (): void =>
    run(async () => {
      if (!existing) return;
      await window.hairuiboAPI.deleteAiProvider({ providerId: existing.providerId, confirm: true });
      await reload();
      onClose();
    }, setSaving);

  const hasKey = existing?.credential.configured === true &&
    sameApiOrigin(existing.baseUrl ?? undefined, base);
  const failed = shown && !testing && shown.status !== 'CONNECTED' && shown.status !== 'UNTESTED';
  const keyPlaceholder = hasKey
    ? '已保存（留空则保持不变）'
    : local
      ? '本地服务通常不需要（可选）'
      : '粘贴 API Key';

  return (
    <Dialog
      title={existing ? 'Video API · 配置详情' : '新增 Video API 配置'}
      lead="用于生成视频的模型接口，与 Prompt API 独立。"
      busy={busy}
      onClose={onClose}
      backdropClass="api-dlg"
      dataOdId="api-dialog-video"
      footer={
        <>
          {existing && (
            <span className="left">
              {confirmDelete ? (
                <button type="button" className="danger-t" disabled={busy} onClick={remove}>
                  确认删除这条配置？
                </button>
              ) : (
                <button
                  type="button"
                  className="danger-t"
                  disabled={busy}
                  onClick={() => setConfirmDelete(true)}
                >
                  删除配置
                </button>
              )}
            </span>
          )}
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
            保存
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="ap-kind">接口类型</label>
        <span className="select-wrap">
          <select
            className="select"
            id="ap-kind"
            value={kind.id}
            disabled={Boolean(existing) || busy}
            onChange={(event) =>
              setKind(VIDEO_KINDS.find((item) => item.id === event.target.value) ?? kind)
            }
          >
            {VIDEO_KINDS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </span>
      </div>
      <div className="field">
        <label htmlFor="ap-name">配置名称</label>
        <input
          className="input"
          id="ap-name"
          value={name}
          placeholder={local ? '例如 本机视频服务' : '例如 公司内部网关'}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="ap-base">{local ? '本地 API 地址' : 'Base URL'}</label>
        <input
          className="input mono"
          id="ap-base"
          value={base}
          placeholder={kind.placeholder}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setBase(event.target.value)}
        />
        <span className="hint">{kind.addressHint}</span>
      </div>
      <div className="field">
        <label htmlFor="ap-key">API Key{local ? '（可选）' : ''}</label>
        <div className="row2">
          <input
            className="input mono"
            id="ap-key"
            type={showKey ? 'text' : 'password'}
            value={key}
            placeholder={keyPlaceholder}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setKey(event.target.value)}
          />
          <button
            type="button"
            className="btn btn-secondary sm"
            aria-pressed={showKey}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setShowKey((current) => !current)}
          >
            {showKey ? '隐藏' : '显示'}
          </button>
        </div>
        <span className="hint">
          API Key 属于敏感信息，仅保存在本机系统凭据库，不会明文长期显示。
        </span>
        {!secureStorageAvailable && !local && (
          <span className="hint" style={{ color: 'var(--danger)' }}>
            当前系统无法加密保存 API Key，云端接口的密钥将无法保存。
          </span>
        )}
      </div>
      <div className="field">
        <label htmlFor="ap-model">默认模型</label>
        <input
          className="input mono"
          id="ap-model"
          value={model}
          placeholder="填写模型名"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setModel(event.target.value)}
        />
        <span className="hint">由你填写该服务里的模型名；工作站不会自动获取模型列表。</span>
      </div>
      <div className="field">
        <label>连接状态</label>
        <div className="statusrow">
          {testing ? (
            <ApiStatus status="UNTESTED" label="" testing />
          ) : shown ? (
            <ApiStatus status={shown.status} label={shown.label} />
          ) : (
            <ApiStatus status="UNTESTED" label="未测试" />
          )}
          <span className="grow" />
          <button type="button" className="btn btn-secondary sm" disabled={busy} onClick={test}>
            {testing ? '测试中…' : dirty ? '保存并测试' : '测试连接'}
          </button>
        </div>
        {failed && <div className="why">{statusHint(shown.status)}</div>}
        <span className="hint">
          目前连接检测只支持兼容 OpenAI
          协议的接口，视频接口会显示“该类型暂不支持自动连接测试”，不影响保存；检测不会发送生成请求，并会先保存当前填写的内容。
        </span>
      </div>
      {existing && (
        <div className="field">
          <label>启用与默认</label>
          <div className="acts">
            <label className="switch" title="禁用后保留配置，但不参与业务页面 Provider 选择">
              <input
                type="checkbox"
                aria-label="启用"
                checked={existing.enabled}
                disabled={busy}
                onChange={(event) => toggleEnabled(event.target.checked)}
              />
              <i />
            </label>
            <span className="hint" style={{ margin: 0 }}>
              {existing.enabled ? '已启用' : '已禁用（保留配置，不参与选择）'}
            </span>
            {existing.isDefault ? (
              <span className="tag solid">默认</span>
            ) : (
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={busy || !existing.enabled}
                onClick={makeDefault}
              >
                设为默认
              </button>
            )}
          </div>
        </div>
      )}
      {error && (
        <div className="err" role="alert">
          {error}
        </div>
      )}
    </Dialog>
  );
}
