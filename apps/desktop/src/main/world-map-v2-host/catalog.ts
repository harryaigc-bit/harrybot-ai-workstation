/**
 * WorldMap V2 map catalog: which maps a work has, their names and card facts.
 *
 * The catalog lives in the same SQLite file as the engine's immutable history (`wmv2_*`), under its own
 * namespaced migration. The saved document is the truth: a catalog row only names a (project, map,
 * document) identity, and a map is listed only once the engine reports a saved head revision for it.
 * Nothing here ever updates or deletes history.
 */
import { randomUUID } from 'node:crypto';
import type { openStandaloneWorldMapDatabase } from '../../../../../packages/database/src/world-map-v2/standalone-database';
import type {
  WorldMapV2CatalogMapView,
  WorldMapV2Origin,
  WorldMapV2SavedMeta,
} from '@hairuibo/ipc-contracts';
import { WORLD_MAP_V2_ORIGINS } from '@hairuibo/ipc-contracts';
import { MigrationRunner } from '../../../../../packages/database/src/migrations/migration-runner';
import type { MigrationDefinition } from '../../../../../packages/database/src/migrations/migration-types';

type Database = ReturnType<typeof openStandaloneWorldMapDatabase>['db'];

export const WORLD_MAP_V2_CATALOG_MIGRATION: MigrationDefinition = {
  id: 'wmv2_ui_001_catalog',
  description: 'WorldMap V2 map catalog (names, work association, card facts)',
  scope: 'project',
  up: `
    CREATE TABLE wmv2_catalog (
      world_map_id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL UNIQUE,
      project_id TEXT NOT NULL,
      work_id TEXT NOT NULL,
      name TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      origin TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      meta TEXT,
      thumbnail BLOB
    );
    CREATE INDEX wmv2_catalog_work ON wmv2_catalog(project_id, work_id);
  `,
  // Catalog rows only name saved history; a generic rollback must never drop that association.
  down: `SELECT RAISE(ABORT, 'WorldMap V2 catalog requires explicit archival');`,
};

export interface CatalogRow {
  readonly worldMapId: string;
  readonly documentId: string;
  readonly projectId: string;
  readonly workId: string;
  readonly name: string;
  readonly origin: WorldMapV2Origin;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_THUMBNAIL_BYTES = 64 * 1024;
const MAX_NAME = 80;
const MAX_NOTE = 200;

export function cleanName(value: unknown): string {
  if (typeof value !== 'string') throw new Error('地图名称无效');
  const name = value.trim();
  if (!name || name.length > MAX_NAME || [...name].some((c) => c.charCodeAt(0) < 32))
    throw new Error('地图名称需要是 1 到 80 个字符');
  return name;
}

/** The scope string the engine's `wmv2_heads` table is keyed by. */
export function scopeOf(projectId: string, worldMapId: string, documentId: string): string {
  return JSON.stringify([projectId, worldMapId, documentId]);
}

function isPngSignature(bytes: Uint8Array): boolean {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return bytes.length > 8 && sig.every((b, i) => bytes[i] === b);
}

function parseMeta(raw: string | null): WorldMapV2SavedMeta | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<WorldMapV2SavedMeta>;
    return Number.isFinite(v.widthMeters) &&
      Number.isFinite(v.heightMeters) &&
      Number.isSafeInteger(v.objectCount)
      ? (v as WorldMapV2SavedMeta)
      : null;
  } catch {
    return null;
  }
}

interface Row {
  world_map_id: string;
  document_id: string;
  project_id: string;
  work_id: string;
  name: string;
  note: string;
  origin: string;
  created_at: string;
  updated_at: string;
  meta: string | null;
  thumbnail: Buffer | null;
}

export class WorldMapCatalog {
  constructor(
    private readonly db: Database,
    private readonly readOnly: boolean,
  ) {}

  /** Installs the catalog table. A read-only open never writes: a missing table simply means no maps. */
  static install(db: Database): void {
    const result = new MigrationRunner().run(db, [WORLD_MAP_V2_CATALOG_MIGRATION]);
    const error = result.errors[0];
    if (error) throw new Error(error.message);
  }

  private hasTable(): boolean {
    return (
      this.db
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='wmv2_catalog'")
        .get() !== undefined
    );
  }

  /** Maps (of one work, or of the whole project) that have at least one saved revision, newest first. */
  list(projectId: string, workId?: string): WorldMapV2CatalogMapView[] {
    if (!this.hasTable()) return [];
    const rows = (
      workId === undefined
        ? this.db
            .prepare(
              'SELECT * FROM wmv2_catalog WHERE project_id=? ORDER BY created_at DESC, rowid DESC',
            )
            .all(projectId)
        : this.db
            .prepare(
              'SELECT * FROM wmv2_catalog WHERE project_id=? AND work_id=? ORDER BY created_at DESC, rowid DESC',
            )
            .all(projectId, workId)
    ) as Row[];
    const head = this.db.prepare('SELECT revision FROM wmv2_heads WHERE scope=?');
    const out: WorldMapV2CatalogMapView[] = [];
    for (const r of rows) {
      const found = head.get(scopeOf(r.project_id, r.world_map_id, r.document_id)) as
        { revision: number } | undefined;
      if (!found || found.revision < 1) continue;
      out.push({
        worldMapId: r.world_map_id,
        documentId: r.document_id,
        workId: r.work_id,
        name: r.name,
        note: r.note,
        origin: (WORLD_MAP_V2_ORIGINS as readonly string[]).includes(r.origin)
          ? (r.origin as WorldMapV2Origin)
          : 'BLANK',
        headRevision: found.revision,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        meta: parseMeta(r.meta),
        thumbnail: r.thumbnail ? new Uint8Array(r.thumbnail) : null,
      });
    }
    return out;
  }

  get(projectId: string, worldMapId: string): CatalogRow | null {
    if (!this.hasTable() || !UUID.test(worldMapId)) return null;
    const r = this.db
      .prepare('SELECT * FROM wmv2_catalog WHERE project_id=? AND world_map_id=?')
      .get(projectId, worldMapId) as Row | undefined;
    return r
      ? {
          worldMapId: r.world_map_id,
          documentId: r.document_id,
          projectId: r.project_id,
          workId: r.work_id,
          name: r.name,
          origin: r.origin as WorldMapV2Origin,
        }
      : null;
  }

  /** Names a new identity. The map is not listed until its first Save creates a head revision. */
  create(
    projectId: string,
    workId: string,
    name: unknown,
    origin: WorldMapV2Origin,
    note = '',
  ): { worldMapId: string; documentId: string } {
    if (this.readOnly) throw new Error('当前项目为只读，无法新建地图');
    if (!UUID.test(workId)) throw new Error('作品标识无效');
    if (!(WORLD_MAP_V2_ORIGINS as readonly string[]).includes(origin))
      throw new Error('地图来源无效');
    const clean = cleanName(name);
    if (typeof note !== 'string' || note.length > MAX_NOTE) throw new Error('地图说明过长');
    const ids = { worldMapId: randomUUID(), documentId: randomUUID() };
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO wmv2_catalog(world_map_id,document_id,project_id,work_id,name,note,origin,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
      )
      .run(ids.worldMapId, ids.documentId, projectId, workId, clean, note, origin, now, now);
    return ids;
  }

  /** Removes a catalog row that never produced saved history (an abandoned create). */
  discardUnsaved(projectId: string, worldMapId: string): void {
    if (this.readOnly || !this.hasTable()) return;
    const row = this.get(projectId, worldMapId);
    if (!row) return;
    const head = this.db
      .prepare('SELECT revision FROM wmv2_heads WHERE scope=?')
      .get(scopeOf(row.projectId, row.worldMapId, row.documentId)) as
      { revision: number } | undefined;
    if (head && head.revision > 0) return;
    this.db.prepare('DELETE FROM wmv2_catalog WHERE world_map_id=?').run(worldMapId);
  }

  /** After a verified Save: card facts, thumbnail and the last-change time. */
  recordSaved(
    projectId: string,
    worldMapId: string,
    revision: number,
    meta: WorldMapV2SavedMeta,
    thumbnailPng: Uint8Array | null,
  ): void {
    if (this.readOnly) throw new Error('当前项目为只读');
    const row = this.get(projectId, worldMapId);
    if (!row) throw new Error('未找到这张地图');
    const head = this.db
      .prepare('SELECT revision FROM wmv2_heads WHERE scope=?')
      .get(scopeOf(row.projectId, row.worldMapId, row.documentId)) as
      { revision: number } | undefined;
    if (!head || !Number.isSafeInteger(revision) || revision < 1 || revision > head.revision)
      throw new Error('保存版本与地图历史不一致');
    if (
      !Number.isFinite(meta.widthMeters) ||
      !Number.isFinite(meta.heightMeters) ||
      meta.widthMeters <= 0 ||
      meta.heightMeters <= 0 ||
      !Number.isSafeInteger(meta.objectCount) ||
      meta.objectCount < 0
    )
      throw new Error('地图信息无效');
    if (thumbnailPng !== null) {
      if (
        !(thumbnailPng instanceof Uint8Array) ||
        thumbnailPng.length > MAX_THUMBNAIL_BYTES ||
        !isPngSignature(thumbnailPng)
      )
        throw new Error('缩略图无效');
    }
    this.db
      .prepare(
        'UPDATE wmv2_catalog SET meta=?, updated_at=?, thumbnail=COALESCE(?, thumbnail) WHERE world_map_id=?',
      )
      .run(
        JSON.stringify(meta),
        new Date().toISOString(),
        thumbnailPng === null ? null : Buffer.from(thumbnailPng),
        worldMapId,
      );
  }

  touch(worldMapId: string): void {
    if (this.readOnly || !this.hasTable()) return;
    this.db
      .prepare('UPDATE wmv2_catalog SET updated_at=? WHERE world_map_id=?')
      .run(new Date().toISOString(), worldMapId);
  }
}
