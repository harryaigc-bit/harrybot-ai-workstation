import type {
  TerrainCommand,
  TerrainEditReceipt,
  TerrainPatch,
  TerrainSessionToken,
  TerrainSnapshot,
  TerrainV2Result,
  TerrainSampleIndex,
  TerrainReader,
} from '@hairuibo/shared-types';
import { TERRAIN_V2_LIMITS } from '@hairuibo/shared-types';
import { planTerrainCommand } from '@hairuibo/world-map-core';
import type { AsyncPagedTerrain } from '@hairuibo/world-map-core';

export interface PagedSaveHost {
  connect(token: unknown): Promise<boolean>;
  request(input: unknown): Promise<unknown>;
}
export type PagedSessionState = {
  token: TerrainSessionToken;
  dirty: boolean;
  busy: boolean;
  closed: boolean;
  savedRevision: number;
  undoDepth: number;
  redoDepth: number;
} & ReturnType<AsyncPagedTerrain['stats']>;
/** Async command facade over one paged authority; paging flushes never acknowledge Save. */
export class PagedDocumentSession {
  private readonly undoStack: TerrainPatch[] = [];
  private readonly redoStack: TerrainPatch[] = [];
  private readonly baseline = new Map<string, { valid: boolean; elevation: number }>();
  private readonly differences = new Set<string>();
  private readonly sessionId = crypto.randomUUID();
  private closed = false;
  private busy = false;
  private head = 0;
  readonly #document: AsyncPagedTerrain;
  readonly terrain: TerrainReader;
  private managedRevision: number;
  private savedShape: string;
  private shape(): string {
    const d = this.#document.describe();
    return JSON.stringify([d.identity, d.bounds, d.coordinates, d.sampleCount]);
  }
  constructor(
    document: AsyncPagedTerrain,
    readonly epoch: string,
    private readonly host: PagedSaveHost,
    private recovered = false,
  ) {
    if (epoch !== document.scope().sessionEpoch) throw new Error('SCOPE_MISMATCH');
    this.#document = document;
    this.terrain = Object.freeze({
      describe: () => document.describe(),
      readSample: (x: number, y: number) => document.readSample(x, y),
    });
    this.managedRevision = document.describe().draftRevision;
    this.savedShape = this.shape();
  }
  async attachSavedHead(): Promise<void> {
    await this.host.connect(this.token());
    const revisions = (await this.host.request({ kind: 'LIST', sessionEpoch: this.epoch })) as {
      revision: number;
    }[];
    this.head = Math.max(0, ...revisions.map((r) => r.revision));
  }
  token(): TerrainSessionToken {
    const d = this.#document.describe();
    return {
      schemaVersion: d.schemaVersion,
      ...d.identity,
      sessionId: this.sessionId,
      sessionEpoch: this.epoch,
      expectedRevision: d.draftRevision,
    };
  }
  state(): PagedSessionState {
    return {
      token: this.token(),
      dirty:
        this.recovered ||
        this.differences.size > 0 ||
        this.shape() !== this.savedShape ||
        this.#document.describe().draftRevision !== this.managedRevision,
      busy: this.busy,
      closed: this.closed,
      savedRevision: this.head,
      undoDepth: this.undoStack.length,
      redoDepth: this.redoStack.length,
      ...this.#document.stats(),
    };
  }
  private check(token: TerrainSessionToken): void {
    const own = this.token();
    if (this.closed) throw new Error('SESSION_CLOSED');
    if (this.#document.describe().draftRevision !== this.managedRevision)
      throw new Error('UNMANAGED_DOCUMENT_MUTATION');
    if (
      token.projectId !== own.projectId ||
      token.worldMapId !== own.worldMapId ||
      token.documentId !== own.documentId ||
      token.sessionEpoch !== own.sessionEpoch ||
      token.sessionId !== own.sessionId
    )
      throw new Error('SCOPE_MISMATCH');
    if (token.expectedRevision !== own.expectedRevision) throw new Error('REVISION_CONFLICT');
  }
  private async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    if (this.busy || this.closed) throw new Error('SESSION_BUSY_OR_CLOSED');
    this.busy = true;
    try {
      return await fn();
    } finally {
      this.busy = false;
    }
  }
  private record(patch: TerrainPatch): void {
    for (const c of patch.changes) {
      const key = `${c.x},${c.y}`;
      if (!this.baseline.has(key)) this.baseline.set(key, { ...c.before });
      const initial = this.baseline.get(key),
        current = this.#document.readSample(c.x, c.y);
      const equal =
        initial &&
        (current.status === 'VALID'
          ? initial.valid && Object.is(initial.elevation, current.elevation)
          : current.status === 'NO_DATA' && !initial.valid);
      if (equal) this.differences.delete(key);
      else this.differences.add(key);
    }
  }
  async apply(
    token: TerrainSessionToken,
    command: TerrainCommand,
    signal?: AbortSignal,
  ): Promise<TerrainV2Result<TerrainEditReceipt>> {
    return this.exclusive(async () => {
      this.check(token);
      if (
        !Array.isArray(command.samples) ||
        command.samples.length > TERRAIN_V2_LIMITS.maxCommandSamples
      )
        throw new Error('COMMAND_BUDGET');
      if (
        this.undoStack.reduce((n, p) => n + p.changes.length, 0) + command.samples.length >
        TERRAIN_V2_LIMITS.maxHistorySamples
      )
        throw new Error('HISTORY_LIMIT');
      const additional = new Set(
        command.samples
          .map((p: TerrainSampleIndex) => `${p.x},${p.y}`)
          .filter((key: string) => !this.baseline.has(key)),
      );
      if (this.baseline.size + additional.size > TERRAIN_V2_LIMITS.maxHistorySamples)
        throw new Error('BASELINE_SAMPLE_BUDGET');
      await this.#document.ensureSamples(command.samples, signal);
      this.check(token);
      const planned = planTerrainCommand(this.terrain, command);
      if (!planned.ok) return planned;
      const result = this.#document.applyPatch(planned.value, token.expectedRevision);
      if (result.ok && result.value.patch.changes.length) {
        this.managedRevision = result.value.draftRevision;
        this.record(result.value.patch);
        this.undoStack.push(result.value.patch);
        this.redoStack.length = 0;
      }
      return result;
    });
  }
  async history(undo: boolean): Promise<TerrainV2Result<TerrainEditReceipt | null>> {
    return this.exclusive(async () => {
      const token = this.token(),
        source = undo ? this.undoStack : this.redoStack,
        destination = undo ? this.redoStack : this.undoStack,
        patch = source.at(-1);
      if (!patch) return { ok: true, value: null };
      await this.#document.ensureSamples(patch.changes);
      this.check(token);
      // The saved baseline at first touch after Save is the current value, even for backward history.
      for (const c of patch.changes) {
        const key = `${c.x},${c.y}`,
          v = this.#document.readSample(c.x, c.y);
        if (!this.baseline.has(key) && (v.status === 'VALID' || v.status === 'NO_DATA'))
          this.baseline.set(key, {
            valid: v.status === 'VALID',
            elevation: v.status === 'VALID' ? v.elevation : 0,
          });
      }
      const result = this.#document.applyPatch(
        patch,
        token.expectedRevision,
        undo ? 'BACKWARD' : 'FORWARD',
      );
      if (result.ok) {
        this.managedRevision = result.value.draftRevision;
        source.pop();
        destination.push(patch);
        this.record(patch);
      }
      return result;
    });
  }
  async save(): Promise<number> {
    return this.exclusive(async () => {
      const token = this.token();
      const snapshot = await this.#document.snapshotAsync();
      this.check(token);
      await this.host.connect(token);
      this.check(token);
      const ack = (await this.host.request({
        kind: 'SAVE',
        sessionEpoch: this.epoch,
        request: {
          operationId: crypto.randomUUID(),
          expectedHead: this.head,
          sessionEpoch: this.epoch,
          snapshot,
        },
      })) as { revision: number };
      this.check(token);
      if (!Number.isSafeInteger(ack.revision) || ack.revision !== this.head + 1)
        throw new Error('INVALID_SAVE_ACK');
      this.head = ack.revision;
      this.savedShape = this.shape();
      this.recovered = false;
      this.baseline.clear();
      this.differences.clear();
      return this.head;
    });
  }
  async loadSaved(): Promise<TerrainSnapshot> {
    await this.host.connect(this.token());
    return (await this.host.request({ kind: 'LOAD', sessionEpoch: this.epoch })) as TerrainSnapshot;
  }
  async close(discard = false): Promise<void> {
    if (this.busy) throw new Error('SESSION_BUSY');
    if (this.state().dirty && !discard) await this.#document.flush();
    this.#document.close(discard);
    this.closed = true;
  }
}
