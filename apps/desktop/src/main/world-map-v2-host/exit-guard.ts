/**
 * Unsaved-map protection at the application boundary. The renderer reports whether the open map has
 * unsaved changes; closing the window or quitting is then held until the renderer's Save / Don't Save /
 * Cancel decision arrives. Nothing is ever discarded or saved on the user's behalf here.
 */
import type { BrowserWindow, WebContents } from 'electron';
import type { WorldMapV2ExitReason } from '@hairuibo/ipc-contracts';

export interface ExitGuardApp {
  on(event: 'before-quit', listener: (event: { preventDefault(): void }) => void): unknown;
  quit(): void;
}

export class WorldMapV2ExitGuard {
  private readonly dirty = new Set<number>();
  private permit = false;
  private quitting = false;
  private pendingSince: number | null = null;
  private window: BrowserWindow | null = null;
  constructor(
    private readonly app: ExitGuardApp,
    private readonly send: (contents: WebContents, reason: WorldMapV2ExitReason) => void,
  ) {
    this.app.on('before-quit', (event) => {
      if (this.permit || !this.anyDirty()) return;
      event.preventDefault();
      this.quitting = true;
      this.request('APP_QUIT');
    });
  }

  private anyDirty(): boolean {
    return this.dirty.size > 0;
  }

  setDirty(senderId: number, dirty: boolean): void {
    if (dirty) this.dirty.add(senderId);
    else this.dirty.delete(senderId);
  }

  reset(): void {
    this.dirty.clear();
    this.permit = false;
    this.quitting = false;
    this.pendingSince = null;
  }

  attach(window: BrowserWindow): void {
    this.window = window;
    const id = window.webContents.id;
    const reset = (): void => { if (this.window === window) this.reset(); };
    window.webContents.on('render-process-gone', reset);
    window.webContents.on('did-navigate', reset);
    window.on('close', (event) => {
      if (this.permit || !this.dirty.has(id)) return;
      event.preventDefault();
      this.request('WINDOW_CLOSE');
    });
    window.on('closed', () => {
      this.dirty.delete(id);
      reset();
      if (this.window === window) this.window = null;
    });
  }

  private request(reason: WorldMapV2ExitReason): void {
    const window = this.window;
    if (!window || window.isDestroyed()) return;
    const now = Date.now();
    if (this.pendingSince !== null && now - this.pendingSince < 30_000) return;
    this.pendingSince = now;
    this.send(window.webContents, reason);
  }

  /** The renderer's answer: true lets the pending close / quit continue, false keeps the app open. */
  decide(senderId: number, allow: boolean): boolean {
    const window = this.window;
    if (this.pendingSince === null || window === null || window.webContents.id !== senderId) return false;
    this.pendingSince = null;
    if (!allow) {
      this.quitting = false;
      return false;
    }
    this.permit = true;
    this.dirty.delete(senderId);
    if (this.quitting) this.app.quit();
    else window.close();
    return true;
  }
}
