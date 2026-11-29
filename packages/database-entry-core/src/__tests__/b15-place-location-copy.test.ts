/**
 * M08-B15 Place <-> Global Location Template copy adapter
 *
 * Real Global + Project databases (production migrations).
 *
 * A. Place -> Global
 * B. Global -> Place (new place / existing place)
 * C. Validation happens before side effects
 * D. Failure rollback (compensation)
 * E. No automatic sync, either way
 * F. Project isolation, relation consistency, database boundary
 * G. Round trip
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import type Database from 'better-sqlite3';
import {
  getMigrationsForScope,
  DATABASE_SCOPES,
  MigrationRunner,
  PlaceService,
} from '@hairuibo/database';
import {
  HairuiboError,
  DATABASE_ENTRY_ERROR_CODES,
  WORLD_MAP_ERROR_CODES,
} from '@hairuibo/error-codes';
import { initSqlJsOnce, createTestDatabase } from '../test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '../test-helpers/sqlite-adapter';
import { GlobalSceneTemplateRepository } from '../global-scene-template-repository';
import { PlaceLocationCopyService } from '../place-location-copy-service';

const P = 'proj-1';
const P2 = 'proj-2';
const WM = 'wm-1';

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof HairuiboError) return e.code;
    throw e;
  }
  throw new Error('expected a HairuiboError');
}

// ---- schema fixes shared with the A26/A27 suites (sql.js ALTER TABLE quirks) ----

function fixProjectSchema(db: Database.Database): void {
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('DROP TABLE IF EXISTS t_asset_link');
  db.exec(`CREATE TABLE t_asset_link (
    id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL, local_asset_id TEXT,
    external_scope TEXT NOT NULL, external_entity_type TEXT NOT NULL, external_entity_id TEXT NOT NULL,
    external_version_id TEXT, relationship_type TEXT NOT NULL DEFAULT 'sync',
    link_state TEXT NOT NULL DEFAULT 'LINKED', source_checksum TEXT, last_synced_at TEXT,
    last_synced_local_hash TEXT, last_synced_external_hash TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (local_asset_id) REFERENCES t_asset(id) ON DELETE CASCADE)`);
  const cols = (db.prepare('PRAGMA table_info(t_location)').all() as Record<string, unknown>[]).map(
    (c) => c['name'] as string,
  );
  const add = (name: string, ddl: string): void => {
    if (!cols.includes(name)) db.exec(`ALTER TABLE t_location ADD COLUMN ${ddl}`);
  };
  add('dimensions_json', 'dimensions_json TEXT');
  add('scale_metadata_json', 'scale_metadata_json TEXT');
  add('visual_traits_json', 'visual_traits_json TEXT');
  add('cover_asset_ref_json', 'cover_asset_ref_json TEXT');
  add('archive_status', "archive_status TEXT NOT NULL DEFAULT 'ACTIVE'");
  add('archived_at', 'archived_at TEXT');
  db.exec('PRAGMA foreign_keys = ON');
}

function fixGlobalSchema(db: Database.Database): void {
  const cols = (
    db.prepare('PRAGMA table_info(t_database_entry)').all() as Record<string, unknown>[]
  ).map((c) => c['name'] as string);
  if (!cols.includes('source_identity')) {
    db.exec(
      "ALTER TABLE t_database_entry ADD COLUMN source_identity TEXT NOT NULL DEFAULT 'USER_CREATED'",
    );
  }
  if (!cols.includes('entry_type'))
    db.exec('ALTER TABLE t_database_entry ADD COLUMN entry_type TEXT');
}

function sceneStructureJson(): string {
  return JSON.stringify({
    anchors: [
      {
        id: 'a1',
        name: 'Gate',
        anchorType: 'ENTRANCE',
        positionJson: '{"x":1,"y":0,"z":0}',
        sortOrder: 0,
      },
      {
        id: 'a2',
        name: 'Tower',
        anchorType: 'LANDMARK',
        positionJson: '{"x":5,"y":0,"z":2}',
        sortOrder: 1,
      },
    ],
    blockingPresets: [
      {
        id: 'b1',
        name: 'Parley',
        participantsJson: '[{"slotId":"s","label":"A","role":"LEAD"}]',
        isDefault: 1,
        sortOrder: 0,
      },
    ],
    dimensions: { width: 50, height: 20, depth: 50 },
    architectureSummary: 'A stone keep',
  });
}

function dumpTables(db: BetterSqlite3Database, only?: readonly string[]): string {
  const names = (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_%' ORDER BY name",
      )
      .all() as any[]
  )
    .map((t) => t.name as string)
    .filter((n) => (only === undefined ? true : only.includes(n)));
  return JSON.stringify(names.map((n) => [n, db.prepare(`SELECT * FROM ${n} ORDER BY id`).all()]));
}

function count(db: BetterSqlite3Database, table: string, where = '1=1'): number {
  return (db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE ${where}`).get() as any).c;
}

describe('M08-B15 PlaceLocationCopyService', () => {
  let globalRaw: BetterSqlite3Database;
  let projectRaw: BetterSqlite3Database;
  let globalDb: Database.Database;
  let projectDb: Database.Database;
  let copy: PlaceLocationCopyService;
  let places: PlaceService;
  let templates: GlobalSceneTemplateRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    globalRaw = createTestDatabase();
    globalDb = globalRaw as unknown as Database.Database;
    new MigrationRunner().run(globalDb, getMigrationsForScope(DATABASE_SCOPES.GLOBAL));
    fixGlobalSchema(globalDb);

    projectRaw = createTestDatabase();
    projectDb = projectRaw as unknown as Database.Database;
    new MigrationRunner().run(projectDb, getMigrationsForScope(DATABASE_SCOPES.PROJECT));
    fixProjectSchema(projectDb);

    for (const id of [P, P2]) {
      projectDb
        .prepare(
          `INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'FILM', '/tmp/x')`,
        )
        .run(id, `Project ${id}`);
    }
    projectDb
      .prepare(
        `INSERT INTO t_world_map (id, project_id, name, extent_json) VALUES (?, ?, 'Realm', '{"minX":0,"minY":0,"maxX":1000,"maxY":1000}')`,
      )
      .run(WM, P);
    projectDb
      .prepare(`INSERT INTO t_world_map (id, project_id, name) VALUES ('wm-2', ?, 'Other map')`)
      .run(P);
    projectDb
      .prepare(`INSERT INTO t_world_map (id, project_id, name) VALUES ('wm-p2', ?, 'P2 map')`)
      .run(P2);

    copy = new PlaceLocationCopyService({ globalDb, projectDb });
    places = new PlaceService(projectDb);
    templates = new GlobalSceneTemplateRepository(globalDb);
  });

  afterEach(() => {
    projectRaw.close();
    globalRaw.close();
  });

  /** A Project Location with anchors + a preset, ready to be copied to Global. */
  function seedLocation(
    id = 'loc-1',
    projectId = P,
    extra: { name?: string; archive?: string } = {},
  ): string {
    projectDb
      .prepare(
        `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, description, architecture_summary, dimensions_json, archive_status, created_at, updated_at)
         VALUES (?, ?, ?, 'INTERIOR', 'INDOOR', 'A keep', 'stone', '{"width":10,"height":5,"depth":10}', ?, datetime('now'), datetime('now'))`,
      )
      .run(id, projectId, extra.name ?? 'Stone Keep', extra.archive ?? 'ACTIVE');
    projectDb
      .prepare(
        `INSERT INTO t_spatial_anchor (id, project_id, location_id, anchor_type, name, position_x, position_y, position_z, orientation_yaw, orientation_pitch, orientation_roll, fixed, sort_order, type, created_at, updated_at)
         VALUES (?, ?, ?, 'ENTRANCE', 'Gate', 1, 0, 0, 0, 0, 0, 0, 0, 'ENTRANCE', datetime('now'), datetime('now'))`,
      )
      .run(`${id}-anchor`, projectId, id);
    return id;
  }

  function placeWithLocation(name = 'Keep', locationId = 'loc-1') {
    seedLocation(locationId);
    return places.createPlace({
      projectId: P,
      worldMapId: WM,
      name,
      type: 'CUSTOM',
      position: { x: 10, y: 10 },
      locationId,
      locationProvenance: 'MANUAL',
    });
  }

  function seedTemplate(name = 'Castle Hall') {
    return templates.create({
      name,
      description: 'A big hall',
      locationHint: 'indoor-studio',
      sceneStructureJson: sceneStructureJson(),
      isBuiltIn: 0,
      sortOrder: 0,
    });
  }

  // ---- A -------------------------------------------------------------------

  describe('A. Place -> Global', () => {
    it('copies the Place’s Location into a NEW Global scene template', () => {
      const place = placeWithLocation();
      const r = copy.copyPlaceToGlobal({
        projectId: P,
        placeId: place.id,
        category: 'SCENE_TEMPLATE',
      });
      expect(r).toMatchObject({ placeId: place.id, locationId: 'loc-1', anchorCount: 1 });
      expect(r.globalEntryId).toBeTruthy();
      expect(r.templateId).toBeTruthy();
      expect(r.provenance).toBeTruthy();
      expect(count(globalRaw, 't_database_entry', `id = '${r.globalEntryId}'`)).toBe(1);
      expect(count(globalRaw, 't_global_scene_template', `id = '${r.templateId}'`)).toBe(1);
      const tpl = templates.findById(r.templateId)!;
      expect(tpl.name).toBe('Stone Keep');
    });

    it('uses a given template name', () => {
      const place = placeWithLocation();
      const r = copy.copyPlaceToGlobal({
        projectId: P,
        placeId: place.id,
        name: 'My Keep Template',
      });
      expect(templates.findById(r.templateId)!.name).toBe('My Keep Template');
    });

    it('does not modify the Place or the Project Location', () => {
      const place = placeWithLocation();
      const before = dumpTables(projectRaw);
      copy.copyPlaceToGlobal({ projectId: P, placeId: place.id });
      expect(dumpTables(projectRaw)).toBe(before);
    });

    it('each copy is independent (COPY_ONCE): two copies, two different global identities', () => {
      const place = placeWithLocation();
      const a = copy.copyPlaceToGlobal({ projectId: P, placeId: place.id });
      const b = copy.copyPlaceToGlobal({ projectId: P, placeId: place.id });
      expect(a.globalEntryId).not.toBe(b.globalEntryId);
      expect(a.templateId).not.toBe(b.templateId);
      expect(count(globalRaw, 't_global_scene_template')).toBe(2);
    });

    it('a Place without a Location cannot be copied (PLACE_COPY_NO_LOCATION) and Global is untouched', () => {
      const place = places.createPlace({ projectId: P, worldMapId: WM, name: 'Empty spot' });
      const before = dumpTables(globalRaw);
      expect(code(() => copy.copyPlaceToGlobal({ projectId: P, placeId: place.id }))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_COPY_NO_LOCATION,
      );
      expect(dumpTables(globalRaw)).toBe(before);
    });

    it('rejects unknown, deleted and foreign-project places', () => {
      const place = placeWithLocation();
      const before = dumpTables(globalRaw);
      expect(code(() => copy.copyPlaceToGlobal({ projectId: P, placeId: 'ghost' }))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_NOT_FOUND,
      );
      expect(code(() => copy.copyPlaceToGlobal({ projectId: P2, placeId: place.id }))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_PROJECT_MISMATCH,
      );
      places.deletePlace(place.id, P);
      expect(code(() => copy.copyPlaceToGlobal({ projectId: P, placeId: place.id }))).toBe(
        WORLD_MAP_ERROR_CODES.PLACE_ALREADY_DELETED,
      );
      expect(dumpTables(globalRaw)).toBe(before);
    });

    it('an archived source Location is refused by the existing A27 rule; nothing is written', () => {
      seedLocation('loc-archived', P, { archive: 'ARCHIVED' });
      const place = places.createPlace({
        projectId: P,
        worldMapId: WM,
        name: 'Old',
        locationId: 'loc-archived',
      });
      const before = dumpTables(globalRaw);
      expect(code(() => copy.copyPlaceToGlobal({ projectId: P, placeId: place.id }))).toBe(
        DATABASE_ENTRY_ERROR_CODES.PROJECT_LOCATION_SAVE_VALIDATION_FAILED,
      );
      expect(dumpTables(globalRaw)).toBe(before);
    });

    it('a failure while writing Global leaves Global untouched (A27 atomic transaction)', () => {
      const place = placeWithLocation();
      const before = dumpTables(globalRaw);
      globalDb.exec(
        `CREATE TRIGGER trg_block_tpl BEFORE INSERT ON t_global_scene_template BEGIN SELECT RAISE(ABORT, 'blocked'); END;`,
      );
      expect(() => copy.copyPlaceToGlobal({ projectId: P, placeId: place.id })).toThrow();
      globalDb.exec('DROP TRIGGER trg_block_tpl');
      expect(dumpTables(globalRaw)).toBe(before);
    });
  });

  // ---- B -------------------------------------------------------------------

  describe('B. Global -> Place', () => {
    it('NEW_PLACE: creates a new Location (new id) and a Place linked with provenance COPIED', () => {
      const tpl = seedTemplate();
      const r = copy.copyGlobalToPlace({
        projectId: P,
        worldMapId: WM,
        templateId: tpl.id,
        target: { kind: 'NEW_PLACE', type: 'BUILDING_ENTRANCE', position: { x: 100, y: 200 } },
      });
      expect(r.placeCreated).toBe(true);
      expect(r.locationId).not.toBe(tpl.id);
      expect(r.anchorCount).toBe(2);
      expect(r.presetCount).toBe(1);
      expect(r.provenance).toMatchObject({ sourceTemplateId: tpl.id, copyMode: 'COPY_ONCE' });

      const place = places.getPlace(r.placeId, P);
      expect(place).toMatchObject({
        name: 'Castle Hall', // defaults to the copied Location's name
        type: 'BUILDING_ENTRANCE',
        position: { x: 100, y: 200 },
        locationId: r.locationId,
        locationProvenance: 'COPIED',
        worldMapId: WM,
      });
      const location = projectDb
        .prepare('SELECT * FROM t_location WHERE id = ?')
        .get(r.locationId) as any;
      expect(location.project_id).toBe(P);
      expect(location.name).toBe('Castle Hall');
      expect(JSON.parse(location.metadata).sceneTemplateCopyProvenance.sourceTemplateId).toBe(
        tpl.id,
      );
      expect(count(projectRaw, 't_spatial_anchor', `location_id = '${r.locationId}'`)).toBe(2);
      expect(count(projectRaw, 't_blocking_preset', `location_id = '${r.locationId}'`)).toBe(1);
    });

    it('NEW_PLACE with explicit name, region and description', () => {
      projectDb
        .prepare(
          `INSERT INTO t_region (id, project_id, world_map_id, name, type) VALUES ('reg-1', ?, ?, 'North', 'ZONE')`,
        )
        .run(P, WM);
      const tpl = seedTemplate();
      const r = copy.copyGlobalToPlace({
        projectId: P,
        worldMapId: WM,
        templateId: tpl.id,
        target: {
          kind: 'NEW_PLACE',
          name: 'The Keep',
          regionId: 'reg-1',
          description: 'copied hall',
        },
      });
      expect(places.getPlace(r.placeId, P)).toMatchObject({
        name: 'The Keep',
        regionId: 'reg-1',
        description: 'copied hall',
      });
    });

    it('EXISTING_PLACE: attaches the copied Location to an unlinked Place (same place id)', () => {
      const existing = places.createPlace({
        projectId: P,
        worldMapId: WM,
        name: 'Spot',
        position: { x: 1, y: 1 },
      });
      const tpl = seedTemplate();
      const r = copy.copyGlobalToPlace({
        projectId: P,
        worldMapId: WM,
        templateId: tpl.id,
        target: { kind: 'EXISTING_PLACE', placeId: existing.id },
      });
      expect(r.placeId).toBe(existing.id);
      expect(r.placeCreated).toBe(false);
      expect(places.getPlace(existing.id, P)).toMatchObject({
        name: 'Spot',
        position: { x: 1, y: 1 },
        locationId: r.locationId,
        locationProvenance: 'COPIED',
      });
    });

    it('EXISTING_PLACE already linked: refused unless replaceLink; replacing keeps the old Location', () => {
      const place = placeWithLocation('Keep', 'loc-old');
      const tpl = seedTemplate();
      const locationsBefore = count(projectRaw, 't_location');
      expect(
        code(() =>
          copy.copyGlobalToPlace({
            projectId: P,
            worldMapId: WM,
            templateId: tpl.id,
            target: { kind: 'EXISTING_PLACE', placeId: place.id },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.PLACE_COPY_ALREADY_LINKED);
      expect(count(projectRaw, 't_location')).toBe(locationsBefore); // nothing copied

      const r = copy.copyGlobalToPlace({
        projectId: P,
        worldMapId: WM,
        templateId: tpl.id,
        target: { kind: 'EXISTING_PLACE', placeId: place.id, replaceLink: true },
      });
      expect(places.getPlace(place.id, P).locationId).toBe(r.locationId);
      expect(count(projectRaw, 't_location', `id = 'loc-old'`)).toBe(1); // old Location untouched
    });

    it('copying the same template twice gives independent Locations and Places', () => {
      const tpl = seedTemplate();
      const a = copy.copyGlobalToPlace({
        projectId: P,
        worldMapId: WM,
        templateId: tpl.id,
        target: { kind: 'NEW_PLACE', name: 'Hall A' },
      });
      const b = copy.copyGlobalToPlace({
        projectId: P,
        worldMapId: WM,
        templateId: tpl.id,
        target: { kind: 'NEW_PLACE', name: 'Hall B' },
      });
      expect(a.locationId).not.toBe(b.locationId);
      expect(a.placeId).not.toBe(b.placeId);
      expect(count(projectRaw, 't_location')).toBe(2);
    });

    it('does not modify the Global database', () => {
      const tpl = seedTemplate();
      const before = dumpTables(globalRaw);
      copy.copyGlobalToPlace({
        projectId: P,
        worldMapId: WM,
        templateId: tpl.id,
        target: { kind: 'NEW_PLACE' },
      });
      expect(dumpTables(globalRaw)).toBe(before);
    });
  });

  // ---- C -------------------------------------------------------------------

  describe('C. validation happens before any side effect', () => {
    const snapshots = () => ({
      locations: count(projectRaw, 't_location'),
      places: count(projectRaw, 't_place'),
      all: dumpTables(projectRaw),
    });

    it('unknown template: no Location, no Place', () => {
      const before = snapshots();
      expect(
        code(() =>
          copy.copyGlobalToPlace({
            projectId: P,
            worldMapId: WM,
            templateId: 'ghost',
            target: { kind: 'NEW_PLACE' },
          }),
        ),
      ).toBe(DATABASE_ENTRY_ERROR_CODES.SCENE_TEMPLATE_COPY_SOURCE_NOT_FOUND);
      expect(snapshots()).toEqual(before);
    });

    it('unknown map / another project’s map: nothing copied', () => {
      const tpl = seedTemplate();
      const before = snapshots();
      expect(
        code(() =>
          copy.copyGlobalToPlace({
            projectId: P,
            worldMapId: 'ghost',
            templateId: tpl.id,
            target: { kind: 'NEW_PLACE' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND);
      expect(
        code(() =>
          copy.copyGlobalToPlace({
            projectId: P,
            worldMapId: 'wm-p2',
            templateId: tpl.id,
            target: { kind: 'NEW_PLACE' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH);
      expect(
        code(() =>
          copy.copyGlobalToPlace({
            projectId: P,
            worldMapId: 'wm-p2',
            templateId: tpl.id,
            target: { kind: 'NEW_PLACE', name: 'x' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH);
      expect(snapshots()).toEqual(before);
    });

    it('invalid NEW_PLACE input is rejected before the Location is copied', () => {
      const tpl = seedTemplate();
      places.createPlace({ projectId: P, worldMapId: WM, name: 'Taken', type: 'ROAD' });
      const before = snapshots();
      const bad: Array<[any, string]> = [
        [{ kind: 'NEW_PLACE', name: '  ' }, WORLD_MAP_ERROR_CODES.PLACE_NAME_EMPTY],
        [
          { kind: 'NEW_PLACE', name: 'x', position: { x: 99999, y: 0 } },
          WORLD_MAP_ERROR_CODES.PLACE_POSITION_INVALID,
        ],
        [
          { kind: 'NEW_PLACE', name: 'x', type: 'PORTAL' },
          WORLD_MAP_ERROR_CODES.PLACE_TYPE_INVALID,
        ],
        [
          { kind: 'NEW_PLACE', name: 'taken', type: 'ROAD' },
          WORLD_MAP_ERROR_CODES.PLACE_DUPLICATE_IN_WORLD_MAP,
        ],
        [
          { kind: 'NEW_PLACE', name: 'x', regionId: 'ghost' },
          WORLD_MAP_ERROR_CODES.PLACE_REGION_MISMATCH,
        ],
      ];
      for (const [target, expected] of bad) {
        expect(
          code(() =>
            copy.copyGlobalToPlace({ projectId: P, worldMapId: WM, templateId: tpl.id, target }),
          ),
        ).toBe(expected);
      }
      expect(snapshots()).toEqual(before);
    });

    it('EXISTING_PLACE on another map / of another project / deleted / unknown: nothing copied', () => {
      const tpl = seedTemplate();
      const onOtherMap = places.createPlace({
        projectId: P,
        worldMapId: 'wm-2',
        name: 'Elsewhere',
      });
      const foreign = projectDb.prepare(
        `INSERT INTO t_place (id, project_id, world_map_id, name, type) VALUES ('pl-p2', ?, 'wm-p2', 'F', 'ROAD')`,
      );
      foreign.run(P2);
      const gone = places.createPlace({ projectId: P, worldMapId: WM, name: 'Gone' });
      places.deletePlace(gone.id, P);
      const before = snapshots();
      const attempts: Array<[string, string]> = [
        [onOtherMap.id, WORLD_MAP_ERROR_CODES.PLACE_WORLD_MAP_MISMATCH],
        ['pl-p2', WORLD_MAP_ERROR_CODES.PLACE_PROJECT_MISMATCH],
        [gone.id, WORLD_MAP_ERROR_CODES.PLACE_ALREADY_DELETED],
        ['ghost', WORLD_MAP_ERROR_CODES.PLACE_NOT_FOUND],
      ];
      for (const [placeId, expected] of attempts) {
        expect(
          code(() =>
            copy.copyGlobalToPlace({
              projectId: P,
              worldMapId: WM,
              templateId: tpl.id,
              target: { kind: 'EXISTING_PLACE', placeId },
            }),
          ),
        ).toBe(expected);
      }
      expect(snapshots()).toEqual(before);
    });
  });

  // ---- D -------------------------------------------------------------------

  describe('D. failure rollback (compensation)', () => {
    function breakPlaceWrites(error: Error): void {
      (copy as any).places.createPlace = () => {
        throw error;
      };
      (copy as any).places.updatePlace = () => {
        throw error;
      };
    }

    it('if the Place write fails after the Location copy, the copied Location is removed again (no orphan)', () => {
      const tpl = seedTemplate();
      const before = dumpTables(projectRaw);
      breakPlaceWrites(new Error('disk full'));
      expect(
        code(() =>
          copy.copyGlobalToPlace({
            projectId: P,
            worldMapId: WM,
            templateId: tpl.id,
            target: { kind: 'NEW_PLACE', name: 'x' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.PLACE_COPY_FAILED);
      expect(dumpTables(projectRaw)).toBe(before);
      expect(count(projectRaw, 't_spatial_anchor')).toBe(0);
      expect(count(projectRaw, 't_blocking_preset')).toBe(0);
    });

    it('domain errors raised during the Place write keep their code and also roll the copy back', () => {
      const tpl = seedTemplate();
      const existing = places.createPlace({ projectId: P, worldMapId: WM, name: 'Spot' });
      const before = dumpTables(projectRaw);
      breakPlaceWrites(
        new HairuiboError(WORLD_MAP_ERROR_CODES.PLACE_DUPLICATE_IN_WORLD_MAP, 'dup'),
      );
      expect(
        code(() =>
          copy.copyGlobalToPlace({
            projectId: P,
            worldMapId: WM,
            templateId: tpl.id,
            target: { kind: 'EXISTING_PLACE', placeId: existing.id },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.PLACE_DUPLICATE_IN_WORLD_MAP);
      expect(dumpTables(projectRaw)).toBe(before);
    });

    it('a failure inside the A26 Location copy leaves nothing (no Place, no Location)', () => {
      const tpl = seedTemplate();
      const before = dumpTables(projectRaw);
      projectDb.exec(
        `CREATE TRIGGER trg_block_anchor BEFORE INSERT ON t_spatial_anchor BEGIN SELECT RAISE(ABORT, 'blocked'); END;`,
      );
      expect(() =>
        copy.copyGlobalToPlace({
          projectId: P,
          worldMapId: WM,
          templateId: tpl.id,
          target: { kind: 'NEW_PLACE', name: 'x' },
        }),
      ).toThrow();
      projectDb.exec('DROP TRIGGER trg_block_anchor');
      expect(dumpTables(projectRaw)).toBe(before);
    });

    it('relation consistency holds after success and after rollback (foreign_key_check = 0)', () => {
      const tpl = seedTemplate();
      copy.copyGlobalToPlace({
        projectId: P,
        worldMapId: WM,
        templateId: tpl.id,
        target: { kind: 'NEW_PLACE', name: 'ok' },
      });
      breakPlaceWrites(new Error('boom'));
      expect(() =>
        copy.copyGlobalToPlace({
          projectId: P,
          worldMapId: WM,
          templateId: tpl.id,
          target: { kind: 'NEW_PLACE', name: 'bad' },
        }),
      ).toThrow();
      expect(projectDb.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(count(projectRaw, 't_location')).toBe(1);
    });
  });

  // ---- E -------------------------------------------------------------------

  describe('E. no automatic sync, in either direction', () => {
    it('Map change does not mutate Global; Global change does not mutate Map', () => {
      const tpl = seedTemplate();
      const r = copy.copyGlobalToPlace({
        projectId: P,
        worldMapId: WM,
        templateId: tpl.id,
        target: { kind: 'NEW_PLACE', name: 'Hall' },
      });
      const toGlobal = copy.copyPlaceToGlobal({ projectId: P, placeId: r.placeId });

      const globalBefore = dumpTables(globalRaw);
      // Map side edits
      projectDb
        .prepare(
          `UPDATE t_location SET name = 'Renamed hall', description = 'changed' WHERE id = ?`,
        )
        .run(r.locationId);
      projectDb.prepare(`DELETE FROM t_spatial_anchor WHERE location_id = ?`).run(r.locationId);
      places.updatePlace(r.placeId, P, { name: 'Hall (edited)', position: { x: 5, y: 5 } });
      expect(dumpTables(globalRaw)).toBe(globalBefore);

      const projectBefore = dumpTables(projectRaw);
      // Global side edits
      globalDb
        .prepare(`UPDATE t_global_scene_template SET name = 'Global renamed' WHERE id = ?`)
        .run(tpl.id);
      globalDb
        .prepare(`UPDATE t_global_scene_template SET name = 'Global renamed 2' WHERE id = ?`)
        .run(toGlobal.templateId);
      expect(dumpTables(projectRaw)).toBe(projectBefore);
    });

    it('deleting the Global template (e.g. a Global restore) leaves the Project copy intact', () => {
      const tpl = seedTemplate();
      const r = copy.copyGlobalToPlace({
        projectId: P,
        worldMapId: WM,
        templateId: tpl.id,
        target: { kind: 'NEW_PLACE', name: 'Hall' },
      });
      const projectBefore = dumpTables(projectRaw);
      globalDb.prepare('DELETE FROM t_global_scene_template WHERE id = ?').run(tpl.id);
      expect(dumpTables(projectRaw)).toBe(projectBefore);
      expect(places.getPlace(r.placeId, P).locationId).toBe(r.locationId);
      expect(projectDb.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    });

    it('deleting the Project Place and Location leaves the Global copy intact', () => {
      const place = placeWithLocation();
      const r = copy.copyPlaceToGlobal({ projectId: P, placeId: place.id });
      const globalBefore = dumpTables(globalRaw);
      places.deletePlace(place.id, P);
      projectDb.prepare('DELETE FROM t_location WHERE id = ?').run('loc-1');
      expect(dumpTables(globalRaw)).toBe(globalBefore);
      expect(templates.findById(r.templateId)).not.toBeNull();
    });

    it('a copy leaves no live link: no row on either side references the other', () => {
      const tpl = seedTemplate();
      const r = copy.copyGlobalToPlace({
        projectId: P,
        worldMapId: WM,
        templateId: tpl.id,
        target: { kind: 'NEW_PLACE', name: 'Hall' },
      });
      const placeRow = projectDb
        .prepare('SELECT * FROM t_place WHERE id = ?')
        .get(r.placeId) as any;
      expect(JSON.stringify(placeRow)).not.toContain(tpl.id);
      // provenance is a plain record on the Location (history), not a binding/link row
      expect(count(projectRaw, 't_asset_link')).toBe(0);
    });
  });

  // ---- F -------------------------------------------------------------------

  describe('F. isolation and database boundary', () => {
    it('a copy into one project never touches another project', () => {
      const tpl = seedTemplate();
      const p2Before = JSON.stringify([
        projectDb.prepare(`SELECT * FROM t_place WHERE project_id = ?`).all(P2),
        projectDb.prepare(`SELECT * FROM t_location WHERE project_id = ?`).all(P2),
      ]);
      copy.copyGlobalToPlace({
        projectId: P,
        worldMapId: WM,
        templateId: tpl.id,
        target: { kind: 'NEW_PLACE' },
      });
      expect(
        JSON.stringify([
          projectDb.prepare(`SELECT * FROM t_place WHERE project_id = ?`).all(P2),
          projectDb.prepare(`SELECT * FROM t_location WHERE project_id = ?`).all(P2),
        ]),
      ).toBe(p2Before);
    });

    it('there is no cross-database foreign key (Place/Location reference only Project tables)', () => {
      const fks = (db: BetterSqlite3Database, table: string) =>
        (db.prepare(`PRAGMA foreign_key_list(${table})`).all() as any[]).map(
          (r) => r.table as string,
        );
      const projectTables = (
        projectRaw.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]
      ).map((t) => t.name);
      for (const t of ['t_place', 't_location']) {
        for (const referenced of fks(projectRaw, t)) {
          expect(projectTables).toContain(referenced);
          expect(referenced).not.toMatch(/global|database_entry/i);
        }
      }
      const globalTables = (
        globalRaw.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]
      ).map((t) => t.name);
      expect(globalTables).not.toContain('t_place');
      expect(globalTables).not.toContain('t_location');
      expect(globalTables).not.toContain('t_world_map');
    });

    it('Place -> Global never writes the Project database; Global -> Place never writes the Global database', () => {
      const place = placeWithLocation();
      const projectBefore = dumpTables(projectRaw);
      copy.copyPlaceToGlobal({ projectId: P, placeId: place.id });
      expect(dumpTables(projectRaw)).toBe(projectBefore);

      const tpl = seedTemplate();
      const globalBefore = dumpTables(globalRaw);
      copy.copyGlobalToPlace({
        projectId: P,
        worldMapId: WM,
        templateId: tpl.id,
        target: { kind: 'NEW_PLACE' },
      });
      expect(dumpTables(globalRaw)).toBe(globalBefore);
    });

    it('Project import of a map package never writes Global (explicit copy is the only bridge)', async () => {
      const { WorldMapExportService, WorldMapImportService } = await import('@hairuibo/database');
      placeWithLocation();
      const globalBefore = dumpTables(globalRaw);
      const pkg = new WorldMapExportService(projectDb).exportMap(WM, P);
      const importer = new WorldMapImportService(projectDb);
      const plan = importer.stage(P, JSON.stringify(pkg));
      importer.commit({ projectId: P, stagingId: plan.stagingId, decision: { action: 'RENAME' } });
      expect(dumpTables(globalRaw)).toBe(globalBefore);
    });
  });

  // ---- G -------------------------------------------------------------------

  describe('G. round trip', () => {
    it('Place(Location) -> Global template -> new Place(new Location): independent identities, same content', () => {
      const place = placeWithLocation('Keep', 'loc-1');
      const toGlobal = copy.copyPlaceToGlobal({
        projectId: P,
        placeId: place.id,
        name: 'Keep Template',
      });
      const back = copy.copyGlobalToPlace({
        projectId: P,
        worldMapId: WM,
        templateId: toGlobal.templateId,
        target: { kind: 'NEW_PLACE', name: 'Keep (copy)' },
      });
      expect(back.locationId).not.toBe('loc-1');
      expect(back.placeId).not.toBe(place.id);
      const original = projectDb
        .prepare('SELECT * FROM t_location WHERE id = ?')
        .get('loc-1') as any;
      const copied = projectDb
        .prepare('SELECT * FROM t_location WHERE id = ?')
        .get(back.locationId) as any;
      expect(copied.description).toBe(original.description);
      // field-level fidelity of the template round trip is the A26/A27 contract (see
      // scene-copy-fidelity.test.ts); here the Location the Place now points at must carry the
      // same architecture, dimensions and anchors as the one it was copied from
      expect(copied.architecture_summary).toBe(original.architecture_summary);
      expect(copied.dimensions_json).toBe(original.dimensions_json);
      expect(copied.type).toBe(original.type);
      expect(copied.indoor_outdoor).toBe(original.indoor_outdoor);
      const anchorsOf = (locationId: string) =>
        (
          projectDb
            .prepare(
              'SELECT type, name, position_x, position_y, position_z FROM t_spatial_anchor WHERE location_id = ?',
            )
            .all(locationId) as any[]
        ).map((r) => [r.type, r.name, r.position_x, r.position_y, r.position_z]);
      expect(anchorsOf(back.locationId)).toEqual(anchorsOf('loc-1'));
      expect(anchorsOf(back.locationId)).toEqual([['ENTRANCE', 'Gate', 1, 0, 0]]);
      expect(places.getPlace(back.placeId, P).locationProvenance).toBe('COPIED');
      expect(places.getPlace(place.id, P).locationProvenance).toBe('MANUAL'); // the source Place is untouched
    });
  });
});
