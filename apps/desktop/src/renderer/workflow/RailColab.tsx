import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type {
  ColabConfig,
  ColabGpuType,
  ColabModelCategory,
  ColabStateView,
  ColabVideoPresetId,
  ComfyOverlayColabRequest,
} from '@hairuibo/ipc-contracts';
import { DEFAULT_COLAB_CONFIG } from '@hairuibo/ipc-contracts';
import { ColabStore } from '../comfy-overlay/colab-store';
import { Icon } from '../shell/Icon';
import { RailDot, RailRow, RailSection, RailSubHeader, RailView, useRailStack } from './RailStack';

type ColabRoute = 'account' | 'gpu' | 'models' | 'sessions' | 'advanced';

const FALLBACK_COLAB_VIEW: ColabStateView = {
  environment: {
    checked: false,
    cliInstalled: false,
    cliPath: null,
    cliVersion: null,
    pythonPath: null,
    sshAvailable: false,
    sshPath: null,
  },
  auth: {
    mode: 'oauth2',
    loggedIn: false,
    email: null,
    expiresIn: null,
    awaitingCode: false,
    authUrl: null,
  },
  usage: {
    balance: null,
    usageRatePerHour: null,
    activeAssignments: null,
    updatedAt: null,
  },
  sessions: [],
  config: DEFAULT_COLAB_CONFIG,
  stage: 'IDLE',
  stageLabel: 'Colab 算力接口不可用',
  busy: false,
  lastError: null,
  errorGuide: null,
  driveAuthUrl: null,
  tunnel: {
    active: false,
    sessionName: null,
    localPort: null,
    remotePort: null,
    mappedUrl: null,
  },
  models: null,
  logs: [],
};

const GPU_OPTIONS: readonly {
  readonly id: ColabGpuType;
  readonly label: string;
  readonly hint: string;
}[] = [
  { id: 'T4', label: 'T4', hint: '16G · 性价比' },
  { id: 'L4', label: 'L4', hint: '24G · 推荐' },
  { id: 'A100', label: 'A100', hint: '40/80G' },
  { id: 'H100', label: 'H100', hint: '80G · 旗舰' },
  { id: 'G4', label: 'G4', hint: '24G' },
  { id: 'CPU', label: 'CPU', hint: '仅调试' },
];

const VIDEO_PRESET_OPTIONS: readonly {
  readonly id: ColabVideoPresetId;
  readonly short: string;
  readonly label: string;
}[] = [
  { id: 'minimax_h3_turbo', short: 'MiniMax H3 4 步', label: 'MiniMax H3 4步预览（约 41 GiB）' },
  {
    id: 'minimax_h3_balanced_hd',
    short: 'MiniMax H3 8 步',
    label: 'MiniMax H3 8步均衡 · 云端超分（约 42 GiB）',
  },
  {
    id: 'minimax_h3_quality_hd',
    short: 'MiniMax H3 20 步',
    label: 'MiniMax H3 20步高画质 · 云端超分（约 40 GiB）',
  },
  {
    id: 'minimax_h3_reference_hd',
    short: 'MiniMax H3 多参考',
    label: 'MiniMax H3 多参考 · 20步＋云端超分（约 40 GiB）',
  },
  { id: 'wan22_5b_hd', short: 'Wan 2.2 5B', label: 'Wan 2.2 5B 文生／单图 · 云端超分（约 17 GiB）' },
  { id: 'minimax_h3_standard', short: 'MiniMax H3 标准', label: 'MiniMax H3 标准质量（约 39.5 GB）' },
  { id: 'minimax_h3_compact', short: 'MiniMax H3 轻量', label: 'MiniMax H3 轻量低显存（约 32.7 GB）' },
  { id: 'none', short: '手动配置模型', label: '不自动检查预设模型' },
];

const MODEL_CATEGORY_OPTIONS: readonly {
  readonly id: ColabModelCategory;
  readonly label: string;
}[] = [
  { id: 'diffusion_models', label: 'diffusion_models（视频主模型）' },
  { id: 'text_encoders', label: 'text_encoders（文本编码器）' },
  { id: 'vae', label: 'vae（视频/音频 VAE）' },
  { id: 'loras', label: 'loras（LoRA 加速）' },
  { id: 'checkpoints', label: 'checkpoints（大模型）' },
  { id: 'controlnet', label: 'controlnet（控制网）' },
];

function formatClock(iso: string): string {
  const idx = iso.indexOf('T');
  return idx === -1 ? iso : iso.slice(idx + 1, idx + 9);
}

export function RailColab({
  resetSignal,
  onExpand,
}: {
  readonly resetSignal: number;
  readonly onExpand: () => void;
}): React.ReactElement {
  const api = window.hairuiboAPI?.comfyui;
  const colabAvailable =
    typeof api?.COLAB === 'function' && typeof api?.onColabChanged === 'function';

  const store = useMemo(
    () =>
      new ColabStore({
        COLAB: (request: ComfyOverlayColabRequest) =>
          colabAvailable ? api.COLAB(request) : Promise.resolve(FALLBACK_COLAB_VIEW),
        onColabChanged: (listener) =>
          colabAvailable ? api.onColabChanged(listener) : () => undefined,
      }),
    [api, colabAvailable],
  );

  useEffect(() => {
    const unlisten = store.listen();
    void store.ensureLoaded();
    return () => {
      unlisten();
    };
  }, [store]);

  const { view, loading, pending, error, dismissedError } = useSyncExternalStore(
    store.subscribe,
    store.getState,
    store.getState,
  );
  const stack = useRailStack<ColabRoute>(resetSignal);
  const [authCode, setAuthCode] = useState('');
  const [sessionDraft, setSessionDraft] = useState(DEFAULT_COLAB_CONFIG.sessionName);
  const [dirDraft, setDirDraft] = useState(DEFAULT_COLAB_CONFIG.remoteComfyDir);
  const [portDraft, setPortDraft] = useState(String(DEFAULT_COLAB_CONFIG.remotePort));
  const [argsDraft, setArgsDraft] = useState(DEFAULT_COLAB_CONFIG.extraLaunchArgs);
  const [savedNotice, setSavedNotice] = useState(false);

  const cfg: ColabConfig = view?.config ?? DEFAULT_COLAB_CONFIG;
  useEffect(() => {
    setSessionDraft(cfg.sessionName);
    setDirDraft(cfg.remoteComfyDir);
    setPortDraft(String(cfg.remotePort));
    setArgsDraft(cfg.extraLaunchArgs);
  }, [cfg.sessionName, cfg.remoteComfyDir, cfg.remotePort, cfg.extraLaunchArgs]);

  if (!colabAvailable) {
    return (
      <RailView viewKey="colab-unavail" direction={stack.direction} odId="wf-rail-panel-colab">
        <RailSection first>
          <div className="wf-insp-status-head">
            <div className="wf-insp-status-title">
              <RailDot tone="idle" />
              <span>当前环境暂未连接 Colab 运行时接口</span>
            </div>
            <button
              type="button"
              className="wf-insp-expand"
              data-od-id="wf-rail-colab"
              title="打开完整 Colab 控制台"
              aria-label="打开完整 Colab 控制台"
              onClick={onExpand}
            >
              <Icon name="expand" size={14} />
            </button>
          </div>
        </RailSection>
      </RailView>
    );
  }

  if (!view && loading) {
    return (
      <RailView viewKey="colab-loading" direction={stack.direction} odId="wf-rail-panel-colab">
        <RailSection first>
          <div className="wf-insp-status-title">
            <RailDot tone="accent" pulse />
            <span>正在读取 Colab 算力状态…</span>
          </div>
        </RailSection>
      </RailView>
    );
  }

  if (!view) {
    return (
      <RailView viewKey="colab-err" direction={stack.direction} odId="wf-rail-panel-colab">
        <RailSection first>
          <div className="wf-insp-note is-bad" role="alert" style={{ marginTop: 0 }}>
            <span>{error ?? '无法读取 Colab 状态'}</span>
            <button type="button" className="wf-insp-mini-btn" onClick={() => void store.refresh()}>
              重试
            </button>
          </div>
        </RailSection>
      </RailView>
    );
  }

  const {
    environment: env,
    auth,
    usage,
    sessions,
    stage,
    stageLabel,
    busy,
    lastError,
    driveAuthUrl,
    tunnel,
    models,
    logs,
  } = view;
  const activeBusy = busy || pending;
  const singleShapeGpu = cfg.gpu === 'CPU' || cfg.gpu === 'L4';
  const nonOrphanSessions = sessions.filter((item) => !item.orphaned);
  const hasTunnelActive = Boolean(tunnel.active && tunnel.mappedUrl);
  const hasActiveSession = nonOrphanSessions.length > 0 || tunnel.active;
  const displayError = error ?? lastError;
  const errorGuide = view.errorGuide ?? null;
  const showError = !dismissedError && (errorGuide !== null || displayError !== null);
  const gpuInfo = GPU_OPTIONS.find((item) => item.id === cfg.gpu) ?? GPU_OPTIONS[1]!;
  const presetInfo =
    VIDEO_PRESET_OPTIONS.find((item) => item.id === cfg.videoModelPreset) ?? VIDEO_PRESET_OPTIONS[0]!;

  const saveAdvanced = async (): Promise<void> => {
    const parsedPort = Number.parseInt(portDraft.trim(), 10);
    const saved = await store.saveConfig({
      sessionName: sessionDraft.trim() || cfg.sessionName,
      remoteComfyDir: dirDraft.trim(),
      remotePort:
        Number.isInteger(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535
          ? parsedPort
          : cfg.remotePort,
      extraLaunchArgs: argsDraft.trim(),
    });
    if (!saved) return;
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleSubmitCode = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!authCode.trim()) return;
    const res = await store.submitAuthCode(authCode);
    if (res?.auth.loggedIn) setAuthCode('');
  };

  const route = stack.current;

  // ── Level 2: Account ──
  if (route === 'account') {
    return (
      <RailView viewKey="colab-account" direction={stack.direction} odId="wf-rail-panel-colab">
        <RailSubHeader
          backLabel="Colab"
          title="账号与算力额度"
          onBack={stack.pop}
          onExpand={onExpand}
          expandTitle="打开完整 Colab 控制台"
        />
        <RailSection first>
          <dl className="wf-insp-kv-list">
            <div className="wf-insp-kv-row">
              <dt>Google 账号</dt>
              <dd>{!env.checked ? '待检测' : auth.loggedIn ? auth.email ?? `已授权（${auth.mode.toUpperCase()}）` : '未登录'}</dd>
            </div>
            <div className="wf-insp-kv-row">
              <dt>Colab CLI</dt>
              <dd>{!env.checked ? '待检测' : env.cliInstalled ? `v${env.cliVersion ?? '已就绪'}` : '未安装'}</dd>
            </div>
            <div className="wf-insp-kv-row">
              <dt>计算单元余额</dt>
              <dd>{usage.balance !== null ? `${usage.balance.toFixed(2)} CU` : '—'}</dd>
            </div>
            <div className="wf-insp-kv-row">
              <dt>消耗速率</dt>
              <dd>
                {usage.usageRatePerHour !== null ? `${usage.usageRatePerHour.toFixed(2)} CU/h` : '—'}
              </dd>
            </div>
          </dl>
        </RailSection>
        <RailSection title="登录管理">
          {!env.cliInstalled ? (
            <div className="wf-insp-actions-row" style={{ marginTop: 0 }}>
              {env.pythonPath && (
                <button
                  type="button"
                  className="wf-insp-primary-btn"
                  disabled={activeBusy}
                  onClick={() => void store.installCli()}
                >
                  {stage === 'INSTALLING_CLI' ? '正在安装…' : '一键安装 Colab CLI'}
                </button>
              )}
              <button
                type="button"
                className="wf-insp-ghost-btn"
                disabled={activeBusy}
                onClick={() => void store.refresh()}
              >
                {env.checked ? '重新检测' : '检测环境'}
              </button>
            </div>
          ) : auth.loggedIn ? (
            <div className="wf-insp-list">
              <RailRow
                leading={<Icon name="refresh" size={14} />}
                title="刷新账号与余额状态"
                onClick={() => void store.refresh()}
                disabled={activeBusy}
              />
              <RailRow
                leading={<Icon name="external" size={14} />}
                title="充值或管理算力套餐"
                chevron="external"
                onClick={() => void store.openBilling()}
              />
              <RailRow
                title="退出 Google 登录"
                trailing={
                  <button
                    type="button"
                    className="wf-insp-mini-btn is-danger"
                    disabled={activeBusy}
                    onClick={() => void store.logout()}
                  >
                    退出
                  </button>
                }
              />
            </div>
          ) : (
            <div className="wf-insp-form">
              <div className="wf-insp-actions-row" style={{ marginTop: 0 }}>
                <button
                  type="button"
                  className={`wf-insp-mini-btn${cfg.authMode === 'oauth2' ? ' is-primary' : ''}`}
                  disabled={activeBusy}
                  onClick={() => void store.saveConfig({ authMode: 'oauth2' })}
                >
                  OAuth2 登录
                </button>
                <button
                  type="button"
                  className={`wf-insp-mini-btn${cfg.authMode === 'adc' ? ' is-primary' : ''}`}
                  disabled={activeBusy}
                  onClick={() => void store.saveConfig({ authMode: 'adc' })}
                >
                  ADC 凭据
                </button>
              </div>
              <button
                type="button"
                className="wf-insp-primary-btn"
                disabled={activeBusy}
                onClick={() => void store.startLogin()}
              >
                {cfg.authMode === 'adc' ? '校验 ADC 凭据' : '登录 Google Colab CLI'}
              </button>
            </div>
          )}
        </RailSection>
      </RailView>
    );
  }

  // ── Level 2: GPU Selection ──
  if (route === 'gpu') {
    return (
      <RailView viewKey="colab-gpu" direction={stack.direction} odId="wf-rail-panel-colab">
        <RailSubHeader
          backLabel="Colab"
          title="显卡规格"
          onBack={stack.pop}
          onExpand={onExpand}
          expandTitle="打开完整 Colab 控制台"
        />
        <RailSection first title="选择 GPU 型号">
          <div className="wf-insp-gpu-grid" role="group" aria-label="选择 GPU 类型">
            {GPU_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="wf-insp-gpu-btn"
                aria-pressed={cfg.gpu === opt.id}
                data-colab-gpu={opt.id}
                disabled={activeBusy}
                onClick={() => void store.saveConfig({ gpu: opt.id })}
              >
                <b>{opt.label}</b>
                <small>{opt.hint}</small>
              </button>
            ))}
          </div>
        </RailSection>
        <RailSection title="运行时选项">
          <div className="wf-insp-form">
            <label className="wf-insp-check">
              <input
                type="checkbox"
                className="wf-insp-switch"
                checked={cfg.highMem && !singleShapeGpu}
                disabled={activeBusy || singleShapeGpu}
                onChange={(e) => void store.saveConfig({ highMem: e.target.checked })}
              />
              <span>高内存规格{singleShapeGpu ? '（该型号固定）' : ''}</span>
            </label>
            <label className="wf-insp-check">
              <input
                type="checkbox"
                className="wf-insp-switch"
                checked={cfg.mountDrive}
                disabled={activeBusy}
                onChange={(e) => void store.saveConfig({ mountDrive: e.target.checked })}
              />
              <span>挂载 Google Drive 持久化模型</span>
            </label>
          </div>
        </RailSection>
      </RailView>
    );
  }

  // ── Level 2: Video Models ──
  if (route === 'models') {
    return (
      <RailView viewKey="colab-models" direction={stack.direction} odId="wf-rail-panel-colab">
        <RailSubHeader
          backLabel="Colab"
          title="视频模型预设"
          onBack={stack.pop}
          onExpand={onExpand}
          expandTitle="打开完整 Colab 控制台"
        />
        <RailSection first>
          <div className="wf-insp-form">
            <label>
              <span>生视频模型方案</span>
              <select
                value={cfg.videoModelPreset}
                disabled={activeBusy}
                onChange={(e) =>
                  void store.saveConfig({ videoModelPreset: e.target.value as ColabVideoPresetId })
                }
              >
                {VIDEO_PRESET_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="wf-insp-check">
              <input
                type="checkbox"
                className="wf-insp-switch"
                checked={cfg.syncModelsToLocalSsd}
                disabled={activeBusy}
                onChange={(e) => void store.saveConfig({ syncModelsToLocalSsd: e.target.checked })}
              />
              <span>运行时拉取到本地高速 SSD</span>
            </label>
            <label className="wf-insp-check">
              <input
                type="checkbox"
                className="wf-insp-switch"
                checked={cfg.autoDownloadMissingModels}
                disabled={activeBusy}
                onChange={(e) =>
                  void store.saveConfig({ autoDownloadMissingModels: e.target.checked })
                }
              />
              <span>缺模型时自动补齐下载</span>
            </label>
          </div>
          <div className="wf-insp-actions-row">
            <button
              type="button"
              className="wf-insp-ghost-btn"
              disabled={!hasActiveSession || activeBusy}
              onClick={() => void store.inspectModels()}
            >
              检查模型状态
            </button>
            <button
              type="button"
              className="wf-insp-primary-btn"
              disabled={!hasActiveSession || activeBusy || cfg.videoModelPreset === 'none'}
              onClick={() => void store.prepareModels()}
            >
              拉取 / 补齐模型
            </button>
          </div>
          {models && models.files.length > 0 && (
            <div className="wf-insp-list" style={{ marginTop: 10 }}>
              {models.files.map((item) => (
                <RailRow
                  key={`${item.category}/${item.filename}`}
                  leading={<RailDot tone={item.inLocalSsd ? 'ok' : 'warn'} />}
                  title={item.filename}
                  value={item.inLocalSsd ? '高速盘就绪' : item.inDrive ? '仅云盘' : '待下载'}
                />
              ))}
            </div>
          )}
          <div style={{ display: 'none' }}>{MODEL_CATEGORY_OPTIONS.length}</div>
        </RailSection>
      </RailView>
    );
  }

  // ── Level 2: Sessions ──
  if (route === 'sessions') {
    return (
      <RailView viewKey="colab-sessions" direction={stack.direction} odId="wf-rail-panel-colab">
        <RailSubHeader
          backLabel="Colab"
          title="活跃实例"
          onBack={stack.pop}
          onExpand={onExpand}
          expandTitle="打开完整 Colab 控制台"
        />
        <RailSection
          first
          title="实例"
          count={sessions.length}
          action={
            nonOrphanSessions.length > 1 ? (
              <button
                type="button"
                className="link-btn"
                disabled={activeBusy}
                onClick={() => void store.stopAllSessions()}
              >
                全部停止
              </button>
            ) : undefined
          }
        >
          {sessions.length === 0 ? (
            <p className="wf-insp-note" style={{ marginTop: 0 }}>
              暂无运行中的 Colab 云端实例。
            </p>
          ) : (
            <div className="wf-insp-list">
              {sessions.map((item) => {
                const isMapped = tunnel.active && tunnel.sessionName === item.name;
                return (
                  <RailRow
                    key={`${item.name}:${item.endpoint}`}
                    leading={<RailDot tone={isMapped ? 'ok' : 'accent'} />}
                    title={item.orphaned ? '网页实例' : item.name}
                    subtitle={`${item.hardware} · ${item.endpoint}`}
                    trailing={
                      item.orphaned ? undefined : (
                        <>
                          <button
                            type="button"
                            className="wf-insp-mini-btn"
                            disabled={activeBusy}
                            onClick={() => void store.launchAndConnect(item.name)}
                          >
                            {isMapped ? '重连' : '映射'}
                          </button>
                          <button
                            type="button"
                            className="wf-insp-mini-btn is-danger"
                            disabled={activeBusy}
                            onClick={() => void store.stopSession(item.name)}
                          >
                            停止
                          </button>
                        </>
                      )
                    }
                  />
                );
              })}
            </div>
          )}
        </RailSection>
      </RailView>
    );
  }

  // ── Level 2: Advanced & Logs ──
  if (route === 'advanced') {
    return (
      <RailView viewKey="colab-advanced" direction={stack.direction} odId="wf-rail-panel-colab">
        <RailSubHeader
          backLabel="Colab"
          title="高级与日志"
          onBack={stack.pop}
          onExpand={onExpand}
          expandTitle="打开完整 Colab 控制台"
        />
        <RailSection first title="启动参数">
          <div className="wf-insp-form">
            <label>
              <span>实例名称</span>
              <input
                type="text"
                value={sessionDraft}
                onChange={(e) => setSessionDraft(e.target.value)}
                disabled={activeBusy}
              />
            </label>
            <label>
              <span>远程 ComfyUI 目录</span>
              <input
                type="text"
                value={dirDraft}
                onChange={(e) => setDirDraft(e.target.value)}
                placeholder="/content/ComfyUI"
                disabled={activeBusy}
              />
            </label>
            <label>
              <span>远程端口</span>
              <input
                type="number"
                min={1024}
                max={65535}
                value={portDraft}
                onChange={(e) => setPortDraft(e.target.value)}
                disabled={activeBusy}
              />
            </label>
            <label>
              <span>附加启动参数</span>
              <input
                type="text"
                value={argsDraft}
                onChange={(e) => setArgsDraft(e.target.value)}
                placeholder="--highvram"
                disabled={activeBusy}
              />
            </label>
            <div className="wf-insp-actions-row" style={{ marginTop: 2 }}>
              <button
                type="button"
                className="wf-insp-primary-btn"
                disabled={activeBusy}
                onClick={() => void saveAdvanced()}
              >
                保存设置
              </button>
              {savedNotice && <span className="wf-insp-sec-title">已保存</span>}
            </div>
          </div>
        </RailSection>
        <RailSection
          title="运行日志"
          count={logs.length}
          action={
            logs.length > 0 ? (
              <button type="button" className="link-btn" onClick={() => void store.clearLogs()}>
                清空
              </button>
            ) : undefined
          }
        >
          {logs.length === 0 ? (
            <p className="wf-insp-note" style={{ marginTop: 0 }}>
              暂无日志记录。
            </p>
          ) : (
            <div className="wf-insp-logs">
              {logs.map((entry) => (
                <div key={entry.id} className={`wf-insp-log is-${entry.level}`}>
                  <span>[{formatClock(entry.at)}]</span> {entry.text}
                </div>
              ))}
            </div>
          )}
        </RailSection>
      </RailView>
    );
  }

  // ── Level 1: Root Overview ──
  const accountLabel = !env.checked ? '待检测' : auth.loggedIn ? auth.email ?? '已授权' : '未登录';
  const statusHeadline = hasTunnelActive
    ? `已连接 · ${cfg.gpu} · ${tunnel.sessionName ?? cfg.sessionName}`
    : !env.checked
      ? 'Colab 环境待检测'
      : !env.cliInstalled
        ? '尚未安装 Colab CLI'
        : auth.loggedIn
          ? `账号已登录 · ${cfg.gpu} 待启动`
          : auth.awaitingCode
            ? '等待粘贴 Google 授权码'
            : '未登录 Google 账号';

  const statusSub = !env.checked
    ? '检测本机 CLI 和 Google 登录状态'
    : usage.balance !== null
      ? `余额 ${usage.balance.toFixed(2)} CU${usage.usageRatePerHour !== null ? ` · ${usage.usageRatePerHour.toFixed(2)} CU/h` : ''}`
      : auth.email ?? '配置 Google Colab 后可一键拉起云端 ComfyUI';

  return (
    <RailView viewKey="colab-root" direction={stack.direction} odId="wf-rail-panel-colab">
      <RailSection first>
        <div className="wf-insp-status-head">
          <div>
            <div className="wf-insp-status-title">
              <RailDot
                tone={
                  hasTunnelActive
                    ? 'ok'
                    : busy
                      ? 'accent'
                      : auth.loggedIn
                        ? 'warn'
                        : 'idle'
                }
                pulse={busy}
              />
              <span>{busy ? stageLabel : statusHeadline}</span>
            </div>
            <div className="wf-insp-status-sub">{statusSub}</div>
          </div>
          <button
            type="button"
            className="wf-insp-expand"
            data-od-id="wf-rail-colab"
            title="打开完整 Colab 控制台"
            aria-label="打开完整 Colab 控制台"
            onClick={onExpand}
          >
            <Icon name="expand" size={14} />
          </button>
        </div>

        {showError && (
          <div className="wf-insp-note is-bad" role="alert">
            <span>{errorGuide ? `${errorGuide.title}：${errorGuide.suggestion}` : displayError}</span>
            <button type="button" className="wf-insp-mini-btn" onClick={() => store.dismissError()}>
              关闭
            </button>
          </div>
        )}

        {stage === 'WAITING_DRIVE_AUTH' && (
          <div className="wf-insp-note is-warn">
            <span>请在浏览器授权 Google Drive 后点击继续。</span>
            <div className="wf-insp-actions-row" style={{ marginTop: 4 }}>
              {driveAuthUrl && (
                <button type="button" className="wf-insp-mini-btn" onClick={() => void store.openAuthUrl()}>
                  打开授权页
                </button>
              )}
              <button
                type="button"
                className="wf-insp-mini-btn is-primary"
                onClick={() => void store.continueDriveAuth()}
              >
                继续
              </button>
            </div>
          </div>
        )}

        {auth.awaitingCode && (
          <form className="wf-insp-form" style={{ marginTop: 10 }} onSubmit={(e) => void handleSubmitCode(e)}>
            <label>
              <span>粘贴 Google 授权码</span>
              <input
                type="text"
                value={authCode}
                onChange={(e) => setAuthCode(e.target.value)}
                placeholder="授权码…"
                disabled={pending}
              />
            </label>
            <div className="wf-insp-actions-row" style={{ marginTop: 0 }}>
              <button
                type="submit"
                className="wf-insp-primary-btn"
                disabled={pending || !authCode.trim()}
              >
                提交授权码
              </button>
              <button
                type="button"
                className="wf-insp-ghost-btn"
                disabled={pending}
                onClick={() => void store.cancelLogin()}
              >
                取消
              </button>
            </div>
          </form>
        )}

        <div className="wf-insp-actions-row">
          {busy ? (
            <button
              type="button"
              className="wf-insp-ghost-btn is-danger"
              onClick={() => void store.cancelOperation()}
            >
              取消当前操作
            </button>
          ) : hasTunnelActive ? (
            <>
              <button
                type="button"
                className="wf-insp-primary-btn"
                disabled={activeBusy}
                onClick={() => void store.connectMirror()}
              >
                进入 ComfyUI
              </button>
              {tunnel.sessionName && (
                <button
                  type="button"
                  className="wf-insp-ghost-btn is-danger"
                  disabled={activeBusy}
                  onClick={() => void store.stopSession(tunnel.sessionName!)}
                >
                  停止释放
                </button>
              )}
            </>
          ) : !env.cliInstalled ? (
            <>
              {env.pythonPath && (
                <button
                  type="button"
                  className="wf-insp-primary-btn"
                  disabled={activeBusy}
                  onClick={() => void store.installCli()}
                >
                  安装 Colab CLI
                </button>
              )}
              <button
                type="button"
                className="wf-insp-ghost-btn"
                disabled={activeBusy}
                onClick={() => void store.refresh()}
              >
                {env.checked ? '重新检测' : '检测环境'}
              </button>
            </>
          ) : auth.loggedIn ? (
            <>
              <button
                type="button"
                className="wf-insp-primary-btn"
                data-od-id="colab-launch"
                disabled={!env.sshAvailable || activeBusy}
                onClick={() => void store.launchAndConnect()}
              >
                连接并启动
              </button>
              <button
                type="button"
                className="wf-insp-ghost-btn"
                disabled={activeBusy}
                onClick={() => void store.refresh()}
              >
                刷新状态
              </button>
            </>
          ) : !auth.awaitingCode ? (
            <>
              <button
                type="button"
                className="wf-insp-primary-btn"
                disabled={activeBusy}
                onClick={() => void store.startLogin()}
              >
                登录 Google 账号
              </button>
              <button
                type="button"
                className="wf-insp-ghost-btn"
                disabled={activeBusy}
                onClick={() => void store.refresh()}
              >
                检测状态
              </button>
            </>
          ) : null}
        </div>
      </RailSection>

      <RailSection>
        <div className="wf-insp-list">
          <RailRow
            title="账号"
            value={accountLabel}
            chevron="push"
            onClick={() => stack.push('account')}
          />
          <RailRow
            title="显卡规格"
            value={`${gpuInfo.label} · ${gpuInfo.hint.split(' · ')[0]}`}
            chevron="push"
            onClick={() => stack.push('gpu')}
          />
          <RailRow
            title="视频模型"
            value={presetInfo.short}
            chevron="push"
            onClick={() => stack.push('models')}
          />
          <RailRow
            title="活跃实例"
            value={String(sessions.length)}
            chevron="push"
            onClick={() => stack.push('sessions')}
          />
          <RailRow
            title="高级与日志"
            value={logs.length > 0 ? `${logs.length} 条` : undefined}
            chevron="push"
            onClick={() => stack.push('advanced')}
          />
        </div>
      </RailSection>
    </RailView>
  );
}
