import type {
  TerrainSnapshot,
  WorldMapSaveAck,
  WorldMapSaveRequest,
  WorldMapSavedRevision,
} from '@hairuibo/shared-types';
import type { WorldMapDocumentSession } from './document-session';

/** Preload/Main implementations must authenticate sender and retain Main-owned authority. */
export interface WorldMapPersistenceTransport {
  save(request: WorldMapSaveRequest): Promise<WorldMapSaveAck>;
  load(revision?: number): Promise<TerrainSnapshot>;
  list(): Promise<WorldMapSavedRevision[]>;
}
export class WorldMapSaveController {
  private pending: WorldMapSaveRequest | null = null;
  private inflight: Promise<boolean> | null = null;
  error: string | null = null;
  constructor(
    readonly session: WorldMapDocumentSession,
    readonly transport: WorldMapPersistenceTransport,
  ) {}
  state(): { needsSave: boolean; saving: boolean; retryPending: boolean; error: string | null } {
    return {
      needsSave:
        this.session.state().dirty ||
        this.session.savedRevision() === 0 ||
        this.pending !== null ||
        this.inflight !== null,
      saving: this.inflight !== null,
      retryPending: this.pending !== null,
      error: this.error,
    };
  }
  /** Explicit only; failed requests retain the SAME operation ID and payload for retry. */
  save(): Promise<boolean> {
    if (this.inflight) return this.inflight;
    if (!this.session.persistenceAllowed()) return Promise.resolve(false);
    this.pending ??= {
      operationId: crypto.randomUUID(),
      expectedHead: this.session.savedRevision(),
      sessionEpoch: this.session.state().token.sessionEpoch,
      snapshot: this.session.snapshot(),
    };
    this.error = null;
    this.session.setPersistencePending(true);
    this.inflight = this.perform(this.pending).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }
  private async perform(request: WorldMapSaveRequest): Promise<boolean> {
    try {
      const ack = await this.transport.save(structuredClone(request));
      if (
        ack.operationId !== request.operationId ||
        !Number.isSafeInteger(ack.revision) ||
        ack.revision < 1 ||
        !/^[0-9a-f]{64}$/.test(ack.contentHash)
      )
        throw new Error('Invalid Save acknowledgment');
      if (!this.session.acknowledgeSave(request.snapshot, ack.revision))
        throw new Error('Save acknowledgment belongs to a closed or stale session');
      this.pending = null;
      this.session.setPersistencePending(false);
      return true;
    } catch (error) {
      this.error = String(error);
      return false;
    }
  }
  async restore(revision: number): Promise<boolean> {
    const token = this.session.state().token;
    try {
      const snapshot = await this.transport.load(revision);
      const result = this.session.restore(token, snapshot);
      if (!result.ok) throw new Error(result.error.message);
      return true;
    } catch (error) {
      this.error = String(error);
      return false;
    }
  }
}
