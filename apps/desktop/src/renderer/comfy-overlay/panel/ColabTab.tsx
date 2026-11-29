/**
 * Colab 算力: manage `google-colab-cli` installation, OAuth2 / ADC login, compute unit balance,
 * GPU selection (T4 / L4 / A100 / H100 / G4 / CPU), remote ComfyUI launch, SSH tunnel mapping,
 * and automatic connection into the workstation's ComfyUI mirror.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import type {
  ColabConfig,
  ColabGpuType,
  ColabModelCategory,
  ColabVideoPresetId,
} from '@hairuibo/ipc-contracts';
import { DEFAULT_COLAB_CONFIG } from '@hairuibo/ipc-contracts';
import { Icon } from '../../shell/Icon';
import type { ColabStore } from '../colab-store';

const VIDEO_PRESET_OPTIONS: readonly {
  readonly id: ColabVideoPresetId;
  readonly label: string;
}[] = [
  { id: 'minimax_h3_turbo', label: 'MiniMax H3 4步预览（约 41 GiB）' },
  { id: 'minimax_h3_balanced_hd', label: 'MiniMax H3 8步均衡 · 云端超分（约 42 GiB）' },
  { id: 'minimax_h3_quality_hd', label: 'MiniMax H3 20步高画质 · 云端超分（约 40 GiB）' },
  { id: 'minimax_h3_reference_hd', label: 'MiniMax H3 多参考 · 20步＋云端超分（约 40 GiB）' },
  { id: 'wan22_5b_hd', label: 'Wan 2.2 5B 文生／单图 · 云端超分（约 17 GiB）' },
  { id: 'minimax_h3_standard', label: 'MiniMax H3 标准质量（约 39.5 GB）' },
  { id: 'minimax_h3_compact', label: 'MiniMax H3 轻量低显存（约 32.7 GB）' },
  { id: 'none', label: '不自动检查预设模型' },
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
  { id: 'CPU', label: 'CPU', hint: '仅环境调试' },
];

function formatClock(iso: string): string {
  const idx = iso.indexOf('T');
  return idx === -1 ? iso : iso.slice(idx + 1, idx + 9);
}

export function ColabTab({ store }: { readonly store: ColabStore }): React.ReactElement {
  const { view, loading, pending, error, dismissedError } = useSyncExternalStore(
    store.subscribe,
    store.getState,
    store.getState,
  );
  const [authCode, setAuthCode] = useState('');
  const [sessionDraft, setSessionDraft] = useState(DEFAULT_COLAB_CONFIG.sessionName);
  const [dirDraft, setDirDraft] = useState(DEFAULT_COLAB_CONFIG.remoteComfyDir);
  const [portDraft, setPortDraft] = useState(String(DEFAULT_COLAB_CONFIG.remotePort));
  const [argsDraft, setArgsDraft] = useState(DEFAULT_COLAB_CONFIG.extraLaunchArgs);
  const [scriptDraft, setScriptDraft] = useState(DEFAULT_COLAB_CONFIG.preStartScript);
  const [cliDraft, setCliDraft] = useState(DEFAULT_COLAB_CONFIG.customCliPath);
  const [driveModelsDraft, setDriveModelsDraft] = useState(DEFAULT_COLAB_CONFIG.driveModelsDir);
  const [localModelsDraft, setLocalModelsDraft] = useState(DEFAULT_COLAB_CONFIG.localModelsDir);
  const [hfRepoDraft, setHfRepoDraft] = useState('Comfy-Org/MiniMax-H3');
  const [hfFileDraft, setHfFileDraft] = useState('');
  const [hfCatDraft, setHfCatDraft] = useState<ColabModelCategory>('loras');
  const [configSavedNote, setConfigSavedNote] = useState(false);

  const cfg: ColabConfig = view?.config ?? DEFAULT_COLAB_CONFIG;

  useEffect(() => {
    setSessionDraft(cfg.sessionName);
    setDirDraft(cfg.remoteComfyDir);
    setPortDraft(String(cfg.remotePort));
    setArgsDraft(cfg.extraLaunchArgs);
    setScriptDraft(cfg.preStartScript);
    setCliDraft(cfg.customCliPath);
    setDriveModelsDraft(cfg.driveModelsDir);
    setLocalModelsDraft(cfg.localModelsDir);
  }, [
    cfg.sessionName,
    cfg.remoteComfyDir,
    cfg.remotePort,
    cfg.extraLaunchArgs,
    cfg.preStartScript,
    cfg.customCliPath,
    cfg.driveModelsDir,
    cfg.localModelsDir,
  ]);

  if (!view && loading) {
    return (
      <>
        <div className="loading">
          <span className="spin sm" />
          正在检测 Colab CLI 与登录状态…
        </div>
        <div className="sk" />
        <div className="sk" />
      </>
    );
  }

  if (!view) {
    return (
      <div className="box bad" role="alert">
        <b>无法读取 Colab 状态</b>
        {error ?? '未能初始化 Colab CLI 服务。'}
        <div className="tk-acts">
          <button type="button" className="mini" onClick={() => void store.refresh()}>
            重新检测
          </button>
        </div>
      </div>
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
  const hasActiveSession = nonOrphanSessions.length > 0 || tunnel.active;
  const displayError = error ?? lastError;
  const errorGuide = view.errorGuide ?? null;
  const showError = !dismissedError && (errorGuide !== null || displayError !== null);
  const suggestedGpu = errorGuide?.suggestedGpu;
  const canSwitchGpu = Boolean(suggestedGpu && suggestedGpu !== cfg.gpu);
  const canRetryLaunch = env.cliInstalled && env.sshAvailable && auth.loggedIn;

  const collectDirtyConfigPatch = (): Partial<ColabConfig> | null => {
    const patch: {
      sessionName?: string;
      remoteComfyDir?: string;
      remotePort?: number;
      extraLaunchArgs?: string;
      preStartScript?: string;
      customCliPath?: string;
      driveModelsDir?: string;
      localModelsDir?: string;
    } = {};
    let dirty = false;
    if (sessionDraft.trim() && sessionDraft.trim() !== cfg.sessionName) {
      patch.sessionName = sessionDraft.trim();
      dirty = true;
    }
    if (dirDraft.trim() !== cfg.remoteComfyDir) {
      patch.remoteComfyDir = dirDraft.trim();
      dirty = true;
    }
    const parsedPort = Number.parseInt(portDraft.trim(), 10);
    if (
      Number.isInteger(parsedPort) &&
      parsedPort >= 1024 &&
      parsedPort <= 65535 &&
      parsedPort !== cfg.remotePort
    ) {
      patch.remotePort = parsedPort;
      dirty = true;
    }
    if (argsDraft.trim() !== cfg.extraLaunchArgs) {
      patch.extraLaunchArgs = argsDraft.trim();
      dirty = true;
    }
    if (scriptDraft !== cfg.preStartScript) {
      patch.preStartScript = scriptDraft;
      dirty = true;
    }
    if (cliDraft.trim() !== cfg.customCliPath) {
      patch.customCliPath = cliDraft.trim();
      dirty = true;
    }
    if (driveModelsDraft.trim() !== cfg.driveModelsDir) {
      patch.driveModelsDir = driveModelsDraft.trim();
      dirty = true;
    }
    if (localModelsDraft.trim() !== cfg.localModelsDir) {
      patch.localModelsDir = localModelsDraft.trim() || DEFAULT_COLAB_CONFIG.localModelsDir;
      dirty = true;
    }
    return dirty ? patch : null;
  };

  const handleSaveAdvanced = async (): Promise<void> => {
    const parsedPort = Number.parseInt(portDraft.trim(), 10);
    const saved = await store.saveConfig({
      sessionName: sessionDraft.trim() || cfg.sessionName,
      remoteComfyDir: dirDraft.trim(),
      remotePort:
        Number.isInteger(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535
          ? parsedPort
          : cfg.remotePort,
      extraLaunchArgs: argsDraft.trim(),
      preStartScript: scriptDraft,
      customCliPath: cliDraft.trim(),
      driveModelsDir: driveModelsDraft.trim(),
      localModelsDir: localModelsDraft.trim() || DEFAULT_COLAB_CONFIG.localModelsDir,
    });
    if (!saved) return;
    setConfigSavedNote(true);
    setTimeout(() => setConfigSavedNote(false), 1800);
  };

  const handleDownloadCustomModel = async (): Promise<void> => {
    const repoId = hfRepoDraft.trim();
    const remoteFile = hfFileDraft.trim();
    if (!repoId || !remoteFile) return;
    await store.downloadCustomModel({
      repoId,
      remoteFile,
      category: hfCatDraft,
    });
  };

  const handleLaunch = async (targetSession?: string): Promise<void> => {
    const dirtyPatch = collectDirtyConfigPatch();
    if (dirtyPatch) {
      const saved = await store.saveConfig(dirtyPatch);
      if (!saved) return;
    }
    await store.launchAndConnect(targetSession);
  };

  const handleSwitchGpuAndRetry = async (nextGpu: ColabGpuType): Promise<void> => {
    const patch = collectDirtyConfigPatch() ?? {};
    const saved = await store.saveConfig({ ...patch, gpu: nextGpu });
    if (!saved) return;
    await store.launchAndConnect();
  };

  const handleRelogin = async (): Promise<void> => {
    if (auth.loggedIn) {
      const loggedOut = await store.logout();
      if (!loggedOut) return;
    }
    await store.startLogin();
  };

  const handleSubmitCode = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!authCode.trim()) return;
    const res = await store.submitAuthCode(authCode);
    if (res?.auth.loggedIn) setAuthCode('');
  };

  const hasTunnelActive = Boolean(tunnel.active && tunnel.mappedUrl);
  const showCollapsedGuide = auth.loggedIn && hasTunnelActive;

  return (
    <div className="colab-wrap" data-od-id="colab-panel">
      {hasTunnelActive && (
        <div className="box ok colab-top-status" data-od-id="colab-tunnel-active">
          <div className="colab-top-status-head">
            <b>
              {models?.readyForVideo ? '已连接，可开始生成视频' : '已连接，视频模型待检查'} ·{' '}
              {cfg.gpu}（{tunnel.sessionName}）
            </b>
            {usage.balance !== null && (
              <span className="colab-badge">
                余额 {usage.balance.toFixed(2)} CU
                {usage.usageRatePerHour !== null ? ` · ${usage.usageRatePerHour.toFixed(2)}/h` : ''}
              </span>
            )}
          </div>
          <div className="colab-mapped-url" data-colab-mapped-url>
            {tunnel.mappedUrl}
          </div>
          <div className="tk-acts">
            <button
              type="button"
              className="mini primary"
              data-colab-connect-mirror
              disabled={activeBusy}
              onClick={() => void store.connectMirror()}
            >
              进入 ComfyUI
            </button>
            {tunnel.sessionName && (
              <button
                type="button"
                className="mini"
                onClick={() => void store.openColabUrl(tunnel.sessionName!)}
              >
                Colab 网页 ↗
              </button>
            )}
            <button
              type="button"
              className="mini"
              data-colab-disconnect
              disabled={activeBusy}
              onClick={() => void store.disconnectTunnel()}
            >
              断开连接（实例继续运行）
            </button>
            {tunnel.sessionName && (
              <button
                type="button"
                className="mini dg"
                data-colab-stop-active
                disabled={activeBusy}
                onClick={() => void store.stopSession(tunnel.sessionName!)}
              >
                停止并释放算力
              </button>
            )}
          </div>
        </div>
      )}

      {showCollapsedGuide ? (
        <details className="tech colab-guide-collapsed">
          <summary>三步开始云端生视频 · 云端环境已就绪，点击查看使用说明</summary>
          <div style={{ marginTop: 6, fontSize: 12, color: 'var(--fg-2)' }}>
            前往作品集，选择镜头并填写提示词，可绑定首尾帧；生成完成后视频会自动保存到项目。用完请点击「停止并释放算力」。
          </div>
        </details>
      ) : (
        <div className={`box ${tunnel.active && models?.readyForVideo ? 'ok' : ''}`} role="status">
          <b>
            {tunnel.active && models?.readyForVideo ? '云端视频环境已就绪' : '三步开始云端生视频'}
          </b>
          <p>
            {!auth.loggedIn
              ? '1. 登录 Google 账号 → 2. 一键准备云端 → 3. 在作品集生成视频。'
              : tunnel.active && models?.readyForVideo
                ? '前往作品集，选择镜头并填写提示词，可绑定首尾帧。生成完成后，视频会自动保存到项目。'
                : '账号已登录。选择 GPU 后点击“一键准备云端”，软件会自动补齐模型并连接；需要授权时按提示继续。'}
          </p>
          <small>
            首次准备需要下载模型，请预留约 45 GB
            云盘空间及足够的云端磁盘空间。准备期间也会消耗算力；用完请停止实例。
          </small>
        </div>
      )}
      {showError && errorGuide && (
        <div className="colab-err-card" role="alert" data-od-id="colab-error">
          <div className="colab-err-head">
            <Icon name="alert" size={15} />
            <b className="grow">{errorGuide.title}</b>
            {errorGuide.noChargeLikely && <span className="colab-err-pill">预计尚未开始计费</span>}
            <button
              type="button"
              className="xbtn"
              aria-label="关闭提示"
              onClick={() => store.dismissError()}
            >
              <Icon name="close" size={12} />
            </button>
          </div>
          <p className="colab-err-line">
            <b>原因：</b>
            {errorGuide.reason}
          </p>
          <p className="colab-err-line">
            <b>怎么办：</b>
            {errorGuide.suggestion}
          </p>
          <div className="tk-acts" style={{ marginTop: 8 }}>
            {suggestedGpu && suggestedGpu !== cfg.gpu && (
              <button
                type="button"
                className="mini primary"
                data-colab-retry-gpu={suggestedGpu}
                disabled={activeBusy}
                onClick={() => void handleSwitchGpuAndRetry(suggestedGpu)}
              >
                改用 {suggestedGpu} 立即重试
              </button>
            )}
            {errorGuide.kind === 'AUTH' && (
              <button
                type="button"
                className="mini primary"
                disabled={activeBusy}
                onClick={() => void handleRelogin()}
              >
                重新登录 Google
              </button>
            )}
            {errorGuide.kind === 'QUOTA_DENIED' && (
              <button type="button" className="mini" onClick={() => void store.openBilling()}>
                查看算力套餐 ↗
              </button>
            )}
            {errorGuide.kind === 'TOO_MANY_SESSIONS' && (
              <button
                type="button"
                className="mini"
                disabled={activeBusy}
                onClick={() => void store.refresh()}
              >
                刷新活跃实例
              </button>
            )}
            {errorGuide.kind === 'ENV_MISSING' && (
              <button
                type="button"
                className="mini"
                disabled={activeBusy}
                onClick={() => void store.refresh()}
              >
                重新检测环境
              </button>
            )}
            {canRetryLaunch && errorGuide.kind !== 'AUTH' && errorGuide.kind !== 'ENV_MISSING' && (
              <button
                type="button"
                className={canSwitchGpu ? 'mini' : 'mini primary'}
                data-colab-retry
                disabled={activeBusy}
                onClick={() => void handleLaunch()}
              >
                重新尝试
              </button>
            )}
          </div>
        </div>
      )}

      {showError && !errorGuide && displayError !== null && (
        <div className="banner err" role="alert" data-od-id="colab-error">
          <Icon name="alert" size={15} />
          <span className="grow">{displayError}</span>
          <button
            type="button"
            className="xbtn"
            aria-label="关闭提示"
            onClick={() => store.dismissError()}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      )}

      {/* 1. CLI & Account Authentication */}
      <div className="colab-card" data-od-id="colab-auth-card">
        <div className="colab-row">
          <div className="colab-title">
            <span
              className={`colab-dot ${
                !env.cliInstalled
                  ? 'off'
                  : auth.loggedIn
                    ? 'on'
                    : auth.awaitingCode
                      ? 'busy'
                      : 'warn'
              }`}
            />
            <b>Colab CLI 与账号</b>
          </div>
          <span className="colab-badge">
            {!env.checked
              ? '待检测'
              : env.cliInstalled
                ? `CLI ${env.cliVersion ? `v${env.cliVersion}` : '已就绪'}`
                : '未安装'}
          </span>
        </div>

        {!env.cliInstalled ? (
          <div className="colab-subblock">
            <p className="hintp" style={{ margin: '4px 0 8px' }}>
              {!env.checked
                ? '点击「检测环境」查看本机 CLI 和 Google 登录状态。'
                : env.pythonPath
                  ? `已检测到 Python（${env.pythonPath}），尚未安装官方 google-colab-cli。`
                  : '未在系统环境检测到 Python 3.12+ 或 colab CLI。请先安装 Python 3.12+ 后重试，或手动指定 CLI 路径。'}
            </p>
            <div className="tk-acts" style={{ marginTop: 4 }}>
              {env.pythonPath && (
                <button
                  type="button"
                  className="mini primary"
                  data-colab-install
                  disabled={activeBusy}
                  onClick={() => void store.installCli()}
                >
                  {stage === 'INSTALLING_CLI' ? '正在安装…' : '一键安装 Colab CLI'}
                </button>
              )}
              <button
                type="button"
                className="mini"
                disabled={activeBusy}
                onClick={() => void store.refresh()}
              >
                {env.checked ? '重新检测' : '检测环境'}
              </button>
            </div>
          </div>
        ) : (
          <div className="colab-subblock">
            {auth.loggedIn ? (
              <>
                <div className="colab-row" style={{ gap: 6 }}>
                  <span className="colab-email" data-colab-email>
                    {auth.email ?? `已授权（${auth.mode.toUpperCase()}）`}
                  </span>
                  {auth.expiresIn && <span className="colab-meta">有效 {auth.expiresIn}</span>}
                </div>
                <div className="tk-acts" style={{ marginTop: 6 }}>
                  <button
                    type="button"
                    className="mini"
                    data-colab-refresh
                    disabled={activeBusy}
                    onClick={() => void store.refresh()}
                  >
                    <Icon name="refresh" size={12} />
                    刷新状态
                  </button>
                  <button
                    type="button"
                    className="mini dg"
                    data-colab-logout
                    disabled={activeBusy}
                    onClick={() => void store.logout()}
                  >
                    退出登录
                  </button>
                </div>
              </>
            ) : auth.awaitingCode ? (
              <form className="colab-auth-flow" onSubmit={(e) => void handleSubmitCode(e)}>
                <p className="hintp" style={{ margin: '2px 0 6px' }}>
                  {auth.authUrl
                    ? '请在浏览器登录 Google 并允许 Colab 访问，然后将页面生成的授权码粘贴到下方：'
                    : '正在获取 Google 授权链接… 链接就绪后将自动打开浏览器，请留意粘贴授权码：'}
                </p>
                <div className="colab-input-row">
                  <input
                    type="text"
                    className="colab-input"
                    data-colab-auth-code
                    aria-label="Google 授权码"
                    value={authCode}
                    onChange={(e) => setAuthCode(e.target.value)}
                    placeholder="粘贴 Google 授权码…"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={pending}
                  />
                  <button
                    type="submit"
                    className="mini primary"
                    data-colab-submit-code
                    disabled={pending || !authCode.trim()}
                  >
                    提交
                  </button>
                </div>
                <div className="tk-acts" style={{ marginTop: 6 }}>
                  {auth.authUrl && (
                    <button type="button" className="lk" onClick={() => void store.openAuthUrl()}>
                      重新打开授权页 ↗
                    </button>
                  )}
                  <span className="gap" />
                  <button
                    type="button"
                    className="lk"
                    data-colab-cancel-login
                    disabled={pending}
                    onClick={() => void store.cancelLogin()}
                  >
                    取消登录
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="colab-row">
                  <div className="colab-mode-switch" role="group" aria-label="认证方式">
                    <button
                      type="button"
                      className={`colab-pill ${cfg.authMode === 'oauth2' ? 'on' : ''}`}
                      disabled={activeBusy}
                      onClick={() => void store.saveConfig({ authMode: 'oauth2' })}
                    >
                      OAuth2 登录
                    </button>
                    <button
                      type="button"
                      className={`colab-pill ${cfg.authMode === 'adc' ? 'on' : ''}`}
                      disabled={activeBusy}
                      onClick={() => void store.saveConfig({ authMode: 'adc' })}
                    >
                      ADC 凭据
                    </button>
                  </div>
                </div>
                <div className="tk-acts" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="mini primary"
                    data-colab-login
                    disabled={activeBusy}
                    onClick={() => void store.startLogin()}
                  >
                    {cfg.authMode === 'adc' ? '校验 ADC 凭据' : '登录 Google Colab CLI'}
                  </button>
                  <button
                    type="button"
                    className="mini"
                    disabled={activeBusy}
                    onClick={() => void store.refresh()}
                  >
                    检测状态
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {!env.sshAvailable && env.cliInstalled && (
          <div className="box warn" style={{ margin: '8px 0 0' }}>
            <b>缺少 OpenSSH 客户端</b>
            未检测到 ssh / ssh-keygen，请在系统设置启用 Windows OpenSSH 客户端以建立端口映射隧道。
          </div>
        )}
      </div>

      {/* 2. Compute Units Balance & Billing */}
      {env.cliInstalled && auth.loggedIn && (
        <div className="colab-card" data-od-id="colab-usage-card">
          <div className="colab-metrics">
            <div className="colab-metric">
              <span>计算单元余额</span>
              <strong data-colab-balance>
                {usage.balance !== null ? `${usage.balance.toFixed(2)} CU` : '--'}
              </strong>
            </div>
            <div className="colab-metric">
              <span>消耗速率</span>
              <strong data-colab-rate>
                {usage.usageRatePerHour !== null ? `${usage.usageRatePerHour.toFixed(2)} /h` : '--'}
              </strong>
            </div>
            <div className="colab-metric">
              <span>活跃实例</span>
              <strong data-colab-assignments>
                {usage.activeAssignments !== null ? String(usage.activeAssignments) : '--'}
              </strong>
            </div>
          </div>
          <div className="tk-acts" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="lk"
              disabled={activeBusy}
              onClick={() => void store.refresh()}
            >
              刷新余额
            </button>
            <span className="gap" />
            <button
              type="button"
              className="lk"
              data-colab-billing
              onClick={() => void store.openBilling()}
            >
              充值 / 管理算力套餐 ↗
            </button>
          </div>
        </div>
      )}

      {/* 3. GPU Selection & ComfyUI Tunnel Launch */}
      <div className="colab-card" data-od-id="colab-gpu-card">
        <div className="colab-row">
          <b>准备云端视频环境</b>
          <span className="colab-meta">远程 :{cfg.remotePort}</span>
        </div>

        <div className="colab-gpu-grid" role="group" aria-label="选择 GPU 类型">
          {GPU_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`colab-gpu-btn ${cfg.gpu === opt.id ? 'on' : ''}`}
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

        <div className="colab-toggles">
          <label className="colab-check" title="L4 与 CPU 仅提供一种内存规格，将自动忽略高内存开关">
            <input
              type="checkbox"
              checked={cfg.highMem && !singleShapeGpu}
              disabled={activeBusy || singleShapeGpu}
              onChange={(e) => void store.saveConfig({ highMem: e.target.checked })}
            />
            <span>高内存规格{singleShapeGpu ? '（该型号固定）' : ''}</span>
          </label>
          <label className="colab-check" title="挂载到 /content/drive 以便持久化保存模型与工作流">
            <input
              type="checkbox"
              checked={cfg.mountDrive}
              disabled={activeBusy}
              onChange={(e) => void store.saveConfig({ mountDrive: e.target.checked })}
            />
            <span>挂载 Google Drive</span>
          </label>
        </div>

        <details className="tech" style={{ marginTop: 8 }}>
          <summary>高级启动配置（实例名 / 远程路径 / 端口 / 启动前脚本）</summary>
          <div className="colab-adv">
            <label className="colab-field">
              <span>实例名称</span>
              <input
                type="text"
                className="colab-input"
                value={sessionDraft}
                onChange={(e) => setSessionDraft(e.target.value)}
                placeholder="hairuibo-comfy"
                disabled={activeBusy}
              />
            </label>
            <label className="colab-field">
              <span>远程 ComfyUI 目录（留空使用云端高速盘）</span>
              <input
                type="text"
                className="colab-input"
                value={dirDraft}
                onChange={(e) => setDirDraft(e.target.value)}
                placeholder="/content/ComfyUI"
                disabled={activeBusy}
              />
            </label>
            <div className="colab-field-grid">
              <label className="colab-field">
                <span>远程端口</span>
                <input
                  type="number"
                  className="colab-input"
                  min={1024}
                  max={65535}
                  value={portDraft}
                  onChange={(e) => setPortDraft(e.target.value)}
                  disabled={activeBusy}
                />
              </label>
              <label className="colab-field">
                <span>附加启动参数</span>
                <input
                  type="text"
                  className="colab-input"
                  value={argsDraft}
                  onChange={(e) => setArgsDraft(e.target.value)}
                  placeholder="例如 --highvram"
                  disabled={activeBusy}
                />
              </label>
            </div>
            <label className="colab-field">
              <span>启动前执行脚本（bash，可选）</span>
              <textarea
                rows={2}
                className="colab-textarea"
                value={scriptDraft}
                onChange={(e) => setScriptDraft(e.target.value)}
                placeholder="例如：首次启动时安装视频模型插件或同步工作流节点"
                disabled={activeBusy}
              />
            </label>
            <label className="colab-field">
              <span>自定义 CLI 路径（可选，留空自动检测）</span>
              <input
                type="text"
                className="colab-input"
                value={cliDraft}
                onChange={(e) => setCliDraft(e.target.value)}
                placeholder="例如 C:\...\Scripts\colab.exe"
                disabled={activeBusy}
              />
            </label>
            <label className="colab-field">
              <span>Google Drive 模型库路径（留空自动识别 ComfyUI-Cloud/models）</span>
              <input
                type="text"
                className="colab-input"
                value={driveModelsDraft}
                onChange={(e) => setDriveModelsDraft(e.target.value)}
                placeholder="/content/drive/MyDrive/ComfyUI-Cloud/models"
                disabled={activeBusy}
              />
            </label>
            <label className="colab-field">
              <span>Colab 本地高速盘模型目录</span>
              <input
                type="text"
                className="colab-input"
                value={localModelsDraft}
                onChange={(e) => setLocalModelsDraft(e.target.value)}
                placeholder="/content/local-models"
                disabled={activeBusy}
              />
            </label>
            <div className="tk-acts" style={{ marginTop: 6 }}>
              <button
                type="button"
                className="mini"
                disabled={activeBusy}
                onClick={() => void handleSaveAdvanced()}
              >
                保存高级配置
              </button>
              {configSavedNote && <span className="colab-meta">已保存</span>}
            </div>
          </div>
        </details>

        {stage === 'WAITING_DRIVE_AUTH' && (
          <div className="box warn" data-od-id="colab-drive-auth" style={{ marginTop: 10 }}>
            <b>等待 Google Drive 授权</b>
            请在系统浏览器中使用同一 Google 账号授权 Drive 挂载，完成后点击继续。
            <div className="tk-acts">
              {driveAuthUrl && (
                <button type="button" className="mini" onClick={() => void store.openAuthUrl()}>
                  打开 Drive 授权页 ↗
                </button>
              )}
              <button
                type="button"
                className="mini primary"
                data-colab-continue-drive
                onClick={() => void store.continueDriveAuth()}
              >
                我已完成授权，继续
              </button>
              <button
                type="button"
                className="mini dg"
                onClick={() => void store.cancelOperation()}
              >
                取消
              </button>
            </div>
          </div>
        )}

        {busy && stage !== 'WAITING_DRIVE_AUTH' && (
          <div className="box" data-od-id="colab-progress" style={{ marginTop: 10 }}>
            <div className="row">
              <span className="spin sm" />
              <span className="grow">{stageLabel}</span>
              <button
                type="button"
                className="lk"
                data-colab-cancel-op
                onClick={() => void store.cancelOperation()}
              >
                取消
              </button>
            </div>
          </div>
        )}

        {!tunnel.active && !busy && (
          <button
            type="button"
            className="colab-primary-btn"
            data-od-id="colab-launch"
            disabled={
              !env.cliInstalled ||
              !env.sshAvailable ||
              !auth.loggedIn ||
              auth.awaitingCode ||
              activeBusy
            }
            onClick={() => void handleLaunch()}
          >
            {cfg.videoModelPreset === 'none' ? '启动并连接云端环境' : '一键准备云端并连接'}
          </button>
        )}
      </div>

      {/* 3.5 Video Model Warehouse (Drive <-> Local NVMe SSD) */}
      <div className="colab-card" data-od-id="colab-models-card">
        <div className="colab-row">
          <b>生视频模型仓库</b>
          {models ? (
            <span className={`colab-model-pill ${models.readyForVideo ? 'ok' : 'miss'}`}>
              {models.readyForVideo ? '高速盘已就绪' : '需拉取 / 补齐'}
            </span>
          ) : (
            <span className="colab-meta">Drive 持久化 · 本地高速运行</span>
          )}
        </div>

        <label className="colab-field" style={{ marginTop: 8 }}>
          <span>生视频模型方案</span>
          <select
            className="colab-select"
            aria-label="生视频模型方案"
            data-od-id="colab-video-preset"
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

        <div className="colab-toggles" style={{ marginTop: 8 }}>
          <label
            className="colab-check"
            title="生成视频前优先将模型从云盘拉取到 Colab 本地高速 NVMe 磁盘"
          >
            <input
              type="checkbox"
              checked={cfg.syncModelsToLocalSsd}
              disabled={activeBusy}
              onChange={(e) => void store.saveConfig({ syncModelsToLocalSsd: e.target.checked })}
            />
            <span>运行时拉取到本地高速盘</span>
          </label>
          <label
            className="colab-check"
            title="当 Google Drive 缺少所需模型时，自动从 Hugging Face 下载并保存到云盘"
          >
            <input
              type="checkbox"
              checked={cfg.autoDownloadMissingModels}
              disabled={activeBusy}
              onChange={(e) =>
                void store.saveConfig({ autoDownloadMissingModels: e.target.checked })
              }
            />
            <span>
              {cfg.mountDrive ? '自动下载并保存模型到 Google Drive' : '自动下载模型到云端临时磁盘'}
            </span>
          </label>
        </div>

        <div className="tk-acts" style={{ marginTop: 8 }}>
          <button
            type="button"
            className="mini"
            data-od-id="colab-inspect-models"
            disabled={!hasActiveSession || activeBusy}
            onClick={() => void store.inspectModels()}
          >
            检查模型状态
          </button>
          <button
            type="button"
            className={`mini ${models && !models.readyForVideo ? 'primary' : ''}`}
            data-od-id="colab-prepare-models"
            disabled={!hasActiveSession || activeBusy || cfg.videoModelPreset === 'none'}
            onClick={() => void store.prepareModels()}
          >
            拉取 / 补齐模型
          </button>
        </div>

        {!hasActiveSession && (
          <div className="colab-meta" style={{ marginTop: 6 }}>
            点击“一键准备云端”后会自动完成。已有模型会复用；关闭 Drive
            挂载时，模型仅保存在临时实例内。
          </div>
        )}

        {models && (
          <>
            <div className="colab-meta" style={{ marginTop: 6 }}>
              Drive：{models.driveModelsDir || '未挂载'}
              {models.driveFreeGb !== null ? `（余 ${models.driveFreeGb} GB）` : ''}
              {' · '}高速盘余 {models.localFreeGb ?? '—'} GB
            </div>
            {models.files.length > 0 && (
              <ul className="colab-model-list">
                {models.files.map((item) => (
                  <li key={`${item.category}/${item.filename}`} className="colab-model-item">
                    <span className="colab-model-name" title={`${item.category}/${item.filename}`}>
                      {item.filename}
                    </span>
                    <div className="colab-model-pills">
                      <span className="colab-meta">{item.sizeGbHint.toFixed(1)}G</span>
                      <span className={`colab-model-pill ${item.inDrive ? 'ok' : 'miss'}`}>
                        {item.inDrive ? 'Drive ✓' : '缺云盘'}
                      </span>
                      <span className={`colab-model-pill ${item.inLocalSsd ? 'ok' : 'miss'}`}>
                        {item.inLocalSsd ? '高速盘 ✓' : '待拉取'}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        <details className="tech" style={{ marginTop: 8 }}>
          <summary>手动下载 Hugging Face 模型到 Google Drive</summary>
          <div className="colab-adv">
            <label className="colab-field">
              <span>HF 仓库（如 Comfy-Org/MiniMax-H3）</span>
              <input
                type="text"
                className="colab-input"
                value={hfRepoDraft}
                onChange={(e) => setHfRepoDraft(e.target.value)}
                disabled={activeBusy}
              />
            </label>
            <label className="colab-field">
              <span>仓库内文件路径（如 loras/xxx.safetensors）</span>
              <input
                type="text"
                className="colab-input"
                value={hfFileDraft}
                onChange={(e) => setHfFileDraft(e.target.value)}
                placeholder="loras/example.safetensors"
                disabled={activeBusy}
              />
            </label>
            <label className="colab-field">
              <span>存放分类目录</span>
              <select
                className="colab-select"
                value={hfCatDraft}
                disabled={activeBusy}
                onChange={(e) => setHfCatDraft(e.target.value as ColabModelCategory)}
              >
                {MODEL_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="tk-acts" style={{ marginTop: 6 }}>
              <button
                type="button"
                className="mini"
                disabled={
                  !hasActiveSession || activeBusy || !hfRepoDraft.trim() || !hfFileDraft.trim()
                }
                onClick={() => void handleDownloadCustomModel()}
              >
                下载到云盘并同步
              </button>
            </div>
          </div>
        </details>
      </div>

      {/* 4. Active Colab Sessions */}
      {sessions.length > 0 && (
        <div className="colab-card" data-od-id="colab-sessions-card">
          <div className="colab-row">
            <b>活跃实例（{sessions.length}）</b>
            {nonOrphanSessions.length > 1 && (
              <button
                type="button"
                className="lk"
                disabled={activeBusy}
                onClick={() => void store.stopAllSessions()}
              >
                全部停止
              </button>
            )}
          </div>
          <ul className="list" style={{ marginTop: 8 }}>
            {sessions.map((item) => {
              const isMapped = tunnel.active && tunnel.sessionName === item.name;
              return (
                <li key={`${item.name}:${item.endpoint}`} className="colab-sess">
                  <div className="colab-row">
                    <b>{item.orphaned ? '网页实例 [?]' : item.name}</b>
                    <span className="colab-badge">
                      {item.hardware} · {item.shape}
                    </span>
                  </div>
                  <div className="colab-meta">{item.endpoint}</div>
                  {item.orphaned ? (
                    <div className="colab-meta" style={{ marginTop: 4 }}>
                      由 Google Colab 网页直接开启，需在网页端关闭。
                    </div>
                  ) : (
                    <div className="tk-acts" style={{ marginTop: 6 }}>
                      <button
                        type="button"
                        className="mini"
                        disabled={activeBusy}
                        onClick={() => void handleLaunch(item.name)}
                      >
                        {isMapped ? '重建映射' : '映射并进入 ComfyUI'}
                      </button>
                      <button
                        type="button"
                        className="mini"
                        disabled={activeBusy}
                        onClick={() => void store.openColabUrl(item.name)}
                      >
                        网页 ↗
                      </button>
                      <button
                        type="button"
                        className="mini dg"
                        disabled={activeBusy}
                        onClick={() => void store.stopSession(item.name)}
                      >
                        停止
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* 5. Collapsible Execution Logs */}
      <details className="tech">
        <summary>技术排查日志（{logs.length} 条，一般无需查看）</summary>
        {logs.length > 0 && (
          <div className="colab-logs-box">
            <div className="colab-row" style={{ marginBottom: 4 }}>
              <span className="colab-meta">最近事件（按时间升序）</span>
              <button type="button" className="lk" onClick={() => void store.clearLogs()}>
                清空
              </button>
            </div>
            <div className="colab-logs">
              {logs.map((entry) => (
                <div key={entry.id} className={`colab-log ${entry.level}`}>
                  <span>[{formatClock(entry.at)}]</span> {entry.text}
                </div>
              ))}
            </div>
          </div>
        )}
      </details>
    </div>
  );
}
