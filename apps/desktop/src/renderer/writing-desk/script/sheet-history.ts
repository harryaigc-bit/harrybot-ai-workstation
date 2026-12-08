import type { SheetBlock } from './sheet-model';
export interface Caret {
  readonly uid: string;
  readonly offset: number;
}
export interface Snapshot {
  readonly blocks: readonly SheetBlock[];
  readonly caret: Caret | null;
}
const COALESCE_MILLISECONDS = 1000;
const LIMIT = 200;
export const cloneBlocks = (blocks: readonly SheetBlock[]): SheetBlock[] =>
  blocks.map((block) => ({ ...block }));
export class SheetHistory {
  private past: Snapshot[] = [];
  private future: Snapshot[] = [];
  private present: Snapshot;
  private lastKey: string | null = null;
  private lastAt = 0;
  constructor(initial: Snapshot) {
    this.present = { blocks: cloneBlocks(initial.blocks), caret: initial.caret };
  }
  record(snapshot: Snapshot, key: string | null, now: number = Date.now()): void {
    const next = { blocks: cloneBlocks(snapshot.blocks), caret: snapshot.caret };
    const coalesce =
      key !== null &&
      key === this.lastKey &&
      now - this.lastAt < COALESCE_MILLISECONDS &&
      this.future.length === 0;
    if (!coalesce) {
      this.past.push(this.present);
      if (this.past.length > LIMIT) this.past.shift();
    }
    this.present = next;
    this.future = [];
    this.lastKey = key;
    this.lastAt = now;
  }
  seal(): void {
    this.lastKey = null;
  }
  canUndo(): boolean {
    return this.past.length > 0;
  }
  canRedo(): boolean {
    return this.future.length > 0;
  }
  undo(): Snapshot | null {
    const previous = this.past.pop();
    if (!previous) return null;
    this.future.push(this.present);
    this.present = previous;
    this.lastKey = null;
    return { blocks: cloneBlocks(previous.blocks), caret: previous.caret };
  }
  redo(): Snapshot | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(this.present);
    this.present = next;
    this.lastKey = null;
    return { blocks: cloneBlocks(next.blocks), caret: next.caret };
  }
  reset(initial: Snapshot): void {
    this.past = [];
    this.future = [];
    this.present = { blocks: cloneBlocks(initial.blocks), caret: initial.caret };
    this.lastKey = null;
  }
}
