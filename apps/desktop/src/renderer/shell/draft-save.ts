import { createUnsavedSource } from './exit-coordinator';
import { registerLeaveGuard } from './leave-guards';
export class DraftSave {
  private pending: (() => Promise<unknown>) | null = null;
  private running: Promise<void> | null = null;
  private timer: number | null = null;
  private generation = 0;
  private mounts = 0;
  private readonly source = createUnsavedSource();
  queue(write: () => Promise<unknown>, delay: number | null): void {
    this.clearTimer();
    this.pending = write;
    this.source.setDirty(true);
    if (delay !== null) this.timer = window.setTimeout(() => { void this.tryFlush(); }, delay);
  }
  reset(): void {
    this.generation += 1;
    this.clearTimer();
    this.pending = null;
    this.source.release();
  }
  get isRunning(): boolean {
    return this.running !== null;
  }
  readonly flush = async (): Promise<void> => {
    this.clearTimer();
    const startGen = this.generation;
    while (this.pending || this.running) {
      if (this.generation !== startGen) return;
      if (!this.running && this.pending) {
        const write = this.pending;
        const gen = this.generation;
        this.pending = null;
        this.running = Promise.resolve()
          .then(write)
          .then(() => undefined)
          .catch((error: unknown) => {
            if (this.generation === gen) {
              this.pending ??= write;
              throw error;
            }
          })
          .finally(() => {
            this.running = null;
          });
      }
      await this.running;
    }
    if (this.generation === startGen) this.source.release();
  };
  readonly tryFlush = async (): Promise<boolean> => {
    try {
      await this.flush();
      return true;
    } catch {
      return false;
    }
  };
  cancelTimer(): void {
    this.clearTimer();
  }
  mount(): () => void {
    this.mounts += 1;
    let active = true;
    const release = (): void => {
      off();
      if (this.mounts === 0) {
        this.pending = null;
        this.source.release();
      }
    };
    const save = async (): Promise<boolean> => {
      const saved = await this.tryFlush();
      if (!active) {
        if (saved || this.pending === null) release();
        else off();
      }
      return saved;
    };
    const off = registerLeaveGuard(save);
    return () => {
      if (!active) return;
      active = false;
      this.mounts -= 1;
      void save();
    };
  }
  private clearTimer(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }
}
