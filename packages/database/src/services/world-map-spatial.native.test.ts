/**
 * CR-07 — spatial scene persistence (native better-sqlite3 + production MigrationRunner)
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  createSpatialObject,
  defaultRepresentation,
  deleteSpatialSubtree,
  moveWorld,
  reparentSpatialObject,
  replaceRepresentation,
  sceneFromObjects,
  sceneToArray,
  type CreateSpatialInput,
  type SpatialKind,
  type SpatialObject,
  type SpatialScene,
} from '@hairuibo/shared-types';
import { MigrationRunner } from '../migrations/migration-runner';
import { getMigrationsForScope } from '../migrations/builtin-migrations';
import { CR07_WORLD_MAP_SPATIAL_MIGRATION } from '../migrations/cr07-world-map-spatial-migration';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import { WorldMapSpatialService } from './world-map-spatial-service';

const PROJECT_MIGRATIONS = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
const P1 = 'p1';
const P2 = 'p2';
const M1 = 'wm-1';
const M1B = 'wm-1b';
const M2 = 'wm-2';

function seed(db: Database.Database): void {
  const ts = '2026-01-01T00:00:00.000Z';
  db.exec(`
    INSERT INTO t_project (id, name, type, storage_path) VALUES ('${P1}', 'P1', 'FILM', '/p1');
    INSERT INTO t_project (id, name, type, storage_path) VALUES ('${P2}', 'P2', 'FILM', '/p2');
  `);
  for (const [id, project] of [
    [M1, P1],
    [M1B, P1],
    [M2, P2],
  ] as const)
    db.prepare(
      `INSERT INTO t_world_map (id, project_id, name, extent_json, scale_json, created_at, updated_at)
       VALUES (?, ?, ?, '{"minX":0,"minY":0,"maxX":1000,"maxY":1000}', '{"metersPerUnit":1,"unit":"METER","label":null}', ?, ?)`,
    ).run(id, project, `map ${id}`, ts, ts);
  // one model asset per project (a future ASSET_MODEL representation may only reference its own project's)
  for (const [asset, version, project] of [
    ['asset-p1', 'asset-version-p1', P1],
    ['asset-p2', 'asset-version-p2', P2],
  ] as const) {
    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
       VALUES (?, ?, 'OTHER', 'chair.glb', 'model/gltf-binary', 'assets/chair.glb', 10, ?)`,
    ).run(asset, project, 'c'.repeat(64));
    db.prepare(
      `INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation)
       VALUES (?, ?, 1, 'assets/chair.glb', ?, 10, 'model/gltf-binary', 'IMPORT')`,
    ).run(version, asset, 'c'.repeat(64));
  }
}

let n = 0;
const oid = (): string => `spatial-${String(++n).padStart(8, '0')}`;
function add(
  scene: SpatialScene,
  project: string,
  map: string,
  kind: SpatialKind,
  extra: Partial<CreateSpatialInput> = {},
): SpatialScene {
  const r = createSpatialObject(scene, {
    id: oid(),
    projectId: project,
    worldMapId: map,
    kind,
    ...extra,
  });
  if (!r.ok) throw new Error(r.issue.message);
  return r.value;
}
interface HouseIds {
  b: string;
  f: string;
  r: string;
  t: string;
  o: string;
  rv: string;
}
function house(project = P1, map = M1): { objects: SpatialObject[]; ids: HouseIds } {
  const ids = { b: oid(), f: oid(), r: oid(), t: oid(), o: oid(), rv: oid() };
  let s: SpatialScene = new Map();
  s = add(s, project, map, 'BUILDING', {
    id: ids.b,
    transform: { position: { x: 100, y: 50, z: 2 }, rotation: { yaw: 90, pitch: 3, roll: -2 } },
  });
  s = add(s, project, map, 'FLOOR', {
    id: ids.f,
    parentId: ids.b,
    transform: { position: { x: 0, y: 0, z: 3 }, rotation: { yaw: 0, pitch: 0, roll: 0 } },
  });
  s = add(s, project, map, 'ROOM', {
    id: ids.r,
    parentId: ids.f,
    transform: { position: { x: 1, y: 0, z: 0.3 }, rotation: { yaw: 15, pitch: 0, roll: 0 } },
  });
  s = add(s, project, map, 'FURNITURE', {
    id: ids.t,
    parentId: ids.r,
    transform: { position: { x: 2, y: 0.5, z: 0 }, rotation: { yaw: 45, pitch: 0, roll: 0 } },
  });
  s = add(s, project, map, 'OBSTACLE', {
    id: ids.o,
    transform: { position: { x: -30, y: 10, z: 0.5 }, rotation: { yaw: 0, pitch: 0, roll: 0 } },
  });
  s = add(s, project, map, 'RIVER', { id: ids.rv });
  return { objects: sceneToArray(s), ids };
}
function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return undefined;
}
const E = WORLD_MAP_ERROR_CODES;

describe('CR-07 spatial scene persistence', () => {
  let db: Database.Database;
  let svc: WorldMapSpatialService;
  const count = (table: string): number =>
    (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    const result = new MigrationRunner().run(db, PROJECT_MIGRATIONS);
    expect(result.errors).toEqual([]);
    seed(db);
    svc = new WorldMapSpatialService(db);
  });
  afterEach(() => db.close());

  it('the migration is additive: two new tables, no existing table changed, down/up works', () => {
    expect(PROJECT_MIGRATIONS.map((m) => m.id)).toContain(CR07_WORLD_MAP_SPATIAL_MIGRATION.id);
    const tables = (): string[] =>
      (
        db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_world_map_spatial%' ORDER BY name",
          )
          .all() as { name: string }[]
      ).map((r) => r.name);
    expect(tables()).toEqual(['t_world_map_spatial_object', 't_world_map_spatial_scene']);
    db.exec(CR07_WORLD_MAP_SPATIAL_MIGRATION.down);
    expect(tables()).toEqual([]);
    expect(count('t_world_map')).toBe(3); // existing data untouched
    db.exec(CR07_WORLD_MAP_SPATIAL_MIGRATION.up);
    expect(tables()).toHaveLength(2);
  });

  it('a map with no scene loads as revision 0 and no objects', () => {
    expect(svc.load(P1, M1)).toEqual({ projectId: P1, worldMapId: M1, revision: 0, objects: [] });
  });

  it('save then load restores the exact scene: ids, hierarchy, transforms, sizes, representations, order', () => {
    const { objects } = house();
    const saved = svc.save({ projectId: P1, worldMapId: M1, expectedRevision: 0, objects });
    expect(saved.revision).toBe(1);
    const loaded = svc.load(P1, M1);
    expect(loaded.revision).toBe(1);
    expect(loaded.objects).toEqual(objects);
    // a second reader (fresh service on the same db) sees the same
    expect(new WorldMapSpatialService(db).load(P1, M1).objects).toEqual(objects);
  });

  it('optimistic revision: a stale save is rejected and changes nothing', () => {
    const { objects } = house();
    svc.save({ projectId: P1, worldMapId: M1, expectedRevision: 0, objects });
    const before = svc.load(P1, M1);
    expect(
      codeOf(() => svc.save({ projectId: P1, worldMapId: M1, expectedRevision: 0, objects: [] })),
    ).toBe(E.WORLD_MAP_SPATIAL_REVISION_CONFLICT);
    expect(svc.load(P1, M1)).toEqual(before);
    const ok = svc.save({ projectId: P1, worldMapId: M1, expectedRevision: 1, objects: [] });
    expect(ok.revision).toBe(2);
    expect(ok.objects).toEqual([]);
  });

  it('rejects invalid scenes atomically: cycles, parent kinds, duplicates, bad numbers, foreign objects', () => {
    const { objects, ids } = house();
    svc.save({ projectId: P1, worldMapId: M1, expectedRevision: 0, objects });
    const before = svc.load(P1, M1);
    const bad = (mut: (o: SpatialObject[]) => SpatialObject[]): string | undefined =>
      codeOf(() =>
        svc.save({
          projectId: P1,
          worldMapId: M1,
          expectedRevision: 1,
          objects: mut([...objects]),
        }),
      );
    expect(bad((o) => o.map((x) => (x.id === ids.b ? { ...x, parentId: ids.f } : x)))).toBe(
      E.WORLD_MAP_SPATIAL_INVALID,
    ); // cycle
    expect(bad((o) => o.map((x) => (x.id === ids.t ? { ...x, parentId: ids.b } : x)))).toBe(
      E.WORLD_MAP_SPATIAL_INVALID,
    ); // kind
    expect(bad((o) => [...o, o[0]!])).toBe(E.WORLD_MAP_SPATIAL_INVALID); // duplicate id
    expect(
      bad((o) =>
        o.map((x) =>
          x.id === ids.o
            ? {
                ...x,
                transform: { ...x.transform, position: { ...x.transform.position, x: Number.NaN } },
              }
            : x,
        ),
      ),
    ).toBe(E.WORLD_MAP_SPATIAL_INVALID);
    expect(
      bad((o) => o.map((x) => (x.id === ids.o ? { ...x, size: { x: 0, y: 1, z: 1 } } : x))),
    ).toBe(E.WORLD_MAP_SPATIAL_INVALID);
    expect(bad((o) => o.map((x) => (x.id === ids.o ? { ...x, projectId: P2 } : x)))).toBe(
      E.WORLD_MAP_SPATIAL_INVALID,
    ); // foreign project
    expect(bad((o) => o.filter((x) => x.id !== ids.f))).toBe(E.WORLD_MAP_SPATIAL_INVALID); // orphaned room
    expect(svc.load(P1, M1)).toEqual(before);
    expect(count('t_world_map_spatial_object')).toBe(objects.length);
  });

  it('cross-project and cross-map isolation', () => {
    const { objects } = house();
    svc.save({ projectId: P1, worldMapId: M1, expectedRevision: 0, objects });
    // project 2 cannot read or write project 1's map
    expect(codeOf(() => svc.load(P2, M1))).toBeDefined();
    expect(
      codeOf(() => svc.save({ projectId: P2, worldMapId: M1, expectedRevision: 0, objects: [] })),
    ).toBeDefined();
    // an id that belongs to another map can never be taken over
    const stolen = objects.map((o) => ({ ...o, worldMapId: M1B }));
    expect(
      codeOf(() =>
        svc.save({ projectId: P1, worldMapId: M1B, expectedRevision: 0, objects: stolen }),
      ),
    ).toBe(E.WORLD_MAP_SPATIAL_INVALID);
    expect(svc.load(P1, M1B).objects).toEqual([]);
    expect(svc.load(P1, M1).objects).toEqual(objects);
    // project 2 has its own scene
    const other = house(P2, M2);
    svc.save({ projectId: P2, worldMapId: M2, expectedRevision: 0, objects: other.objects });
    expect(svc.load(P2, M2).objects).toEqual(other.objects);
    expect(svc.load(P1, M1).objects).toEqual(objects);
  });

  it('keeps a child that is re-parented while its old parent is deleted in the same save', () => {
    const { objects, ids } = house();
    // add a second room under the same floor, then move the furniture there and delete the first room
    let s = sceneFromObjects(objects);
    const r2 = oid();
    s = add(s, P1, M1, 'ROOM', {
      id: r2,
      parentId: ids.f,
      transform: { position: { x: -3, y: 2, z: 0.3 }, rotation: { yaw: 0, pitch: 0, roll: 0 } },
    });
    svc.save({ projectId: P1, worldMapId: M1, expectedRevision: 0, objects: sceneToArray(s) });
    const re = reparentSpatialObject(s, ids.t, r2);
    expect(re.ok).toBe(true);
    if (!re.ok) return;
    const del = deleteSpatialSubtree(new Map([...re.value].filter(([k]) => k !== ids.t)), ids.r);
    expect(del.ok).toBe(true);
    if (!del.ok) return;
    const finalScene = new Map(del.value);
    finalScene.set(ids.t, re.value.get(ids.t)!);
    const saved = svc.save({
      projectId: P1,
      worldMapId: M1,
      expectedRevision: 1,
      objects: sceneToArray(finalScene),
    });
    const kept = saved.objects.find((o) => o.id === ids.t);
    expect(kept?.parentId).toBe(r2);
    expect(saved.objects.some((o) => o.id === ids.r)).toBe(false);
  });

  it('deleting a subtree in the draft deletes it in the database on save; created_at survives saves', () => {
    const { objects, ids } = house();
    svc.save({ projectId: P1, worldMapId: M1, expectedRevision: 0, objects });
    const created = (id: string): string =>
      (
        db.prepare('SELECT created_at FROM t_world_map_spatial_object WHERE id = ?').get(id) as {
          created_at: string;
        }
      ).created_at;
    const before = created(ids.o);
    const del = deleteSpatialSubtree(sceneFromObjects(objects), ids.b);
    expect(del.ok).toBe(true);
    if (!del.ok) return;
    const saved = svc.save({
      projectId: P1,
      worldMapId: M1,
      expectedRevision: 1,
      objects: sceneToArray(del.value),
    });
    expect(saved.objects.map((o) => o.id).sort()).toEqual([ids.o, ids.rv].sort());
    expect(created(ids.o)).toBe(before);
  });

  it('moving a parent persists only the parent; children keep their local transforms', () => {
    const { objects, ids } = house();
    svc.save({ projectId: P1, worldMapId: M1, expectedRevision: 0, objects });
    const moved = moveWorld(sceneFromObjects(objects), ids.b, { x: 900, y: 10 });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    const saved = svc.save({
      projectId: P1,
      worldMapId: M1,
      expectedRevision: 1,
      objects: sceneToArray(moved.value),
    });
    const by = new Map(saved.objects.map((o) => [o.id, o]));
    expect(by.get(ids.b)!.transform.position.x).toBe(900);
    expect(by.get(ids.r)!.transform).toEqual(objects.find((o) => o.id === ids.r)!.transform);
    expect(by.get(ids.t)!.transform).toEqual(objects.find((o) => o.id === ids.t)!.transform);
  });

  it('a future model reference is stored as soft references and replacing the representation keeps identity', () => {
    const { objects, ids } = house();
    svc.save({ projectId: P1, worldMapId: M1, expectedRevision: 0, objects });
    const refs = (id: string): unknown =>
      db
        .prepare('SELECT asset_id, asset_version_id FROM t_world_map_spatial_object WHERE id = ?')
        .get(id);
    expect(refs(ids.t)).toEqual({ asset_id: null, asset_version_id: null });
    const r = replaceRepresentation(sceneFromObjects(objects), ids.t, {
      type: 'ASSET_MODEL',
      assetId: 'asset-p1',
      assetVersionId: 'asset-version-p1',
      fallbackShape: 'BOX',
      color: '#aa5533',
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const saved = svc.save({
      projectId: P1,
      worldMapId: M1,
      expectedRevision: 1,
      objects: sceneToArray(r.value),
    });
    expect(refs(ids.t)).toEqual({ asset_id: 'asset-p1', asset_version_id: 'asset-version-p1' });
    const after = saved.objects.find((o) => o.id === ids.t)!;
    const before = objects.find((o) => o.id === ids.t)!;
    expect({ ...after, representation: before.representation }).toEqual(before); // only the representation changed
    expect(after.representation.type).toBe('ASSET_MODEL');
  });

  it("rejects a model reference to another project's asset or to a missing version", () => {
    const { objects, ids } = house();
    const ref = (assetId: string, assetVersionId: string) =>
      replaceRepresentation(sceneFromObjects(objects), ids.t, {
        type: 'ASSET_MODEL',
        assetId,
        assetVersionId,
        fallbackShape: 'BOX',
        color: '#aa5533',
      });
    for (const [asset, version] of [
      ['asset-p2', 'asset-version-p2'], // another project's asset
      ['asset-p1', 'asset-version-p2'], // a version of another asset
      ['asset-p1', 'no-such-version'],
    ] as const) {
      const r = ref(asset, version);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(
        codeOf(() =>
          svc.save({
            projectId: P1,
            worldMapId: M1,
            expectedRevision: 0,
            objects: sceneToArray(r.value),
          }),
        ),
      ).toBe(E.WORLD_MAP_SPATIAL_INVALID);
    }
    expect(svc.load(P1, M1).objects).toEqual([]);
  });

  it('never trusts the caller schema version and detects damaged rows instead of dropping them', () => {
    const { objects, ids } = house();
    svc.save({
      projectId: P1,
      worldMapId: M1,
      expectedRevision: 0,
      objects: objects.map((o) => ({ ...o, schemaVersion: 1 as const })),
    });
    db.prepare('UPDATE t_world_map_spatial_object SET representation_json = ? WHERE id = ?').run(
      '{not json',
      ids.o,
    );
    expect(codeOf(() => svc.load(P1, M1))).toBe(E.WORLD_MAP_SPATIAL_INTEGRITY_FAILED);
    db.prepare('UPDATE t_world_map_spatial_object SET representation_json = ? WHERE id = ?').run(
      JSON.stringify(defaultRepresentation('OBSTACLE')),
      ids.o,
    );
    db.prepare('UPDATE t_world_map_spatial_object SET parent_id = NULL WHERE id = ?').run(ids.r); // a room without a floor
    expect(codeOf(() => svc.load(P1, M1))).toBe(E.WORLD_MAP_SPATIAL_INTEGRITY_FAILED);
    expect(count('t_world_map_spatial_object')).toBe(objects.length); // nothing was deleted
  });

  it('deleting a world map or a project cascades to its scene; other scenes and terrain data are untouched', () => {
    const a = house();
    const b = house(P2, M2);
    svc.save({ projectId: P1, worldMapId: M1, expectedRevision: 0, objects: a.objects });
    svc.save({ projectId: P2, worldMapId: M2, expectedRevision: 0, objects: b.objects });
    const terrainBefore = db.prepare('SELECT COUNT(*) AS n FROM t_terrain').get();
    db.prepare('DELETE FROM t_world_map WHERE id = ?').run(M1);
    expect(count('t_world_map_spatial_object')).toBe(b.objects.length);
    expect(count('t_world_map_spatial_scene')).toBe(1);
    db.prepare('DELETE FROM t_project WHERE id = ?').run(P2);
    expect(count('t_world_map_spatial_object')).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_terrain').get()).toEqual(terrainBefore);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });
});
