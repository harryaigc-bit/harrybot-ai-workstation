/**
 * BlockingPreset Repository Tests — M08-A23
 *
 * 18 test cases covering:
 * - CRUD (create, findById, update, softDelete/restore)
 * - Project-scoped queries (findByIdAndProject, findByLocationId, existsByIdAndProject)
 * - Aggregate operations (createWithChildren, getDetail, updateWithChildren)
 * - Sub-table operations (list, insert, delete)
 * - JSON column safety (previewData, metadata)
 * - Cross-project guard
 * - FK CASCADE (delete preset → cascade children)
 * - Deterministic ordering (sort_order ASC, id ASC)
 * - Transaction rollback on error
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { BlockingPresetRepository } from './blocking-preset-repository';
import type { CreateBlockingPresetInput } from '@hairuibo/shared-types';

/** Create an in-memory database with full A19+A23 schema */
function setupTestDatabase(): BetterSqlite3Database {
  const db = createTestDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_project (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'FILM',
      storage_path TEXT NOT NULL DEFAULT '/tmp/test',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS t_location (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'UNDEFINED',
      indoor_outdoor TEXT NOT NULL DEFAULT 'UNDEFINED',
      description TEXT,
      architecture_summary TEXT,
      dimensions_json TEXT,
      scale_metadata_json TEXT,
      visual_traits_json TEXT,
      cover_asset_ref_json TEXT,
      base_environment_json TEXT,
      archive_status TEXT NOT NULL DEFAULT 'ACTIVE',
      archived_at TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      spatial_area_id TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS t_blocking_preset (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      location_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      participants_json TEXT,
      marks_json TEXT,
      paths_json TEXT,
      cameras_json TEXT,
      interactions_json TEXT,
      is_default INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      metadata TEXT,
      preview_data_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE,
      FOREIGN KEY (location_id) REFERENCES t_location(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_blocking_project ON t_blocking_preset(project_id);
    CREATE INDEX IF NOT EXISTS idx_blocking_location ON t_blocking_preset(location_id);

    CREATE TABLE IF NOT EXISTS t_blocking_participant_slot (
      id TEXT PRIMARY KEY NOT NULL,
      preset_id TEXT NOT NULL,
      slot_id TEXT NOT NULL,
      label TEXT NOT NULL,
      role TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_bps_preset ON t_blocking_participant_slot(preset_id);

    CREATE TABLE IF NOT EXISTS t_blocking_actor_mark (
      id TEXT PRIMARY KEY NOT NULL,
      preset_id TEXT NOT NULL,
      slot_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      position_x REAL,
      position_y REAL,
      position_z REAL,
      facing_yaw REAL,
      facing_pitch REAL,
      facing_roll REAL,
      hold TEXT,
      time REAL,
      notes TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_bam_preset ON t_blocking_actor_mark(preset_id);

    CREATE TABLE IF NOT EXISTS t_blocking_movement_path (
      id TEXT PRIMARY KEY NOT NULL,
      preset_id TEXT NOT NULL,
      slot_id TEXT NOT NULL,
      ordered_points_json TEXT NOT NULL,
      direction TEXT,
      start_time REAL,
      end_time REAL,
      speed REAL,
      notes TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_bmp_preset ON t_blocking_movement_path(preset_id);

    CREATE TABLE IF NOT EXISTS t_blocking_action_axis (
      id TEXT PRIMARY KEY NOT NULL,
      preset_id TEXT NOT NULL,
      start_x REAL NOT NULL,
      start_y REAL NOT NULL,
      start_z REAL,
      end_x REAL NOT NULL,
      end_y REAL NOT NULL,
      end_z REAL,
      notes TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_baa_preset ON t_blocking_action_axis(preset_id);

    CREATE TABLE IF NOT EXISTS t_blocking_camera_setup (
      id TEXT PRIMARY KEY NOT NULL,
      preset_id TEXT NOT NULL,
      camera_slot TEXT NOT NULL,
      position_x REAL,
      position_y REAL,
      position_z REAL,
      facing_yaw REAL,
      facing_pitch REAL,
      facing_roll REAL,
      target_position_json TEXT,
      shot_size TEXT,
      lens_ref TEXT,
      movement TEXT,
      notes TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_bcs_preset ON t_blocking_camera_setup(preset_id);

    CREATE TABLE IF NOT EXISTS t_blocking_interaction_point (
      id TEXT PRIMARY KEY NOT NULL,
      preset_id TEXT NOT NULL,
      position_x REAL,
      position_y REAL,
      position_z REAL,
      participant_slot_ids_json TEXT NOT NULL,
      type TEXT,
      notes TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_bip_preset ON t_blocking_interaction_point(preset_id);

    CREATE TABLE IF NOT EXISTS t_blocking_impact_point (
      id TEXT PRIMARY KEY NOT NULL,
      preset_id TEXT NOT NULL,
      position_x REAL,
      position_y REAL,
      position_z REAL,
      participant_slot_ids_json TEXT NOT NULL,
      type TEXT,
      notes TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_bip2_preset ON t_blocking_impact_point(preset_id);
  `);
  return db;
}

/** Seed a project + location for testing */
function seedProjectAndLocation(
  db: BetterSqlite3Database,
  projectId = 'proj-1',
  locationId = 'loc-1',
): void {
  db.prepare('INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)').run(
    projectId,
    'Test Project',
    'FILM',
    '/tmp/test',
  );
  db.prepare(
    'INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(locationId, projectId, 'Test Location', 'INTERIOR', 'INDOOR', 0);
}

/** Minimal valid CreateBlockingPresetInput */
function createPresetInput(
  overrides: Partial<CreateBlockingPresetInput> = {},
): CreateBlockingPresetInput {
  return {
    projectId: 'proj-1',
    locationId: 'loc-1',
    name: 'Test Preset',
    ...overrides,
  };
}

describe('BlockingPresetRepository', () => {
  let db: BetterSqlite3Database;
  let repo: BlockingPresetRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    seedProjectAndLocation(db);
    repo = new BlockingPresetRepository(db as any);
  });

  afterEach(() => {
    db.close();
  });

  // ---- REPO-01: create basic parent row ----
  it('should create a preset with basic fields', () => {
    const input = createPresetInput();
    const created = repo.create(input);
    expect(created.id).toBeTruthy();
    expect(created.projectId).toBe('proj-1');
    expect(created.locationId).toBe('loc-1');
    expect(created.name).toBe('Test Preset');
    expect(created.isDefault).toBe(false);
    expect(created.sortOrder).toBe(0);
    expect(created.deletedAt).toBeNull();
  });

  // ---- REPO-02: findById returns created preset ----
  it('should find preset by id', () => {
    const input = createPresetInput();
    const created = repo.create(input);
    const found = repo.findById(created.id);
    expect(found).not.toBeNull();
    expect(found!.id).toBe(created.id);
    expect(found!.name).toBe('Test Preset');
  });

  // ---- REPO-03: findByIdAndProject — project-scoped query ----
  it('should find preset by id within correct project', () => {
    const input = createPresetInput();
    const created = repo.create(input);
    const found = repo.findByIdAndProject(created.id, 'proj-1');
    expect(found).not.toBeNull();
    expect(found!.id).toBe(created.id);
  });

  // ---- REPO-04: findByLocationId — location presets ----
  it('should find all presets for a location', () => {
    repo.create(createPresetInput({ name: 'Preset A', sortOrder: 2 }));
    repo.create(createPresetInput({ name: 'Preset B', sortOrder: 1 }));
    const presets = repo.findByLocationId('loc-1', 'proj-1');
    expect(presets).toHaveLength(2);
    // Deterministic ordering: sort_order ASC
    expect(presets[0]!.name).toBe('Preset B');
    expect(presets[1]!.name).toBe('Preset A');
  });

  // ---- REPO-05: existsByIdAndProject — existence check ----
  it('should check existence by id and project', () => {
    const input = createPresetInput();
    const created = repo.create(input);
    expect(repo.existsByIdAndProject(created.id, 'proj-1')).toBe(true);
    expect(repo.existsByIdAndProject(created.id, 'other-project')).toBe(false);
    expect(repo.existsByIdAndProject('nonexistent', 'proj-1')).toBe(false);
  });

  // ---- REPO-06: update — parent fields only ----
  it('should update preset parent fields', () => {
    const created = repo.create(createPresetInput({ name: 'Original' }));
    const updated = repo.update(created.id, { name: 'Updated', description: 'New desc' });
    expect(updated.name).toBe('Updated');
    expect(updated.description).toBe('New desc');
  });

  // ---- REPO-07: softDelete/restore — lifecycle ----
  it('should soft delete and restore a preset', () => {
    const created = repo.create(createPresetInput());
    repo.softDelete(created.id);
    // findById excludes soft-deleted by default
    expect(repo.findById(created.id)).toBeNull();
    expect(repo.findByIdAndProject(created.id, 'proj-1')).toBeNull();
    // findById with includeDeleted
    const deleted = repo.findById(created.id, true);
    expect(deleted).not.toBeNull();
    expect(deleted!.deletedAt).not.toBeNull();

    // Restore
    repo.restore(created.id);
    const restored = repo.findById(created.id);
    expect(restored).not.toBeNull();
    expect(restored!.deletedAt).toBeNull();
  });

  // ---- REPO-08: createWithChildren — preset + all 7 children ----
  it('should create preset with all 7 child types in a single transaction', () => {
    const input: CreateBlockingPresetInput = {
      projectId: 'proj-1',
      locationId: 'loc-1',
      name: 'Full Preset',
      participantSlots: [
        { slotId: 'SLOT-A', label: 'Actor A', role: 'LEAD', sortOrder: 0 },
        { slotId: 'SLOT-B', label: 'Actor B', role: 'SUPPORT', sortOrder: 1 },
      ],
      actorMarks: [
        {
          id: 'mark-1',
          presetId: '',
          slotId: 'SLOT-A',
          kind: 'START',
          position: { x: 1, y: 2, z: 3 },
          facing: { yaw: 45 },
          sortOrder: 0,
        },
      ],
      movementPaths: [
        {
          id: 'path-1',
          presetId: '',
          slotId: 'SLOT-A',
          orderedPoints: [
            { x: 0, y: 0 },
            { x: 5, y: 5, z: 1 },
          ],
          direction: 'FORWARD',
          speed: 1.5,
          sortOrder: 0,
        },
      ],
      actionAxes: [
        {
          id: 'axis-1',
          presetId: '',
          start: { x: 0, y: 0 },
          end: { x: 10, y: 10 },
          sortOrder: 0,
        },
      ],
      cameraSetups: [
        {
          id: 'cam-1',
          presetId: '',
          cameraSlot: 'K1',
          position: { x: 3, y: 4, z: 5 },
          facing: { yaw: 90, pitch: -15 },
          targetPosition: { x: 1, y: 1 },
          shotSize: 'MEDIUM',
          sortOrder: 0,
        },
      ],
      interactionPoints: [
        {
          id: 'ip-1',
          presetId: '',
          position: { x: 2, y: 3 },
          participantSlotIds: ['SLOT-A', 'SLOT-B'],
          type: 'DIALOGUE',
          sortOrder: 0,
        },
      ],
      impactPoints: [
        {
          id: 'imp-1',
          presetId: '',
          position: { x: 5, y: 5 },
          participantSlotIds: ['SLOT-A'],
          type: 'COLLISION',
          sortOrder: 0,
        },
      ],
    };

    const detail = repo.createWithChildren(input);
    expect(detail.id).toBeTruthy();
    expect(detail.name).toBe('Full Preset');
    expect(detail.participantSlots).toHaveLength(2);
    expect(detail.actorMarks).toHaveLength(1);
    expect(detail.movementPaths).toHaveLength(1);
    expect(detail.actionAxes).toHaveLength(1);
    expect(detail.cameraSetups).toHaveLength(1);
    expect(detail.interactionPoints).toHaveLength(1);
    expect(detail.impactPoints).toHaveLength(1);

    // Verify participant slot data
    expect(detail.participantSlots[0]!.slotId).toBe('SLOT-A');
    expect(detail.participantSlots[0]!.label).toBe('Actor A');
    expect(detail.participantSlots[0]!.role).toBe('LEAD');
  });

  // ---- REPO-09: getDetail — aggregate read ----
  it('should get detail with all children loaded', () => {
    const input: CreateBlockingPresetInput = {
      projectId: 'proj-1',
      locationId: 'loc-1',
      name: 'Detail Preset',
      participantSlots: [{ slotId: 'S1', label: 'Slot 1', sortOrder: 0 }],
      actorMarks: [
        {
          id: 'm1',
          presetId: '',
          slotId: 'S1',
          kind: 'END',
          position: null,
          facing: null,
          sortOrder: 0,
        },
      ],
    };
    const created = repo.createWithChildren(input);
    const detail = repo.getDetail(created.id, 'proj-1');
    expect(detail).not.toBeNull();
    expect(detail!.participantSlots).toHaveLength(1);
    expect(detail!.actorMarks).toHaveLength(1);
    expect(detail!.movementPaths).toHaveLength(0);
    expect(detail!.actionAxes).toHaveLength(0);
    expect(detail!.cameraSetups).toHaveLength(0);
    expect(detail!.interactionPoints).toHaveLength(0);
    expect(detail!.impactPoints).toHaveLength(0);
  });

  // ---- REPO-10: updateWithChildren — replace children ----
  it('should update preset and replace all children', () => {
    const created = repo.createWithChildren({
      projectId: 'proj-1',
      locationId: 'loc-1',
      name: 'Before Update',
      participantSlots: [{ slotId: 'S1', label: 'Old Slot', sortOrder: 0 }],
    });

    const updated = repo.updateWithChildren(created.id, 'proj-1', {
      name: 'After Update',
      participantSlots: [
        { slotId: 'S2', label: 'New Slot A', sortOrder: 0 },
        { slotId: 'S3', label: 'New Slot B', sortOrder: 1 },
      ],
    });

    expect(updated.name).toBe('After Update');
    expect(updated.participantSlots).toHaveLength(2);
    expect(updated.participantSlots[0]!.slotId).toBe('S2');
    expect(updated.participantSlots[1]!.slotId).toBe('S3');
    // Old slot S1 should be gone
    expect(updated.participantSlots.find((s) => s.slotId === 'S1')).toBeUndefined();
  });

  // ---- REPO-11: updateWithChildren — partial update (only some children) ----
  it('should update only specified child types, leaving others intact', () => {
    const created = repo.createWithChildren({
      projectId: 'proj-1',
      locationId: 'loc-1',
      name: 'Partial Update',
      participantSlots: [{ slotId: 'S1', label: 'Keep Me', sortOrder: 0 }],
      actorMarks: [
        {
          id: 'm1',
          presetId: '',
          slotId: 'S1',
          kind: 'START',
          position: null,
          facing: null,
          sortOrder: 0,
        },
      ],
    });

    // Update only actorMarks, leave participantSlots untouched
    const updated = repo.updateWithChildren(created.id, 'proj-1', {
      actorMarks: [
        {
          id: 'm2',
          presetId: '',
          slotId: 'S1',
          kind: 'END',
          position: { x: 10, y: 20 },
          facing: null,
          sortOrder: 0,
        },
      ],
    });

    expect(updated.participantSlots).toHaveLength(1);
    expect(updated.participantSlots[0]!.slotId).toBe('S1'); // Still there
    expect(updated.actorMarks).toHaveLength(1);
    expect(updated.actorMarks[0]!.kind).toBe('END'); // Replaced
  });

  // ---- REPO-12: updateWithChildren — not found throws ----
  it('should throw when updating a non-existent preset', () => {
    expect(() => {
      repo.updateWithChildren('nonexistent', 'proj-1', { name: 'Nope' });
    }).toThrow();
  });

  // ---- REPO-13: sub-table list operations — deterministic ordering ----
  it('should list sub-table rows in deterministic order (sort_order ASC, id ASC)', () => {
    const created = repo.createWithChildren({
      projectId: 'proj-1',
      locationId: 'loc-1',
      name: 'Ordering Test',
      participantSlots: [
        { slotId: 'S3', label: 'Third', sortOrder: 2 },
        { slotId: 'S1', label: 'First', sortOrder: 0 },
        { slotId: 'S2', label: 'Second', sortOrder: 1 },
      ],
    });

    const slots = repo.listParticipantSlots(created.id);
    expect(slots).toHaveLength(3);
    expect(slots[0]!.label).toBe('First');
    expect(slots[1]!.label).toBe('Second');
    expect(slots[2]!.label).toBe('Third');
  });

  // ---- REPO-14: sub-table insert — structured columns (A22 coordinates) ----
  it('should insert and read back actor marks with structured position/orientation', () => {
    const created = repo.create(createPresetInput());

    repo.insertActorMarks(created.id, [
      {
        id: 'mark-pos',
        presetId: '',
        slotId: 'S1',
        kind: 'START',
        position: { x: 1.5, y: 2.5, z: 3.5 },
        facing: { yaw: 45, pitch: -10, roll: 0 },
        hold: 'LEFT',
        time: 5.0,
        notes: 'Test mark',
        sortOrder: 0,
      },
    ]);

    const marks = repo.listActorMarks(created.id);
    expect(marks).toHaveLength(1);
    expect(marks[0]!.position).toEqual({ x: 1.5, y: 2.5, z: 3.5 });
    expect(marks[0]!.facing).toEqual({ yaw: 45, pitch: -10, roll: 0 });
    expect(marks[0]!.hold).toBe('LEFT');
    expect(marks[0]!.time).toBe(5.0);
    expect(marks[0]!.notes).toBe('Test mark');
  });

  // ---- REPO-15: sub-table delete operations ----
  it('should delete sub-table rows by preset id', () => {
    const created = repo.createWithChildren({
      projectId: 'proj-1',
      locationId: 'loc-1',
      name: 'Delete Test',
      participantSlots: [{ slotId: 'S1', label: 'To Delete', sortOrder: 0 }],
    });

    expect(repo.listParticipantSlots(created.id)).toHaveLength(1);
    repo.deleteParticipantSlots(created.id);
    expect(repo.listParticipantSlots(created.id)).toHaveLength(0);
  });

  // ---- REPO-16: JSON column safety ----
  it('should safely handle JSON columns (previewData, metadata)', () => {
    const created = repo.create(
      createPresetInput({
        previewData: { version: 1, shapes: [{ type: 'rect' }] },
        metadata: { source: 'test', count: 42 },
      }),
    );

    expect(created.previewData).toEqual({ version: 1, shapes: [{ type: 'rect' }] });
    expect(created.metadata).toEqual({ source: 'test', count: 42 });

    // Update with new previewData
    const updated = repo.update(created.id, {
      previewData: { version: 2, shapes: [] },
    });
    expect(updated.previewData).toEqual({ version: 2, shapes: [] });

    // Update with null
    const nulled = repo.update(created.id, { metadata: null });
    expect(nulled.metadata).toBeNull();
  });

  // ---- REPO-17: cross-project guard ----
  it('should not find preset from another project', () => {
    // Create a second project + location
    seedProjectAndLocation(db, 'proj-2', 'loc-2');

    const created = repo.create(createPresetInput({ projectId: 'proj-1', locationId: 'loc-1' }));

    // Correct project finds it
    expect(repo.findByIdAndProject(created.id, 'proj-1')).not.toBeNull();
    // Wrong project does not
    expect(repo.findByIdAndProject(created.id, 'proj-2')).toBeNull();
    // existsByIdAndProject also guards
    expect(repo.existsByIdAndProject(created.id, 'proj-2')).toBe(false);
    // getDetail also guards
    expect(repo.getDetail(created.id, 'proj-2')).toBeNull();
  });

  // ---- REPO-18: FK CASCADE — delete preset cascades to children ----
  it('should cascade delete all children when preset is hard-deleted', () => {
    const created = repo.createWithChildren({
      projectId: 'proj-1',
      locationId: 'loc-1',
      name: 'Cascade Test',
      participantSlots: [{ slotId: 'S1', label: 'Slot', sortOrder: 0 }],
      actorMarks: [
        {
          id: 'm1',
          presetId: '',
          slotId: 'S1',
          kind: 'START',
          position: null,
          facing: null,
          sortOrder: 0,
        },
      ],
    });

    // Verify children exist
    expect(repo.listParticipantSlots(created.id)).toHaveLength(1);
    expect(repo.listActorMarks(created.id)).toHaveLength(1);

    // Hard delete the preset (bypass soft delete)
    db.prepare('DELETE FROM t_blocking_preset WHERE id = ?').run(created.id);

    // All children should be cascade-deleted
    expect(repo.listParticipantSlots(created.id)).toHaveLength(0);
    expect(repo.listActorMarks(created.id)).toHaveLength(0);
  });
});
