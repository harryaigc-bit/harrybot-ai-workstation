import { useEffect, useRef, useState } from 'react';
import { GEMINI_MCP_LOCAL_PORT, type AgentStatus, type HairuiboAgentApi } from '../../shared/agent';
import { Icon } from '../shell/Icon';

function isValidHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return (
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash &&
      (parsed.pathname === '/' || parsed.pathname === '/mcp') &&
      /\.(?:[a-z]{2,}|xn--[a-z0-9-]{2,})$/iu.test(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export function GeminiMcpSettingsCard({
  api,
  status,
  disabled = false,
  onBusyChange,
  onStatus,
}: {
  api: HairuiboAgentApi;
  status: AgentStatus | null;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onStatus(status: AgentStatus): void;
}): React.ReactElement {
  const config = status?.geminiMcp;
  const [address, setAddress] = useState('');
  const [production, setProduction] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'info' | 'bad'>('info');
  const [now, setNow] = useState(() => Date.now());
  const mounted = useRef(true);
  const sameProject = Boolean(status?.projectId && config?.projectId === status.projectId);
  const restarting = Boolean(config?.running && sameProject &&
    address.trim() === config.address && production === config.production);
  const effectiveBusy = busy || disabled;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      onBusyChange?.(false);
    };
  }, [onBusyChange]);

  useEffect(() => {
    if (config) {
      if (sameProject || !config.running) {
        setAddress(config.address);
        setProduction(config.production);
      }
    } else {
      setProduction(false);
      if (status?.geminiSuggestedAddress) {
        setAddress((current) => current || status.geminiSuggestedAddress!);
      }
    }
  }, [config, sameProject, status?.geminiSuggestedAddress]);

  const activeApprovals = (config?.approvals ?? []).filter((item) => item.expiresAt > now);
  useEffect(() => {
    if (!config?.approvals?.length) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [config?.approvals]);

  async function run(action: () => Promise<void>): Promise<void> {
    if (effectiveBusy) return;
    setBusy(true);
    onBusyChange?.(true);
    setMessage('');
    setMessageTone('info');
    try {
      await action();
    } catch (error) {
      if (mounted.current) {
        setMessageTone('bad');
        setMessage(error instanceof Error ? error.message : 'Gemini MCP 操作未完成。');
      }
    } finally {
      if (mounted.current) setBusy(false);
      onBusyChange?.(false);
    }
  }

  const badgeText = !config
    ? '未启用'
    : !config.running
      ? '未启动'
      : !sameProject
        ? '属于其他项目'
        : config.waitingForToken
          ? '等待返回连接'
          : activeApprovals.length > 0
            ? `待确认 (${activeApprovals.length})`
            : config.linked
              ? '已连接'
              : '等待 Gemini 连接';
  const badgeOn = Boolean(config?.running && sameProject && (config.linked || config.waitingForToken));
  const funnelCmd = `tailscale funnel --bg ${GEMINI_MCP_LOCAL_PORT}`;

  return (
    <section className="wf-mcp-step gmcp-card" aria-label="Gemini 桌面端">
      <div className="wf-mcp-step-head gmcp-head">
        <span className="wf-cli-dot" data-provider="gemini" aria-hidden="true" />
        <div className="gmcp-head-copy">
          <h3>Gemini 桌面端</h3>
          <small>通过 HTTPS 远程 MCP 授权 Gemini 桌面端直接读取并协作编辑当前项目</small>
        </div>
        <span className={`wf-cli-badge ${badgeOn ? 'on' : 'off'}`}>{badgeText}</span>
      </div>

      <div className="wf-mcp-step-body">
        <div className="gmcp-url-block">
          <label className="gmcp-url-label" htmlFor="gmcp-address-input">
            Gemini HTTPS 地址
          </label>
          <div className="gmcp-url-row">
            <input
              id="gmcp-address-input"
              type="url"
              placeholder="https://设备名.网络名.ts.net/mcp"
              value={address}
              disabled={effectiveBusy}
              onChange={(event) => setAddress(event.target.value)}
            />
            {status?.geminiSuggestedAddress && status.geminiSuggestedAddress !== address && (
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={effectiveBusy}
                onClick={() => setAddress(status.geminiSuggestedAddress!)}
              >
                填入检测地址
              </button>
            )}
          </div>
          <small className="wf-mcp-hint">
            填写指向本机 <code>127.0.0.1:{GEMINI_MCP_LOCAL_PORT}</code> 的公网 HTTPS 域名（或带 <code>/mcp</code> 后缀）。
          </small>
        </div>

        <div className="wf-mcp-row">
          <label className="wf-mcp-tool-check">
            <input
              type="checkbox"
              checked={production}
              disabled={effectiveBusy}
              onChange={(event) => setProduction(event.target.checked)}
            />
            <span>允许生成提示词、图片和声纹</span>
          </label>
        </div>

        <div className="wf-cli-actions">
          <button
            className="btn btn-primary sm"
            type="button"
            disabled={effectiveBusy || !status?.projectId || !address.trim()}
            onClick={() => {
              const trimmed = address.trim();
              if (!isValidHttpsUrl(trimmed)) {
                setMessageTone('bad');
                setMessage('请输入有效且以 https:// 开头的公网域名地址（例如 https://xxx.ts.net/mcp）。');
                return;
              }
              void run(async () => {
                if (!api.startGeminiMcp || !status?.projectId) return;
                const next = await api.startGeminiMcp(trimmed, status.projectId, production);
                if (mounted.current) {
                  onStatus(next);
                  if (restarting) setMessage('Gemini MCP 已重启。');
                }
              });
            }}
          >
            {restarting ? '重启连接' : config?.running
              ? (sameProject ? '保存连接' : '切换到当前项目')
              : '启用 Gemini MCP'}
          </button>

          {config?.running && sameProject && (
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={effectiveBusy}
              onClick={() => void run(async () => {
                await navigator.clipboard.writeText(config.address);
                if (mounted.current) {
                  setMessageTone('info');
                  setMessage('已复制 Gemini MCP 地址。');
                }
              })}
            >
              复制 Gemini 地址
            </button>
          )}

          {config && (
            <button
              className="btn btn-secondary sm gmcp-stop-btn"
              type="button"
              disabled={effectiveBusy}
              onClick={() => void run(async () => {
                if (!api.stopGeminiMcp) return;
                const next = await api.stopGeminiMcp();
                if (mounted.current) onStatus(next);
              })}
            >
              停止并撤销授权
            </button>
          )}
        </div>
      </div>

      {config?.running && sameProject && activeApprovals.length > 0 && (
        <div className="set-alert warn" role="status">
          <div className="set-alert-body">
            <div className="set-alert-head">
              <b>收到 Gemini 连接授权请求</b>
            </div>
            <div className="set-alert-msg">核对浏览器授权页显示的 6 位编号，确认后保持浏览器打开直到自动返回 Gemini。</div>
            <div className="gmcp-approvals">
              {activeApprovals.map(({ id, expiresAt }) => {
                const remain = Math.max(1, Math.ceil((expiresAt - now) / 1000));
                return (
                  <span key={id} className="gmcp-approval-item">
                    <button
                      type="button"
                      className="btn btn-primary sm"
                      disabled={effectiveBusy}
                      onClick={() => void run(async () => {
                        if (!api.approveGeminiMcp) return;
                        const next = await api.approveGeminiMcp(id);
                        if (mounted.current) onStatus(next);
                      })}
                    >
                      确认请求 {id.slice(-6)}
                    </button>
                    <small className="gmcp-approval-ttl">剩余 {remain}s</small>
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {config?.running && sameProject && activeApprovals.length === 0 && (
        <div className="set-alert info" role="status">
          <div className="set-alert-body">
            <div className="set-alert-msg">
              {config.waitingForToken
                ? '已确认授权，等待 Gemini 完成连接。'
                : config.linked
                  ? 'Gemini 已连接，可直接在 Gemini 桌面端读取与编辑当前项目。'
                  : '等待 Gemini 发起连接：请将下方或已复制的 MCP 地址添加到 Gemini 桌面端。'}
            </div>
          </div>
        </div>
      )}

      {config?.running && !sameProject && (
        <div className="set-alert warn" role="status">
          <div className="set-alert-body">
            <div className="set-alert-msg">
              当前激活的 Gemini MCP 绑定在另一个项目上。打开原项目可继续使用，或点击「切换到当前项目」重新绑定。
            </div>
          </div>
        </div>
      )}

      {config?.startupError && (
        <div className="set-alert bad" role="alert">
          <div className="set-alert-body">
            <div className="set-alert-msg">{config.startupError}</div>
          </div>
        </div>
      )}

      {!status?.projectId && !config && (
        <div className="set-alert info">
          <div className="set-alert-body">
            <div className="set-alert-msg">请先打开要授权给 Gemini 桌面端的作品项目。</div>
          </div>
        </div>
      )}

      {message && (
        <div className={`set-alert ${messageTone === 'bad' ? 'bad' : 'info'}`} role={messageTone === 'bad' ? 'alert' : 'status'}>
          <div className="set-alert-body">
            <div className="set-alert-msg">{message}</div>
          </div>
        </div>
      )}

      <details className="set-disclosure gmcp-guide">
        <summary>
          <span className="set-disclosure-chev" aria-hidden="true">
            <Icon name="chevR" size={14} />
          </span>
          <span>首次连接指引（HTTPS 反向代理 / Tailscale Funnel）</span>
        </summary>
        <div className="gmcp-guide-body">
          <p>1. 在本机开启 HTTPS 反向代理，转发到 <code>127.0.0.1:{GEMINI_MCP_LOCAL_PORT}</code>（如使用 Tailscale Funnel）：</p>
          <div className="gmcp-cmd-row">
            <code className="set-path-chip">{funnelCmd}</code>
            <button
              type="button"
              className="btn btn-secondary sm"
              onClick={() => {
                void navigator.clipboard.writeText(funnelCmd).then(() => {
                  if (mounted.current) {
                    setMessageTone('info');
                    setMessage('已复制 Tailscale 命令。');
                  }
                }).catch(() => undefined);
              }}
            >
              复制命令
            </button>
          </div>
          <p>2. 将生成的 HTTPS 域名（末尾带 <code>/mcp</code>）填到上方输入框并启用。</p>
          <p>3. 在 Gemini 桌面端添加该自定义 MCP；浏览器弹出确认页后，回到此处点击对应编号完成授权。</p>
        </div>
      </details>
    </section>
  );
}
