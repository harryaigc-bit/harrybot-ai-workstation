/**
 * M08-B06: 3D / Heightmap Import Adapters — Service Tests
 *
 * Test categories:
 * A. Dispatch through the Asset Engine (all six adapters, real files)
 * B. Validation (malformed, MIME/extension mismatch, missing/deleted Asset)
 * C. Security / project scope (cross-project, path boundary, no caller paths)
 * D. Identity / provenance (stable assetId, original source preserved)
 * E. Descriptor persistence (deterministic, ID-free context, no terrain state)
 * F. Heightmap binding
 * G. Binding lifecycle (unbind, coexistence with B05, B04 scale untouched)
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { WorldMap3DImportService } from './world-map-3d-import-service';
import { WorldMap2DImportService } from './world-map-2d-import-service';
import {
  StoragePathAssetContentReader,
  isPathInside,
  type AssetContentFileSystem,
} from './map-3d-asset-content-reader';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type { Map3DNormalizedSourceDescriptor } from '@hairuibo/world-map-core';
import {
  buildFbxAscii,
  buildFbxBinary,
  buildGlb,
  buildGltf,
  buildObj,
  buildPng,
  buildStlAscii,
  buildStlBinary,
  textBytes,
} from '@hairuibo/world-map-core/src/test-helpers/map-3d-fixtures';

const E = WORLD_MAP_ERROR_CODES;

// ---- Test Database Setup (B01 + M04 tables, mirrors migrations; B06 adds none) ----

function setupTestDatabase(): BetterSqlite3Database {
  const db = createTestDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_project (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS t_world_map (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      coord_system TEXT NOT NULL DEFAULT 'LOGICAL_2D',
      status TEXT NOT NULL DEFAULT 'DRAFT',
      extent_json TEXT,
      scale_json TEXT,
      description TEXT,
      metadata TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS t_asset (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      type TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      mime_type TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      hash_sha256 TEXT NOT NULL,
      width INTEGER,
      height INTEGER,
      duration_ms INTEGER,
      metadata TEXT,
      lifecycle_state TEXT NOT NULL DEFAULT 'ACTIVE',
      health_state TEXT NOT NULL DEFAULT 'HEALTHY',
      current_version_id TEXT,
      previous_version_id TEXT,
      recycled_at TEXT,
      purge_after TEXT,
      deleted_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS t_asset_reference (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      asset_id TEXT NOT NULL,
      domain_type TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      role TEXT NOT NULL,
      context TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
    );
  `);
  return db;
}

// ---- Fixtures ----

let db: BetterSqlite3Database;
let service: WorldMap3DImportService;
let storageDir: string;
/** A directory outside the project root */
let outsideDir: string;

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

interface RegisterAssetOptions {
  readonly id: string;
  readonly projectId?: string;
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly name: string;
  readonly type?: string;
  readonly width?: number | null;
  readonly height?: number | null;
  readonly lifecycleState?: string;
  readonly deletedAt?: string | null;
  /** Override the stored path (default: absolute file under storageDir) */
  readonly storagePath?: string;
  readonly hash?: string;
  readonly sizeBytes?: number;
}

/**
 * Mirror of the M04 import flow used by B06: write the file to Asset storage,
 * record it in t_asset, and hand back only the stable assetId.
 */
function registerAsset(options: RegisterAssetOptions): string {
  const filePath = join(storageDir, 'assets', `${options.id}.bin`);
  writeFileSync(filePath, options.bytes);
  db.prepare(
    `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, width, height, lifecycle_state, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    options.id,
    options.projectId ?? 'proj-1',
    options.type ?? 'OTHER',
    options.name,
    options.mimeType,
    options.storagePath ?? filePath,
    options.sizeBytes ?? options.bytes.length,
    options.hash ?? sha256(options.bytes),
    options.width ?? null,
    options.height ?? null,
    options.lifecycleState ?? 'ACTIVE',
    options.deletedAt ?? null,
  );
  return options.id;
}

function registerGlb(id = 'asset-glb', projectId = 'proj-1'): string {
  return registerAsset({
    id,
    projectId,
    bytes: buildGlb(),
    mimeType: 'model/gltf-binary',
    name: 'terrain.glb',
  });
}

function registerHeightmap(id = 'asset-hm', projectId = 'proj-1'): string {
  return registerAsset({
    id,
    projectId,
    bytes: buildPng({ width: 65, height: 65, bitDepth: 16 }),
    mimeType: 'image/png',
    name: 'height.png',
    type: 'IMAGE',
    width: 65,
    height: 65,
  });
}

function insertWorldMap(id: string, projectId: string, scaleJson: string | null = null): void {
  db.prepare(`INSERT INTO t_world_map (id, project_id, name, scale_json) VALUES (?, ?, ?, ?)`).run(
    id,
    projectId,
    `Map ${id}`,
    scaleJson,
  );
}

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error: unknown) {
    if (error instanceof HairuiboError) return error.code;
    throw error;
  }
  throw new Error('expected a HairuiboError');
}

function errorOf(fn: () => unknown): HairuiboError {
  try {
    fn();
  } catch (error: unknown) {
    if (error instanceof HairuiboError) return error;
    throw error;
  }
  throw new Error('expected a HairuiboError');
}

function refRows(): Record<string, unknown>[] {
  return db.prepare(`SELECT * FROM t_asset_reference ORDER BY created_at, id`).all();
}

function assetRow(id: string): Record<string, unknown> | undefined {
  return db.prepare(`SELECT * FROM t_asset WHERE id = ?`).get(id);
}

// ---- Tests ----

describe('M08-B06: 3D / Heightmap Import Service', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    storageDir = mkdtempSync(join(tmpdir(), 'hairuibo-b06-svc-'));
    outsideDir = mkdtempSync(join(tmpdir(), 'hairuibo-b06-outside-'));
    mkdirSync(join(storageDir, 'assets'));
    service = new WorldMap3DImportService(db as any, { projectRoot: storageDir });
    db.prepare(`INSERT INTO t_project (id, name) VALUES ('proj-1', 'P1'), ('proj-2', 'P2')`).run();
    insertWorldMap('wm-1', 'proj-1');
    insertWorldMap('wm-2', 'proj-2');
  });

  afterEach(() => {
    db.close();
    rmSync(storageDir, { recursive: true, force: true });
    rmSync(outsideDir, { recursive: true, force: true });
  });

  // ---- A. Dispatch through the Asset Engine ----

  describe('A. Dispatch through the Asset Engine', () => {
    const CASES: ReadonlyArray<{
      adapter: string;
      bytes: () => Uint8Array;
      mimeType: string;
      name: string;
      type: string;
    }> = [
      { adapter: 'GLB', bytes: () => buildGlb(), mimeType: 'model/gltf-binary', name: 'a.glb', type: 'OTHER' },
      { adapter: 'GLTF', bytes: () => buildGltf(), mimeType: 'model/gltf+json', name: 'a.gltf', type: 'OTHER' },
      { adapter: 'OBJ', bytes: () => buildObj(), mimeType: 'model/obj', name: 'a.obj', type: 'OTHER' },
      { adapter: 'FBX', bytes: () => buildFbxBinary({ upAxis: 1 }), mimeType: 'application/vnd.autodesk.fbx', name: 'a.fbx', type: 'OTHER' },
      { adapter: 'FBX', bytes: () => buildFbxAscii(), mimeType: 'application/octet-stream', name: 'ascii.fbx', type: 'OTHER' },
      { adapter: 'STL', bytes: () => buildStlBinary(), mimeType: 'model/stl', name: 'a.stl', type: 'OTHER' },
      { adapter: 'STL', bytes: () => buildStlAscii(), mimeType: 'model/stl', name: 'ascii.stl', type: 'OTHER' },
      { adapter: 'HEIGHTMAP', bytes: () => buildPng(), mimeType: 'image/png', name: 'h.png', type: 'IMAGE' },
    ]; // prettier-ignore

    for (const [i, c] of CASES.entries()) {
      it(`inspectSource: ${c.name} → ${c.adapter} adapter`, () => {
        const assetId = registerAsset({
          id: `asset-${i}`,
          bytes: c.bytes(),
          mimeType: c.mimeType,
          name: c.name,
          type: c.type,
        });
        const d = service.inspectSource({ projectId: 'proj-1', assetId });
        expect(d.adapterId).toBe(c.adapter);
        expect(d.sourceAssetId).toBe(assetId);
      });

      it(`bindSource: ${c.name} → ${c.adapter === 'HEIGHTMAP' ? 'HEIGHTMAP_SOURCE' : 'MODEL_3D_SOURCE'}`, () => {
        const assetId = registerAsset({
          id: `asset-${i}`,
          bytes: c.bytes(),
          mimeType: c.mimeType,
          name: c.name,
          type: c.type,
        });
        const binding = service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId });
        expect(binding.role).toBe(
          c.adapter === 'HEIGHTMAP' ? 'HEIGHTMAP_SOURCE' : 'MODEL_3D_SOURCE',
        );
        expect(binding.worldMapId).toBe('wm-1');
        expect(binding.assetId).toBe(assetId);
      });
    }

    it('unsupported Asset content → WORLD_MAP_3D_SOURCE_UNSUPPORTED', () => {
      const assetId = registerAsset({
        id: 'asset-doc',
        bytes: textBytes('%PDF-1.7 not a model'),
        mimeType: 'application/pdf',
        name: 'spec.pdf',
        type: 'DOCUMENT',
      });
      expect(codeOf(() => service.inspectSource({ projectId: 'proj-1', assetId }))).toBe(
        E.WORLD_MAP_3D_SOURCE_UNSUPPORTED,
      );
    });
  });

  // ---- B. Validation ----

  describe('B. Validation', () => {
    it('malformed source → SOURCE_INVALID and nothing is persisted', () => {
      const assetId = registerAsset({
        id: 'asset-bad',
        bytes: buildGlb({ declaredLength: 5 }),
        mimeType: 'model/gltf-binary',
        name: 'bad.glb',
      });
      expect(
        codeOf(() => service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId })),
      ).toBe(E.WORLD_MAP_3D_SOURCE_INVALID);
      expect(refRows()).toHaveLength(0);
    });

    it('MIME / content mismatch → VALIDATION_FAILED', () => {
      const assetId = registerAsset({
        id: 'asset-mime',
        bytes: buildGlb(),
        mimeType: 'model/stl',
        name: 'terrain.glb',
      });
      expect(codeOf(() => service.inspectSource({ projectId: 'proj-1', assetId }))).toBe(
        E.WORLD_MAP_3D_VALIDATION_FAILED,
      );
    });

    it('extension / content mismatch → VALIDATION_FAILED', () => {
      const assetId = registerAsset({
        id: 'asset-ext',
        bytes: buildGlb(),
        mimeType: 'model/gltf-binary',
        name: 'terrain.fbx',
      });
      expect(codeOf(() => service.inspectSource({ projectId: 'proj-1', assetId }))).toBe(
        E.WORLD_MAP_3D_VALIDATION_FAILED,
      );
    });

    it('missing Asset → ASSET_NOT_FOUND', () => {
      expect(codeOf(() => service.inspectSource({ projectId: 'proj-1', assetId: 'nope' }))).toBe(
        E.WORLD_MAP_3D_ASSET_NOT_FOUND,
      );
    });

    it('deleted Asset (deleted_at / PURGED / FORCE_DELETED) → ASSET_NOT_FOUND', () => {
      registerAsset({
        id: 'a-del',
        bytes: buildGlb(),
        mimeType: 'model/gltf-binary',
        name: 'x.glb',
        deletedAt: '2026-09-30T00:00:00.000Z',
      });
      registerAsset({
        id: 'a-purged',
        bytes: buildGlb(),
        mimeType: 'model/gltf-binary',
        name: 'x.glb',
        lifecycleState: 'PURGED',
      });
      registerAsset({
        id: 'a-force',
        bytes: buildGlb(),
        mimeType: 'model/gltf-binary',
        name: 'x.glb',
        lifecycleState: 'FORCE_DELETED',
      });
      for (const assetId of ['a-del', 'a-purged', 'a-force']) {
        expect(
          codeOf(() => service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId })),
        ).toBe(E.WORLD_MAP_3D_ASSET_NOT_FOUND);
      }
    });

    it('recycled (archived) Asset → ASSET_NOT_ACTIVE', () => {
      registerAsset({
        id: 'a-recycled',
        bytes: buildGlb(),
        mimeType: 'model/gltf-binary',
        name: 'x.glb',
        lifecycleState: 'RECYCLED',
      });
      expect(
        codeOf(() =>
          service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId: 'a-recycled' }),
        ),
      ).toBe(E.WORLD_MAP_3D_ASSET_NOT_ACTIVE);
    });

    it('expectedSourceType mismatch → VALIDATION_FAILED', () => {
      const assetId = registerGlb();
      expect(
        codeOf(() =>
          service.bindSource({
            projectId: 'proj-1',
            worldMapId: 'wm-1',
            assetId,
            expectedSourceType: 'HEIGHTMAP',
          }),
        ),
      ).toBe(E.WORLD_MAP_3D_VALIDATION_FAILED);
    });

    it('second MODEL source on the same WorldMap → SOURCE_ALREADY_BOUND (single row kept)', () => {
      service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId: registerGlb('g1') });
      const second = registerAsset({
        id: 'o1',
        bytes: buildObj(),
        mimeType: 'model/obj',
        name: 'b.obj',
      });
      expect(
        codeOf(() =>
          service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId: second }),
        ),
      ).toBe(E.WORLD_MAP_3D_SOURCE_ALREADY_BOUND);
      expect(refRows()).toHaveLength(1);
    });
  });

  // ---- C. Security / project scope ----

  describe('C. Security / project scope', () => {
    it('cross-project Asset → ASSET_PROJECT_MISMATCH without leaking the owner project', () => {
      const assetId = registerGlb('asset-p2', 'proj-2');
      const error = errorOf(() =>
        service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId }),
      );
      expect(error.code).toBe(E.WORLD_MAP_3D_ASSET_PROJECT_MISMATCH);
      expect(JSON.stringify(error.context)).not.toContain('proj-2');
      expect(error.message).not.toContain('proj-2');
      expect(refRows()).toHaveLength(0);
    });

    it('cross-project WorldMap → WORLD_MAP_NOT_FOUND', () => {
      const assetId = registerGlb();
      expect(
        codeOf(() => service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-2', assetId })),
      ).toBe(E.WORLD_MAP_NOT_FOUND);
      expect(codeOf(() => service.listSourceBindings('wm-2', 'proj-1'))).toBe(
        E.WORLD_MAP_NOT_FOUND,
      );
      expect(codeOf(() => service.getB07Handoff('wm-2', 'proj-1'))).toBe(E.WORLD_MAP_NOT_FOUND);
    });

    it('soft-deleted WorldMap → WORLD_MAP_NOT_FOUND', () => {
      db.prepare(`UPDATE t_world_map SET deleted_at = datetime('now') WHERE id = 'wm-1'`).run();
      expect(
        codeOf(() =>
          service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId: registerGlb() }),
        ),
      ).toBe(E.WORLD_MAP_NOT_FOUND);
    });

    it('cross-project binding read/unbind → SOURCE_BINDING_NOT_FOUND', () => {
      const b = service.bindSource({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: registerGlb(),
      });
      expect(codeOf(() => service.getSourceBinding(b.referenceId, 'proj-2'))).toBe(
        E.WORLD_MAP_3D_SOURCE_BINDING_NOT_FOUND,
      );
      expect(codeOf(() => service.unbindSource(b.referenceId, 'proj-2'))).toBe(
        E.WORLD_MAP_3D_SOURCE_BINDING_NOT_FOUND,
      );
      expect(refRows()).toHaveLength(1);
    });

    it('caller-supplied paths are ignored: content always comes from the Asset record', () => {
      const assetId = registerGlb();
      const hostile = {
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId,
        storagePath: '/etc/passwd',
        filePath: 'C:\\Windows\\win.ini',
      };
      const binding = service.bindSource(hostile);
      expect(binding.descriptor.sourceFormat).toBe('GLB');
      expect(JSON.stringify(refRows())).not.toContain('passwd');
      expect(JSON.stringify(refRows())).not.toContain('win.ini');
    });

    it('Asset storage path traversal / URL / outside-root → CONTENT_UNAVAILABLE', () => {
      const bytes = buildGlb();
      writeFileSync(join(outsideDir, 't4.bin'), bytes);
      const cases: Array<[string, string]> = [
        ['t1', `${storageDir}/assets/../assets/t1.bin`],
        ['t2', 'file:///etc/passwd'],
        ['t3', 'https://example.com/terrain.glb'],
        ['t4', join(outsideDir, 't4.bin')],
        ['t5', join(storageDir, 'assets', 'missing.glb')],
        ['t6', storageDir],
      ];
      for (const [id, storagePath] of cases) {
        registerAsset({ id, bytes, mimeType: 'model/gltf-binary', name: 'x.glb', storagePath });
        const error = errorOf(() => service.inspectSource({ projectId: 'proj-1', assetId: id }));
        expect(error.code).toBe(E.WORLD_MAP_3D_ASSET_CONTENT_UNAVAILABLE);
        // physical path never echoed in error context
        expect(JSON.stringify(error.context)).not.toContain(storageDir.slice(3));
      }
    });

    it('relative storage path resolves only under the project root', () => {
      const bytes = buildGlb();
      registerAsset({
        id: 'rel',
        bytes,
        mimeType: 'model/gltf-binary',
        name: 'x.glb',
        storagePath: 'assets/rel.bin',
      });
      const rooted = new WorldMap3DImportService(db as any, { projectRoot: storageDir });
      expect(rooted.inspectSource({ projectId: 'proj-1', assetId: 'rel' }).sourceFormat).toBe(
        'GLB',
      );
    });

    it('content hash / size must match the Asset record (integrity)', () => {
      const bytes = buildGlb();
      registerAsset({
        id: 'h1',
        bytes,
        mimeType: 'model/gltf-binary',
        name: 'x.glb',
        hash: 'f'.repeat(64),
      });
      registerAsset({
        id: 'h2',
        bytes,
        mimeType: 'model/gltf-binary',
        name: 'x.glb',
        sizeBytes: bytes.length + 1,
      });
      for (const assetId of ['h1', 'h2']) {
        expect(codeOf(() => service.inspectSource({ projectId: 'proj-1', assetId }))).toBe(
          E.WORLD_MAP_3D_ASSET_INTEGRITY_MISMATCH,
        );
      }
    });

    it('size limit is enforced before reading', () => {
      const assetId = registerGlb();
      const limited = new WorldMap3DImportService(db as any, {
        contentReader: new StoragePathAssetContentReader({ projectRoot: storageDir, maxBytes: 16 }),
      });
      expect(codeOf(() => limited.inspectSource({ projectId: 'proj-1', assetId }))).toBe(
        E.WORLD_MAP_3D_ASSET_CONTENT_UNAVAILABLE,
      );
    });

    it('external references inside the source never escape the Asset boundary', () => {
      const doc = JSON.parse(new TextDecoder().decode(buildGltf())) as Record<string, unknown>;
      doc['buffers'] = [{ byteLength: 36, uri: '../../../../etc/passwd' }];
      const assetId = registerAsset({
        id: 'esc',
        bytes: textBytes(JSON.stringify(doc)),
        mimeType: 'model/gltf+json',
        name: 'x.gltf',
      });
      expect(codeOf(() => service.inspectSource({ projectId: 'proj-1', assetId }))).toBe(
        E.WORLD_MAP_3D_EXTERNAL_REFERENCE_REJECTED,
      );
    });
  });

  // ---- D. Identity / provenance ----

  describe('D. Identity / provenance', () => {
    it('binding identity is (worldMapId, assetId) — never filename or path', () => {
      const assetId = registerGlb();
      const b = service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId });
      const [row] = refRows();
      expect(row?.['asset_id']).toBe(assetId);
      expect(row?.['target_id']).toBe('wm-1');
      expect(row?.['domain_type']).toBe('WORLD_MAP');
      expect(row?.['target_type']).toBe('WORLD_MAP');
      expect(b.descriptor.sourceAssetId).toBe(assetId);

      // Renaming the Asset / changing its display name does not change identity
      db.prepare(`UPDATE t_asset SET name = 'renamed.glb' WHERE id = ?`).run(assetId);
      const again = service.getSourceBinding(b.referenceId, 'proj-1');
      expect(again.assetId).toBe(assetId);
      expect(again.descriptor).toEqual(b.descriptor);
    });

    it('identical bytes under two Assets stay two identities (same hash, different assetId)', () => {
      const a = registerGlb('twin-a');
      const b = registerGlb('twin-b');
      const da = service.inspectSource({ projectId: 'proj-1', assetId: a });
      const db2 = service.inspectSource({ projectId: 'proj-1', assetId: b });
      expect(da.provenance.sourceHashSha256).toBe(db2.provenance.sourceHashSha256);
      expect(da.sourceAssetId).not.toBe(db2.sourceAssetId);
    });

    it('original source is preserved: file bytes, mtime and Asset row unchanged', () => {
      const assetId = registerGlb();
      const file = join(storageDir, 'assets', `${assetId}.bin`);
      const bytesBefore = readFileSync(file);
      const mtimeBefore = statSync(file).mtimeMs;
      const rowBefore = assetRow(assetId);

      service.inspectSource({ projectId: 'proj-1', assetId });
      const b = service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId });
      service.getB07Handoff('wm-1', 'proj-1');
      service.unbindSource(b.referenceId, 'proj-1');

      expect(readFileSync(file).equals(bytesBefore)).toBe(true);
      expect(statSync(file).mtimeMs).toBe(mtimeBefore);
      expect(assetRow(assetId)).toEqual(rowBefore);
    });

    it('provenance records the original content hash (read-only ORIGINAL_SOURCE)', () => {
      const bytes = buildGlb();
      const assetId = registerGlb();
      const d = service.inspectSource({ projectId: 'proj-1', assetId });
      expect(d.provenance).toEqual({
        origin: 'ORIGINAL_SOURCE',
        immutable: true,
        sourceHashSha256: sha256(bytes),
        sourceSizeBytes: bytes.length,
        sourceMimeType: 'model/gltf-binary',
      });
    });
  });

  // ---- E. Descriptor persistence ----

  describe('E. Descriptor persistence', () => {
    it('stored descriptor equals a fresh inspection (deterministic)', () => {
      const assetId = registerGlb();
      const first = service.inspectSource({ projectId: 'proj-1', assetId });
      const second = service.inspectSource({ projectId: 'proj-1', assetId });
      const bound = service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId });
      expect(JSON.stringify(second)).toBe(JSON.stringify(first));
      expect(bound.descriptor).toEqual(first);
      expect(service.getSourceBinding(bound.referenceId, 'proj-1').descriptor).toEqual(first);
    });

    it('persisted context carries no IDs, paths or filenames', () => {
      const assetId = registerGlb('asset-ctx');
      service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId });
      const context = String(refRows()[0]?.['context']);
      for (const forbidden of ['asset-ctx', 'wm-1', 'proj-1', 'terrain.glb', storageDir]) {
        expect(context).not.toContain(forbidden);
      }
      expect(Object.keys(JSON.parse(context) as object)).toEqual(['map3dSource']);
    });

    it('descriptor has no terrain edit / derived terrain state', () => {
      const assetId = registerGlb();
      const d: Map3DNormalizedSourceDescriptor = service.bindSource({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId,
      }).descriptor;
      expect(d.handoff).toEqual({
        target: 'B07_TERRAIN_NORMALIZATION',
        status: 'PENDING_NORMALIZATION',
        terrainId: null,
      });
      const json = JSON.stringify(d).toLowerCase();
      for (const word of ['sculpt', 'vegetation', 'water', 'passab', 'lod', 'chunk', 'flatten']) {
        expect(json).not.toContain(word);
      }
    });

    it('no new tables are created by B06 (AssetReference reuse, no migration)', () => {
      const tables = (): string[] =>
        db
          .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
          .all()
          .map((r) => String(r['name']));
      const before = tables();
      service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId: registerGlb() });
      service.bindSource({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: registerHeightmap(),
      });
      expect(tables()).toEqual(before);
    });

    it('corrupt persisted context is surfaced, not silently ignored', () => {
      const b = service.bindSource({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: registerGlb(),
      });
      db.prepare(`UPDATE t_asset_reference SET context = '{"map3dSource":{"x":1}}'`).run();
      expect(codeOf(() => service.getSourceBinding(b.referenceId, 'proj-1'))).toBe(
        E.WORLD_MAP_3D_SOURCE_INVALID,
      );
      db.prepare(`UPDATE t_asset_reference SET context = 'not json'`).run();
      expect(codeOf(() => service.listSourceBindings('wm-1', 'proj-1'))).toBe(
        E.WORLD_MAP_3D_SOURCE_INVALID,
      );
    });
  });

  // ---- F. Heightmap ----

  describe('F. Heightmap', () => {
    it('valid 16-bit heightmap binds as HEIGHTMAP_SOURCE with dimensions', () => {
      const b = service.bindSource({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: registerHeightmap(),
        expectedSourceType: 'HEIGHTMAP',
      });
      expect(b.role).toBe('HEIGHTMAP_SOURCE');
      expect(b.descriptor.heightmap).toMatchObject({ width: 65, height: 65, bitDepth: 16 });
    });

    it('invalid dimensions / unsupported bit depth / malformed → HEIGHTMAP_INVALID', () => {
      const cases: Array<[string, Uint8Array]> = [
        ['hm-1px', buildPng({ width: 1, height: 1 })],
        ['hm-rgb', buildPng({ colorType: 2 })],
        ['hm-4bit', buildPng({ bitDepth: 4 })],
        ['hm-crc', buildPng({ corruptIhdrCrc: true })],
      ];
      for (const [id, bytes] of cases) {
        registerAsset({ id, bytes, mimeType: 'image/png', name: 'h.png', type: 'IMAGE' });
        expect(
          codeOf(() =>
            service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId: id }),
          ),
        ).toBe(E.WORLD_MAP_3D_HEIGHTMAP_INVALID);
      }
      expect(refRows()).toHaveLength(0);
    });

    it('Asset-recorded dimensions conflicting with the PNG header → VALIDATION_FAILED', () => {
      const assetId = registerAsset({
        id: 'hm-dim',
        bytes: buildPng({ width: 8, height: 8 }),
        mimeType: 'image/png',
        name: 'h.png',
        type: 'IMAGE',
        width: 1920,
        height: 1080,
      });
      expect(codeOf(() => service.inspectSource({ projectId: 'proj-1', assetId }))).toBe(
        E.WORLD_MAP_3D_VALIDATION_FAILED,
      );
    });

    it('MODEL and HEIGHTMAP sources coexist on one WorldMap', () => {
      service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId: registerGlb() });
      service.bindSource({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: registerHeightmap(),
      });
      expect(
        service
          .listSourceBindings('wm-1', 'proj-1')
          .map((b) => b.role)
          .sort(),
      ).toEqual(['HEIGHTMAP_SOURCE', 'MODEL_3D_SOURCE']);
    });
  });

  // ---- G. Binding lifecycle ----

  describe('G. Binding lifecycle', () => {
    it('unbindSource removes only the binding; the original Asset and file remain', () => {
      const assetId = registerGlb();
      const b = service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId });
      service.unbindSource(b.referenceId, 'proj-1');
      expect(refRows()).toHaveLength(0);
      expect(assetRow(assetId)?.['lifecycle_state']).toBe('ACTIVE');
      expect(assetRow(assetId)?.['deleted_at']).toBeNull();
      expect(readFileSync(join(storageDir, 'assets', `${assetId}.bin`)).length).toBeGreaterThan(0);
      // Rebinding after unbind works
      expect(service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId }).role).toBe(
        'MODEL_3D_SOURCE',
      );
    });

    it('coexists with B05: B05 bindings are not B06 bindings and vice versa', () => {
      const svc2d = new WorldMap2DImportService(db as any);
      const png = registerAsset({
        id: 'bg',
        bytes: buildPng(),
        mimeType: 'image/png',
        name: 'bg.png',
        type: 'IMAGE',
      });
      const bg = svc2d.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: png,
      });
      const src = service.bindSource({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: registerGlb(),
      });

      expect(service.listSourceBindings('wm-1', 'proj-1').map((b) => b.referenceId)).toEqual([
        src.referenceId,
      ]);
      expect(codeOf(() => service.getSourceBinding(bg.referenceId, 'proj-1'))).toBe(
        E.WORLD_MAP_3D_SOURCE_BINDING_NOT_FOUND,
      );
      expect(codeOf(() => service.unbindSource(bg.referenceId, 'proj-1'))).toBe(
        E.WORLD_MAP_3D_SOURCE_BINDING_NOT_FOUND,
      );
      expect(svc2d.getBackgroundAsset('wm-1', 'proj-1')?.referenceId).toBe(bg.referenceId);
      expect(codeOf(() => svc2d.removeReferenceAsset(src.referenceId, 'proj-1'))).toBe(
        E.WORLD_MAP_2D_IMPORT_REFERENCE_NOT_FOUND,
      );
    });

    it('B07 handoff passes the B04 scale through read-only (never rewritten)', () => {
      const scale = JSON.stringify({ metersPerUnit: 2.5, unit: 'METER', label: '1:2.5' });
      insertWorldMap('wm-scaled', 'proj-1', scale);
      insertWorldMap('wm-plain', 'proj-1');
      service.bindSource({
        projectId: 'proj-1',
        worldMapId: 'wm-scaled',
        assetId: registerGlb('g-a'),
      });
      service.bindSource({
        projectId: 'proj-1',
        worldMapId: 'wm-plain',
        assetId: registerGlb('g-b'),
      });

      const scaled = service.getB07Handoff('wm-scaled', 'proj-1');
      expect(scaled.worldMapScale).toEqual({ metersPerUnit: 2.5, unit: 'METER', label: '1:2.5' });
      expect(scaled.target).toBe('B07_TERRAIN_NORMALIZATION');
      expect(scaled.sources).toHaveLength(1);
      // glTF declares meters, but B06 never writes that into the WorldMap scale
      expect(scaled.sources[0]?.descriptor.unit.name).toBe('METER');
      const plain = service.getB07Handoff('wm-plain', 'proj-1');
      expect(plain.worldMapScale).toBeNull();

      const stored = db
        .prepare(`SELECT id, scale_json FROM t_world_map WHERE id IN ('wm-scaled', 'wm-plain')`)
        .all();
      expect(stored.find((r) => r['id'] === 'wm-scaled')?.['scale_json']).toBe(scale);
      expect(stored.find((r) => r['id'] === 'wm-plain')?.['scale_json']).toBeNull();
    });

    it('deleting the WorldMap binding row never cascades to the Asset', () => {
      const assetId = registerGlb();
      service.bindSource({ projectId: 'proj-1', worldMapId: 'wm-1', assetId });
      db.prepare(`DELETE FROM t_asset_reference`).run();
      expect(assetRow(assetId)).toBeDefined();
    });

    it('PRAGMA foreign_key_check is clean after bind/unbind', () => {
      const b = service.bindSource({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: registerGlb(),
      });
      service.bindSource({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: registerHeightmap(),
      });
      service.unbindSource(b.referenceId, 'proj-1');
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    });
  });

  // ---- H. B05 / B06 role isolation ----

  describe('H. B05 / B06 role isolation', () => {
    interface FourRoles {
      readonly svc2d: WorldMap2DImportService;
      readonly background: string;
      readonly reference: string;
      readonly model: string;
      readonly heightmap: string;
    }

    /** One WorldMap carrying BACKGROUND + REFERENCE (B05) and MODEL + HEIGHTMAP (B06) */
    function seedFourRoles(): FourRoles {
      const svc2d = new WorldMap2DImportService(db as any);
      const bgAsset = registerAsset({
        id: 'r-bg',
        bytes: buildPng(),
        mimeType: 'image/png',
        name: 'bg.png',
        type: 'IMAGE',
      });
      const refAsset = registerAsset({
        id: 'r-ref',
        bytes: buildPng({ width: 8 }),
        mimeType: 'image/png',
        name: 'ref.png',
        type: 'IMAGE',
      });
      const background = svc2d.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: bgAsset,
      }).referenceId;
      const reference = svc2d.addReferenceAsset({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: refAsset,
      }).referenceId;
      const model = service.bindSource({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: registerGlb(),
      }).referenceId;
      const heightmap = service.bindSource({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: registerHeightmap(),
      }).referenceId;
      return { svc2d, background, reference, model, heightmap };
    }

    function rolesInDb(): string[] {
      return db
        .prepare(`SELECT role FROM t_asset_reference WHERE target_id = 'wm-1' ORDER BY role`)
        .all()
        .map((r) => String(r['role']));
    }

    const ALL_FOUR = ['BACKGROUND', 'HEIGHTMAP_SOURCE', 'MODEL_3D_SOURCE', 'REFERENCE'];

    it('all four roles coexist on one WorldMap', () => {
      seedFourRoles();
      expect(rolesInDb()).toEqual(ALL_FOUR);
    });

    it('B05 listAllAssets returns only BACKGROUND + REFERENCE', () => {
      const s = seedFourRoles();
      const all = s.svc2d.listAllAssets('wm-1', 'proj-1');
      expect(all.map((b) => b.role).sort()).toEqual(['BACKGROUND', 'REFERENCE']);
      expect(all.map((b) => b.referenceId).sort()).toEqual([s.background, s.reference].sort());
    });

    it('B05 listReferenceAssets returns only REFERENCE; getBackgroundAsset only BACKGROUND', () => {
      const s = seedFourRoles();
      expect(s.svc2d.listReferenceAssets('wm-1', 'proj-1').map((b) => b.referenceId)).toEqual([
        s.reference,
      ]);
      const bg = s.svc2d.getBackgroundAsset('wm-1', 'proj-1');
      expect(bg?.referenceId).toBe(s.background);
      expect(bg?.role).toBe('BACKGROUND');
    });

    it('B05 unbindBackground leaves both B06 sources intact', () => {
      const s = seedFourRoles();
      s.svc2d.unbindBackground('wm-1', 'proj-1');
      expect(rolesInDb()).toEqual(['HEIGHTMAP_SOURCE', 'MODEL_3D_SOURCE', 'REFERENCE']);
      expect(service.listSourceBindings('wm-1', 'proj-1')).toHaveLength(2);
      // With no BACKGROUND left, B05 never falls back to a B06 row
      expect(s.svc2d.getBackgroundAsset('wm-1', 'proj-1')).toBeNull();
      expect(codeOf(() => s.svc2d.unbindBackground('wm-1', 'proj-1'))).toBe(
        E.WORLD_MAP_2D_IMPORT_BACKGROUND_REQUIRED,
      );
      expect(rolesInDb()).toEqual(['HEIGHTMAP_SOURCE', 'MODEL_3D_SOURCE', 'REFERENCE']);
    });

    it('B05 removeReferenceAsset removes REFERENCE only and cannot reach B06 rows', () => {
      const s = seedFourRoles();
      for (const b06Id of [s.model, s.heightmap]) {
        expect(codeOf(() => s.svc2d.removeReferenceAsset(b06Id, 'proj-1'))).toBe(
          E.WORLD_MAP_2D_IMPORT_REFERENCE_NOT_FOUND,
        );
      }
      expect(rolesInDb()).toEqual(ALL_FOUR);
      s.svc2d.removeReferenceAsset(s.reference, 'proj-1');
      expect(rolesInDb()).toEqual(['BACKGROUND', 'HEIGHTMAP_SOURCE', 'MODEL_3D_SOURCE']);
    });

    it('B06 list/handoff returns only MODEL_3D_SOURCE + HEIGHTMAP_SOURCE', () => {
      const s = seedFourRoles();
      const bindings = service.listSourceBindings('wm-1', 'proj-1');
      expect(bindings.map((b) => b.role).sort()).toEqual(['HEIGHTMAP_SOURCE', 'MODEL_3D_SOURCE']);
      expect(bindings.map((b) => b.referenceId).sort()).toEqual([s.heightmap, s.model].sort());
      expect(
        service
          .getB07Handoff('wm-1', 'proj-1')
          .sources.map((b) => b.role)
          .sort(),
      ).toEqual(['HEIGHTMAP_SOURCE', 'MODEL_3D_SOURCE']);
    });

    it('B06 get/unbind cannot read or delete B05 rows', () => {
      const s = seedFourRoles();
      for (const b05Id of [s.background, s.reference]) {
        expect(codeOf(() => service.getSourceBinding(b05Id, 'proj-1'))).toBe(
          E.WORLD_MAP_3D_SOURCE_BINDING_NOT_FOUND,
        );
        expect(codeOf(() => service.unbindSource(b05Id, 'proj-1'))).toBe(
          E.WORLD_MAP_3D_SOURCE_BINDING_NOT_FOUND,
        );
      }
      expect(rolesInDb()).toEqual(ALL_FOUR);
    });

    it('B06 unbind leaves B05 BACKGROUND + REFERENCE intact', () => {
      const s = seedFourRoles();
      service.unbindSource(s.model, 'proj-1');
      expect(rolesInDb()).toEqual(['BACKGROUND', 'HEIGHTMAP_SOURCE', 'REFERENCE']);
      expect(s.svc2d.listAllAssets('wm-1', 'proj-1')).toHaveLength(2);
      expect(s.svc2d.getBackgroundAsset('wm-1', 'proj-1')?.referenceId).toBe(s.background);
    });

    it('removing roles one domain at a time keeps every other role and every Asset', () => {
      const s = seedFourRoles();
      service.unbindSource(s.heightmap, 'proj-1');
      expect(rolesInDb()).toEqual(['BACKGROUND', 'MODEL_3D_SOURCE', 'REFERENCE']);
      s.svc2d.unbindBackground('wm-1', 'proj-1');
      expect(rolesInDb()).toEqual(['MODEL_3D_SOURCE', 'REFERENCE']);
      service.unbindSource(s.model, 'proj-1');
      expect(rolesInDb()).toEqual(['REFERENCE']);
      s.svc2d.removeReferenceAsset(s.reference, 'proj-1');
      expect(rolesInDb()).toEqual([]);
      expect(
        db.prepare(`SELECT COUNT(*) AS c FROM t_asset WHERE deleted_at IS NULL`).get(),
      ).toEqual({ c: 4 });
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    });
  });

  // ---- I. Symlink / file-system boundary ----

  describe('I. Symlink / file-system boundary', () => {
    const glb = buildGlb();

    function reasonOf(fn: () => unknown): string {
      const error = errorOf(fn);
      expect(error.code).toBe(E.WORLD_MAP_3D_ASSET_CONTENT_UNAVAILABLE);
      return String(error.context?.['reason']);
    }

    function readerFor(fileSystem?: AssetContentFileSystem): StoragePathAssetContentReader {
      return new StoragePathAssetContentReader(
        fileSystem ? { projectRoot: storageDir, fileSystem } : { projectRoot: storageDir },
      );
    }

    /** Fake fs: every path is a regular file of `glb`, with overridable behaviour */
    function fakeFs(overrides: Partial<AssetContentFileSystem>): AssetContentFileSystem {
      return {
        lstat: () => ({ isSymbolicLink: () => false, isFile: () => true, size: glb.length }),
        realpath: (p) => p,
        readFile: () => glb,
        ...overrides,
      };
    }

    it('regular file inside the project root is allowed (real file system)', () => {
      const file = join(storageDir, 'assets', 'plain.glb');
      writeFileSync(file, glb);
      const bytes = readerFor().read({ assetId: 'a', storagePath: file, sizeBytes: glb.length });
      expect(Buffer.from(bytes).equals(Buffer.from(glb))).toBe(true);
      expect(
        readerFor().read({ assetId: 'a', storagePath: 'assets/plain.glb', sizeBytes: glb.length })
          .length,
      ).toBe(glb.length);
    });

    it('REAL junction (directory link) inside the root pointing outside is rejected', () => {
      writeFileSync(join(outsideDir, 'secret.glb'), glb);
      symlinkSync(outsideDir, join(storageDir, 'assets', 'linked'), 'junction');
      const storagePath = join(storageDir, 'assets', 'linked', 'secret.glb');

      // Direct reader
      expect(
        reasonOf(() => readerFor().read({ assetId: 'j', storagePath, sizeBytes: glb.length })),
      ).toBe('storage path traverses a symbolic link or junction');

      // Through the service with a correct hash: still refused, nothing bound
      db.prepare(
        `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
         VALUES ('junction-asset', 'proj-1', 'OTHER', 'secret.glb', 'model/gltf-binary', ?, ?, ?)`,
      ).run(storagePath, glb.length, sha256(glb));
      expect(
        codeOf(() =>
          service.bindSource({
            projectId: 'proj-1',
            worldMapId: 'wm-1',
            assetId: 'junction-asset',
          }),
        ),
      ).toBe(E.WORLD_MAP_3D_ASSET_CONTENT_UNAVAILABLE);
      expect(refRows()).toHaveLength(0);
    });

    it('REAL junction pointing back inside the root is still rejected (any link on the path)', () => {
      writeFileSync(join(storageDir, 'assets', 'inner.glb'), glb);
      symlinkSync(join(storageDir, 'assets'), join(storageDir, 'alias'), 'junction');
      expect(
        reasonOf(() =>
          readerFor().read({
            assetId: 'j2',
            storagePath: 'alias/inner.glb',
            sizeBytes: glb.length,
          }),
        ),
      ).toBe('storage path traverses a symbolic link or junction');
    });

    it('symbolic-link source file is rejected (injected lstat; file symlinks need Developer Mode here)', () => {
      const fs = fakeFs({
        lstat: (p) => ({
          isSymbolicLink: () => p.endsWith('link.glb'),
          isFile: () => !p.endsWith('link.glb'),
          size: glb.length,
        }),
      });
      expect(
        reasonOf(() =>
          readerFor(fs).read({
            assetId: 's',
            storagePath: 'assets/link.glb',
            sizeBytes: glb.length,
          }),
        ),
      ).toBe('storage path traverses a symbolic link or junction');
    });

    it('real-path escape is rejected even when no component reports as a link', () => {
      const fs = fakeFs({
        realpath: (p) => (p.endsWith('escape.glb') ? join(outsideDir, 'escape.glb') : p),
      });
      expect(
        reasonOf(() =>
          readerFor(fs).read({
            assetId: 'r',
            storagePath: 'assets/escape.glb',
            sizeBytes: glb.length,
          }),
        ),
      ).toBe('real path escapes the project root');
    });

    it('no arbitrary absolute path: absolute paths outside the root are rejected', () => {
      const outside = join(outsideDir, 'abs.glb');
      writeFileSync(outside, glb);
      expect(
        reasonOf(() =>
          readerFor().read({ assetId: 'abs', storagePath: outside, sizeBytes: glb.length }),
        ),
      ).toBe('storage path is outside the project root');
    });

    it('no project root configured → content is never read', () => {
      const file = join(storageDir, 'assets', 'rootless.glb');
      writeFileSync(file, glb);
      expect(
        reasonOf(() =>
          new StoragePathAssetContentReader().read({
            assetId: 'nr',
            storagePath: file,
            sizeBytes: glb.length,
          }),
        ),
      ).toBe('a project root is required to locate Asset content');
    });

    it('no ../ traversal, in either separator style', () => {
      for (const storagePath of [
        'assets/../../escape.glb',
        'assets\\..\\..\\escape.glb',
        `${storageDir}/../escape.glb`,
      ]) {
        expect(
          reasonOf(() => readerFor().read({ assetId: 't', storagePath, sizeBytes: glb.length })),
        ).toBe('storage path contains traversal');
      }
    });

    it('isPathInside handles prefix look-alikes', () => {
      expect(isPathInside(join('C:', 'root'), join('C:', 'root', 'a', 'b'))).toBe(true);
      expect(isPathInside(join('C:', 'root'), join('C:', 'root-evil', 'a'))).toBe(false);
      expect(isPathInside(join('C:', 'root'), join('C:', 'other'))).toBe(false);
    });
  });
});
