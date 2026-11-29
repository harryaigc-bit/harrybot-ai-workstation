import type { WorldMapSaveController } from './save-controller';
export type ExitReason =
  'MAP_SWITCH' | 'PROJECT_SWITCH' | 'ROUTE_CHANGE' | 'PROJECT_CLOSE' | 'WINDOW_CLOSE' | 'APP_QUIT';
export type ExitDecision = 'SAVE' | 'DISCARD' | 'CANCEL';

/** Host destroys the session only AFTER a true result. Concurrent close requests coalesce. */
export class WorldMapExitGuard {
  private pending: Promise<boolean> | null = null;
  constructor(
    private readonly save: WorldMapSaveController,
    private readonly decide: (reason: ExitReason) => Promise<ExitDecision>,
  ) {}
  request(reason: ExitReason): Promise<boolean> {
    if (this.pending) return this.pending;
    this.pending = this.resolve(reason).finally(() => {
      this.pending = null;
    });
    return this.pending;
  }
  private async resolve(reason: ExitReason): Promise<boolean> {
    if (!this.save.state().needsSave) return true;
    try {
      const decision = await this.decide(reason);
      if (decision === 'DISCARD') return true;
      if (decision !== 'SAVE') return false;
      // An edit during Save keeps dirty true and therefore blocks this exit.
      return (await this.save.save()) && !this.save.state().needsSave;
    } catch {
      return false;
    }
  }
}
export interface GuardedCloseHost {
  onClose(handler: (event: { preventDefault: () => void }) => void): () => void;
  close(): void;
}
/** Electron/window adapter contract: one listener, one permit, no recursive decision loop. */
export function bindGuardedClose(host: GuardedCloseHost, guard: WorldMapExitGuard): () => void {
  let permit = false,
    disposed = false,
    waiting = false;
  const detach = host.onClose((event) => {
    if (permit) {
      permit = false;
      return;
    }
    event.preventDefault();
    if (waiting || disposed) return;
    waiting = true;
    void guard.request('WINDOW_CLOSE').then((allow) => {
      waiting = false;
      if (allow && !disposed) {
        permit = true;
        host.close();
      }
    });
  });
  return () => {
    disposed = true;
    detach();
  };
}
