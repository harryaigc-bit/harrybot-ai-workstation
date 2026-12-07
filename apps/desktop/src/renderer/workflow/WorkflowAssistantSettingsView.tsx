import { sameApiOrigin } from '../api-settings/api-status';
import { useCallback, useEffect, useState } from 'react';
import type { ColabStateView } from '@hairuibo/ipc-contracts';
import {
  AGENT_TOOLS,
  AGENT_TOOL_LABELS,
  READONLY_AGENT_TOOLS,
  type AgentStatus,
  type AgentTool,
  type AssistantApiProvider,
  type AssistantApiTestResult,
  type CliProviderId,
  type NanoRefineMode,
} from '../../shared/agent';
import type { CodexView } from '../../shared/codex';
import { GeminiMcpSettingsCard } from '../settings/GeminiMcpSettingsCard';
import {
  CapabilityRouteSelect,
  useCapabilityRouteSources,
} from '../settings/CapabilityRoutingSections';
import { useApiSettings, useOptionalApiSettings } from '../api-settings/ApiSettingsProvider';
import { ApiStatus, ApiStatusUnset } from '../api-settings/ApiStatus';
import { PromptApiDialog } from '../api-settings/PromptApiDialog';
import { VideoProviderDialog } from '../api-settings/VideoProviderDialog';
import { defaultModelOf, hostOf } from '../api-settings/api-status';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { Icon } from '../shell/Icon';
import { useWorkflow } from './WorkflowProvider';
import '../api-settings/api-settings.css';
import '../settings/settings.css';

type CapabilityDomain = 'assistant' | 'prompt' | 'video' | 'image';
type ChannelTab = 'cli' | 'mcp' | 'api';
type McpPreset = 'readonly' | 'full' | 'custom';

const CODEX_STATUS_TEXT: Record<CodexView['status'], string> = {
  disconnected: '未连接',
  connecting: '连接中',
  ready: '已连接',
  running: '执行中',
  stopping: '正在停止',
  error: '连接需检查',
};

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

const SECONDARY_CLIS: readonly {
  readonly id: Extract<CliProviderId, 'claude' | 'qwen'>;
  readonly name: string;
  readonly shortName: string;
  readonly installLabel: string;
  readonly cap: string;
}[] = [
  {
    id: 'claude',
    name: 'Claude Code（Anthropic）',
    shortName: 'Claude Code',
    installLabel: '一键安装 Claude Code',
    cap: '擅长长剧本重构与复杂多步推理；安装后可通过 MCP 直接读写当前项目。',
  },
  {
    id: 'qwen',
    name: 'Qwen Code（通义千问 CLI）',
    shortName: 'Qwen Code',
    installLabel: '一键安装 Qwen Code',
    cap: '中文语境与国内网络友好；安装后可通过 MCP 协同剧本创作与作品完善。',
  },
];

function PromptApiCardContent(): React.ReactElement {
  const { prompt } = useApiSettings();
  const [open, setOpen] = useState(false);
  const promptModel = prompt ? defaultModelOf(prompt) : null;
  const promptConfigured = prompt !== null && promptModel !== null;

  return (
    <>
      <section className="wf-api-card" data-od-id="wf-api-section-prompt">
        <div className="wf-api-card-head">
          <div>
            <h2>提示词生成语言模型（Prompt API）</h2>
            <small>专用于「提示词」页面的剧本推理、分场结构规划与内核 Skill 生成</small>
          </div>
          {promptConfigured ? (
            <ApiStatus status={prompt.connection.status} label={prompt.connection.label} />
          ) : (
            <ApiStatusUnset text="未配置" />
          )}
        </div>
        <div className="wf-api-summary-row">
          <span>
            {promptConfigured
              ? `${hostOf(prompt.baseUrl)} · 默认模型 ${promptModel.modelId}`
              : '尚未配置提示词语言模型（填写 API 地址、Key 与模型名）'}
          </span>
          <button
            type="button"
            className="btn btn-primary sm"
            data-od-id="wf-api-prompt-config"
            onClick={() => setOpen(true)}
          >
            {promptConfigured ? '编辑提示词 API' : '配置提示词 API'}
          </button>
        </div>
      </section>
      {open && <PromptApiDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function VideoApiCardContent(): React.ReactElement {
  const { video, reload } = useApiSettings();
  const { toast } = useFeedback();
  const [dialogProviderId, setDialogProviderId] = useState<string | null | undefined>(undefined);

  const updateVideo = (work: () => Promise<unknown>): void => {
    work()
      .then(() => reload())
      .catch((error: unknown) => toast(describeIpcError(error)));
  };

  return (
    <>
      <section className="wf-api-card" data-od-id="wf-api-section-video">
        <div className="wf-api-card-head">
          <div>
            <h2>异步视频生成 API（云端队列 / MiniMax 等）</h2>
            <small>
              除 Colab 云端工作流生视频外，支持接入官方异步任务轮询类视频接口（后续将原生集成 MiniMax 官方异步生视频 API）
            </small>
          </div>
          <button
            type="button"
            className="btn btn-primary sm"
            data-od-id="wf-api-add-video"
            onClick={() => setDialogProviderId(null)}
          >
            新增视频 API
          </button>
        </div>
        {video.length === 0 ? (
          <p className="wf-rail-empty">
            尚未配置云端视频生成接口，可点击右上角「新增视频 API」接入，或使用上方 Colab 云端算力生视频。
          </p>
        ) : (
          <div className="wf-video-provider-list">
            {video.map((provider) => {
              const model = defaultModelOf(provider);
              return (
                <div key={provider.providerId} className="wf-video-provider-row">
                  <div className="wf-video-provider-info">
                    <strong>
                      {provider.displayName}
                      {provider.isDefault && <span className="wf-cli-badge on">默认</span>}
                      {!provider.enabled && <span className="wf-cli-badge off">已禁用</span>}
                    </strong>
                    <small>默认模型：{model?.modelId ?? '未选择'}</small>
                  </div>
                  <ApiStatus status={provider.connection.status} label={provider.connection.label} />
                  <div className="wf-cli-actions">
                    {!provider.isDefault && (
                      <button
                        type="button"
                        className="btn btn-secondary sm"
                        disabled={!provider.enabled}
                        onClick={() =>
                          updateVideo(async () => {
                            await window.hairuiboAPI.setAiDefaultVideoProvider({
                              providerId: provider.providerId,
                            });
                            toast(`已设为默认视频 API：${provider.displayName}`);
                          })
                        }
                      >
                        设为默认
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      onClick={() =>
                        updateVideo(() =>
                          window.hairuiboAPI.setAiProviderEnabled({
                            providerId: provider.providerId,
                            enabled: !provider.enabled,
                          }),
                        )
                      }
                    >
                      {provider.enabled ? '禁用' : '启用'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      onClick={() => setDialogProviderId(provider.providerId)}
                    >
                      管理
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      {dialogProviderId !== undefined && (
        <VideoProviderDialog
          providerId={dialogProviderId}
          onClose={() => setDialogProviderId(undefined)}
        />
      )}
    </>
  );
}

export function WorkflowAssistantSettingsView(): React.ReactElement {
  const { setView, navigate } = useWorkflow();
  const api = window.hairuiboAgent;
  const apiSettings = useOptionalApiSettings();

  const [domain, setDomain] = useState<CapabilityDomain>('assistant');
  const [channel, setChannel] = useState<ChannelTab>('cli');
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [codexView, setCodexView] = useState<CodexView | null>(null);
  const [geminiView, setGeminiView] = useState<CodexView | null>(null);
  const [colab, setColab] = useState<ColabStateView | null>(null);

  const [assistantProvider, setAssistantProvider] = useState<AssistantApiProvider>('openai');
  const [assistantBaseUrl, setAssistantBaseUrl] = useState('https://api.openai.com/v1');
  const [assistantModel, setAssistantModel] = useState('');
  const [assistantKey, setAssistantKey] = useState('');
  const [assistantTest, setAssistantTest] = useState<AssistantApiTestResult | null>(null);

  const [host, setHost] = useState('127.0.0.1');
  const [port, setPort] = useState(43127);
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [model, setModel] = useState('');
  const [imageKey, setImageKey] = useState('');
  const [autoNano, setAutoNano] = useState(true);
  const [nanoMode, setNanoMode] = useState<NanoRefineMode>('sheet_and_closeup');

  const [clientName, setClientName] = useState('');
  const projectId = status?.projectId;
  const [mcpPreset, setMcpPreset] = useState<McpPreset>('full');
  const [tools, setTools] = useState<AgentTool[]>([...AGENT_TOOLS]);
  const [token, setToken] = useState('');

  const [busy, setBusy] = useState(false);
  const [geminiBusy, setGeminiBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const anyBusy = busy || geminiBusy;
  const {
    sources: routeSources,
    routing: routePrefs,
    selectRoute,
  } = useCapabilityRouteSources(projectId ?? null, status, colab);

  const reloadAll = useCallback(async () => {
    setProblem('');
    try {
      if (api) {
        const next = await api.status();
        setStatus(next);
        setPort(next.port);
        setBaseUrl(next.image.baseUrl);
        setModel(next.image.model);
        if (next.assistantApi) {
          setAssistantProvider(next.assistantApi.provider);
          setAssistantBaseUrl(next.assistantApi.baseUrl);
          setAssistantModel(next.assistantApi.model);
        }
        if (next.nanoRefine) {
          setAutoNano(next.nanoRefine.autoAfterSheet);
          setNanoMode(next.nanoRefine.mode);
        }
      }
      if (window.hairuiboCodex) {
        setCodexView(await window.hairuiboCodex.read().catch(() => null));
      }
      if (window.hairuiboGemini) {
        setGeminiView(await window.hairuiboGemini.read().catch(() => null));
      }
      if (typeof window.hairuiboAPI?.comfyui?.COLAB === 'function') {
        setColab(await window.hairuiboAPI.comfyui.COLAB({ op: 'GET_STATE' }).catch(() => null));
      }
    } catch {
      setProblem('无法读取助手与环境状态，请稍后重试。');
    }
  }, [api]);

  useEffect(() => api?.onSettingsChanged?.((change) => {
    if (change.assistantApi) {
      setAssistantProvider(change.assistantApi.provider);
      setAssistantBaseUrl(change.assistantApi.baseUrl);
      setAssistantModel(change.assistantApi.model);
      setAssistantKey('');
      setAssistantTest(null);
    }
    if (change.image) {
      setBaseUrl(change.image.baseUrl);
      setModel(change.image.model);
      setImageKey('');
    }
    if (change.nanoRefine) {
      setAutoNano(change.nanoRefine.autoAfterSheet);
      setNanoMode(change.nanoRefine.mode);
    }
    setStatus((previous) => {
      if (!previous) {
        void reloadAll();
        return previous;
      }
      return { ...previous, ...change };
    });
  }), [api, reloadAll]);

  useEffect(() => {
    void reloadAll();
  }, [reloadAll]);

  const runAgent = async (work: () => Promise<AgentStatus>, feedback?: string): Promise<void> => {
    if (anyBusy) return;
    setBusy(true);
    setProblem('');
    setNotice('');
    try {
      setStatus(await work());
      if (feedback) setNotice(feedback);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : '操作未完成。');
    } finally {
      setBusy(false);
    }
  };

  const installProviderCli = async (provider: CliProviderId): Promise<void> => {
    if (!api?.installCli || anyBusy) return;
    setBusy(true);
    setProblem('');
    setNotice('');
    try {
      const result = await api.installCli(provider);
      setNotice(result.message);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : '未能启动 CLI 安装程序。');
    } finally {
      setBusy(false);
    }
  };

  const setupLogin = async (provider: 'codex' | 'gemini'): Promise<void> => {
    const target = provider === 'codex' ? window.hairuiboCodex : window.hairuiboGemini;
    if (!target?.setup || anyBusy) return;
    setBusy(true);
    setProblem('');
    setNotice('');
    try {
      const next = await target.setup();
      if (provider === 'codex') setCodexView(next);
      else setGeminiView(next);
      setNotice(
        `已在终端引导 ${provider === 'codex' ? 'Codex' : '反重力（Antigravity）'} 登录，完成后可返回助手直接连接。`,
      );
    } catch (error) {
      setProblem(error instanceof Error ? error.message : '打开登录流程失败。');
    } finally {
      setBusy(false);
    }
  };

  const testAssistant = async (): Promise<void> => {
    if (!api?.saveAssistantApi || !api?.testAssistantApi || busy) return;
    setBusy(true);
    setProblem('');
    setNotice('');
    try {
      const saved = await api.saveAssistantApi({
        provider: assistantProvider,
        baseUrl: assistantBaseUrl.trim(),
        model: assistantModel.trim(),
        ...(assistantKey ? { apiKey: assistantKey } : {}),
      });
      setStatus(saved);
      setAssistantKey('');
      const tested = await api.testAssistantApi();
      setAssistantTest(tested);
      if (tested.ok) setNotice(tested.message);
      else setProblem(tested.message);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'AI 助手 API 测试未完成。');
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (text: string, label: string): Promise<boolean> => {
    setProblem('');
    setNotice('');
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`已复制${label}到剪贴板。`);
      return true;
    } catch {
      setProblem(`复制${label}失败。`);
      return false;
    }
  };

  const applyPreset = (preset: McpPreset): void => {
    setMcpPreset(preset);
    if (preset === 'readonly') setTools([...READONLY_AGENT_TOOLS]);
    else if (preset === 'full') setTools([...AGENT_TOOLS]);
  };

  const codexInstalled = status?.cli?.codex.installed ?? false;
  const agyInstalled = status?.cli?.antigravity.installed ?? status?.nanoRefine?.available ?? false;
  const fallbackMcpJson = JSON.stringify(
    {
      mcpServers: {
        hairuibo: {
          command: 'Hairuibo.exe',
          args: ['<dist/main/agent-stdio.cjs>', '<appPath>'],
          env: {
            ELECTRON_RUN_AS_NODE: '1',
            HAIRUIBO_AGENT_USER_DATA: '<userData>',
            HAIRUIBO_AGENT_TOKEN: '<在此填入第1步生成的项目钥匙>',
          },
        },
      },
    },
    null,
    2,
  );

  const installedCliCount =
    Number(codexInstalled) +
    Number(agyInstalled) +
    SECONDARY_CLIS.filter((item) => status?.cli?.[item.id]?.installed).length;
  const promptModelName =
    apiSettings?.phase === 'ready' && apiSettings.prompt
      ? defaultModelOf(apiSettings.prompt)?.modelId ?? '待选模型'
      : '待配置';
  const defaultVideoName =
    apiSettings?.phase === 'ready'
      ? (apiSettings.video.find((p) => p.isDefault) ?? apiSettings.video[0])?.displayName ?? '未配异步 API'
      : '待读取';

  return (
    <div className="wf-settings-view" data-od-id="wf-assistant-settings-view">
      <header className="wf-page-head wf-colab-header">
        <div className="wf-page-head-main">
          <div className="wf-page-head-title">
            <h1>AI 助手与引擎设置</h1>
            <span className="wf-head-pill">
              {status ? `已检测 ${installedCliCount}/4 个本机 CLI` : '正在检测环境'}
            </span>
          </div>
          <p>按能力域区分「AI 助手」「提示词」「视频生成」「图片生成」，各自可独立选择 CLI / API / MCP 渠道</p>
        </div>
        <div className="wf-tasks-actions">
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id="wf-settings-refresh"
            disabled={anyBusy}
            onClick={() => void reloadAll()}
          >
            <Icon name="refresh" size={14} /> 重新检测环境
          </button>
        </div>
      </header>

      <div className="wf-settings-scroll">
        <div className="col wf-settings-col">
          <div className="wf-domain-tabs" role="tablist" aria-label="能力域切换">
            <button
              type="button"
              role="tab"
              aria-selected={domain === 'assistant'}
              data-od-id="wf-domain-tab-assistant"
              onClick={() => setDomain('assistant')}
            >
              <span className="wf-domain-tab-ico" aria-hidden="true">
                <Icon name="chat" size={16} />
              </span>
              <span className="wf-domain-tab-copy">
                <span className="wf-domain-tab-top">
                  <strong>AI 助手（剧本 · 作品 · 问答）</strong>
                  <span className="wf-domain-stat">
                    {installedCliCount}/4 CLI{status?.assistantApi?.configured ? ' · API 已配' : ''}
                  </span>
                </span>
                <small>负责剧本设计/修改、填充作品资料与问答 · 支持 CLI / MCP / API</small>
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={domain === 'prompt'}
              data-od-id="wf-domain-tab-prompt"
              onClick={() => setDomain('prompt')}
            >
              <span className="wf-domain-tab-ico" aria-hidden="true">
                <Icon name="prompt" size={16} />
              </span>
              <span className="wf-domain-tab-copy">
                <span className="wf-domain-tab-top">
                  <strong>提示词生成（内核 Skill）</strong>
                  <span className="wf-domain-stat">内核就绪 · {promptModelName}</span>
                </span>
                <small>H3 导演内核约束分段与连续性 · Prompt API 负责语义推理</small>
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={domain === 'video'}
              data-od-id="wf-domain-tab-video"
              onClick={() => setDomain('video')}
            >
              <span className="wf-domain-tab-ico" aria-hidden="true">
                <Icon name="film" size={16} />
              </span>
              <span className="wf-domain-tab-copy">
                <span className="wf-domain-tab-top">
                  <strong>视频生成（Colab + 异步 API）</strong>
                  <span className="wf-domain-stat">
                    {!colab?.environment.checked ? 'Colab 待检测' : colab.auth.loggedIn ? `Colab ${colab.config.gpu}` : 'Colab 待登录'} · {defaultVideoName}
                  </span>
                </span>
                <small>Google Colab 云端 ComfyUI 工作流与官方异步队列接口</small>
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={domain === 'image'}
              data-od-id="wf-domain-tab-image"
              onClick={() => setDomain('image')}
            >
              <span className="wf-domain-tab-ico" aria-hidden="true">
                <Icon name="image" size={16} />
              </span>
              <span className="wf-domain-tab-copy">
                <span className="wf-domain-tab-top">
                  <strong>图片生成（CLI / 生图 API）</strong>
                  <span className="wf-domain-stat">
                    {status?.image.configured ? status.image.model || 'API 已配' : agyInstalled ? 'Nano CLI' : 'Codex GPT Image'}
                  </span>
                </span>
                <small>四视图生成、场景/道具参考图与 Nano 高清精修渠道</small>
              </span>
            </button>
          </div>

          {problem && (
            <p className="wf-cli-feedback bad" role="alert">
              {problem}
            </p>
          )}
          {notice && (
            <p className="wf-cli-feedback ok" role="status">
              {notice}
            </p>
          )}

          {domain === 'assistant' && (
            <div className="wf-domain-panel" data-od-id="wf-domain-assistant">
              <section className="wf-api-card" data-od-id="wf-route-assistant">
                <div className="wf-api-card-head">
                  <div>
                    <h2>默认调用渠道（CLI / API / MCP）</h2>
                    <small>下拉直接切换 AI 助手使用的已配 CLI、API 或 MCP 渠道</small>
                  </div>
                  <CapabilityRouteSelect
                    domain="assistant"
                    ariaLabel="工作流 AI 助手默认渠道"
                    odId="wf-route-assistant-select"
                    sources={routeSources}
                    selection={routePrefs.assistant}
                    onSelect={selectRoute}
                  />
                </div>
              </section>
              <div className="wf-underline-tabs wf-channel-underline" role="tablist" aria-label="AI 助手接入渠道">
                <button
                  type="button"
                  role="tab"
                  aria-selected={channel === 'cli'}
                  data-od-id="wf-settings-tab-cli"
                  onClick={() => setChannel('cli')}
                >
                  CLI 渠道（一键安装）
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={channel === 'mcp'}
                  data-od-id="wf-settings-tab-mcp"
                  onClick={() => setChannel('mcp')}
                >
                  MCP 渠道（连接外部 AI）
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={channel === 'api'}
                  data-od-id="wf-settings-tab-api"
                  onClick={() => setChannel('api')}
                >
                  API 渠道（助手直连）
                </button>
              </div>

              {channel === 'cli' && (
                <div className="wf-channel-panel" data-od-id="wf-channel-cli">
                  <div className="wf-cli-grid">
                    <section className="wf-cli-card" data-od-id="wf-cli-card-codex">
                      <div className="wf-cli-card-head">
                        <div>
                          <h2>OpenAI Codex CLI</h2>
                          <small>{status?.cli?.codex.label ?? '正在检测本机 Codex CLI…'}</small>
                        </div>
                        <span className={`wf-cli-badge ${codexInstalled ? 'on' : 'off'}`}>
                          {codexInstalled ? '已安装' : '未安装'}
                        </span>
                      </div>
                      <p className="wf-cli-caps">
                        用于剧本策划、作品内容填充与日常问答，并支持 <strong>GPT Image 对话直接生图（免独立 Key）</strong>。
                      </p>
                      {codexView && (
                        <p className="wf-cli-conn">
                          会话状态：{CODEX_STATUS_TEXT[codexView.status]}
                          {codexView.account ? ` · ${codexView.account}` : ''}
                        </p>
                      )}
                      <div className="wf-cli-actions">
                        {codexInstalled && window.hairuiboCodex?.setup && (
                          <button
                            type="button"
                            className="btn btn-secondary sm"
                            disabled={busy}
                            onClick={() => void setupLogin('codex')}
                          >
                            登录 / 切换账号
                          </button>
                        )}
                        <button
                          type="button"
                          className={`btn ${codexInstalled ? 'btn-secondary' : 'btn-primary'} sm`}
                          data-od-id="wf-cli-install-codex"
                          disabled={busy || !api?.installCli}
                          onClick={() => void installProviderCli('codex')}
                        >
                          {codexInstalled ? '重装 / 更新 Codex CLI' : '一键安装 Codex CLI'}
                        </button>
                      </div>
                    </section>

                    <section className="wf-cli-card" data-od-id="wf-cli-card-antigravity">
                      <div className="wf-cli-card-head">
                        <div>
                          <h2>反重力 Antigravity CLI（agy）</h2>
                          <small>{status?.cli?.antigravity.label ?? '正在检测本机反重力 Antigravity CLI…'}</small>
                        </div>
                        <span className={`wf-cli-badge ${agyInstalled ? 'on' : 'off'}`}>
                          {agyInstalled ? '已安装' : '未安装'}
                        </span>
                      </div>
                      <p className="wf-cli-caps">
                        已整合原 Gemini CLI，支持长剧本协作、问题解答以及 <strong>Nano 真人精修 / 生图（免 API Key）</strong>。
                      </p>
                      {geminiView && (
                        <p className="wf-cli-conn">
                          会话状态：{CODEX_STATUS_TEXT[geminiView.status]}
                          {geminiView.account ? ` · ${geminiView.account}` : ''}
                        </p>
                      )}
                      <div className="wf-cli-actions">
                        {agyInstalled && window.hairuiboGemini?.setup && (
                          <button
                            type="button"
                            className="btn btn-secondary sm"
                            disabled={busy}
                            onClick={() => void setupLogin('gemini')}
                          >
                            Google 账号登录
                          </button>
                        )}
                        <button
                          type="button"
                          className={`btn ${agyInstalled ? 'btn-secondary' : 'btn-primary'} sm`}
                          data-od-id="wf-cli-install-antigravity"
                          disabled={busy || !api?.installCli}
                          onClick={() => void installProviderCli('antigravity')}
                        >
                          {agyInstalled ? '重装 / 更新反重力 CLI' : '一键安装反重力 CLI'}
                        </button>
                      </div>
                    </section>

                    {SECONDARY_CLIS.map((item) => {
                      const entry = status?.cli?.[item.id];
                      const installed = entry?.installed ?? false;
                      return (
                        <section
                          key={item.id}
                          className="wf-cli-card"
                          data-od-id={`wf-cli-card-${item.id}`}
                        >
                          <div className="wf-cli-card-head">
                            <div>
                              <h2>{item.name}</h2>
                              <small>{entry?.label ?? `正在检测 ${item.shortName}…`}</small>
                            </div>
                            <span className={`wf-cli-badge ${installed ? 'on' : 'off'}`}>
                              {installed ? '已安装' : '未安装'}
                            </span>
                          </div>
                          <p className="wf-cli-caps">{item.cap}</p>
                          <div className="wf-cli-actions">
                            <button
                              type="button"
                              className={`btn ${installed ? 'btn-secondary' : 'btn-primary'} sm`}
                              data-od-id={`wf-cli-install-${item.id}`}
                              disabled={busy || !api?.installCli}
                              onClick={() => void installProviderCli(item.id)}
                            >
                              {installed ? `重装 / 更新 ${item.shortName}` : item.installLabel}
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary sm"
                              onClick={() => setChannel('mcp')}
                            >
                              去配置 MCP 连接
                            </button>
                          </div>
                        </section>
                      );
                    })}
                  </div>

                  <section className="wf-api-card wf-nano-standalone" aria-label="Nano 真人精修策略">
                    <div className="wf-api-card-head">
                      <div>
                        <h2>Nano 真人精修策略（由 agy CLI 驱动）</h2>
                        <small>在角色四视图底图完成后自动调用反重力 agy CLI 执行高保真质感增强</small>
                      </div>
                      <span className={`wf-cli-badge ${autoNano ? 'on' : 'off'}`}>
                        {autoNano ? '已启用自动精修' : '手动触发'}
                      </span>
                    </div>
                    <div className="wf-cli-nano-box is-standalone">
                      <label>
                        <input
                          type="checkbox"
                          checked={autoNano}
                          disabled={busy || !api?.saveNanoRefine}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setAutoNano(checked);
                            if (api?.saveNanoRefine)
                              void runAgent(() => api.saveNanoRefine!(checked, nanoMode));
                          }}
                        />{' '}
                        角色底图生成后自动执行 Nano 精修
                      </label>
                      <label>
                        默认精修范围{' '}
                        <select
                          aria-label="Nano 默认精修模式"
                          value={nanoMode}
                          disabled={busy || !api?.saveNanoRefine}
                          onChange={(e) => {
                            const next = e.target.value as NanoRefineMode;
                            setNanoMode(next);
                            if (api?.saveNanoRefine)
                              void runAgent(() => api.saveNanoRefine!(autoNano, next));
                          }}
                        >
                          <option value="sheet_and_closeup">总图 + 高清面部特写（推荐）</option>
                          <option value="all_views">总图 + 全部 4 视角高清</option>
                        </select>
                      </label>
                    </div>
                  </section>
                </div>
              )}

              {channel === 'mcp' && (
                <div className="wf-channel-panel" data-od-id="wf-channel-mcp">
                  <div className="wf-mcp-intro">
                    <strong>什么是 MCP？</strong>
                    <span>
                      外部 AI 可通过 MCP 在你打开工作站时安全地读写当前项目。Gemini 桌面端走下方 HTTPS 远程授权；本机命令行工具（Codex、反重力 agy、Claude Code、Qwen Code、Cursor）可签发项目钥匙接入。若只用内置对话窗口，这里无需配置。
                    </span>
                  </div>

                  {api?.startGeminiMcp && (
                    <GeminiMcpSettingsCard
                      api={api}
                      status={status}
                      disabled={busy}
                      onBusyChange={setGeminiBusy}
                      onStatus={setStatus}
                    />
                  )}

                  <div className="wf-mcp-flow">
                    <section className="wf-mcp-step" data-od-id="wf-mcp-step-1">
                      <div className="wf-mcp-step-head">
                        <span className="wf-step-num">第 1 步</span>
                        <div>
                          <h2>给本机 / 命令行外部 AI 发一把「项目钥匙」</h2>
                          <small>不同软件可分开授权，决定它能看还是能改，随时可一键吊销。</small>
                        </div>
                      </div>
                      <fieldset
                        className="agent-fields hrb-agent-section"
                        disabled={!api || anyBusy}
                        style={{ border: 0, padding: 0 }}
                      >
                        <div className="wf-mcp-step-body">
                          <div className="wf-mcp-row">
                            <label className="wf-mcp-field">
                              <span>外部软件名称</span>
                              <input
                                aria-label="MCP 客户端名称"
                                value={clientName}
                                onChange={(e) => setClientName(e.target.value)}
                                maxLength={80}
                                placeholder="例如 Claude Code / 我的 Cursor"
                                style={{ width: 220 }}
                              />
                            </label>
                          </div>
                          <div className="wf-mcp-row">
                            <span className="wf-mcp-field">权限范围：</span>
                            <div className="wf-preset-group" role="group" aria-label="权限预设">
                              <button
                                type="button"
                                className={`btn sm ${mcpPreset === 'full' ? 'btn-primary' : 'btn-secondary'}`}
                                onClick={() => applyPreset('full')}
                              >
                                完整创作协助（推荐）
                              </button>
                              <button
                                type="button"
                                className={`btn sm ${mcpPreset === 'readonly' ? 'btn-primary' : 'btn-secondary'}`}
                                onClick={() => applyPreset('readonly')}
                              >
                                只读查看（安全模式）
                              </button>
                              <button
                                type="button"
                                className={`btn sm ${mcpPreset === 'custom' ? 'btn-primary' : 'btn-secondary'}`}
                                onClick={() => applyPreset('custom')}
                              >
                                自定义细粒度权限
                              </button>
                            </div>
                          </div>
                          {mcpPreset === 'custom' && (
                            <div className="wf-mcp-tools-grid">
                              {AGENT_TOOLS.map((tool) => (
                                <label className="wf-mcp-tool-check" key={tool}>
                                  <input
                                    type="checkbox"
                                    checked={tools.includes(tool)}
                                    onChange={(e) =>
                                      setTools(
                                        e.target.checked
                                          ? [...tools, tool]
                                          : tools.filter((t) => t !== tool),
                                      )
                                    }
                                  />
                                  <span>{AGENT_TOOL_LABELS[tool]}</span>
                                </label>
                              ))}
                            </div>
                          )}
                          <div className="wf-mcp-row">
                            <button
                              type="button"
                              className="btn btn-primary sm"
                              data-od-id="wf-mcp-issue-token"
                              disabled={!projectId || !clientName.trim() || !tools.length}
                              onClick={() => {
                                if (!projectId) return;
                                void runAgent(async () => {
                                  const issued = await api!.issue(clientName, tools, projectId);
                                  setToken(issued.token);
                                  return issued.status;
                                }, '项目钥匙已生成！请点击右侧「复制钥匙」，再按第 2 步粘贴即可。');
                              }}
                            >
                              生成项目钥匙
                            </button>
                            {!projectId && <span className="wf-mcp-hint">打开项目后可签发令牌</span>}
                            {projectId && !clientName.trim() && (
                              <span className="wf-mcp-hint">请先填写外部软件名称</span>
                            )}
                          </div>
                          {token && (
                            <div className="wf-mcp-row">
                              <input
                                aria-label="新 MCP 令牌（仅本次可复制）"
                                type="password"
                                readOnly
                                value={token}
                                autoComplete="off"
                                style={{ minWidth: 220 }}
                              />
                              <button
                                type="button"
                                className="btn btn-primary sm"
                                onClick={() => {
                                  const copiedToken = token;
                                  void copyText(copiedToken, '项目钥匙').then((copied) => {
                                    if (copied) {
                                      setToken((current) =>
                                        current === copiedToken ? '' : current,
                                      );
                                    }
                                  });
                                }}
                              >
                                复制钥匙并隐藏
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary sm"
                                onClick={() => setToken('')}
                              >
                                隐藏
                              </button>
                            </div>
                          )}
                        </div>
                      </fieldset>
                    </section>

                    <div className="wf-mcp-connector" aria-hidden="true" />

                    <section className="wf-mcp-step" data-od-id="wf-mcp-step-2">
                      <div className="wf-mcp-step-head">
                        <span className="wf-step-num">第 2 步</span>
                        <div>
                          <h2>选择你的外部 AI 工具，一键复制连接配置</h2>
                          <small>把配置粘贴到对应软件的 MCP 配置文件里，把其中的令牌占位符换成第 1 步的钥匙即可。</small>
                        </div>
                      </div>
                      <div className="wf-mcp-clients">
                        <div className="wf-mcp-client-card">
                          <b>OpenAI Codex CLI / App</b>
                          <small>粘贴到用户目录 <code>.codex/config.toml</code></small>
                          <button
                            type="button"
                            className="btn btn-secondary sm"
                            data-od-id="wf-mcp-copy-codex"
                            disabled={!status}
                            onClick={() => copyText(status!.codexStdioConfig, 'Codex MCP 配置')}
                          >
                            复制 Codex 配置（TOML）
                          </button>
                        </div>
                        <div className="wf-mcp-client-card">
                          <b>反重力 Antigravity（agy）</b>
                          <small>粘贴到 <code>.gemini/antigravity-cli/settings.json</code></small>
                          <button
                            type="button"
                            className="btn btn-secondary sm"
                            data-od-id="wf-mcp-copy-antigravity"
                            disabled={!status}
                            onClick={() =>
                              copyText(
                                status?.antigravityMcpConfig ?? fallbackMcpJson,
                                '反重力 MCP 配置',
                              )
                            }
                          >
                            复制反重力配置（JSON）
                          </button>
                        </div>
                        <div className="wf-mcp-client-card">
                          <b>Claude Code / Qwen Code / Cursor</b>
                          <small>粘贴到对应工具的 <code>mcpServers</code> JSON 配置</small>
                          <button
                            type="button"
                            className="btn btn-secondary sm"
                            data-od-id="wf-mcp-copy-generic"
                            disabled={!status}
                            onClick={() =>
                              copyText(
                                status?.genericMcpConfig ?? fallbackMcpJson,
                                '通用 MCP JSON 配置',
                              )
                            }
                          >
                            复制通用 MCP 配置（JSON）
                          </button>
                        </div>
                      </div>
                    </section>
                  </div>

                  {status && status.clients.length > 0 && (
                    <section className="wf-api-card" aria-label="已授权的外部 AI">
                      <div className="wf-api-card-head">
                        <div>
                          <h2>已授权的外部 AI（{status.clients.length}）</h2>
                          <small>以下客户端当前持有可访问工作站的钥匙，不需要时可立即吊销。</small>
                        </div>
                      </div>
                      <div className="wf-video-provider-list">
                        {status.clients.map((client) => {
                          const isFull = client.tools.length >= AGENT_TOOLS.length;
                          const isReadonly =
                            client.tools.length === READONLY_AGENT_TOOLS.length &&
                            client.tools.every((t) => (READONLY_AGENT_TOOLS as readonly AgentTool[]).includes(t));
                          const summaryLabel = isFull
                            ? `完整权限（${client.tools.length} 项）`
                            : isReadonly
                              ? `只读安全模式（${client.tools.length} 项）`
                              : `自定义权限（${client.tools.length} 项）`;
                          return (
                            <div className="wf-video-provider-row" key={client.id}>
                              <div className="wf-video-provider-info">
                                <strong>
                                  {client.name}
                                  <span className="wf-cli-badge on">{summaryLabel}</span>
                                </strong>
                                <details className="wf-client-tools-fold">
                                  <summary>查看已授权工具详情</summary>
                                  <p>{client.tools.map((t) => AGENT_TOOL_LABELS[t]).join('、')}</p>
                                </details>
                              </div>
                              <button
                                type="button"
                                className="btn btn-secondary sm"
                                disabled={anyBusy}
                                onClick={() => void runAgent(() => api!.revoke(client.id))}
                              >
                                吊销钥匙
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  <details className="set-disclosure wf-fallback-image-api" data-od-id="wf-mcp-advanced-http">
                    <summary>
                      <span className="set-disclosure-chev" aria-hidden="true">
                        <Icon name="chevR" size={14} />
                      </span>
                      <span>高级：局域网 / Tailscale 远程访问（本机使用无需开启）</span>
                    </summary>
                    <fieldset
                      className="agent-fields hrb-agent-section"
                      disabled={!api || anyBusy}
                      style={{ border: 0, padding: 0, marginTop: 10 }}
                    >
                      <div className="wf-mcp-step-body">
                        <div className="wf-mcp-row">
                          <label className="wf-mcp-field">
                            <span>监听地址</span>
                            <span className="select-wrap" style={{ width: 170 }}>
                              <select
                                aria-label="MCP 监听地址"
                                value={host}
                                onChange={(e) => setHost(e.target.value)}
                              >
                                {(status?.hosts ?? ['127.0.0.1']).map((h) => (
                                  <option key={h} value={h}>
                                    {h === '127.0.0.1' ? '本机 127.0.0.1' : `Tailscale ${h}`}
                                  </option>
                                ))}
                              </select>
                            </span>
                          </label>
                          <label className="wf-mcp-field">
                            <span>端口</span>
                            <input
                              aria-label="MCP 端口"
                              type="number"
                              min={1024}
                              max={65535}
                              value={port}
                              onChange={(e) => setPort(Number(e.target.value))}
                              style={{ width: 90 }}
                            />
                          </label>
                          <button
                            type="button"
                            className="btn btn-secondary sm"
                            onClick={() =>
                              void runAgent(() => (status?.address ? api!.stop() : api!.start(host, port)))
                            }
                          >
                            {status?.address ? '停止远程服务' : '启动远程服务'}
                          </button>
                        </div>
                        {status?.address && (
                          <div className="wf-mcp-row">
                            <code className="set-path-chip">{status.address}</code>
                          </div>
                        )}
                      </div>
                    </fieldset>
                  </details>
                </div>
              )}

              {channel === 'api' && (
                <div className="wf-channel-panel" data-od-id="wf-channel-api">
                  <section className="wf-api-card" data-od-id="wf-api-section-assistant">
                    <div className="wf-api-card-head">
                      <div>
                        <h2>助手 API 连接设置</h2>
                        <small>在这里保存接口并测试连接。对话模型在助手下拉菜单中选择。</small>
                      </div>
                      <span
                        className={`wf-cli-badge ${
                          assistantTest?.ok || status?.assistantApi?.configured ? 'on' : 'off'
                        }`}
                      >
                        {assistantTest
                          ? assistantTest.ok
                            ? '测试通过'
                            : '需检查'
                          : status?.assistantApi?.configured
                            ? '已保存密钥'
                            : '未配置密钥'}
                      </span>
                    </div>
                    <div className="wf-api-form-grid hrb-agent-section">
                      <label>
                        <span>接口平台</span>
                        <select
                          aria-label="AI 助手接口平台"
                          value={assistantProvider}
                          disabled={busy}
                          onChange={(e) => {
                            const next = e.target.value as AssistantApiProvider;
                            setAssistantKey('');
                  setAssistantProvider(next);
                            setAssistantBaseUrl(ASSISTANT_PRESETS[next].baseUrl);
                          }}
                        >
                          {Object.entries(ASSISTANT_PRESETS).map(([id, preset]) => (
                            <option key={id} value={id}>
                              {preset.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>API 地址</span>
                        <input
                          aria-label="AI 助手 API 地址"
                          value={assistantBaseUrl}
                          disabled={busy}
                          onChange={(e) => setAssistantBaseUrl(e.target.value)}
                          placeholder={ASSISTANT_PRESETS[assistantProvider].baseUrl}
                        />
                      </label>
                      <label>
                        <span>模型名称</span>
                        <input
                          aria-label="AI 助手模型名称"
                          value={assistantModel}
                          disabled={busy}
                          onChange={(e) => setAssistantModel(e.target.value)}
                          placeholder={ASSISTANT_PRESETS[assistantProvider].modelHint}
                        />
                      </label>
                      <label>
                        <span>API Key</span>
                        <input
                          aria-label="AI 助手 API Key"
                          type="password"
                          autoComplete="new-password"
                          value={assistantKey}
                          disabled={busy}
                          onChange={(e) => setAssistantKey(e.target.value)}
                          placeholder={
                            status?.assistantApi?.configured && sameApiOrigin(status.assistantApi.baseUrl, assistantBaseUrl) && status.assistantApi.provider === assistantProvider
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
                        data-od-id="wf-api-assistant-test"
                        disabled={
                          busy ||
                          !api?.saveAssistantApi ||
                          !api?.testAssistantApi ||
                          !assistantModel.trim()
                        }
                        onClick={() => void testAssistant()}
                      >
                        保存并测试连接
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary sm"
                        data-od-id="wf-api-assistant-save"
                        disabled={busy || !api?.saveAssistantApi || !assistantModel.trim()}
                        onClick={() =>
                          void runAgent(async () => {
                            const saved = await api!.saveAssistantApi!({
                              provider: assistantProvider,
                              baseUrl: assistantBaseUrl.trim(),
                              model: assistantModel.trim(),
                              ...(assistantKey ? { apiKey: assistantKey } : {}),
                            });
                            setAssistantKey('');
                            return saved;
                          }, '已保存 AI 助手 API 配置。')
                        }
                      >
                        保存助手 API
                      </button>
                      {assistantTest && (
                        <span className={`wf-cli-badge ${assistantTest.ok ? 'on' : 'off'}`}>
                          {assistantTest.ok ? '✓ ' : ''}
                          {assistantTest.status ? `${assistantTest.status} · ` : ''}
                          {assistantTest.message}
                        </span>
                      )}
                    </div>
                  </section>

                  <section className="wf-api-card" data-od-id="wf-api-section-image">
                    <div className="wf-api-card-head">
                      <div>
                        <h2>Image API（图片生成接口）</h2>
                        <small>用于角色四视图与图片生成的 HTTP 接口，与对话 / 提示词 API 独立</small>
                      </div>
                      <span
                        className={`wf-cli-badge ${status?.image.configured ? 'on' : 'off'}`}
                      >
                        {status?.image.configured ? '已保存密钥' : '未配置'}
                      </span>
                    </div>
                    <div className="wf-api-form-grid hrb-agent-section">
                      <label>
                        <span>生图 API 地址</span>
                        <input
                          aria-label="Image API 地址"
                          value={baseUrl}
                          onChange={(e) => setBaseUrl(e.target.value)}
                        />
                      </label>
                      <label>
                        <span>生图模型</span>
                        <input
                          aria-label="Image API 模型"
                          value={model}
                          onChange={(e) => setModel(e.target.value)}
                          placeholder="例如 gpt-image-1.5"
                        />
                      </label>
                      <label>
                        <span>生图 API Key</span>
                        <input
                          aria-label="Image API Key"
                          type="password"
                          autoComplete="new-password"
                          value={imageKey}
                          onChange={(e) => setImageKey(e.target.value)}
                          placeholder={status?.image.configured && sameApiOrigin(status.image.baseUrl, baseUrl) ? '已保存；留空保持' : '尚未配置'}
                        />
                      </label>
                    </div>
                    <div className="wf-cli-actions">
                      <button
                        type="button"
                        className="btn btn-secondary sm"
                        data-od-id="wf-api-image-save"
                        disabled={busy || !api || !model.trim()}
                        onClick={() =>
                          void runAgent(async () => {
                            const next = await api!.saveImage(
                              baseUrl,
                              model,
                              imageKey || undefined,
                            );
                            setImageKey('');
                            return next;
                          }, '已保存 Image API 配置。')
                        }
                      >
                        保存 Image API
                      </button>
                    </div>
                  </section>
                </div>
              )}
            </div>
          )}

          {domain === 'prompt' && (
            <div className="wf-domain-panel" data-od-id="wf-domain-prompt">
              <section className="wf-api-card" data-od-id="wf-route-prompt">
                <div className="wf-api-card-head">
                  <div>
                    <h2>默认调用渠道（CLI / API / MCP）</h2>
                    <small>选择提示词生成使用的 CLI、Prompt API 或外部 MCP 渠道</small>
                  </div>
                  <CapabilityRouteSelect
                    domain="prompt"
                    ariaLabel="工作流提示词默认渠道"
                    odId="wf-route-prompt-select"
                    sources={routeSources}
                    selection={routePrefs.prompt}
                    onSelect={selectRoute}
                  />
                </div>
              </section>
              <section className="wf-skill-card" data-od-id="wf-prompt-skill-card">
                <div className="wf-cli-card-head">
                  <div>
                    <h2>H3 导演内核 Skill（内置激活）</h2>
                    <small>自动约束分段时长、素材对齐、物理连续性与防跨段污染规则</small>
                  </div>
                  <span className="wf-cli-badge on">内核就绪</span>
                </div>
                <p className="wf-cli-caps">
                  当在「提示词」页面生成本场提示词时，系统会优先通过本内核 Skill 规划分镜节奏与人物/场景映射，再结合下方提示词语言模型输出成片提示词。
                </p>
                <div className="wf-cli-actions">
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    onClick={() => navigate('prompts')}
                  >
                    前往提示词生成页
                  </button>
                </div>
              </section>

              {apiSettings ? (
                apiSettings.phase === 'ready' ? (
                  <PromptApiCardContent />
                ) : (
                  <div className="wf-api-card">
                    <p className="wf-rail-empty">
                      {apiSettings.phase === 'loading'
                        ? '正在读取提示词 API 配置…'
                        : `无法读取全局 API 配置：${apiSettings.message ?? '请稍后重试'}`}
                    </p>
                  </div>
                )
              ) : (
                <section className="wf-api-card" data-od-id="wf-api-section-prompt">
                  <div className="wf-api-card-head">
                    <div>
                      <h2>提示词生成语言模型（Prompt API）</h2>
                      <small>专用于「提示词」页面剧本推理与分段提示词生成</small>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      onClick={() => navigate('settings', 's-api')}
                    >
                      前往总设置配置
                    </button>
                  </div>
                </section>
              )}
            </div>
          )}

          {domain === 'video' && (
            <div className="wf-domain-panel" data-od-id="wf-domain-video">
              <section className="wf-api-card" data-od-id="wf-route-video">
                <div className="wf-api-card-head">
                  <div>
                    <h2>默认调用渠道（CLI / API / MCP）</h2>
                    <small>选择视频生成使用的默认异步 Video API、Colab / ComfyUI 或 MCP 渠道</small>
                  </div>
                  <CapabilityRouteSelect
                    domain="video"
                    ariaLabel="工作流视频生成默认渠道"
                    odId="wf-route-video-select"
                    sources={routeSources}
                    selection={routePrefs.video}
                    onSelect={selectRoute}
                  />
                </div>
              </section>
              <section className="wf-api-card" data-od-id="wf-video-colab-card">
                <div className="wf-api-card-head">
                  <div>
                    <h2>Colab 云端算力生视频</h2>
                    <small>Google 账号登录、GPU 算力启动、云盘同步与隧道映射均已整合至工作流右侧边栏</small>
                  </div>
                  <span className={`wf-cli-badge ${colab?.auth.loggedIn ? 'on' : 'off'}`}>
                    {!colab?.environment.checked ? '待检测' : colab.auth.loggedIn ? '已登录' : '未登录'}
                  </span>
                </div>
                <div className="wf-api-summary-row">
                  <span>
                    {colab?.environment.checked
                      ? `${colab.auth.loggedIn ? colab.auth.email || 'Google 已登录' : '尚未登录 Google'} · ${colab.config.gpu} · ${colab.stageLabel}`
                      : '可在 AI 助手右侧栏的 Colab 标签检测环境和登录状态'}
                  </span>
                  <div className="wf-cli-actions">
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      onClick={() => setView('assistant')}
                    >
                      在右侧栏管理 Colab
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      onClick={() => setView('colab')}
                    >
                      全屏 Colab 控制台
                    </button>
                  </div>
                </div>
              </section>

              {apiSettings ? (
                apiSettings.phase === 'ready' ? (
                  <VideoApiCardContent />
                ) : (
                  <div className="wf-api-card">
                    <p className="wf-rail-empty">
                      {apiSettings.phase === 'loading'
                        ? '正在读取视频 API 配置…'
                        : `无法读取全局 API 配置：${apiSettings.message ?? '请稍后重试'}`}
                    </p>
                  </div>
                )
              ) : (
                <section className="wf-api-card" data-od-id="wf-api-section-video">
                  <div className="wf-api-card-head">
                    <div>
                      <h2>异步视频生成 API（云端队列 / MiniMax 等）</h2>
                      <small>专用于视频生成模型接入与默认网关切换</small>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      data-od-id="wf-settings-api-link"
                      onClick={() => navigate('settings', 's-api')}
                    >
                      前往总设置配置
                    </button>
                  </div>
                </section>
              )}
            </div>
          )}

          {domain === 'image' && (
            <div className="wf-domain-panel" data-od-id="wf-domain-image">
              <section className="wf-api-card" data-od-id="wf-route-image">
                <div className="wf-api-card-head">
                  <div>
                    <h2>默认调用渠道（CLI / API / MCP）</h2>
                    <small>选择角色四视图、场景参考与 Nano 精修使用的默认生图渠道</small>
                  </div>
                  <CapabilityRouteSelect
                    domain="image"
                    ariaLabel="工作流图片生成默认渠道"
                    odId="wf-route-image-select"
                    sources={routeSources}
                    selection={routePrefs.image}
                    onSelect={selectRoute}
                  />
                </div>
              </section>
              <section className="wf-api-card" data-od-id="wf-image-summary-card">
                <div className="wf-api-card-head">
                  <div>
                    <h2>当前生图渠道状态</h2>
                    <small>
                      CLI 通道：{codexInstalled ? 'Codex GPT Image 已就绪' : 'Codex 未安装'} ·{' '}
                      {agyInstalled ? '反重力 Nano 精修已就绪' : '反重力未安装'} · 独立生图 API：
                      {status?.image.configured ? status.image.model || '已配置' : '未配置'}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    onClick={() => navigate('settings', 's-cap-image')}
                  >
                    前往总设置
                  </button>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
