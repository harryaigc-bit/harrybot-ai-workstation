import { useEffect, useState } from 'react';
import type {
  TelaApi,
  TelaConfig,
  TelaLocalInstallKind,
  TelaModelFamily,
  TelaRuntimeStateView,
} from '@hairuibo/ipc-contracts';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';

export function TelaRuntimeDrawer({
  open,
  api,
  state,
  family,
  generationBusy,
  onState,
  onClose,
}: {
  readonly open: boolean;
  readonly api: TelaApi;
  readonly state: TelaRuntimeStateView;
  readonly family: TelaModelFamily;
  readonly generationBusy: boolean;
  readonly onState: (next: TelaRuntimeStateView) => void;
  readonly onClose: () => void;
}): React.ReactElement | null {
  const [pending, setPending] = useState(false);
  const [authPending, setAuthPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [useMirror, setUseMirror] = useState(() => {
    try { return localStorage.getItem('hairuibo.tela.local-model-mirror') === 'true'; }
    catch { return false; }
  });

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const config = state.config;
  const cloud = config.backend === 'COLAB';
  const busy = pending || state.busy || generationBusy;
  const run = (action: () => Promise<TelaRuntimeStateView>): void => {
    setPending(true);
    setError(null);
    void action()
      .then(onState, (reason: unknown) => setError(describeIpcError(reason)))
      .finally(() => setPending(false));
  };
  const configure = (patch: Partial<TelaConfig>): void =>
    run(() => api.SAVE_CONFIG({ ...config, ...patch }));
  const install = (kind: TelaLocalInstallKind): void =>
    run(() => api.INSTALL_LOCAL({ kind, useMirror }));
  const pick = (kind: 'binary' | 'models'): void =>
    run(async () => {
      const { path } = await api.PICK_LOCAL_PATH({ kind });
      if (!path) return state;
      return api.SAVE_CONFIG({
        ...config,
        ...(kind === 'binary' ? { localBinaryPath: path } : { localModelsDir: path }),
      });
    });
  const authorize = (openAuthUrl: boolean): void => {
    setAuthPending(true);
    setError(null);
    const action = openAuthUrl
      ? window.hairuiboAPI.comfyui.COLAB({ op: 'OPEN_AUTH_URL' })
      : api.CONTINUE_DRIVE_AUTH({}).then(onState);
    void action
      .catch((reason: unknown) => setError(describeIpcError(reason)))
      .finally(() => setAuthPending(false));
  };
  const mayStop = !busy && (cloud || state.stage === 'READY' || state.stage === 'ERROR');
  const readyForFamily = state.stage === 'READY' && state.activeFamily === family;
  const statusTone =
    state.stage === 'READY'
      ? 'is-ready'
      : state.stage === 'ERROR'
        ? 'is-error'
        : state.stage === 'WAITING_DRIVE_AUTH' || state.stage === 'STOPPING' || state.busy
          ? 'is-warn'
          : 'is-idle';
  const hasMetrics =
    (state.vramUsedMb !== null && state.vramTotalMb !== null) ||
    (cloud && typeof state.colabRemainingCu === 'number') ||
    state.autoStopCountdownSec !== null;
  const vramPercent =
    state.vramUsedMb !== null && state.vramTotalMb && state.vramTotalMb > 0
      ? Math.min(100, Math.round((state.vramUsedMb / state.vramTotalMb) * 100))
      : null;

  return (
    <div
      className="tela-drawer-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        className="tela-runtime-drawer"
        role="dialog"
        aria-label="算力与云盘配置"
        data-testid="tela-runtime-drawer"
      >
        <div className="tela-drawer-head">
          <div className="tela-drawer-head-info">
            <div className="tela-drawer-title-row">
              <h3>算力与云盘配置</h3>
              <span className={`tela-drawer-status-pill ${statusTone}`}>
                <span className="tela-drawer-status-dot" aria-hidden="true" />
                <span>{state.stageLabel}</span>
              </span>
            </div>
            {(state.gpuName || state.activeFamily) && (
              <p className="tela-muted">
                {[state.gpuName, state.activeFamily?.toUpperCase()].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
          <button
            type="button"
            className="tela-icon-btn"
            aria-label="关闭算力与云盘抽屉"
            onClick={onClose}
          >
            <Icon name="close" size={14} />
          </button>
        </div>

        <div className="tela-drawer-body">
          <div className="tela-drawer-section">
            <span className="tela-drawer-label">算力来源</span>
            <div className="tela-actions tela-mode-switch" role="group" aria-label="算力来源">
              <button
                type="button"
                className="tela-inline-icon"
                aria-pressed={cloud}
                disabled={busy}
                onClick={() => configure({ backend: 'COLAB' })}
              >
                <Icon name="globe" size={12} />
                <span>Colab 云端</span>
              </button>
              <button
                type="button"
                className="tela-inline-icon"
                aria-pressed={!cloud}
                disabled={busy}
                onClick={() => configure({ backend: 'LOCAL' })}
              >
                <Icon name="monitor" size={12} />
                <span>本地显卡</span>
              </button>
            </div>
          </div>

          {hasMetrics && (
            <div className="tela-drawer-metrics" aria-live="polite">
              {state.vramUsedMb !== null && state.vramTotalMb !== null && (
                <div className="tela-metric-tile">
                  <span className="tela-metric-label">显存占用</span>
                  <strong className="tela-metric-val">
                    {state.vramUsedMb.toLocaleString()} / {state.vramTotalMb.toLocaleString()} MB
                    {vramPercent !== null ? ` (${vramPercent}%)` : ''}
                  </strong>
                </div>
              )}
              {cloud && typeof state.colabRemainingCu === 'number' && (
                <div className="tela-metric-tile">
                  <span className="tela-metric-label">Colab 余额</span>
                  <strong className="tela-metric-val">{state.colabRemainingCu} CU</strong>
                </div>
              )}
              {state.autoStopCountdownSec !== null && (
                <div className="tela-metric-tile is-warn">
                  <span className="tela-metric-label">空闲停机倒计时</span>
                  <strong className="tela-metric-val">{state.autoStopCountdownSec}s 后自动停机</strong>
                </div>
              )}
            </div>
          )}

          {cloud ? (
            <div className="tela-drawer-section">
              <span className="tela-drawer-label">Colab 与云盘权重</span>
              <label className="tela-setting-row">
                <span>GPU 规格</span>
                <select
                  className="tela-drawer-select"
                  value={config.colabGpu}
                  disabled={busy}
                  onChange={(event) =>
                    configure({ colabGpu: event.target.value === 'G4' ? 'G4' : 'L4' })
                  }
                >
                  <option>L4</option>
                  <option>G4</option>
                </select>
              </label>

              <button
                type="button"
                className="btn btn-secondary tela-drawer-action-btn"
                disabled={busy}
                onClick={() => run(() => api.PREPARE_DRIVE_REPO({ family }))}
              >
                <Icon name="sync" size={13} />
                <span>云盘模型库检查 / 一键预置</span>
              </button>

              <label className="tela-toggle-row">
                <input
                  type="checkbox"
                  checked={config.reuseExistingComfyDriveModels}
                  disabled={busy}
                  onChange={(event) =>
                    configure({ reuseExistingComfyDriveModels: event.target.checked })
                  }
                />
                <span>复用 ComfyUI 权重</span>
              </label>

              <label className="tela-toggle-row">
                <input
                  type="checkbox"
                  checked={config.autoStopColabOnIdle}
                  disabled={busy}
                  onChange={(event) => configure({ autoStopColabOnIdle: event.target.checked })}
                />
                <span>跑完自动停实例</span>
              </label>

              {state.repoFiles.length > 0 && (
                <div className="tela-repo-list">
                  <span className="tela-drawer-label">
                    云盘模型文件清单 ({state.repoFiles.length})
                  </span>
                  <ul>
                    {state.repoFiles.map((file) => {
                      const pillState = file.inLocalRuntime
                        ? { text: '已在算力盘', cls: 'is-ready' }
                        : file.reusedFromExistingDrive
                          ? { text: '复用权重', cls: 'is-cloud' }
                          : file.inDriveOrSource
                            ? { text: '已在云盘', cls: 'is-cloud' }
                            : { text: '待补齐', cls: 'is-missing' };
                      return (
                        <li key={file.key}>
                          <span className="tela-repo-path" title={file.relativePath}>
                            {file.relativePath}
                          </span>
                          <span className="tela-repo-meta">
                            {file.sizeGbHint > 0 && (
                              <span className="tela-repo-size">~{file.sizeGbHint}G</span>
                            )}
                            <span className={`tela-repo-pill ${pillState.cls}`}>
                              {pillState.text}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="tela-drawer-section">
              <span className="tela-drawer-label">本地 Tela 环境</span>
              <div className="tela-path-card">
                <div className="tela-path-info">
                  <span className="tela-metric-label">Tela 程序</span>
                  <span className="tela-path-value" title={config.localBinaryPath || '未配置'}>
                    {config.localBinaryPath || '未配置'}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  disabled={busy}
                  title={config.localBinaryPath}
                  onClick={() => pick('binary')}
                >
                  {config.localBinaryPath ? '更换 Tela 可执行文件' : '选择 Tela 可执行文件'}
                </button>
              </div>
              <div className="tela-path-card">
                <div className="tela-path-info">
                  <span className="tela-metric-label">模型目录</span>
                  <span className="tela-path-value" title={config.localModelsDir || '未配置'}>
                    {config.localModelsDir || '未配置'}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  disabled={busy}
                  title={config.localModelsDir}
                  onClick={() => pick('models')}
                >
                  {config.localModelsDir ? '更换模型目录' : '选择模型目录'}
                </button>
              </div>
              <div className="tela-drawer-grid2">
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  disabled={busy}
                  onClick={() => run(() => api.PROBE_DOCTOR({}))}
                >
                  环境诊断 Doctor
                </button>
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  disabled={busy || state.stage !== 'READY'}
                  onClick={() => run(() => api.FREE_VRAM({}))}
                >
                  释放显存
                </button>
              </div>
              <div className="tela-local-install">
                <label className="tela-toggle-row">
                  <input type="checkbox" checked={useMirror} disabled={busy}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setUseMirror(checked);
                      try { localStorage.setItem('hairuibo.tela.local-model-mirror', String(checked)); }
                      catch { /* Use the current session selection. */ }
                    }} />
                  <span>国内镜像加速</span>
                </label>
                <div className="tela-drawer-grid2">
                  <button type="button" className="btn btn-secondary sm" disabled={busy}
                    onClick={() => install('runtime')}>一键安装 Tela 环境</button>
                  <button type="button" className="btn btn-secondary sm" disabled={busy}
                    title="全新安装约 69 GiB，含文生、首尾帧、多参、文本编码器和音视频解码模型"
                    onClick={() => install('models')}>安装常规 INT8 模型</button>
                  <button type="button" className="btn btn-secondary sm" disabled={busy}
                    onClick={() => install('pika')}>安装 Pika 六步加速</button>
                  <button type="button" className="btn btn-secondary sm" disabled={busy}
                    onClick={() => install('upscale')}>安装 AI 超分组件</button>
                </div>
                {state.localInstall && (
                  <div className="tela-install-progress" role="status">
                    <span>{state.localInstall.name}</span>
                    <progress {...(state.localInstall.totalBytes > 0
                      ? { max: state.localInstall.totalBytes, value: state.localInstall.bytes }
                      : {})} />
                    <button type="button" className="btn btn-secondary sm"
                      onClick={() => void api.CANCEL_LOCAL_INSTALL({}).catch((reason: unknown) => setError(describeIpcError(reason)))}>
                      取消安装
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {state.stage === 'WAITING_DRIVE_AUTH' && (
            <div className="tela-auth" role="status">
              <strong>Google Drive 等待授权</strong>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={authPending || !state.driveAuthUrl}
                onClick={() => authorize(true)}
              >
                打开 Google 授权页
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={authPending}
                onClick={() => authorize(false)}
              >
                已完成授权，继续启动
              </button>
            </div>
          )}

          {(error || state.lastError) && (
            <p className="tela-error" role="alert">
              {error ?? state.lastError}
            </p>
          )}
        </div>

        <div className="tela-drawer-foot">
          <label className="tela-toggle-row tela-spark-toggle">
            <input type="checkbox" checked={config.enableSpark}
              disabled={busy}
              onChange={(event) => configure({ enableSpark: event.target.checked })} />
            <span>启用 Spark 稀疏注意力</span>
          </label>
          <div className="tela-drawer-foot-actions">
            <button
              type="button"
              className={`btn ${readyForFamily ? 'btn-secondary' : 'btn-primary'} sm`}
              disabled={busy || readyForFamily}
              onClick={() => run(() => api.START_RUNTIME({ family }))}
            >
              预启动
            </button>
            <button
              type="button"
              className="btn btn-secondary sm tela-drawer-stop-btn"
              disabled={!mayStop}
              onClick={() => run(() => api.STOP_RUNTIME({}))}
            >
              {cloud ? '停止实例' : '停止本地引擎'}
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
