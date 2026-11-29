/**
 * External store bridging the ComfyUI overlay's `Colab 算力` tab with Main's `ColabCliService`.
 */
import type {
  ColabConfig,
  ColabStateView,
  ComfyOverlayApi,
  ComfyOverlayColabRequest,
} from '@hairuibo/ipc-contracts';

export interface ColabStoreState {
  readonly view: ColabStateView | null;
  readonly loading: boolean;
  readonly pending: boolean;
  readonly error: string | null;
  readonly dismissedError: boolean;
}

function errorText(error: unknown): string {
  if (!(error instanceof Error)) return 'Colab 操作未完成，请重试。';
  const cleaned = error.message
    .replace(/^Error invoking remote method '[^']+':\s*/iu, '')
    .replace(/^(?:HairuiboError|Error):\s*/iu, '')
    .trim();
  if (
    cleaned &&
    /\p{Script=Han}/u.test(cleaned) &&
    !/<\/?(?:html|body|style|meta|div)|<!doctype|traceback/iu.test(cleaned)
  ) {
    return cleaned;
  }
  return 'Colab 操作未完成，请重试。';
}

function errorSignature(view: ColabStateView | null): string {
  if (!view) return '';
  return `${view.stage}::${view.lastError ?? ''}::${view.errorGuide?.title ?? ''}`;
}

export class ColabStore {
  private state: ColabStoreState = {
    view: null,
    loading: false,
    pending: false,
    error: null,
    dismissedError: false,
  };
  private readonly listeners = new Set<() => void>();
  private unsubscribePush: (() => void) | null = null;
  private refCount = 0;

  constructor(private readonly api: Pick<ComfyOverlayApi, 'COLAB' | 'onColabChanged'>) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): ColabStoreState => this.state;

  private set(patch: Partial<ColabStoreState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  listen(): () => void {
    this.refCount += 1;
    if (this.refCount === 1 && !this.unsubscribePush) {
      this.unsubscribePush = this.api.onColabChanged((view) => {
        const hasError =
          view.stage === 'ERROR' || view.lastError !== null || Boolean(view.errorGuide);
        const dismissedError = !hasError
          ? false
          : errorSignature(view) !== errorSignature(this.state.view)
            ? false
            : this.state.dismissedError;
        this.set({ view, error: null, dismissedError });
      });
    }
    return () => {
      this.refCount = Math.max(0, this.refCount - 1);
      if (this.refCount === 0 && this.unsubscribePush) {
        this.unsubscribePush();
        this.unsubscribePush = null;
      }
    };
  }

  async ensureLoaded(): Promise<void> {
    if (this.state.view !== null || this.state.loading) return;
    this.set({ loading: true, error: null, dismissedError: false });
    try {
      const view = await this.api.COLAB({ op: 'GET_STATE' });
      this.set({ view, loading: false, error: null, dismissedError: false });
    } catch (error) {
      this.set({ loading: false, error: errorText(error), dismissedError: false });
    }
  }

  async dispatch(request: ComfyOverlayColabRequest): Promise<ColabStateView | null> {
    this.set({ pending: true, error: null, dismissedError: false });
    try {
      const view = await this.api.COLAB(request);
      this.set({ view, pending: false, error: null, dismissedError: false });
      return view;
    } catch (error) {
      this.set({ pending: false, error: errorText(error), dismissedError: false });
      return null;
    }
  }

  refresh = (): Promise<ColabStateView | null> => this.dispatch({ op: 'REFRESH' });
  installCli = (): Promise<ColabStateView | null> => this.dispatch({ op: 'INSTALL_CLI' });
  startLogin = (): Promise<ColabStateView | null> => this.dispatch({ op: 'START_LOGIN' });
  submitAuthCode = (code: string): Promise<ColabStateView | null> =>
    this.dispatch({ op: 'SUBMIT_AUTH_CODE', code });
  cancelLogin = (): Promise<ColabStateView | null> => this.dispatch({ op: 'CANCEL_LOGIN' });
  logout = (): Promise<ColabStateView | null> => this.dispatch({ op: 'LOGOUT' });
  openBilling = (): Promise<ColabStateView | null> => this.dispatch({ op: 'OPEN_BILLING' });
  openAuthUrl = (): Promise<ColabStateView | null> => this.dispatch({ op: 'OPEN_AUTH_URL' });
  continueDriveAuth = (): Promise<ColabStateView | null> =>
    this.dispatch({ op: 'CONTINUE_DRIVE_AUTH' });
  saveConfig = (config: Partial<ColabConfig>): Promise<ColabStateView | null> =>
    this.dispatch({ op: 'SAVE_CONFIG', config });
  launchAndConnect = (sessionName?: string): Promise<ColabStateView | null> =>
    this.dispatch(
      sessionName ? { op: 'LAUNCH_AND_CONNECT', sessionName } : { op: 'LAUNCH_AND_CONNECT' },
    );
  connectMirror = (): Promise<ColabStateView | null> => this.dispatch({ op: 'CONNECT_MIRROR' });
  disconnectTunnel = (): Promise<ColabStateView | null> =>
    this.dispatch({ op: 'DISCONNECT_TUNNEL' });
  stopSession = (sessionName: string): Promise<ColabStateView | null> =>
    this.dispatch({ op: 'STOP_SESSION', sessionName });
  stopAllSessions = (): Promise<ColabStateView | null> =>
    this.dispatch({ op: 'STOP_ALL_SESSIONS' });
  openColabUrl = (sessionName: string): Promise<ColabStateView | null> =>
    this.dispatch({ op: 'OPEN_COLAB_URL', sessionName });
  inspectModels = (sessionName?: string): Promise<ColabStateView | null> =>
    this.dispatch(sessionName ? { op: 'INSPECT_MODELS', sessionName } : { op: 'INSPECT_MODELS' });
  prepareModels = (sessionName?: string): Promise<ColabStateView | null> =>
    this.dispatch(sessionName ? { op: 'PREPARE_MODELS', sessionName } : { op: 'PREPARE_MODELS' });
  downloadCustomModel = (
    input: Omit<Extract<ComfyOverlayColabRequest, { op: 'DOWNLOAD_CUSTOM_MODEL' }>, 'op'>,
  ): Promise<ColabStateView | null> => this.dispatch({ op: 'DOWNLOAD_CUSTOM_MODEL', ...input });
  cancelOperation = (): Promise<ColabStateView | null> => this.dispatch({ op: 'CANCEL_OPERATION' });
  clearLogs = (): Promise<ColabStateView | null> => this.dispatch({ op: 'CLEAR_LOGS' });
  dismissError = (): void => this.set({ error: null, dismissedError: true });
}
