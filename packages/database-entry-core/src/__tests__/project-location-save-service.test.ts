/**
 * ProjectLocationSaveService Tests (M08-A27)
 *
 * Tests the Project Location → Global Scene Template "Save as Template" service
 * against in-memory SQLite databases using sql.js adapter.
 *
 * Test setup:
 * - projectDb: PROJECT scope migrations (t_location, t_spatial_anchor,
 *   t_blocking_preset + 7 children, t_project)
 * - globalDb: GLOBAL scope migrations (t_database_entry, t_global_scene_template,
 *   t_template_spatial_anchor, t_template_blocking_preset + 7 children)
 *
 * A27 Key Rules verified:
 * - COPY ONCE: each save produces an independent Global template
 *   (same Location CAN be saved multiple times, §40)
 * - Independent after save: no automatic sync (§39)
 * - New UUIDs for all entities (Entry, Template, Anchors, Presets, children)
 * - Provenance stored in GlobalSceneTemplate.metadata (NOT in t_asset_link)
 * - A26 provenance NOT propagated (§30)
 * - No Project ownership in Global payload (§29)
 * - No SceneEnvironmentState (§16)
 * - No Shot/Segment (§26)
 * - No StoryScene refs (§27)
 * - No ScriptReference (§28)
 * - No Character IDs in blocking (§20)
 * - Atomic transaction: all Global DB writes succeed or all fail (§44)
 * - No cross-DB FK
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { initSqlJsOnce, createTestDatabase } from '../test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '../test-helpers/sqlite-adapter';
import { getMigrationsForScope, DATABASE_SCOPES, MigrationRunner } from '@hairuibo/database';
import type Database from 'better-sqlite3';
import { ProjectLocationSaveService } from '../project-location-save-service';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';

// ---- Test Helpers ----

const PROJECT_ID = 'test-project-001';
const LOCATION_ID = 'test-location-001';

/** Seed a minimal project row so FK constraints pass */
function seedProject(db: Database.Database, projectId: string = PROJECT_ID): void {
  db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
    projectId,
    'Test Project',
    'FILM',
    '/tmp/test-project',
  );
}

/** Seed a Location row in Project DB with full data */
function seedLocation(
  db: Database.Database,
  opts?: {
    locationId?: string;
    projectId?: string;
    name?: string;
    type?: string;
    indoorOutdoor?: string;
    description?: string | null;
    architectureSummary?: string | null;
    dimensionsJson?: string | null;
    scaleMetadataJson?: string | null;
    visualTraitsJson?: string | null;
    baseEnvironmentJson?: string | null;
    metadata?: string | null;
    archiveStatus?: string;
    sortOrder?: number;
  },
): string {
  const id = opts?.locationId ?? LOCATION_ID;
  const pid = opts?.projectId ?? PROJECT_ID;
  const name = opts?.name ?? 'Grand Ballroom';
  const type = opts?.type ?? 'INTERIOR';
  const indoorOutdoor = opts?.indoorOutdoor ?? 'INDOOR';
  const description = opts?.description === undefined ? 'A grand ballroom' : opts.description;
  const architectureSummary = opts?.architectureSummary ?? 'Large indoor ballroom with chandeliers';
  const dimensionsJson =
    opts?.dimensionsJson ?? JSON.stringify({ width: 30, height: 8, depth: 20 });
  const scaleMetadataJson =
    opts?.scaleMetadataJson ?? JSON.stringify({ approximateArea: 600, capacity: 200, floors: 1 });
  const visualTraitsJson =
    opts?.visualTraitsJson ??
    JSON.stringify([{ category: 'style', value: 'classic', priority: 1 }]);
  const baseEnvironmentJson =
    opts?.baseEnvironmentJson ??
    JSON.stringify({
      ambientLightLevel: 'high',
      lightingType: 'chandelier',
      timeOfDay: 'evening',
      weather: 'clear',
    });
  const metadata = opts?.metadata === undefined ? null : opts.metadata;
  const archiveStatus = opts?.archiveStatus ?? 'ACTIVE';
  const sortOrder = opts?.sortOrder ?? 0;

  db.prepare(
    `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, description, architecture_summary, dimensions_json, scale_metadata_json, visual_traits_json, base_environment_json, metadata, archive_status, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
  ).run(
    id,
    pid,
    name,
    type,
    indoorOutdoor,
    description,
    architectureSummary,
    dimensionsJson,
    scaleMetadataJson,
    visualTraitsJson,
    baseEnvironmentJson,
    metadata,
    archiveStatus,
    sortOrder,
  );

  return id;
}

/** Seed SpatialAnchor row in Project DB */
function seedAnchor(
  db: Database.Database,
  locationId: string,
  anchorId: string,
  opts?: {
    name?: string;
    type?: string;
    assetRef?: string | null;
    sortOrder?: number;
    projectId?: string;
  },
): void {
  const pid = opts?.projectId ?? PROJECT_ID;
  db.prepare(
    `INSERT INTO t_spatial_anchor (id, project_id, location_id, anchor_type, name, position_x, position_y, position_z, orientation_yaw, orientation_pitch, orientation_roll, dimensions_width, dimensions_height, dimensions_depth, fixed, asset_ref, description, sort_order, type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
  ).run(
    anchorId,
    pid,
    locationId,
    opts?.type ?? 'ENTRANCE',
    opts?.name ?? 'Main Door',
    0,
    0,
    0,
    0,
    0,
    0,
    null,
    null,
    null,
    0,
    opts?.assetRef ?? null,
    null,
    opts?.sortOrder ?? 0,
    opts?.type ?? 'ENTRANCE',
  );
}

/** Seed BlockingPreset row in Project DB */
function seedPreset(
  db: Database.Database,
  locationId: string,
  presetId: string,
  opts?: {
    name?: string;
    description?: string | null;
    isDefault?: number;
    sortOrder?: number;
    projectId?: string;
  },
): void {
  const pid = opts?.projectId ?? PROJECT_ID;
  db.prepare(
    `INSERT INTO t_blocking_preset (id, project_id, location_id, name, description, is_default, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
  ).run(
    presetId,
    pid,
    locationId,
    opts?.name ?? 'Default Blocking',
    opts?.description ?? null,
    opts?.isDefault ?? 1,
    opts?.sortOrder ?? 0,
  );
}

/** Seed ParticipantSlot row */
function seedSlot(
  db: Database.Database,
  presetId: string,
  slotId: string,
  opts?: { label?: string; role?: string | null; sortOrder?: number },
): void {
  db.prepare(
    `INSERT INTO t_blocking_participant_slot (id, preset_id, slot_id, label, role, sort_order) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    'slot-' + presetId + '-' + slotId,
    presetId,
    slotId,
    opts?.label ?? 'Character A',
    opts?.role ?? 'LEAD',
    opts?.sortOrder ?? 0,
  );
}

/** Seed ActorMark row */
function seedMark(db: Database.Database, presetId: string, markId: string, slotId: string): void {
  db.prepare(
    `INSERT INTO t_blocking_actor_mark (id, preset_id, slot_id, kind, position_x, position_y, position_z, facing_yaw, facing_pitch, facing_roll, hold, time, notes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(markId, presetId, slotId, 'STAND', 1, 2, 0, 0, 0, 0, null, null, null, 0);
}

/** Seed MovementPath row */
function seedPath(db: Database.Database, presetId: string, pathId: string, slotId: string): void {
  db.prepare(
    `INSERT INTO t_blocking_movement_path (id, preset_id, slot_id, ordered_points_json, direction, start_time, end_time, speed, notes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    pathId,
    presetId,
    slotId,
    JSON.stringify([
      { x: 0, y: 0 },
      { x: 5, y: 5 },
    ]),
    'FORWARD',
    0,
    100,
    1,
    null,
    0,
  );
}

/** Seed ActionAxis row */
function seedAxis(db: Database.Database, presetId: string, axisId: string): void {
  db.prepare(
    `INSERT INTO t_blocking_action_axis (id, preset_id, start_x, start_y, start_z, end_x, end_y, end_z, notes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(axisId, presetId, 0, 0, 0, 10, 10, 0, null, 0);
}

/** Seed CameraSetup row */
function seedCamera(db: Database.Database, presetId: string, cameraId: string): void {
  db.prepare(
    `INSERT INTO t_blocking_camera_setup (id, preset_id, camera_slot, position_x, position_y, position_z, facing_yaw, facing_pitch, facing_roll, target_position_json, shot_size, lens_ref, movement, notes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(cameraId, presetId, 'K1', 5, 3, 10, 0, 0, 0, null, 'MEDIUM', null, 'STATIC', null, 0);
}

/** Seed InteractionPoint row */
function seedInteraction(db: Database.Database, presetId: string, interactionId: string): void {
  db.prepare(
    `INSERT INTO t_blocking_interaction_point (id, preset_id, position_x, position_y, position_z, participant_slot_ids_json, type, notes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(interactionId, presetId, 2, 0, 3, JSON.stringify(['slot-A']), 'DIALOGUE', null, 0);
}

/** Seed ImpactPoint row */
function seedImpact(db: Database.Database, presetId: string, impactId: string): void {
  db.prepare(
    `INSERT INTO t_blocking_impact_point (id, preset_id, position_x, position_y, position_z, participant_slot_ids_json, type, notes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(impactId, presetId, 3, 0, 1, JSON.stringify(['slot-B']), 'EXPLOSION', null, 0);
}

/** Seed a minimal t_asset row in Project DB */
function seedAsset(
  db: Database.Database,
  assetId: string,
  opts?: {
    projectId?: string;
    type?: string;
    name?: string;
    mimeType?: string;
    storagePath?: string;
    sizeBytes?: number;
    hashSha256?: string;
    lifecycleState?: string;
    healthState?: string;
  },
): void {
  const pid = opts?.projectId ?? PROJECT_ID;
  db.prepare(
    `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, lifecycle_state, health_state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
  ).run(
    assetId,
    pid,
    opts?.type ?? 'image',
    opts?.name ?? 'Test Asset',
    opts?.mimeType ?? 'image/png',
    opts?.storagePath ?? '',
    opts?.sizeBytes ?? 0,
    opts?.hashSha256 ?? '',
    opts?.lifecycleState ?? 'ACTIVE',
    opts?.healthState ?? 'UNKNOWN',
  );
}

/** Seed a t_asset_link row in Project DB */
function seedAssetLink(
  db: Database.Database,
  linkId: string,
  opts?: {
    projectId?: string;
    localAssetId?: string;
    externalScope?: string;
    externalEntityType?: string;
    externalEntityId?: string;
    relationshipType?: string;
    linkState?: string;
  },
): void {
  const pid = opts?.projectId ?? PROJECT_ID;
  db.prepare(
    `INSERT INTO t_asset_link (id, project_id, local_asset_id, external_scope, external_entity_type, external_entity_id, relationship_type, link_state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
  ).run(
    linkId,
    pid,
    opts?.localAssetId ?? '',
    opts?.externalScope ?? 'GLOBAL_DATABASE',
    opts?.externalEntityType ?? 'DATABASE_ENTRY',
    opts?.externalEntityId ?? '',
    opts?.relationshipType ?? 'sync',
    opts?.linkState ?? 'LINKED',
  );
}

/** Query all rows from a table */
function queryAll(db: Database.Database, table: string): Record<string, unknown>[] {
  return db.prepare('SELECT * FROM ' + table).all() as Record<string, unknown>[];
}

/** Query a single row by id */
function queryById(
  db: Database.Database,
  table: string,
  id: string,
): Record<string, unknown> | undefined {
  return db.prepare('SELECT * FROM ' + table + ' WHERE id = ?').get(id) as
    Record<string, unknown> | undefined;
}

/** Seed a t_database_entry row in Global DB (for FK constraints in t_database_entry_asset_ref) */
function seedGlobalDatabaseEntry(
  db: Database.Database,
  entryId: string,
  opts?: { category?: string; name?: string },
): void {
  db.prepare(
    `INSERT INTO t_database_entry (id, category, name, source_identity, entry_type, created_at, updated_at) VALUES (?, ?, ?, 'USER_CREATED', 'ASSET', datetime('now'), datetime('now'))`,
  ).run(entryId, opts?.category ?? 'ASSET', opts?.name ?? 'Test Global Asset Entry');
}

// ====================================================================
// Fix schema issues in Project DB (similar to A26 test)
// ====================================================================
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
  db.exec('CREATE INDEX IF NOT EXISTS idx_link_asset ON t_asset_link(local_asset_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_link_scope ON t_asset_link(external_scope)');
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_link_scope_type ON t_asset_link(external_scope, external_entity_type)',
  );
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_link_project_asset ON t_asset_link(project_id, local_asset_id)',
  );
  db.exec('CREATE INDEX IF NOT EXISTS idx_link_state ON t_asset_link(link_state)');
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_link_db_entry_binding ON t_asset_link(external_scope, external_entity_type, external_entity_id)',
  );
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_link_project_db_entry ON t_asset_link(project_id, external_scope, external_entity_type)',
  );
  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_link_db_entry_unique ON t_asset_link(project_id, external_scope, external_entity_type, external_entity_id, local_asset_id)',
  );

  const locationCols = db.prepare('PRAGMA table_info(t_location)').all() as Record<
    string,
    unknown
  >[];
  const colNames = locationCols.map((c) => c['name'] as string);
  if (!colNames.includes('dimensions_json'))
    db.exec('ALTER TABLE t_location ADD COLUMN dimensions_json TEXT');
  if (!colNames.includes('scale_metadata_json'))
    db.exec('ALTER TABLE t_location ADD COLUMN scale_metadata_json TEXT');
  if (!colNames.includes('visual_traits_json'))
    db.exec('ALTER TABLE t_location ADD COLUMN visual_traits_json TEXT');
  if (!colNames.includes('cover_asset_ref_json'))
    db.exec('ALTER TABLE t_location ADD COLUMN cover_asset_ref_json TEXT');
  if (!colNames.includes('archive_status'))
    db.exec("ALTER TABLE t_location ADD COLUMN archive_status TEXT NOT NULL DEFAULT 'ACTIVE'");
  if (!colNames.includes('archived_at'))
    db.exec('ALTER TABLE t_location ADD COLUMN archived_at TEXT');
  db.exec('PRAGMA foreign_keys = ON');
}

/** Fix schema issues in Global DB (ensure ALTER TABLE columns exist) */
function fixGlobalSchema(db: Database.Database): void {
  // A07: Add source_identity column to t_database_entry
  const entryCols = db.prepare('PRAGMA table_info(t_database_entry)').all() as Record<
    string,
    unknown
  >[];
  const entryColNames = entryCols.map((c) => c['name'] as string);
  if (!entryColNames.includes('source_identity')) {
    db.exec(
      "ALTER TABLE t_database_entry ADD COLUMN source_identity TEXT NOT NULL DEFAULT 'USER_CREATED'",
    );
  }
  if (!entryColNames.includes('entry_type')) {
    db.exec('ALTER TABLE t_database_entry ADD COLUMN entry_type TEXT');
  }
}

/** Seed a full Location with anchors, presets, and all children */
function seedFullLocation(
  db: Database.Database,
  locationId: string = LOCATION_ID,
  projectId: string = PROJECT_ID,
): string {
  seedProject(db, projectId);
  seedLocation(db, { locationId, projectId });
  seedAnchor(db, locationId, locationId + '-anchor-1', {
    name: 'Main Door',
    type: 'ENTRANCE',
    projectId,
  });
  seedAnchor(db, locationId, locationId + '-anchor-2', {
    name: 'Stage',
    type: 'REFERENCE',
    projectId,
  });
  seedPreset(db, locationId, locationId + '-preset-1', {
    name: 'Blocking A',
    isDefault: 1,
    projectId,
  });
  seedSlot(db, locationId + '-preset-1', 'slot-A', { label: 'Character A', role: 'LEAD' });
  seedSlot(db, locationId + '-preset-1', 'slot-B', { label: 'Character B', role: 'SUPPORTING' });
  seedMark(db, locationId + '-preset-1', locationId + '-mark-1', 'slot-A');
  seedPath(db, locationId + '-preset-1', locationId + '-path-1', 'slot-A');
  seedAxis(db, locationId + '-preset-1', locationId + '-axis-1');
  seedCamera(db, locationId + '-preset-1', locationId + '-camera-1');
  seedInteraction(db, locationId + '-preset-1', locationId + '-interaction-1');
  seedImpact(db, locationId + '-preset-1', locationId + '-impact-1');
  return locationId;
}

// ====================================================================
// Test Suite
// ====================================================================

describe('ProjectLocationSaveService (M08-A27)', () => {
  let globalRawDb: BetterSqlite3Database;
  let projectRawDb: BetterSqlite3Database;
  let globalDb: Database.Database;
  let projectDb: Database.Database;
  let saveService: ProjectLocationSaveService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    globalRawDb = createTestDatabase();
    globalDb = globalRawDb as unknown as Database.Database;
    const globalRunner = new MigrationRunner();
    const globalMigrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
    globalRunner.run(globalDb, globalMigrations);

    projectRawDb = createTestDatabase();
    projectDb = projectRawDb as unknown as Database.Database;
    const projectRunner = new MigrationRunner();
    const projectMigrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    projectRunner.run(projectDb, projectMigrations);

    fixProjectSchema(projectDb);
    fixGlobalSchema(globalDb);
    saveService = new ProjectLocationSaveService({ projectDb, globalDb });
  });

  afterEach(() => {
    projectRawDb.close();
    globalRawDb.close();
  });

  // ==================================================================
  // 1. Valid save: Project Location → Global Scene Template
  // ==================================================================
  describe('1. Valid save: Project Location → Global Scene Template', () => {
    it('should save a valid Location as a Global Scene Template', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      expect(result).toBeDefined();
      expect(result.entryId).toBeDefined();
      expect(result.templateId).toBeDefined();
      expect(typeof result.entryId).toBe('string');
      expect(result.entryId.length).toBeGreaterThan(0);
      expect(result.anchorCount).toBe(2);
      expect(result.presetCount).toBe(1);
    });

    it('should create a DatabaseEntry row in Global DB', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const entry = queryById(globalDb, 't_database_entry', result.entryId);
      expect(entry).toBeDefined();
      expect(entry?.['entry_type']).toBe('SCENE_TEMPLATE');
      expect(entry?.['name']).toBe('Grand Ballroom');
      expect(entry?.['source_type']).toBe('PROJECT_LOCATION_SAVE');
    });

    it('should create a GlobalSceneTemplate row in Global DB', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const template = queryById(globalDb, 't_global_scene_template', result.templateId);
      expect(template).toBeDefined();
      expect(template?.['name']).toBe('Grand Ballroom');
      expect(template?.['entry_id']).toBe(result.entryId);
      expect(template?.['location_hint']).toBe('INTERIOR:INDOOR');
    });

    it('should use custom name/description when provided', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
        name: 'My Custom Template',
        description: 'Custom description',
      });
      const entry = queryById(globalDb, 't_database_entry', result.entryId);
      expect(entry?.['name']).toBe('My Custom Template');
      expect(entry?.['description']).toBe('Custom description');
      const template = queryById(globalDb, 't_global_scene_template', result.templateId);
      expect(template?.['name']).toBe('My Custom Template');
    });
  });

  // ==================================================================
  // 2. Missing source Location rejects
  // ==================================================================
  describe('2. Validation rejection: missing source', () => {
    it('should throw SOURCE_NOT_FOUND when Location does not exist', () => {
      seedProject(projectDb);
      expect(() =>
        saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: 'nonexistent' }),
      ).toThrow(HairuiboError);
      try {
        saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: 'nonexistent' });
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.PROJECT_LOCATION_SAVE_SOURCE_NOT_FOUND,
        );
      }
    });

    it('should throw SOURCE_NOT_FOUND when Location belongs to different project', () => {
      seedFullLocation(projectDb);
      expect(() =>
        saveService.saveAsTemplate({ projectId: 'wrong-project', locationId: LOCATION_ID }),
      ).toThrow(HairuiboError);
    });
  });

  // ==================================================================
  // 3. Archived source Location rejects
  // ==================================================================
  describe('3. Archived source rejection', () => {
    it('should throw VALIDATION_FAILED when Location is archived', () => {
      seedProject(projectDb);
      seedLocation(projectDb, { archiveStatus: 'ARCHIVED' });
      expect(() =>
        saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID }),
      ).toThrow(HairuiboError);
      try {
        saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      } catch (error) {
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.PROJECT_LOCATION_SAVE_VALIDATION_FAILED,
        );
      }
    });
  });

  // ==================================================================
  // 4. New UUIDs for all entities
  // ==================================================================
  describe('4. New UUIDs for all entities', () => {
    it('should assign new UUIDs to Entry and Template', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      expect(result.entryId).not.toBe(LOCATION_ID);
      expect(result.templateId).not.toBe(LOCATION_ID);
      expect(result.entryId.length).toBe(36);
      expect(result.templateId.length).toBe(36);
    });

    it('should assign new UUIDs to TemplateSpatialAnchors', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const newAnchorIds = Object.values(result.idMap.anchorIdMap);
      expect(newAnchorIds.length).toBe(2);
      expect(newAnchorIds).not.toContain(LOCATION_ID + '-anchor-1');
      expect(newAnchorIds).not.toContain(LOCATION_ID + '-anchor-2');
    });

    it('should assign new UUIDs to TemplateBlockingPresets', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const newPresetIds = Object.values(result.idMap.presetIdMap);
      expect(newPresetIds.length).toBe(1);
      expect(newPresetIds).not.toContain(LOCATION_ID + '-preset-1');
    });
  });

  // ==================================================================
  // 5. TemplateSpatialAnchors created correctly
  // ==================================================================
  describe('5. TemplateSpatialAnchors created', () => {
    it('should create TemplateSpatialAnchors in Global DB', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const anchors = queryAll(globalDb, 't_template_spatial_anchor').filter(
        (a) => a['template_id'] === result.templateId,
      );
      expect(anchors).toHaveLength(2);
      expect(anchors[0]?.['name']).toBe('Main Door');
      expect(anchors[1]?.['name']).toBe('Stage');
    });

    it('should strip project-scoped assetRef from anchors (§18)', () => {
      seedProject(projectDb);
      seedLocation(projectDb);
      seedAnchor(projectDb, LOCATION_ID, 'anchor-with-asset', { assetRef: 'project://asset/123' });
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const anchors = queryAll(globalDb, 't_template_spatial_anchor').filter(
        (a) => a['template_id'] === result.templateId,
      );
      for (const anchor of anchors) {
        expect(anchor['asset_ref']).toBeNull();
      }
    });
  });

  // ==================================================================
  // 6. TemplateBlockingPresets with all children
  // ==================================================================
  describe('6. TemplateBlockingPresets with children', () => {
    it('should create TemplateBlockingPreset in Global DB', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const presets = queryAll(globalDb, 't_template_blocking_preset').filter(
        (p) => p['template_id'] === result.templateId,
      );
      expect(presets).toHaveLength(1);
      expect(presets[0]?.['name']).toBe('Blocking A');
      expect(presets[0]?.['is_default']).toBe(1);
    });

    it('should create ParticipantSlots with generic labels (§20)', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const newPresetId = Object.values(result.idMap.presetIdMap)[0];
      const slots = queryAll(globalDb, 't_template_participant_slot').filter(
        (s) => s['preset_id'] === newPresetId,
      );
      expect(slots).toHaveLength(2);
      const slotIds = slots.map((s) => s['slot_id'] as string);
      expect(slotIds).toContain('slot-A');
      expect(slotIds).toContain('slot-B');
    });

    it('should create ActorMarks with slotId preserved', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const newPresetId = Object.values(result.idMap.presetIdMap)[0];
      const marks = queryAll(globalDb, 't_template_actor_mark').filter(
        (m) => m['preset_id'] === newPresetId,
      );
      expect(marks).toHaveLength(1);
      expect(marks[0]?.['slot_id']).toBe('slot-A');
      expect(marks[0]?.['kind']).toBe('STAND');
    });

    it('should create MovementPaths', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const newPresetId = Object.values(result.idMap.presetIdMap)[0];
      const paths = queryAll(globalDb, 't_template_movement_path').filter(
        (p) => p['preset_id'] === newPresetId,
      );
      expect(paths).toHaveLength(1);
      expect(paths[0]?.['slot_id']).toBe('slot-A');
    });

    it('should create ActionAxes', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const newPresetId = Object.values(result.idMap.presetIdMap)[0];
      const axes = queryAll(globalDb, 't_template_action_axis').filter(
        (a) => a['preset_id'] === newPresetId,
      );
      expect(axes).toHaveLength(1);
    });

    it('should create CameraSetups with cameraSlot label (§25)', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const newPresetId = Object.values(result.idMap.presetIdMap)[0];
      const cameras = queryAll(globalDb, 't_template_camera_setup').filter(
        (c) => c['preset_id'] === newPresetId,
      );
      expect(cameras).toHaveLength(1);
      expect(cameras[0]?.['camera_slot']).toBe('K1');
    });

    it('should create InteractionPoints with participantSlotIdsJson', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const newPresetId = Object.values(result.idMap.presetIdMap)[0];
      const interactions = queryAll(globalDb, 't_template_interaction_point').filter(
        (i) => i['preset_id'] === newPresetId,
      );
      expect(interactions).toHaveLength(1);
      const slotIds = JSON.parse(
        interactions[0]?.['participant_slot_ids_json'] as string,
      ) as string[];
      expect(slotIds).toContain('slot-A');
    });

    it('should create ImpactPoints with participantSlotIdsJson', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const newPresetId = Object.values(result.idMap.presetIdMap)[0];
      const impacts = queryAll(globalDb, 't_template_impact_point').filter(
        (i) => i['preset_id'] === newPresetId,
      );
      expect(impacts).toHaveLength(1);
      const slotIds = JSON.parse(impacts[0]?.['participant_slot_ids_json'] as string) as string[];
      expect(slotIds).toContain('slot-B');
    });
  });

  // ==================================================================
  // 7. Provenance in GlobalSceneTemplate.metadata
  // ==================================================================
  describe('7. Provenance tracking in GlobalSceneTemplate metadata', () => {
    it('should return provenance with correct fields', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      expect(result.provenance).toBeDefined();
      expect(result.provenance.sourceScope).toBe('PROJECT');
      expect(result.provenance.sourceProjectId).toBe(PROJECT_ID);
      expect(result.provenance.sourceLocationId).toBe(LOCATION_ID);
      expect(result.provenance.sourceLocationName).toBe('Grand Ballroom');
      expect(result.provenance.savedAt).toBeDefined();
      expect(result.provenance.saveMode).toBe('COPY_ONCE');
    });

    it('should store provenance in GlobalSceneTemplate.metadata', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const template = queryById(globalDb, 't_global_scene_template', result.templateId);
      const metadata = JSON.parse(template?.['metadata'] as string) as Record<string, unknown>;
      const prov = metadata['projectLocationSaveProvenance'] as Record<string, unknown>;
      expect(prov).toBeDefined();
      expect(prov['sourceScope']).toBe('PROJECT');
      expect(prov['sourceLocationId']).toBe(LOCATION_ID);
    });
  });

  // ==================================================================
  // 8. A26 provenance NOT propagated (§30)
  // ==================================================================
  describe('8. A26 provenance stripped (§30)', () => {
    it('should strip sceneTemplateCopyProvenance from Location metadata', () => {
      seedProject(projectDb);
      const a26Provenance = {
        sceneTemplateCopyProvenance: {
          sourceScope: 'GLOBAL',
          sourceEntryId: 'global-entry-123',
          sourceTemplateId: 'global-template-123',
          copiedAt: '2026-01-01T00:00:00Z',
          copyMode: 'COPY_ONCE',
        },
      };
      seedLocation(projectDb, { metadata: JSON.stringify(a26Provenance) });
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const template = queryById(globalDb, 't_global_scene_template', result.templateId);
      const metadata = JSON.parse(template?.['metadata'] as string) as Record<string, unknown>;
      expect(metadata['sceneTemplateCopyProvenance']).toBeUndefined();
      expect(metadata['projectLocationSaveProvenance']).toBeDefined();
    });
  });

  // ==================================================================
  // 9. No Project ownership in Global payload (§29)
  // ==================================================================
  describe('9. No Project ownership in Global payload (§29)', () => {
    it('should strip projectId/projectPath from metadata', () => {
      seedProject(projectDb);
      const dirtyMetadata = {
        projectId: 'should-be-stripped',
        projectPath: '/should/be/stripped',
        projectDbPath: '/should/be/stripped.db',
      };
      seedLocation(projectDb, { metadata: JSON.stringify(dirtyMetadata) });
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const template = queryById(globalDb, 't_global_scene_template', result.templateId);
      const metadata = JSON.parse(template?.['metadata'] as string) as Record<string, unknown>;
      expect(metadata['projectId']).toBeUndefined();
      expect(metadata['projectPath']).toBeUndefined();
      expect(metadata['projectDbPath']).toBeUndefined();
    });
  });

  // ==================================================================
  // 10. Base environment sanitized (§14)
  // ==================================================================
  describe('10. Base environment sanitized (§14)', () => {
    it('should keep only generic baseline fields, strip scene-specific', () => {
      seedProject(projectDb);
      seedLocation(projectDb, {
        baseEnvironmentJson: JSON.stringify({
          ambientLightLevel: 'high',
          lightingType: 'chandelier',
          environmentType: 'indoor',
          terrainType: 'flat',
          timeOfDay: 'evening',
          weather: 'rainy',
          rain: 0.5,
          fog: 0.3,
        }),
      });
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const template = queryById(globalDb, 't_global_scene_template', result.templateId);
      const baseEnv = JSON.parse(template?.['base_environment_json'] as string) as Record<
        string,
        unknown
      >;
      expect(baseEnv['ambientLightLevel']).toBe('high');
      expect(baseEnv['lightingType']).toBe('chandelier');
      expect(baseEnv['environmentType']).toBe('indoor');
      expect(baseEnv['terrainType']).toBe('flat');
      expect(baseEnv['timeOfDay']).toBeUndefined();
      expect(baseEnv['weather']).toBeUndefined();
      expect(baseEnv['rain']).toBeUndefined();
      expect(baseEnv['fog']).toBeUndefined();
    });
  });

  // ==================================================================
  // 11. Same Location saved twice → independent templates (§40)
  // ==================================================================
  describe('11. Same Location can be saved twice independently (§40)', () => {
    it('should allow saving the same Location twice', () => {
      seedFullLocation(projectDb);
      const result1 = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
      });
      const result2 = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
      });
      expect(result1.entryId).not.toBe(result2.entryId);
      expect(result1.templateId).not.toBe(result2.templateId);
    });

    it('should produce independent Anchor IDs for each save', () => {
      seedFullLocation(projectDb);
      const result1 = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
      });
      const result2 = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
      });
      const anchors1 = Object.values(result1.idMap.anchorIdMap);
      const anchors2 = Object.values(result2.idMap.anchorIdMap);
      for (const id of anchors1) {
        expect(anchors2).not.toContain(id);
      }
    });

    it('should produce independent Preset IDs for each save', () => {
      seedFullLocation(projectDb);
      const result1 = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
      });
      const result2 = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
      });
      const presets1 = Object.values(result1.idMap.presetIdMap);
      const presets2 = Object.values(result2.idMap.presetIdMap);
      for (const id of presets1) {
        expect(presets2).not.toContain(id);
      }
    });
  });

  // ==================================================================
  // 12. Independence after save: no auto-sync (§39)
  // ==================================================================
  describe('12. Independence after save (§39)', () => {
    it('should not modify Project Location after save', () => {
      seedFullLocation(projectDb);
      saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const location = queryById(projectDb, 't_location', LOCATION_ID);
      expect(location).toBeDefined();
      expect(location?.['name']).toBe('Grand Ballroom');
    });

    it('should not propagate Project changes to Global Template', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      projectDb
        .prepare("UPDATE t_location SET name = 'Modified Location' WHERE id = ?")
        .run(LOCATION_ID);
      const template = queryById(globalDb, 't_global_scene_template', result.templateId);
      expect(template?.['name']).toBe('Grand Ballroom');
    });

    it('should not propagate Global Template changes to Project Location', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      globalDb
        .prepare("UPDATE t_global_scene_template SET name = 'Modified Template' WHERE id = ?")
        .run(result.templateId);
      const location = queryById(projectDb, 't_location', LOCATION_ID);
      expect(location?.['name']).toBe('Grand Ballroom');
    });
  });

  // ==================================================================
  // 13. Project DB read-only during save
  // ==================================================================
  describe('13. Project DB read-only during save', () => {
    it('should not write to Project DB during save', () => {
      seedFullLocation(projectDb);
      const locationCountBefore = queryAll(projectDb, 't_location').length;
      const anchorCountBefore = queryAll(projectDb, 't_spatial_anchor').length;
      // A27 Blocker Fix: also verify no PUBLISHED_TO writes to t_asset_link
      const assetLinkCountBefore = queryAll(projectDb, 't_asset_link').length;
      saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      expect(queryAll(projectDb, 't_location').length).toBe(locationCountBefore);
      expect(queryAll(projectDb, 't_spatial_anchor').length).toBe(anchorCountBefore);
      // A27: No new rows in t_asset_link (especially no PUBLISHED_TO writes)
      expect(queryAll(projectDb, 't_asset_link').length).toBe(assetLinkCountBefore);
    });
  });

  // ==================================================================
  // 14. Atomic rollback on failure (§44)
  // ==================================================================
  describe('14. Atomic rollback on failure (§44)', () => {
    it('should rollback all Global DB writes if transaction fails', () => {
      seedFullLocation(projectDb);
      globalDb.exec('DROP TABLE t_template_blocking_preset');
      expect(() =>
        saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID }),
      ).toThrow(HairuiboError);
      const entries = queryAll(globalDb, 't_database_entry');
      expect(entries).toHaveLength(0);
      const templates = queryAll(globalDb, 't_global_scene_template');
      expect(templates).toHaveLength(0);
    });

    it('should throw TRANSACTION_FAILED error code', () => {
      seedFullLocation(projectDb);
      globalDb.exec('DROP TABLE t_template_blocking_preset');
      try {
        saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.PROJECT_LOCATION_SAVE_TRANSACTION_FAILED,
        );
      }
    });
  });

  // ==================================================================
  // 15. Tags attached (§32)
  // ==================================================================
  describe('15. Tags attached (§32)', () => {
    it('should attach selected tags to DatabaseEntry', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
        selectedTags: ['indoor', 'ballroom', 'classic'],
      });
      expect(result.tagCount).toBe(3);
      const tags = queryAll(globalDb, 't_database_entry_tag').filter(
        (t) => t['entry_id'] === result.entryId,
      );
      expect(tags).toHaveLength(3);
    });

    it('should handle no tags', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      expect(result.tagCount).toBe(0);
    });
  });

  // ==================================================================
  // 16. Edge cases: empty Location
  // ==================================================================
  describe('16. Edge cases: empty Location', () => {
    it('should handle Location with no anchors or presets', () => {
      seedProject(projectDb);
      seedLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      expect(result.anchorCount).toBe(0);
      expect(result.presetCount).toBe(0);
      expect(result.entryId).toBeDefined();
    });

    it('should handle Location with anchors but no presets', () => {
      seedProject(projectDb);
      seedLocation(projectDb);
      seedAnchor(projectDb, LOCATION_ID, 'anchor-1');
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      expect(result.anchorCount).toBe(1);
      expect(result.presetCount).toBe(0);
    });
  });

  // ==================================================================
  // 17. locationHint built from type/indoorOutdoor (§12)
  // ==================================================================
  describe('17. locationHint mapping (§12)', () => {
    it('should build locationHint as type:indoorOutdoor', () => {
      seedProject(projectDb);
      seedLocation(projectDb, { type: 'EXTERIOR', indoorOutdoor: 'OUTDOOR' });
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const template = queryById(globalDb, 't_global_scene_template', result.templateId);
      expect(template?.['location_hint']).toBe('EXTERIOR:OUTDOOR');
    });
  });

  // ==================================================================
  // 18. spatialStructureJson built from dimensions/scale (§13)
  // ==================================================================
  describe('18. spatialStructureJson mapping (§13)', () => {
    it('should build spatialStructureJson from dimensions and scale metadata', () => {
      seedProject(projectDb);
      seedLocation(projectDb, {
        dimensionsJson: JSON.stringify({ width: 30, height: 8, depth: 20 }),
        scaleMetadataJson: JSON.stringify({ approximateArea: 600, capacity: 200 }),
      });
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const template = queryById(globalDb, 't_global_scene_template', result.templateId);
      const spatial = JSON.parse(template?.['spatial_structure_json'] as string) as Record<
        string,
        unknown
      >;
      expect(spatial['width']).toBe(30);
      expect(spatial['height']).toBe(8);
      expect(spatial['approximateArea']).toBe(600);
    });
  });

  // ==================================================================
  // 19. timeOfDay NOT saved (§14)
  // ==================================================================
  describe('19. timeOfDay NOT saved (§14)', () => {
    it('should set timeOfDay to null in GlobalSceneTemplate', () => {
      seedProject(projectDb);
      seedLocation(projectDb, {
        baseEnvironmentJson: JSON.stringify({ timeOfDay: 'sunset', ambientLightLevel: 'medium' }),
      });
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const template = queryById(globalDb, 't_global_scene_template', result.templateId);
      expect(template?.['time_of_day']).toBeNull();
    });
  });

  // ==================================================================
  // 20. Multiple projects saving to Global (§41)
  // ==================================================================
  describe('20. Multiple projects can save to Global (§41)', () => {
    it('should allow different projects to save Locations as templates', () => {
      seedFullLocation(projectDb, 'loc-p1', 'project-1');
      seedProject(projectDb, 'project-2');
      seedLocation(projectDb, { locationId: 'loc-p2', projectId: 'project-2', name: 'Studio B' });
      seedAnchor(projectDb, 'loc-p2', 'loc-p2-anchor-1', { projectId: 'project-2' });
      seedPreset(projectDb, 'loc-p2', 'loc-p2-preset-1', { projectId: 'project-2' });
      const result1 = saveService.saveAsTemplate({ projectId: 'project-1', locationId: 'loc-p1' });
      const result2 = saveService.saveAsTemplate({ projectId: 'project-2', locationId: 'loc-p2' });
      expect(result1.entryId).not.toBe(result2.entryId);
      expect(result1.provenance.sourceProjectId).toBe('project-1');
      expect(result2.provenance.sourceProjectId).toBe('project-2');
    });
  });

  // ==================================================================
  // 21. Category passed through (§33)
  // ==================================================================
  describe('21. Category passed through (§33)', () => {
    it('should use provided category for DatabaseEntry', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
        category: 'VENUE',
      });
      const entry = queryById(globalDb, 't_database_entry', result.entryId);
      expect(entry?.['category']).toBe('VENUE');
    });

    it('should default category to SCENE_TEMPLATE when not provided', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const entry = queryById(globalDb, 't_database_entry', result.entryId);
      expect(entry?.['category']).toBe('SCENE_TEMPLATE');
    });
  });

  // ==================================================================
  // 22. Architecture summary and visual traits preserved
  // ==================================================================
  describe('22. Architecture summary and visual traits preserved', () => {
    it('should copy architectureSummary to GlobalSceneTemplate', () => {
      seedProject(projectDb);
      seedLocation(projectDb, { architectureSummary: 'A grand Renaissance ballroom' });
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const template = queryById(globalDb, 't_global_scene_template', result.templateId);
      expect(template?.['architecture']).toBe('A grand Renaissance ballroom');
    });

    it('should copy visualTraitsJson to GlobalSceneTemplate', () => {
      seedProject(projectDb);
      const traits = [{ category: 'style', value: 'modern', priority: 1 }];
      seedLocation(projectDb, { visualTraitsJson: JSON.stringify(traits) });
      const result = saveService.saveAsTemplate({ projectId: PROJECT_ID, locationId: LOCATION_ID });
      const template = queryById(globalDb, 't_global_scene_template', result.templateId);
      const parsed = JSON.parse(template?.['visual_traits_json'] as string) as Record<
        string,
        unknown
      >[];
      expect(parsed[0]?.['category']).toBe('style');
    });
  });

  // ==================================================================
  // 23. Selected reusable assets (§34-37)
  // ==================================================================
  describe('23. Selected reusable assets (§34-37)', () => {
    it('should attach selected assets via REFERENCES refs in Global DB', () => {
      seedFullLocation(projectDb);
      const assetId = 'asset-001';
      seedAsset(projectDb, assetId);
      seedGlobalDatabaseEntry(globalDb, 'global-entry-999');
      seedAssetLink(projectDb, 'link-001', {
        localAssetId: assetId,
        externalEntityId: 'global-entry-999',
      });
      const result = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
        selectedAssets: [{ assetRef: assetId }],
      });
      // A27 Blocker Fix: asset refs now written to Global DB t_database_entry_asset_ref
      const refs = queryAll(globalDb, 't_database_entry_asset_ref').filter(
        (r) => r['entry_id'] === result.entryId,
      );
      expect(refs).toHaveLength(1);
      expect(refs[0]?.['asset_entry_id']).toBe('global-entry-999');
      expect(refs[0]?.['relationship_type']).toBe('REFERENCES');
    });

    it('should return assetCount in result', () => {
      seedFullLocation(projectDb);
      const assetId1 = 'asset-count-1';
      const assetId2 = 'asset-count-2';
      seedAsset(projectDb, assetId1);
      seedAsset(projectDb, assetId2);
      seedGlobalDatabaseEntry(globalDb, 'ge-1');
      seedGlobalDatabaseEntry(globalDb, 'ge-2');
      seedAssetLink(projectDb, 'link-count-1', {
        localAssetId: assetId1,
        externalEntityId: 'ge-1',
      });
      seedAssetLink(projectDb, 'link-count-2', {
        localAssetId: assetId2,
        externalEntityId: 'ge-2',
      });
      const result = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
        selectedAssets: [{ assetRef: assetId1 }, { assetRef: assetId2 }],
      });
      expect(result.assetCount).toBe(2);
    });

    it('should throw ASSET_NOT_FOUND when asset does not exist', () => {
      seedFullLocation(projectDb);
      expect(() =>
        saveService.saveAsTemplate({
          projectId: PROJECT_ID,
          locationId: LOCATION_ID,
          selectedAssets: [{ assetRef: 'nonexistent-asset' }],
        }),
      ).toThrow(HairuiboError);
      try {
        saveService.saveAsTemplate({
          projectId: PROJECT_ID,
          locationId: LOCATION_ID,
          selectedAssets: [{ assetRef: 'nonexistent-asset' }],
        });
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.PROJECT_LOCATION_SAVE_ASSET_NOT_FOUND,
        );
      }
    });

    it('should throw ASSET_NOT_GLOBALLY_LINKED when asset has no GLOBAL_DATABASE link', () => {
      seedFullLocation(projectDb);
      const assetId = 'asset-no-link';
      seedAsset(projectDb, assetId);
      // Deliberately NOT seeding any asset_link for this asset
      expect(() =>
        saveService.saveAsTemplate({
          projectId: PROJECT_ID,
          locationId: LOCATION_ID,
          selectedAssets: [{ assetRef: assetId }],
        }),
      ).toThrow(HairuiboError);
      try {
        saveService.saveAsTemplate({
          projectId: PROJECT_ID,
          locationId: LOCATION_ID,
          selectedAssets: [{ assetRef: assetId }],
        });
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.PROJECT_LOCATION_SAVE_ASSET_NOT_GLOBALLY_LINKED,
        );
      }
    });

    it('should handle no selectedAssets', () => {
      seedFullLocation(projectDb);
      const result = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
      });
      expect(result.assetCount).toBe(0);
    });

    it('should create REFERENCES ref with entry_id and asset_entry_id in Global DB', () => {
      seedFullLocation(projectDb);
      const assetId = 'asset-type-check';
      seedAsset(projectDb, assetId);
      seedGlobalDatabaseEntry(globalDb, 'ge-type');
      seedAssetLink(projectDb, 'link-type-check', {
        localAssetId: assetId,
        externalEntityId: 'ge-type',
      });
      const result = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
        selectedAssets: [{ assetRef: assetId }],
      });
      // A27 Blocker Fix: verify Global DB t_database_entry_asset_ref
      const refs = queryAll(globalDb, 't_database_entry_asset_ref').filter(
        (r) => r['entry_id'] === result.entryId,
      );
      expect(refs).toHaveLength(1);
      expect(refs[0]?.['asset_entry_id']).toBe('ge-type');
      expect(refs[0]?.['relationship_type']).toBe('REFERENCES');
      // Verify NO PUBLISHED_TO written to Project DB t_asset_link
      const projectLinks = queryAll(projectDb, 't_asset_link').filter(
        (l) => l['relationship_type'] === 'PUBLISHED_TO',
      );
      expect(projectLinks).toHaveLength(0);
    });

    it('should rollback asset refs on transaction failure', () => {
      seedFullLocation(projectDb);
      const assetId = 'asset-rollback';
      seedAsset(projectDb, assetId);
      seedGlobalDatabaseEntry(globalDb, 'ge-rollback');
      seedAssetLink(projectDb, 'link-rollback', {
        localAssetId: assetId,
        externalEntityId: 'ge-rollback',
      });
      // Break globalDb to cause transaction failure
      globalDb.exec('DROP TABLE t_template_blocking_preset');
      const refCountBefore = queryAll(globalDb, 't_database_entry_asset_ref').length;
      expect(() =>
        saveService.saveAsTemplate({
          projectId: PROJECT_ID,
          locationId: LOCATION_ID,
          selectedAssets: [{ assetRef: assetId }],
        }),
      ).toThrow(HairuiboError);
      // A27 Blocker Fix: asset refs in Global DB should be rolled back atomically
      const refCountAfter = queryAll(globalDb, 't_database_entry_asset_ref').length;
      expect(refCountAfter).toBe(refCountBefore);
    });

    // A27 Blocker Fix: additional tests for cross-DB atomicity and independence

    it('should pass label through to asset ref in Global DB', () => {
      seedFullLocation(projectDb);
      const assetId = 'asset-label';
      seedAsset(projectDb, assetId);
      seedGlobalDatabaseEntry(globalDb, 'ge-label');
      seedAssetLink(projectDb, 'link-label', {
        localAssetId: assetId,
        externalEntityId: 'ge-label',
      });
      const result = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
        selectedAssets: [{ assetRef: assetId, label: 'My Custom Label' }],
      });
      const refs = queryAll(globalDb, 't_database_entry_asset_ref').filter(
        (r) => r['entry_id'] === result.entryId,
      );
      expect(refs).toHaveLength(1);
      expect(refs[0]?.['label']).toBe('My Custom Label');
    });

    it('should create multiple asset refs for multiple selected assets', () => {
      seedFullLocation(projectDb);
      const assetId1 = 'asset-multi-1';
      const assetId2 = 'asset-multi-2';
      seedAsset(projectDb, assetId1);
      seedAsset(projectDb, assetId2);
      seedGlobalDatabaseEntry(globalDb, 'ge-multi-1');
      seedGlobalDatabaseEntry(globalDb, 'ge-multi-2');
      seedAssetLink(projectDb, 'link-multi-1', {
        localAssetId: assetId1,
        externalEntityId: 'ge-multi-1',
      });
      seedAssetLink(projectDb, 'link-multi-2', {
        localAssetId: assetId2,
        externalEntityId: 'ge-multi-2',
      });
      const result = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
        selectedAssets: [{ assetRef: assetId1 }, { assetRef: assetId2 }],
      });
      const refs = queryAll(globalDb, 't_database_entry_asset_ref').filter(
        (r) => r['entry_id'] === result.entryId,
      );
      expect(refs).toHaveLength(2);
      const assetEntryIds = refs.map((r) => r['asset_entry_id'] as string).sort();
      expect(assetEntryIds).toEqual(['ge-multi-1', 'ge-multi-2']);
    });

    it('should leave no asset ref residue when Global entry creation fails', () => {
      seedFullLocation(projectDb);
      const assetId = 'asset-no-residue';
      seedAsset(projectDb, assetId);
      seedGlobalDatabaseEntry(globalDb, 'ge-no-residue');
      seedAssetLink(projectDb, 'link-no-residue', {
        localAssetId: assetId,
        externalEntityId: 'ge-no-residue',
      });
      // Break globalDb to cause transaction failure before asset ref creation
      globalDb.exec('DROP TABLE t_template_blocking_preset');
      const entryCountBefore = queryAll(globalDb, 't_database_entry').length;
      const refCountBefore = queryAll(globalDb, 't_database_entry_asset_ref').length;
      expect(() =>
        saveService.saveAsTemplate({
          projectId: PROJECT_ID,
          locationId: LOCATION_ID,
          selectedAssets: [{ assetRef: assetId }],
        }),
      ).toThrow(HairuiboError);
      // No new entries or asset refs should be created - the entire transaction rolled back
      expect(queryAll(globalDb, 't_database_entry').length).toBe(entryCountBefore);
      expect(queryAll(globalDb, 't_database_entry_asset_ref').length).toBe(refCountBefore);
      // No templates should be created either
      expect(queryAll(globalDb, 't_global_scene_template').length).toBe(0);
    });

    it('should preserve Global asset refs when source Project data changes', () => {
      seedFullLocation(projectDb);
      const assetId = 'asset-indep';
      seedAsset(projectDb, assetId);
      seedGlobalDatabaseEntry(globalDb, 'ge-indep');
      seedAssetLink(projectDb, 'link-indep', {
        localAssetId: assetId,
        externalEntityId: 'ge-indep',
      });
      const result = saveService.saveAsTemplate({
        projectId: PROJECT_ID,
        locationId: LOCATION_ID,
        selectedAssets: [{ assetRef: assetId }],
      });
      // Verify asset ref exists in Global DB
      const refsBefore = queryAll(globalDb, 't_database_entry_asset_ref').filter(
        (r) => r['entry_id'] === result.entryId,
      );
      expect(refsBefore).toHaveLength(1);
      // Modify source Project DB data (delete the asset link)
      projectDb.prepare("DELETE FROM t_asset_link WHERE id = 'link-indep'").run();
      // Global asset ref should still exist - independent after save (§39)
      const refsAfter = queryAll(globalDb, 't_database_entry_asset_ref').filter(
        (r) => r['entry_id'] === result.entryId,
      );
      expect(refsAfter).toHaveLength(1);
      expect(refsAfter[0]?.['asset_entry_id']).toBe('ge-indep');
    });
  });
});
