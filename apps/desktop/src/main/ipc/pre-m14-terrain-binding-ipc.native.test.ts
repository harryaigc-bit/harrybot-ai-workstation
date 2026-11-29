/**
 * Pre-M14 terrain binding bridge — the five new World Map channels against REAL services (native)
 *
 * Imported project Asset (real G-05 AssetImportService copy of an external file)
 *   → exact AssetVersion → source-bind → terrain-normalize → TerrainVersion → WorldMap
 *
 * Only Electron's ipcMain is faked. Behind the real handlers: the real WorldMapAppService on a
 * file-backed project DB migrated by the production runner, real files in the project root.
 * Covers: inspect / bind / list / normalize / re-normalize with version history, exact
 * AssetVersion protection (never moved implicitly), corrupted / deleted sources, legacy
 * unpinned terrains, FAILED retry in place, close / reopen, clone and export → import,
 * sender / project / read-only checks, 2D regression.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

const handlerMap = new Map<string, (...args: any[]) => any>();
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: any[]) => any) => handlerMap.set(channel, handler),
    on: vi.fn(),
  },
  BrowserWindow: { getAllWindows: () => [] },
  app: { getPath: vi.fn().mockReturnValue('/mock/userData'), getVersion: vi.fn() },
}));

import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  TerrainNormalizationService,
  WorldMap3DImportService,
  WorldMapAppService,
  WorldMapTerrainSourceService,
} from '@hairuibo/database';
import { AssetImportService, registerAssetContributors } from '@hairuibo/asset-core';
import { registerCharacterContributors } from '@hairuibo/character-core';
import { registerStoryContributors } from '@hairuibo/story-engine';
import { registerLocationContributors } from '@hairuibo/location-core';
import { registerScreenplayContributors } from '@hairuibo/screenplay-engine';
import {
  ProjectBackupService,
  ProjectDuplicateService,
  ProjectExportService,
  ProjectImportService,
  ProjectManifestService,
  ProjectRepository,
  ProjectRestoreService,
} from '@hairuibo/project-core';
import { WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import { WORLD_MAP_CHANNELS as C } from '@hairuibo/ipc-contracts';
import { registerWorldMapHandlers } from './world-map-handlers';
import { WorldMapIpcError, type ActiveProjectRef } from './world-map-ipc-guard';

const TMP_BASE = resolve('../../.tmp/pre-m14-impl/terrain-bridge');
const P = randomUUID();
const WINDOW = { id: 'main-window' };
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

function stl(header: string): Uint8Array {
  const bytes = new Uint8Array(134);
  for (let i = 0; i < header.length; i++) bytes[i] = header.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, 1, true);
  [0, 1, 0, 0, 0, 0, 10, 0, 0, 0, 0, 10].forEach((f, i) => view.setFloat32(84 + i * 4, f, true));
  return bytes;
}
const V1 = stl('bridge source v1');
const V2 = stl('bridge source v2');
const GLTF = JSON.stringify({
  asset: { version: '2.0' },
  buffers: [{ uri: 'mesh.bin', byteLength: 36 }],
  bufferViews: [{ buffer: 0, byteLength: 36 }],
  accessors: [
    {
      bufferView: 0,
      componentType: 5126,
      count: 3,
      type: 'VEC3',
      min: [0, 0, 0],
      max: [10, 1, 10],
    },
  ],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  nodes: [{ mesh: 0 }],
  scenes: [{ nodes: [0] }],
  scene: 0,
});

async function rejection(promise: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await promise;
  } catch (error) {
    if (!(error instanceof WorldMapIpcError)) throw error;
    return JSON.parse(error.message) as { code: string; message: string };
  }
  throw new Error('expected a rejection');
}

describe('Pre-M14 terrain binding bridge IPC → real services (native)', () => {
  let caseDir: string;
  let root: string;
  let external: string;
  let client: DatabaseClient;
  let active: ActiveProjectRef | null;
  let dispose: () => void;
  let importer: AssetImportService;
  let stlAssetId: string;
  let stlV1VersionId: string;

  const call = (channel: string, request: unknown, sender: unknown = WINDOW): Promise<any> =>
    handlerMap.get(channel)!({ sender }, request);
  const writeExternal = (name: string, bytes: Uint8Array | string): string => {
    const path = join(external, name);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, bytes);
    return path;
  };
  const register = (): void => {
    handlerMap.clear();
    dispose = registerWorldMapHandlers({
      getActiveProject: () => active,
      getProjectDb: () => client.getDb(),
      getGlobalDb: () => Promise.reject(new Error('Global DB must not be opened')),
      createApp: (db, session) => new WorldMapAppService(db, { projectRoot: session.projectRoot }),
      isTrustedSender: (sender) => sender === WINDOW,
    });
  };

  beforeEach(async () => {
    mkdirSync(TMP_BASE, { recursive: true });
    caseDir = mkdtempSync(join(TMP_BASE, 'case-'));
    root = join(caseDir, 'project');
    external = join(caseDir, 'user-files');
    mkdirSync(external, { recursive: true });
    client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    const db = client.getDb();
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    db.prepare(
      `INSERT INTO t_project (id, name, type, storage_path) VALUES (?, 'P', 'MOVIE', ?)`,
    ).run(P, root);
    db.exec(`
      INSERT INTO t_project (id, name, type, storage_path) VALUES ('other', 'Q', 'MOVIE', '/q');
      INSERT INTO t_world_map (id, project_id, name) VALUES ('wm-1', '${P}', '主地图'), ('wm-2', '${P}', '副地图'), ('wm-x', 'other', '他人地图');
      INSERT INTO t_place (id, project_id, world_map_id, name, type, position_json) VALUES ('pl-1', '${P}', 'wm-1', '港口', 'LANDMARK', '{"x":5,"y":6}');
    `);
    db.prepare(
      "UPDATE t_project SET created_at = '2026-10-12T00:00:00.000Z', updated_at = '2026-10-12T00:00:00.000Z'",
    ).run();
    importer = new AssetImportService(db, { projectRoot: root });
    const imported = await importer.importFile(P, writeExternal('ground.stl', V1));
    if (imported.status !== 'IMPORTED') throw new Error('import failed');
    stlAssetId = imported.assetId;
    stlV1VersionId = imported.storedFile.versionId;
    active = { projectId: P, sessionId: 's1', readOnly: false, projectRoot: root };
    register();
  });

  afterEach(() => {
    dispose();
    client.dispose();
    if (!caseDir.startsWith(TMP_BASE + sep)) throw new Error('unsafe cleanup path');
    rmSync(caseDir, { recursive: true, force: true });
  });

  it('inspect: exact version, verified content, package completeness; unsupported refused', async () => {
    const inspected = await call(C.WORLD_MAP_SOURCE_INSPECT, { projectId: P, assetId: stlAssetId });
    expect(inspected).toEqual({
      assetId: stlAssetId,
      assetName: 'ground.stl',
      format: 'STL',
      sourceType: 'MODEL',
      content: { state: 'OK', sizeBytes: V1.length, hashSha256: sha256(V1) },
      currentAssetVersion: {
        assetVersionId: stlV1VersionId,
        versionNumber: 1,
        hashSha256: sha256(V1),
        sizeBytes: V1.length,
        createdByOperation: 'IMPORT',
      },
      package: { completeness: 'SELF_CONTAINED', dependencies: [] },
      warnings: [],
    });

    // GLTF whose external buffer is missing: a standalone source record, NOT a complete package
    const gltf = await importer.importFile(P, writeExternal('scene/terrain.gltf', GLTF));
    if (gltf.status !== 'IMPORTED') throw new Error('gltf import failed');
    const g = await call(C.WORLD_MAP_SOURCE_INSPECT, { projectId: P, assetId: gltf.assetId });
    expect(g).toMatchObject({
      format: 'GLTF',
      package: {
        completeness: 'HAS_EXTERNAL_DEPENDENCIES',
        dependencies: [{ kind: 'BUFFER', uri: 'mesh.bin', status: 'MISSING' }],
      },
    });
    expect(g.warnings).toContain('EXTERNAL_RESOURCE_UNRESOLVED');

    const pdf = await importer.importFile(P, writeExternal('spec.pdf', '%PDF-1.7 not a model'));
    if (pdf.status !== 'IMPORTED') throw new Error('pdf import failed');
    expect(
      await rejection(call(C.WORLD_MAP_SOURCE_INSPECT, { projectId: P, assetId: pdf.assetId })),
    ).toMatchObject({
      code: WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_SOURCE_UNSUPPORTED,
      message: '该素材不是受支持的地形源文件（GLB、GLTF、OBJ、FBX、STL 或高度图 PNG）',
    });
    expect(
      await rejection(call(C.WORLD_MAP_SOURCE_INSPECT, { projectId: P, assetId: 'nope' })),
    ).toMatchObject({
      message: '素材不存在',
    });
  });

  it('bind → normalize → TerrainVersion pins the exact AssetVersion; history on re-normalize', async () => {
    const bound = await call(C.WORLD_MAP_SOURCE_BIND, {
      projectId: P,
      worldMapId: 'wm-1',
      assetId: stlAssetId,
    });
    expect(bound).toMatchObject({
      worldMapId: 'wm-1',
      assetId: stlAssetId,
      format: 'STL',
      boundHashSha256: sha256(V1),
      boundContentIsCurrent: true,
      content: 'OK',
      pin: { state: 'NOT_NORMALIZED', terrainVersionId: null },
    });
    expect(
      await rejection(
        call(C.WORLD_MAP_SOURCE_BIND, { projectId: P, worldMapId: 'wm-1', assetId: stlAssetId }),
      ),
    ).toMatchObject({
      code: WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_SOURCE_ALREADY_BOUND,
      message: '该地图已绑定同类地形源（模型或高度图），请先解除绑定',
    });

    const first = await call(C.WORLD_MAP_TERRAIN_NORMALIZE, { projectId: P, worldMapId: 'wm-1' });
    expect(first.operation).toBe('NORMALIZED');
    expect(first.terrain.currentVersion).toMatchObject({ versionNumber: 1 });
    expect(first.terrain.currentVersion.sources[0]).toMatchObject({
      assetVersionId: stlV1VersionId,
      fileHash: sha256(V1),
    });
    expect(first.validation).toMatchObject({
      state: 'READY',
      sourceProtection: 'PINNED',
      contentVerified: true,
      issues: [],
    });
    const v1Id = first.terrain.currentVersion.terrainVersionId;
    let list = await call(C.WORLD_MAP_SOURCE_LIST, { projectId: P, worldMapId: 'wm-1' });
    expect(list).toMatchObject({
      worldMapId: 'wm-1',
      terrainId: first.terrain.terrainId,
      currentTerrainVersionId: v1Id,
    });
    expect(list.bindings[0].pin).toEqual({
      state: 'PINNED_CURRENT',
      terrainVersionId: v1Id,
      terrainVersionNumber: 1,
      pinnedAssetVersionId: stlV1VersionId,
      pinnedAssetVersionNumber: 1,
    });
    expect(
      await rejection(call(C.WORLD_MAP_TERRAIN_NORMALIZE, { projectId: P, worldMapId: 'wm-1' })),
    ).toMatchObject({
      code: WORLD_MAP_ERROR_CODES.TERRAIN_VERSION_CONFLICT,
      message: '重新标准化必须提供当前地形版本 expectedCurrentVersionId',
    });

    // the Asset is replaced: the terrain is NOT moved to the new version
    const replaced = await importer.replaceFromFile(
      P,
      stlAssetId,
      writeExternal('ground-v2.stl', V2),
    );
    if (replaced.status !== 'REPLACED') throw new Error('replace failed');
    list = await call(C.WORLD_MAP_SOURCE_LIST, { projectId: P, worldMapId: 'wm-1' });
    expect(list.bindings[0]).toMatchObject({
      boundContentIsCurrent: false,
      currentAssetVersion: { assetVersionId: replaced.storedFile.versionId, versionNumber: 2 },
      pin: {
        state: 'PINNED_OLDER',
        pinnedAssetVersionId: stlV1VersionId,
        pinnedAssetVersionNumber: 1,
      },
    });
    expect(
      await rejection(
        call(C.WORLD_MAP_TERRAIN_NORMALIZE, {
          projectId: P,
          worldMapId: 'wm-1',
          expectedCurrentVersionId: v1Id,
        }),
      ),
    ).toMatchObject({
      code: WORLD_MAP_ERROR_CODES.TERRAIN_SOURCE_VERSION_CONFLICT,
      message: '源素材在绑定之后已被替换，请重新绑定后再标准化',
    });

    // explicit: re-bind, then re-normalize with the version the caller saw
    expect(
      await call(C.WORLD_MAP_SOURCE_UNBIND, {
        projectId: P,
        referenceId: list.bindings[0].referenceId,
      }),
    ).toEqual({ removed: true });
    await call(C.WORLD_MAP_SOURCE_BIND, { projectId: P, worldMapId: 'wm-1', assetId: stlAssetId });
    expect(
      await rejection(
        call(C.WORLD_MAP_TERRAIN_NORMALIZE, {
          projectId: P,
          worldMapId: 'wm-1',
          expectedCurrentVersionId: 'stale',
        }),
      ),
    ).toMatchObject({
      code: WORLD_MAP_ERROR_CODES.TERRAIN_VERSION_CONFLICT,
      message: '地形版本已变化，请刷新后重试',
    });
    const second = await call(C.WORLD_MAP_TERRAIN_NORMALIZE, {
      projectId: P,
      worldMapId: 'wm-1',
      expectedCurrentVersionId: v1Id,
    });
    expect(second.operation).toBe('RENORMALIZED');
    expect(second.terrain.terrainId).toBe(first.terrain.terrainId);
    expect(
      second.terrain.versions.map((v: any) => [v.versionNumber, v.sources[0].assetVersionId]),
    ).toEqual([
      [1, stlV1VersionId],
      [2, replaced.storedFile.versionId],
    ]);
    list = await call(C.WORLD_MAP_SOURCE_LIST, { projectId: P, worldMapId: 'wm-1' });
    expect(list.bindings[0].pin).toMatchObject({
      state: 'PINNED_CURRENT',
      terrainVersionNumber: 2,
      pinnedAssetVersionNumber: 2,
    });
    // version 1's exact bytes are still on disk
    const v1Path = (
      client
        .getDb()
        .prepare('SELECT storage_path FROM t_asset_version WHERE id = ?')
        .get(stlV1VersionId) as { storage_path: string }
    ).storage_path;
    expect(sha256(readFileSync(join(root, v1Path)))).toBe(sha256(V1));
    expect(
      await rejection(call(C.WORLD_MAP_SOURCE_UNBIND, { projectId: P, referenceId: 'nope' })),
    ).toMatchObject({
      message: '地形源绑定不存在',
    });
  });

  it('corrupted or deleted sources are reported and refused, never pinned', async () => {
    await call(C.WORLD_MAP_SOURCE_BIND, { projectId: P, worldMapId: 'wm-1', assetId: stlAssetId });
    const file = join(
      root,
      (
        client.getDb().prepare('SELECT storage_path FROM t_asset WHERE id = ?').get(stlAssetId) as {
          storage_path: string;
        }
      ).storage_path,
    );
    writeFileSync(file, V2); // same size, other bytes
    let list = await call(C.WORLD_MAP_SOURCE_LIST, { projectId: P, worldMapId: 'wm-1' });
    expect(list.bindings[0].content).toBe('CORRUPTED');
    expect(
      await rejection(call(C.WORLD_MAP_TERRAIN_NORMALIZE, { projectId: P, worldMapId: 'wm-1' })),
    ).toMatchObject({
      code: WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_ASSET_INTEGRITY_MISMATCH,
      message: '源文件内容已损坏，与素材记录不一致，无法标准化',
    });
    expect(
      await rejection(
        call(C.WORLD_MAP_SOURCE_BIND, { projectId: P, worldMapId: 'wm-2', assetId: stlAssetId }),
      ),
    ).toMatchObject({
      message: '源文件内容与素材记录不一致（可能已损坏）',
    });
    rmSync(file);
    list = await call(C.WORLD_MAP_SOURCE_LIST, { projectId: P, worldMapId: 'wm-1' });
    expect(list.bindings[0].content).toBe('MISSING');
    expect(
      await rejection(call(C.WORLD_MAP_TERRAIN_NORMALIZE, { projectId: P, worldMapId: 'wm-1' })),
    ).toMatchObject({
      message: '源文件缺失或无法读取，无法标准化',
    });
    expect(
      await rejection(call(C.WORLD_MAP_SOURCE_INSPECT, { projectId: P, assetId: stlAssetId })),
    ).toMatchObject({
      message: '源文件缺失或无法读取',
    });
    expect(client.getDb().prepare('SELECT COUNT(*) AS n FROM t_terrain_version').get()).toEqual({
      n: 0,
    });
  });

  it('legacy unpinned terrains stay LEGACY_UNPINNED until an explicit re-normalization', async () => {
    const asset = client
      .getDb()
      .prepare('SELECT hash_sha256 FROM t_asset WHERE id = ?')
      .get(stlAssetId) as { hash_sha256: string };
    client.getDb().exec(`
      INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version) VALUES ('legacy-t', '${P}', 'wm-2', 'NORMALIZED', '1.0.0');
      INSERT INTO t_terrain_source (id, project_id, terrain_id, source_asset_id, source_type, adapter_id, source_hash_sha256, normalization_version)
        VALUES ('legacy-s', '${P}', 'legacy-t', '${stlAssetId}', 'MODEL', 'STL', '${asset.hash_sha256}', '1.0.0');
    `);
    await call(C.WORLD_MAP_SOURCE_BIND, { projectId: P, worldMapId: 'wm-2', assetId: stlAssetId });
    const list = await call(C.WORLD_MAP_SOURCE_LIST, { projectId: P, worldMapId: 'wm-2' });
    expect(list).toMatchObject({ terrainId: 'legacy-t', currentTerrainVersionId: null });
    expect(list.bindings[0].pin.state).toBe('LEGACY_UNPINNED');
    expect(
      (await call(C.WORLD_MAP_TERRAIN_VALIDATE, { projectId: P, worldMapId: 'wm-2' }))
        .sourceProtection,
    ).toBe('LEGACY_UNPINNED');
    // listing / validating never rewrote it
    expect(
      client
        .getDb()
        .prepare(`SELECT COUNT(*) AS n FROM t_terrain_version WHERE terrain_id = 'legacy-t'`)
        .get(),
    ).toEqual({ n: 0 });
    const pinned = await call(C.WORLD_MAP_TERRAIN_NORMALIZE, {
      projectId: P,
      worldMapId: 'wm-2',
      expectedCurrentVersionId: null,
    });
    expect(pinned).toMatchObject({
      operation: 'RENORMALIZED',
      terrain: { terrainId: 'legacy-t', currentVersion: { versionNumber: 1 } },
    });
    expect(pinned.validation.sourceProtection).toBe('PINNED');
  });

  it('a FAILED terrain is re-normalized in place (no UNIQUE collision, same terrain id)', async () => {
    await call(C.WORLD_MAP_SOURCE_BIND, { projectId: P, worldMapId: 'wm-1', assetId: stlAssetId });
    const db = client.getDb();
    const binder = new WorldMap3DImportService(db, { projectRoot: root });
    const handoff = binder.getB07Handoff('wm-1', P);
    const broken = {
      ...handoff,
      sources: handoff.sources.map((s) => ({ ...s, descriptor: { ...s.descriptor, model: null } })),
    };
    expect(() =>
      new TerrainNormalizationService(db).normalizeTerrain({
        projectId: P,
        worldMapId: 'wm-1',
        handoff: broken,
      }),
    ).toThrow();
    const failed = db
      .prepare(
        `SELECT id, status FROM t_terrain WHERE world_map_id = 'wm-1' AND deleted_at IS NULL`,
      )
      .get() as { id: string; status: string };
    expect(failed.status).toBe('FAILED');
    expect(
      (await call(C.WORLD_MAP_TERRAIN_VALIDATE, { projectId: P, worldMapId: 'wm-1' })).state,
    ).toBe('ERROR');

    const retried = await call(C.WORLD_MAP_TERRAIN_NORMALIZE, { projectId: P, worldMapId: 'wm-1' });
    expect(retried).toMatchObject({
      operation: 'NORMALIZED',
      terrain: { terrainId: failed.id, status: 'NORMALIZED', currentVersion: { versionNumber: 1 } },
    });
    expect(
      db.prepare(`SELECT COUNT(*) AS n FROM t_terrain WHERE world_map_id = 'wm-1'`).get(),
    ).toEqual({ n: 1 });
  });

  it('close + reopen keeps bindings, pins and history', async () => {
    await call(C.WORLD_MAP_SOURCE_BIND, { projectId: P, worldMapId: 'wm-1', assetId: stlAssetId });
    await call(C.WORLD_MAP_TERRAIN_NORMALIZE, { projectId: P, worldMapId: 'wm-1' });
    dispose();
    client.dispose();
    client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    active = { projectId: P, sessionId: 's2', readOnly: false, projectRoot: root };
    register();
    const list = await call(C.WORLD_MAP_SOURCE_LIST, { projectId: P, worldMapId: 'wm-1' });
    expect(list.bindings[0]).toMatchObject({
      content: 'OK',
      pin: { state: 'PINNED_CURRENT', pinnedAssetVersionId: stlV1VersionId },
    });
  });

  it.each(['clone', 'import'] as const)(
    '%s carries bindings and pins to the copy',
    async (operation) => {
      await call(C.WORLD_MAP_SOURCE_BIND, {
        projectId: P,
        worldMapId: 'wm-1',
        assetId: stlAssetId,
      });
      await call(C.WORLD_MAP_TERRAIN_NORMALIZE, { projectId: P, worldMapId: 'wm-1' });
      const manifests = new ProjectManifestService();
      manifests.writeManifest(
        root,
        manifests.createManifestFromProject(new ProjectRepository(client.getDb()).findById(P)!),
      );
      const services = [
        new ProjectDuplicateService(),
        new ProjectBackupService(),
        new ProjectRestoreService(),
        new ProjectExportService(),
        new ProjectImportService(),
      ] as const;
      for (const reg of [
        registerAssetContributors,
        registerCharacterContributors,
        registerStoryContributors,
        registerLocationContributors,
        registerScreenplayContributors,
      ])
        reg(...services);
      const outputDir = join(caseDir, 'results');
      const result =
        operation === 'clone'
          ? await services[0].duplicate({
              sourceProjectId: P,
              sourceProjectRoot: root,
              targetParent: outputDir,
            })
          : await services[4].importProject({
              archivePath: (
                await services[3].exportProject({
                  projectRoot: root,
                  outputDir,
                  appVersion: '1.0.0',
                })
              ).exportPath,
              targetParent: outputDir,
            });
      const copy = new DatabaseClient({
        scope: DATABASE_SCOPES.PROJECT,
        directoryPath: result.projectRoot,
      });
      copy.connect();
      try {
        const db = copy.getDb();
        const copyProject = (
          db.prepare('SELECT id FROM t_project WHERE id NOT IN (?, ?)').get(P, 'other') as {
            id: string;
          }
        ).id;
        const map = (
          db
            .prepare(`SELECT id FROM t_world_map WHERE project_id = ? AND name = '主地图'`)
            .get(copyProject) as { id: string }
        ).id;
        const view = new WorldMapTerrainSourceService(db, {
          projectRoot: result.projectRoot,
        }).listSources(copyProject, map);
        expect(view.bindings).toHaveLength(1);
        expect(view.bindings[0]).toMatchObject({
          content: 'OK',
          pin: { state: 'PINNED_CURRENT', pinnedAssetVersionNumber: 1 },
        });
        expect(view.bindings[0]!.assetId).not.toBe(stlAssetId);
        expect(view.bindings[0]!.pin.pinnedAssetVersionId).not.toBe(stlV1VersionId);
        expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      } finally {
        copy.dispose();
      }
    },
  );

  it('sender / project / read-only checks; 2D World Map keeps working', async () => {
    const requests: Record<string, Record<string, unknown>> = {
      [C.WORLD_MAP_SOURCE_INSPECT]: { assetId: stlAssetId },
      [C.WORLD_MAP_SOURCE_BIND]: { worldMapId: 'wm-1', assetId: stlAssetId },
      [C.WORLD_MAP_SOURCE_UNBIND]: { referenceId: 'r' },
      [C.WORLD_MAP_SOURCE_LIST]: { worldMapId: 'wm-1' },
      [C.WORLD_MAP_TERRAIN_NORMALIZE]: { worldMapId: 'wm-1' },
    };
    for (const [channel, body] of Object.entries(requests)) {
      expect(
        await rejection(call(channel, { projectId: P, ...body }, { id: 'devtools' })),
      ).toMatchObject({ message: '请求来源无效' });
      expect((await rejection(call(channel, { projectId: 'other', ...body }))).code).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_CROSS_PROJECT_REFERENCE,
      );
    }
    expect(
      await rejection(
        call(C.WORLD_MAP_SOURCE_BIND, { projectId: P, worldMapId: 'wm-x', assetId: stlAssetId }),
      ),
    ).toMatchObject({ message: '世界地图不存在' });
    expect(
      await rejection(call(C.WORLD_MAP_SOURCE_BIND, { projectId: P, worldMapId: 'wm-1' })),
    ).toMatchObject({ message: '请求无效：缺少字段 assetId' });
    expect(
      await rejection(
        call(C.WORLD_MAP_TERRAIN_NORMALIZE, {
          projectId: P,
          worldMapId: 'wm-1',
          expectedCurrentVersionId: 5,
        }),
      ),
    ).toMatchObject({
      message: '请求无效：expectedCurrentVersionId 必须是字符串或 null',
    });
    expect(
      await rejection(
        call(C.WORLD_MAP_SOURCE_BIND, {
          projectId: P,
          worldMapId: 'wm-1',
          assetId: 'C:/Windows/system32/x.stl',
        }),
      ),
    ).toMatchObject({
      message: '素材不存在', // a path is just an unknown asset id: no file access
    });

    active = { ...active!, readOnly: true };
    for (const channel of [
      C.WORLD_MAP_SOURCE_BIND,
      C.WORLD_MAP_SOURCE_UNBIND,
      C.WORLD_MAP_TERRAIN_NORMALIZE,
    ]) {
      expect(await rejection(call(channel, { projectId: P, ...requests[channel] }))).toMatchObject({
        code: WORLD_MAP_ERROR_CODES.WORLD_MAP_READ_ONLY,
        message: '当前项目为只读，无法修改世界地图',
      });
    }
    expect(
      (await call(C.WORLD_MAP_SOURCE_INSPECT, { projectId: P, assetId: stlAssetId })).content.state,
    ).toBe('OK');
    expect(
      (await call(C.WORLD_MAP_SOURCE_LIST, { projectId: P, worldMapId: 'wm-1' })).bindings,
    ).toEqual([]);
    // 2D World Map
    expect(
      (await call(C.WORLD_MAP_LIST, { projectId: P })).records.map((m: any) => m.id).sort(),
    ).toEqual(['wm-1', 'wm-2']);
    expect(
      (await call(C.WORLD_MAP_PLACE_LIST, { projectId: P, worldMapId: 'wm-1' })).records.map(
        (p: any) => p.name,
      ),
    ).toEqual(['港口']);
  });
});
