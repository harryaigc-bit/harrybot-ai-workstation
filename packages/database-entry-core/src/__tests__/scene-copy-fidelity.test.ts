/**
 * M08 Scene copy — DATA FIDELITY (A26 Global → Project, A27 Project → Global, B15 via Place)
 *
 * Real Global + Project databases (production migrations). One RICH Project Location —
 * architecture, dimensions, scale, visual traits, a stable base environment (A18 vocabulary
 * AND the A27 baseline keys, plus transient keys that must NOT travel), anchors (canonical,
 * legacy-only and soft-deleted), generic blocking presets with all seven child tables (and a
 * soft-deleted preset), tags and a reusable reference asset — is pushed through the formal copy
 * services in both directions. Every field is classified:
 *
 *   KEEP        the formal contract says it must survive the copy
 *   STRIP       project-specific / transient data that the contract says must NOT travel
 *   NO MAPPING  the target side has no place for it (verified against the real schema)
 *
 * and the SAME classification is asserted from both sides against an explicit expectation —
 * never "whatever came out is fine".
 */

/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import type Database from 'better-sqlite3';
import {
  getMigrationsForScope,
  DATABASE_SCOPES,
  MigrationRunner,
  SpatialAnchorRepository,
  BlockingPresetRepository,
} from '@hairuibo/database';
import { initSqlJsOnce, createTestDatabase } from '../test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '../test-helpers/sqlite-adapter';
import { GlobalSceneTemplateRepository } from '../global-scene-template-repository';
import { TemplateSpatialAnchorRepository } from '../template-spatial-anchor-repository';
import { TemplateBlockingPresetRepository } from '../template-blocking-preset-repository';
import { TemplateParticipantSlotRepository } from '../template-participant-slot-repository';
import { TemplateActorMarkRepository } from '../template-actor-mark-repository';
import { TemplateMovementPathRepository } from '../template-movement-path-repository';
import { TemplateActionAxisRepository } from '../template-action-axis-repository';
import { TemplateCameraSetupRepository } from '../template-camera-setup-repository';
import { TemplateInteractionPointRepository } from '../template-interaction-point-repository';
import { TemplateImpactPointRepository } from '../template-impact-point-repository';
import { DatabaseEntryTagRepository } from '../database-entry-tag-repository';
import { DatabaseEntryAssetRefRepository } from '../database-entry-asset-ref-repository';
import { ProjectLocationSaveService } from '../project-location-save-service';
import { SceneTemplateCopyService } from '../scene-template-copy-service';
import { PlaceLocationCopyService } from '../place-location-copy-service';

const P1 = 'proj-1';
const P2 = 'proj-2';

// ---- schema fixes shared with the A26/A27/B15 suites (sql.js ALTER TABLE quirks) ----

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

// ---- the rich Project Location -------------------------------------------------------------------

const L = 'loc-rich';
const ASSET_HALL = 'ast-hall';
const ASSET_BANNER = 'ast-banner';
const ASSET_COVER = 'ast-cover';
const GLOBAL_ASSET_HALL = 'gent-hall';
const GLOBAL_ASSET_BANNER = 'gent-banner';
const PROJECT_PATH = '/secret/project-one';

/** Everything that must survive, written out by hand (ids excluded). */
const EXPECTED_BASE_ENVIRONMENT = {
  architecturalStyle: 'Gothic',
  permanentFixtures: ['throne', 'chandelier'],
  structuralMaterials: ['stone', 'oak'],
  defaultAmbientLevel: 'dim',
  permanentAtmosphere: ['dust'],
  customProperties: { vaultHeightMeters: 12 },
  // the A27 baseline keys are kept as well
  ambientLightLevel: 'low',
  lightingType: 'torch',
};

const EXPECTED_CONTENT = {
  architecture: 'Stone vaulted hall with a gallery',
  dimensions: { width: 30, height: 12, depth: 20 },
  scale: { approximateArea: 600, capacity: 150, floors: 2 },
  visualTraits: [
    { category: 'style', value: 'gothic', priority: 1 },
    { category: 'material', value: 'stone', priority: 2 },
  ],
  baseEnvironment: EXPECTED_BASE_ENVIRONMENT,
  classification: { type: 'INTERIOR', indoorOutdoor: 'INDOOR' },
  anchors: [
    {
      type: 'DOOR',
      name: 'Great Door',
      position: { x: 1, y: 0, z: 0 },
      orientation: { yaw: 90, pitch: 0, roll: 0 },
      dimensions: { width: 2, height: 3, depth: 0.2 },
      fixed: true,
      description: 'Oak door',
      sortOrder: 0,
    },
    {
      type: 'TABLE',
      name: 'Long Table',
      position: { x: 5, y: 0, z: 2 },
      orientation: null,
      dimensions: { width: 6, height: 1, depth: 2 },
      fixed: false,
      description: null,
      sortOrder: 1,
    },
    {
      type: 'ZONE',
      name: 'Dais',
      position: { x: 0, y: 0.5, z: 10 },
      orientation: { yaw: 180, pitch: 0, roll: 0 },
      dimensions: null,
      fixed: true,
      description: null,
      sortOrder: 2,
    },
    {
      // written by the pre-fidelity A26 (legacy columns only): its position must still travel
      type: 'PROP',
      name: 'Brazier',
      position: { x: 3, y: 0, z: 1 },
      orientation: null,
      dimensions: null,
      fixed: false,
      description: null,
      sortOrder: 3,
    },
  ],
  presets: [
    {
      name: 'Parley',
      description: 'Two-hander',
      isDefault: true,
      sortOrder: 0,
      participantSlots: [
        { slotId: 'lord', label: 'Lord', role: 'LEAD', sortOrder: 0 },
        { slotId: 'envoy', label: 'Envoy', role: 'SUPPORT', sortOrder: 1 },
      ],
      actorMarks: [
        {
          slotId: 'lord',
          kind: 'STAND',
          position: { x: 2, y: 0, z: 3 },
          facing: { yaw: 10, pitch: 0, roll: 0 },
          hold: 'still',
          time: 0,
          notes: 'center',
          sortOrder: 0,
        },
        {
          slotId: 'envoy',
          kind: 'ENTER',
          position: { x: 0, y: 0, z: 0 },
          facing: { yaw: 90, pitch: 0, roll: 0 },
          hold: null,
          time: 2.5,
          notes: null,
          sortOrder: 1,
        },
      ],
      movementPaths: [
        {
          slotId: 'envoy',
          orderedPoints: [
            { x: 0, y: 0 },
            { x: 2, y: 0, z: 0 },
            { x: 2, y: 0, z: 3 },
          ],
          direction: 'FORWARD',
          startTime: 0,
          endTime: 4,
          speed: 1.5,
          notes: 'approach',
          sortOrder: 0,
        },
      ],
      actionAxes: [
        {
          start: { x: 0, y: 0, z: 0 },
          end: { x: 10, y: 0, z: 0 },
          notes: 'action line',
          sortOrder: 0,
        },
      ],
      cameraSetups: [
        {
          cameraSlot: 'K1',
          position: { x: 5, y: 1.6, z: 10 },
          facing: { yaw: 180, pitch: -5, roll: 0 },
          targetPosition: { x: 2, y: 1, z: 3 },
          shotSize: 'WIDE',
          lensRef: '35mm',
          movement: 'STATIC',
          notes: null,
          sortOrder: 0,
        },
        {
          cameraSlot: 'K2',
          position: { x: 1, y: 1.4, z: 4 },
          facing: { yaw: 45, pitch: 0, roll: 0 },
          targetPosition: null,
          shotSize: 'CLOSE',
          lensRef: null,
          movement: 'DOLLY',
          notes: 'push in',
          sortOrder: 1,
        },
      ],
      interactionPoints: [
        {
          position: { x: 2, y: 0, z: 3 },
          participantSlotIds: ['lord', 'envoy'],
          type: 'HANDSHAKE',
          notes: null,
          sortOrder: 0,
        },
      ],
      impactPoints: [
        {
          position: { x: 3, y: 0, z: 1 },
          participantSlotIds: ['lord'],
          type: 'FALL',
          notes: 'stumble',
          sortOrder: 0,
        },
      ],
    },
    {
      name: 'Banquet',
      description: null,
      isDefault: false,
      sortOrder: 1,
      participantSlots: [{ slotId: 'guest', label: 'Guest', role: null, sortOrder: 0 }],
      actorMarks: [],
      movementPaths: [],
      actionAxes: [],
      cameraSetups: [
        {
          cameraSlot: 'K1',
          position: { x: 0, y: 2, z: 8 },
          facing: { yaw: 0, pitch: 0, roll: 0 },
          targetPosition: null,
          shotSize: 'MEDIUM',
          lensRef: null,
          movement: 'STATIC',
          notes: null,
          sortOrder: 0,
        },
      ],
      interactionPoints: [],
      impactPoints: [],
    },
  ],
};

function seedProject(db: Database.Database, id: string, path: string): void {
  db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'FILM', ?)`).run(
    id,
    `Project ${id}`,
    path,
  );
}

/** What the canonical (A22/A23) writers leave in the database. */
function seedRichLocation(db: Database.Database, projectId: string, locationId = L): void {
  const baseEnvironment = {
    ...EXPECTED_BASE_ENVIRONMENT,
    customProperties: { vaultHeightMeters: 12, weather: 'rain' }, // transient inside custom props
    timeOfDay: 'night', // transient
    weather: 'storm', // transient
    smoke: true, // transient
  };
  const metadata = {
    projectId,
    projectPath: PROJECT_PATH,
    sceneId: 'scene-9',
    editorState: { zoom: 2 },
    autoSync: true,
    sceneTemplateCopyProvenance: {
      sourceScope: 'GLOBAL',
      sourceEntryId: 'older-entry',
      sourceTemplateId: 'older-template',
      copiedAt: '2026-01-01T00:00:00Z',
      copyMode: 'COPY_ONCE',
    },
  };
  db.prepare(
    `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, description, architecture_summary,
       dimensions_json, scale_metadata_json, visual_traits_json, base_environment_json, cover_asset_ref_json,
       metadata, archive_status, sort_order, created_at, updated_at)
     VALUES (?, ?, 'Castle Hall', 'INTERIOR', 'INDOOR', 'A vaulted hall', ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 7, datetime('now'), datetime('now'))`,
  ).run(
    locationId,
    projectId,
    EXPECTED_CONTENT.architecture,
    JSON.stringify(EXPECTED_CONTENT.dimensions),
    JSON.stringify(EXPECTED_CONTENT.scale),
    JSON.stringify(EXPECTED_CONTENT.visualTraits),
    JSON.stringify(baseEnvironment),
    JSON.stringify({ assetId: ASSET_COVER }),
    JSON.stringify(metadata),
  );

  const anchor = db.prepare(
    `INSERT INTO t_spatial_anchor (id, project_id, location_id, anchor_type, type, name, position_x, position_y, position_z,
       orientation_yaw, orientation_pitch, orientation_roll, dimensions_width, dimensions_height, dimensions_depth,
       fixed, asset_ref, description, sort_order, deleted_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
  );
  anchor.run(
    'anc-door',
    projectId,
    locationId,
    'DOOR',
    'DOOR',
    'Great Door',
    1,
    0,
    0,
    90,
    0,
    0,
    2,
    3,
    0.2,
    1,
    ASSET_HALL,
    'Oak door',
    0,
    null,
  );
  anchor.run(
    'anc-table',
    projectId,
    locationId,
    'TABLE',
    'TABLE',
    'Long Table',
    5,
    0,
    2,
    null,
    null,
    null,
    6,
    1,
    2,
    0,
    null,
    null,
    1,
    null,
  );
  anchor.run(
    'anc-dais',
    projectId,
    locationId,
    'ZONE',
    'ZONE',
    'Dais',
    0,
    0.5,
    10,
    180,
    0,
    0,
    null,
    null,
    null,
    1,
    null,
    null,
    2,
    null,
  );
  anchor.run(
    'anc-gone',
    projectId,
    locationId,
    'PROP',
    'PROP',
    'Removed Chair',
    9,
    9,
    9,
    null,
    null,
    null,
    null,
    null,
    null,
    0,
    null,
    null,
    4,
    '2026-02-02T00:00:00Z',
  );
  // a row written by the old A26: legacy columns only
  db.prepare(
    `INSERT INTO t_spatial_anchor (id, project_id, location_id, name, anchor_type, position_json, sort_order, created_at, updated_at)
     VALUES ('anc-legacy', ?, ?, 'Brazier', 'PROP', '{"x":3,"y":0,"z":1}', 3, datetime('now'), datetime('now'))`,
  ).run(projectId, locationId);

  db.prepare(
    `INSERT INTO t_blocking_preset (id, project_id, location_id, name, description, is_default, sort_order, preview_data_json, metadata, created_at, updated_at)
     VALUES ('pre-parley', ?, ?, 'Parley', 'Two-hander', 1, 0, '{"derived":true}', '{"note":"x"}', datetime('now'), datetime('now'))`,
  ).run(projectId, locationId);
  db.prepare(
    `INSERT INTO t_blocking_preset (id, project_id, location_id, name, description, is_default, sort_order, created_at, updated_at)
     VALUES ('pre-banquet', ?, ?, 'Banquet', NULL, 0, 1, datetime('now'), datetime('now'))`,
  ).run(projectId, locationId);
  db.prepare(
    `INSERT INTO t_blocking_preset (id, project_id, location_id, name, is_default, sort_order, deleted_at, created_at, updated_at)
     VALUES ('pre-gone', ?, ?, 'Deleted preset', 0, 2, '2026-02-02T00:00:00Z', datetime('now'), datetime('now'))`,
  ).run(projectId, locationId);

  const slot = db.prepare(
    `INSERT INTO t_blocking_participant_slot (id, preset_id, slot_id, label, role, sort_order) VALUES (?, ?, ?, ?, ?, ?)`,
  );
  slot.run('slot-src-1', 'pre-parley', 'lord', 'Lord', 'LEAD', 0);
  slot.run('slot-src-2', 'pre-parley', 'envoy', 'Envoy', 'SUPPORT', 1);
  slot.run('slot-src-3', 'pre-banquet', 'guest', 'Guest', null, 0);
  slot.run('slot-src-4', 'pre-gone', 'ghost', 'Ghost', null, 0);

  const mark = db.prepare(
    `INSERT INTO t_blocking_actor_mark (id, preset_id, slot_id, kind, position_x, position_y, position_z, facing_yaw, facing_pitch, facing_roll, hold, time, notes, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  mark.run('mark-src-1', 'pre-parley', 'lord', 'STAND', 2, 0, 3, 10, 0, 0, 'still', 0, 'center', 0);
  mark.run('mark-src-2', 'pre-parley', 'envoy', 'ENTER', 0, 0, 0, 90, 0, 0, null, 2.5, null, 1);

  db.prepare(
    `INSERT INTO t_blocking_movement_path (id, preset_id, slot_id, ordered_points_json, direction, start_time, end_time, speed, notes, sort_order)
     VALUES ('path-src-1', 'pre-parley', 'envoy', ?, 'FORWARD', 0, 4, 1.5, 'approach', 0)`,
  ).run(JSON.stringify(EXPECTED_CONTENT.presets[0]!.movementPaths[0]!.orderedPoints));
  db.prepare(
    `INSERT INTO t_blocking_action_axis (id, preset_id, start_x, start_y, start_z, end_x, end_y, end_z, notes, sort_order)
     VALUES ('axis-src-1', 'pre-parley', 0, 0, 0, 10, 0, 0, 'action line', 0)`,
  ).run();
  const camera = db.prepare(
    `INSERT INTO t_blocking_camera_setup (id, preset_id, camera_slot, position_x, position_y, position_z, facing_yaw, facing_pitch, facing_roll, target_position_json, shot_size, lens_ref, movement, notes, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  camera.run(
    'cam-src-1',
    'pre-parley',
    'K1',
    5,
    1.6,
    10,
    180,
    -5,
    0,
    '{"x":2,"y":1,"z":3}',
    'WIDE',
    '35mm',
    'STATIC',
    null,
    0,
  );
  camera.run(
    'cam-src-2',
    'pre-parley',
    'K2',
    1,
    1.4,
    4,
    45,
    0,
    0,
    null,
    'CLOSE',
    null,
    'DOLLY',
    'push in',
    1,
  );
  camera.run(
    'cam-src-3',
    'pre-banquet',
    'K1',
    0,
    2,
    8,
    0,
    0,
    0,
    null,
    'MEDIUM',
    null,
    'STATIC',
    null,
    0,
  );
  db.prepare(
    `INSERT INTO t_blocking_interaction_point (id, preset_id, position_x, position_y, position_z, participant_slot_ids_json, type, notes, sort_order)
     VALUES ('int-src-1', 'pre-parley', 2, 0, 3, '["lord","envoy"]', 'HANDSHAKE', NULL, 0)`,
  ).run();
  db.prepare(
    `INSERT INTO t_blocking_impact_point (id, preset_id, position_x, position_y, position_z, participant_slot_ids_json, type, notes, sort_order)
     VALUES ('imp-src-1', 'pre-parley', 3, 0, 1, '["lord"]', 'FALL', 'stumble', 0)`,
  ).run();
}

function seedAsset(db: Database.Database, projectId: string, id: string, name: string): void {
  db.prepare(
    `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, lifecycle_state, health_state, created_at, updated_at)
     VALUES (?, ?, 'image', ?, 'image/png', ?, 8, 'sha', 'ACTIVE', 'HEALTHY', datetime('now'), datetime('now'))`,
  ).run(id, projectId, name, `assets/${id}.png`);
}

function linkAsset(
  db: Database.Database,
  projectId: string,
  linkId: string,
  assetId: string,
  globalEntryId: string,
): void {
  db.prepare(
    `INSERT INTO t_asset_link (id, project_id, local_asset_id, external_scope, external_entity_type, external_entity_id, relationship_type, link_state, created_at, updated_at)
     VALUES (?, ?, ?, 'GLOBAL_DATABASE', 'DATABASE_ENTRY', ?, 'sync', 'LINKED', datetime('now'), datetime('now'))`,
  ).run(linkId, projectId, assetId, globalEntryId);
}

function seedGlobalAssetEntry(db: Database.Database, id: string, name: string): void {
  db.prepare(
    `INSERT INTO t_database_entry (id, category, name, source_identity, entry_type, created_at, updated_at)
     VALUES (?, 'ASSET', ?, 'USER_CREATED', 'ASSET', datetime('now'), datetime('now'))`,
  ).run(id, name);
}

// ---- normalised readers (canonical readers only: what real consumers see) ----------------------------------

const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const parse = (text: unknown): any => (typeof text === 'string' ? JSON.parse(text) : null);

function projectLocation(db: Database.Database, projectId: string, locationId: string) {
  const row = db.prepare('SELECT * FROM t_location WHERE id = ?').get(locationId) as any;
  const anchors = new SpatialAnchorRepository(db).findByLocationId(locationId, projectId);
  const presetRepo = new BlockingPresetRepository(db);
  const presets = presetRepo.findByLocationId(locationId, projectId).map((p) => {
    const d = presetRepo.getDetail(p.id, projectId)!;
    return {
      name: d.name,
      description: d.description,
      isDefault: d.isDefault,
      sortOrder: d.sortOrder,
      participantSlots: d.participantSlots.map((s) => ({
        slotId: s.slotId,
        label: s.label,
        role: s.role,
        sortOrder: s.sortOrder,
      })),
      actorMarks: d.actorMarks.map((m) => ({
        slotId: m.slotId,
        kind: m.kind,
        position: m.position,
        facing: m.facing,
        hold: m.hold,
        time: m.time,
        notes: m.notes,
        sortOrder: m.sortOrder,
      })),
      movementPaths: d.movementPaths.map((m) => ({
        slotId: m.slotId,
        orderedPoints: m.orderedPoints,
        direction: m.direction,
        startTime: m.startTime,
        endTime: m.endTime,
        speed: m.speed,
        notes: m.notes,
        sortOrder: m.sortOrder,
      })),
      actionAxes: d.actionAxes.map((a) => ({
        start: a.start,
        end: a.end,
        notes: a.notes,
        sortOrder: a.sortOrder,
      })),
      cameraSetups: d.cameraSetups.map((c) => ({
        cameraSlot: c.cameraSlot,
        position: c.position,
        facing: c.facing,
        targetPosition: c.targetPosition,
        shotSize: c.shotSize,
        lensRef: c.lensRef,
        movement: c.movement,
        notes: c.notes,
        sortOrder: c.sortOrder,
      })),
      interactionPoints: d.interactionPoints.map((i) => ({
        position: i.position,
        participantSlotIds: i.participantSlotIds,
        type: i.type,
        notes: i.notes,
        sortOrder: i.sortOrder,
      })),
      impactPoints: d.impactPoints.map((i) => ({
        position: i.position,
        participantSlotIds: i.participantSlotIds,
        type: i.type,
        notes: i.notes,
        sortOrder: i.sortOrder,
      })),
    };
  });
  return {
    raw: row,
    content: json({
      architecture: row['architecture_summary'],
      dimensions: parse(row['dimensions_json']),
      scale: parse(row['scale_metadata_json']),
      visualTraits: parse(row['visual_traits_json']),
      baseEnvironment: parse(row['base_environment_json']),
      classification: { type: row['type'], indoorOutdoor: row['indoor_outdoor'] },
      anchors: anchors.map((a) => ({
        type: a.type,
        name: a.name,
        position: a.position,
        orientation: a.orientation,
        dimensions: a.dimensions,
        fixed: a.fixed,
        description: a.description,
        sortOrder: a.sortOrder,
      })),
      presets,
    }),
    anchorAssetRefs: anchors.map((a) => a.assetRef),
  };
}

const num = (v: number | null): number | undefined => (v === null ? undefined : v);
const pos = (x: number | null, y: number | null, z: number | null) =>
  x === null || y === null ? null : { x, y, ...(z !== null ? { z } : {}) };
const ori = (yaw: number | null, pitch: number | null, roll: number | null) =>
  yaw === null
    ? null
    : { yaw, ...(pitch !== null ? { pitch } : {}), ...(roll !== null ? { roll } : {}) };

function globalTemplate(db: Database.Database, templateId: string) {
  const t = new GlobalSceneTemplateRepository(db).findById(templateId)!;
  const anchors = new TemplateSpatialAnchorRepository(db).findByTemplateId(templateId);
  const presets = new TemplateBlockingPresetRepository(db)
    .findByTemplateId(templateId)
    .map((p) => ({
      name: p.name,
      description: p.description,
      isDefault: p.isDefault === 1,
      sortOrder: p.sortOrder,
      participantSlots: new TemplateParticipantSlotRepository(db)
        .findByPresetId(p.id)
        .map((s) => ({ slotId: s.slotId, label: s.label, role: s.role, sortOrder: s.sortOrder })),
      actorMarks: new TemplateActorMarkRepository(db).findByPresetId(p.id).map((m) => ({
        slotId: m.slotId,
        kind: m.kind,
        position: pos(m.positionX, m.positionY, m.positionZ),
        facing: ori(m.facingYaw, m.facingPitch, m.facingRoll),
        hold: m.hold,
        time: m.time,
        notes: m.notes,
        sortOrder: m.sortOrder,
      })),
      movementPaths: new TemplateMovementPathRepository(db).findByPresetId(p.id).map((m) => ({
        slotId: m.slotId,
        orderedPoints: parse(m.orderedPointsJson),
        direction: m.direction,
        startTime: m.startTime,
        endTime: m.endTime,
        speed: m.speed,
        notes: m.notes,
        sortOrder: m.sortOrder,
      })),
      actionAxes: new TemplateActionAxisRepository(db).findByPresetId(p.id).map((a) => ({
        start: pos(a.startX, a.startY, a.startZ),
        end: pos(a.endX, a.endY, a.endZ),
        notes: a.notes,
        sortOrder: a.sortOrder,
      })),
      cameraSetups: new TemplateCameraSetupRepository(db).findByPresetId(p.id).map((c) => ({
        cameraSlot: c.cameraSlot,
        position: pos(c.positionX, c.positionY, c.positionZ),
        facing: ori(c.facingYaw, c.facingPitch, c.facingRoll),
        targetPosition: parse(c.targetPositionJson),
        shotSize: c.shotSize,
        lensRef: c.lensRef,
        movement: c.movement,
        notes: c.notes,
        sortOrder: c.sortOrder,
      })),
      interactionPoints: new TemplateInteractionPointRepository(db)
        .findByPresetId(p.id)
        .map((i) => ({
          position: pos(i.positionX, i.positionY, i.positionZ),
          participantSlotIds: parse(i.participantSlotIdsJson),
          type: i.type,
          notes: i.notes,
          sortOrder: i.sortOrder,
        })),
      impactPoints: new TemplateImpactPointRepository(db).findByPresetId(p.id).map((i) => ({
        position: pos(i.positionX, i.positionY, i.positionZ),
        participantSlotIds: parse(i.participantSlotIdsJson),
        type: i.type,
        notes: i.notes,
        sortOrder: i.sortOrder,
      })),
    }));
  return {
    template: t,
    anchorAssetRefs: anchors.map((a) => a.assetRef),
    content: json({
      architecture: t.architecture,
      spatialStructure: parse(t.spatialStructureJson),
      baseEnvironment: parse(t.baseEnvironmentJson),
      visualTraits: parse(t.visualTraitsJson),
      locationHint: t.locationHint,
      anchors: anchors.map((a) => ({
        type: a.type,
        name: a.name,
        position: pos(a.positionX, a.positionY, a.positionZ),
        orientation: ori(a.facingYaw, a.facingPitch, a.facingRoll),
        dimensions:
          a.dimensionsWidth === null
            ? null
            : {
                width: a.dimensionsWidth,
                ...(num(a.dimensionsHeight) !== undefined ? { height: a.dimensionsHeight } : {}),
                ...(num(a.dimensionsDepth) !== undefined ? { depth: a.dimensionsDepth } : {}),
              },
        fixed: a.fixed === 1,
        description: a.description,
        sortOrder: a.sortOrder,
      })),
      presets,
    }),
  };
}

/** Every row of every table as JSON (optionally blanking one column, e.g. provenance metadata). */
function dump(db: Database.Database, blank: Record<string, string> = {}): string {
  const tables = (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_%' ORDER BY name",
      )
      .all() as any[]
  ).map((t) => t.name as string);
  return JSON.stringify(
    tables.map((name) => [
      name,
      (db.prepare(`SELECT * FROM ${name}`).all() as any[]).map((r) =>
        blank[name] ? { ...r, [blank[name]]: null } : r,
      ),
    ]),
  );
}

// ---- the suite ----------------------------------------------------------------------------------------------------

describe('M08 scene copy: data fidelity (A26 / A27 / B15)', () => {
  let globalRaw: BetterSqlite3Database;
  let projectRaw: BetterSqlite3Database;
  let globalDb: Database.Database;
  let projectDb: Database.Database;
  let save: ProjectLocationSaveService;
  let copy: SceneTemplateCopyService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    globalRaw = createTestDatabase();
    projectRaw = createTestDatabase();
    globalDb = globalRaw as unknown as Database.Database;
    projectDb = projectRaw as unknown as Database.Database;
    expect(
      new MigrationRunner().run(globalDb as any, getMigrationsForScope(DATABASE_SCOPES.GLOBAL))
        .errors,
    ).toEqual([]);
    expect(
      new MigrationRunner().run(projectDb as any, getMigrationsForScope(DATABASE_SCOPES.PROJECT))
        .errors,
    ).toEqual([]);
    fixGlobalSchema(globalDb);
    fixProjectSchema(projectDb);

    seedProject(projectDb, P1, PROJECT_PATH);
    seedProject(projectDb, P2, '/secret/project-two');
    seedRichLocation(projectDb, P1);
    seedAsset(projectDb, P1, ASSET_HALL, 'Hall photo');
    seedAsset(projectDb, P1, ASSET_BANNER, 'Banner');
    seedAsset(projectDb, P1, ASSET_COVER, 'Cover');
    seedGlobalAssetEntry(globalDb, GLOBAL_ASSET_HALL, 'Hall photo');
    seedGlobalAssetEntry(globalDb, GLOBAL_ASSET_BANNER, 'Banner');
    linkAsset(projectDb, P1, 'lnk-hall', ASSET_HALL, GLOBAL_ASSET_HALL);
    linkAsset(projectDb, P1, 'lnk-banner', ASSET_BANNER, GLOBAL_ASSET_BANNER);

    save = new ProjectLocationSaveService({ projectDb, globalDb });
    copy = new SceneTemplateCopyService({ projectDb, globalDb });
  });

  afterEach(() => {
    for (const db of [globalRaw, projectRaw]) {
      try {
        db.close();
      } catch {
        /* best-effort */
      }
    }
  });

  /** Project Location -> Global template (the formal A27 call, with tags and a reusable asset). */
  function saveRich() {
    return save.saveAsTemplate({
      projectId: P1,
      locationId: L,
      selectedTags: ['castle', 'medieval'],
      selectedAssets: [{ assetRef: ASSET_HALL, label: 'Hall photo' }],
    });
  }

  it('the seed is a faithful canonical Location: the canonical readers see the rich content', () => {
    // A26-written legacy anchor included: the repository's legacy fallback exposes its position
    const seen = projectLocation(projectDb, P1, L);
    expect(seen.content.anchors.map((a: any) => [a.name, a.position])).toEqual(
      EXPECTED_CONTENT.anchors.map((a) => [a.name, a.position]),
    );
    expect(seen.content.presets.map((p: any) => p.name)).toEqual(['Parley', 'Banquet']);
  });

  // ================================================================================================
  // Project Location -> Global Template (A27)
  // ================================================================================================

  describe('A27 Project Location -> Global Template', () => {
    describe('KEEP: formal contract says these survive', () => {
      it('architecture, dimensions + scale, visual traits and the location classification', () => {
        const saved = saveRich();
        const g = globalTemplate(globalDb, saved.templateId);
        expect(g.content.architecture).toBe(EXPECTED_CONTENT.architecture);
        expect(g.content.spatialStructure).toEqual({
          ...EXPECTED_CONTENT.dimensions,
          ...EXPECTED_CONTENT.scale,
        });
        expect(g.content.visualTraits).toEqual(EXPECTED_CONTENT.visualTraits);
        expect(g.content.locationHint).toBe('INTERIOR:INDOOR');
      });

      it('scale metadata even when the Location has no dimensions (it must not be silently dropped)', () => {
        projectDb.prepare('UPDATE t_location SET dimensions_json = NULL WHERE id = ?').run(L);
        const g = globalTemplate(globalDb, saveRich().templateId);
        expect(g.content.spatialStructure).toEqual(EXPECTED_CONTENT.scale);
      });

      it('the stable base environment (A18 vocabulary and the A27 baseline keys)', () => {
        const g = globalTemplate(globalDb, saveRich().templateId);
        expect(g.content.baseEnvironment).toEqual(EXPECTED_BASE_ENVIRONMENT);
      });

      it('every live anchor with position, orientation, dimensions, fixed, description and order — including a legacy-only row', () => {
        const g = globalTemplate(globalDb, saveRich().templateId);
        expect(g.content.anchors).toEqual(EXPECTED_CONTENT.anchors);
      });

      it('generic blocking: presets with participant slots, marks, paths, axes, cameras, interaction and impact points', () => {
        const g = globalTemplate(globalDb, saveRich().templateId);
        expect(g.content.presets).toEqual(EXPECTED_CONTENT.presets);
      });

      it('tags and the reusable reference asset selected for the template', () => {
        const saved = saveRich();
        expect(
          new DatabaseEntryTagRepository(globalDb)
            .findByEntryId(saved.entryId)
            .map((t) => t.tag)
            .sort(),
        ).toEqual(['castle', 'medieval']);
        const refs = new DatabaseEntryAssetRefRepository(globalDb).findByEntryId(saved.entryId);
        expect(refs.map((r) => [r.assetEntryId, r.label])).toEqual([
          [GLOBAL_ASSET_HALL, 'Hall photo'],
        ]);
        expect([saved.tagCount, saved.assetCount]).toEqual([2, 1]);
      });
    });

    describe('STRIP: project-specific or transient data must not travel', () => {
      it('transient environment keys (weather, time of day, smoke — also inside customProperties)', () => {
        const g = globalTemplate(globalDb, saveRich().templateId);
        const text = JSON.stringify(g.content.baseEnvironment);
        for (const transient of ['weather', 'timeOfDay', 'smoke', 'storm', 'night', 'rain']) {
          expect(text).not.toContain(transient);
        }
        expect(g.template.timeOfDay).toBeNull();
      });

      it('project ids, paths, scene refs, editor state, the A26 provenance and project asset ids', () => {
        const saved = saveRich();
        // the provenance (template + entry metadata) legitimately names the source project and Location
        const globalDump = dump(globalDb, {});
        const withoutProvenance = JSON.stringify(
          (JSON.parse(globalDump) as Array<[string, any[]]>).map(([table, rows]) => [
            table,
            rows.map((r) =>
              table === 't_global_scene_template' || table === 't_database_entry'
                ? { ...r, metadata: null }
                : r,
            ),
          ]),
        );
        const forbidden = [
          P1,
          L,
          PROJECT_PATH,
          'scene-9',
          'editorState',
          'older-template',
          ASSET_HALL,
          ASSET_COVER,
          'anc-door',
          'anc-legacy',
          'pre-parley',
          'pre-banquet',
          'slot-src-1',
          'mark-src-1',
          'path-src-1',
          'axis-src-1',
          'cam-src-1',
          'int-src-1',
          'imp-src-1',
          'lnk-hall',
        ];
        for (const needle of forbidden) expect(withoutProvenance, needle).not.toContain(needle);
        const provenance = JSON.parse(
          globalTemplate(globalDb, saved.templateId).template.metadata!,
        );
        expect(Object.keys(provenance)).toEqual(['projectLocationSaveProvenance']);
      });

      it('the anchors’ project asset references', () => {
        const g = globalTemplate(globalDb, saveRich().templateId);
        expect(g.anchorAssetRefs).toEqual([null, null, null, null]);
      });

      it('soft-deleted anchors and soft-deleted presets', () => {
        const g = globalTemplate(globalDb, saveRich().templateId);
        expect(g.content.anchors.map((a: any) => a.name)).not.toContain('Removed Chair');
        expect(g.content.presets.map((p: any) => p.name)).not.toContain('Deleted preset');
      });

      it('a soft-deleted source Location cannot be saved as a template', () => {
        projectDb
          .prepare("UPDATE t_location SET deleted_at = '2026-02-02T00:00:00Z' WHERE id = ?")
          .run(L);
        expect(() => saveRich()).toThrow();
        expect(new GlobalSceneTemplateRepository(globalDb).findAll()).toHaveLength(0);
      });
    });

    describe('NO MAPPING (target side has no place for it): documented, not invented', () => {
      it('cover asset, sort order and preview/derived data have no Global counterpart and are not fabricated', () => {
        const saved = saveRich();
        const t = new GlobalSceneTemplateRepository(globalDb).findById(saved.templateId)!;
        expect(t.sortOrder).toBe(0); // the Project's ordering (7) is not a Global property
        expect(dump(globalDb)).not.toContain('"derived":true'); // preview data is regenerated from the structure
        expect(dump(globalDb)).not.toContain(ASSET_COVER);
      });
    });
  });

  // ================================================================================================
  // Global Template -> Project Location (A26), from a canonical template written WITHOUT A27
  // ================================================================================================

  /** A canonical A25 template authored directly (so these tests do not depend on A27 behaviour). */
  function authorCanonicalTemplate(): { templateId: string; entryId: string } {
    const entryId = 'entry-canonical';
    const templateId = 'tpl-canonical';
    globalDb
      .prepare(
        `INSERT INTO t_database_entry (id, entry_type, category, name, description, source_identity, source_type, is_built_in, sort_order, created_at, updated_at)
         VALUES (?, 'SCENE_TEMPLATE', 'SCENE_TEMPLATE', 'Castle Hall', 'A vaulted hall', 'USER_CREATED', 'USER', 0, 0, datetime('now'), datetime('now'))`,
      )
      .run(entryId);
    globalDb
      .prepare(
        `INSERT INTO t_global_scene_template (id, name, description, entry_id, architecture, spatial_structure_json, base_environment_json, visual_traits_json, location_hint, time_of_day, scene_structure_json, is_built_in, sort_order, metadata, created_at, updated_at)
         VALUES (?, 'Castle Hall', 'A vaulted hall', ?, ?, ?, ?, ?, 'INTERIOR:INDOOR', NULL, NULL, 0, 3, ?, datetime('now'), datetime('now'))`,
      )
      .run(
        templateId,
        entryId,
        EXPECTED_CONTENT.architecture,
        JSON.stringify({ ...EXPECTED_CONTENT.dimensions, ...EXPECTED_CONTENT.scale }),
        JSON.stringify(EXPECTED_BASE_ENVIRONMENT),
        JSON.stringify(EXPECTED_CONTENT.visualTraits),
        JSON.stringify({ note: 'authored by hand' }),
      );

    const anchors = new TemplateSpatialAnchorRepository(globalDb);
    for (const a of EXPECTED_CONTENT.anchors) {
      anchors.create({
        templateId,
        type: a.type,
        name: a.name,
        positionX: a.position.x,
        positionY: a.position.y,
        positionZ: a.position.z,
        facingYaw: a.orientation?.yaw,
        facingPitch: a.orientation?.pitch,
        facingRoll: a.orientation?.roll,
        dimensionsWidth: a.dimensions?.width,
        dimensionsHeight: a.dimensions?.height,
        dimensionsDepth: a.dimensions?.depth,
        fixed: a.fixed ? 1 : 0,
        assetRef: 'global-asset-ref-must-not-travel',
        description: a.description ?? undefined,
        sortOrder: a.sortOrder,
      } as any);
    }
    const presets = new TemplateBlockingPresetRepository(globalDb);
    for (const p of EXPECTED_CONTENT.presets) {
      const created = presets.create({
        templateId,
        name: p.name,
        description: p.description ?? undefined,
        isDefault: p.isDefault ? 1 : 0,
        sortOrder: p.sortOrder,
      } as any);
      for (const s of p.participantSlots)
        new TemplateParticipantSlotRepository(globalDb).create({
          presetId: created.id,
          slotId: s.slotId,
          label: s.label,
          role: s.role ?? undefined,
          sortOrder: s.sortOrder,
        } as any);
      for (const m of p.actorMarks)
        new TemplateActorMarkRepository(globalDb).create({
          presetId: created.id,
          slotId: m.slotId,
          kind: m.kind,
          positionX: m.position.x,
          positionY: m.position.y,
          positionZ: m.position.z,
          facingYaw: m.facing.yaw,
          facingPitch: m.facing.pitch,
          facingRoll: m.facing.roll,
          hold: m.hold ?? undefined,
          time: m.time ?? undefined,
          notes: m.notes ?? undefined,
          sortOrder: m.sortOrder,
        } as any);
      for (const m of p.movementPaths)
        new TemplateMovementPathRepository(globalDb).create({
          presetId: created.id,
          slotId: m.slotId,
          orderedPointsJson: JSON.stringify(m.orderedPoints),
          direction: m.direction ?? undefined,
          startTime: m.startTime ?? undefined,
          endTime: m.endTime ?? undefined,
          speed: m.speed ?? undefined,
          notes: m.notes ?? undefined,
          sortOrder: m.sortOrder,
        } as any);
      for (const a of p.actionAxes)
        new TemplateActionAxisRepository(globalDb).create({
          presetId: created.id,
          startX: a.start.x,
          startY: a.start.y,
          startZ: a.start.z,
          endX: a.end.x,
          endY: a.end.y,
          endZ: a.end.z,
          notes: a.notes ?? undefined,
          sortOrder: a.sortOrder,
        } as any);
      for (const c of p.cameraSetups)
        new TemplateCameraSetupRepository(globalDb).create({
          presetId: created.id,
          cameraSlot: c.cameraSlot,
          positionX: c.position.x,
          positionY: c.position.y,
          positionZ: c.position.z,
          facingYaw: c.facing.yaw,
          facingPitch: c.facing.pitch,
          facingRoll: c.facing.roll,
          targetPositionJson: c.targetPosition ? JSON.stringify(c.targetPosition) : undefined,
          shotSize: c.shotSize ?? undefined,
          lensRef: c.lensRef ?? undefined,
          movement: c.movement ?? undefined,
          notes: c.notes ?? undefined,
          sortOrder: c.sortOrder,
        } as any);
      for (const i of p.interactionPoints)
        new TemplateInteractionPointRepository(globalDb).create({
          presetId: created.id,
          positionX: i.position.x,
          positionY: i.position.y,
          positionZ: i.position.z,
          participantSlotIdsJson: JSON.stringify(i.participantSlotIds),
          type: i.type ?? undefined,
          notes: i.notes ?? undefined,
          sortOrder: i.sortOrder,
        } as any);
      for (const i of p.impactPoints)
        new TemplateImpactPointRepository(globalDb).create({
          presetId: created.id,
          positionX: i.position.x,
          positionY: i.position.y,
          positionZ: i.position.z,
          participantSlotIdsJson: JSON.stringify(i.participantSlotIds),
          type: i.type ?? undefined,
          notes: i.notes ?? undefined,
          sortOrder: i.sortOrder,
        } as any);
    }
    new DatabaseEntryTagRepository(globalDb).create({
      entryId,
      tag: 'castle',
      namespace: 'default',
    } as any);
    new DatabaseEntryTagRepository(globalDb).create({
      entryId,
      tag: 'medieval',
      namespace: 'default',
    } as any);
    new DatabaseEntryAssetRefRepository(globalDb).create({
      entryId,
      assetEntryId: GLOBAL_ASSET_HALL,
      relationshipType: 'REFERENCES',
      label: 'Hall photo',
    } as any);
    new DatabaseEntryAssetRefRepository(globalDb).create({
      entryId,
      assetEntryId: GLOBAL_ASSET_BANNER,
      relationshipType: 'REFERENCES',
      label: 'Banner',
    } as any);
    return { templateId, entryId };
  }

  describe('A26 Global Template -> Project Location', () => {
    describe('KEEP: formal contract says these survive', () => {
      it('architecture, dimensions, scale, visual traits, base environment and the location classification', () => {
        const { templateId } = authorCanonicalTemplate();
        const result = copy.copyToProject(templateId, P2);
        const seen = projectLocation(projectDb, P2, result.locationId);
        expect(seen.content.architecture).toBe(EXPECTED_CONTENT.architecture);
        expect(seen.content.dimensions).toEqual(EXPECTED_CONTENT.dimensions);
        expect(seen.content.scale).toEqual(EXPECTED_CONTENT.scale);
        expect(seen.content.visualTraits).toEqual(EXPECTED_CONTENT.visualTraits);
        expect(seen.content.baseEnvironment).toEqual(EXPECTED_BASE_ENVIRONMENT);
        expect(seen.content.classification).toEqual(EXPECTED_CONTENT.classification);
        expect(seen.raw['name']).toBe('Castle Hall');
        expect(seen.raw['description']).toBe('A vaulted hall');
      });

      it('every template anchor, readable through the CANONICAL anchor repository', () => {
        const { templateId } = authorCanonicalTemplate();
        const result = copy.copyToProject(templateId, P2);
        expect(projectLocation(projectDb, P2, result.locationId).content.anchors).toEqual(
          EXPECTED_CONTENT.anchors,
        );
        expect(result.anchorCount).toBe(4);
      });

      it('generic blocking with all seven child tables, readable through the CANONICAL preset repository', () => {
        const { templateId } = authorCanonicalTemplate();
        const result = copy.copyToProject(templateId, P2);
        expect(projectLocation(projectDb, P2, result.locationId).content.presets).toEqual(
          EXPECTED_CONTENT.presets,
        );
        expect(result.presetCount).toBe(2);
      });

      it('a type or indoor/outdoor value outside the built-in vocabulary round-trips exactly', () => {
        const { templateId } = authorCanonicalTemplate();
        globalDb
          .prepare(
            "UPDATE t_global_scene_template SET location_hint = 'CASTLE:INDOOR' WHERE id = ?",
          )
          .run(templateId);
        const a = projectLocation(projectDb, P2, copy.copyToProject(templateId, P2).locationId);
        expect(a.content.classification).toEqual({ type: 'CASTLE', indoorOutdoor: 'INDOOR' });
        globalDb
          .prepare("UPDATE t_global_scene_template SET location_hint = 'MIXED:INDOOR' WHERE id = ?")
          .run(templateId);
        const b = projectLocation(projectDb, P2, copy.copyToProject(templateId, P2).locationId);
        expect(b.content.classification).toEqual({ type: 'MIXED', indoorOutdoor: 'INDOOR' });
      });

      it('free-text hints of older templates still map by the legacy heuristics', () => {
        const { templateId } = authorCanonicalTemplate();
        globalDb
          .prepare("UPDATE t_global_scene_template SET location_hint = 'outdoor-park' WHERE id = ?")
          .run(templateId);
        const c = projectLocation(projectDb, P2, copy.copyToProject(templateId, P2).locationId);
        expect(c.content.classification).toEqual({ type: 'EXTERIOR', indoorOutdoor: 'OUTDOOR' });
      });

      it('reusable reference assets the Project already has linked become Location asset references', () => {
        const { templateId } = authorCanonicalTemplate();
        const result = copy.copyToProject(templateId, P1);
        const refs = projectDb
          .prepare(
            'SELECT asset_id, domain_type, target_type, target_id, role, context FROM t_asset_reference WHERE project_id = ? ORDER BY asset_id',
          )
          .all(P1) as any[];
        expect(
          refs.map((r) => [
            r.asset_id,
            r.domain_type,
            r.target_type,
            r.target_id,
            r.role,
            r.context,
          ]),
        ).toEqual([
          [ASSET_BANNER, 'LOCATION', 'LOCATION', result.locationId, 'LOCATION_REFERENCE', 'Banner'],
          [
            ASSET_HALL,
            'LOCATION',
            'LOCATION',
            result.locationId,
            'LOCATION_REFERENCE',
            'Hall photo',
          ],
        ]);
        expect(result.referenceAssetCount).toBe(2);
        expect(result.unresolvedReferenceAssetCount).toBe(0);
      });
    });

    describe('STRIP: Global-only or foreign data must not become Project data', () => {
      it('the template’s anchor asset references (Global ids) are not copied into Project anchors', () => {
        const { templateId } = authorCanonicalTemplate();
        const result = copy.copyToProject(templateId, P2);
        expect(projectLocation(projectDb, P2, result.locationId).anchorAssetRefs).toEqual([
          null,
          null,
          null,
          null,
        ]);
        expect(dump(projectDb)).not.toContain('global-asset-ref-must-not-travel');
      });

      it('no Global id leaks anywhere in the Project database except the Location provenance', () => {
        const { templateId, entryId } = authorCanonicalTemplate();
        const globalIds = [
          templateId,
          entryId,
          GLOBAL_ASSET_HALL,
          GLOBAL_ASSET_BANNER,
          ...(globalDb.prepare('SELECT id FROM t_template_spatial_anchor').all() as any[]).map(
            (r) => r.id,
          ),
          ...(globalDb.prepare('SELECT id FROM t_template_blocking_preset').all() as any[]).map(
            (r) => r.id,
          ),
          ...(globalDb.prepare('SELECT id FROM t_template_actor_mark').all() as any[]).map(
            (r) => r.id,
          ),
        ];
        copy.copyToProject(templateId, P1);
        const projectDump = JSON.stringify(
          JSON.parse(dump(projectDb, { t_location: 'metadata' })).filter(
            (t: any) => t[0] !== 't_asset_link',
          ),
        );
        for (const id of globalIds) expect(projectDump, id).not.toContain(id);
      });

      it('time of day and the template’s own metadata are not copied', () => {
        const { templateId } = authorCanonicalTemplate();
        globalDb
          .prepare("UPDATE t_global_scene_template SET time_of_day = 'dusk' WHERE id = ?")
          .run(templateId);
        const result = copy.copyToProject(templateId, P2);
        const raw = projectLocation(projectDb, P2, result.locationId).raw;
        expect(JSON.stringify(raw)).not.toContain('dusk');
        expect(JSON.stringify(raw)).not.toContain('authored by hand');
        expect(Object.keys(JSON.parse(raw['metadata']))).toEqual(['sceneTemplateCopyProvenance']);
        expect(raw['cover_asset_ref_json']).toBeNull();
        expect(raw['archive_status']).toBe('ACTIVE');
      });

      it('references to assets the Project does not have are not fabricated (and are reported)', () => {
        const { templateId } = authorCanonicalTemplate();
        const result = copy.copyToProject(templateId, P2); // P2 has no linked assets
        expect(projectDb.prepare('SELECT COUNT(*) AS c FROM t_asset_reference').get()).toEqual({
          c: 0,
        });
        expect(
          projectDb.prepare('SELECT COUNT(*) AS c FROM t_asset WHERE project_id = ?').get(P2),
        ).toEqual({ c: 0 });
        expect(result.referenceAssetCount).toBe(0);
        expect(result.unresolvedReferenceAssetCount).toBe(2);
      });
    });

    describe('NO MAPPING (target side has no place for it): documented, not invented', () => {
      it('template tags have no Project Location counterpart: nothing is fabricated for them', () => {
        const { templateId } = authorCanonicalTemplate();
        const before = dump(projectDb);
        const result = copy.copyToProject(templateId, P2);
        const after = dump(projectDb);
        expect(after).not.toContain('medieval');
        expect(JSON.stringify(projectLocation(projectDb, P2, result.locationId).raw)).not.toContain(
          'castle,',
        );
        expect(before === after).toBe(false); // a Location WAS created…
        expect(
          new Set(
            (
              projectDb
                .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%tag%'")
                .all() as any[]
            ).map((r) => r.name),
          ),
        ).toEqual(new Set(['t_asset_tag'])); // …and the only tag table is the ASSET tag table
      });
    });

    describe('legacy sceneStructureJson templates keep working', () => {
      it('anchors become readable through the canonical repository (type + position) and presets keep their legacy JSON columns', () => {
        const repo = new GlobalSceneTemplateRepository(globalDb);
        const t = repo.create({
          name: 'Legacy',
          locationHint: 'indoor-studio',
          sceneStructureJson: JSON.stringify({
            anchors: [
              {
                id: 'a1',
                name: 'Gate',
                anchorType: 'ENTRANCE',
                positionJson: '{"x":1,"y":0,"z":0}',
                sortOrder: 0,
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
            dimensions: { width: 5, height: 3, depth: 4 },
            scaleMetadata: { floors: 1 },
            architectureSummary: 'Legacy studio',
          }),
        } as any);
        const result = copy.copyToProject(t.id, P2);
        const seen = projectLocation(projectDb, P2, result.locationId);
        expect(seen.content.anchors.map((a: any) => [a.type, a.name, a.position])).toEqual([
          ['ENTRANCE', 'Gate', { x: 1, y: 0, z: 0 }],
        ]);
        expect(seen.content.dimensions).toEqual({ width: 5, height: 3, depth: 4 });
        expect(seen.content.scale).toEqual({ floors: 1 });
        expect(seen.content.architecture).toBe('Legacy studio');
        const preset = projectDb
          .prepare('SELECT participants_json FROM t_blocking_preset WHERE location_id = ?')
          .get(result.locationId) as any;
        expect(JSON.parse(preset.participants_json)).toEqual([
          { slotId: 's', label: 'A', role: 'LEAD' },
        ]);
      });
    });
  });

  // ================================================================================================
  // Independence + identity
  // ================================================================================================

  describe('independence and new identities', () => {
    it('every copied entity gets a new id and the id map covers anchors and presets', () => {
      const { templateId } = authorCanonicalTemplate();
      const sourceAnchorIds = (
        globalDb.prepare('SELECT id FROM t_template_spatial_anchor').all() as any[]
      ).map((r) => r.id);
      const sourcePresetIds = (
        globalDb.prepare('SELECT id FROM t_template_blocking_preset').all() as any[]
      ).map((r) => r.id);
      const result = copy.copyToProject(templateId, P2);
      expect(Object.keys(result.idMap.anchorIdMap).sort()).toEqual([...sourceAnchorIds].sort());
      expect(Object.keys(result.idMap.presetIdMap).sort()).toEqual([...sourcePresetIds].sort());
      for (const newId of [
        ...Object.values(result.idMap.anchorIdMap),
        ...Object.values(result.idMap.presetIdMap),
        result.locationId,
      ]) {
        expect([...sourceAnchorIds, ...sourcePresetIds, templateId]).not.toContain(newId);
      }
      const anchorIds = (
        projectDb
          .prepare('SELECT id FROM t_spatial_anchor WHERE location_id = ?')
          .all(result.locationId) as any[]
      ).map((r) => r.id);
      expect(anchorIds.sort()).toEqual(Object.values(result.idMap.anchorIdMap).sort());
    });

    it('two copies of the same template are independent of each other and of Global', () => {
      const { templateId } = authorCanonicalTemplate();
      const globalBefore = dump(globalDb);
      const a = copy.copyToProject(templateId, P2);
      const b = copy.copyToProject(templateId, P2);
      expect(dump(globalDb)).toBe(globalBefore); // Global untouched by copying out
      expect(a.locationId).not.toBe(b.locationId);

      projectDb
        .prepare("UPDATE t_spatial_anchor SET name = 'Edited' WHERE location_id = ?")
        .run(a.locationId);
      projectDb.prepare('DELETE FROM t_location WHERE id = ?').run(b.locationId);
      expect(
        projectLocation(projectDb, P2, a.locationId).content.anchors.every(
          (x: any) => x.name === 'Edited',
        ),
      ).toBe(true);
      expect(dump(globalDb)).toBe(globalBefore); // …and by editing/deleting the copies

      globalDb
        .prepare(
          "UPDATE t_global_scene_template SET architecture = 'Changed in Global' WHERE id = ?",
        )
        .run(templateId);
      expect(projectLocation(projectDb, P2, a.locationId).content.architecture).toBe(
        EXPECTED_CONTENT.architecture,
      );
    });

    it('a copy never adds a foreign key to Global (the Project schema has none)', () => {
      const projectTables = new Set(
        (
          projectDb
            .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_%'")
            .all() as { name: string }[]
        ).map((row) => row.name),
      );
      const fks = [...projectTables].flatMap((table) =>
        (projectDb.prepare(`PRAGMA foreign_key_list(${table})`).all() as any[]).map(
          (f) => f.table as string,
        ),
      );
      // M11 workflow templates are Project-owned; every FK must target a real local table.
      expect(fks.filter((table) => !projectTables.has(table))).toEqual([]);
      const globalTables = new Set(
        (
          globalDb
            .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_%'")
            .all() as { name: string }[]
        ).map((row) => row.name),
      );
      expect(fks.filter((table) => globalTables.has(table))).toEqual([]);
      expect(projectDb.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    });

    it('the failed copy leaves nothing behind (one atomic Project transaction)', () => {
      const { templateId } = authorCanonicalTemplate();
      const before = dump(projectDb);
      // make writing the marks fail (the table keeps its seeded data under another name)
      projectDb.exec('ALTER TABLE t_blocking_actor_mark RENAME TO zz_marks_held');
      try {
        expect(() => copy.copyToProject(templateId, P2)).toThrow();
      } finally {
        projectDb.exec('ALTER TABLE zz_marks_held RENAME TO t_blocking_actor_mark');
      }
      expect(dump(projectDb)).toBe(before);
    });
  });

  // ================================================================================================
  // Round trips
  // ================================================================================================

  describe('round trips', () => {
    it('Project -> Global -> Project keeps everything the contract keeps, and clears everything it clears', () => {
      const saved = saveRich();
      const back = copy.copyToProject(saved.templateId, P1);
      const seen = projectLocation(projectDb, P1, back.locationId);
      expect(seen.content).toEqual(EXPECTED_CONTENT);
      expect(seen.anchorAssetRefs).toEqual([null, null, null, null]);
      expect(Object.keys(JSON.parse(seen.raw['metadata']))).toEqual([
        'sceneTemplateCopyProvenance',
      ]);
      expect(seen.raw['cover_asset_ref_json']).toBeNull();
      expect(back.locationId).not.toBe(L);
      // the reusable asset selected at save time is attached to the new Location again
      const refs = projectDb
        .prepare('SELECT asset_id FROM t_asset_reference WHERE target_id = ?')
        .all(back.locationId) as any[];
      expect(refs.map((r) => r.asset_id)).toEqual([ASSET_HALL]);
    });

    it('Global -> Project -> Global: the second template carries the same content as the first', () => {
      const { templateId } = authorCanonicalTemplate();
      const first = globalTemplate(globalDb, templateId);
      const back = copy.copyToProject(templateId, P2);
      const second = save.saveAsTemplate({ projectId: P2, locationId: back.locationId });
      const again = globalTemplate(globalDb, second.templateId);
      expect(again.content).toEqual(first.content);
      expect(again.template.id).not.toBe(first.template.id);
      expect(again.template.entryId).not.toBe(first.template.entryId);
    });

    it('through the Place adapter (B15): Place -> Global -> Place keeps the Location content', () => {
      projectDb
        .prepare(
          `INSERT INTO t_world_map (id, project_id, name, coord_system, status, extent_json, created_at, updated_at) VALUES ('wm-1', ?, 'Realm', 'LOGICAL_2D', 'ACTIVE', '{"minX":0,"minY":0,"maxX":100,"maxY":100}', datetime('now'), datetime('now'))`,
        )
        .run(P1);
      projectDb
        .prepare(
          `INSERT INTO t_place (id, project_id, world_map_id, name, type, position_json, location_id, location_provenance, created_at, updated_at) VALUES ('place-1', ?, 'wm-1', 'Castle', 'CUSTOM', '{"x":1,"y":1}', ?, 'MANUAL', datetime('now'), datetime('now'))`,
        )
        .run(P1, L);
      const adapter = new PlaceLocationCopyService({ projectDb, globalDb });
      const toGlobal = adapter.copyPlaceToGlobal({ projectId: P1, placeId: 'place-1' });
      expect(toGlobal.anchorCount).toBe(4);
      expect(toGlobal.presetCount).toBe(2);
      const back = adapter.copyGlobalToPlace({
        projectId: P1,
        worldMapId: 'wm-1',
        templateId: toGlobal.templateId,
        target: { kind: 'NEW_PLACE', name: 'Castle (copy)', position: { x: 5, y: 5 } },
      });
      expect(projectLocation(projectDb, P1, back.locationId).content).toEqual(EXPECTED_CONTENT);
      expect(back.anchorCount).toBe(4);
      expect(back.presetCount).toBe(2);
    });
  });

  // ================================================================================================
  // Edge cases of the canonical / legacy resolution
  // ================================================================================================

  describe('A26 edge cases', () => {
    it('when a template has BOTH canonical anchors/presets and a legacy recipe, the canonical rows win', () => {
      const { templateId } = authorCanonicalTemplate();
      globalDb
        .prepare('UPDATE t_global_scene_template SET scene_structure_json = ? WHERE id = ?')
        .run(
          JSON.stringify({
            anchors: [{ id: 'old', name: 'Legacy duplicate', anchorType: 'PROP', sortOrder: 9 }],
            blockingPresets: [{ id: 'oldp', name: 'Legacy preset' }],
            architectureSummary: 'legacy text must not win',
          }),
          templateId,
        );
      const result = copy.copyToProject(templateId, P2);
      const seen = projectLocation(projectDb, P2, result.locationId);
      expect(seen.content).toEqual(EXPECTED_CONTENT);
      expect(JSON.stringify(seen.content)).not.toContain('Legacy');
    });

    it('spatial keys outside the Location vocabulary have no Location counterpart and are not invented', () => {
      const { templateId } = authorCanonicalTemplate();
      globalDb
        .prepare('UPDATE t_global_scene_template SET spatial_structure_json = ? WHERE id = ?')
        .run(
          JSON.stringify({ width: 4, depth: 6, unit: 'm', mood: 'cold', capacity: 9 }),
          templateId,
        );
      const seen = projectLocation(projectDb, P2, copy.copyToProject(templateId, P2).locationId);
      expect(seen.content.dimensions).toEqual({ width: 4, depth: 6 });
      expect(seen.content.scale).toEqual({ capacity: 9 });
      expect(JSON.stringify(seen.raw)).not.toContain('mood');
    });

    it('a malformed canonical JSON column is rejected with a typed error and nothing is copied', () => {
      const { templateId } = authorCanonicalTemplate();
      const before = dump(projectDb);
      for (const column of [
        'visual_traits_json',
        'base_environment_json',
        'spatial_structure_json',
      ]) {
        globalDb
          .prepare(`UPDATE t_global_scene_template SET ${column} = '{not json' WHERE id = ?`)
          .run(templateId);
        expect(() => copy.copyToProject(templateId, P2), column).toThrow(/Invalid/);
        globalDb
          .prepare(`UPDATE t_global_scene_template SET ${column} = NULL WHERE id = ?`)
          .run(templateId);
      }
      expect(dump(projectDb)).toBe(before);
    });

    it('a template without any structure still copies (no anchors, no presets, no references)', () => {
      const repo = new GlobalSceneTemplateRepository(globalDb);
      const t = repo.create({ name: 'Bare', locationHint: 'MIXED:BOTH' } as any);
      const result = copy.copyToProject(t.id, P2);
      expect([
        result.anchorCount,
        result.presetCount,
        result.referenceAssetCount,
        result.unresolvedReferenceAssetCount,
      ]).toEqual([0, 0, 0, 0]);
      const seen = projectLocation(projectDb, P2, result.locationId);
      expect(seen.content.classification).toEqual({ type: 'MIXED', indoorOutdoor: 'BOTH' });
      expect(seen.content.anchors).toEqual([]);
    });
  });
});
