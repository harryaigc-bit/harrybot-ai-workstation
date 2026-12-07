import { useEffect, useId, useRef, useState } from 'react';
import { GEMINI_MCP_LOCAL_PORT, type AgentStatus, type HairuiboAgentApi } from '../../shared/agent';
import { Dialog } from '../shell/Dialog';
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

function sameProjectAddress(config: AgentStatus['geminiMcp'], projectId?: string | null): string | undefined {
  return config && (!config.running || config.projectId === projectId) ? config.address : undefined;
}

export function GeminiMcpSettingsCard({
  api,
  status,
  disabled = false,
  compact = false,
  onBusyChange,
  onStatus,
}: {
  api: HairuiboAgentApi;
  status: AgentStatus | null;
  disabled?: boolean;
  compact?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onStatus(status: AgentStatus): void;
}): React.ReactElement {
  const config = status?.geminiMcp;
  const tailscale = status?.tailscale;
  const addressId = useId();
  const detectedAddress = tailscale?.funnelUrl ?? status?.geminiSuggestedAddress;
  const configuredAddress = sameProjectAddress(config, status?.projectId);
  const configuredProduction = configuredAddress ? config?.production : undefined;
  const [address, setAddress] = useState('');
  const [production, setProduction] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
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
    if (configuredAddress) setAddress(configuredAddress);
    else if (detectedAddress) setAddress((current) => current || detectedAddress);
  }, [configuredAddress, detectedAddress]);
  useEffect(() => { setProduction(configuredProduction ?? false); }, [configuredProduction]);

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
        ? '需重新配对'
        : config.waitingForToken
          ? '等待返回连接'
          : activeApprovals.length > 0
            ? `待确认 (${activeApprovals.length})`
            : config.linked
              ? '已连接'
              : '等待 Gemini 连接';
  const badgeOn = Boolean(config?.running && sameProject && (config.linked || config.waitingForToken));
  const complete = [Boolean(tailscale?.installed), Boolean(tailscale?.loggedIn),
    Boolean(tailscale?.funnelReady), Boolean(config?.running && sameProject)];
  const currentStep = complete.indexOf(false);
  const refresh = () => void run(async () => {
    if (api.refreshTailscale) onStatus(await api.refreshTailscale());
    else onStatus(await api.status());
  });
  const stepMark = (index: number, done: string) => (
    <span className="gmcp-step-state" data-state={complete[index] ? 'done' : currentStep === index ? 'current' : 'pending'}>
      {complete[index] ? done : currentStep === index ? '当前步骤' : '待完成'}
    </span>
  );
  const funnelCmd = `tailscale funnel --bg ${GEMINI_MCP_LOCAL_PORT}`;

  const triggerStartOrRestart = (): void => {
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
  };

  const fullBody = (
    <>
      <div className="wf-mcp-step-body">
        <p className="gmcp-overview">Tailscale 可以为工作站生成专属 HTTPS 地址。项目保存在本机，Gemini 只能访问你授权的项目和工具。</p>
        <ol className="gmcp-steps">
          <li>
            <div><strong>安装 Tailscale</strong>{stepMark(0, '已安装')}</div>
            {!tailscale?.installed && <div className="wf-cli-actions">
              {api.installTailscale && <button type="button" className="btn btn-primary sm" disabled={effectiveBusy}
                onClick={() => void run(async () => setMessage((await api.installTailscale!()).message))}>一键安装 Tailscale</button>}
              <button type="button" className="btn btn-secondary sm" disabled={effectiveBusy} onClick={refresh}>安装后重新检测</button>
            </div>}
          </li>
          <li>
            <div><strong>登录 Tailscale 账号</strong>{stepMark(1, '已登录')}</div>
            {tailscale?.loggedIn && tailscale.dnsName && <small>{tailscale.dnsName}</small>}
            {tailscale?.installed && !tailscale.loggedIn && <div className="wf-cli-actions">
              {api.loginTailscale && <button type="button" className="btn btn-primary sm" disabled={effectiveBusy}
                onClick={() => void run(async () => setMessage((await api.loginTailscale!()).message))}>打开 Tailscale 登录</button>}
              <button type="button" className="btn btn-secondary sm" disabled={effectiveBusy} onClick={refresh}>重新检测登录</button>
            </div>}
          </li>
          <li>
            <div><strong>开启专属 HTTPS 通道</strong>{stepMark(2, '通道已就绪')}</div>
            {tailscale?.loggedIn && !tailscale.funnelReady && <div className="wf-cli-actions">
              {tailscale.funnelEnableUrl && api.openTailscaleFunnelConsent && (
                <button type="button" className="btn btn-primary sm" disabled={effectiveBusy}
                  onClick={() => void run(() => api.openTailscaleFunnelConsent!())}>前往 Tailscale 开启 Funnel 权限（仅需一次）</button>
              )}
              {api.enableTailscaleFunnel && <button type="button" className={tailscale.funnelEnableUrl ? 'btn btn-secondary sm' : 'btn btn-primary sm'}
                disabled={effectiveBusy} onClick={() => void run(async () => {
                  const result = await api.enableTailscaleFunnel!();
                  onStatus(result.status);
                  if (result.funnelUrl) setAddress((previous) => previous || result.funnelUrl!);
                  setMessage(result.message);
                  if (!result.ok && !result.needsFunnelConsent) setMessageTone('bad');
                })}>{tailscale.funnelEnableUrl ? '已开启，重新检测' : '一键开启 HTTPS 通道'}</button>}
            </div>}
          </li>
          <li>
            <div><strong>启用并复制到 Gemini</strong>{stepMark(3, '已启用')}</div>
            {address && <output className="gmcp-address">{address}</output>}
          </li>
        </ol>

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
            onClick={triggerStartOrRestart}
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

          {api.testGeminiMcp && config?.running && sameProject && (
            <button type="button" className="btn btn-secondary sm" disabled={effectiveBusy}
              onClick={() => void run(async () => {
                const result = await api.testGeminiMcp!();
                setMessageTone(result.ok ? 'info' : 'bad');
                setMessage(result.message);
              })}>测试连通性</button>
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
          <span>高级：自定义 HTTPS 域名 / 手动命令行</span>
        </summary>
        <div className="gmcp-guide-body">
          <label className="gmcp-url-label" htmlFor={addressId}>自定义 HTTPS 地址</label>
          <div className="gmcp-url-row">
            <input id={addressId} type="url" placeholder="https://设备名.网络名.ts.net/mcp"
              value={address} disabled={effectiveBusy}
              onChange={(event) => setAddress(event.target.value)} />
            {detectedAddress && detectedAddress !== address && <button type="button" className="btn btn-secondary sm"
              disabled={effectiveBusy} onClick={() => setAddress(detectedAddress)}>使用检测到的地址</button>}
          </div>
          <p>将 HTTPS 地址转发到 <code>127.0.0.1:{GEMINI_MCP_LOCAL_PORT}</code>。</p>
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
          <p>填写域名后，点「启用 Gemini MCP」。</p>
          <p>将复制的地址添加到 Gemini，并在工作站核对授权编号。</p>
        </div>
      </details>
    </>
  );

  if (compact) {
    const compactSummary = config?.startupError
      ? config.startupError
      : config?.running && sameProject
        ? config.waitingForToken
          ? '已确认授权，等待 Gemini 返回连接。'
          : config.linked
            ? 'Gemini 已连接，可读写当前项目。'
            : '服务运行中，等待 Gemini 连接。'
        : tailscale?.funnelUrl
          ? 'Tailscale HTTPS 通道已就绪，点击「配置向导」启用并复制地址。'
          : '通过 Tailscale HTTPS 安全授权 Gemini 桌面端访问当前项目。';

    return (
      <>
        <section className="wf-cli-card" aria-label="Gemini 桌面端" data-od-id="set-mcp-gemini-card">
          <div className="wf-cli-card-head">
            <div>
              <div className="wf-cli-title-row">
                <span className="wf-cli-dot" data-provider="gemini" aria-hidden="true" />
                <h3>Gemini 桌面端</h3>
              </div>
              <small>
                {configuredAddress
                  ? configuredAddress
                  : detectedAddress
                    ? 'Tailscale HTTPS 通道可用'
                    : 'HTTPS 远程 MCP 连接'}
              </small>
            </div>
            <span className={`wf-cli-badge ${badgeOn ? 'on' : 'off'}`}>{badgeText}</span>
          </div>
          <p className="wf-cli-caps">{!wizardOpen && message ? message : compactSummary}</p>
          {!wizardOpen && config?.running && sameProject && activeApprovals.length > 0 && (
            <div className="wf-cli-actions">
              {activeApprovals.map(({ id }) => (
                <button
                  key={id}
                  type="button"
                  className="btn btn-primary sm"
                  disabled={effectiveBusy}
                  onClick={() =>
                    void run(async () => {
                      if (!api.approveGeminiMcp) return;
                      const next = await api.approveGeminiMcp(id);
                      if (mounted.current) onStatus(next);
                    })
                  }
                >
                  确认请求 {id.slice(-6)}
                </button>
              ))}
            </div>
          )}
          <div className="wf-cli-actions">
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="gmcp-open-wizard"
              onClick={() => setWizardOpen(true)}
            >
              配置向导
            </button>
            {restarting && (
              <button
                type="button"
                className="btn btn-primary sm"
                disabled={effectiveBusy || !status?.projectId || !address.trim()}
                onClick={triggerStartOrRestart}
              >
                重启连接
              </button>
            )}
            {config?.running && sameProject && (
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={effectiveBusy}
                onClick={() =>
                  void run(async () => {
                    await navigator.clipboard.writeText(config.address);
                    if (mounted.current) {
                      setMessageTone('info');
                      setMessage('已复制 Gemini MCP 地址。');
                    }
                  })
                }
              >
                复制地址
              </button>
            )}
            {config && (
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={effectiveBusy}
                onClick={() =>
                  void run(async () => {
                    if (!api.stopGeminiMcp) return;
                    const next = await api.stopGeminiMcp();
                    if (mounted.current) onStatus(next);
                  })
                }
              >
                停止授权
              </button>
            )}
          </div>
        </section>

        {wizardOpen && (
          <Dialog
            title="Gemini 桌面端 MCP 配置"
            lead="按步骤开启 Tailscale HTTPS 通道或自定义域名，授权当前作品项目。"
            wide
            busy={effectiveBusy}
            onClose={() => setWizardOpen(false)}
            dataOdId="dialog-gemini-mcp"
            footer={
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={effectiveBusy}
                onClick={() => setWizardOpen(false)}
              >
                关闭
              </button>
            }
          >
            <div className="gmcp-card">{fullBody}</div>
          </Dialog>
        )}
      </>
    );
  }

  return (
    <section className="wf-mcp-step gmcp-card" aria-label="Gemini 桌面端">
      <div className="wf-mcp-step-head gmcp-head">
        <span className="wf-cli-dot" data-provider="gemini" aria-hidden="true" />
        <div className="gmcp-head-copy">
          <h3>Gemini 桌面端</h3>

        </div>
        <span className={`wf-cli-badge ${badgeOn ? 'on' : 'off'}`}>{badgeText}</span>
      </div>

      {fullBody}
    </section>
  );
}
