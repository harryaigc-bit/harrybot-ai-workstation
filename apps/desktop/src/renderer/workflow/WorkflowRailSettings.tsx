import { sameApiOrigin } from '../api-settings/api-status';
import { useEffect, useState } from 'react';
import type { ColabStateView } from '@hairuibo/ipc-contracts';
import type {
  AgentStatus,
  AssistantApiProvider,
  CliProviderId,
  NanoRefineMode,
} from '../../shared/agent';
import { PromptApiDialog } from '../api-settings/PromptApiDialog';
import { VideoProviderDialog } from '../api-settings/VideoProviderDialog';
import { useOptionalApiSettings } from '../api-settings/ApiSettingsProvider';
import { defaultModelOf } from '../api-settings/api-status';
import { Icon } from '../shell/Icon';
import { RailDot, RailRow, RailSection, RailSubHeader, RailView, useRailStack } from './RailStack';

type SettingsRoute = 'cli' | 'assistant-api' | 'mcp' | 'nano' | 'image-api' | 'video-api';

const RAIL_CLI_PLATFORMS: readonly {
  readonly id: CliProviderId;
  readonly name: string;
  readonly roleHint: string;
}[] = [
  { id: 'codex', name: 'OpenAI Codex CLI', roleHint: '剧本与资产编写 · 内置 GPT 生图' },
  {
    id: 'antigravity',
    name: '反重力 Antigravity CLI（agy）',
    roleHint: '长剧本协同 · Nano 真人精修',
  },
  { id: 'claude', name: 'Claude Code CLI', roleHint: '长剧情梳理 · 支持 MCP 接入' },
  { id: 'qwen', name: 'Qwen Code（通义千问 CLI）', roleHint: '中文表达友好 · 支持 MCP 接入' },
];

const ASSISTANT_API_PRESETS: Readonly<
  Record<
    AssistantApiProvider,
    { readonly label: string; readonly baseUrl: string; readonly model: string }
  >
> = {
  openai: { label: 'OpenAI（官方 / 中转）', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1' },
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  gemini: {
    label: 'Google Gemini（OpenAI 兼容）',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-pro',
  },
  anthropic: {
    label: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-4-5',
  },
  custom: { label: '自定义 / 本地模型', baseUrl: 'http://127.0.0.1:11434/v1', model: '' },
};

export function WorkflowRailSettings({
  resetSignal,
  agentStatus,
  colabState,
  onRefreshAgentStatus,
  onSwitchToColab,
  onOpenFullSettings,
  onOpenMcpSettings,
}: {
  readonly resetSignal?: number;
  readonly agentStatus: AgentStatus | null;
  readonly colabState: ColabStateView | null;
  readonly onRefreshAgentStatus: () => void;
  readonly onSwitchToColab: () => void;
  readonly onOpenFullSettings: () => void;
  readonly onOpenMcpSettings: () => void;
}): React.ReactElement {
  const apiSettings = useOptionalApiSettings();
  const stack = useRailStack<SettingsRoute>(resetSignal);
  const [cliBusy, setCliBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ readonly ok: boolean; readonly text: string } | null>(
    null,
  );

  // Assistant API inline state
  const [apiProvider, setApiProvider] = useState<AssistantApiProvider>(
    agentStatus?.assistantApi?.provider ?? 'openai',
  );
  const [apiBaseUrl, setApiBaseUrl] = useState(
    agentStatus?.assistantApi?.baseUrl ?? ASSISTANT_API_PRESETS.openai.baseUrl,
  );
  const [apiModel, setApiModel] = useState(agentStatus?.assistantApi?.model ?? '');
  const [apiKey, setApiKey] = useState('');
  const [apiBusy, setApiBusy] = useState(false);

  // Prompt / Image inline state
  const [promptOpen, setPromptOpen] = useState(false);
  const [videoProviderId, setVideoProviderId] = useState<string | null | undefined>(undefined);
  const [nanoAuto, setNanoAuto] = useState(agentStatus?.nanoRefine?.autoAfterSheet ?? true);
  const [nanoMode, setNanoMode] = useState<NanoRefineMode>(
    agentStatus?.nanoRefine?.mode ?? 'sheet_and_closeup',
  );
  const [nanoBusy, setNanoBusy] = useState(false);

  const [imgBaseUrl, setImgBaseUrl] = useState(
    agentStatus?.image?.baseUrl ?? 'https://api.openai.com/v1',
  );
  const [imgModel, setImgModel] = useState(agentStatus?.image?.model ?? '');
  const [imgKey, setImgKey] = useState('');
  const [imgBusy, setImgBusy] = useState(false);

  useEffect(() => {
    if (!agentStatus) return;
    if (agentStatus.assistantApi) {
      setApiProvider(agentStatus.assistantApi.provider);
      setApiBaseUrl(
        agentStatus.assistantApi.baseUrl ||
          ASSISTANT_API_PRESETS[agentStatus.assistantApi.provider].baseUrl,
      );
      setApiModel(agentStatus.assistantApi.model);
    }
    if (agentStatus.nanoRefine) {
      setNanoAuto(agentStatus.nanoRefine.autoAfterSheet);
      setNanoMode(agentStatus.nanoRefine.mode);
    }
    setImgBaseUrl(agentStatus.image.baseUrl || 'https://api.openai.com/v1');
    setImgModel(agentStatus.image.model || '');
  }, [agentStatus]);

  useEffect(() => window.hairuiboAgent?.onSettingsChanged?.((change) => {
    if (change.assistantApi) {
      setApiProvider(change.assistantApi.provider);
      setApiBaseUrl(change.assistantApi.baseUrl);
      setApiModel(change.assistantApi.model);
      setApiKey('');
      setFeedback(null);
    }
    if (change.image) {
      setImgBaseUrl(change.image.baseUrl);
      setImgModel(change.image.model);
      setImgKey('');
    }
    if (change.nanoRefine) {
      setNanoAuto(change.nanoRefine.autoAfterSheet);
      setNanoMode(change.nanoRefine.mode);
    }
  }), []);

  const installCli = async (provider: CliProviderId): Promise<void> => {
    const install = window.hairuiboAgent?.installCli;
    if (!install || cliBusy) return;
    setCliBusy(provider);
    setFeedback(null);
    try {
      const res = await install(provider);
      setFeedback({ ok: true, text: res.message });
    } catch (error) {
      setFeedback({ ok: false, text: error instanceof Error ? error.message : '启动 CLI 安装失败。' });
    } finally {
      setCliBusy(null);
    }
  };

  const setupCliLogin = async (provider: 'codex' | 'antigravity'): Promise<void> => {
    const target = provider === 'codex' ? window.hairuiboCodex : window.hairuiboGemini;
    if (!target?.setup || cliBusy) return;
    setCliBusy(`login:${provider}`);
    setFeedback(null);
    try {
      await target.setup();
      setFeedback({
        ok: true,
        text: `已在终端打开 ${provider === 'codex' ? 'Codex' : '反重力（agy）'} 登录向导。`,
      });
    } catch (error) {
      setFeedback({ ok: false, text: error instanceof Error ? error.message : '打开登录向导失败。' });
    } finally {
      setCliBusy(null);
    }
  };

  const saveAndTestAssistantApi = async (): Promise<void> => {
    const agent = window.hairuiboAgent;
    if (!agent?.saveAssistantApi || !agent?.testAssistantApi || apiBusy) return;
    setApiBusy(true);
    setFeedback(null);
    try {
      await agent.saveAssistantApi({
        provider: apiProvider,
        baseUrl: apiBaseUrl.trim(),
        model: apiModel.trim(),
        ...(apiKey ? { apiKey } : {}),
      });
      setApiKey('');
      const test = await agent.testAssistantApi();
      setFeedback({ ok: test.ok, text: test.message });
      onRefreshAgentStatus();
    } catch (error) {
      setFeedback({
        ok: false,
        text: error instanceof Error ? error.message : '保存并测试助手 API 失败。',
      });
    } finally {
      setApiBusy(false);
    }
  };

  const copyMcpConfig = (text: string | undefined, name: string): void => {
    if (!text) {
      setFeedback({ ok: false, text: `${name}暂不可用，请先刷新环境检测。` });
      return;
    }
    void navigator.clipboard?.writeText?.(text).then(
      () => setFeedback({ ok: true, text: `已复制 ${name}，可直接粘贴到外部 AI 客户端。` }),
      () => setFeedback({ ok: false, text: `复制 ${name}失败。` }),
    );
  };

  const updateNano = async (auto: boolean, mode: NanoRefineMode): Promise<void> => {
    setNanoAuto(auto);
    setNanoMode(mode);
    const save = window.hairuiboAgent?.saveNanoRefine;
    if (!save || nanoBusy) return;
    setNanoBusy(true);
    try {
      await save(auto, mode);
      setFeedback({ ok: true, text: '已更新 Nano 真人质感精修策略。' });
      onRefreshAgentStatus();
    } catch (error) {
      setFeedback({ ok: false, text: error instanceof Error ? error.message : '更新精修设置失败。' });
    } finally {
      setNanoBusy(false);
    }
  };

  const saveFallbackImage = async (): Promise<void> => {
    const save = window.hairuiboAgent?.saveImage;
    if (!save || imgBusy) return;
    setImgBusy(true);
    setFeedback(null);
    try {
      await save(imgBaseUrl.trim(), imgModel.trim(), ...(imgKey ? [imgKey] : []));
      setImgKey('');
      setFeedback({ ok: true, text: '已保存备用生图接口设置。' });
      onRefreshAgentStatus();
    } catch (error) {
      setFeedback({ ok: false, text: error instanceof Error ? error.message : '保存生图设置失败。' });
    } finally {
      setImgBusy(false);
    }
  };

  const installedCliCount = RAIL_CLI_PLATFORMS.filter(
    (item) => agentStatus?.cli?.[item.id]?.installed,
  ).length;
  const promptModel =
    apiSettings?.phase === 'ready' && apiSettings.prompt ? defaultModelOf(apiSettings.prompt) : null;
  const videoProviders = apiSettings?.phase === 'ready' ? apiSettings.video : [];
  const defaultVideo = videoProviders.find((p) => p.isDefault) ?? videoProviders[0];
  const route = stack.current;

  const feedbackBanner = feedback && (
    <div
      className={`wf-insp-note ${feedback.ok ? 'is-ok' : 'is-bad'}`}
      role={feedback.ok ? 'status' : 'alert'}
      style={{ margin: '8px 16px 0' }}
    >
      <span>{feedback.text}</span>
      <button type="button" className="wf-insp-mini-btn" onClick={() => setFeedback(null)}>
        关闭
      </button>
    </div>
  );

  const dialogs = (
    <>
      {promptOpen && <PromptApiDialog onClose={() => setPromptOpen(false)} />}
      {videoProviderId !== undefined && (
        <VideoProviderDialog
          providerId={videoProviderId}
          onClose={() => setVideoProviderId(undefined)}
        />
      )}
    </>
  );

  // ── Level 2: CLI ──
  if (route === 'cli') {
    return (
      <>
        <RailView viewKey="set-cli" direction={stack.direction} odId="wf-rail-panel-settings">
          <RailSubHeader
            backLabel="设置"
            title="本机 CLI 工具"
            onBack={() => {
              setFeedback(null);
              stack.pop();
            }}
            onExpand={onOpenFullSettings}
            expandTitle="打开完整设置页"
          />
          {feedbackBanner}
          <RailSection
            first
            title="已支持平台"
            count={RAIL_CLI_PLATFORMS.length}
            action={
              <button type="button" className="link-btn" onClick={onRefreshAgentStatus}>
                重检环境
              </button>
            }
          >
            <div className="wf-insp-list">
              {RAIL_CLI_PLATFORMS.map((cli) => {
                const installed = agentStatus?.cli?.[cli.id]?.installed ?? false;
                const loginTarget =
                  cli.id === 'codex' || cli.id === 'antigravity' ? cli.id : null;
                return (
                  <RailRow
                    key={cli.id}
                    leading={<RailDot tone={installed ? 'ok' : 'warn'} />}
                    title={cli.name}
                    subtitle={cli.roleHint}
                    trailing={
                      <>
                        <button
                          type="button"
                          className={`wf-insp-mini-btn${installed ? '' : ' is-primary'}`}
                          data-od-id={`wf-rail-cli-install-${cli.id}`}
                          disabled={cliBusy !== null || !window.hairuiboAgent?.installCli}
                          onClick={() => void installCli(cli.id)}
                        >
                          {installed ? '更新' : '安装'}
                        </button>
                        {installed && loginTarget && (
                          <button
                            type="button"
                            className="wf-insp-mini-btn"
                            disabled={cliBusy !== null}
                            onClick={() => void setupCliLogin(loginTarget)}
                          >
                            登录
                          </button>
                        )}
                      </>
                    }
                  />
                );
              })}
            </div>
          </RailSection>
        </RailView>
        {dialogs}
      </>
    );
  }

  // ── Level 2: Assistant API ──
  if (route === 'assistant-api') {
    return (
      <>
        <RailView viewKey="set-assistant-api" direction={stack.direction} odId="wf-rail-panel-settings">
          <RailSubHeader
            backLabel="设置"
            title="助手 API"
            onBack={() => {
              setFeedback(null);
              stack.pop();
            }}
            onExpand={onOpenFullSettings}
            expandTitle="打开完整设置页"
          />
          {feedbackBanner}
          <RailSection first title="接口连接测试">
            <div className="wf-insp-form">
              <label>
                <span>服务商预设</span>
                <select
                  value={apiProvider}
                  onChange={(e) => {
                    const next = e.target.value as AssistantApiProvider;
                    setApiKey('');
                  setApiProvider(next);
                    setApiBaseUrl(ASSISTANT_API_PRESETS[next].baseUrl);
                    if (ASSISTANT_API_PRESETS[next].model) {
                      setApiModel(ASSISTANT_API_PRESETS[next].model);
                    }
                  }}
                >
                  {Object.entries(ASSISTANT_API_PRESETS).map(([id, item]) => (
                    <option key={id} value={id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>接口地址（Base URL）</span>
                <input value={apiBaseUrl} onChange={(e) => setApiBaseUrl(e.target.value)} />
              </label>
              <label>
                <span>模型名称</span>
                <input
                  value={apiModel}
                  onChange={(e) => setApiModel(e.target.value)}
                  placeholder={ASSISTANT_API_PRESETS[apiProvider].model || '填写模型 ID'}
                />
              </label>
              <label>
                <span>API 密钥</span>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={
                    agentStatus?.assistantApi?.configured && sameApiOrigin(agentStatus.assistantApi.baseUrl, apiBaseUrl) && agentStatus.assistantApi.provider === apiProvider ? '已保存密钥（留空保持不变）' : '输入 API Key'
                  }
                />
              </label>
              <div className="wf-insp-actions-row" style={{ marginTop: 2 }}>
                <button
                  type="button"
                  className="wf-insp-primary-btn"
                  data-od-id="wf-rail-assistant-api-save"
                  disabled={apiBusy || !window.hairuiboAgent?.saveAssistantApi}
                  onClick={() => void saveAndTestAssistantApi()}
                >
                  {apiBusy ? '保存并测试中…' : '保存并测试连接'}
                </button>
              </div>
            </div>
          </RailSection>
        </RailView>
        {dialogs}
      </>
    );
  }

  // ── Level 2: MCP ──
  if (route === 'mcp') {
    return (
      <>
        <RailView viewKey="set-mcp" direction={stack.direction} odId="wf-rail-panel-settings">
          <RailSubHeader
            backLabel="设置"
            title="外部 AI（MCP）"
            onBack={() => {
              setFeedback(null);
              stack.pop();
            }}
            onExpand={onOpenFullSettings}
            expandTitle="打开高级 MCP 令牌管理"
          />
          {feedbackBanner}
          <RailSection first title="一键复制客户端配置">
            <div className="wf-insp-list">
              <RailRow
                title="Gemini 远程 MCP"
                value={agentStatus?.geminiMcp?.running ?
                  agentStatus.geminiMcp.projectId !== agentStatus.projectId ? '属于其他项目' :
                    agentStatus.geminiMcp.linked ? '已连接' : '等待连接' : '未启用'}
                chevron="expand"
                onClick={onOpenMcpSettings}
              />
              <RailRow
                leading={<Icon name="copy" size={14} />}
                title="复制 Codex MCP 配置"
                onClick={() => copyMcpConfig(agentStatus?.codexStdioConfig, 'Codex MCP 配置')}
              />
              <RailRow
                leading={<Icon name="copy" size={14} />}
                title="复制反重力 MCP 配置"
                onClick={() => copyMcpConfig(agentStatus?.antigravityMcpConfig, '反重力 MCP 配置')}
              />
              <RailRow
                leading={<Icon name="copy" size={14} />}
                title="复制通用 MCP 配置"
                onClick={() => copyMcpConfig(agentStatus?.genericMcpConfig, '通用 MCP 配置')}
              />
            </div>
          </RailSection>
          <RailSection>
            <RailRow
              leading={<Icon name="sliders" size={14} />}
              title="管理授权客户端与 HTTP 令牌"
              value={agentStatus?.clients?.length ? `${agentStatus.clients.length} 个` : undefined}
              chevron="expand"
              onClick={onOpenFullSettings}
            />
          </RailSection>
        </RailView>
        {dialogs}
      </>
    );
  }

  // ── Level 2: Nano Refine ──
  if (route === 'nano') {
    return (
      <>
        <RailView viewKey="set-nano" direction={stack.direction} odId="wf-rail-panel-settings">
          <RailSubHeader
            backLabel="设置"
            title="Nano 真人精修"
            onBack={() => {
              setFeedback(null);
              stack.pop();
            }}
          />
          {feedbackBanner}
          <RailSection first>
            <div className="wf-insp-form">
              <label className="wf-insp-check">
                <input
                  type="checkbox"
                  className="wf-insp-switch"
                  checked={nanoAuto}
                  disabled={nanoBusy}
                  onChange={(e) => void updateNano(e.target.checked, nanoMode)}
                />
                <span>四视图入库后自动 Nano 去噪</span>
              </label>
              <label>
                <span>精修范围</span>
                <select
                  value={nanoMode}
                  disabled={nanoBusy}
                  onChange={(e) => void updateNano(nanoAuto, e.target.value as NanoRefineMode)}
                >
                  <option value="sheet_and_closeup">总图 + 面部特写（约 40 秒）</option>
                  <option value="all_views">全部 4 张裁片全精修（约 90 秒）</option>
                </select>
              </label>
            </div>
            <p className="wf-insp-note">
              <span>
                {agentStatus?.nanoRefine?.available
                  ? '本机反重力（agy）精修环境已就绪。'
                  : '需要先在本机安装反重力 CLI（agy）才能自动执行真人去噪。'}
              </span>
            </p>
          </RailSection>
        </RailView>
        {dialogs}
      </>
    );
  }

  // ── Level 2: Fallback Image API ──
  if (route === 'image-api') {
    return (
      <>
        <RailView viewKey="set-image-api" direction={stack.direction} odId="wf-rail-panel-settings">
          <RailSubHeader
            backLabel="设置"
            title="备用生图 API"
            onBack={() => {
              setFeedback(null);
              stack.pop();
            }}
          />
          {feedbackBanner}
          <RailSection first title="独立生图通道（可选）">
            <div className="wf-insp-form">
              <label>
                <span>接口地址</span>
                <input value={imgBaseUrl} onChange={(e) => setImgBaseUrl(e.target.value)} />
              </label>
              <label>
                <span>模型名称</span>
                <input
                  value={imgModel}
                  onChange={(e) => setImgModel(e.target.value)}
                  placeholder="如 gpt-image-1"
                />
              </label>
              <label>
                <span>API 密钥</span>
                <input
                  type="password"
                  value={imgKey}
                  onChange={(e) => setImgKey(e.target.value)}
                  placeholder={agentStatus?.image?.configured && sameApiOrigin(agentStatus.image.baseUrl, imgBaseUrl) ? '已保存（留空保持不变）' : '输入 Key'}
                />
              </label>
              <div className="wf-insp-actions-row" style={{ marginTop: 2 }}>
                <button
                  type="button"
                  className="wf-insp-primary-btn"
                  disabled={imgBusy || !window.hairuiboAgent?.saveImage}
                  onClick={() => void saveFallbackImage()}
                >
                  {imgBusy ? '保存中…' : '保存生图配置'}
                </button>
              </div>
            </div>
          </RailSection>
        </RailView>
        {dialogs}
      </>
    );
  }

  // ── Level 2: Video APIs ──
  if (route === 'video-api') {
    return (
      <>
        <RailView viewKey="set-video-api" direction={stack.direction} odId="wf-rail-panel-settings">
          <RailSubHeader
            backLabel="设置"
            title="异步视频 API"
            onBack={() => {
              setFeedback(null);
              stack.pop();
            }}
            onExpand={onOpenFullSettings}
            expandTitle="打开完整设置页"
          />
          <RailSection
            first
            title="已配置通道"
            count={videoProviders.length}
            action={
              <button
                type="button"
                className="wf-insp-mini-btn is-primary"
                data-od-id="wf-rail-video-api"
                onClick={() => setVideoProviderId(null)}
              >
                新增
              </button>
            }
          >
            {videoProviders.length === 0 ? (
              <p className="wf-insp-note" style={{ marginTop: 0 }}>
                尚未配置云端异步视频 API，点击右上角「新增」即可接入。
              </p>
            ) : (
              <div className="wf-insp-list">
                {videoProviders.map((provider) => {
                  const m = defaultModelOf(provider);
                  return (
                    <RailRow
                      key={provider.providerId}
                      leading={<RailDot tone={provider.enabled ? 'ok' : 'idle'} />}
                      title={provider.displayName}
                      subtitle={m?.modelId}
                      value={provider.isDefault ? '默认' : provider.enabled ? '已启用' : '已禁用'}
                      chevron="push"
                      onClick={() => setVideoProviderId(provider.providerId)}
                    />
                  );
                })}
              </div>
            )}
          </RailSection>
        </RailView>
        {dialogs}
      </>
    );
  }

  // ── Level 1: Root Grouped Settings List ──
  return (
    <>
      <RailView viewKey="settings-root" direction={stack.direction} odId="wf-rail-panel-settings">
        {feedbackBanner}
        <RailSection first title="AI 助手">
          <div className="wf-insp-list">
            <RailRow
              odId="wf-rail-set-cli"
              title="本机 CLI"
              value={`${installedCliCount}/4 已安装`}
              chevron="push"
              onClick={() => stack.push('cli')}
            />
            <RailRow
              odId="wf-rail-set-assistant-api"
              title="助手 API"
              value={
                agentStatus?.assistantApi?.configured
                  ? `${agentStatus.assistantApi.model || '接口'} · 已配置`
                  : '未配置'
              }
              chevron="push"
              onClick={() => stack.push('assistant-api')}
            />
            <RailRow
              odId="wf-rail-set-mcp"
              title="外部 AI（MCP）"
              value={
                agentStatus?.clients?.length
                  ? `${agentStatus.clients.length} 个已授权`
                  : '复制配置'
              }
              chevron="push"
              onClick={() => stack.push('mcp')}
            />
          </div>
        </RailSection>

        <RailSection title="提示词与生图">
          <div className="wf-insp-list">
            <RailRow
              odId="wf-rail-prompt-api"
              title="提示词模型"
              value={promptModel ? promptModel.modelId : '未配置'}
              chevron="push"
              onClick={() => setPromptOpen(true)}
            />
            <RailRow
              odId="wf-rail-nano-row"
              title="Nano 真人精修"
              value={
                nanoAuto
                  ? nanoMode === 'all_views'
                    ? '自动 · 全 4 片'
                    : '自动 · 总图+特写'
                  : '手动'
              }
              trailing={
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="自动 Nano 真人精修"
                  className="wf-insp-switch"
                  checked={nanoAuto}
                  disabled={nanoBusy}
                  onChange={(e) => void updateNano(e.target.checked, nanoMode)}
                />
              }
              onClick={() => stack.push('nano')}
            />
            <RailRow
              odId="wf-rail-set-image-api"
              title="备用生图 API"
              value={
                agentStatus?.image?.configured
                  ? agentStatus.image.model || '已配置'
                  : '未配置'
              }
              chevron="push"
              onClick={() => stack.push('image-api')}
            />
          </div>
        </RailSection>

        <RailSection title="视频生成">
          <div className="wf-insp-list">
            <RailRow
              odId="wf-rail-goto-colab"
              title="Colab 云端"
              value={
                colabState?.tunnel.active
                  ? `已连接 · ${colabState.config.gpu}`
                  : colabState?.auth.loggedIn
                    ? '已登录'
                    : '未连接'
              }
              chevron="push"
              onClick={onSwitchToColab}
            />
            <RailRow
              odId="wf-rail-set-video-api"
              title="异步视频 API"
              value={
                defaultVideo
                  ? `${defaultVideo.displayName.replace(/官方|API/g, '').trim()} · 默认`
                  : videoProviders.length > 0
                    ? `${videoProviders.length} 个通道`
                    : '未配置'
              }
              chevron="push"
              onClick={() => stack.push('video-api')}
            />
          </div>
        </RailSection>

        <RailSection>
          <div className="wf-insp-list">
            <RailRow
              odId="wf-rail-assistant-settings"
              leading={<Icon name="sliders" size={14} />}
              title="完整设置与高级令牌"
              chevron="expand"
              onClick={onOpenFullSettings}
            />
          </div>
        </RailSection>
      </RailView>
      {dialogs}
    </>
  );
}
