import { WebContentsView } from 'electron';
import type { BrowserWindow, Session, WebContents } from 'electron';
import { COMFYUI_OVERLAY_EVENTS } from '@hairuibo/ipc-contracts';
import type {
  ComfyLayoutRequest,
  ComfyOverlayContext,
  ComfyOverlayFrameRequest,
  ComfyOverlayFrameView,
} from '@hairuibo/ipc-contracts';
import { clampComfyRect, isComfyOriginUrl } from '@hairuibo/workflow-domain';
import type { ComfyEndpoint, ComfyRect } from '@hairuibo/workflow-domain';
import type { ComfyConnection } from './comfy-connection';
import {
  COMFY_OVERLAY_PARTITION,
  MIRROR_WEB_PREFERENCES,
  applyMirrorContentsPolicy,
  applyMirrorSessionPolicy,
  applyOverlayContentsPolicy,
} from './comfy-security';
import {
  FRONTEND_PROBE_SCRIPT,
  MODAL_PROBE_SCRIPT,
  parseFrontendProbe,
  parseModalProbe,
} from './comfy-frontend-bridge';

const PREFLIGHT_TIMEOUT_MS = 8000;
const PROBE_INTERVAL_MS = 500;
const PROBE_ATTEMPTS = 120;
const ABORTED = -3;
const MODAL_INTERVAL_MS = 400;

export interface ComfyViewHostOptions {
  overlayPreload: string;
  loadOverlay: (contents: WebContents) => Promise<void>;
}

export type PreflightResult =
  | { ok: true }
  | { ok: false; status: 'UNREACHABLE' | 'ACCESS_DENIED'; message?: string };

export function classifyPreflight(
  endpoint: ComfyEndpoint,
  response: { status: number; ok: boolean; url: string } | null,
): PreflightResult {
  if (!response) return { ok: false, status: 'UNREACHABLE' };
  if (response.status === 401 || response.status === 403 || response.status === 407)
    return { ok: false, status: 'ACCESS_DENIED' };
  if (response.url && !isComfyOriginUrl(endpoint, response.url))
    return {
      ok: false,
      status: 'ACCESS_DENIED',
      message: 'ComfyUI 地址跳转到了其他网站，已阻止访问。',
    };
  if (!response.ok) return { ok: false, status: 'UNREACHABLE' };
  return { ok: true };
}

export function classifyMirrorNavigation(
  endpoint: ComfyEndpoint,
  url: string,
  httpResponseCode: number,
): 'IGNORE' | 'OK' | 'ACCESS_DENIED' | 'UNREACHABLE' {
  if (url === 'about:blank') return 'IGNORE';
  if (httpResponseCode === 401 || httpResponseCode === 403) return 'ACCESS_DENIED';
  if (httpResponseCode >= 400 || !isComfyOriginUrl(endpoint, url)) return 'UNREACHABLE';
  return 'OK';
}

export class ComfyViewHost {
  private _mirror: WebContentsView | null = null;
  private _overlay: WebContentsView | null = null;
  private visible = false;
  private overlayOnly = false;
  private u3: ComfyRect = { x: 0, y: 0, width: 0, height: 0 };
  private frame: ComfyRect = { x: 0, y: 0, width: 0, height: 0 };
  private importing = false;
  private theme: 'light' | 'dark' = 'light';
  private probeTimer: ReturnType<typeof setInterval> | null = null;
  private modalTimer: ReturnType<typeof setInterval> | null = null;
  private modalOpen = false;
  private layoutSeq = 0;
  private disposed = false;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly window: BrowserWindow,
    private readonly connection: ComfyConnection,
    private readonly options: ComfyViewHostOptions,
  ) {
    this.unsubscribe = this.connection.subscribe(() => {
      this.applyVisibility();
      this.sendContext();
      this.syncModalTimer();
    });
  }

  get mirror(): WebContentsView {
    this.ensureViews();
    return this._mirror!;
  }

  get overlay(): WebContentsView {
    this.ensureViews();
    return this._overlay!;
  }

  private ensureViews(): void {
    if (this.disposed || this._mirror) return;
    const mirror = new WebContentsView({ webPreferences: { ...MIRROR_WEB_PREFERENCES } });
    const endpoint = (): ComfyEndpoint | null => this.connection.endpoint;
    applyMirrorSessionPolicy(mirror.webContents.session, endpoint);
    applyMirrorContentsPolicy(mirror.webContents, endpoint);
    this.watchMirror(mirror.webContents);

    const overlay = new WebContentsView({
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        partition: COMFY_OVERLAY_PARTITION,
        preload: this.options.overlayPreload,
      },
    });
    overlay.setBackgroundColor('#00000000');
    applyOverlayContentsPolicy(overlay.webContents);

    mirror.setVisible(false);
    mirror.setBounds(
      this.u3.width > 0 || this.u3.height > 0 ? this.u3 : { x: 0, y: 0, width: 800, height: 600 },
    );
    overlay.setVisible(false);

    this._mirror = mirror;
    this._overlay = overlay;

    void mirror.webContents.loadURL('about:blank').catch(() => undefined);
    this.window.contentView.addChildView(mirror);
    this.window.contentView.addChildView(overlay);
    overlay.webContents.on('did-finish-load', () => this.sendContext());
    void this.options.loadOverlay(overlay.webContents).catch(() => {
      console.error('[ComfyUI] 导入悬浮球页面加载失败');
    });
    this.applyOverlayBounds();
    this.applyVisibility();
    this.syncModalTimer();
  }

  private syncModalTimer(): void {
    const shouldPoll =
      !this.disposed &&
      this._mirror !== null &&
      this.visible &&
      !this.overlayOnly &&
      this.connection.view().status === 'CONNECTED';
    if (shouldPoll && this.modalTimer === null) {
      this.modalTimer = setInterval(() => void this.watchModal(), MODAL_INTERVAL_MS);
    } else if (!shouldPoll && this.modalTimer !== null) {
      clearInterval(this.modalTimer);
      this.modalTimer = null;
    }
  }

  get mirrorSession(): Session {
    this.ensureViews();
    return this._mirror!.webContents.session;
  }

  mirrorUrl(): string {
    return this.disposed || !this._mirror ? '' : this._mirror.webContents.getURL();
  }

  async layout(request: ComfyLayoutRequest): Promise<string | undefined> {
    const seq = ++this.layoutSeq;
    const shouldCapture =
      request.visible &&
      request.rect !== null &&
      request.overlayOnly === true &&
      !this.overlayOnly &&
      this.visible &&
      this._mirror !== null &&
      this.connection.view().status === 'CONNECTED';
    let snapshotDataUrl: string | undefined;
    if (shouldCapture) {
      try {
        const image = await this._mirror!.webContents.capturePage();
        if (!image.isEmpty()) {
          snapshotDataUrl = `data:image/jpeg;base64,${image.toJPEG(85).toString('base64')}`;
        }
      } catch {
        // Ignore capture failures and still suspend the native mirror view cleanly.
      }
      if (this.disposed || seq !== this.layoutSeq) {
        return undefined;
      }
    }
    this.applyLayoutState(request);
    return snapshotDataUrl;
  }

  private applyLayoutState(request: ComfyLayoutRequest): void {
    this.visible = request.visible && request.rect !== null;
    this.overlayOnly = request.overlayOnly === true;
    if (this.overlayOnly) this.modalOpen = false;
    if (request.theme) this.theme = request.theme;
    if (request.rect) {
      const [width, height] = this.window.getContentSize();
      this.u3 = clampComfyRect(
        request.rect,
        { x: 0, y: 0, width: width ?? 0, height: height ?? 0 },
        0,
      );
      if (this.visible) this.ensureViews();
      this._mirror?.setBounds(this.u3);
      if (
        this.frame.width === 0 ||
        this.frame.width > this.u3.width ||
        this.frame.height > this.u3.height
      )
        this.frame = { x: 0, y: 0, width: 0, height: 0 };
      this.applyOverlayBounds();
    } else if (this.visible) {
      this.ensureViews();
    }
    this.applyVisibility();
    this.sendContext();
    this.syncModalTimer();
  }

  setOverlayFrame(request: ComfyOverlayFrameRequest): ComfyOverlayFrameView {
    const bounds = { x: 0, y: 0, width: this.u3.width, height: this.u3.height };
    this.frame = request.mode === 'EXPANDED' ? bounds : clampComfyRect(request.rect, bounds, 0);
    this.applyOverlayBounds();
    return { frame: { ...this.frame }, u3: { width: this.u3.width, height: this.u3.height } };
  }

  setImporting(importing: boolean): void {
    this.importing = importing;
    this.sendContext();
  }

  overlayContext(): ComfyOverlayContext {
    return {
      u3: { width: this.u3.width, height: this.u3.height },
      connection: this.connection.view(),
      importing: this.importing,
      theme: this.theme,
    };
  }

  load(): void {
    const endpoint = this.connection.endpoint;
    if (!endpoint || this.disposed) return;
    this.ensureViews();
    this.stopProbe();
    const revision = this.connection.beginLoad();
    void this.preflightAndLoad(endpoint, revision);
  }

  async executeInMirror(script: string): Promise<unknown> {
    const endpoint = this.connection.endpoint;
    if (this.disposed || !endpoint || !isComfyOriginUrl(endpoint, this.mirrorUrl()))
      throw new Error('mirror origin changed');
    return this.mirror.webContents.executeJavaScript(script);
  }

  sendProgress(progress: unknown): void {
    if (!this.disposed && this._overlay && !this._overlay.webContents.isDestroyed())
      this._overlay.webContents.send(COMFYUI_OVERLAY_EVENTS.PROGRESS, progress);
  }

  sendTasksChanged(event: unknown): void {
    if (!this.disposed && this._overlay && !this._overlay.webContents.isDestroyed())
      this._overlay.webContents.send(COMFYUI_OVERLAY_EVENTS.TASKS_CHANGED, event);
  }

  sendColabChanged(state: unknown): void {
    if (!this.disposed && this._overlay && !this._overlay.webContents.isDestroyed())
      this._overlay.webContents.send(COMFYUI_OVERLAY_EVENTS.COLAB_CHANGED, state);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopProbe();
    if (this.modalTimer) {
      clearInterval(this.modalTimer);
      this.modalTimer = null;
    }
    this.unsubscribe();
    for (const view of [this._overlay, this._mirror]) {
      if (!view) continue;
      try {
        this.window.contentView.removeChildView(view);
      } catch {
        // window already destroyed
      }
      view.webContents.close();
    }
    this._overlay = null;
    this._mirror = null;
  }

  private async preflightAndLoad(endpoint: ComfyEndpoint, revision: number): Promise<void> {
    let response: { status: number; ok: boolean; url: string } | null;
    try {
      const result = await this.mirrorSession.fetch(endpoint.baseUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(PREFLIGHT_TIMEOUT_MS),
      });
      response = { status: result.status, ok: result.ok, url: result.url };
      await result.body?.cancel().catch(() => undefined);
    } catch {
      response = null;
    }
    if (this.disposed || revision !== this.connection.revision) return;
    const verdict = classifyPreflight(endpoint, response);
    if (!verdict.ok) {
      this.connection.markFailed(revision, verdict.status, verdict.message);
      return;
    }
    await this.mirror.webContents.loadURL(endpoint.baseUrl).catch(() => undefined);
  }

  private watchMirror(contents: WebContents): void {
    contents.on('did-start-navigation', (details) => {
      if (
        details.isMainFrame &&
        !details.isSameDocument &&
        this.connection.view().status === 'CONNECTED'
      ) {
        this.stopProbe();
        this.connection.beginLoad();
      }
    });
    contents.on('did-navigate', (_event, url, httpResponseCode) => {
      const endpoint = this.connection.endpoint;
      if (!endpoint) return;
      const verdict = classifyMirrorNavigation(endpoint, url, httpResponseCode);
      if (verdict === 'ACCESS_DENIED' || verdict === 'UNREACHABLE')
        this.connection.markFailed(this.connection.revision, verdict);
    });
    contents.on('did-fail-load', (_event, errorCode, _description, _url, isMainFrame) => {
      if (isMainFrame && errorCode !== ABORTED) {
        this.stopProbe();
        this.connection.markFailed(this.connection.revision, 'UNREACHABLE');
      }
    });
    contents.on('did-finish-load', () => {
      const endpoint = this.connection.endpoint;
      const revision = this.connection.revision;
      if (
        !endpoint ||
        this.connection.view().status !== 'CONNECTING' ||
        !isComfyOriginUrl(endpoint, contents.getURL())
      )
        return;
      this.connection.markConnected(revision);
      this.startProbe(revision);
    });
    contents.on('render-process-gone', () => {
      this.stopProbe();
      this.connection.markFailed(this.connection.revision, 'UNREACHABLE');
    });
  }

  private startProbe(revision: number): void {
    this.stopProbe();
    let attempts = 0;
    this.probeTimer = setInterval(() => {
      attempts += 1;
      if (this.disposed || revision !== this.connection.revision || attempts > PROBE_ATTEMPTS) {
        this.stopProbe();
        return;
      }
      void this.executeInMirror(FRONTEND_PROBE_SCRIPT)
        .then((value) => {
          const probe = parseFrontendProbe(value);
          if (probe.ready && revision === this.connection.revision) {
            this.connection.markFrontend(revision, probe.version);
            this.stopProbe();
          }
        })
        .catch(() => undefined);
    }, PROBE_INTERVAL_MS);
  }

  private stopProbe(): void {
    if (this.probeTimer) clearInterval(this.probeTimer);
    this.probeTimer = null;
  }

  private applyOverlayBounds(): void {
    if (!this._overlay) return;
    this._overlay.setBounds({
      x: this.u3.x + this.frame.x,
      y: this.u3.y + this.frame.y,
      width: this.modalOpen ? 0 : this.frame.width,
      height: this.modalOpen ? 0 : this.frame.height,
    });
  }

  private async watchModal(): Promise<void> {
    const connected = this.connection.view().status === 'CONNECTED';
    let open = false;
    if (!this.disposed && this._mirror && this.visible && !this.overlayOnly && connected) {
      try {
        open = parseModalProbe(await this.executeInMirror(MODAL_PROBE_SCRIPT));
      } catch {
        open = false;
      }
    }
    if (this.overlayOnly) open = false;
    if (open !== this.modalOpen) {
      this.modalOpen = open;
      this.applyOverlayBounds();
      this.applyVisibility();
    }
  }

  private applyVisibility(): void {
    if (this.disposed || !this._mirror || !this._overlay) return;
    this._mirror.setVisible(
      this.visible && !this.overlayOnly && this.connection.view().status === 'CONNECTED',
    );
    this._overlay.setVisible(false);
  }

  private sendContext(): void {
    if (!this.disposed && this._overlay && !this._overlay.webContents.isDestroyed())
      this._overlay.webContents.send(COMFYUI_OVERLAY_EVENTS.CONTEXT_CHANGED, this.overlayContext());
  }
}
