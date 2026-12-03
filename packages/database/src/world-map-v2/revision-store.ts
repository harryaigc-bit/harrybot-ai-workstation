import type { Database } from 'better-sqlite3';
import { realpathSync } from 'node:fs';
import type {
  TerrainSnapshot,
  WorldMapSaveAck,
  WorldMapSaveRequest,
  WorldMapSavedRevision,
  WorldMapStorageAuthority,
} from '@hairuibo/shared-types';
import { BlobStore } from './blob-store';
import { sceneManifest, sceneReferences, readScene, type SceneManifest } from './scene-resources';
import {
  assertAuthority,
  hashBytes,
  MAX_CHUNK_BYTES,
  MAX_MANIFEST_BYTES,
  MAX_HISTORY_BYTES,
  MAX_SAVED_REVISIONS,
  normalizeSnapshot,
  parseManifest,
  validateRequest,
  type ChunkReference,
  type SnapshotManifest,
  type StorageOptions,
} from './contracts';

interface RevisionRow {
  revision: number;
  parent_revision: number;
  operation_id: string;
  request_hash: string;
  content_hash: string;
  manifest: string;
  created_at: string;
}

export class RevisionStore {
  private readonly blobs: BlobStore;
  usesDatabase(db: Database): boolean {
    return this.db === db;
  }
  constructor(
    private readonly db: Database,
    root: string,
    private readonly options: StorageOptions = {},
  ) {
    const owner = db.prepare('SELECT token FROM wmv2_storage_owner WHERE singleton=1').get() as {
      token: string;
    };
    // Both persistent DB identity and its canonical filename bind a resource root.
    // A copied database must receive its own root before GC can run safely.
    const realDatabasePath =
      db.name === ':memory:' || db.name === '' ? db.name : realpathSync(db.name);
    const databasePath =
      process.platform === 'win32' ? realDatabasePath.toLowerCase() : realDatabasePath;
    this.blobs = new BlobStore(
      root,
      hashBytes(JSON.stringify([owner.token, databasePath])),
      options,
    );
    if (!db.readonly) db.transaction(() => this.blobs.cleanStaging()).immediate();
    const historyBudget = options.maxHistoryBytes ?? MAX_HISTORY_BYTES;
    if (
      !Number.isSafeInteger(historyBudget) ||
      historyBudget < 1 ||
      historyBudget > MAX_HISTORY_BYTES
    ) {
      throw new Error('INVALID_HISTORY_BUDGET');
    }
  }

  save(authority: WorldMapStorageAuthority, request: WorldMapSaveRequest): WorldMapSaveAck {
    const scope = assertAuthority(authority, true);
    validateRequest(request, authority);
    const snapshot = normalizeSnapshot(request.snapshot, authority);
    const chunks: ChunkReference[] = [];
    for (let offset = 0; offset < snapshot.samples.length; offset += MAX_CHUNK_BYTES) {
      const bytes = snapshot.samples.subarray(offset, offset + MAX_CHUNK_BYTES);
      chunks.push({ hash: hashBytes(bytes), size: bytes.length });
    }
    const manifest: SnapshotManifest = {
      ...(snapshot.scene ? { scene: sceneManifest(snapshot.scene) } : {}),
      version: snapshot.snapshotVersion,
      ...(snapshot.sparse ? { sparse: snapshot.sparse } : {}),
      terrain: snapshot.terrain,
      byteLength: snapshot.samples.length,
      chunks,
    };
    const raw = JSON.stringify(manifest);
    if (Buffer.byteLength(raw) > MAX_MANIFEST_BYTES) throw new Error('MANIFEST_BUDGET');
    const contentHash = hashBytes(raw);
    const requestHash = hashBytes(
      JSON.stringify([request.expectedHead, request.sessionEpoch, contentHash]),
    );
    const acknowledgment = this.db
      .transaction(() => {
        assertAuthority(authority, true);
        const existing = this.db
          .prepare('SELECT * FROM wmv2_revisions WHERE scope=? AND operation_id=?')
          .get(scope, request.operationId) as RevisionRow | undefined;
        if (existing) {
          if (existing.request_hash !== requestHash) throw new Error('OPERATION_PAYLOAD_MISMATCH');
          this.decode(existing, authority);
          return this.ack(existing);
        }
        this.db.prepare('INSERT OR IGNORE INTO wmv2_heads(scope,revision) VALUES (?,0)').run(scope);
        const head = this.db
          .prepare('SELECT revision FROM wmv2_heads WHERE scope=?')
          .get(scope) as { revision: number };
        if (head.revision !== request.expectedHead) throw new Error('REVISION_CONFLICT');
        this.assertAssetVersions(scope, manifest.scene);
        const usage = this.db
          .prepare(
            `SELECT count(*) count,
          coalesce(sum(length(CAST(manifest AS BLOB))),0) bytes FROM wmv2_revisions`,
          )
          .get() as { count: number; bytes: number };
        if (
          usage.count >= MAX_SAVED_REVISIONS ||
          usage.bytes + Buffer.byteLength(raw) > (this.options.maxHistoryBytes ?? MAX_HISTORY_BYTES)
        )
          throw new Error('HISTORY_BUDGET');
        for (let offset = 0; offset < snapshot.samples.length; offset += MAX_CHUNK_BYTES) {
          this.blobs.publish(snapshot.samples.subarray(offset, offset + MAX_CHUNK_BYTES));
        }
        for (const asset of snapshot.scene?.assets ?? [])
          for (let offset = 0; offset < asset.bytes.length; offset += MAX_CHUNK_BYTES)
            this.blobs.publish(asset.bytes.subarray(offset, offset + MAX_CHUNK_BYTES));
        // Verify all published dependencies immediately before committing references.
        for (const chunk of chunks) this.blobs.read(chunk);
        for (const chunk of sceneReferences(manifest.scene)) this.blobs.read(chunk);
        assertAuthority(authority, true);
        const revision = head.revision + 1;
        const createdAt = new Date().toISOString();
        this.db
          .prepare(`INSERT INTO wmv2_revisions VALUES (?,?,?,?,?,?,?,?)`)
          .run(
            scope,
            revision,
            head.revision,
            request.operationId,
            requestHash,
            contentHash,
            raw,
            createdAt,
          );
        const updated = this.db
          .prepare('UPDATE wmv2_heads SET revision=? WHERE scope=? AND revision=?')
          .run(revision, scope, request.expectedHead);
        if (updated.changes !== 1) throw new Error('REVISION_CONFLICT');
        this.options.fault?.('beforeCommit');
        assertAuthority(authority, true);
        return { operationId: request.operationId, revision, contentHash };
      })
      .immediate();
    this.options.fault?.('afterCommit');
    return acknowledgment;
  }

  load(authority: WorldMapStorageAuthority, revision?: number): TerrainSnapshot {
    const scope = assertAuthority(authority);
    if (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 1))
      throw new Error('INVALID_REVISION');
    const row =
      revision === undefined
        ? this.db
            .prepare(
              `SELECT r.* FROM wmv2_revisions r JOIN wmv2_heads h
          ON r.scope=h.scope AND r.revision=h.revision WHERE r.scope=?`,
            )
            .get(scope)
        : this.db
            .prepare('SELECT * FROM wmv2_revisions WHERE scope=? AND revision=?')
            .get(scope, revision);
    if (!row) throw new Error('REVISION_NOT_FOUND');
    const snapshot = this.decode(row as RevisionRow, authority);
    assertAuthority(authority);
    return snapshot;
  }

  list(authority: WorldMapStorageAuthority): WorldMapSavedRevision[] {
    const scope = assertAuthority(authority);
    return (
      this.db
        .prepare('SELECT * FROM wmv2_revisions WHERE scope=? ORDER BY revision')
        .all(scope) as RevisionRow[]
    ).map((row) => ({
      ...this.ack(row),
      parentRevision: row.parent_revision,
      createdAt: row.created_at,
    }));
  }

  /** Validate every retained dependency before deleting any orphan. Sync SQLite lock
   * coordinates this with every save using the same DB; historical rows are roots. */
  recover(authority: WorldMapStorageAuthority): { removedBlobs: number; removedStaging: number } {
    assertAuthority(authority, true);
    return this.db
      .transaction(() => {
        assertAuthority(authority, true);
        const removedStaging = this.blobs.cleanStaging();
        const rows = this.db
          .prepare('SELECT content_hash,manifest FROM wmv2_revisions')
          .all() as RevisionRow[];
        const reachable = new Set<string>();
        for (const row of rows) {
          if (hashBytes(row.manifest) !== row.content_hash)
            throw new Error('MANIFEST_HASH_MISMATCH');
          const manifest = parseManifest(row.manifest);
          for (const reference of [...manifest.chunks, ...sceneReferences(manifest.scene)]) {
            this.blobs.read(reference);
            reachable.add(reference.hash);
          }
        }
        const collected = this.blobs.collect(reachable);
        return {
          removedBlobs: collected.removedBlobs,
          removedStaging: removedStaging + collected.removedStaging,
        };
      })
      .immediate();
  }

  private decode(row: RevisionRow, authority: WorldMapStorageAuthority): TerrainSnapshot {
    if (hashBytes(row.manifest) !== row.content_hash) throw new Error('MANIFEST_HASH_MISMATCH');
    const manifest = parseManifest(row.manifest);
    const samples = Buffer.concat(
      manifest.chunks.map((reference) => this.blobs.read(reference)),
      manifest.byteLength,
    );
    return normalizeSnapshot(
      {
        snapshotVersion: manifest.version,
        terrain: manifest.terrain,
        ...(manifest.sparse ? { sparse: manifest.sparse } : {}),
        samples,
        ...(manifest.scene ? { scene: readScene(manifest.scene, (c) => this.blobs.read(c)) } : {}),
      },
      authority,
    );
  }
  /** An AssetVersion remains pinned even after later revisions remove its object or asset. */
  private assertAssetVersions(scope: string, scene: SceneManifest | undefined): void {
    if (!scene?.assets.length) return;
    const signature = (asset: SceneManifest['assets'][number]): string =>
      JSON.stringify([asset.format, asset.byteLength, asset.chunks.map((c) => [c.hash, c.size])]);
    const incoming = new Map(scene.assets.map((asset) => [asset.versionId, signature(asset)]));
    const rows = this.db
      .prepare('SELECT content_hash,manifest FROM wmv2_revisions WHERE scope=?')
      .iterate(scope);
    for (const raw of rows) {
      const row = raw as Pick<RevisionRow, 'content_hash' | 'manifest'>;
      if (hashBytes(row.manifest) !== row.content_hash) throw new Error('MANIFEST_HASH_MISMATCH');
      const previous = parseManifest(row.manifest).scene;
      sceneReferences(previous);
      for (const asset of previous?.assets ?? []) {
        const expected = incoming.get(asset.versionId);
        if (expected !== undefined && expected !== signature(asset))
          throw new Error('ASSET_VERSION_CONFLICT');
      }
    }
  }
  private ack(row: RevisionRow): WorldMapSaveAck {
    return { operationId: row.operation_id, revision: row.revision, contentHash: row.content_hash };
  }
}
