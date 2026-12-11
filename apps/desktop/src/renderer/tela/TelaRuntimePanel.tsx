import { useState } from 'react';
import type {
  TelaApi,
  TelaConfig,
  TelaModelFamily,
  TelaRuntimeStateView,
} from '@hairuibo/ipc-contracts';
import { describeIpcError } from '../shell/ipc-error';

export function TelaRuntimePanel({
  api,
  state,
  family,
  generationBusy,
  onState,
}: {
  readonly api: TelaApi;
  readonly state: TelaRuntimeStateView;
  readonly family: TelaModelFamily;
  readonly generationBusy: boolean;
  readonly onState: (state: TelaRuntimeStateView) => void;
}): React.ReactElement {
  const [pending, setPending] = useState(false);
  const [authPending, setAuthPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
  const pick = (kind: 'binary' | 'models'): void =>
    run(async () => {
      const { path } = await api.PICK_LOCAL_PATH({ kind });
      if (!path) {
        return state;
      }
      return api.SAVE_CONFIG({
        ...config,
        ...(kind === 'binary' ? { localBinaryPath: path } : { localModelsDir: path }),
      });
    });
  const authorize = (open: boolean): void => {
    setAuthPending(true);
    setError(null);
    const action = open
      ? window.hairuiboAPI.comfyui.COLAB({ op: 'OPEN_AUTH_URL' })
      : api.CONTINUE_DRIVE_AUTH({}).then(onState);
    void action
      .catch((reason: unknown) => setError(describeIpcError(reason)))
      .finally(() => setAuthPending(false));
  };
  const mayStop = !busy && (cloud || state.stage === 'READY' || state.stage === 'ERROR');
  return (
    <section className="tela-card tela-runtime" aria-label="Tela 算力与连接">
      <div className="tela-row">
        <div className="tela-actions tela-mode-switch" role="group" aria-label="算力来源">
          <button
            type="button"
            aria-pressed={cloud}
            disabled={busy}
            onClick={() => configure({ backend: 'COLAB' })}
          >
            ☁ Colab 云端
          </button>
          <button
            type="button"
            aria-pressed={!cloud}
            disabled={busy}
            onClick={() => configure({ backend: 'LOCAL' })}
          >
            本地显卡
          </button>
        </div>
        <div className="tela-badges" aria-live="polite">
          <span>{state.stageLabel}</span>
          {state.gpuName && (
            <span>
              {state.gpuName}
              {state.smArch ? ` · ${state.smArch}` : ''}
            </span>
          )}
          {state.vramUsedMb !== null && state.vramTotalMb !== null && (
            <span>
              显存 {state.vramUsedMb.toLocaleString()} / {state.vramTotalMb.toLocaleString()} MB
            </span>
          )}
          {state.activeFamily && <span>{state.activeFamily.toUpperCase()}</span>}
          {cloud && typeof state.colabRemainingCu === 'number' && (
            <span>Colab {state.colabRemainingCu} CU</span>
          )}
          {state.autoStopCountdownSec !== null && (
            <span>{state.autoStopCountdownSec}s 后自动停机</span>
          )}
        </div>
      </div>
      <div className="tela-actions">
        {cloud ? (
          <>
            <label className="tela-inline-label">
              GPU
              <select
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
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => run(() => api.PREPARE_DRIVE_REPO({ family }))}
            >
              云盘模型库检查 / 一键预置
            </button>
            <label className="tela-inline-label">
              <input
                type="checkbox"
                checked={config.reuseExistingComfyDriveModels}
                disabled={busy}
                onChange={(event) =>
                  configure({ reuseExistingComfyDriveModels: event.target.checked })
                }
              />
              复用 ComfyUI 权重
            </label>
            <label className="tela-inline-label">
              <input
                type="checkbox"
                checked={config.autoStopColabOnIdle}
                disabled={busy}
                onChange={(event) => configure({ autoStopColabOnIdle: event.target.checked })}
              />
              跑完自动停实例
            </label>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              title={config.localBinaryPath}
              onClick={() => pick('binary')}
            >
              {config.localBinaryPath ? '更换 Tela 可执行文件' : '选择 Tela 可执行文件'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              title={config.localModelsDir}
              onClick={() => pick('models')}
            >
              {config.localModelsDir ? '更换模型目录' : '选择模型目录'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => run(() => api.PROBE_DOCTOR({}))}
            >
              环境诊断 Doctor
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy || state.stage !== 'READY'}
              onClick={() => run(() => api.FREE_VRAM({}))}
            >
              释放显存
            </button>
          </>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy || (state.stage === 'READY' && state.activeFamily === family)}
          onClick={() => run(() => api.START_RUNTIME({ family }))}
        >
          预启动
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!mayStop}
          onClick={() => run(() => api.STOP_RUNTIME({}))}
        >
          {cloud ? '停止实例' : '停止本地引擎'}
        </button>
      </div>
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
      {cloud && state.repoFiles.length > 0 && (
        <details className="tela-repo">
          <summary>云盘模型文件 ({state.repoFiles.length})</summary>
          <ul>
            {state.repoFiles.map((file) => (
              <li key={file.key}>
                <span title={file.relativePath}>{file.relativePath}</span>
                <span>
                  {file.inLocalRuntime
                    ? '已在算力盘'
                    : file.reusedFromExistingDrive
                      ? '复用已有权重'
                      : file.inDriveOrSource
                        ? '已在云盘'
                        : '待补齐'}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {(error || state.lastError) && (
        <p className="tela-error" role="alert">
          {error ?? state.lastError}
        </p>
      )}
    </section>
  );
}
