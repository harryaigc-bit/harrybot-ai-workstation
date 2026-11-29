import type {
  TerrainEditReceipt,
  TerrainReader,
  TerrainSessionToken,
  TerrainSnapshot,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import { restoreTerrain } from '@hairuibo/world-map-core';
import type { SceneSessionPort } from './scene-session-port';
import type { UnifiedWorldSession } from './unified-world-session';
import { fullInvalidation } from './session-history';

/** A disposable proposal boundary for existing synchronous scene controllers.
 * No renderer or persistent edit reads heights from this detached planning copy. */
export class UnifiedPlanningPort implements SceneSessionPort {
  private proposalBase: TerrainSnapshot | null = null;
  private reader: TerrainReader | null = null;
  private captured: TerrainSessionToken | null = null;
  private pending: Promise<void> | null = null;
  private preparing: Promise<void> | null = null;
  private generation = 0;
  private committing: AbortController | null = null;
  error: string | null = null;
  readonly terrain: TerrainReader;
  constructor(
    readonly session: UnifiedWorldSession,
    private readonly committed: (r: TerrainEditReceipt) => void,
    private readonly failed: (message: string) => void = () => {},
  ) {
    this.terrain = Object.freeze({
      describe: () => session.terrain.describe(),
      readSample: (x: number, y: number) =>
        this.reader?.readSample(x, y) ?? session.terrain.readSample(x, y),
    });
  }
  state() {
    return this.session.state();
  }
  scene() {
    return this.session.scene();
  }
  async prepare(): Promise<void> {
    await this.pending;
    this.error = null;
    if (
      this.proposalBase &&
      this.captured?.expectedRevision === this.session.token().expectedRevision
    )
      return;
    if (this.preparing) return this.preparing;
    const generation = this.generation;
    this.preparing = (async () => {
      const token = this.session.token(),
        snapshot = await this.session.snapshot();
      if (generation !== this.generation || this.session.state().closed)
        throw new Error('STALE_PLANNING_PREVIEW');
      const reader = restoreTerrain(snapshot);
      if (!reader.ok) throw new Error(reader.error.message);
      this.proposalBase = snapshot;
      this.reader = reader.value;
      this.captured = token;
    })().finally(() => {
      this.preparing = null;
    });
    return this.preparing;
  }
  snapshot(): TerrainSnapshot {
    if (
      !this.proposalBase ||
      this.captured?.expectedRevision !== this.session.token().expectedRevision
    )
      throw new Error('PENDING: await planning.prepare before editing');
    return structuredClone(this.proposalBase);
  }
  restore(
    token: TerrainSessionToken,
    snapshot: TerrainSnapshot,
  ): TerrainV2Result<TerrainEditReceipt> {
    if (this.pending || !this.captured || token.expectedRevision !== this.captured.expectedRevision)
      return {
        ok: false,
        error: { code: 'REVISION_CONFLICT', message: 'Proposal is busy or stale' },
      };
    const queued = structuredClone(snapshot);
    this.error = null;
    this.committing = new AbortController();
    this.pending = this.session
      .restore(token, queued, this.committing.signal)
      .then((result) => {
        if (!result.ok) throw new Error(result.error.message);
        if (!this.session.state().closed) this.committed(result.value);
      })
      .catch((error) => {
        this.error = String(error);
        this.failed(this.error);
      })
      .finally(() => {
        this.pending = null;
        this.committing = null;
        this.release();
      });
    // This receipt acknowledges a queued proposal only. Consumers invalidate
    // renderers exclusively through the committed callback after disk publication.
    return {
      ok: true,
      value: {
        draftRevision: token.expectedRevision + 1,
        patch: {
          schemaVersion: token.schemaVersion,
          identity: snapshot.terrain.identity,
          changes: [],
        },
        dirty: fullInvalidation(snapshot),
      },
    };
  }
  async wait(): Promise<void> {
    await this.pending;
    if (this.error) throw new Error(this.error);
  }
  release(): void {
    this.proposalBase = null;
    this.reader = null;
    this.captured = null;
  }
  cancel(): void {
    this.generation++;
    this.committing?.abort();
    this.release();
  }
}
