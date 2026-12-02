/**
 * Prompt API: ONE language-model configuration (address, optional key, one model name), independent of
 * the Video API. The real connection test is bound to the SAVED configuration, so 测试连接 saves what
 * is filled in first. The key travels to the main process exactly once and is never read back.
 */
import { useState } from 'react';
import { Dialog } from '../shell/Dialog';
import { describeIpcError } from '../shell/ipc-error';
import { useApiSettings } from './ApiSettingsProvider';
import { ApiStatus } from './ApiStatus';
import { defaultModelOf, isLocalAddress, sameApiOrigin, statusHint } from './api-status';
import type { SettingsConnectionStatus } from '@hairuibo/ipc-contracts';
import './api-settings.css';

interface TestResult {
  readonly status: SettingsConnectionStatus;
  readonly label: string;
}

export function PromptApiDialog({
  onClose,
  sourceControls,
  cli = false,
}: {
  readonly onClose: () => void;
  sourceControls?: React.ReactNode;
  cli?: boolean;
}): React.ReactElement {
  const { prompt, secureStorageAvailable, reload } = useApiSettings();
  const savedModel = prompt ? (defaultModelOf(prompt)?.modelId ?? '') : '';
  const [base, setBase] = useState(prompt?.baseUrl ?? '');
  const [model, setModel] = useState(savedModel);
  const [key, setKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<TestResult | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  const dirty =
    base.trim() !== (prompt?.baseUrl ?? '') || model.trim() !== savedModel || key !== '';
  const hasKey = prompt?.credential.configured === true &&
    sameApiOrigin(prompt.baseUrl ?? undefined, base);
  const busy = testing || saving;
  const shown: TestResult | null = result ?? (!dirty && prompt ? prompt.connection : null);

  /** Validates the form and stores it; resolves the provider id of the saved configuration. */
  const persist = async (): Promise<string | null> => {
    if (!base.trim()) {
      setError('请先填写 API 地址');
      return null;
    }
    if (!model.trim()) {
      setError('请先填写模型名称');
      return null;
    }
    const api = window.hairuiboAPI;
    const view = await api.savePromptApiConfig({
      baseUrl: base.trim(),
      modelName: model.trim(),
      local: isLocalAddress(base),
    });
    if (key) {
      await api.setAiCredential({ providerId: view.providerId, secret: key });
      setKey('');
    }
    // A pasted call address (…/chat/completions) is stored as its Base URL: show what was kept.
    if (view.baseUrl) setBase(view.baseUrl);
    return view.providerId;
  };

  const save = (): void => {
    setError('');
    setSavedAt(null);
    setSaving(true);
    persist()
      .then(async (providerId) => {
        if (providerId === null) return;
        await reload();
        setSavedAt(new Date());
      })
      .catch((reason: unknown) => setError(describeIpcError(reason)))
      .finally(() => setSaving(false));
  };

  const test = (): void => {
    setError('');
    setTesting(true);
    persist()
      .then(async (providerId) => {
        if (providerId === null) return;
        const tested = await window.hairuiboAPI.testAiProvider({ providerId });
        setResult({ status: tested.status, label: tested.label });
        await reload();
      })
      .catch((reason: unknown) => setError(describeIpcError(reason)))
      .finally(() => setTesting(false));
  };

  const keyPlaceholder = hasKey ? '已保存（留空则保持不变）' : '粘贴 API Key；本地语言模型可不填';
  const failed = shown && !testing && shown.status !== 'CONNECTED' && shown.status !== 'UNTESTED';

  /** Whether the configuration is stored — independent of any connection test. */
  const saveState: {
    readonly tone: 'ok' | 'idle' | 'bad';
    readonly text: string;
    readonly note: string;
  } = saving
    ? { tone: 'idle', text: '保存中…', note: '' }
    : dirty
      ? {
          tone: 'bad',
          text: '有未保存的修改',
          note: '点“保存”后才会生效；“保存并测试”也会先保存。',
        }
      : savedAt
        ? {
            tone: 'ok',
            text: `已保存 · ${savedAt.toLocaleTimeString('zh-CN', { hour12: false })}`,
            note: '下次打开这里会显示同样的内容；是否连得通请看下面的连接状态。',
          }
        : prompt
          ? {
              tone: 'ok',
              text: '已保存',
              note: `${hasKey ? 'API Key 已保存在本机系统凭据库' : '未保存 API Key'}；是否连得通请看下面的连接状态。`,
            }
          : { tone: 'idle', text: '尚未保存', note: '填写后点“保存”。' };

  return (
    <Dialog
      title={sourceControls ? '生成来源' : '调用 Prompt API'}
      {...(sourceControls
        ? {}
        : { lead: '用于提示词生成、剧本理解、导演推理等语言模型调用，与 Video API 独立。' })}
      busy={busy}
      onClose={onClose}
      backdropClass="api-dlg"
      dataOdId="api-dialog-prompt"
      footer={
        <>
          {!cli && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
              {sourceControls || (savedAt && !dirty) ? '关闭' : '取消'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={cli ? onClose : save}
          >
            {cli ? '完成' : '保存'}
          </button>
        </>
      }
    >
      {sourceControls}
      <div hidden={cli}>
        <div className="field">
          <label htmlFor="pa-base">API 地址</label>
          <input
            className="input mono"
            id="pa-base"
            value={base}
            placeholder="https://你的接口地址/v1"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setBase(event.target.value)}
          />
          <span className="hint">
            填写接口的 Base URL（OpenAI 兼容格式，如 https://modelservice.jdcloud.com/v1）；
            粘贴完整调用地址（…/chat/completions）也可以，会自动还原为 Base
            URL。本地语言模型填本机地址（localhost 或 127.0.0.1）即可。
          </span>
        </div>
        <div className="field">
          <label htmlFor="pa-key">API Key</label>
          <div className="row2">
            <input
              className="input mono"
              id="pa-key"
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
            API Key 属于敏感信息，仅保存在本机系统凭据库，不会明文长期显示；本地语言模型的 API Key
            可选。
          </span>
          {!secureStorageAvailable && (
            <span className="hint" style={{ color: 'var(--danger)' }}>
              当前系统无法加密保存 API Key，云端接口的密钥将无法保存。
            </span>
          )}
        </div>
        <div className="field">
          <label htmlFor="pa-model">模型</label>
          <input
            className="input mono"
            id="pa-model"
            value={model}
            placeholder="填写模型名称，如 DeepSeek-V4.1-Flash-1017"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setModel(event.target.value)}
          />
        </div>
        <div className="field" data-od-id="api-save-status">
          <label>保存状态</label>
          <div className="statusrow">
            <span className={`api-st ${saveState.tone}`} role="status">
              <i />
              {saveState.text}
            </span>
          </div>
          {saveState.note && <span className="hint">{saveState.note}</span>}
        </div>
        <div className="field" data-od-id="api-connection-status">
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
            测试会先保存当前填写的内容，再检查接口：有模型列表的接口只读取列表；没有模型列表的接口
            （如京东云 JoyMaaS）会发送一次极小的对话请求（最多回答 1 个字）。测试结果不影响
            “生成提示词”——保存后即可使用。
          </span>
        </div>
      </div>
      {error && !cli && (
        <div className="err" role="alert">
          {error}
        </div>
      )}
    </Dialog>
  );
}
