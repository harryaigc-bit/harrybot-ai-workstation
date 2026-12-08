import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  MapEditAutosaveState,
  MapEditKind,
  MapEditPreview,
  MapEditScope,
  MapEditSessionState,
} from '@hairuibo/shared-types';
export const MAP_EDIT_DEFAULT_MAX_UNDO_DEPTH = 100;
export interface MapEditCommand<TResult = unknown> {
  readonly kind: MapEditKind;
  readonly label: string;
  readonly scope: MapEditScope;
  execute(): TResult;
  undo(): void;
  redo(): void;
}
export interface MapEditSessionOptions {
  readonly maxUndoDepth?: number;
  readonly now?: () => number;
}
type Listener = (state: MapEditSessionState) => void;
interface StackEntry {
  readonly command: MapEditCommand;
}
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function wrap(
  error: unknown,
  code:
    | typeof WORLD_MAP_ERROR_CODES.MAP_EDIT_COMMIT_FAILED
    | typeof WORLD_MAP_ERROR_CODES.MAP_EDIT_UNDO_FAILED
    | typeof WORLD_MAP_ERROR_CODES.MAP_EDIT_REDO_FAILED,
  label: string,
): HairuiboError {
  if (error instanceof HairuiboError) return error;
  return new HairuiboError(code, `${label} failed: ${describeError(error)}`, { label });
}
export class MapEditSession {
  readonly scope: MapEditScope;
  private readonly maxUndoDepth: number;
  private readonly now: () => number;
  private undoStack: StackEntry[] = [];
  private redoStack: StackEntry[] = [];
  private preview: MapEditPreview | null = null;
  private droppedUndoCount = 0;
  private autosave: MapEditAutosaveState = {
    status: 'IDLE',
    lastSavedAt: null,
    lastError: null,
    revision: 0,
  };
  private busy = false;
  private readonly listeners = new Set<Listener>();
  constructor(scope: MapEditScope, options: MapEditSessionOptions = {}) {
    if (!scope.projectId || !scope.worldMapId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_EDIT_SCOPE_MISMATCH,
        'A map edit session needs a projectId and a worldMapId',
        { scope },
      );
    }
    const depth = options.maxUndoDepth ?? MAP_EDIT_DEFAULT_MAX_UNDO_DEPTH;
    if (!Number.isInteger(depth) || depth < 1) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_EDIT_COMMAND_INVALID,
        'maxUndoDepth must be a positive integer',
        { maxUndoDepth: depth },
      );
    }
    this.scope = { projectId: scope.projectId, worldMapId: scope.worldMapId };
    this.maxUndoDepth = depth;
    this.now = options.now ?? Date.now;
  }
  state(): MapEditSessionState {
    const topUndo = this.undoStack[this.undoStack.length - 1];
    const topRedo = this.redoStack[this.redoStack.length - 1];
    return {
      scope: this.scope,
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      undoDepth: this.undoStack.length,
      redoDepth: this.redoStack.length,
      nextUndoLabel: topUndo ? topUndo.command.label : null,
      nextRedoLabel: topRedo ? topRedo.command.label : null,
      droppedUndoCount: this.droppedUndoCount,
      preview: this.preview,
      autosave: this.autosave,
    };
  }
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private emit(): void {
    if (this.listeners.size === 0) return;
    const snapshot = this.state();
    for (const l of this.listeners) l(snapshot);
  }
  private markSaving(): void {
    this.autosave = { ...this.autosave, status: 'SAVING' };
    this.emit();
  }
  private markSaved(): void {
    this.autosave = {
      status: 'SAVED',
      lastSavedAt: new Date(this.now()).toISOString(),
      lastError: null,
      revision: this.autosave.revision + 1,
    };
  }
  private markFailed(error: unknown): void {
    this.autosave = { ...this.autosave, status: 'FAILED', lastError: describeError(error) };
  }
  beginPreview(preview: MapEditPreview): void {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!preview.kind) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_EDIT_PREVIEW_INVALID,
        'A preview needs a kind',
        { preview },
      );
    }
    this.preview = { kind: preview.kind, targetId: preview.targetId, payload: preview.payload };
    this.emit();
  }
  updatePreview(payload: unknown): void {
    if (this.preview === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_EDIT_PREVIEW_INVALID,
        'No active preview to update',
        {},
      );
    }
    this.preview = { ...this.preview, payload };
    this.emit();
  }
  cancelPreview(): void {
    if (this.preview === null) return;
    this.preview = null;
    this.emit();
  }
  private guardBusy(label: string): void {
    if (this.busy) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_EDIT_COMMAND_INVALID,
        `Cannot ${label} while another edit is in progress`,
        {},
      );
    }
  }
  commit<T>(command: MapEditCommand<T>): T {
    /* eslint-disable @typescript-eslint/no-unnecessary-condition */
    if (
      typeof command?.execute !== 'function' ||
      typeof command.undo !== 'function' ||
      typeof command.redo !== 'function' ||
      !command.label
    ) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_EDIT_COMMAND_INVALID,
        'A command needs execute/undo/redo functions and a label',
        {},
      );
    }
    if (
      command.scope?.projectId !== this.scope.projectId ||
      command.scope?.worldMapId !== this.scope.worldMapId
    ) {
      /* eslint-enable @typescript-eslint/no-unnecessary-condition */
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_EDIT_SCOPE_MISMATCH,
        `Command "${command.label}" belongs to another project/map than this session`,
        { sessionScope: this.scope, commandScope: command.scope },
      );
    }
    this.guardBusy('commit');
    this.busy = true;
    this.markSaving();
    let result: T;
    try {
      result = command.execute();
    } catch (error) {
      this.markFailed(error);
      this.emit();
      throw wrap(error, WORLD_MAP_ERROR_CODES.MAP_EDIT_COMMIT_FAILED, command.label);
    } finally {
      this.busy = false;
    }
    this.undoStack.push({ command });
    if (this.undoStack.length > this.maxUndoDepth) {
      this.undoStack.shift();
      this.droppedUndoCount += 1;
    }
    this.redoStack = [];
    this.preview = null;
    this.markSaved();
    this.emit();
    return result;
  }
  undo(): boolean {
    const entry = this.undoStack[this.undoStack.length - 1];
    if (entry === undefined) return false;
    this.guardBusy('undo');
    this.busy = true;
    this.markSaving();
    try {
      entry.command.undo();
    } catch (error) {
      this.markFailed(error);
      this.emit();
      throw wrap(error, WORLD_MAP_ERROR_CODES.MAP_EDIT_UNDO_FAILED, entry.command.label);
    } finally {
      this.busy = false;
    }
    this.undoStack.pop();
    this.redoStack.push(entry);
    this.markSaved();
    this.emit();
    return true;
  }
  redo(): boolean {
    const entry = this.redoStack[this.redoStack.length - 1];
    if (entry === undefined) return false;
    this.guardBusy('redo');
    this.busy = true;
    this.markSaving();
    try {
      entry.command.redo();
    } catch (error) {
      this.markFailed(error);
      this.emit();
      throw wrap(error, WORLD_MAP_ERROR_CODES.MAP_EDIT_REDO_FAILED, entry.command.label);
    } finally {
      this.busy = false;
    }
    this.redoStack.pop();
    this.undoStack.push(entry);
    this.markSaved();
    this.emit();
    return true;
  }
  reset(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.preview = null;
    this.droppedUndoCount = 0;
    this.autosave = { status: 'IDLE', lastSavedAt: null, lastError: null, revision: 0 };
    this.emit();
  }
}
export class MapEditSessionRegistry {
  private readonly sessions = new Map<string, MapEditSession>();
  private readonly options: MapEditSessionOptions;
  constructor(options: MapEditSessionOptions = {}) {
    this.options = options;
  }
  private key(scope: MapEditScope): string {
    return `${scope.projectId}\u0000${scope.worldMapId}`;
  }
  get(scope: MapEditScope): MapEditSession | null {
    return this.sessions.get(this.key(scope)) ?? null;
  }
  getOrCreate(scope: MapEditScope): MapEditSession {
    const existing = this.get(scope);
    if (existing !== null) return existing;
    const session = new MapEditSession(scope, this.options);
    this.sessions.set(this.key(scope), session);
    return session;
  }
  dispose(scope: MapEditScope): boolean {
    const session = this.get(scope);
    if (session === null) return false;
    session.reset();
    return this.sessions.delete(this.key(scope));
  }
  disposeProject(projectId: string): number {
    let count = 0;
    for (const [key, session] of [...this.sessions]) {
      if (session.scope.projectId === projectId) {
        session.reset();
        this.sessions.delete(key);
        count += 1;
      }
    }
    return count;
  }
  clear(): void {
    for (const session of this.sessions.values()) session.reset();
    this.sessions.clear();
  }
  get size(): number {
    return this.sessions.size;
  }
}
