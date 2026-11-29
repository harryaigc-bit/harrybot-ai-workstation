/**
 * Pre-M14: terrain source version protection — REAL files, REAL services, REAL schema
 *
 * Native better-sqlite3 project database (file on disk) migrated by the production
 * MigrationRunner; real AssetService import/replace; real B06 binding; real B07
 * normalization; real content reader re-reading the bytes from the project root.
 *
 * A. Import → bind → normalize pins the exact AssetVersion (DB row + physical bytes)
 * B. Replace into a new path: the pinned version's file and record are untouched; the
 *    terrain keeps version 1 (no silent switch); the replacement is reported
 * C. Replace that would overwrite the pinned file is refused (file untouched)
 * D. Re-normalization: refused until re-bound; optimistic version check; creates version 2;
 *    version 1 keeps its identity and its pinned asset version
 * E. Deleted / corrupted pinned files are detected (file-level validation)
 * F. Legacy (pre-pinning) terrains are LEGACY_UNPINNED, never reported as protected
 * G. The M04 placeholder asset IPC record (G-05) cannot be pinned (refused, never mis-pinned)
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  TerrainNormalizationService,
  WorldMap3DImportService,
  WorldMapIntegrationService,
  TERRAIN_SOURCE_PIN_OPERATION,
} from '@hairuibo/database';
import { ASSET_ERROR_CODES, HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import { buildStlBinary } from '@hairuibo/world-map-core/src/test-helpers/map-3d-fixtures';
import { AssetService } from './asset-service';

const TMP_BASE = resolve('../../.tmp/pre-m14-impl/source-protection');
const P = 'p1';
const MAP = 'wm-1';

type Db = ReturnType<DatabaseClient['getDb']>;

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function errorOf(fn: () => unknown): HairuiboError {
  try {
    fn();
  } catch (error) {
    if (error instanceof HairuiboError) return error;
    throw error;
  }
  throw new Error('expected a HairuiboError');
}

describe('Pre-M14 terrain source version protection (native, real files)', () => {
  let root: string;
  let client: DatabaseClient;
  let db: Db;
  let assets: AssetService;
  let binder: WorldMap3DImportService;
  let terrain: TerrainNormalizationService;
  let integration: WorldMapIntegrationService;

  const V1 = buildStlBinary(undefined, 'pre-m14 source version 1');
  const V2 = buildStlBinary(undefined, 'pre-m14 source version 2');

  function writeAssetFile(relative: string, bytes: Uint8Array): void {
    const full = join(root, relative);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, bytes);
  }

  function importAsset(relative: string, bytes: Uint8Array): string {
    writeAssetFile(relative, bytes);
    const result = assets.import(
      P,
      relative,
      'terrain.stl',
      'model/stl',
      bytes.length,
      sha256(bytes),
      'OTHER',
      relative,
    );
    return result.assetId;
  }

  function bindAndNormalize(assetId: string) {
    binder.bindSource({ projectId: P, worldMapId: MAP, assetId });
    return terrain.normalizeTerrain({
      projectId: P,
      worldMapId: MAP,
      handoff: binder.getB07Handoff(MAP, P),
    });
  }

  const row = (sql: string, ...params: unknown[]): Record<string, unknown> =>
    db.prepare(sql).get(...params) as Record<string, unknown>;
  const fileHash = (relative: string): string => sha256(readFileSync(join(root, relative)));
  const reasons = (): string[] =>
    integration
      .validateTerrain(P, MAP, { verifyContent: true })
      .issues.map((i) => `${i.code}/${i.reason}/${i.severity}`);

  beforeEach(() => {
    mkdirSync(TMP_BASE, { recursive: true });
    root = join(mkdtempSync(join(TMP_BASE, 'case-')), 'project');
    client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    db = client.getDb();
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    db.exec(`
      INSERT INTO t_project (id, name, type, storage_path) VALUES ('${P}', 'P', 'FILM', '/p');
      INSERT INTO t_world_map (id, project_id, name) VALUES ('${MAP}', '${P}', '世界');
    `);
    assets = new AssetService(db);
    binder = new WorldMap3DImportService(db, { projectRoot: root });
    terrain = new TerrainNormalizationService(db);
    integration = new WorldMapIntegrationService(db, { projectRoot: root });
  });

  afterEach(() => {
    client.dispose();
    if (!dirname(root).startsWith(TMP_BASE + sep)) throw new Error('unsafe cleanup path');
    rmSync(dirname(root), { recursive: true, force: true });
  });

  it('A. import → bind → normalize pins the exact asset version (record + bytes)', () => {
    const assetId = importAsset('assets/terrain-v1.stl', V1);
    const asset = row('SELECT * FROM t_asset WHERE id = ?', assetId);
    expect(asset['hash_sha256']).toBe(sha256(V1));
    expect(asset['size_bytes']).toBe(V1.length);
    expect(asset['current_version_id']).toBeNull(); // M04 import records no version row

    const result = bindAndNormalize(assetId);
    expect(result.version?.versionNumber).toBe(1);
    const source = result.version!.sources[0]!;
    const pinned = row('SELECT * FROM t_asset_version WHERE id = ?', source.assetVersionId);
    expect(pinned).toMatchObject({
      asset_id: assetId,
      version_number: 1,
      storage_path: 'assets/terrain-v1.stl',
      hash_sha256: sha256(V1),
      size_bytes: V1.length,
      created_by_operation: TERRAIN_SOURCE_PIN_OPERATION,
    });
    expect(row('SELECT current_version_id FROM t_asset WHERE id = ?', assetId)).toEqual({
      current_version_id: source.assetVersionId,
    });
    expect(source).toMatchObject({
      sourceAssetId: assetId,
      sourceVersion: 1,
      sourceType: 'MODEL',
      sourceFormat: 'STL',
      sourceHashSha256: sha256(V1),
      fileSizeBytes: V1.length,
    });
    // the bytes on disk are the pinned bytes; the original file was never written
    expect(fileHash('assets/terrain-v1.stl')).toBe(sha256(V1));

    const report = integration.validateTerrain(P, MAP, { verifyContent: true });
    expect(report).toMatchObject({
      state: 'READY',
      sourceProtection: 'PINNED',
      contentVerified: true,
      issues: [],
    });
  });

  it('B. replace into a new path keeps the pinned bytes; the terrain is never switched silently', () => {
    const assetId = importAsset('assets/terrain-v1.stl', V1);
    const v1 = bindAndNormalize(assetId).version!;
    const pinnedId = v1.sources[0]!.assetVersionId;

    writeAssetFile('assets/terrain-v2.stl', V2);
    const replaced = assets.replace(
      P,
      assetId,
      'assets/terrain-v2.stl',
      sha256(V2),
      V2.length,
      'model/stl',
    );
    expect(replaced.previousVersionId).toBe(pinnedId);

    // physical storage: the pinned version's file still holds the original bytes
    expect(existsSync(join(root, 'assets/terrain-v1.stl'))).toBe(true);
    expect(fileHash('assets/terrain-v1.stl')).toBe(sha256(V1));
    // database: the pinned version row is unchanged
    expect(
      row(
        'SELECT storage_path, hash_sha256, size_bytes FROM t_asset_version WHERE id = ?',
        pinnedId,
      ),
    ).toEqual({
      storage_path: 'assets/terrain-v1.stl',
      hash_sha256: sha256(V1),
      size_bytes: V1.length,
    });

    // the terrain still references version 1 / the pinned asset version
    const view = integration.loadRendererView(P, MAP);
    expect(view.terrain?.currentVersion?.versionNumber).toBe(1);
    expect(view.terrain?.sources[0]?.assetVersionId).toBe(pinnedId);
    expect(view.terrain?.sources[0]?.fileHash).toBe(sha256(V1));
    expect(
      row('SELECT source_hash_sha256 FROM t_terrain_source WHERE source_asset_id = ?', assetId),
    ).toEqual({
      source_hash_sha256: sha256(V1),
    });
    // ...and the replacement is reported, not hidden
    expect(reasons()).toEqual(['VERSION_CONFLICT/ASSET_REPLACED_AFTER_PIN/WARNING']);
    expect(integration.validateTerrain(P, MAP, { verifyContent: true }).state).toBe('READY');
  });

  it('C. a replace that would overwrite the pinned file is refused and the file is untouched', () => {
    const assetId = importAsset('assets/terrain-v1.stl', V1);
    bindAndNormalize(assetId);
    const versionsBefore = row(
      'SELECT COUNT(*) AS n FROM t_asset_version WHERE asset_id = ?',
      assetId,
    );

    for (const samePath of [
      'assets/terrain-v1.stl',
      './assets\\terrain-v1.stl',
      'ASSETS/terrain-v1.stl',
    ]) {
      const error = errorOf(() =>
        assets.replace(P, assetId, samePath, sha256(V2), V2.length, 'model/stl'),
      );
      expect(error.code).toBe(ASSET_ERROR_CODES.ASSET_REPLACE_FAILED);
      expect(error.message).toContain('不能覆盖原文件');
      expect(error.context).toEqual({ assetId, reason: 'PINNED_TERRAIN_SOURCE_PATH' });
    }
    expect(row('SELECT COUNT(*) AS n FROM t_asset_version WHERE asset_id = ?', assetId)).toEqual(
      versionsBefore,
    );
    expect(row('SELECT hash_sha256 FROM t_asset WHERE id = ?', assetId)).toEqual({
      hash_sha256: sha256(V1),
    });
    expect(fileHash('assets/terrain-v1.stl')).toBe(sha256(V1));

    // an unrelated, unpinned asset keeps the M04 behaviour (same-path replace allowed)
    const other = importAsset('assets/other.stl', V2);
    expect(() =>
      assets.replace(P, other, 'assets/other.stl', sha256(V2), V2.length, 'model/stl'),
    ).not.toThrow();
  });

  it('D. re-normalization appends version 2; version 1 keeps its identity and pinned version', () => {
    const assetId = importAsset('assets/terrain-v1.stl', V1);
    const first = bindAndNormalize(assetId);
    const v1 = first.version!;
    writeAssetFile('assets/terrain-v2.stl', V2);
    assets.replace(P, assetId, 'assets/terrain-v2.stl', sha256(V2), V2.length, 'model/stl');
    const v2AssetVersion = row('SELECT current_version_id FROM t_asset WHERE id = ?', assetId)[
      'current_version_id'
    ];

    // the binding still describes the old content → refused, nothing written
    const stale = errorOf(() =>
      terrain.renormalizeTerrain({
        projectId: P,
        worldMapId: MAP,
        handoff: binder.getB07Handoff(MAP, P),
        expectedCurrentVersionId: v1.id,
      }),
    );
    expect(stale.code).toBe(WORLD_MAP_ERROR_CODES.TERRAIN_SOURCE_VERSION_CONFLICT);
    expect(terrain.listTerrainVersions(first.terrain.id, P)).toHaveLength(1);

    // re-bind (re-inspects the new content), then the optimistic version check applies
    const binding = binder.listSourceBindings(MAP, P)[0]!;
    binder.unbindSource(binding.referenceId, P);
    binder.bindSource({ projectId: P, worldMapId: MAP, assetId });
    const wrong = errorOf(() =>
      terrain.renormalizeTerrain({
        projectId: P,
        worldMapId: MAP,
        handoff: binder.getB07Handoff(MAP, P),
        expectedCurrentVersionId: 'not-the-current-version',
      }),
    );
    expect(wrong.code).toBe(WORLD_MAP_ERROR_CODES.TERRAIN_VERSION_CONFLICT);

    const second = terrain.renormalizeTerrain({
      projectId: P,
      worldMapId: MAP,
      handoff: binder.getB07Handoff(MAP, P),
      expectedCurrentVersionId: v1.id,
    });
    expect(second.terrain.id).toBe(first.terrain.id); // terrain identity is stable
    expect(second.version?.versionNumber).toBe(2);
    expect(second.version?.sources[0]?.assetVersionId).toBe(v2AssetVersion); // existing version reused

    const descriptor = integration.getTerrainDescriptor(P, first.terrain.id);
    expect(descriptor.versions.map((v) => v.versionNumber)).toEqual([1, 2]);
    expect(descriptor.versions[0]?.terrainVersionId).toBe(v1.id);
    expect(descriptor.versions[0]?.sources[0]?.assetVersionId).toBe(v1.sources[0]!.assetVersionId);
    expect(descriptor.versions[0]?.sources[0]?.fileHash).toBe(sha256(V1));
    expect(descriptor.currentVersion?.sources[0]?.fileHash).toBe(sha256(V2));
    expect(fileHash('assets/terrain-v1.stl')).toBe(sha256(V1)); // old bytes still addressable
    expect(
      integration
        .getAssetTerrainUsage(P, assetId)
        .map((u) => [u.terrainVersionNumber, u.sourceVersion, u.isCurrentTerrainVersion]),
    ).toEqual([
      [1, 1, false],
      [2, 2, true],
    ]);
    expect(reasons()).toEqual([]);
  });

  it('E. deleted or corrupted pinned files are detected', () => {
    const assetId = importAsset('assets/terrain-v1.stl', V1);
    bindAndNormalize(assetId);
    const file = join(root, 'assets/terrain-v1.stl');

    rmSync(file);
    expect(reasons()).toEqual(['MISSING_ASSET/ASSET_FILE_MISSING/ERROR']);
    expect(integration.validateTerrain(P, MAP, { verifyContent: true }).state).toBe('ERROR');
    // record-level load cannot see the file problem and says so
    expect(integration.loadRendererView(P, MAP).validation.contentVerified).toBe(false);

    writeFileSync(file, V2); // same size, different bytes (overwritten in place)
    expect(V2.length).toBe(V1.length);
    expect(reasons()).toEqual(['INVALID_SOURCE/PINNED_CONTENT_MISMATCH/ERROR']);

    writeFileSync(file, new Uint8Array([1, 2, 3])); // truncated
    expect(reasons()).toEqual(['INVALID_SOURCE/PINNED_CONTENT_MISMATCH/ERROR']);

    writeFileSync(file, V1); // restored
    expect(reasons()).toEqual([]);
  });

  it('F. legacy (pre-pinning) terrains are explicitly LEGACY_UNPINNED', () => {
    const assetId = importAsset('assets/legacy.stl', V1);
    // exactly what an M13 B07 normalization left behind: terrain + t_terrain_source, no version
    db.exec(`
      INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version)
        VALUES ('legacy-t', '${P}', '${MAP}', 'NORMALIZED', '1.0.0');
      INSERT INTO t_terrain_source (id, project_id, terrain_id, source_asset_id, source_type, adapter_id, source_hash_sha256, normalization_version)
        VALUES ('legacy-s', '${P}', 'legacy-t', '${assetId}', 'MODEL', 'STL', '${sha256(V1)}', '1.0.0');
    `);
    binder.bindSource({ projectId: P, worldMapId: MAP, assetId });

    const descriptor = integration.getTerrainDescriptor(P, 'legacy-t');
    expect(descriptor.currentVersion).toBeNull();
    expect(descriptor.sources[0]).toMatchObject({
      assetVersionId: null,
      terrainVersionId: null,
      fileSize: null,
    });
    const report = integration.validateTerrain(P, MAP, { verifyContent: true });
    expect(report.sourceProtection).toBe('LEGACY_UNPINNED');
    expect(reasons()).toEqual(['UNSUPPORTED_STATE/SOURCE_NOT_PINNED/WARNING']);

    // an unpinned source is NOT protected: replacing it is an unrecoverable change
    writeAssetFile('assets/legacy-v2.stl', V2);
    assets.replace(P, assetId, 'assets/legacy-v2.stl', sha256(V2), V2.length, 'model/stl');
    expect(reasons()).toEqual([
      'UNSUPPORTED_STATE/SOURCE_NOT_PINNED/WARNING',
      'VERSION_CONFLICT/BOUND_SOURCE_CHANGED/ERROR',
    ]);
  });

  it('G. an asset recorded by the M04 placeholder IPC import (G-05) is refused, never pinned', () => {
    // asset-handlers.ts IMPORT records '' mime, 0 size, '' hash and the user's original path
    const outside = join(dirname(root), 'user-documents', 'terrain.stl');
    mkdirSync(dirname(outside), { recursive: true });
    writeFileSync(outside, V1);
    const { assetId } = assets.import(P, outside, 'terrain.stl', '', 0, '', 'image', outside);

    const error = errorOf(() => binder.bindSource({ projectId: P, worldMapId: MAP, assetId }));
    expect([
      WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ASSET_CONTENT_UNAVAILABLE,
      WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ASSET_INTEGRITY_MISMATCH,
    ]).toContain(error.code);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_terrain_version').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_asset_version').get()).toEqual({ n: 0 });
    expect(sha256(readFileSync(outside))).toBe(sha256(V1)); // the user's file is never touched
  });
});
