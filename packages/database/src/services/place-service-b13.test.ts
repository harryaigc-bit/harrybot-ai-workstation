/**
 * M08-B13 PlaceService tests (real production migrations)
 *
 * A. Create + defaults
 * B. Field validation (name, type, position)
 * C. Relation validation (region, location, provenance, terrain, terrain region)
 * D. Duplicate guard
 * E. Update semantics
 * F. Project / map isolation
 * G. Soft delete / restore, listing
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import { PLACE_TYPES } from '@hairuibo/shared-types';
import { PlaceService } from './place-service';
import {
  createMigratedProjectDb,
  foreignKeyViolations,
  initSqlJsOnce,
  insertPlace,
  insertProject,
  insertTerrainWithRegions,
  insertWorldMap,
  type BetterSqlite3Database,
} from '../test-helpers/world-map-fixtures';

const P = 'proj-1';
const P2 = 'proj-2';
const WM = 'wm-1';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof HairuiboError) return e.code;
    throw e;
  }
  throw new Error('expected a HairuiboError');
}

function insertLocation(db: BetterSqlite3Database, id: string, projectId = P): void {
  db.prepare(
    `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor) VALUES (?, ?, ?, 'BUILDING_ENTRANCE', 'INDOOR')`,
  ).run(id, projectId, `Location ${id}`);
}

function insertRegion(db: BetterSqlite3Database, id: string, worldMapId = WM, projectId = P): void {
  db.prepare(
    `INSERT INTO t_region (id, project_id, world_map_id, name, type) VALUES (?, ?, ?, ?, 'ZONE')`,
  ).run(id, projectId, worldMapId, `Region ${id}`);
}

describe('M08-B13 PlaceService', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  let db: BetterSqlite3Database;
  let svc: PlaceService;

  beforeEach(() => {
    db = createMigratedProjectDb();
    insertProject(db, P);
    insertProject(db, P2);
    insertWorldMap(db, { id: WM, projectId: P });
    insertWorldMap(db, { id: 'wm-2', projectId: P });
    insertWorldMap(db, { id: 'wm-p2', projectId: P2 });
    svc = new PlaceService(db as any);
  });

  describe('A. create', () => {
    it('creates a place with a UUID id, defaults and a trimmed name', () => {
      const p = svc.createPlace({ projectId: P, worldMapId: WM, name: '  Old Mill  ' });
      expect(p.id).toMatch(UUID_RE);
      expect(p).toMatchObject({
        name: 'Old Mill',
        type: 'CUSTOM',
        position: null,
        locationId: null,
        locationProvenance: null,
        regionId: null,
        terrainId: null,
        terrainRegionId: null,
        sortOrder: 0,
        deletedAt: null,
      });
    });

    it('accepts every built-in place type', () => {
      for (const type of PLACE_TYPES) {
        expect(() =>
          svc.createPlace({ projectId: P, worldMapId: WM, name: `n-${type}`, type }),
        ).not.toThrow();
      }
    });

    it('stores position, description and metadata', () => {
      const p = svc.createPlace({
        projectId: P,
        worldMapId: WM,
        name: 'Bridge',
        type: 'BRIDGE',
        position: { x: 10, y: 20, z: 3 },
        description: 'stone',
        metadata: '{"a":1}',
        sortOrder: 4,
      });
      expect(p.position).toEqual({ x: 10, y: 20, z: 3 });
      expect(p).toMatchObject({ description: 'stone', metadata: '{"a":1}', sortOrder: 4 });
    });
  });

  describe('B. field validation', () => {
    const base = { projectId: P, worldMapId: WM };

    it('rejects an empty / whitespace / non-string name', () => {
      for (const name of ['', '   ', undefined as any, null as any, 5 as any]) {
        expect(code(() => svc.createPlace({ ...base, name }))).toBe(
          WORLD_MAP_ERROR_CODES.PLACE_NAME_EMPTY,
        );
      }
    });

    it('rejects an unknown type', () => {
      expect(code(() => svc.createPlace({ ...base, name: 'x', type: 'PORTAL' as any }))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_TYPE_INVALID,
      );
    });

    it('rejects malformed positions', () => {
      for (const position of [
        { x: Number.NaN, y: 1 },
        { x: 1, y: Number.POSITIVE_INFINITY },
        { x: 1 } as any,
        { x: 1, y: 1, z: Number.NaN },
        'nowhere' as any,
      ]) {
        expect(code(() => svc.createPlace({ ...base, name: 'x', position }))).toBe(
          WORLD_MAP_ERROR_CODES.PLACE_POSITION_INVALID,
        );
      }
    });

    it('rejects positions outside the map extent but allows the border', () => {
      expect(code(() => svc.createPlace({ ...base, name: 'x', position: { x: 101, y: 5 } }))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_POSITION_INVALID,
      );
      expect(() =>
        svc.createPlace({ ...base, name: 'edge', position: { x: 100, y: 0 } }),
      ).not.toThrow();
    });

    it('accepts any position when the map has no extent', () => {
      insertWorldMap(db, { id: 'wm-free', projectId: P, extent: null });
      expect(() =>
        svc.createPlace({
          projectId: P,
          worldMapId: 'wm-free',
          name: 'far',
          position: { x: 1e6, y: -1e6 },
        }),
      ).not.toThrow();
    });

    it('unknown world map → WORLD_MAP_NOT_FOUND; failed create writes nothing', () => {
      expect(code(() => svc.createPlace({ projectId: P, worldMapId: 'nope', name: 'x' }))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
      );
      expect((db.prepare('SELECT COUNT(*) AS c FROM t_place').get() as any).c).toBe(0);
    });
  });

  describe('C. relation validation', () => {
    it('region must be on the same map and project', () => {
      insertRegion(db, 'r-ok');
      insertRegion(db, 'r-other-map', 'wm-2');
      insertRegion(db, 'r-p2', 'wm-p2', P2);
      expect(() =>
        svc.createPlace({ projectId: P, worldMapId: WM, name: 'a', regionId: 'r-ok' }),
      ).not.toThrow();
      for (const regionId of ['r-other-map', 'r-p2', 'ghost']) {
        expect(
          code(() =>
            svc.createPlace({ projectId: P, worldMapId: WM, name: `b-${regionId}`, regionId }),
          ),
        ).toBe(WORLD_MAP_ERROR_CODES.PLACE_REGION_MISMATCH);
      }
    });

    it('location must exist in the same project; provenance defaults to MANUAL', () => {
      insertLocation(db, 'loc-1');
      insertLocation(db, 'loc-p2', P2);
      const p = svc.createPlace({ projectId: P, worldMapId: WM, name: 'a', locationId: 'loc-1' });
      expect(p.locationProvenance).toBe('MANUAL');
      expect(
        code(() =>
          svc.createPlace({ projectId: P, worldMapId: WM, name: 'b', locationId: 'ghost' }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.PLACE_LOCATION_NOT_FOUND);
      expect(
        code(() =>
          svc.createPlace({ projectId: P, worldMapId: WM, name: 'c', locationId: 'loc-p2' }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.PLACE_PROJECT_MISMATCH);
    });

    it('provenance must be built-in and requires a location', () => {
      insertLocation(db, 'loc-1');
      expect(
        code(() =>
          svc.createPlace({
            projectId: P,
            worldMapId: WM,
            name: 'a',
            locationId: 'loc-1',
            locationProvenance: 'MAGIC' as any,
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.PLACE_LOCATION_PROVENANCE_INVALID);
      expect(
        code(() =>
          svc.createPlace({
            projectId: P,
            worldMapId: WM,
            name: 'b',
            locationProvenance: 'COPIED',
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.PLACE_LOCATION_PROVENANCE_INVALID);
      expect(
        svc.createPlace({
          projectId: P,
          worldMapId: WM,
          name: 'c',
          locationId: 'loc-1',
          locationProvenance: 'COPIED',
        }).locationProvenance,
      ).toBe('COPIED');
    });

    it('terrain must be on the same map; terrain region must belong to that terrain', () => {
      insertTerrainWithRegions(db, { regions: [{ id: 'tr-1', extent: null, passability: null }] });
      insertTerrainWithRegions(db, {
        worldMapId: 'wm-2',
        terrainId: 'terrain-2',
        regions: [{ id: 'tr-2', extent: null, passability: null }],
      });
      const ok = svc.createPlace({
        projectId: P,
        worldMapId: WM,
        name: 'ok',
        terrainId: 'terrain-1',
        terrainRegionId: 'tr-1',
      });
      expect(ok.terrainId).toBe('terrain-1');
      expect(
        code(() =>
          svc.createPlace({ projectId: P, worldMapId: WM, name: 'a', terrainId: 'terrain-2' }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.PLACE_TERRAIN_MISMATCH);
      expect(
        code(() =>
          svc.createPlace({ projectId: P, worldMapId: WM, name: 'b', terrainId: 'ghost' }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.PLACE_TERRAIN_MISMATCH);
      expect(
        code(() =>
          svc.createPlace({
            projectId: P,
            worldMapId: WM,
            name: 'c',
            terrainId: 'terrain-1',
            terrainRegionId: 'tr-2',
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.PLACE_TERRAIN_REGION_MISMATCH);
      expect(
        code(() =>
          svc.createPlace({ projectId: P, worldMapId: WM, name: 'd', terrainRegionId: 'tr-1' }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.PLACE_TERRAIN_REGION_MISMATCH);
    });
  });

  describe('D. duplicate guard', () => {
    it('rejects the same name+type on a map, case-insensitively', () => {
      svc.createPlace({ projectId: P, worldMapId: WM, name: 'Tavern', type: 'BUILDING_ENTRANCE' });
      expect(
        code(() =>
          svc.createPlace({
            projectId: P,
            worldMapId: WM,
            name: ' tavern ',
            type: 'BUILDING_ENTRANCE',
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.PLACE_DUPLICATE_IN_WORLD_MAP);
    });

    it('allows the same name with a different type, or on another map', () => {
      svc.createPlace({ projectId: P, worldMapId: WM, name: 'Tavern', type: 'BUILDING_ENTRANCE' });
      expect(() =>
        svc.createPlace({ projectId: P, worldMapId: WM, name: 'Tavern', type: 'ROAD' }),
      ).not.toThrow();
      expect(() =>
        svc.createPlace({
          projectId: P,
          worldMapId: 'wm-2',
          name: 'Tavern',
          type: 'BUILDING_ENTRANCE',
        }),
      ).not.toThrow();
    });

    it('a soft-deleted place does not block its name', () => {
      const a = svc.createPlace({
        projectId: P,
        worldMapId: WM,
        name: 'Tavern',
        type: 'BUILDING_ENTRANCE',
      });
      svc.deletePlace(a.id, P);
      expect(() =>
        svc.createPlace({
          projectId: P,
          worldMapId: WM,
          name: 'Tavern',
          type: 'BUILDING_ENTRANCE',
        }),
      ).not.toThrow();
    });

    it('renaming into a duplicate is rejected; renaming to itself is fine', () => {
      svc.createPlace({ projectId: P, worldMapId: WM, name: 'A', type: 'BUILDING_ENTRANCE' });
      const b = svc.createPlace({
        projectId: P,
        worldMapId: WM,
        name: 'B',
        type: 'BUILDING_ENTRANCE',
      });
      expect(code(() => svc.updatePlace(b.id, P, { name: 'a' }))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_DUPLICATE_IN_WORLD_MAP,
      );
      expect(() => svc.updatePlace(b.id, P, { name: 'B' })).not.toThrow();
    });

    it('restoring into a now-duplicated name is rejected', () => {
      const a = svc.createPlace({
        projectId: P,
        worldMapId: WM,
        name: 'A',
        type: 'BUILDING_ENTRANCE',
      });
      svc.deletePlace(a.id, P);
      svc.createPlace({ projectId: P, worldMapId: WM, name: 'A', type: 'BUILDING_ENTRANCE' });
      expect(code(() => svc.restorePlace(a.id, P))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_DUPLICATE_IN_WORLD_MAP,
      );
    });
  });

  describe('E. update semantics', () => {
    it('patches only the given fields and keeps the id', () => {
      const a = svc.createPlace({
        projectId: P,
        worldMapId: WM,
        name: 'A',
        position: { x: 1, y: 1 },
        description: 'd',
      });
      const u = svc.updatePlace(a.id, P, { position: { x: 5, y: 6 } });
      expect(u.id).toBe(a.id);
      expect(u.position).toEqual({ x: 5, y: 6 });
      expect(u.name).toBe('A');
      expect(u.description).toBe('d');
    });

    it('position can be cleared with null', () => {
      const a = svc.createPlace({
        projectId: P,
        worldMapId: WM,
        name: 'A',
        position: { x: 1, y: 1 },
      });
      expect(svc.updatePlace(a.id, P, { position: null }).position).toBeNull();
    });

    it('validates updates like creates (name, type, position, relations)', () => {
      const a = svc.createPlace({ projectId: P, worldMapId: WM, name: 'A' });
      expect(code(() => svc.updatePlace(a.id, P, { name: ' ' }))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_NAME_EMPTY,
      );
      expect(code(() => svc.updatePlace(a.id, P, { type: 'X' as any }))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_TYPE_INVALID,
      );
      expect(code(() => svc.updatePlace(a.id, P, { position: { x: 500, y: 0 } }))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_POSITION_INVALID,
      );
      expect(code(() => svc.updatePlace(a.id, P, { regionId: 'ghost' }))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_REGION_MISMATCH,
      );
      expect(svc.getPlace(a.id, P).name).toBe('A');
    });

    it('linking a location defaults provenance to MANUAL; unlinking clears it', () => {
      insertLocation(db, 'loc-1');
      const a = svc.createPlace({ projectId: P, worldMapId: WM, name: 'A' });
      const linked = svc.updatePlace(a.id, P, { locationId: 'loc-1' });
      expect(linked).toMatchObject({ locationId: 'loc-1', locationProvenance: 'MANUAL' });
      const copied = svc.updatePlace(a.id, P, { locationProvenance: 'COPIED' });
      expect(copied.locationProvenance).toBe('COPIED');
      const unlinked = svc.updatePlace(a.id, P, { locationId: null });
      expect(unlinked).toMatchObject({ locationId: null, locationProvenance: null });
    });
  });

  describe('F. isolation', () => {
    it('cannot read / update / delete / restore another project’s place', () => {
      insertPlace(db, { id: 'pl-p2', projectId: P2, worldMapId: 'wm-p2' });
      expect(code(() => svc.getPlace('pl-p2', P))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_PROJECT_MISMATCH,
      );
      expect(code(() => svc.updatePlace('pl-p2', P, { name: 'x' }))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_PROJECT_MISMATCH,
      );
      expect(code(() => svc.deletePlace('pl-p2', P))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_PROJECT_MISMATCH,
      );
      expect(code(() => svc.restorePlace('pl-p2', P))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_PROJECT_MISMATCH,
      );
      expect(code(() => svc.getPlace('ghost', P))).toBe(WORLD_MAP_ERROR_CODES.PLACE_NOT_FOUND);
    });

    it('cannot create on, or list, another project’s map', () => {
      expect(code(() => svc.createPlace({ projectId: P, worldMapId: 'wm-p2', name: 'x' }))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH,
      );
      expect(code(() => svc.listPlaces('wm-p2', P))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH,
      );
    });
  });

  describe('G. soft delete / restore / list', () => {
    it('delete hides, restore brings back the same id', () => {
      const a = svc.createPlace({ projectId: P, worldMapId: WM, name: 'A' });
      svc.deletePlace(a.id, P);
      expect(svc.listPlaces(WM, P)).toEqual([]);
      expect(code(() => svc.getPlace(a.id, P))).toBe(WORLD_MAP_ERROR_CODES.PLACE_ALREADY_DELETED);
      expect(code(() => svc.deletePlace(a.id, P))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_ALREADY_DELETED,
      );
      expect(code(() => svc.updatePlace(a.id, P, { name: 'x' }))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_ALREADY_DELETED,
      );
      expect(svc.restorePlace(a.id, P).id).toBe(a.id);
      expect(svc.listPlaces(WM, P).map((p) => p.id)).toEqual([a.id]);
    });

    it('restoring an active place is a no-op', () => {
      const a = svc.createPlace({ projectId: P, worldMapId: WM, name: 'A' });
      expect(svc.restorePlace(a.id, P).deletedAt).toBeNull();
    });

    it('lists in sortOrder then creation order', () => {
      const b = svc.createPlace({ projectId: P, worldMapId: WM, name: 'B', sortOrder: 2 });
      const a = svc.createPlace({ projectId: P, worldMapId: WM, name: 'A', sortOrder: 1 });
      expect(svc.listPlaces(WM, P).map((p) => p.id)).toEqual([a.id, b.id]);
    });

    it('keeps foreign_key_check at 0', () => {
      insertLocation(db, 'loc-1');
      const a = svc.createPlace({ projectId: P, worldMapId: WM, name: 'A', locationId: 'loc-1' });
      svc.deletePlace(a.id, P);
      svc.restorePlace(a.id, P);
      expect(foreignKeyViolations(db)).toBe(0);
    });
  });
});
