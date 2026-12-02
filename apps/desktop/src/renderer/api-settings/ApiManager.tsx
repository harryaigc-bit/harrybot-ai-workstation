import { sameApiOrigin } from '../api-settings/api-status';
/** 总设置 → API 管理: Studio cards (Assistant API, Prompt API, Video API, Fallback Image HTTP API). */
import { useEffect, useState } from 'react';
import type { SettingsProviderView } from '@hairuibo/ipc-contracts';
import type { AgentStatus, AssistantApiProvider, AssistantApiTestResult } from '../../shared/agent';
import { SettingsAlert } from '../settings/SettingsPrimitives';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { useApiSettings } from './ApiSettingsProvider';
import { ApiStatus, ApiStatusUnset } from './ApiStatus';
import { PromptApiDialog } from './PromptApiDialog';
import { VideoProviderDialog } from './VideoProviderDialog';
import { defaultModelOf, hostOf } from './api-status';
import './api-settings.css';

type OpenDialog =
  | { readonly kind: 'prompt' }
  | { readonly kind: 'video'; readonly providerId: string | null };

const ASSISTANT_PRESETS: Readonly<
  Record<
    AssistantApiProvider,
    { readonly label: string; readonly baseUrl: string; readonly modelHint: string }
  >
> = {
  openai: {
    label: 'OpenAI（官方 / 中转）',
    baseUrl: 'https://api.openai.com/v1',
    modelHint: 'gpt-4.1 / gpt-4o',
  },
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    modelHint: 'deepseek-chat / deepseek-reasoner',
  },
  gemini: {
    label: 'Google Gemini（OpenAI 兼容）',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    modelHint: 'gemini-2.5-pro / gemini-2.5-flash',
  },
  anthropic: {
    label: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com/v1',
    modelHint: 'claude-sonnet-4-5',
  },
  custom: {
    label: '自定义 / 本地模型（Ollama 等）',
    baseUrl: 'http://127.0.0.1:11434/v1',
    modelHint: '填写网关或本地模型名',
  },
};

function AssistantDirectApiArea(): React.ReactElement | null {
  const { toast } = useFeedback();
  const agent = window.hairuiboAgent;
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [provider, setProvider] = useState<AssistantApiProvider>('openai');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [testResult, setTestResult] = useState<AssistantApiTestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [imgBaseUrl, setImgBaseUrl] = useState('https://api.openai.com/v1');
  const [imgModel, setImgModel] = useState('');
  const [imgKey, setImgKey] = useState('');

  useEffect(() => {
    if (!agent?.status) return undefined;
    let alive = true;
    void agent
      .status()
      .then((next) => {
        if (!alive) return;
        setStatus(next);
        if (next.assistantApi) {
          setProvider(next.assistantApi.provider);
          setBaseUrl(next.assistantApi.baseUrl || ASSISTANT_PRESETS[next.assistantApi.provider].baseUrl);
          setModel(next.assistantApi.model);
        }
        setImgBaseUrl(next.image.baseUrl || 'https://api.openai.com/v1');
        setImgModel(next.image.model || '');
      })
      .catch(() => {
        // Agent bridge may be absent in isolated UI unit tests
      });
    return () => {
      alive = false;
    };
  }, [agent]);

  useEffect(() => agent?.onSettingsChanged?.((change) => {
    if (change.assistantApi) {
      setProvider(change.assistantApi.provider);
      setBaseUrl(change.assistantApi.baseUrl);
      setModel(change.assistantApi.model);
      setApiKey('');
      setTestResult(null);
    }
    if (change.image) {
      setImgBaseUrl(change.image.baseUrl);
      setImgModel(change.image.model);
      setImgKey('');
    }
    setStatus((previous) => previous ? { ...previous, ...change } : previous);
  }), [agent]);

  if (!agent?.saveAssistantApi) return null;

  const saveAssistant = async (withTest: boolean): Promise<void> => {
    if (busy || !agent?.saveAssistantApi) return;
    setBusy(true);
    try {
      const saved = await agent.saveAssistantApi({
        provider,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        ...(apiKey ? { apiKey } : {}),
      });
      setStatus(saved);
      setApiKey('');
      if (withTest && agent.testAssistantApi) {
        const tested = await agent.testAssistantApi();
        setTestResult(tested);
        toast(tested.message);
      } else {
        toast('已保存 AI 助手 API 配置');
      }
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setBusy(false);
    }
  };

  const saveFallbackImage = async (): Promise<void> => {
    if (busy || !agent?.saveImage) return;
    setBusy(true);
    try {
      const saved = await agent.saveImage(baseUrlClean(imgBaseUrl), imgModel.trim(), imgKey || undefined);
      setStatus(saved);
      setImgKey('');
      toast('已保存备选生图 HTTP API 配置');
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="wf-api-card area" data-od-id="set-api-assistant">
        <div className="wf-api-card-head">
          <div>
            <h3>助手 API 连接设置</h3>
            <small>在这里保存接口并测试连接。对话模型在助手下拉菜单中选择。</small>
          </div>
          <span
            className={`wf-cli-badge ${
              testResult?.ok || status?.assistantApi?.configured ? 'on' : 'off'
            }`}
          >
            {testResult
              ? testResult.ok
                ? '测试通过'
                : '需检查'
              : status?.assistantApi?.configured
                ? '已保存密钥'
                : '未配置密钥'}
          </span>
        </div>
        <div className="wf-api-form-grid">
          <label>
            <span>接口平台</span>
            <span className="select-wrap" style={{ width: '100%' }}>
              <select
                className="select"
                aria-label="总设置 AI 助手接口平台"
                value={provider}
                disabled={busy}
                onChange={(event) => {
                  const next = event.target.value as AssistantApiProvider;
                  setApiKey('');
                  setProvider(next);
                  setBaseUrl(ASSISTANT_PRESETS[next].baseUrl);
                }}
              >
                {Object.entries(ASSISTANT_PRESETS).map(([id, preset]) => (
                  <option key={id} value={id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <label>
            <span>API 地址</span>
            <input
              aria-label="总设置 AI 助手 API 地址"
              value={baseUrl}
              disabled={busy}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder={ASSISTANT_PRESETS[provider].baseUrl}
            />
          </label>
          <label>
            <span>模型名称</span>
            <input
              aria-label="总设置 AI 助手模型名称"
              value={model}
              disabled={busy}
              onChange={(event) => setModel(event.target.value)}
              placeholder={ASSISTANT_PRESETS[provider].modelHint}
            />
          </label>
          <label>
            <span>API Key</span>
            <input
              aria-label="总设置 AI 助手 API Key"
              type="password"
              autoComplete="new-password"
              value={apiKey}
              disabled={busy}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={
                status?.assistantApi?.configured && sameApiOrigin(status.assistantApi.baseUrl, baseUrl) && status.assistantApi.provider === provider
                  ? '已安全保存；留空保持不变'
                  : '粘贴 API Key（本地模型可留空）'
              }
            />
          </label>
        </div>
        <div className="wf-cli-actions">
          <button
            type="button"
            className="btn btn-primary sm"
            data-od-id="set-api-assistant-test"
            disabled={busy || !model.trim() || !agent.testAssistantApi}
            onClick={() => void saveAssistant(true)}
          >
            {busy ? '处理中…' : '保存并测试连接'}
          </button>
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id="set-api-assistant-save"
            disabled={busy || !model.trim()}
            onClick={() => void saveAssistant(false)}
          >
            保存助手 API
          </button>
          {testResult && (
            <span className={`wf-cli-badge ${testResult.ok ? 'on' : 'off'}`}>
              {testResult.status ? `${testResult.status} · ` : ''}
              {testResult.message}
            </span>
          )}
        </div>
      </section>

      <details className="set-disclosure wf-fallback-image-api" data-od-id="set-api-fallback-image">
        <summary>
          <span className="set-disclosure-chev" aria-hidden="true">
            <Icon name="chevR" size={14} />
          </span>
          <span>备选：独立生图 HTTP API（四视图底图直连接口，已配本机 CLI 时可选）</span>
        </summary>
        <div className="wf-api-form-grid" style={{ marginTop: 12 }}>
          <label>
            <span>生图 API 地址</span>
            <input
              aria-label="总设置备选生图 API 地址"
              value={imgBaseUrl}
              disabled={busy}
              onChange={(event) => setImgBaseUrl(event.target.value)}
            />
          </label>
          <label>
            <span>生图模型</span>
            <input
              aria-label="总设置备选生图模型"
              value={imgModel}
              disabled={busy}
              onChange={(event) => setImgModel(event.target.value)}
              placeholder="例如 gpt-image-1.5"
            />
          </label>
          <label>
            <span>生图 API Key</span>
            <input
              aria-label="总设置备选生图 API Key"
              type="password"
              autoComplete="new-password"
              value={imgKey}
              disabled={busy}
              onChange={(event) => setImgKey(event.target.value)}
              placeholder={status?.image.configured && sameApiOrigin(status.image.baseUrl, imgBaseUrl) ? '已保存；留空保持不变' : '尚未配置'}
            />
          </label>
        </div>
        <div className="wf-cli-actions" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id="set-api-fallback-image-save"
            disabled={busy || !imgModel.trim()}
            onClick={() => void saveFallbackImage()}
          >
            保存生图配置
          </button>
        </div>
      </details>
    </>
  );
}

function baseUrlClean(value: string): string {
  return value.trim() || 'https://api.openai.com/v1';
}

function PromptArea({ onConfigure }: { readonly onConfigure: () => void }): React.ReactElement {
  const { prompt } = useApiSettings();
  const model = prompt ? defaultModelOf(prompt) : null;
  const configured = prompt !== null && model !== null;
  return (
    <section className="wf-api-card area" data-od-id="api-area-prompt">
      <div className="wf-api-card-head">
        <div>
          <h3>Prompt API（提示词生成语言模型）</h3>
          <small>用于提示词生成、剧本理解、导演推理等语言模型调用，与 Video API 独立</small>
        </div>
        {configured ? (
          <ApiStatus status={prompt.connection.status} label={prompt.connection.label} />
        ) : (
          <ApiStatusUnset text="未配置" />
        )}
      </div>
      <div className="wf-api-summary-row">
        <span>
          {configured
            ? `${hostOf(prompt.baseUrl)} · ${model.modelId} · 已保存`
            : '尚未配置：填写 API 地址、API Key 和模型'}
        </span>
        <button
          type="button"
          className="btn btn-secondary sm"
          data-od-id="api-prompt-config"
          onClick={onConfigure}
        >
          {configured ? '编辑' : '配置'}
        </button>
      </div>
    </section>
  );
}

function VideoRow({
  provider,
  onManage,
}: {
  readonly provider: SettingsProviderView;
  readonly onManage: () => void;
}): React.ReactElement {
  const { reload } = useApiSettings();
  const { toast } = useFeedback();
  const model = defaultModelOf(provider);

  const change = (task: () => Promise<void>): void => {
    task()
      .then(reload)
      .catch((error: unknown) => toast(describeIpcError(error)));
  };

  return (
    <div
      className={`prow wf-video-provider-row${provider.enabled ? '' : ' off'}`}
      data-od-id={`api-video-${provider.providerId}`}
    >
      <span className="av">{provider.displayName.slice(0, 1)}</span>
      <span className="t wf-video-provider-info">
        <b>
          <button
            type="button"
            className="linkbtn"
            style={{ fontSize: 14, fontWeight: 600, color: 'var(--fg)' }}
            onClick={onManage}
          >
            {provider.displayName}
          </button>
          {provider.isDefault && <span className="tag solid">默认</span>}
          {!provider.enabled && <span className="tag">已禁用</span>}
        </b>
        <small>默认模型 · {model?.modelId ?? '未选择'}</small>
      </span>
      <ApiStatus status={provider.connection.status} label={provider.connection.label} />
      {!provider.isDefault && (
        <button
          type="button"
          className="btn btn-ghost sm"
          disabled={!provider.enabled}
          onClick={() =>
            change(async () => {
              await window.hairuiboAPI.setAiDefaultVideoProvider({
                providerId: provider.providerId,
              });
              toast(`已设为默认 Video API：${provider.displayName}`);
            })
          }
        >
          设为默认
        </button>
      )}
      <label className="switch" title="启用 / 禁用">
        <input
          type="checkbox"
          aria-label={`启用 ${provider.displayName}`}
          checked={provider.enabled}
          onChange={(event) =>
            change(async () => {
              const enabled = event.target.checked;
              await window.hairuiboAPI.setAiProviderEnabled({
                providerId: provider.providerId,
                enabled,
              });
              toast(
                `${enabled ? '已启用 ' : '已禁用 '}${provider.displayName}${
                  enabled ? '' : '（保留配置，不再作为可选项）'
                }`,
              );
            })
          }
        />
        <i />
      </label>
      <button type="button" className="btn btn-secondary sm" onClick={onManage}>
        管理
      </button>
    </div>
  );
}

export function ApiManager(): React.ReactElement {
  const { phase, message, video, reload } = useApiSettings();
  const [dialog, setDialog] = useState<OpenDialog | null>(null);

  if (phase === 'loading') return <p className="lead">正在读取 API 配置…</p>;
  if (phase === 'failed') {
    return (
      <SettingsAlert
        tone="bad"
        role="alert"
        title="无法读取 API 配置"
        message={message}
        action={
          <button type="button" className="btn btn-secondary sm" onClick={() => void reload()}>
            重试
          </button>
        }
      />
    );
  }

  return (
    <div className="api-mgr">
      <SettingsAlert
        tone="info"
        icon="lock"
        badge="安全说明"
        message="API Key 属于敏感信息：只保存在本机系统凭据库，界面不会长期明文显示；重新打开设置时默认继续隐藏。Prompt API、AI 助手 API 与 Video API 分开配置、分开保存、分开测试。"
      />
      <PromptArea onConfigure={() => setDialog({ kind: 'prompt' })} />
      <section className="wf-api-card area" data-od-id="api-area-video">
        <div className="wf-api-card-head">
          <div>
            <h3>Video API（异步视频生成接口）</h3>
            <small>用于生成视频的模型接口，与 Prompt API 独立</small>
          </div>
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id="api-add-video"
            onClick={() => setDialog({ kind: 'video', providerId: null })}
          >
            新增配置
          </button>
        </div>
        {video.length === 0 ? (
          <div className="wf-api-empty-inline">
            尚未配置 Video API。可点击右上角“新增配置”接入官方或自定义异步视频接口。
          </div>
        ) : (
          <div className="wf-video-provider-list">
            {video.map((provider) => (
              <VideoRow
                key={provider.providerId}
                provider={provider}
                onManage={() => setDialog({ kind: 'video', providerId: provider.providerId })}
              />
            ))}
          </div>
        )}
      </section>
      <AssistantDirectApiArea />
      {dialog?.kind === 'prompt' && <PromptApiDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'video' && (
        <VideoProviderDialog providerId={dialog.providerId} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
