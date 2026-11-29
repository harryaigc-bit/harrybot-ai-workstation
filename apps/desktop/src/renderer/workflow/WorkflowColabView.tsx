import { useEffect, useMemo } from 'react';
import type { ColabStateView, ComfyOverlayColabRequest } from '@hairuibo/ipc-contracts';
import { DEFAULT_COLAB_CONFIG } from '@hairuibo/ipc-contracts';
import { ColabStore } from '../comfy-overlay/colab-store';
import { ColabTab } from '../comfy-overlay/panel/ColabTab';
import { Icon } from '../shell/Icon';
import '../comfy-overlay/panel/panel-design.css';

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

export function WorkflowColabView({
  onOpenComfy,
}: {
  readonly onOpenComfy: () => void;
}): React.ReactElement {
  const api = window.hairuiboAPI?.comfyui;
  const colabAvailable =
    typeof api?.COLAB === 'function' && typeof api?.onColabChanged === 'function';

  const store = useMemo(
    () =>
      new ColabStore({
        COLAB: (request: ComfyOverlayColabRequest) =>
          colabAvailable
            ? api.COLAB(request)
            : Promise.resolve(FALLBACK_COLAB_VIEW),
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

  return (
    <div className="wf-colab-view" data-od-id="wf-colab-view">
      <header className="wf-page-head wf-colab-header">
        <div className="wf-page-head-main">
          <div className="wf-page-head-title">
            <h1>Colab 算力</h1>
            <span className="wf-head-pill">云端 GPU 控制台</span>
          </div>
          <p>管理 google-colab-cli、远程 ComfyUI 启动、SSH 隧道映射与自动连接</p>
        </div>
        <div className="wf-tasks-actions">
          <button
            type="button"
            className="btn btn-secondary sm"
            onClick={onOpenComfy}
          >
            <Icon name="monitor" size={14} /> 前往 ComfyUI
          </button>
        </div>
      </header>
      <div className="wf-colab-scroll">
        <div className="ovp wf-ovp-embed">
          <ColabTab store={store} />
        </div>
      </div>
    </div>
  );
}
