import type { ComfyOverlayContext } from '@hairuibo/ipc-contracts';
import type { ComfyRect } from '@hairuibo/workflow-domain';
export type PanelTab = 'wf' | 'gen' | 'colab';
export interface OverlayUi {
  readonly open: boolean;
  readonly tab: PanelTab;
  readonly ball: ComfyRect | null;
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
