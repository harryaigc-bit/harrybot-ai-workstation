/**
 * The import state of the unified panel (M12 functions): which import runs and at which step, the
 * outcome of the last one, and a short note when the import channel broke. The result is only ever
 * what Main reported: nothing here claims a workflow was loaded.
 */
import type { ComfyOverlayApi } from '@hairuibo/ipc-contracts';
import type {
  ComfyImportKind,
  ComfyImportOutcome,
  ComfyImportProgress,
} from '@hairuibo/workflow-domain';

export interface ImportState {
  readonly run: {
    readonly kind: ComfyImportKind;
    readonly progress: ComfyImportProgress | null;
  } | null;
  readonly result: ComfyImportOutcome | null;
  readonly note: string | null;
}

type ImportApi = Pick<
  ComfyOverlayApi,
  'IMPORT_JSON' | 'IMPORT_PACKAGE' | 'CANCEL_IMPORT' | 'onProgress'
>;

export class ImportController {
  private state: ImportState = { run: null, result: null, note: null };
  private readonly listeners = new Set<() => void>();
  private readonly off: () => void;

  constructor(private readonly api: ImportApi) {
    this.off = api.onProgress((progress) => {
      if (this.state.run) this.update({ run: { ...this.state.run, progress } });
    });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): ImportState => this.state;

  async start(kind: ComfyImportKind): Promise<void> {
    if (this.state.run) return;
    this.update({ run: { kind, progress: null }, result: null, note: null });
    try {
      const outcome =
        kind === 'JSON' ? await this.api.IMPORT_JSON({}) : await this.api.IMPORT_PACKAGE({});
      // Cancelling a pick (nothing opened) leaves no result behind.
      this.update({
        run: null,
        result: outcome.status === 'CANCELLED' && outcome.openedCount === 0 ? null : outcome,
      });
    } catch {
      this.update({ run: null, note: '导入通道中断，请重试。' });
    }
  }

  cancel(): void {
    void this.api.CANCEL_IMPORT({}).catch(() => undefined);
  }

  dismiss(): void {
    this.update({ result: null, note: null });
  }

  dispose(): void {
    this.off();
    this.listeners.clear();
  }

  private update(patch: Partial<ImportState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
}
