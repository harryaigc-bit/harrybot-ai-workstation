import type {
  ScriptBlockDto,
  ScriptBlockTypeDto,
  ScriptDocumentFullResponse,
} from '@hairuibo/ipc-contracts';
import { scenesOf } from './sheet-model';
import { isShotDirection } from '../../../shared/screenplay-shot';
import type { SheetBlock } from './sheet-model';
import { engineTypeOf } from './script-kinds';
export interface SavedBlock {
  readonly id: string;
  readonly index: number;
  readonly type: ScriptBlockTypeDto;
  readonly text: string;
  readonly sceneId: string | null;
  readonly attrsJson: string | null;
}
export function savedOf(block: ScriptBlockDto): SavedBlock {
  return {
    id: block.id,
    index: block.index,
    type: block.type,
    text: block.text,
    sceneId: block.sceneId,
    attrsJson: block.attrsJson,
  };
}
function parseAttrs(json: string | null): Record<string, unknown> {
  if (!json) return {};
  try {
    const value: unknown = JSON.parse(json);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...value } : {};
  } catch {
    return {};
  }
}
export function attrsFor(block: SheetBlock): string | null {
  const attrs = parseAttrs(block.attrsJson);
  if (block.kind === 'action' && isShotDirection(block.text)) attrs['manualAction'] = true;
  else delete attrs['manualAction'];
  if (block.kind === 'heading' && block.sceneId) attrs['sceneId'] = block.sceneId;
  else delete attrs['sceneId'];
  return Object.keys(attrs).length === 0 ? null : JSON.stringify(attrs);
}
export interface PlannedUpdate {
  readonly id: string;
  readonly fields: {
    readonly type?: ScriptBlockTypeDto;
    readonly text?: string;
    readonly sceneId?: string | null;
    readonly attrsJson?: string | null;
  };
}
export interface PlannedAdd {
  readonly uid: string;
  readonly index: number;
  readonly type: ScriptBlockTypeDto;
  readonly text: string;
  readonly sceneId: string | null;
  readonly attrsJson: string | null;
}
export interface SyncPlan {
  readonly removes: readonly string[];
  readonly updates: readonly PlannedUpdate[];
  readonly adds: readonly PlannedAdd[];
}
export function planSync(
  saved: ReadonlyMap<string, SavedBlock>,
  blocks: readonly SheetBlock[],
): SyncPlan {
  const scenes = scenesOf(blocks);
  const keep = new Set<string>();
  const updates: PlannedUpdate[] = [];
  const adds: PlannedAdd[] = [];
  blocks.forEach((block, index) => {
    const type = engineTypeOf(block.kind);
    const sceneId = scenes[index] ?? null;
    const attrsJson = attrsFor(block);
    const known = block.id === null ? undefined : saved.get(block.id);
    if (!known) {
      adds.push({ uid: block.uid, index, type, text: block.text, sceneId, attrsJson });
      return;
    }
    keep.add(known.id);
    const fields: { -readonly [K in keyof PlannedUpdate['fields']]: PlannedUpdate['fields'][K] } =
      {};
    if (known.type !== type) fields.type = type;
    if (known.text !== block.text) fields.text = block.text;
    if (known.sceneId !== sceneId) fields.sceneId = sceneId;
    if (known.attrsJson !== attrsJson) fields.attrsJson = attrsJson;
    if (Object.keys(fields).length > 0) updates.push({ id: known.id, fields });
  });
  const removes = [...saved.keys()].filter((id) => !keep.has(id));
  return { removes, updates, adds };
}
export interface ScriptWriteApi {
  readonly addScriptBlock: (
    request: Parameters<Window['hairuiboAPI']['addScriptBlock']>[0],
  ) => Promise<ScriptBlockDto>;
  readonly updateScriptBlock: (
    request: Parameters<Window['hairuiboAPI']['updateScriptBlock']>[0],
  ) => Promise<ScriptBlockDto>;
  readonly removeScriptBlock: (
    request: Parameters<Window['hairuiboAPI']['removeScriptBlock']>[0],
  ) => Promise<unknown>;
  readonly reorderScriptBlocks: (
    request: Parameters<Window['hairuiboAPI']['reorderScriptBlocks']>[0],
  ) => Promise<{ readonly blocks: readonly ScriptBlockDto[] }>;
}
export type SyncState = 'idle' | 'dirty' | 'saving' | 'failed';
export interface SheetSyncDeps {
  readonly projectId: string;
  readonly api: ScriptWriteApi;
  readonly getBlocks: () => SheetBlock[];
  readonly ensureDocument: () => Promise<string>;
  readonly onState: (state: SyncState, error: unknown) => void;
  readonly knownScenes?: () => ReadonlySet<string> | null;
  readonly track?: <T>(operation: Promise<T>) => Promise<T>;
  readonly delayMilliseconds?: number;
}
const DEFAULT_DELAY_MILLISECONDS = 600;
export class SheetSync {
  private saved = new Map<string, SavedBlock>();
  private timer: number | null = null;
  private running: Promise<void> | null = null;
  private dirty = false;
  private disposed = false;
  private externalConflict = false;
  pauseForExternalChange(): void {
    this.externalConflict = true;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }
  constructor(private readonly deps: SheetSyncDeps) {}
  adopt(blocks: readonly ScriptBlockDto[]): void {
    this.saved = new Map(blocks.map((block) => [block.id, savedOf(block)]));
  }
  adoptDocument(full: ScriptDocumentFullResponse): void {
    this.adopt(full.blocks);
  }
  markDirty(): void {
    this.dirty = true;
    this.deps.onState('dirty', null);
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.flush().catch(() => undefined);
    }, this.deps.delayMilliseconds ?? DEFAULT_DELAY_MILLISECONDS);
  }
  flush(): Promise<void> {
    if (this.externalConflict)
      return Promise.reject(
        new Error(
          '剧本已有智能体保存的新版，当前手工内容未覆盖它。请先保留手工内容，再重新打开剧本。',
        ),
      );
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    const run = async (): Promise<void> => {
      while (this.dirty && !this.disposed) {
        this.dirty = false;
        this.deps.onState('saving', null);
        try {
          await this.pass();
        } catch (error) {
          this.dirty = true;
          this.deps.onState('failed', error);
          throw error;
        }
      }
      if (!this.disposed) this.deps.onState('idle', null);
    };
    const chained = (this.running ?? Promise.resolve()).then(run, run);
    const pending = chained
      .catch(() => undefined)
      .finally(() => {
        if (this.running === pending) this.running = null;
      });
    this.running = pending;
    return chained;
  }
  hasPending(): boolean {
    return this.dirty || this.running !== null;
  }
  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }
  private track<T>(operation: Promise<T>): Promise<T> {
    return this.deps.track ? this.deps.track(operation) : operation;
  }
  private assertWritable(): void {
    if (this.externalConflict) throw new Error('剧本内容已改变，自动保存已停止。');
  }
  private async pass(): Promise<void> {
    this.assertWritable();
    const { api, projectId } = this.deps;
    const live = this.deps.getBlocks();
    if (live.length === 0) return;
    const documentId = await this.deps.ensureDocument();
    const known = this.deps.knownScenes?.() ?? null;
    const snapshot = live.map((block) => ({
      ...block,
      sceneId: block.sceneId && known && !known.has(block.sceneId) ? null : block.sceneId,
    }));
    const plan = planSync(this.saved, snapshot);
    for (const id of plan.removes) {
      this.assertWritable();
      await this.track(api.removeScriptBlock({ projectId, blockId: id }));
      this.saved.delete(id);
    }
    for (const update of plan.updates) {
      this.assertWritable();
      const written = await this.track(
        api.updateScriptBlock({ projectId, blockId: update.id, ...update.fields }),
      );
      this.saved.set(written.id, savedOf(written));
    }
    for (const add of plan.adds) {
      this.assertWritable();
      const written = await this.track(
        api.addScriptBlock({
          projectId,
          documentId,
          index: add.index,
          type: add.type,
          text: add.text,
          ...(add.sceneId ? { sceneId: add.sceneId } : {}),
          ...(add.attrsJson ? { attrsJson: add.attrsJson } : {}),
        }),
      );
      this.saved.set(written.id, savedOf(written));
      const target = this.deps.getBlocks().find((block) => block.uid === add.uid);
      if (target) target.id = written.id;
      // The block was removed or replaced while it was being written: the next pass removes it.
      else this.dirty = true;
      const copy = snapshot.find((block) => block.uid === add.uid);
      if (copy) copy.id = written.id;
    }
    this.assertWritable();
    const ids = snapshot.map((block) => block.id);
    const inOrder = ids.every(
      (id, position) => id !== null && this.saved.get(id)?.index === position,
    );
    if (!inOrder && ids.every((id): id is string => id !== null)) {
      const reordered = await this.track(
        api.reorderScriptBlocks({ projectId, documentId, orderedBlockIds: ids }),
      );
      this.assertWritable();
      for (const block of reordered.blocks) this.saved.set(block.id, savedOf(block));
    }
  }
}
