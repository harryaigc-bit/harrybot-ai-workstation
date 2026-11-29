import type {
  TerrainCommand,
  TerrainEditReceipt,
  TerrainPatch,
  TerrainReader,
  TerrainSessionToken,
  TerrainSnapshot,
  TerrainV2Result,
  WorldMapScene,
  WorldMapSaveRequest,
  SceneAsset,
} from '@hairuibo/shared-types';
import {
  AsyncPagedTerrain,
  emptyDirtySet,
  planTerrainCommand,
  validateTerrainSnapshot,
  terrainAffectsLockedScene,
  validateScene,
} from '@hairuibo/world-map-core';
import type { PagedSaveHost } from './paged-session';
import type { SessionHistoryEntry } from './session-history';
import { fullInvalidation, historyCost, sameScope, shareHistorySnapshot } from './session-history';
import { validateWorldSessionTransfer, type WorldSessionTransfer } from './session-transfer';
import { encodeUnifiedRecovery, decodeUnifiedRecovery } from './unified-metadata';
import { OperationMetrics } from './operation-metrics';
import { sameUnifiedContent } from './unified-content';
import { UnifiedDirtyTracker } from './unified-dirty';
import { planPagedBrush } from './paged-brush-plan';
import type { BrushSettings, MapPoint } from './terrain-brush';
import type { RecoveryResourceContext } from './unified-resources';

export class UnifiedWorldSession {
  readonly metrics = new OperationMetrics();
  readonly terrain: TerrainReader;
  private sceneValue: WorldMapScene | undefined;
  private readonly undoStack: SessionHistoryEntry[] = [];
  private readonly redoStack: SessionHistoryEntry[] = [];
  private saved: TerrainSnapshot | null = null;
  private head = 0;
  private dirty = true;
  private busy = false;
  private closed = false;
  private managedRevision: number;
  private sessionId: string;
  private invalidation = emptyDirtySet();
  private pendingSave: WorldMapSaveRequest | null = null;
  private differences: UnifiedDirtyTracker | null = null;
  private recoveryWarning: string | null = null;
  private readonly pinnedAssets = new Map<string, SceneAsset>();
  constructor(
    private readonly document: AsyncPagedTerrain,
    private readonly host: PagedSaveHost,
    options: {
      sessionId?: string;
      scene?: WorldMapScene;
      saved?: TerrainSnapshot;
      savedRevision?: number;
      transfer?: WorldSessionTransfer;
      recoveryResources?: RecoveryResourceContext;
    } = {},
  ) {
    this.recoveryResources = options.recoveryResources;
    this.sessionId = options.sessionId ?? crypto.randomUUID();
    const scene = validateScene(options.scene);
    if (!scene.ok) throw new Error(scene.error.message);
    this.sceneValue = options.scene ? scene.value : undefined;
    this.saved = options.saved ? structuredClone(options.saved) : null;
    this.head = options.savedRevision ?? 0;
    if (
      !/^[0-9a-f-]{36}$/i.test(this.sessionId) ||
      !Number.isSafeInteger(this.head) ||
      this.head < 0
    )
      throw new Error('INVALID_UNIFIED_SESSION');
    this.managedRevision = document.describe().draftRevision;
    if (options.transfer) {
      const checked = validateWorldSessionTransfer(options.transfer);
      if (!checked.ok) throw new Error(checked.error.message);
      const t = checked.value,
        d = document.describe();
      if (
        t.sessionEpoch !== document.scope().sessionEpoch ||
        t.currentDraftRevision !== d.draftRevision ||
        t.current.terrain.identity.projectId !== d.identity.projectId ||
        t.current.terrain.identity.worldMapId !== d.identity.worldMapId ||
        t.current.terrain.identity.documentId !== d.identity.documentId
      )
        throw new Error('PROMOTION_SCOPE_MISMATCH');
      this.sessionId = t.sessionId;
      this.sceneValue = t.current.scene;
      this.saved = t.saved;
      this.head = t.savedRevision;
      this.dirty = t.dirty;
      this.undoStack.push(...t.undo);
      this.redoStack.push(...t.redo);
      this.invalidation = t.invalidation;
      this.differences = new UnifiedDirtyTracker(t.saved, t.current);
    }
    this.terrain = Object.freeze({
      describe: () => document.describe(),
      readSample: (x: number, y: number) => document.readSample(x, y),
    });
    for (const snapshot of [
      this.saved,
      ...[...this.undoStack, ...this.redoStack].flatMap((e) =>
        'before' in e ? [e.before, e.after] : [],
      ),
    ])
      if (snapshot?.scene) this.checkAssets(snapshot.scene, true);
    this.checkAssets(this.sceneValue, true);
  }
  static async recover(
    document: AsyncPagedTerrain,
    host: PagedSaveHost,
    recoveryResources?: RecoveryResourceContext,
  ): Promise<UnifiedWorldSession> {
    const data = await decodeUnifiedRecovery(document.extension(), recoveryResources);
    const session = new UnifiedWorldSession(document, host, { ...data, recoveryResources });
    if (data.pendingSave) {
      await host.connect(session.token());
      const revisions = (await host.request({
        kind: 'LIST',
        sessionEpoch: session.token().sessionEpoch,
      })) as { operationId: string; revision: number }[];
      if (!Array.isArray(revisions)) throw new Error('INVALID_RECOVERY_HISTORY');
      const pending = data.pendingSave;
      const published = revisions.find((r) => r.operationId === pending.operationId);
      const snapshot = await session.snapshot();
      if (published) {
        const saved = await session.loadSaved(published.revision);
        if (!sameUnifiedContent(saved, snapshot)) throw new Error('RECOVERY_SAVE_CONTENT_MISMATCH');
        session.head = published.revision;
        session.saved = saved;
        session.differences = new UnifiedDirtyTracker(saved, snapshot);
        session.dirty = false;
      } else
        session.pendingSave = {
          ...data.pendingSave,
          sessionEpoch: session.token().sessionEpoch,
          snapshot,
        };
    }
    return session;
  }
  token(): TerrainSessionToken {
    const d = this.document.describe();
    return {
      schemaVersion: d.schemaVersion,
      ...d.identity,
      sessionId: this.sessionId,
      sessionEpoch: this.document.scope().sessionEpoch,
      expectedRevision: d.draftRevision,
    };
  }
  /** Internal workbench ownership only; never exposed in the window inspection API. */
  authorityForWorkbench(): AsyncPagedTerrain {
    return this.document;
  }
  state() {
    return {
      token: this.token(),
      dirty: this.dirty || this.managedRevision !== this.document.describe().draftRevision,
      busy: this.busy,
      closed: this.closed,
      savedRevision: this.head,
      retryPending: this.pendingSave !== null,
      recoveryWarning: this.recoveryWarning,
      undoDepth: this.undoStack.length,
      redoDepth: this.redoStack.length,
      invalidation: structuredClone(this.invalidation),
      undoRecovery: 'SESSION_LOCAL' as const,
      ...this.document.stats(),
    };
  }
  scene(): WorldMapScene | undefined {
    return structuredClone(this.sceneValue);
  }
  private checkAssets(scene: WorldMapScene | undefined, pin = false): void {
    for (const asset of scene?.assets ?? []) {
      const old = this.pinnedAssets.get(asset.versionId);
      if (
        old &&
        (old.format !== asset.format ||
          old.bytes.length !== asset.bytes.length ||
          old.bytes.some((v, i) => v !== asset.bytes[i]))
      )
        throw new Error('ASSET_VERSION_CONFLICT');
    }
    if (pin) for (const asset of scene?.assets ?? []) this.pinnedAssets.set(asset.versionId, asset);
  }
  private check(token: TerrainSessionToken, signal?: AbortSignal): void {
    if (this.closed) throw new Error('SESSION_CLOSED');
    if (signal?.aborted) throw new Error('UNIFIED_ABORTED');
    const own = this.token();
    if (this.managedRevision !== own.expectedRevision)
      throw new Error('UNMANAGED_DOCUMENT_MUTATION');
    if (
      String(token.schemaVersion) !== own.schemaVersion ||
      token.projectId !== own.projectId ||
      token.worldMapId !== own.worldMapId ||
      token.documentId !== own.documentId ||
      token.sessionId !== own.sessionId ||
      token.sessionEpoch !== own.sessionEpoch
    )
      throw new Error('SCOPE_MISMATCH');
    if (token.expectedRevision !== own.expectedRevision) throw new Error('REVISION_CONFLICT');
  }
  private async exclusive<T>(
    token: TerrainSessionToken,
    signal: AbortSignal | undefined,
    fn: () => Promise<T>,
  ): Promise<T> {
    if (this.busy) throw new Error('SESSION_BUSY');
    this.check(token, signal);
    this.busy = true;
    try {
      return await fn();
    } finally {
      this.busy = false;
    }
  }
  private readonly recoveryResources: RecoveryResourceContext | undefined;
  private extension(
    scene: WorldMapScene | undefined,
    head = this.head,
  ): Promise<Record<string, unknown>> {
    return encodeUnifiedRecovery(
      {
        version: 1,
        sessionId: this.sessionId,
        savedRevision: head,
        scene,
        ...(this.pendingSave
          ? {
              pendingSave: {
                operationId: this.pendingSave.operationId,
                expectedHead: this.pendingSave.expectedHead,
              },
            }
          : {}),
      },
      this.recoveryResources,
    );
  }
  async snapshot(signal?: AbortSignal): Promise<TerrainSnapshot> {
    const token = this.token();
    this.check(token, signal);
    const snapshot = await this.metrics.runAsync('pageSnapshot', () =>
      this.document.snapshotAsync(signal),
    );
    this.check(token, signal);
    return { ...snapshot, ...(this.sceneValue ? { scene: this.scene() } : {}) };
  }
  async flush(signal?: AbortSignal): Promise<void> {
    const token = this.token();
    return this.exclusive(token, signal, async () => {
      const extension = await this.extension(this.sceneValue);
      this.check(token, signal);
      await this.document.publishExtension(
        extension,
        token.expectedRevision,
        token.expectedRevision,
        signal,
      );
    });
  }
  private budget(entry: SessionHistoryEntry): void {
    const cost = historyCost([...this.undoStack, ...this.redoStack, entry]);
    if (cost.samples > 65536 || cost.bytes > 64 * 1024 * 1024)
      throw new Error('UNIFIED_HISTORY_BUDGET');
  }
  private receipt(patch: TerrainPatch, snapshot?: TerrainSnapshot): TerrainEditReceipt {
    return {
      draftRevision: this.token().expectedRevision,
      patch,
      dirty: snapshot ? fullInvalidation(snapshot) : this.invalidation,
    };
  }
  async apply(
    token: TerrainSessionToken,
    command: TerrainCommand,
    signal?: AbortSignal,
  ): Promise<TerrainV2Result<TerrainEditReceipt>> {
    return this.exclusive(token, signal, async () => {
      if (this.pendingSave) throw new Error('SAVE_RETRY_REQUIRED');
      if (!Array.isArray(command.samples) || command.samples.length > 16384)
        throw new Error('COMMAND_BUDGET');
      await this.metrics.runAsync('pageLoadWait', () =>
        this.document.ensureSamples(command.samples, signal),
      );
      this.check(token, signal);
      const patch = this.metrics.run('terrainPlanning', () =>
        planTerrainCommand(this.terrain, command),
      );
      if (!patch.ok) return patch;
      return this.commitPatch(token, patch.value);
    });
  }
  private commitPatch(
    token: TerrainSessionToken,
    patch: TerrainPatch,
  ): TerrainV2Result<TerrainEditReceipt> {
    this.budget(patch);
    if (
      this.sceneValue?.layers.some((l) => l.category === 'TERRAIN' && l.locked) ||
      (this.sceneValue && terrainAffectsLockedScene(this.sceneValue, patch, this.terrain))
    )
      throw new Error('LOCKED_TERRAIN_ATTACHMENT');
    const applied = this.metrics.run('terrainMutation', () =>
      this.document.applyPatch(patch, token.expectedRevision),
    );
    if (applied.ok && applied.value.patch.changes.length) {
      this.managedRevision = applied.value.draftRevision;
      this.differences?.update(applied.value.patch, this.terrain);
      this.dirty = this.differences?.dirty ?? true;
      this.undoStack.push(structuredClone(applied.value.patch));
      this.redoStack.length = 0;
      this.invalidation = structuredClone(applied.value.dirty);
    }
    return applied;
  }
  async brush(
    token: TerrainSessionToken,
    path: readonly MapPoint[],
    settings: BrushSettings,
    signal?: AbortSignal,
  ) {
    return this.exclusive(token, signal, async () => {
      if (this.pendingSave) throw new Error('SAVE_RETRY_REQUIRED');
      const patch = await this.metrics.runAsync('brushPagesAndPlanning', () =>
        planPagedBrush(this.document, token, path, settings, signal),
      );
      if (!patch.ok) return patch;
      await this.document.ensureSamples(patch.value.changes, signal);
      this.check(token, signal);
      return this.commitPatch(token, patch.value);
    });
  }
  async restore(
    token: TerrainSessionToken,
    input: TerrainSnapshot,
    signal?: AbortSignal,
  ): Promise<TerrainV2Result<TerrainEditReceipt>> {
    return this.exclusive(token, signal, async () => {
      if (this.pendingSave) throw new Error('SAVE_RETRY_REQUIRED');
      const checked = validateTerrainSnapshot(input);
      if (!checked.ok) return checked;
      this.checkAssets(checked.value.scene);
      const captured = await this.snapshot(signal);
      this.check(token, signal);
      const previous = [...this.undoStack].reverse().find((e) => 'after' in e);
      const before = shareHistorySnapshot(
        captured,
        previous && 'after' in previous ? previous.after : undefined,
      );
      if (!sameScope(before, checked.value)) throw new Error('SCOPE_MISMATCH');
      const after = shareHistorySnapshot(checked.value, before),
        entry = { before, after };
      this.budget(entry);
      const extension = await this.extension(after.scene);
      this.check(token, signal);
      await this.metrics.runAsync('atomicPublication', () =>
        this.document.publishSnapshot(after, token.expectedRevision + 1, extension, signal),
      );
      this.sceneValue = after.scene;
      this.managedRevision = token.expectedRevision + 1;
      this.checkAssets(after.scene, true);
      this.undoStack.push(entry);
      this.redoStack.length = 0;
      this.dirty = true;
      this.invalidation = fullInvalidation(after);
      this.differences = this.saved ? new UnifiedDirtyTracker(this.saved, after) : null;
      this.dirty = this.differences?.dirty ?? true;
      return {
        ok: true,
        value: structuredClone(
          this.receipt(
            { schemaVersion: token.schemaVersion, identity: after.terrain.identity, changes: [] },
            after,
          ),
        ),
      };
    });
  }
  async history(
    undo: boolean,
    signal?: AbortSignal,
  ): Promise<TerrainV2Result<TerrainEditReceipt | null>> {
    const token = this.token();
    return this.exclusive(token, signal, async () => {
      if (this.pendingSave) throw new Error('SAVE_RETRY_REQUIRED');
      const source = undo ? this.undoStack : this.redoStack,
        dest = undo ? this.redoStack : this.undoStack;
      const entry = source.at(-1);
      if (!entry) return { ok: true, value: null };
      let receipt: TerrainEditReceipt;
      if ('changes' in entry) {
        await this.document.ensureSamples(entry.changes, signal);
        this.check(token, signal);
        const result = this.document.applyPatch(
          entry,
          token.expectedRevision,
          undo ? 'BACKWARD' : 'FORWARD',
        );
        if (!result.ok) return result;
        receipt = result.value;
        this.managedRevision = receipt.draftRevision;
      } else {
        const snapshot = undo ? entry.before : entry.after,
          extension = await this.extension(snapshot.scene);
        this.check(token, signal);
        await this.document.publishSnapshot(
          snapshot,
          token.expectedRevision + 1,
          extension,
          signal,
        );
        this.managedRevision = token.expectedRevision + 1;
        this.sceneValue = structuredClone(snapshot.scene);
        receipt = this.receipt(
          { schemaVersion: token.schemaVersion, identity: snapshot.terrain.identity, changes: [] },
          snapshot,
        );
      }
      source.pop();
      dest.push(entry);
      this.invalidation = structuredClone(receipt.dirty);
      if ('changes' in entry) this.differences?.update(entry, this.terrain);
      else
        this.differences = this.saved
          ? new UnifiedDirtyTracker(this.saved, undo ? entry.before : entry.after)
          : null;
      this.dirty = this.differences?.dirty ?? true;
      return { ok: true, value: structuredClone(receipt) };
    });
  }
  async save(signal?: AbortSignal): Promise<number> {
    const token = this.token();
    return this.exclusive(token, signal, async () => {
      const snapshot = this.pendingSave?.snapshot ?? (await this.snapshot(signal));
      this.check(token, signal);
      this.pendingSave ??= {
        operationId: crypto.randomUUID(),
        expectedHead: this.head,
        sessionEpoch: token.sessionEpoch,
        snapshot,
      };
      await this.host.connect(token);
      this.check(token, signal);
      // Persist the idempotency journal BEFORE calling immutable Save. A lost
      // acknowledgement/process crash can then reconcile this exact operation.
      await this.document.publishExtension(
        await this.extension(this.sceneValue),
        token.expectedRevision,
        token.expectedRevision,
        signal,
      );
      const ack = (await this.metrics.runAsync('manualSave', () =>
        this.host.request({
          kind: 'SAVE',
          sessionEpoch: token.sessionEpoch,
          request: this.pendingSave,
        }),
      )) as { revision: number; operationId: string; contentHash: string };
      this.check(token);
      if (
        !Number.isSafeInteger(ack.revision) ||
        ack.revision !== this.head + 1 ||
        ack.operationId !== this.pendingSave.operationId ||
        !/^[0-9a-f]{64}$/.test(ack.contentHash)
      )
        throw new Error('INVALID_SAVE_ACK');
      // Explicit Save is already durable even if temporary recovery metadata later fails.
      this.head = ack.revision;
      this.saved = snapshot;
      this.dirty = false;
      this.pendingSave = null;
      this.differences = new UnifiedDirtyTracker(snapshot, snapshot);
      try {
        await this.document.publishExtension(
          await this.extension(this.sceneValue),
          token.expectedRevision,
        );
        this.recoveryWarning = null;
      } catch (error) {
        this.recoveryWarning = `Save is durable; recovery journal acknowledgement pending: ${String(error)}`;
      }
      return this.head;
    });
  }
  async loadSaved(revision?: number): Promise<TerrainSnapshot> {
    const token = this.token();
    await this.host.connect(token);
    this.check(token);
    const snapshot = (await this.host.request({
      kind: 'LOAD',
      sessionEpoch: token.sessionEpoch,
      ...(revision === undefined ? {} : { revision }),
    })) as TerrainSnapshot;
    this.check(token);
    const checked = validateTerrainSnapshot(snapshot);
    if (!checked.ok || !sameScope(await this.snapshot(), snapshot))
      throw new Error('INVALID_SAVED_WORLD');
    this.checkAssets(checked.value.scene, true);
    return checked.value;
  }
  async matchesSaved(): Promise<boolean> {
    return this.saved !== null && sameUnifiedContent(this.saved, await this.snapshot());
  }
  async close(discard = false): Promise<void> {
    if (this.busy) throw new Error('SESSION_BUSY');
    if (!discard) await this.flush();
    this.closed = true;
    this.document.close(discard);
    this.undoStack.length = this.redoStack.length = 0;
  }
  /** Teardown revokes pending operations immediately; temporary/saved resources remain retained. */
  dispose(): void {
    this.closed = true;
    this.document.close(true);
    this.undoStack.length = this.redoStack.length = 0;
  }
}
