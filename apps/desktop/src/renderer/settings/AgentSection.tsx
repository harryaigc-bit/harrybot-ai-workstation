import { useCallback, useEffect, useState } from 'react';
import {
  AGENT_TOOLS,
  AGENT_TOOL_LABELS,
  READONLY_AGENT_TOOLS,
  type AgentStatus,
  type AgentTool,
  type CliProviderId,
  type NanoRefineMode,
  type OpenSourceVoiceApiMode,
  type OpenSourceVoiceEngineKind,
  type PreferredVoiceEngineMode,
} from '../../shared/agent';
import { doubaoSkill } from '../../shared/doubao';
import type { CodexView } from '../../shared/codex';
import { ApiManager } from '../api-settings/ApiManager';
import { Icon } from '../shell/Icon';
import { SettingsSectionHeader } from './SettingsPrimitives';
import { GeminiMcpSettingsCard } from './GeminiMcpSettingsCard';
export type AgentChannelTab = 'api' | 'cli' | 'mcp' | 'engines';
type McpPreset = 'readonly' | 'full' | 'custom';
const CODEX_STATUS_TEXT: Record<CodexView['status'], string> = {
  disconnected: '未连接',
  connecting: '连接中',
  ready: '已连接',
  running: '执行中',
  stopping: '正在停止',
  error: '连接需检查',
};
type McpCopyTarget = 'codex' | 'antigravity' | 'generic';
const SECONDARY_CLIS: readonly {
  readonly id: Extract<CliProviderId, 'claude' | 'qwen' | 'opencode' | 'cursor' | 'kimi'>;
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
  {
    id: 'opencode',
    name: 'OpenCode CLI',
    shortName: 'OpenCode',
    installLabel: '一键安装 OpenCode',
    cap: '开源多模型终端 Agent，安装后可通过通用 MCP JSON 读写当前创作工程。',
  },
  {
    id: 'cursor',
    name: 'Cursor CLI',
    shortName: 'Cursor CLI',
    installLabel: '前往安装 Cursor CLI',
    cap: 'Cursor 官方终端 Agent，结合本机 MCP 配置读写剧本与角色资料。',
  },
  {
    id: 'kimi',
    name: 'Kimi CLI',
    shortName: 'Kimi CLI',
    installLabel: '前往安装 Kimi CLI',
    cap: '月之暗面命令行助手，适合长剧本分析与中文大纲协同写作。',
  },
];
export function AgentSection({
  sectionId = 's-agent',
  focusMcp = false,
  initialTab,
  requestedTab = null,
  groupEyebrow,
  isGroupStart = false,
}: {
  readonly sectionId?: string;
  readonly focusMcp?: boolean;
  readonly initialTab?: AgentChannelTab;
  readonly requestedTab?: { readonly tab: AgentChannelTab; readonly seq: number } | null;
  readonly groupEyebrow?: string;
  readonly isGroupStart?: boolean;
} = {}): React.ReactElement {
  const api = window.hairuiboAgent;
  const [tab, setTab] = useState<AgentChannelTab>(focusMcp ? 'mcp' : (initialTab ?? 'api'));
  useEffect(() => { if (focusMcp) setTab('mcp'); }, [focusMcp]);
  useEffect(() => { if (requestedTab) setTab(requestedTab.tab); }, [requestedTab]);
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [codexView, setCodexView] = useState<CodexView | null>(null);
  const [geminiView, setGeminiView] = useState<CodexView | null>(null);
  const [host, setHost] = useState('127.0.0.1');
  const [port, setPort] = useState(43127);
  const [autoNano, setAutoNano] = useState(true);
  const [nanoMode, setNanoMode] = useState<NanoRefineMode>('sheet_and_closeup');
  const [name, setName] = useState('');
  const projectId = status?.projectId;
  const [doubaoWrite, setDoubaoWrite] = useState(false);
  const paired = status?.clients.find((c) => c.id === status.doubaoClientId);
  const [mcpPreset, setMcpPreset] = useState<McpPreset>('full');
  const [mcpCopyTarget, setMcpCopyTarget] = useState<McpCopyTarget>('codex');
  const [tools, setTools] = useState<AgentTool[]>([...AGENT_TOOLS]);
  const [token, setToken] = useState('');
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [geminiBusy, setGeminiBusy] = useState(false);
  const [voiceInstalling, setVoiceInstalling] = useState(false);
  const [voiceMode, setVoiceMode] = useState<PreferredVoiceEngineMode>('auto');
  const [osVoiceEnabled, setOsVoiceEnabled] = useState(false);
  const [osVoiceEngine, setOsVoiceEngine] = useState<OpenSourceVoiceEngineKind>('cosyvoice2');
  const [osVoiceBaseUrl, setOsVoiceBaseUrl] = useState('http://127.0.0.1:9880');
  const [osVoiceApiMode, setOsVoiceApiMode] = useState<OpenSourceVoiceApiMode>('cosyvoice');
  const [testingOsVoice, setTestingOsVoice] = useState(false);
  const anyBusy = busy || geminiBusy;
  const reload = useCallback(async () => {
    if (!api) return;
    setProblem('');
    try {
      const s = await api.status();
      setStatus(s);
      setPort(s.port);
      if (s.nanoRefine) {
        setAutoNano(s.nanoRefine.autoAfterSheet);
        setNanoMode(s.nanoRefine.mode);
      }
      if (s.voiceEngine) {
        setVoiceMode(s.voiceEngine.preferredProvider);
        setOsVoiceEnabled(s.voiceEngine.openSource.enabled);
        setOsVoiceEngine(s.voiceEngine.openSource.engine);
        setOsVoiceBaseUrl(s.voiceEngine.openSource.baseUrl);
        setOsVoiceApiMode(s.voiceEngine.openSource.apiMode);
      }
      if (window.hairuiboCodex?.read) {
        setCodexView(await window.hairuiboCodex.read().catch(() => null));
      }
      if (window.hairuiboGemini?.read) {
        setGeminiView(await window.hairuiboGemini.read().catch(() => null));
      }
    } catch {
      setProblem('无法读取 Agent 设置。');
    }
  }, [api]);
  useEffect(() => api?.onSettingsChanged?.((change) => {
    setStatus((previous) => {
      if (!previous) {
        void reload();
        return previous;
      }
      return { ...previous, ...change };
    });
    if (change.nanoRefine) {
      setAutoNano(change.nanoRefine.autoAfterSheet);
      setNanoMode(change.nanoRefine.mode);
    }
  }), [api, reload]);
  useEffect(() => {
    void reload();
  }, [reload]);
  const run = async (work: () => Promise<AgentStatus>, feedback?: string): Promise<void> => {
    if (anyBusy || !api) return;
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
        `已在终端引导 ${provider === 'codex' ? 'Codex' : '反重力（Antigravity）'} 登录，完成后可直接连接。`,
      );
    } catch (error) {
      setProblem(error instanceof Error ? error.message : '打开登录流程失败。');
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
  const installedCliCount =
    Number(codexInstalled) +
    Number(agyInstalled) +
    SECONDARY_CLIS.filter((item) => status?.cli?.[item.id]?.installed).length;
  const fallbackMcpJson = JSON.stringify(
    {
      mcpServers: {
        hairuibo: {
          command: 'Hairuibo.exe',
          args: ['<dist/main/agent-stdio.cjs>', '<appPath>'],
          env: {
            ELECTRON_RUN_AS_NODE: '1',
            HAIRUIBO_AGENT_USER_DATA: '<userData>',
            HAIRUIBO_AGENT_TOKEN: '<在此填入第 1 步生成的令牌>',
          },
        },
      },
    },
    null,
    2,
  );
  const showCli = tab === 'cli';
  const showMcp = tab === 'mcp';
  const showEngines = tab === 'engines';
  return (
    <section
      className={`sec hrb-agent-section${isGroupStart ? ' is-group-start' : ''}`}
      id={sectionId}
      data-od-id="set-agent"
    >
      <SettingsSectionHeader
        icon="share"
        groupEyebrow={groupEyebrow}
        title="API / CLI / MCP"
        actions={
          <>
            <span className="set-badge">
              {status ? `已检测 ${installedCliCount}/7 个 CLI` : '环境未连接'}
            </span>
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={!api || anyBusy}
              onClick={() => void reload()}
            >
              <Icon name="refresh" size={14} /> 重新检测
            </button>
          </>
        }
      />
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
      <div className="wf-underline-tabs" role="tablist" aria-label="API、CLI 与 MCP 分类">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'api'}
          onClick={() => setTab('api')}
        >
          API
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'cli'}
          onClick={() => setTab('cli')}
        >
          CLI 渠道
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'mcp'}
          onClick={() => setTab('mcp')}
        >
          MCP 渠道（外部 AI）
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'engines'}
          onClick={() => setTab('engines')}
        >
          本地引擎（Nano · 声纹）
        </button>
      </div>
      {tab === 'api' && (
        <div className="wf-channel-panel" id="s-api" data-od-id="set-api-management">
          <ApiManager externalStatus={status} onExternalStatus={setStatus} />
        </div>
      )}
      {tab !== 'api' && (
        <fieldset className="agent-fields" disabled={!api || anyBusy} style={{ border: 0, padding: 0 }}>
        {showCli && (
          <div className="wf-channel-panel" style={{ marginBottom: 18 }}>
            <div className="wf-cli-grid wf-uniform-grid">
              <section className="wf-cli-card">
                <div className="wf-cli-card-head">
                  <div>
                    <div className="wf-cli-title-row">
                      <span className="wf-cli-dot" data-provider="codex" aria-hidden="true" />
                      <h3>OpenAI Codex CLI</h3>
                    </div>
                    <small>{status?.cli?.codex.label ?? '正在检测本机 Codex CLI…'}</small>
                  </div>
                  <span className={`wf-cli-badge ${codexInstalled ? 'on' : 'off'}`}>
                    {codexInstalled ? '已安装' : '未安装'}
                  </span>
                </div>
                <p className="wf-cli-caps">
                  用于剧本策划、作品内容填充与日常问答，并支持 <strong>GPT Image 对话生图（免独立 Key）</strong>。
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
                      onClick={() => void setupLogin('codex')}
                    >
                      登录 / 切换账号
                    </button>
                  )}
                  <button
                    type="button"
                    className={`btn ${codexInstalled ? 'btn-secondary' : 'btn-primary'} sm`}
                    disabled={!api?.installCli}
                    onClick={() => void installProviderCli('codex')}
                  >
                    {codexInstalled ? '重装 / 更新 Codex CLI' : '一键安装 Codex CLI'}
                  </button>
                </div>
              </section>
              <section className="wf-cli-card">
                <div className="wf-cli-card-head">
                  <div>
                    <div className="wf-cli-title-row">
                      <span className="wf-cli-dot" data-provider="antigravity" aria-hidden="true" />
                      <h3>反重力 Antigravity CLI（agy）</h3>
                    </div>
                    <small>{status?.cli?.antigravity.label ?? '正在检测本机反重力 CLI…'}</small>
                  </div>
                  <span className={`wf-cli-badge ${agyInstalled ? 'on' : 'off'}`}>
                    {agyInstalled ? '已安装' : '未安装'}
                  </span>
                </div>
                <p className="wf-cli-caps">
                  支持长剧本协作、问题解答以及 <strong>Nano 真人精修 / 生图（免 API Key）</strong>。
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
                      onClick={() => void setupLogin('gemini')}
                    >
                      Google 账号登录
                    </button>
                  )}
                  <button
                    type="button"
                    className={`btn ${agyInstalled ? 'btn-secondary' : 'btn-primary'} sm`}
                    disabled={!api?.installCli}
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
                  <section key={item.id} className="wf-cli-card">
                    <div className="wf-cli-card-head">
                      <div>
                        <div className="wf-cli-title-row">
                          <span className="wf-cli-dot" data-provider={item.id} aria-hidden="true" />
                          <h3>{item.name}</h3>
                        </div>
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
                        disabled={!api?.installCli}
                        onClick={() => void installProviderCli(item.id)}
                      >
                        {installed ? `重装 / 更新 ${item.shortName}` : item.installLabel}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary sm"
                        onClick={() => setTab('mcp')}
                      >
                        去配置 MCP 连接
                      </button>
                    </div>
                  </section>
                );
              })}
              <section
                className="wf-cli-card wf-placeholder-card"
                data-od-id="cli-placeholder-custom"
              >
                <div className="wf-cli-card-head">
                  <div>
                    <div className="wf-cli-title-row">
                      <span className="wf-cli-dot" data-provider="custom" aria-hidden="true" />
                      <h3>其他本机 CLI / 终端</h3>
                    </div>
                    <small>通过 MCP 接入任意支持 stdio 的外部 CLI</small>
                  </div>
                  <span className="wf-cli-badge off">占位扩展</span>
                </div>
                <p className="wf-cli-caps">
                  如需接入其他外部终端 Agent，请切换到「MCP 渠道」生成项目钥匙与通用 JSON 配置。
                </p>
                <div className="wf-cli-actions">
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    onClick={() => setTab('mcp')}
                  >
                    前往复制通用 MCP 配置
                  </button>
                </div>
              </section>
            </div>
          </div>
        )}
        {showMcp && (
          <div className="wf-channel-panel" style={{ marginBottom: 18 }}>
            <div className="wf-cli-grid wf-uniform-grid">
              {api?.doubao && (
                <section className="wf-cli-card" data-od-id="mcp-doubao">
                  <div className="wf-cli-card-head">
                    <h3>豆包电脑版</h3>
                    <span className={`wf-cli-badge ${paired?.projectId === projectId && paired ? 'on' : 'off'}`}>
                      {paired ? (paired.projectId === projectId ? paired.name : '已授权其他项目') : '待授权'}
                    </span>
                  </div>
                  <p className="wf-cli-caps">
                    将插件导入豆包，选择「本地电脑」。豆包可能将工具结果发往云端。
                  </p>
                  <label className="wf-mcp-tool-check">
                    <input type="checkbox" checked={doubaoWrite} onChange={(e) => setDoubaoWrite(e.target.checked)} />
                    允许修改当前项目并调用生成服务
                  </label>
                  <small>{paired && '重新授权会替换原授权。'}同一 Windows 账户下的程序可使用此授权。</small>
                  <div className="wf-cli-actions">
                    <button className="btn btn-primary sm" disabled={!projectId || anyBusy}
                      onClick={() => projectId && void run(() => api.doubao!(projectId, doubaoWrite ? 'full' : 'readonly'),
                        '工作站本机 MCP 自检通过。请在豆包中导入选中的 ZIP，保持本项目打开。')}>
                      {projectId ? (doubaoWrite ? '授权创作并生成插件' : '只读授权并生成插件') : '请先打开项目'}
                    </button>
                    {paired && paired.projectId === projectId && (
                      <button className="btn btn-secondary sm" disabled={anyBusy}
                        onClick={() => projectId && void run(() => api.doubao!(projectId, 'test'), '本机 MCP 自检通过，已定位插件包。')}>
                        自检并定位插件
                      </button>
                    )}
                    {paired && paired.projectId === projectId && (
                      <button className="btn btn-secondary sm" disabled={anyBusy}
                        title="如果豆包支持本机命令但没有插件导入入口，请将说明粘贴到本地电脑任务"
                        onClick={() => void copyText('请按以下说明，在本地电脑读取 Harrybot 项目并概述影片进度。此次只读。\n' + doubaoSkill.slice(doubaoSkill.indexOf('# Harrybot')), '豆包本机调用说明')}>
                        复制调用说明
                      </button>
                    )}
                    {paired && <button className="linkbtn" disabled={anyBusy}
                      onClick={() => void run(() => api.revoke(paired.id), '豆包授权已撤销。')}>撤销豆包授权</button>}
                  </div>
                </section>
              )}
              {api?.startGeminiMcp ? (
                <GeminiMcpSettingsCard
                  compact
                  api={api}
                  status={status}
                  disabled={busy}
                  onBusyChange={setGeminiBusy}
                  onStatus={setStatus}
                />
              ) : (
                <section
                  className="wf-cli-card wf-placeholder-card"
                  data-od-id="mcp-gemini-placeholder"
                >
                  <div className="wf-cli-card-head">
                    <div>
                      <div className="wf-cli-title-row">
                        <span className="wf-cli-dot" data-provider="gemini" aria-hidden="true" />
                        <h3>Gemini 桌面端</h3>
                      </div>
                      <small>Tailscale HTTPS 远程 MCP 授权</small>
                    </div>
                    <span className="wf-cli-badge off">占位</span>
                  </div>
                  <p className="wf-cli-caps">桌面端就绪后可开启 Tailscale HTTPS 通道连接 Gemini 桌面端。</p>
                </section>
              )}
              <section className="wf-cli-card" data-od-id="set-mcp-step-1">
                <div className="wf-cli-card-head">
                  <div>
                    <div className="wf-cli-title-row">
                      <span className="wf-cli-dot" data-provider="codex" aria-hidden="true" />
                      <h3>签发外部 AI 令牌</h3>
                    </div>
                    <small>第 1 步 · 按客户端授权，可随时撤销</small>
                  </div>
                  <span className={`wf-cli-badge ${status?.clients.length ? 'on' : 'off'}`}>
                    {status?.clients.length ? `已授权 ${status.clients.length} 个` : '待签发'}
                  </span>
                </div>
                <div className="wf-mcp-compact-fields">
                  <input
                    aria-label="客户端名称"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={80}
                    placeholder="客户端名称（如 Claude Code / Cursor）"
                  />
                  <span className="select-wrap">
                    <select
                      aria-label="MCP 权限预设"
                      value={mcpPreset}
                      onChange={(e) => applyPreset(e.target.value as McpPreset)}
                    >
                      <option value="full">完整创作协助（推荐）</option>
                      <option value="readonly">只读查看（安全模式）</option>
                      <option value="custom">自定义细粒度权限</option>
                    </select>
                  </span>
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
                {token && (
                  <div className="wf-mcp-row">
                    <input
                      aria-label="新令牌（仅本次可复制）"
                      type="password"
                      readOnly
                      value={token}
                      autoComplete="off"
                      style={{ flex: 1, minWidth: 0 }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary sm"
                      onClick={async () => {
                        if (await copyText(token, '新令牌')) {
                          setToken((current) => (current === token ? '' : current));
                        }
                      }}
                    >
                      复制并隐藏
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
                {status && status.clients.length > 0 && (
                  <div className="wf-mcp-client-chips">
                    {status.clients.map((client) => (
                      <span key={client.id} className="wf-mcp-client-chip">
                        <span>{client.name}（{client.tools.length}）</span>
                        <button
                          type="button"
                          className="linkbtn"
                          onClick={() => void run(() => api!.revoke(client.id), '已撤销客户端授权。')}
                        >
                          撤销
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="wf-cli-actions">
                  <button
                    type="button"
                    className="btn btn-primary sm"
                    disabled={!projectId || !name.trim() || !tools.length}
                    onClick={() => {
                      if (!projectId) return;
                      void run(async () => {
                        const issued = await api!.issue(name, tools, projectId);
                        setToken(issued.token);
                        return issued.status;
                      }, '客户端令牌已生成！请立即复制并在第 2 步配置中填入。');
                    }}
                  >
                    创建客户端令牌
                  </button>
                  {!projectId && <span className="wf-mcp-hint">打开项目后可签发</span>}
                </div>
              </section>
              <section className="wf-cli-card" data-od-id="set-mcp-step-2">
                <div className="wf-cli-card-head">
                  <div>
                    <div className="wf-cli-title-row">
                      <span className="wf-cli-dot" data-provider="claude" aria-hidden="true" />
                      <h3>一键复制 MCP 配置</h3>
                    </div>
                    <small>第 2 步 · 选择外部工具后粘贴并填入令牌</small>
                  </div>
                  <span className="wf-cli-badge on">Stdio 本机</span>
                </div>
                <div className="wf-mcp-compact-fields">
                  <span className="select-wrap" style={{ width: '100%' }}>
                    <select
                      aria-label="目标 MCP 客户端格式"
                      value={mcpCopyTarget}
                      onChange={(e) => setMcpCopyTarget(e.target.value as McpCopyTarget)}
                    >
                      <option value="codex">OpenAI Codex CLI / App（.codex/config.toml）</option>
                      <option value="antigravity">反重力 Antigravity CLI（settings.json）</option>
                      <option value="generic">Claude / Qwen / OpenCode / Cursor / Kimi（通用 JSON）</option>
                    </select>
                  </span>
                </div>
                <p className="wf-cli-caps">
                  {mcpCopyTarget === 'codex'
                    ? '粘贴到用户目录 .codex/config.toml 并填入令牌即可连接当前工程。'
                    : mcpCopyTarget === 'antigravity'
                      ? '粘贴到 .gemini/antigravity-cli/settings.json 并填入令牌。'
                      : '粘贴到目标工具的 mcpServers JSON 配置并填入令牌。'}
                </p>
                <div className="wf-cli-actions">
                  <button
                    type="button"
                    className="btn btn-primary sm"
                    data-od-id="set-mcp-copy-btn"
                    disabled={!status}
                    onClick={() => {
                      if (mcpCopyTarget === 'codex') {
                        void copyText(status!.codexStdioConfig, 'Codex 本机配置');
                      } else if (mcpCopyTarget === 'antigravity') {
                        void copyText(status?.antigravityMcpConfig ?? fallbackMcpJson, '反重力 MCP 配置');
                      } else {
                        void copyText(status?.genericMcpConfig ?? fallbackMcpJson, '通用 MCP JSON 配置');
                      }
                    }}
                  >
                    一键复制配置
                  </button>
                </div>
              </section>
              <section className="wf-cli-card" data-od-id="set-mcp-advanced-http">
                <div className="wf-cli-card-head">
                  <div>
                    <div className="wf-cli-title-row">
                      <span className="wf-cli-dot" data-provider="qwen" aria-hidden="true" />
                      <h3>局域网 / Tailscale HTTP 服务</h3>
                    </div>
                    <small>仅用于跨设备连接</small>
                  </div>
                  <span className={`wf-cli-badge ${status?.address ? 'on' : 'off'}`}>
                    {status?.address ? '运行中' : '未启动'}
                  </span>
                </div>
                <div className="wf-mcp-compact-fields">
                  <span className="select-wrap" style={{ flex: 1 }}>
                    <select
                      aria-label="Agent 监听地址"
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
                  <input
                    aria-label="Agent 端口"
                    type="number"
                    min={1024}
                    max={65535}
                    value={port}
                    onChange={(e) => setPort(Number(e.target.value))}
                    style={{ width: 92 }}
                  />
                </div>
                {status?.address ? (
                  <p className="wf-cli-caps">
                    <code>{status.address}</code>
                  </p>
                ) : (
                  <p className="wf-cli-caps">默认走本机 stdio，仅局域网或自定义远程访问需启动 HTTP。</p>
                )}
                <div className="wf-cli-actions">
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    onClick={() =>
                      void run(() => (status?.address ? api!.stop() : api!.start(host, port)))
                    }
                  >
                    {status?.address ? '停止服务' : '启动服务'}
                  </button>
                </div>
              </section>
            </div>
          </div>
        )}
        {showEngines && (
          <div className="wf-channel-panel">
            <section className="wf-api-card" aria-label="四视图 Nano 真人精修">
              <div className="wf-api-card-head">
                <div>
                  <h3>四视图 · Nano 真人精修（Antigravity CLI）</h3>
                  <small>
                    {status?.nanoRefine?.available
                      ? '本机 Antigravity CLI 已就绪（免 API Key）'
                      : '未检测到本机 Antigravity CLI'}
                  </small>
                </div>
                <span className={`wf-cli-badge ${status?.nanoRefine?.available ? 'on' : 'off'}`}>
                  {status?.nanoRefine?.available ? 'CLI 已就绪' : '未就绪'}
                </span>
              </div>
              <div className="set-card-rows">
                <div className="set-card-row">
                  <div className="set-card-row-text">
                    <strong>Codex 生成底图后自动 Nano 精修</strong>
                    <small>在角色四视底图完成后自动调用反重力 agy CLI 执行高保真质感增强</small>
                  </div>
                  <label className="switch" title="自动 Nano 精修">
                    <input
                      type="checkbox"
                      aria-label="Codex 生成底图后自动 Nano 精修"
                      checked={autoNano}
                      disabled={!api?.saveNanoRefine}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setAutoNano(checked);
                        if (api?.saveNanoRefine) void run(() => api.saveNanoRefine!(checked, nanoMode));
                      }}
                    />
                    <i />
                  </label>
                </div>
                <div className="set-card-row">
                  <div className="set-card-row-text">
                    <strong>默认模式</strong>
                    <small>选择精修范围，推荐仅精修总图与面部特写以兼顾效率</small>
                  </div>
                  <span className="select-wrap" style={{ width: 'min(230px, 100%)' }}>
                    <select
                      aria-label="Nano 默认精修模式"
                      value={nanoMode}
                      disabled={!api?.saveNanoRefine}
                      onChange={(e) => {
                        const next = e.target.value as NanoRefineMode;
                        setNanoMode(next);
                        if (api?.saveNanoRefine) void run(() => api.saveNanoRefine!(autoNano, next));
                      }}
                    >
                      <option value="sheet_and_closeup">总图 + 高清面部特写（推荐）</option>
                      <option value="all_views">总图 + 全部 4 视角高清</option>
                    </select>
                  </span>
                </div>
              </div>
            </section>
            <section className="wf-api-card" aria-label="开源零样本捏声与克隆引擎">
              <div className="wf-api-card-head">
                <div>
                  <h3>角色专属声纹 · 捏声与零样本克隆引擎（CosyVoice 2 / IndexTTS / 豆包调度）</h3>
                  <small>
                    {osVoiceEnabled
                      ? `已启用本地零样本服务：${osVoiceEngine}（${osVoiceBaseUrl}）`
                      : status?.voiceEngine?.volcengine.configured
                        ? '已配置云端豆包语音；也可接入本地 CosyVoice 2 实现免费断网捏声与零样本克隆'
                        : '配置本地 CosyVoice 2 (http://127.0.0.1:9880) 或在「API」标签配置豆包语音'}
                  </small>
                </div>
                <span className={`wf-cli-badge ${osVoiceEnabled ? 'on' : 'off'}`}>
                  {osVoiceEnabled ? '已启用' : '未启用'}
                </span>
              </div>
              <div className="set-card-rows">
                <div className="set-card-row">
                  <div className="set-card-row-text">
                    <strong>全站默认语音调度策略</strong>
                    <small>决定角色捏声与电影台词配音时优先使用的声音引擎</small>
                  </div>
                  <span className="select-wrap" style={{ width: 'min(260px, 100%)' }}>
                    <select
                      aria-label="全站默认语音调度策略"
                      value={voiceMode}
                      disabled={!api?.saveVoiceEngine}
                      onChange={(e) => {
                        const nextMode = e.target.value as PreferredVoiceEngineMode;
                        setVoiceMode(nextMode);
                        if (api?.saveVoiceEngine) {
                          void run(
                            () => api.saveVoiceEngine!({ preferredProvider: nextMode }),
                            '已更新默认语音调度策略。',
                          );
                        }
                      }}
                    >
                      <option value="auto">自动优先（云端捏声 → 火山 → CosyVoice 2 → Kokoro）</option>
                      <option value="minimax_voice_design">优先 MiniMax Voice Design（云端捏声）</option>
                      <option value="elevenlabs_voice_design">优先 ElevenLabs Voice Design</option>
                      <option value="openai_audio_cloud">优先 OpenAI 兼容音频指令捏声</option>
                      <option value="volcengine_seed_tts">仅字节火山豆包语音</option>
                      <option value="cosyvoice2_local">优先本地 CosyVoice 2</option>
                      <option value="indextts_local">优先本地 IndexTTS 1.5</option>
                      <option value="kokoro_local">仅本地 Kokoro v1.1-zh</option>
                    </select>
                  </span>
                </div>
                <div className="set-card-row">
                  <div className="set-card-row-text">
                    <strong>启用本地开源零样本服务</strong>
                    <small>支持 CosyVoice 2 (0.5B)、IndexTTS 1.5、F5-TTS HTTP 服务或 ComfyUI 节点</small>
                  </div>
                  <label className="switch" title="启用本地开源零样本服务">
                    <input
                      type="checkbox"
                      aria-label="启用本地开源零样本服务"
                      checked={osVoiceEnabled}
                      onChange={(e) => setOsVoiceEnabled(e.target.checked)}
                    />
                    <i />
                  </label>
                </div>
                <div className="set-card-row">
                  <div className="set-card-row-text">
                    <strong>本地模型与接口协议</strong>
                    <small>CosyVoice 默认端口 127.0.0.1:9880</small>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <select
                      aria-label="开源声纹模型"
                      className="input"
                      style={{ width: 150 }}
                      value={osVoiceEngine}
                      onChange={(e) => setOsVoiceEngine(e.target.value as OpenSourceVoiceEngineKind)}
                    >
                      <option value="cosyvoice2">CosyVoice 2 (0.5B)</option>
                      <option value="indextts">IndexTTS 1.5</option>
                      <option value="f5tts">F5-TTS</option>
                    </select>
                    <select
                      aria-label="开源声纹协议"
                      className="input"
                      style={{ width: 140 }}
                      value={osVoiceApiMode}
                      onChange={(e) => setOsVoiceApiMode(e.target.value as OpenSourceVoiceApiMode)}
                    >
                      <option value="cosyvoice">CosyVoice HTTP</option>
                      <option value="openai_audio">OpenAI Audio 兼容</option>
                      <option value="comfyui">ComfyUI 音频节点</option>
                    </select>
                    <input
                      aria-label="开源声纹服务地址"
                      className="input"
                      style={{ width: 200 }}
                      value={osVoiceBaseUrl}
                      placeholder="http://127.0.0.1:9880"
                      onChange={(e) => setOsVoiceBaseUrl(e.target.value)}
                    />
                  </div>
                </div>
              </div>
              {api?.saveVoiceEngine && (
                <div className="wf-cli-actions">
                  <button
                    type="button"
                    className="btn btn-primary sm"
                    onClick={() =>
                      void run(
                        () =>
                          api.saveVoiceEngine!({
                            preferredProvider: voiceMode,
                            openSource: {
                              enabled: osVoiceEnabled,
                              engine: osVoiceEngine,
                              baseUrl: osVoiceBaseUrl.trim() || 'http://127.0.0.1:9880',
                              apiMode: osVoiceApiMode,
                            },
                          }),
                        '已保存本地开源零样本语音引擎配置。',
                      )
                    }
                  >
                    保存声纹引擎设置
                  </button>
                  {api.testVoiceEngine && (
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      disabled={testingOsVoice}
                      onClick={() => {
                        setTestingOsVoice(true);
                        setProblem('');
                        setNotice('');
                        void api
                          .saveVoiceEngine!({
                            preferredProvider: voiceMode,
                            openSource: {
                              enabled: osVoiceEnabled,
                              engine: osVoiceEngine,
                              baseUrl: osVoiceBaseUrl.trim() || 'http://127.0.0.1:9880',
                              apiMode: osVoiceApiMode,
                            },
                          })
                          .then((next) => {
                            setStatus(next);
                            return api.testVoiceEngine!('opensource');
                          })
                          .then((res) => {
                            if (res.ok) setNotice(res.message);
                            else setProblem(res.message);
                          })
                          .catch((error: unknown) =>
                            setProblem(error instanceof Error ? error.message : '连接测试失败。'),
                          )
                          .finally(() => setTestingOsVoice(false));
                      }}
                    >
                      {testingOsVoice ? '测试中…' : '测试连接'}
                    </button>
                  )}
                </div>
              )}
            </section>
            <section className="wf-api-card" aria-label="角色声纹开源语音">
              <div className="wf-api-card-head">
                <div>
                  <h3>角色声纹 · 本地开源真人语音（Kokoro v1.1-zh）</h3>
                  <small>
                    {status?.voiceprintEngine?.installed
                      ? `Kokoro v1.1-zh 已就绪（离线免费，${status.voiceprintEngine.speakerCounts.female} 女声 + ${status.voiceprintEngine.speakerCounts.male} 男声）`
                      : '尚未安装开源语音包（未安装时将使用 Windows 系统人声回退，严格锁定男女声）'}
                  </small>
                </div>
                <span
                  className={`wf-cli-badge ${status?.voiceprintEngine?.installed ? 'on' : 'off'}`}
                >
                  {status?.voiceprintEngine?.installed ? '已安装' : '待下载'}
                </span>
              </div>
              {status?.voiceprintEngine?.modelDir && (
                <div className="set-path-chip-row">
                  <span className="path set-path-chip">{status.voiceprintEngine.modelDir}</span>
                </div>
              )}
              {api?.installVoiceprintEngine && (
                <div className="wf-cli-actions">
                  <button
                    type="button"
                    className={`btn ${status?.voiceprintEngine?.installed ? 'btn-secondary' : 'btn-primary'} sm`}
                    data-od-id="install-voiceprint-engine"
                    disabled={voiceInstalling}
                    onClick={() => {
                      if (voiceInstalling) return;
                      setVoiceInstalling(true);
                      setProblem('');
                      setNotice('');
                      void api
                        .installVoiceprintEngine!()
                        .then((next) => {
                          setStatus(next);
                          setNotice('Kokoro v1.1-zh 开源语音包已就绪。');
                        })
                        .catch((error: unknown) =>
                          setProblem(error instanceof Error ? error.message : '开源语音包安装失败。'),
                        )
                        .finally(() => setVoiceInstalling(false));
                    }}
                  >
                    {voiceInstalling
                      ? '正在下载并校验开源语音包…'
                      : status?.voiceprintEngine?.installed
                        ? '重新校验 / 修复语音包'
                        : `一键下载开源语音包（约 ${status?.voiceprintEngine?.sizeHintMb ?? 155} MB）`}
                  </button>
                </div>
              )}
            </section>
          </div>
        )}
      </fieldset>
      )}
    </section>
  );
}
