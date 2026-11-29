/**
 * Native view composition for the ComfyUI page (M12).
 *
 * Two WebContentsViews are children of the main window: the untrusted mirror (real ComfyUI site)
 * and, stacked above it, the workstation-owned transparent overlay that hosts the single import
 * ball. React DOM cannot paint above a native child view, so the ball lives in its own view. The
 * overlay covers only its current frame (ball, or ball plus card), or the whole U3 as a transparent
 * mask while a drag or the menu is active; everywhere else, input reaches ComfyUI.
 */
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
  { ok: true } | { ok: false; status: 'UNREACHABLE' | 'ACCESS_DENIED'; message?: string };

/** Classify the endpoint from a real HTTP response (or its absence). */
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

/**
 * Verdict for a committed main-frame navigation of the mirror. The workstation's own initial
 * `about:blank` placeholder (committed at construction, possibly after an endpoint from the
 * environment was already selected) is not a ComfyUI navigation and is ignored; the page itself
 * can never navigate the main frame to `about:blank` (see `isMirrorNavigationAllowed`).
 */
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
  readonly mirror: WebContentsView;
  readonly overlay: WebContentsView;
  private visible = false;
  private overlayOnly = false;
  private u3: ComfyRect = { x: 0, y: 0, width: 0, height: 0 };
  private frame: ComfyRect = { x: 0, y: 0, width: 0, height: 0 };
  private importing = false;
  private theme: 'light' | 'dark' = 'light';
  private probeTimer: ReturnType<typeof setInterval> | null = null;
  private modalTimer: ReturnType<typeof setInterval> | null = null;
  private modalOpen = false;
  private disposed = false;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly window: BrowserWindow,
    private readonly connection: ComfyConnection,
    options: ComfyViewHostOptions,
  ) {
    this.mirror = new WebContentsView({ webPreferences: { ...MIRROR_WEB_PREFERENCES } });
    const endpoint = (): ComfyEndpoint | null => this.connection.endpoint;
    applyMirrorSessionPolicy(this.mirror.webContents.session, endpoint);
    applyMirrorContentsPolicy(this.mirror.webContents, endpoint);
    this.watchMirror(this.mirror.webContents);

    this.overlay = new WebContentsView({
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        partition: COMFY_OVERLAY_PARTITION,
        preload: options.overlayPreload,
      },
    });
    this.overlay.setBackgroundColor('#00000000');
    applyOverlayContentsPolicy(this.overlay.webContents);

    this.mirror.setVisible(false);
    // The hidden mirror still needs a viewport so its canvas can initialize before opening ComfyUI.
    this.mirror.setBounds({ x: 0, y: 0, width: 800, height: 600 });
    this.overlay.setVisible(false);
    // Start from a committed blank document so the mirror has a defined state before any endpoint.
    void this.mirror.webContents.loadURL('about:blank').catch(() => undefined);
    window.contentView.addChildView(this.mirror);
    window.contentView.addChildView(this.overlay);
    this.overlay.webContents.on('did-finish-load', () => this.sendContext());
    void options.loadOverlay(this.overlay.webContents).catch(() => {
      console.error('[ComfyUI] 导入悬浮球页面加载失败');
    });
    this.unsubscribe = this.connection.subscribe(() => {
      this.applyVisibility();
      this.sendContext();
    });
    this.modalTimer = setInterval(() => void this.watchModal(), MODAL_INTERVAL_MS);
  }

  get mirrorSession(): Session {
    return this.mirror.webContents.session;
  }

  mirrorUrl(): string {
    return this.disposed ? '' : this.mirror.webContents.getURL();
  }

  layout(request: ComfyLayoutRequest): void {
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
      this.mirror.setBounds(this.u3);
      if (
        this.frame.width === 0 ||
        this.frame.width > this.u3.width ||
        this.frame.height > this.u3.height
      )
        this.frame = { x: 0, y: 0, width: 0, height: 0 };
      this.applyOverlayBounds();
    }
    this.applyVisibility();
    this.sendContext();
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

  /** Start (or restart) a top-level load of the configured endpoint. */
  load(): void {
    const endpoint = this.connection.endpoint;
    if (!endpoint || this.disposed) return;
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
    if (!this.disposed) this.overlay.webContents.send(COMFYUI_OVERLAY_EVENTS.PROGRESS, progress);
  }

  /** A generation task changed: the unified panel in the overlay refreshes its list. */
  sendTasksChanged(event: unknown): void {
    if (!this.disposed && !this.overlay.webContents.isDestroyed())
      this.overlay.webContents.send(COMFYUI_OVERLAY_EVENTS.TASKS_CHANGED, event);
  }

  /** Google Colab CLI / SSH tunnel status changed: push fresh snapshot to the overlay panel. */
  sendColabChanged(state: unknown): void {
    if (!this.disposed && !this.overlay.webContents.isDestroyed())
      this.overlay.webContents.send(COMFYUI_OVERLAY_EVENTS.COLAB_CHANGED, state);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopProbe();
    if (this.modalTimer) clearInterval(this.modalTimer);
    this.unsubscribe();
    for (const view of [this.overlay, this.mirror]) {
      try {
        this.window.contentView.removeChildView(view);
      } catch {
        // window already destroyed
      }
      view.webContents.close();
    }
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
      // A page-initiated reload or navigation resets ComfyUI's frontend state: new revision.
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
    // While ComfyUI shows a modal, the overlay takes no area at all (no paint, no input).
    this.overlay.setBounds({
      x: this.u3.x + this.frame.x,
      y: this.u3.y + this.frame.y,
      width: this.modalOpen ? 0 : this.frame.width,
      height: this.modalOpen ? 0 : this.frame.height,
    });
  }

  /** Hide the ball while the real page shows a modal dialog; restore it when the dialog closes. */
  private async watchModal(): Promise<void> {
    const connected = this.connection.view().status === 'CONNECTED';
    let open = false;
    if (!this.disposed && this.visible && !this.overlayOnly && connected) {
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
    if (this.disposed) return;
    this.mirror.setVisible(this.visible && !this.overlayOnly && this.connection.view().status === 'CONNECTED');
    // The native ComfyUI floating ball has been retired and integrated into the 工作流 module.
    this.overlay.setVisible(false);
  }

  private sendContext(): void {
    if (!this.disposed)
      this.overlay.webContents.send(COMFYUI_OVERLAY_EVENTS.CONTEXT_CHANGED, this.overlayContext());
  }
}
