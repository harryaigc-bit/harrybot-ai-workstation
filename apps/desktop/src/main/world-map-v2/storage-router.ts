import type {
  TerrainSnapshot,
  WorldMapSaveAck,
  WorldMapSaveRequest,
  WorldMapSavedRevision,
  WorldMapStorageAuthority,
} from '@hairuibo/shared-types';

export interface WorldMapRevisionBackend {
  save(authority: WorldMapStorageAuthority, request: WorldMapSaveRequest): WorldMapSaveAck;
  load(authority: WorldMapStorageAuthority, revision?: number): TerrainSnapshot;
  list(authority: WorldMapStorageAuthority): WorldMapSavedRevision[];
}
/** Values must come from Electron event.sender/senderFrame, never request JSON. */
export interface WorldMapSender {
  id: number;
  mainFrame: boolean;
  trustedOrigin: boolean;
}
interface Grant {
  authority: WorldMapStorageAuthority;
  backend: WorldMapRevisionBackend;
}

/** Isolated Main registration boundary; production host integration is reserved for Claude. */
export class WorldMapStorageRouter {
  private readonly grants = new Map<number, Grant>();
  grant(
    senderId: number,
    authority: WorldMapStorageAuthority,
    backend: WorldMapRevisionBackend,
  ): () => void {
    const grant = { authority, backend };
    this.grants.set(senderId, grant);
    return () => {
      if (this.grants.get(senderId) === grant) this.grants.delete(senderId);
    };
  }
  revoke(senderId: number): void {
    this.grants.delete(senderId);
  }
  dispatch(
    sender: WorldMapSender,
    input: unknown,
  ): TerrainSnapshot | WorldMapSaveAck | WorldMapSavedRevision[] {
    const g = this.grants.get(sender.id);
    if (!g || !sender.mainFrame || !sender.trustedOrigin || !g.authority.active())
      throw new Error('SENDER_REVOKED');
    if (
      typeof input !== 'object' ||
      input === null ||
      !('sessionEpoch' in input) ||
      input.sessionEpoch !== g.authority.sessionEpoch ||
      !('kind' in input)
    )
      throw new Error('STALE_EPOCH');
    // Unexpected path/capability fields are rejected rather than forwarded to IO.
    const allowed =
      input.kind === 'SAVE'
        ? ['kind', 'sessionEpoch', 'request']
        : input.kind === 'LOAD'
          ? ['kind', 'sessionEpoch', 'revision']
          : ['kind', 'sessionEpoch'];
    if (Object.keys(input).some((key) => !allowed.includes(key)))
      throw new Error('INVALID_REQUEST_FIELDS');
    const authority: WorldMapStorageAuthority = {
      ...g.authority,
      active: () => this.grants.get(sender.id) === g && g.authority.active(),
    };
    if (input.kind === 'LIST') return g.backend.list(authority);
    if (input.kind === 'LOAD') {
      const rev = 'revision' in input ? input.revision : undefined;
      if (rev !== undefined && (typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 1))
        throw new Error('INVALID_REVISION');
      return g.backend.load(authority, rev);
    }
    if (input.kind === 'SAVE' && 'request' in input) {
      // The backend performs full unknown validation, including size/scope/epoch.
      return g.backend.save(authority, input.request as WorldMapSaveRequest);
    }
    throw new Error('INVALID_OPERATION');
  }
}
