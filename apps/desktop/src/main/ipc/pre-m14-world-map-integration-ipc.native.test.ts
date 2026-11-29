/**
 * Pre-M14: the nine World Map integration channels against REAL services (native)
 *
 * Only Electron's ipcMain is faked. Behind the real handlers: the real WorldMapAppService,
 * a real better-sqlite3 project database migrated by the production runner, a real asset
 * file, real B06 binding and B07 normalization. Verifies typed responses, persisted changes,
 * Chinese errors from the real services, the project boundary, the sender check and the
 * read-only restriction.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
} from '@hairuibo/database';
import { AssetService } from '@hairuibo/asset-core';
import { WORLD_MAP_ERROR_CODES, LOCATION_ERROR_CODES } from '@hairuibo/error-codes';
import { WORLD_MAP_CHANNELS as C, WORLD_MAP_INTEGRATION_CHANNELS } from '@hairuibo/ipc-contracts';
import {
  createSpatialObject,
  sceneToArray,
  type SpatialObject,
  type SpatialScene,
} from '@hairuibo/shared-types';
import { registerWorldMapHandlers } from './world-map-handlers';
import { WorldMapIpcError, type ActiveProjectRef } from './world-map-ipc-guard';

const TMP_BASE = resolve('../../.tmp/pre-m14-impl/ipc');
const P = 'p1';
const WINDOW = { id: 'main-window' };

function stl(): Uint8Array {
  const bytes = new Uint8Array(134);
  new DataView(bytes.buffer).setUint32(80, 1, true);
  [0, 1, 0, 0, 0, 0, 10, 0, 0, 0, 0, 10].forEach((f, i) =>
    new DataView(bytes.buffer).setFloat32(84 + i * 4, f, true),
  );
  return bytes;
}

async function rejection(promise: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await promise;
  } catch (error) {
    if (!(error instanceof WorldMapIpcError)) throw error;
    return JSON.parse(error.message) as { code: string; message: string };
  }
  throw new Error('expected a rejection');
}

describe('Pre-M14 World Map integration IPC → real services (native)', () => {
  let caseDir: string;
  let root: string;
  let client: DatabaseClient;
  let active: ActiveProjectRef | null;
  let dispose: () => void;
  let terrainId: string;

  const call = (channel: string, request: unknown, sender: unknown = WINDOW): Promise<any> =>
    handlerMap.get(channel)!({ sender }, request);

  beforeEach(() => {
    handlerMap.clear();
    mkdirSync(TMP_BASE, { recursive: true });
    caseDir = mkdtempSync(join(TMP_BASE, 'case-'));
    root = join(caseDir, 'project');
    client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    const db = client.getDb();
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    db.exec(`
      INSERT INTO t_project (id, name, type, storage_path) VALUES ('${P}', 'P', 'FILM', '/p'), ('p2', 'Q', 'FILM', '/q');
      INSERT INTO t_story (id, project_id, title) VALUES ('story-1', '${P}', '作品一'), ('story-2', '${P}', '作品二'), ('story-x', 'p2', '他人作品');
      INSERT INTO t_story_act (id, project_id, story_id) VALUES ('act', '${P}', 'story-1');
      INSERT INTO t_story_sequence (id, project_id, act_id) VALUES ('seq', '${P}', 'act');
      INSERT INTO t_location (id, project_id, name, type, indoor_outdoor) VALUES ('loc-1', '${P}', '城堡大厅', 'ROOM', 'INDOOR');
      INSERT INTO t_story_scene (id, project_id, sequence_id, title, location_id) VALUES ('scene-1', '${P}', 'seq', '第一场', 'loc-1');
      INSERT INTO t_world_map (id, project_id, name) VALUES ('wm-1', '${P}', '世界'), ('wm-2', '${P}', '副图'), ('wm-x', 'p2', '他人地图');
      INSERT INTO t_region (id, project_id, world_map_id, name) VALUES ('region-1', '${P}', 'wm-1', '北境');
      INSERT INTO t_spatial_area (id, project_id, world_map_id, region_id, name, extent_json) VALUES ('area-1', '${P}', 'wm-1', 'region-1', '王城', '{"minX":0,"minY":0,"maxX":40,"maxY":20}');
      UPDATE t_location SET spatial_area_id = 'area-1' WHERE id = 'loc-1';
      INSERT INTO t_place (id, project_id, world_map_id, region_id, name, type, position_json, location_id, location_provenance) VALUES ('pl-1', '${P}', 'wm-1', 'region-1', '城堡', 'LANDMARK', '{"x":100,"y":50,"z":12}', 'loc-1', 'LINKED');
      INSERT INTO t_place (id, project_id, world_map_id, name, type) VALUES ('pl-unplaced', '${P}', 'wm-1', '传说之地', 'LANDMARK');
    `);
    const bytes = stl();
    mkdirSync(join(root, 'assets'), { recursive: true });
    writeFileSync(join(root, 'assets/t.stl'), bytes);
    const hash = createHash('sha256').update(bytes).digest('hex');
    const { assetId } = new AssetService(db).import(
      P,
      'assets/t.stl',
      't.stl',
      'model/stl',
      bytes.length,
      hash,
      'OTHER',
      'assets/t.stl',
    );
    const binder = new WorldMap3DImportService(db, { projectRoot: root });
    binder.bindSource({ projectId: P, worldMapId: 'wm-1', assetId });
    terrainId = new TerrainNormalizationService(db).normalizeTerrain({
      projectId: P,
      worldMapId: 'wm-1',
      handoff: binder.getB07Handoff('wm-1', P),
    }).terrain.id;
    db.prepare(`UPDATE t_place SET terrain_id = ? WHERE id = 'pl-1'`).run(terrainId);

    active = { projectId: P, sessionId: 's1', readOnly: false, projectRoot: root };
    dispose = registerWorldMapHandlers({
      getActiveProject: () => active,
      getProjectDb: () => client.getDb(),
      getGlobalDb: () => Promise.reject(new Error('Global DB must not be opened')),
      createApp: (db, session) => new WorldMapAppService(db, { projectRoot: session.projectRoot }),
      isTrustedSender: (sender) => sender === WINDOW,
    });
  });

  afterEach(() => {
    dispose();
    client.dispose();
    if (!caseDir.startsWith(TMP_BASE + sep)) throw new Error('unsafe cleanup path');
    rmSync(caseDir, { recursive: true, force: true });
  });

  it('renderer-load: typed metadata view; view3d READY (read-only preview), terrainEditing3d NOT_IMPLEMENTED', async () => {
    const view = await call(C.WORLD_MAP_RENDERER_LOAD, { projectId: P, worldMapId: 'wm-1' });
    expect(Object.keys(view).sort()).toEqual(
      [
        'capabilities',
        'contractVersion',
        'mapFrame',
        'terrain',
        'terrainFrame',
        'validation',
        'workId',
        'worldMap',
      ].sort(),
    );
    expect(view.worldMap.id).toBe('wm-1');
    expect(view.capabilities).toEqual({
      map2d: 'READY',
      terrainData: 'READY',
      view3d: 'READY',
      terrainEditing3d: 'NOT_IMPLEMENTED',
      supportedTerrainSourceFormats: ['GLB', 'GLTF', 'OBJ', 'FBX', 'STL', 'HEIGHTMAP'],
    });
    expect(view.terrain.currentVersion.versionNumber).toBe(1);
    expect(view.terrain.placementIsDefault).toBe(true);
    expect(view.validation).toMatchObject({
      state: 'READY',
      sourceProtection: 'PINNED',
      contentVerified: false,
    });
    const empty = await call(C.WORLD_MAP_RENDERER_LOAD, { projectId: P, worldMapId: 'wm-2' });
    expect(empty.terrain).toBeNull();
    expect(empty.capabilities.terrainData).toBe('NOT_CONFIGURED');
    // view3d is Main's single constant, not a per-map verdict: the same READY with and without terrain
    expect(empty.capabilities.view3d).toBe('READY');
    expect(view.capabilities.view3d).toBe(empty.capabilities.view3d);
    expect(empty.capabilities.terrainEditing3d).toBe('NOT_IMPLEMENTED');
  });

  it('CR-06c contract: exactly the five declared capability fields; only view3d is widened', async () => {
    const view = await call(C.WORLD_MAP_RENDERER_LOAD, { projectId: P, worldMapId: 'wm-1' });
    expect(Object.keys(view.capabilities).sort()).toEqual(
      [
        'map2d',
        'supportedTerrainSourceFormats',
        'terrainData',
        'terrainEditing3d',
        'view3d',
      ].sort(),
    );
    expect(view.capabilities.map2d).toBe('READY');
    expect(['NOT_IMPLEMENTED', 'READY']).toContain(view.capabilities.view3d);
    // there is no 3D editing: never anything but the literal
    expect(view.capabilities.terrainEditing3d).toBe('NOT_IMPLEMENTED');
  });

  it('CR-07 spatial scene through the production handlers: save, load, stale revision, invalid scene, read-only, project boundary', async () => {
    let scene: SpatialScene = new Map();
    for (const [id, kind, parentId] of [
      ['ipc-bld-0001', 'BUILDING', null],
      ['ipc-flr-0001', 'FLOOR', 'ipc-bld-0001'],
      ['ipc-obs-0001', 'OBSTACLE', null],
    ] as const) {
      const r = createSpatialObject(scene, {
        id,
        projectId: P,
        worldMapId: 'wm-1',
        kind,
        parentId,
      });
      if (!r.ok) throw new Error(r.issue.message);
      scene = r.value;
    }
    const objects: SpatialObject[] = sceneToArray(scene);
    const saved = await call(C.WORLD_MAP_SPATIAL_SAVE, {
      projectId: P,
      worldMapId: 'wm-1',
      expectedRevision: 0,
      objects,
    });
    expect(saved.revision).toBe(1);
    const loaded = await call(C.WORLD_MAP_SPATIAL_LOAD, { projectId: P, worldMapId: 'wm-1' });
    expect(loaded).toEqual({ projectId: P, worldMapId: 'wm-1', revision: 1, objects });
    // a stale revision and an invalid scene change nothing
    expect(
      (
        await rejection(
          call(C.WORLD_MAP_SPATIAL_SAVE, {
            projectId: P,
            worldMapId: 'wm-1',
            expectedRevision: 0,
            objects: [],
          }),
        )
      ).code,
    ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_SPATIAL_REVISION_CONFLICT);
    const orphan = objects.filter((o) => o.id !== 'ipc-bld-0001');
    expect(
      (
        await rejection(
          call(C.WORLD_MAP_SPATIAL_SAVE, {
            projectId: P,
            worldMapId: 'wm-1',
            expectedRevision: 1,
            objects: orphan,
          }),
        )
      ).code,
    ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_SPATIAL_INVALID);
    expect(
      (await call(C.WORLD_MAP_SPATIAL_LOAD, { projectId: P, worldMapId: 'wm-1' })).objects,
    ).toEqual(objects);
    // the other (empty) map is untouched; a map of the wrong project is refused
    expect(
      (await call(C.WORLD_MAP_SPATIAL_LOAD, { projectId: P, worldMapId: 'wm-2' })).objects,
    ).toEqual([]);
    expect(
      (await rejection(call(C.WORLD_MAP_SPATIAL_LOAD, { projectId: 'p2', worldMapId: 'wm-1' })))
        .code,
    ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_CROSS_PROJECT_REFERENCE);
    // read-only project: loading still works, saving is refused and nothing changes
    active = { ...active!, readOnly: true };
    expect(
      (await call(C.WORLD_MAP_SPATIAL_LOAD, { projectId: P, worldMapId: 'wm-1' })).revision,
    ).toBe(1);
    expect(
      (
        await rejection(
          call(C.WORLD_MAP_SPATIAL_SAVE, {
            projectId: P,
            worldMapId: 'wm-1',
            expectedRevision: 1,
            objects: [],
          }),
        )
      ).code,
    ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_READ_ONLY);
    expect(
      (await call(C.WORLD_MAP_SPATIAL_LOAD, { projectId: P, worldMapId: 'wm-1' })).objects,
    ).toEqual(objects);
  });

  it('terrain-get / terrain-validate: real descriptor; validation re-reads the file', async () => {
    const terrain = await call(C.WORLD_MAP_TERRAIN_GET, { projectId: P, terrainId });
    expect(terrain).toMatchObject({ terrainId, worldMapId: 'wm-1', status: 'NORMALIZED' });
    expect(terrain.sources[0]).toMatchObject({ format: 'STL', sourceVersion: 1 });
    const report = await call(C.WORLD_MAP_TERRAIN_VALIDATE, { projectId: P, worldMapId: 'wm-1' });
    expect(report).toMatchObject({ state: 'READY', contentVerified: true, issues: [] });
    rmSync(join(root, 'assets/t.stl'));
    const broken = await call(C.WORLD_MAP_TERRAIN_VALIDATE, { projectId: P, worldMapId: 'wm-1' });
    expect(broken.state).toBe('ERROR');
    expect(broken.issues[0]).toMatchObject({ code: 'MISSING_ASSET', reason: 'ASSET_FILE_MISSING' });
  });

  it('terrain-placement-set persists, converts feature positions, and can be cleared', async () => {
    const placement = {
      contractVersion: '1.0.0',
      origin: { x: 100, y: 50, elevation: 2 },
      rotationDegrees: 0,
      scale: 1,
    };
    const saved = await call(C.WORLD_MAP_TERRAIN_PLACEMENT_SET, {
      projectId: P,
      terrainId,
      placement,
    });
    expect(saved.placement).toEqual(placement);
    expect(saved.placementIsDefault).toBe(false);
    expect(
      client.getDb().prepare('SELECT placement_json FROM t_terrain WHERE id = ?').get(terrainId),
    ).toEqual({ placement_json: JSON.stringify(placement) });
    // the 2D map data is untouched
    expect(
      client.getDb().prepare(`SELECT position_json FROM t_place WHERE id = 'pl-1'`).get(),
    ).toEqual({
      position_json: '{"x":100,"y":50,"z":12}',
    });
    const feature = await call(C.WORLD_MAP_FEATURE_RESOLVE, { projectId: P, featureId: 'pl-1' });
    expect(feature.terrainPoint).toEqual({ x: 0, y: 10, z: 0 });

    const invalid = await rejection(
      call(C.WORLD_MAP_TERRAIN_PLACEMENT_SET, {
        projectId: P,
        terrainId,
        placement: { ...placement, scale: 0 },
      }),
    );
    expect(invalid).toMatchObject({
      code: WORLD_MAP_ERROR_CODES.TERRAIN_PLACEMENT_INVALID,
      message: '地形放置参数无效：原点、旋转或缩放超出允许范围',
    });
    const cleared = await call(C.WORLD_MAP_TERRAIN_PLACEMENT_SET, {
      projectId: P,
      terrainId,
      placement: null,
    });
    expect(cleared.placementIsDefault).toBe(true);
  });

  it('feature-resolve: MapFeatureId → canonical Place with location, scene and terrain relations', async () => {
    const feature = await call(C.WORLD_MAP_FEATURE_RESOLVE, { projectId: P, featureId: 'pl-1' });
    expect(feature).toMatchObject({
      featureId: 'pl-1',
      featureType: 'LANDMARK',
      worldMapId: 'wm-1',
      canonical: { entity: 'PLACE', placeId: 'pl-1' },
      position: {
        frame: 'WORLD_MAP_LOGICAL_2D',
        kind: 'POINT',
        point: { x: 100, y: 50, elevation: 12 },
      },
      terrainPoint: { x: 100, y: 12, z: -50 },
    });
    expect(feature.relations).toEqual([
      { kind: 'IN_REGION', targetId: 'region-1', ownerId: null, label: null },
      { kind: 'AT_LOCATION', targetId: 'loc-1', ownerId: null, label: '城堡大厅' },
      { kind: 'LOCATION_SCENE', targetId: 'scene-1', ownerId: 'loc-1', label: '第一场' },
      { kind: 'ON_TERRAIN', targetId: terrainId, ownerId: null, label: null },
    ]);
    const unplaced = await call(C.WORLD_MAP_FEATURE_RESOLVE, {
      projectId: P,
      featureId: 'pl-unplaced',
    });
    expect(unplaced.position).toEqual({ frame: 'WORLD_MAP_LOGICAL_2D', kind: 'UNPLACED' });
    expect(unplaced.terrainPoint).toBeNull();
    expect(
      await rejection(call(C.WORLD_MAP_FEATURE_RESOLVE, { projectId: P, featureId: 'nope' })),
    ).toEqual({
      code: WORLD_MAP_ERROR_CODES.MAP_FEATURE_NOT_FOUND,
      message: '地图要素不存在',
      context: { featureId: 'nope' },
    });
  });

  it('location-transform: both existing anchors (Place and SpatialArea), in both frames', async () => {
    const transform = await call(C.WORLD_MAP_LOCATION_TRANSFORM, {
      projectId: P,
      locationId: 'loc-1',
    });
    expect(transform.locationName).toBe('城堡大厅');
    expect(transform.anchors).toEqual([
      expect.objectContaining({
        source: 'PLACE',
        sourceId: 'pl-1',
        pointSource: 'POSITION',
        terrainPoint: { x: 100, y: 12, z: -50 },
      }),
      expect.objectContaining({
        source: 'SPATIAL_AREA',
        sourceId: 'area-1',
        pointSource: 'EXTENT_CENTER',
        mapPoint: { x: 20, y: 10, elevation: null },
      }),
    ]);
    const missing = await rejection(
      call(C.WORLD_MAP_LOCATION_TRANSFORM, { projectId: P, locationId: 'nope' }),
    );
    expect(missing).toMatchObject({
      code: LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
      message: '场景地点不存在',
    });
  });

  it('work-link-set / list-by-work / work-link-clear persist one canonical map per link', async () => {
    const link = await call(C.WORLD_MAP_WORK_LINK_SET, {
      projectId: P,
      worldMapId: 'wm-1',
      workId: 'story-1',
    });
    expect(link).toMatchObject({ worldMapId: 'wm-1', workId: 'story-1' });
    await call(C.WORLD_MAP_WORK_LINK_SET, { projectId: P, worldMapId: 'wm-2', workId: 'story-1' });
    expect(
      await call(C.WORLD_MAP_WORK_LINK_SET, {
        projectId: P,
        worldMapId: 'wm-1',
        workId: 'story-1',
      }),
    ).toEqual(link);
    const listed = await call(C.WORLD_MAP_LIST_BY_WORK, { projectId: P, workId: 'story-1' });
    expect(listed.records.map((m: { id: string }) => m.id)).toEqual(['wm-1', 'wm-2']);
    expect(client.getDb().prepare('SELECT COUNT(*) AS n FROM t_world_map').get()).toEqual({ n: 3 }); // no copies

    const conflict = await rejection(
      call(C.WORLD_MAP_WORK_LINK_SET, { projectId: P, worldMapId: 'wm-1', workId: 'story-2' }),
    );
    expect(conflict).toMatchObject({
      code: WORLD_MAP_ERROR_CODES.WORLD_MAP_WORK_LINK_CONFLICT,
      message: '该地图已关联到其他作品，请先解除关联',
    });
    const foreign = await rejection(
      call(C.WORLD_MAP_WORK_LINK_SET, { projectId: P, worldMapId: 'wm-1', workId: 'story-x' }),
    );
    expect(foreign).toMatchObject({
      code: WORLD_MAP_ERROR_CODES.WORLD_MAP_WORK_NOT_FOUND,
      message: '作品不存在',
    });
    const foreignMap = await rejection(
      call(C.WORLD_MAP_WORK_LINK_SET, { projectId: P, worldMapId: 'wm-x', workId: 'story-1' }),
    );
    expect(foreignMap).toMatchObject({
      code: WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
      message: '世界地图不存在',
    });

    expect(
      (await call(C.WORLD_MAP_RENDERER_LOAD, { projectId: P, worldMapId: 'wm-1' })).workId,
    ).toBe('story-1');
    // a soft-deleted work no longer surfaces (link kept for restore, never a dangling id)
    client.getDb().prepare(`UPDATE t_story SET deleted_at = 'now' WHERE id = 'story-1'`).run();
    expect(
      (await call(C.WORLD_MAP_RENDERER_LOAD, { projectId: P, worldMapId: 'wm-1' })).workId,
    ).toBeNull();
    expect(
      await rejection(call(C.WORLD_MAP_LIST_BY_WORK, { projectId: P, workId: 'story-1' })),
    ).toMatchObject({
      code: WORLD_MAP_ERROR_CODES.WORLD_MAP_WORK_NOT_FOUND,
    });
    client.getDb().prepare(`UPDATE t_story SET deleted_at = NULL WHERE id = 'story-1'`).run();

    expect(await call(C.WORLD_MAP_WORK_LINK_CLEAR, { projectId: P, worldMapId: 'wm-1' })).toEqual({
      removed: true,
    });
    expect(await call(C.WORLD_MAP_WORK_LINK_CLEAR, { projectId: P, worldMapId: 'wm-1' })).toEqual({
      removed: false,
    });
    expect(
      client
        .getDb()
        .prepare(`SELECT COUNT(*) AS n FROM t_world_map_work_link WHERE world_map_id = 'wm-1'`)
        .get(),
    ).toEqual({ n: 0 });
  });

  it('project boundary, sender and read-only checks hold for all twenty-five integration channels (23 Pre-M14 + 2 CR-07 spatial)', async () => {
    const requests: Record<string, Record<string, unknown>> = {
      [C.WORLD_MAP_RENDERER_LOAD]: { worldMapId: 'wm-1' },
      [C.WORLD_MAP_SPATIAL_LOAD]: { worldMapId: 'wm-1' },
      [C.WORLD_MAP_SPATIAL_SAVE]: { worldMapId: 'wm-1', expectedRevision: 0, objects: [] },
      [C.WORLD_MAP_TERRAIN_GET]: { terrainId },
      [C.WORLD_MAP_TERRAIN_VALIDATE]: { worldMapId: 'wm-1' },
      [C.WORLD_MAP_TERRAIN_PLACEMENT_SET]: { terrainId, placement: null },
      [C.WORLD_MAP_FEATURE_RESOLVE]: { featureId: 'pl-1' },
      [C.WORLD_MAP_LOCATION_TRANSFORM]: { locationId: 'loc-1' },
      [C.WORLD_MAP_WORK_LINK_SET]: { worldMapId: 'wm-1', workId: 'story-1' },
      [C.WORLD_MAP_WORK_LINK_CLEAR]: { worldMapId: 'wm-1' },
      [C.WORLD_MAP_LIST_BY_WORK]: { workId: 'story-1' },
      // terrain binding bridge (behaviour: pre-m14-terrain-binding-ipc.native.test.ts)
      [C.WORLD_MAP_SOURCE_INSPECT]: { assetId: 'a' },
      [C.WORLD_MAP_SOURCE_BIND]: { worldMapId: 'wm-1', assetId: 'a' },
      [C.WORLD_MAP_SOURCE_UNBIND]: { referenceId: 'r' },
      [C.WORLD_MAP_SOURCE_LIST]: { worldMapId: 'wm-1' },
      [C.WORLD_MAP_TERRAIN_NORMALIZE]: { worldMapId: 'wm-1', expectedCurrentVersionId: null },
      // R-6 / R-13 (behaviour: pre-m14-world-map-image-elevation.native.test.ts)
      [C.WORLD_MAP_ELEVATION_MAPPING_GET]: { terrainId },
      [C.WORLD_MAP_ELEVATION_MAPPING_SET]: {
        terrainId,
        mapping: {
          minElevationMeters: 0,
          maxElevationMeters: 10,
          heightmapMinValue: 0,
          heightmapMaxValue: 255,
        },
      },
      [C.WORLD_MAP_ELEVATION_MAPPING_CLEAR]: { terrainId },
      [C.WORLD_MAP_BACKGROUND_GET]: { worldMapId: 'wm-1' },
      [C.WORLD_MAP_BACKGROUND_SET]: { worldMapId: 'wm-1', assetId: 'a' },
      [C.WORLD_MAP_BACKGROUND_CLEAR]: { worldMapId: 'wm-1' },
      [C.WORLD_MAP_REFERENCE_LIST]: { worldMapId: 'wm-1' },
      [C.WORLD_MAP_REFERENCE_ADD]: { worldMapId: 'wm-1', assetId: 'a' },
      [C.WORLD_MAP_REFERENCE_REMOVE]: { referenceId: 'r' },
    };
    expect(Object.keys(requests).sort()).toEqual(
      Object.values(WORLD_MAP_INTEGRATION_CHANNELS).sort(),
    );
    for (const [channel, body] of Object.entries(requests)) {
      expect((await rejection(call(channel, { projectId: 'p2', ...body }))).code).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_CROSS_PROJECT_REFERENCE,
      );
      expect(
        await rejection(call(channel, { projectId: P, ...body }, { id: 'devtools' })),
      ).toMatchObject({
        code: WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_SENDER_INVALID,
        message: '请求来源无效',
      });
    }
    active = { ...active!, readOnly: true };
    const writes = [
      C.WORLD_MAP_TERRAIN_PLACEMENT_SET,
      C.WORLD_MAP_WORK_LINK_SET,
      C.WORLD_MAP_WORK_LINK_CLEAR,
      C.WORLD_MAP_SOURCE_BIND,
      C.WORLD_MAP_SOURCE_UNBIND,
      C.WORLD_MAP_TERRAIN_NORMALIZE,
      C.WORLD_MAP_ELEVATION_MAPPING_SET,
      C.WORLD_MAP_ELEVATION_MAPPING_CLEAR,
      C.WORLD_MAP_BACKGROUND_SET,
      C.WORLD_MAP_BACKGROUND_CLEAR,
      C.WORLD_MAP_REFERENCE_ADD,
      C.WORLD_MAP_REFERENCE_REMOVE,
      C.WORLD_MAP_SPATIAL_SAVE,
    ];
    for (const channel of writes) {
      expect((await rejection(call(channel, { projectId: P, ...requests[channel] }))).code).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_READ_ONLY,
      );
    }
    expect(client.getDb().prepare('SELECT COUNT(*) AS n FROM t_world_map_work_link').get()).toEqual(
      { n: 0 },
    );
    // reads still work on a read-only project
    await expect(
      call(C.WORLD_MAP_RENDERER_LOAD, { projectId: P, worldMapId: 'wm-1' }),
    ).resolves.toBeDefined();
    // a terrain id from another project answers NOT_FOUND without revealing it
    client
      .getDb()
      .exec(
        `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version) VALUES ('t-x', 'p2', 'wm-x', 'NORMALIZED', '1.0.0')`,
      );
    expect(
      await rejection(call(C.WORLD_MAP_TERRAIN_GET, { projectId: P, terrainId: 't-x' })),
    ).toEqual({
      code: WORLD_MAP_ERROR_CODES.TERRAIN_NOT_FOUND,
      message: '地形不存在',
      context: { terrainId: 't-x' },
    });
  });
});
