/** 总设置 → API 管理: compact 2-column equal-height cards + Unified API Modal + Ollama integration. */
import { useEffect, useState } from 'react';
import type { SettingsProviderView } from '@hairuibo/ipc-contracts';
import type { AgentStatus, AssistantApiTestResult } from '../../shared/agent';
import type { CodexView } from '../../shared/codex';
import { SettingsAlert } from '../settings/SettingsPrimitives';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { useApiSettings, useOptionalApiSettings } from './ApiSettingsProvider';
import { ApiStatus, ApiStatusUnset } from './ApiStatus';
import { PromptApiDialog } from './PromptApiDialog';
import { UnifiedApiDialog } from './UnifiedApiDialog';
import { VideoProviderDialog } from './VideoProviderDialog';
import { VolcengineVoiceDialog } from './VolcengineVoiceDialog';
import type { ApiPlatformPresetId, ApiTargetKind } from './api-model-classifier';
import { defaultModelOf, hostOf } from './api-status';
import './api-settings.css';

type OpenDialog =
  | {
      readonly kind: 'unified';
      readonly initialKind?: ApiTargetKind;
      readonly initialPreset?: ApiPlatformPresetId;
      readonly lockInitialKind?: boolean;
    }
  | { readonly kind: 'prompt' }
  | { readonly kind: 'video'; readonly providerId: string | null }
  | { readonly kind: 'volcengine_voice' };

function PromptCard({ onConfigure }: { readonly onConfigure: () => void }): React.ReactElement {
  const { prompt } = useApiSettings();
  const model = prompt ? defaultModelOf(prompt) : null;
  const configured = prompt !== null && model !== null;
  return (
    <section className="wf-cli-card" data-od-id="api-area-prompt">
      <div className="wf-cli-card-head">
        <div>
          <div className="wf-cli-title-row">
            <span className="wf-cli-dot" data-provider="antigravity" aria-hidden="true" />
            <h3>Prompt API</h3>
          </div>
          <small>提示词生成与剧本规划语言模型</small>
        </div>
        {configured ? (
          <ApiStatus status={prompt.connection.status} label={prompt.connection.label} />
        ) : (
          <ApiStatusUnset text="未配置" />
        )}
      </div>
      <p className="wf-cli-caps">
        {configured
          ? `${hostOf(prompt.baseUrl)} · ${model.modelId} · 已保存`
          : '尚未配置：填写 API 地址、API Key 和模型'}
      </p>
      <div className="wf-cli-actions">
        <button
          type="button"
          className="btn btn-secondary sm"
          data-od-id="api-prompt-config"
          onClick={onConfigure}
        >
          {configured ? '配置 / 编辑' : '配置'}
        </button>
      </div>
    </section>
  );
}

function VideoRowCard({
  provider,
  onManage,
}: {
  readonly provider: SettingsProviderView;
  readonly onManage: () => void;
}): React.ReactElement {
  const { reload } = useApiSettings();
  const feedback = useOptionalFeedback();
  const toast = feedback?.toast ?? (() => {});
  const model = defaultModelOf(provider);

  const change = (task: () => Promise<void>): void => {
    task()
      .then(reload)
      .catch((error: unknown) => toast(describeIpcError(error)));
  };

  return (
    <section
      className={`wf-cli-card${provider.enabled ? '' : ' off'}`}
      data-od-id={`api-video-${provider.providerId}`}
    >
      <div className="wf-cli-card-head">
        <div>
          <div className="wf-cli-title-row">
            <span className="wf-cli-dot" data-provider="video" aria-hidden="true" />
            <h3>
              <button
                type="button"
                className="linkbtn"
                style={{ fontSize: 'inherit', fontWeight: 600, color: 'var(--fg)' }}
                onClick={onManage}
              >
                {provider.displayName}
              </button>
            </h3>
            {provider.isDefault && <span className="tag solid">默认</span>}
            {!provider.enabled && <span className="tag">已禁用</span>}
          </div>
          <small>Video API · {hostOf(provider.baseUrl) || '视频接口'}</small>
        </div>
        <ApiStatus status={provider.connection.status} label={provider.connection.label} />
      </div>
      <p className="wf-cli-caps">默认模型 · {model?.modelId ?? '未选择'}</p>
      <div className="wf-cli-actions" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary sm" onClick={onManage}>
            管理
          </button>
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
        </div>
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
      </div>
    </section>
  );
}

export function ApiManager({
  externalStatus,
  onExternalStatus,
}: {
  readonly externalStatus?: AgentStatus | null;
  readonly onExternalStatus?: (status: AgentStatus) => void;
} = {}): React.ReactElement {
  const apiSettings = useOptionalApiSettings();
  const feedback = useOptionalFeedback();
  const toast = feedback?.toast ?? (() => {});
  const agent = window.hairuiboAgent;

  const [internalAgentStatus, setInternalAgentStatus] = useState<AgentStatus | null>(null);
  const agentStatus = externalStatus !== undefined ? externalStatus : internalAgentStatus;
  const updateAgentStatus = (next: AgentStatus): void => {
    if (onExternalStatus) onExternalStatus(next);
    else setInternalAgentStatus(next);
  };
  const [ollamaView, setOllamaView] = useState<CodexView | null>(null);
  const [testResult, setTestResult] = useState<AssistantApiTestResult | null>(null);
  const [testingAssistant, setTestingAssistant] = useState(false);
  const [testingVoice, setTestingVoice] = useState(false);
  const [voiceTestNote, setVoiceTestNote] = useState<string | null>(null);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);

  useEffect(() => {
    if (externalStatus !== undefined || !agent?.status) return undefined;
    let alive = true;
    void agent
      .status()
      .then((next) => {
        if (alive) setInternalAgentStatus(next);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [agent, externalStatus]);

  useEffect(() => {
    if (externalStatus !== undefined) return undefined;
    return agent?.onSettingsChanged?.((change) => {
      if (change.assistantApi) setTestResult(null);
      setInternalAgentStatus((prev) => (prev ? { ...prev, ...change } : prev));
    });
  }, [agent, externalStatus]);

  useEffect(() => {
    const readOllama = (
      globalThis as unknown as { hairuiboOllama?: { read?: () => Promise<CodexView> } }
    ).hairuiboOllama?.read;
    if (typeof readOllama !== 'function') return undefined;
    let alive = true;
    void readOllama()
      .then((next) => {
        if (alive) setOllamaView(next);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (apiSettings?.phase === 'loading') return <p className="lead">正在读取 API 配置…</p>;
  if (apiSettings?.phase === 'failed') {
    return (
      <SettingsAlert
        tone="bad"
        role="alert"
        title="无法读取 API 配置"
        message={apiSettings.message ?? '无法读取 API 配置'}
        action={
          <button
            type="button"
            className="btn btn-secondary sm"
            onClick={() => void apiSettings.reload()}
          >
            重试
          </button>
        }
      />
    );
  }

  const video = apiSettings?.video ?? [];
  const assistantApi = agentStatus?.assistantApi;
  const imageApi = agentStatus?.image;
  const voiceEngine = agentStatus?.voiceEngine;
  const cloudVoice = voiceEngine?.cloudVoiceDesign;
  const volcVoice = voiceEngine?.volcengine;
  const osVoice = voiceEngine?.openSource;
  const anyVoiceConfigured = Boolean(
    (cloudVoice?.configured && cloudVoice.enabled) ||
      (volcVoice?.configured && volcVoice.enabled) ||
      osVoice?.enabled,
  );
  const voiceTestTarget: 'cloud_design' | 'volcengine' | 'opensource' =
    cloudVoice?.configured && cloudVoice.enabled
      ? 'cloud_design'
      : volcVoice?.configured && volcVoice.enabled
        ? 'volcengine'
        : 'opensource';
  const ollamaModels = ollamaView?.models ?? [];

  const testVolcengineQuick = async (): Promise<void> => {
    if (!agent?.testVoiceEngine || testingVoice) return;
    setTestingVoice(true);
    try {
      const res = await agent.testVoiceEngine(voiceTestTarget);
      setVoiceTestNote(res.message);
      toast(res.message);
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setTestingVoice(false);
    }
  };

  const testAssistantQuick = async (): Promise<void> => {
    if (!agent?.saveAssistantApi || testingAssistant) return;
    setTestingAssistant(true);
    try {
      const saved = await agent.saveAssistantApi({
        provider: assistantApi?.provider ?? 'openai',
        baseUrl: assistantApi?.baseUrl ?? 'https://api.openai.com/v1',
        model: assistantApi?.model ?? '',
      });
      updateAgentStatus(saved);
      if (agent.testAssistantApi) {
        const tested = await agent.testAssistantApi();
        setTestResult(tested);
        toast(tested.message);
      }
    } catch (error) {
      toast(describeIpcError(error));
    } finally {
      setTestingAssistant(false);
    }
  };

  // Base cards: Assistant + (Prompt if provider exists) + Image + Ollama + Volcengine Voice + Video(at least 1 card)
  const baseCardCount = 3 + (apiSettings ? 1 : 0) + 1 + Math.max(1, video.length);
  const needsPlaceholder = baseCardCount % 2 === 1;

  return (
    <div className="api-mgr">
      <div className="wf-api-toolbar">
        <small className="wf-api-toolbar-note">
          密钥仅保存在本机凭据库；通过「添加 API」填写模型将自动归类并同步至上方能力渠道。
        </small>
        <div className="wf-api-toolbar-actions">
          {apiSettings && video.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="api-add-video"
              onClick={() => setDialog({ kind: 'video', providerId: null })}
            >
              + 视频 API
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary sm"
            data-od-id="api-add-unified"
            onClick={() => setDialog({ kind: 'unified' })}
          >
            + 添加 API
          </button>
        </div>
      </div>

      <div className="wf-cli-grid wf-uniform-grid">
        <section className="wf-cli-card" data-od-id="set-api-assistant">
          <div className="wf-cli-card-head">
            <div>
              <div className="wf-cli-title-row">
                <span className="wf-cli-dot" data-provider="codex" aria-hidden="true" />
                <h3>助手 API</h3>
              </div>
              <small>AI 助手对话与创作直连语言接口</small>
            </div>
            <span
              className={`wf-cli-badge ${
                testResult?.ok || assistantApi?.configured ? 'on' : 'off'
              }`}
            >
              {testResult
                ? testResult.ok
                  ? '测试通过'
                  : '需检查'
                : assistantApi?.configured
                  ? '已保存密钥'
                  : '未配置'}
            </span>
          </div>
          <p className="wf-cli-caps">
            {assistantApi?.model
              ? `${assistantApi.provider} · ${assistantApi.model}`
              : '尚未配置：支持 OpenAI、DeepSeek、Gemini、Claude 与兼容中转'}
          </p>
          <div className="wf-cli-actions">
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="api-assistant-config"
              disabled={!agent?.saveAssistantApi}
              onClick={() =>
                setDialog({ kind: 'unified', initialKind: 'assistant', lockInitialKind: true })
              }
            >
              {assistantApi?.model ? '配置 / 编辑' : '配置'}
            </button>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="set-api-assistant-test"
              disabled={testingAssistant || !assistantApi?.model || !agent?.testAssistantApi}
              onClick={() => void testAssistantQuick()}
            >
              {testingAssistant ? '测试中…' : '测试连接'}
            </button>
          </div>
        </section>

        {apiSettings && <PromptCard onConfigure={() => setDialog({ kind: 'prompt' })} />}

        <section className="wf-cli-card" data-od-id="api-area-image">
          <div className="wf-cli-card-head">
            <div>
              <div className="wf-cli-title-row">
                <span className="wf-cli-dot" data-provider="image" aria-hidden="true" />
                <h3>Image API（生图）</h3>
              </div>
              <small>角色四视图与图片生成 HTTP 接口</small>
            </div>
            <span className={`wf-cli-badge ${imageApi?.configured ? 'on' : 'off'}`}>
              {imageApi?.configured ? '已保存密钥' : '未配置'}
            </span>
          </div>
          <p className="wf-cli-caps">
            {imageApi?.model
              ? `${hostOf(imageApi.baseUrl)} · ${imageApi.model}`
              : '尚未配置：在统一弹窗选择生图模型（如 gpt-image-1.5）即可自动归类'}
          </p>
          <div className="wf-cli-actions">
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="api-image-config"
              disabled={!agent?.saveImage}
              onClick={() =>
                setDialog({ kind: 'unified', initialKind: 'image', lockInitialKind: true })
              }
            >
              {imageApi?.model ? '配置 / 编辑' : '配置'}
            </button>
          </div>
        </section>

        <section className="wf-cli-card" data-od-id="api-area-ollama">
          <div className="wf-cli-card-head">
            <div>
              <div className="wf-cli-title-row">
                <span className="wf-cli-dot" data-provider="ollama" aria-hidden="true" />
                <h3>Ollama（本机 API）</h3>
              </div>
              <small>http://127.0.0.1:11434/v1 · 免 API Key</small>
            </div>
            <span className={`wf-cli-badge ${ollamaModels.length > 0 ? 'on' : 'off'}`}>
              {ollamaModels.length > 0 ? `已发现 ${ollamaModels.length} 个模型` : '本地服务'}
            </span>
          </div>
          <p className="wf-cli-caps">
            {ollamaModels.length > 0
              ? `可用模型：${ollamaModels.slice(0, 3).map((m) => m.id).join('、')}`
              : '接入本机 Ollama 服务运行本地开源模型，可同步用于助手与提示词'}
          </p>
          <div className="wf-cli-actions">
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="api-ollama-config"
              onClick={() =>
                setDialog({
                  kind: 'unified',
                  initialKind: 'assistant',
                  initialPreset: 'ollama',
                })
              }
            >
              配置 Ollama
            </button>
          </div>
        </section>

        {apiSettings && video.length === 0 && (
          <section className="wf-cli-card" data-od-id="api-area-video">
            <div className="wf-cli-card-head">
              <div>
                <div className="wf-cli-title-row">
                  <span className="wf-cli-dot" data-provider="video" aria-hidden="true" />
                  <h3>Video API（视频生成）</h3>
                </div>
                <small>异步视频生成接口，与 Prompt API 独立</small>
              </div>
              <ApiStatusUnset text="未配置" />
            </div>
            <p className="wf-cli-caps">尚未配置 Video API。可点击下方按钮或右上角「+ 添加 API」新增。</p>
            <div className="wf-cli-actions">
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id="api-add-video"
                onClick={() => setDialog({ kind: 'video', providerId: null })}
              >
                新增配置
              </button>
            </div>
          </section>
        )}

        {video.map((provider) => (
          <VideoRowCard
            key={provider.providerId}
            provider={provider}
            onManage={() => setDialog({ kind: 'video', providerId: provider.providerId })}
          />
        ))}

        <section className="wf-cli-card" data-od-id="api-area-volcengine-voice">
          <div className="wf-cli-card-head">
            <div>
              <div className="wf-cli-title-row">
                <span className="wf-cli-dot" data-provider="codex" aria-hidden="true" />
                <h3>角色音色设计引擎（声纹捏声）</h3>
              </div>
              <small>云端 AI 捏声 · 火山豆包语音 · 本地 CosyVoice 2</small>
            </div>
            <span
              className={`wf-cli-badge ${anyVoiceConfigured ? 'on' : 'off'}`}
            >
              {anyVoiceConfigured
                ? '已启用'
                : cloudVoice?.configured || volcVoice?.configured
                  ? '已保存（未启用）'
                  : '未配置'}
            </span>
          </div>
          <p className="wf-cli-caps">
            {cloudVoice?.configured && cloudVoice.enabled
              ? `云端捏声 · ${cloudVoice.providerKind === 'minimax_voice_design' ? '云端音色设计' : cloudVoice.providerKind}${voiceTestNote ? ` · ${voiceTestNote}` : ''}`
              : volcVoice?.configured && volcVoice.enabled
                ? `火山豆包 · AppID ${volcVoice.appId}${voiceTestNote ? ` · ${voiceTestNote}` : ''}`
                : osVoice?.enabled
                  ? `本地开源 · ${osVoice.engine} (${osVoice.baseUrl})${voiceTestNote ? ` · ${voiceTestNote}` : ''}`
                  : '配置云端音色设计接口、字节火山豆包或本地 CosyVoice 2，生成角色专属音色参考'}
          </p>
          <div className="wf-cli-actions">
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="api-volcengine-voice-config"
              disabled={!agent?.saveVoiceEngine}
              onClick={() => setDialog({ kind: 'volcengine_voice' })}
            >
              {anyVoiceConfigured ? '配置 / 编辑' : '配置'}
            </button>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="api-volcengine-voice-test"
              disabled={testingVoice || !anyVoiceConfigured || !agent?.testVoiceEngine}
              onClick={() => void testVolcengineQuick()}
            >
              {testingVoice ? '测试中…' : '测试连接'}
            </button>
          </div>
        </section>

        {needsPlaceholder && (
          <section
            className="wf-cli-card wf-placeholder-card"
            data-od-id="api-placeholder-add"
          >
            <div className="wf-cli-card-head">
              <div>
                <div className="wf-cli-title-row">
                  <span className="wf-cli-dot" data-provider="custom" aria-hidden="true" />
                  <h3>自定义兼容 API</h3>
                </div>
                <small>OpenAI 兼容网关 / 视频 / 生图 / 本地接口</small>
              </div>
              <span className="wf-cli-badge off">占位扩展</span>
            </div>
            <p className="wf-cli-caps">填写接口地址与模型名，系统自动归类为助手、提示词、生图或视频 API。</p>
            <div className="wf-cli-actions">
              <button
                type="button"
                className="btn btn-secondary sm"
                onClick={() => setDialog({ kind: 'unified' })}
              >
                + 添加自定义 API
              </button>
            </div>
          </section>
        )}
      </div>

      {dialog?.kind === 'unified' && (
        <UnifiedApiDialog
          initialKind={dialog.initialKind}
          initialPreset={dialog.initialPreset}
          lockInitialKind={dialog.lockInitialKind}
          agentStatus={agentStatus}
          onAgentStatus={updateAgentStatus}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'prompt' && <PromptApiDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'video' && (
        <VideoProviderDialog providerId={dialog.providerId} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'volcengine_voice' && (
        <VolcengineVoiceDialog
          agentStatus={agentStatus}
          onAgentStatus={updateAgentStatus}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
