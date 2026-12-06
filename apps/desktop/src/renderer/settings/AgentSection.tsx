import { useCallback, useEffect, useState } from 'react';
import {
  AGENT_TOOLS,
  AGENT_TOOL_LABELS,
  READONLY_AGENT_TOOLS,
  type AgentStatus,
  type AgentTool,
  type CliProviderId,
  type NanoRefineMode,
} from '../../shared/agent';
import type { CodexView } from '../../shared/codex';
import { Icon } from '../shell/Icon';
import { SettingsSectionHeader } from './SettingsPrimitives';
import { GeminiMcpSettingsCard } from './GeminiMcpSettingsCard';

type AgentChannelTab = 'all' | 'cli' | 'mcp' | 'engines';
type McpPreset = 'readonly' | 'full' | 'custom';

const CODEX_STATUS_TEXT: Record<CodexView['status'], string> = {
  disconnected: '未连接',
  connecting: '连接中',
  ready: '已连接',
  running: '执行中',
  stopping: '正在停止',
  error: '连接需检查',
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

export function AgentSection({
  sectionId = 's-agent',
  focusMcp = false,
}: {
  readonly sectionId?: string;
  readonly focusMcp?: boolean;
} = {}): React.ReactElement {
  const api = window.hairuiboAgent;
  const [tab, setTab] = useState<AgentChannelTab>(focusMcp ? 'mcp' : 'all');
  useEffect(() => { if (focusMcp) setTab('mcp'); }, [focusMcp]);
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [codexView, setCodexView] = useState<CodexView | null>(null);
  const [geminiView, setGeminiView] = useState<CodexView | null>(null);
  const [host, setHost] = useState('127.0.0.1');
  const [port, setPort] = useState(43127);
  const [autoNano, setAutoNano] = useState(true);
  const [nanoMode, setNanoMode] = useState<NanoRefineMode>('sheet_and_closeup');
  const [name, setName] = useState('');
  const projectId = status?.projectId;
  const [mcpPreset, setMcpPreset] = useState<McpPreset>('full');
  const [tools, setTools] = useState<AgentTool[]>([...AGENT_TOOLS]);
  const [token, setToken] = useState('');
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [geminiBusy, setGeminiBusy] = useState(false);
  const [voiceInstalling, setVoiceInstalling] = useState(false);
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

  const showCli = tab === 'all' || tab === 'cli';
  const showMcp = tab === 'all' || tab === 'mcp';
  const showEngines = tab === 'all' || tab === 'engines';

  return (
    <section className="sec hrb-agent-section" id={sectionId} data-od-id="set-agent">
      <SettingsSectionHeader
        icon="share"
        title="CLI 与 MCP 接入"
        actions={
          <>
            <span className="set-badge">
              {status ? `已检测 ${installedCliCount}/4 个 CLI` : '环境未连接'}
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

      <div className="wf-underline-tabs" role="tablist" aria-label="Agent 渠道分类">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'all'}
          onClick={() => setTab('all')}
        >
          全部
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'cli'}
          onClick={() => setTab('cli')}
        >
          CLI 渠道（4 大平台）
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

      <fieldset className="agent-fields" disabled={!api || anyBusy} style={{ border: 0, padding: 0 }}>
        {showCli && (
          <div className="wf-channel-panel" style={{ marginBottom: 18 }}>
            <div className="wf-cli-grid">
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
            </div>
          </div>
        )}

        {showMcp && (
          <div className="wf-channel-panel" style={{ marginBottom: 18 }}>
            <div className="wf-mcp-intro">
              <strong>什么是 MCP？</strong>
              <span>
                外部 AI 可通过 MCP 在你打开工作站时安全地读写当前项目。桌面端（Gemini Desktop）走上方 HTTPS 远程授权；本机命令行工具（Codex、反重力 agy、Claude Code、Qwen Code、Cursor）按下方两步签发项目钥匙接入。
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
              <section className="wf-mcp-step" data-od-id="set-mcp-step-1">
                <div className="wf-mcp-step-head">
                  <span className="wf-step-num">第 1 步</span>
                  <div>
                    <h3>签发外部 AI 客户端令牌</h3>
                    <small>不同外部工具可分开授权并随时一键撤销。</small>
                  </div>
                </div>
                <div className="wf-mcp-step-body">
                  <div className="wf-mcp-row">
                    <label className="wf-mcp-field">
                      <span>客户端</span>
                      <input
                        aria-label="客户端名称"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        maxLength={80}
                        placeholder="例如 Claude Code / Cursor"
                        style={{ width: 210 }}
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
                    {!projectId && <span className="wf-mcp-hint">打开项目后可签发令牌</span>}
                    {projectId && !name.trim() && <span className="wf-mcp-hint">请先填写客户端名称</span>}
                  </div>
                  {token && (
                    <div className="wf-mcp-row">
                      <input
                        aria-label="新令牌（仅本次可复制）"
                        type="password"
                        readOnly
                        value={token}
                        autoComplete="off"
                        style={{ minWidth: 220 }}
                      />
                      <button
                        type="button"
                        className="btn btn-primary sm"
                        onClick={async () => {
                          if (await copyText(token, '新令牌')) {
                            setToken((current) => current === token ? '' : current);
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
                </div>
              </section>

              <div className="wf-mcp-connector" aria-hidden="true" />

              <section className="wf-mcp-step" data-od-id="set-mcp-step-2">
                <div className="wf-mcp-step-head">
                  <span className="wf-step-num">第 2 步</span>
                  <div>
                    <h3>一键复制客户端 MCP 配置</h3>
                    <small>粘贴到对应外部工具的 MCP 配置文件并替换令牌即可。</small>
                  </div>
                </div>
                <div className="wf-mcp-clients">
                  <div className="wf-mcp-client-card">
                    <b>OpenAI Codex CLI / App</b>
                    <small>
                      粘贴到用户目录 <code>.codex/config.toml</code>
                    </small>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      disabled={!status}
                      onClick={() => copyText(status!.codexStdioConfig, 'Codex 本机配置')}
                    >
                      复制 Codex 本机配置
                    </button>
                  </div>
                  <div className="wf-mcp-client-card">
                    <b>反重力 Antigravity（agy）</b>
                    <small>
                      粘贴到 <code>.gemini/antigravity-cli/settings.json</code>
                    </small>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      disabled={!status}
                      onClick={() =>
                        copyText(status?.antigravityMcpConfig ?? fallbackMcpJson, '反重力 MCP 配置')
                      }
                    >
                      复制反重力配置（JSON）
                    </button>
                  </div>
                  <div className="wf-mcp-client-card">
                    <b>Claude Code / Qwen Code / Cursor</b>
                    <small>
                      粘贴到 <code>mcpServers</code> JSON 配置
                    </small>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      disabled={!status}
                      onClick={() =>
                        copyText(status?.genericMcpConfig ?? fallbackMcpJson, '通用 MCP JSON 配置')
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
                    <h3>已授权的外部 AI（{status.clients.length}）</h3>
                    <small>以下客户端当前持有可访问工作站的令牌，不需要时可立即撤销。</small>
                  </div>
                </div>
                <div className="wf-video-provider-list">
                  {status.clients.map((client) => {
                    const isFull = client.tools.length >= AGENT_TOOLS.length;
                    const isReadonly =
                      client.tools.length === READONLY_AGENT_TOOLS.length &&
                      client.tools.every((t) => (READONLY_AGENT_TOOLS as readonly AgentTool[]).includes(t));
                    const summaryLabel = isFull
                      ? `完整创作权限（${client.tools.length} 项）`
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
                          onClick={() => void run(() => api!.revoke(client.id), '已撤销客户端授权。')}
                        >
                          撤销
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            <details className="set-disclosure wf-fallback-image-api" data-od-id="set-mcp-advanced-http">
              <summary>
                <span className="set-disclosure-chev" aria-hidden="true">
                  <Icon name="chevR" size={14} />
                </span>
                <span>高级：局域网 / Tailscale 远程 HTTP 服务（本机使用无需开启）</span>
              </summary>
              <div className="wf-mcp-step-body" style={{ marginTop: 10 }}>
                <div className="wf-mcp-row">
                  <label className="wf-mcp-field">
                    <span>监听地址</span>
                    <span className="select-wrap" style={{ width: 170 }}>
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
                  </label>
                  <label className="wf-mcp-field">
                    <span>端口</span>
                    <input
                      aria-label="Agent 端口"
                      type="number"
                      min={1024}
                      max={65535}
                      value={port}
                      onChange={(e) => setPort(Number(e.target.value))}
                      style={{ width: 92 }}
                    />
                  </label>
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
                {status?.address && (
                  <div className="wf-mcp-row">
                    <code>{status.address}</code>
                  </div>
                )}
              </div>
            </details>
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
                  <span className="select-wrap" style={{ width: 230 }}>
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
    </section>
  );
}
