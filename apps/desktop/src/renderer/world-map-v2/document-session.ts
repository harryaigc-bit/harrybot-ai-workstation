import { checkSessionToken } from './session-validation';
import {
  TERRAIN_V2_LIMITS,
  WORLD_MAP_V2_SCHEMA,
  type TerrainEditReceipt,
  type TerrainPatch,
  type TerrainReader,
  type TerrainSnapshot,
  type TerrainSessionToken,
  type TerrainV2Result,
  type EditableTerrainDocument,
  type WorldMapScene,
} from '@hairuibo/shared-types';
import {
  createBlankTerrain,
  emptyDirtySet,
  mergeDirtySets,
  planTerrainCommand,
  captureTerrain,
  restoreTerrain,
  validateScene,
  validateTerrainSnapshot,
  terrainAffectsLockedScene,
} from '@hairuibo/world-map-core';

import {
  historyCost,
  fullInvalidation,
  shareHistorySnapshot,
  sameScope,
  type SessionHistoryEntry,
  type TerrainSessionState,
} from './session-history';
import { DocumentDirtyTracker } from './document-dirty';
import { OperationMetrics } from './operation-metrics';
import { validateWorldSessionTransfer, type WorldSessionTransfer } from './session-transfer';

/** A new session constructs its own draft; no mutable document reference is exposed. */
export class WorldMapDocumentSession {
  readonly metrics = new OperationMetrics();
  #document: EditableTerrainDocument;
  #saved: TerrainSnapshot;
  #savedRevision = 0;
  #dirty = false;
  readonly #differences: DocumentDirtyTracker;
  #scene: WorldMapScene | undefined;
  readonly #sessionId: string;
  readonly #epoch = crypto.randomUUID();
  readonly #undo: SessionHistoryEntry[] = [];
  readonly #redo: SessionHistoryEntry[] = [];
  #invalidation = emptyDirtySet();
  #closed = false;
  #promoting = false;
  #persistencePending = false;
  readonly terrain: TerrainReader;

  private constructor(document: EditableTerrainDocument, sessionId: string) {
    this.#document = document;
    this.#saved = captureTerrain(document);
    this.#differences = new DocumentDirtyTracker(this.#saved);
    this.#sessionId = sessionId;
    this.terrain = Object.freeze({
      describe: () => this.#document.describe(),
      readSample: (x: number, y: number) => this.#document.readSample(x, y),
    });
  }

  static create(input: unknown, sessionId: string): TerrainV2Result<WorldMapDocumentSession> {
    if (
      typeof sessionId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId)
    )
      return { ok: false, error: { code: 'INVALID_CONTRACT', message: 'Session requires a UUID' } };
    const document = createBlankTerrain(input);
    return document.ok
      ? { ok: true, value: new WorldMapDocumentSession(document.value, sessionId) }
      : document;
  }

  state(): TerrainSessionState {
    const d = this.#document.describe();
    return {
      token: {
        schemaVersion: WORLD_MAP_V2_SCHEMA,
        ...d.identity,
        sessionId: this.#sessionId,
        sessionEpoch: this.#epoch,
        expectedRevision: d.draftRevision,
      },
      dirty: this.#dirty,
      invalidation: structuredClone(this.#invalidation),
      undoDepth: this.#undo.length,
      redoDepth: this.#redo.length,
      closed: this.#closed,
    };
  }

  private check(token: TerrainSessionToken): TerrainV2Result<true> {
    const checked = checkSessionToken(this.state(), token);
    if (!checked.ok) return checked;
    return this.#promoting
      ? { ok: false, error: { code: 'INVALID_COMMAND', message: 'Document promotion is pending' } }
      : checked;
  }

  exportTransfer(token: TerrainSessionToken): TerrainV2Result<WorldSessionTransfer> {
    const checked = checkSessionToken(this.state(), token);
    if (!checked.ok) return checked;
    return validateWorldSessionTransfer({
      current: this.snapshot(),
      saved: this.#saved,
      savedRevision: this.#savedRevision,
      currentDraftRevision: token.expectedRevision,
      undo: this.#undo,
      redo: this.#redo,
      sessionId: this.#sessionId,
      sessionEpoch: this.#epoch,
      invalidation: this.#invalidation,
      dirty: this.#dirty,
    });
  }

  /** Keep the source intact and reject edits until the replacement is ready to publish. */
  beginPromotion(token: TerrainSessionToken): TerrainV2Result<WorldSessionTransfer> {
    const checked = this.check(token);
    if (!checked.ok) return checked;
    if (this.#persistencePending)
      return {
        ok: false,
        error: { code: 'INVALID_COMMAND', message: 'Resolve the pending Save before promotion' },
      };
    const transfer = this.exportTransfer(token);
    if (transfer.ok) this.#promoting = true;
    return transfer;
  }
  persistenceAllowed(): boolean {
    return !this.#closed && !this.#promoting;
  }
  setPersistencePending(pending: boolean): void {
    this.#persistencePending = pending;
  }

  cancelPromotion(token: TerrainSessionToken): TerrainV2Result<true> {
    const checked = checkSessionToken(this.state(), token);
    if (!checked.ok) return checked;
    if (!this.#promoting)
      return { ok: false, error: { code: 'INVALID_COMMAND', message: 'No pending promotion' } };
    this.#promoting = false;
    return checked;
  }

  finishPromotion(token: TerrainSessionToken): TerrainV2Result<true> {
    const checked = this.cancelPromotion(token);
    if (checked.ok) this.dispose();
    return checked;
  }

  apply(token: TerrainSessionToken, command: unknown): TerrainV2Result<TerrainEditReceipt> {
    const checked = this.check(token);
    if (!checked.ok) return checked;
    const planned = this.metrics.run('commandPlanning', () =>
      planTerrainCommand(this.#document, command),
    );
    if (!planned.ok) return planned;
    return this.applyPatch(token, planned.value);
  }

  /** One validated brush gesture is one atomic, reversible patch. */
  applyPatch(token: TerrainSessionToken, patch: TerrainPatch): TerrainV2Result<TerrainEditReceipt> {
    const checked = this.check(token);
    if (!checked.ok) return checked;
    if (this.#scene?.layers.some((l) => l.category === 'TERRAIN' && l.locked))
      return { ok: false, error: { code: 'INVALID_COMMAND', message: 'Terrain layer is locked' } };
    const retained = this.metrics.run('historyBudget', () => historyCost(this.#undo));
    if (retained.samples + patch.changes.length > TERRAIN_V2_LIMITS.maxHistorySamples)
      return {
        ok: false,
        error: {
          code: 'HISTORY_LIMIT',
          message: 'Session history budget exhausted; no samples changed',
        },
      };
    if (this.#scene && terrainAffectsLockedScene(this.#scene, patch, this.terrain))
      return {
        ok: false,
        error: {
          code: 'INVALID_COMMAND',
          message: 'Terrain edit would move a locked scene attachment',
        },
      };
    const result = this.metrics.run('sampleMutationAndPatchValidation', () =>
      this.#document.applyPatch(patch, token.expectedRevision),
    );
    if (!result.ok) return result;
    if (patch.changes.length) {
      this.#undo.push(result.value.patch);
      this.#redo.length = 0;
      this.record(result.value);
    }
    return result;
  }

  undo(token: TerrainSessionToken): TerrainV2Result<TerrainEditReceipt | null> {
    return this.step(token, true);
  }
  redo(token: TerrainSessionToken): TerrainV2Result<TerrainEditReceipt | null> {
    return this.step(token, false);
  }
  private step(
    token: TerrainSessionToken,
    undo: boolean,
  ): TerrainV2Result<TerrainEditReceipt | null> {
    const checked = this.check(token);
    if (!checked.ok) return checked;
    const source = undo ? this.#undo : this.#redo,
      destination = undo ? this.#redo : this.#undo;
    const patch = source.at(-1);
    if (!patch) return { ok: true, value: null };
    const result =
      'changes' in patch
        ? this.#document.applyPatch(patch, token.expectedRevision, undo ? 'BACKWARD' : 'FORWARD')
        : this.replaceSnapshot(undo ? patch.before : patch.after, token.expectedRevision + 1);
    if (!result.ok) return result;
    source.pop();
    destination.push(patch);
    this.record(result.value);
    return result;
  }
  private record(receipt: TerrainEditReceipt): void {
    this.metrics.run('dirtyComparison', () => {
      if (receipt.patch.changes.length) this.#differences.update(receipt.patch, this.#document);
      else this.#differences.reset(this.#saved, this.snapshot());
    });
    this.#dirty = this.#differences.dirty;
    this.#invalidation = mergeDirtySets(this.#invalidation, receipt.dirty);
  }
  snapshot(): TerrainSnapshot {
    return {
      ...captureTerrain(this.#document),
      ...(this.#scene ? { scene: structuredClone(this.#scene) } : {}),
    };
  }
  /** Detached scene metadata without reading or copying terrain pages. */
  scene(): WorldMapScene | undefined {
    return this.#scene ? structuredClone(this.#scene) : undefined;
  }
  savedRevision(): number {
    return this.#savedRevision;
  }
  acknowledgeSave(snapshot: TerrainSnapshot, revision: number): boolean {
    if (
      this.#closed ||
      this.#promoting ||
      revision < this.#savedRevision ||
      !Number.isSafeInteger(revision) ||
      revision < 1
    )
      return false;
    const normalized = validateTerrainSnapshot(snapshot);
    if (!normalized.ok) return false;
    const restored = restoreTerrain(normalized.value);
    if (!restored.ok || !sameScope(this.snapshot(), snapshot)) return false;
    this.#saved = normalized.value;
    this.#savedRevision = revision;
    this.#differences.reset(this.#saved, this.snapshot());
    this.#dirty = this.#differences.dirty;
    return true;
  }
  static reopen(
    snapshot: TerrainSnapshot,
    sessionId: string,
    revision: number,
  ): TerrainV2Result<WorldMapDocumentSession> {
    if (!Number.isSafeInteger(revision) || revision < 1)
      return {
        ok: false,
        error: { code: 'INVALID_CONTRACT', message: 'Reopen requires a positive saved revision' },
      };
    const restored = restoreTerrain(snapshot);
    if (!restored.ok) return restored;
    if (
      typeof sessionId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId)
    )
      return { ok: false, error: { code: 'INVALID_CONTRACT', message: 'Session requires a UUID' } };
    const created = new WorldMapDocumentSession(restored.value, sessionId);
    const scene = validateScene(snapshot.scene);
    if (!scene.ok) return scene;
    created.#scene = snapshot.scene ? scene.value : undefined;
    created.#saved = created.snapshot();
    created.#differences.reset(created.#saved, created.#saved);
    created.#savedRevision = revision;
    return { ok: true, value: created };
  }
  restore(
    token: TerrainSessionToken,
    snapshot: TerrainSnapshot,
  ): TerrainV2Result<TerrainEditReceipt> {
    const checked = this.check(token);
    if (!checked.ok) return checked;
    if (!sameScope(this.snapshot(), snapshot))
      return {
        ok: false,
        error: { code: 'SCOPE_MISMATCH', message: 'Restore belongs to another document' },
      };
    const normalized = validateTerrainSnapshot(snapshot);
    if (!normalized.ok) return normalized;
    const last = [...this.#undo].reverse().find((e) => 'before' in e);
    const before = shareHistorySnapshot(
        this.snapshot(),
        last && 'after' in last ? last.after : undefined,
      ),
      after = shareHistorySnapshot(normalized.value, before);
    if (historyCost([...this.#undo, { before, after }]).bytes > 32 * 1024 * 1024)
      return {
        ok: false,
        error: { code: 'HISTORY_LIMIT', message: 'Snapshot undo budget exceeded' },
      };
    const result = this.replaceSnapshot(after, token.expectedRevision + 1);
    if (result.ok) {
      this.#undo.push({ before, after });
      this.#redo.length = 0;
      this.record(result.value);
    }
    return result;
  }
  private replaceSnapshot(
    snapshot: TerrainSnapshot,
    revision: number,
  ): TerrainV2Result<TerrainEditReceipt> {
    const normalized = validateTerrainSnapshot(snapshot);
    if (!normalized.ok) return normalized;
    const restored = restoreTerrain(normalized.value, revision);
    if (!restored.ok) return restored;
    const before = this.snapshot();
    this.#document = restored.value;
    this.#scene = normalized.value.scene;
    return {
      ok: true,
      value: {
        draftRevision: revision,
        patch: {
          schemaVersion: WORLD_MAP_V2_SCHEMA,
          identity: this.#document.describe().identity,
          changes: [],
        },
        dirty: mergeDirtySets(fullInvalidation(before), fullInvalidation(snapshot)),
      },
    };
  }
  dispose(): void {
    this.#closed = true;
    this.#promoting = false;
    this.#undo.length = 0;
    this.#redo.length = 0;

    this.#invalidation = emptyDirtySet();
  }
}

export type { TerrainSessionState } from './session-history';
