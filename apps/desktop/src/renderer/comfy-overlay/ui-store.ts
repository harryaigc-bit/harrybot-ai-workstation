/**
 * What the vanilla ball code (overlay.ts) and the React panel share: whether the panel is open, its
 * tab, where the ball and the overlay frame are, and the latest context from Main. A tiny external
 * store, read in React with `useSyncExternalStore`.
 */
import type { ComfyOverlayContext } from '@hairuibo/ipc-contracts';
import type { ComfyRect } from '@hairuibo/workflow-domain';

export type PanelTab = 'wf' | 'gen' | 'colab';

export interface OverlayUi {
  readonly open: boolean;
  readonly tab: PanelTab;
  /** The ball in U3 coordinates (null until Main reported the U3 size). */
  readonly ball: ComfyRect | null;
  /** The overlay view's rectangle in U3 coordinates (the origin of everything drawn here). */
  readonly frame: ComfyRect;
  readonly context: ComfyOverlayContext | null;
}

export class OverlayUiStore {
  private state: OverlayUi = {
    open: false,
    tab: 'wf',
    ball: null,
    frame: { x: 0, y: 0, width: 0, height: 0 },
    context: null,
  };
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): OverlayUi => this.state;

  set(patch: Partial<OverlayUi>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
}
