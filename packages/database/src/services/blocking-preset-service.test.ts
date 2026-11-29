/**
 * BlockingPresetService Tests - M08-A23-4
 *
 * Tests business logic: project scope, location ownership,
 * child cross-reference validation, lifecycle, stable IDs.
 */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
// Type-only: the real native better-sqlite3 binary is not ABI-compatible with the Node
// version used to run Vitest; tests use the pure-WASM sql.js adapter instead (M08-F03).
import type Database from 'better-sqlite3';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { BlockingPresetService, type BlockingPresetServiceDeps } from './blocking-preset-service';
import { BlockingPresetRepository } from '../repositories/blocking-preset-repository';
import { LocationRepository } from '../repositories/location-repository';
import { HairuiboError, LOCATION_ERROR_CODES } from '@hairuibo/error-codes';
import type { CreateBlockingPresetInput } from '@hairuibo/shared-types';

let db: BetterSqlite3Database;
let service: BlockingPresetService;
let locationRepo: LocationRepository;
let repo: BlockingPresetRepository;

const PROJECT_ID = 'proj-svc-001';
const PROJECT_ID_2 = 'proj-svc-002';
const LOCATION_ID = 'loc-svc-001';
const LOCATION_ID_2 = 'loc-svc-002';

function setupTestDatabase(): void {
  db.exec(
    'CREATE TABLE IF NOT EXISTS t_project (id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT)',
  );
  db.exec(
    "CREATE TABLE IF NOT EXISTS t_location (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'INDOOR', indoor_outdoor TEXT NOT NULL DEFAULT 'INDOOR', description TEXT, architecture_summary TEXT, dimensions_json TEXT, scale_metadata_json TEXT, visual_traits_json TEXT, base_environment_json TEXT, cover_asset_ref_json TEXT, archive_status TEXT NOT NULL DEFAULT 'ACTIVE', archived_at TEXT, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, spatial_area_id TEXT)",
  );
  db.exec(
    'CREATE TABLE IF NOT EXISTS t_blocking_preset (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, location_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT, preview_data_json TEXT, is_default INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, metadata TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT)',
  );
  db.exec(
    'CREATE TABLE IF NOT EXISTS t_blocking_participant_slot (id TEXT PRIMARY KEY, preset_id TEXT NOT NULL, slot_id TEXT NOT NULL, label TEXT NOT NULL, role TEXT, sort_order INTEGER NOT NULL DEFAULT 0, FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE)',
  );
  db.exec(
    'CREATE TABLE IF NOT EXISTS t_blocking_actor_mark (id TEXT PRIMARY KEY, preset_id TEXT NOT NULL, slot_id TEXT NOT NULL, kind TEXT NOT NULL, position_x REAL, position_y REAL, position_z REAL, facing_yaw REAL, facing_pitch REAL, facing_roll REAL, hold TEXT, time REAL, notes TEXT, sort_order INTEGER NOT NULL DEFAULT 0, FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE)',
  );
  db.exec(
    'CREATE TABLE IF NOT EXISTS t_blocking_movement_path (id TEXT PRIMARY KEY, preset_id TEXT NOT NULL, slot_id TEXT NOT NULL, ordered_points_json TEXT, direction TEXT, start_time REAL, end_time REAL, speed REAL, notes TEXT, sort_order INTEGER NOT NULL DEFAULT 0, FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE)',
  );
  db.exec(
    'CREATE TABLE IF NOT EXISTS t_blocking_action_axis (id TEXT PRIMARY KEY, preset_id TEXT NOT NULL, start_x REAL, start_y REAL, start_z REAL, end_x REAL, end_y REAL, end_z REAL, notes TEXT, sort_order INTEGER NOT NULL DEFAULT 0, FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE)',
  );
  db.exec(
    'CREATE TABLE IF NOT EXISTS t_blocking_camera_setup (id TEXT PRIMARY KEY, preset_id TEXT NOT NULL, camera_slot TEXT NOT NULL, position_x REAL, position_y REAL, position_z REAL, facing_yaw REAL, facing_pitch REAL, facing_roll REAL, target_position_json TEXT, shot_size TEXT, lens_ref TEXT, movement TEXT, notes TEXT, sort_order INTEGER NOT NULL DEFAULT 0, FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE)',
  );
  db.exec(
    'CREATE TABLE IF NOT EXISTS t_blocking_interaction_point (id TEXT PRIMARY KEY, preset_id TEXT NOT NULL, position_x REAL, position_y REAL, position_z REAL, participant_slot_ids_json TEXT, type TEXT, notes TEXT, sort_order INTEGER NOT NULL DEFAULT 0, FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE)',
  );
  db.exec(
    'CREATE TABLE IF NOT EXISTS t_blocking_impact_point (id TEXT PRIMARY KEY, preset_id TEXT NOT NULL, position_x REAL, position_y REAL, position_z REAL, participant_slot_ids_json TEXT, type TEXT, notes TEXT, sort_order INTEGER NOT NULL DEFAULT 0, FOREIGN KEY (preset_id) REFERENCES t_blocking_preset(id) ON DELETE CASCADE)',
  );
}

function seedProjectAndLocation(): void {
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO t_project (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
  ).run(PROJECT_ID, 'Test Project', '/test', now, now);
  db.prepare(
    'INSERT INTO t_project (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
  ).run(PROJECT_ID_2, 'Test Project 2', '/test2', now, now);
  db.prepare(
    'INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(LOCATION_ID, PROJECT_ID, 'Test Location', 'INDOOR', 'INDOOR', 0, now, now);
  db.prepare(
    'INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(LOCATION_ID_2, PROJECT_ID, 'Test Location 2', 'INDOOR', 'INDOOR', 1, now, now);
}

function createPresetInput(
  overrides?: Partial<CreateBlockingPresetInput>,
): CreateBlockingPresetInput {
  return {
    projectId: PROJECT_ID,
    locationId: LOCATION_ID,
    name: 'Test Preset',
    ...overrides,
  };
}

describe('BlockingPresetService', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    setupTestDatabase();
    seedProjectAndLocation();
    const nativeDb = db as unknown as Database.Database;
    repo = new BlockingPresetRepository(nativeDb);
    locationRepo = new LocationRepository(nativeDb);
    const deps: BlockingPresetServiceDeps = { repo, locationRepo };
    service = new BlockingPresetService(deps);
  });

  // SVC-01: create preset valid
  it('should create a valid preset with location ownership', () => {
    const result = service.createBlockingPreset(createPresetInput());
    expect(result.name).toBe('Test Preset');
    expect(result.projectId).toBe(PROJECT_ID);
    expect(result.locationId).toBe(LOCATION_ID);
  });

  // SVC-02: missing Location rejected
  it('should reject create with missing location', () => {
    expect(() =>
      service.createBlockingPreset(createPresetInput({ locationId: 'nonexistent' })),
    ).toThrow(HairuiboError);
    try {
      service.createBlockingPreset(createPresetInput({ locationId: 'nonexistent' }));
    } catch (e) {
      expect((e as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_LOCATION_MISMATCH,
      );
    }
  });

  // SVC-03: cross-project Location rejected
  it('should reject create with cross-project location', () => {
    expect(() =>
      service.createBlockingPreset(createPresetInput({ projectId: PROJECT_ID_2 })),
    ).toThrow(HairuiboError);
    try {
      service.createBlockingPreset(createPresetInput({ projectId: PROJECT_ID_2 }));
    } catch (e) {
      expect((e as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_LOCATION_MISMATCH,
      );
    }
  });

  // SVC-04: get project-safe
  it('should get preset with project scope', () => {
    service.createBlockingPreset(createPresetInput());
    const presets = repo.findByLocationId(LOCATION_ID, PROJECT_ID);
    const preset = service.getBlockingPreset(presets[0]!.id, PROJECT_ID);
    expect(preset).toBeDefined();
    expect(() => service.getBlockingPreset(presets[0]!.id, PROJECT_ID_2)).toThrow(HairuiboError);
  });

  // SVC-05: list location-safe
  it('should list presets for a valid location only', () => {
    service.createBlockingPreset(createPresetInput());
    const list = service.listByLocation(LOCATION_ID, PROJECT_ID);
    expect(list.length).toBe(1);
    expect(() => service.listByLocation(LOCATION_ID, PROJECT_ID_2)).toThrow(HairuiboError);
  });

  // SVC-06: rename preserves preset ID
  it('should rename preset preserving stable ID', () => {
    service.createBlockingPreset(createPresetInput());
    const presets = repo.findByLocationId(LOCATION_ID, PROJECT_ID);
    const id = presets[0]!.id;
    const updated = service.updateBlockingPreset(id, PROJECT_ID, { name: 'Renamed' });
    expect(updated.name).toBe('Renamed');
    expect(updated.id).toBe(id);
  });

  // SVC-08: slot same preset PASS
  it('should allow actor mark referencing valid slot in same preset', () => {
    const input = createPresetInput({
      participantSlots: [{ slotId: 'slot-1', label: 'Actor A', sortOrder: 0 }],
      actorMarks: [
        {
          id: 'mark-1',
          presetId: '',
          slotId: 'slot-1',
          kind: 'START',
          position: { x: 1, y: 2, z: 3 },
          facing: null,
          sortOrder: 0,
        },
      ],
    });
    const result = service.createBlockingPreset(input);
    expect(result.actorMarks.length).toBe(1);
    expect(result.actorMarks[0]!.slotId).toBe('slot-1');
  });

  // SVC-09: cross-preset slot rejected
  it('should reject actor mark referencing non-existent slot', () => {
    const input = createPresetInput({
      participantSlots: [{ slotId: 'slot-1', label: 'Actor A', sortOrder: 0 }],
      actorMarks: [
        {
          id: 'mark-1',
          presetId: '',
          slotId: 'slot-999',
          kind: 'START',
          position: null,
          facing: null,
          sortOrder: 0,
        },
      ],
    });
    expect(() => service.createBlockingPreset(input)).toThrow(HairuiboError);
    try {
      service.createBlockingPreset(input);
    } catch (e) {
      expect((e as HairuiboError).code).toBe(LOCATION_ERROR_CODES.BLOCKING_PRESET_SLOT_NOT_FOUND);
    }
  });

  // SVC-10: ActorMark validation (slot ref)
  it('should validate actor mark slot reference', () => {
    const input = createPresetInput({
      participantSlots: [{ slotId: 'slot-1', label: 'A', sortOrder: 0 }],
      actorMarks: [
        {
          id: 'm1',
          presetId: '',
          slotId: 'slot-1',
          kind: 'START',
          position: null,
          facing: null,
          sortOrder: 0,
        },
      ],
    });
    const result = service.createBlockingPreset(input);
    expect(result.actorMarks[0]!.slotId).toBe('slot-1');
  });

  // SVC-11: MovementPath validation (slot ref, min 2 points)
  it('should validate movement path slot reference and points', () => {
    const input = createPresetInput({
      participantSlots: [{ slotId: 'slot-1', label: 'A', sortOrder: 0 }],
      movementPaths: [
        {
          id: 'p1',
          presetId: '',
          slotId: 'slot-1',
          orderedPoints: [
            { x: 0, y: 0 },
            { x: 1, y: 1 },
          ],
          sortOrder: 0,
        },
      ],
    });
    const result = service.createBlockingPreset(input);
    expect(result.movementPaths.length).toBe(1);
  });

  // SVC-12: ActionAxis validation
  it('should create preset with action axis', () => {
    const input = createPresetInput({
      actionAxes: [
        { id: 'ax1', presetId: '', start: { x: 0, y: 0 }, end: { x: 1, y: 1 }, sortOrder: 0 },
      ],
    });
    const result = service.createBlockingPreset(input);
    expect(result.actionAxes.length).toBe(1);
  });

  // SVC-13: CameraSetup validation + uniqueness
  it('should validate camera slot uniqueness within preset', () => {
    const input = createPresetInput({
      cameraSetups: [
        { id: 'c1', presetId: '', cameraSlot: 'K1', position: null, facing: null, sortOrder: 0 },
        { id: 'c2', presetId: '', cameraSlot: 'K1', position: null, facing: null, sortOrder: 1 },
      ],
    });
    expect(() => service.createBlockingPreset(input)).toThrow(HairuiboError);
    try {
      service.createBlockingPreset(input);
    } catch (e) {
      expect((e as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_CAMERA_SLOT_DUPLICATE,
      );
    }
  });

  // SVC-14: InteractionPoint validation (slot refs)
  it('should validate interaction point slot references', () => {
    const input = createPresetInput({
      participantSlots: [{ slotId: 'slot-1', label: 'A', sortOrder: 0 }],
      interactionPoints: [
        { id: 'ip1', presetId: '', position: null, participantSlotIds: ['slot-1'], sortOrder: 0 },
      ],
    });
    const result = service.createBlockingPreset(input);
    expect(result.interactionPoints.length).toBe(1);
  });

  it('should reject interaction point with invalid slot reference', () => {
    const input = createPresetInput({
      participantSlots: [{ slotId: 'slot-1', label: 'A', sortOrder: 0 }],
      interactionPoints: [
        { id: 'ip1', presetId: '', position: null, participantSlotIds: ['slot-999'], sortOrder: 0 },
      ],
    });
    expect(() => service.createBlockingPreset(input)).toThrow(HairuiboError);
  });

  // SVC-15: ImpactPoint validation (slot refs)
  it('should validate impact point slot references', () => {
    const input = createPresetInput({
      participantSlots: [{ slotId: 'slot-1', label: 'A', sortOrder: 0 }],
      impactPoints: [
        { id: 'imp1', presetId: '', position: null, participantSlotIds: ['slot-1'], sortOrder: 0 },
      ],
    });
    const result = service.createBlockingPreset(input);
    expect(result.impactPoints.length).toBe(1);
  });

  // SVC-16: stable child IDs preserved on update
  it('should preserve stable child IDs on update', () => {
    const input = createPresetInput({
      participantSlots: [{ slotId: 'slot-1', label: 'A', sortOrder: 0 }],
      actorMarks: [
        {
          id: 'mark-stable',
          presetId: '',
          slotId: 'slot-1',
          kind: 'START',
          position: null,
          facing: null,
          sortOrder: 0,
        },
      ],
    });
    const created = service.createBlockingPreset(input);
    const markId = created.actorMarks[0]!.id;
    const updated = service.updateBlockingPreset(created.id, PROJECT_ID, {
      actorMarks: [
        {
          id: markId,
          presetId: created.id,
          slotId: 'slot-1',
          kind: 'END',
          position: null,
          facing: null,
          sortOrder: 0,
        },
      ],
    });
    expect(updated.actorMarks[0]!.id).toBe(markId);
    expect(updated.actorMarks[0]!.kind).toBe('END');
  });

  // SVC-17: new child gets new stable ID
  it('should generate new stable ID for new child on update', () => {
    const input = createPresetInput({
      participantSlots: [{ slotId: 'slot-1', label: 'A', sortOrder: 0 }],
    });
    const created = service.createBlockingPreset(input);
    const updated = service.updateBlockingPreset(created.id, PROJECT_ID, {
      actorMarks: [
        {
          id: '',
          presetId: created.id,
          slotId: 'slot-1',
          kind: 'START',
          position: null,
          facing: null,
          sortOrder: 0,
        },
      ],
    });
    expect(updated.actorMarks[0]!.id).not.toBe('');
    expect(updated.actorMarks[0]!.id.length).toBeGreaterThan(0);
  });

  // SVC-18: partial update does not erase unprovided child collections
  it('should not erase unprovided child collections on partial update', () => {
    const input = createPresetInput({
      participantSlots: [{ slotId: 'slot-1', label: 'A', sortOrder: 0 }],
      actorMarks: [
        {
          id: 'mark-1',
          presetId: '',
          slotId: 'slot-1',
          kind: 'START',
          position: null,
          facing: null,
          sortOrder: 0,
        },
      ],
    });
    const created = service.createBlockingPreset(input);
    expect(created.actorMarks.length).toBe(1);
    const updated = service.updateBlockingPreset(created.id, PROJECT_ID, { name: 'Updated Name' });
    expect(updated.actorMarks.length).toBe(1);
    expect(updated.name).toBe('Updated Name');
  });

  // SVC-19: soft delete
  it('should soft delete a preset', () => {
    service.createBlockingPreset(createPresetInput());
    const presets = repo.findByLocationId(LOCATION_ID, PROJECT_ID);
    const id = presets[0]!.id;
    service.deleteBlockingPreset(id, PROJECT_ID);
    expect(repo.findByIdAndProject(id, PROJECT_ID)).toBeNull();
    const deleted = repo.findById(id, true);
    expect(deleted).not.toBeNull();
    expect(deleted!.deletedAt).not.toBeNull();
  });

  // SVC-20: deleted preset hidden
  it('should hide deleted preset from normal queries', () => {
    service.createBlockingPreset(createPresetInput());
    const presets = repo.findByLocationId(LOCATION_ID, PROJECT_ID);
    const id = presets[0]!.id;
    service.deleteBlockingPreset(id, PROJECT_ID);
    expect(() => service.getBlockingPreset(id, PROJECT_ID)).toThrow(HairuiboError);
  });

  // SVC-21: restore
  it('should restore a soft-deleted preset', () => {
    service.createBlockingPreset(createPresetInput());
    const presets = repo.findByLocationId(LOCATION_ID, PROJECT_ID);
    const id = presets[0]!.id;
    service.deleteBlockingPreset(id, PROJECT_ID);
    service.restoreBlockingPreset(id, PROJECT_ID);
    const restored = service.getBlockingPreset(id, PROJECT_ID);
    expect(restored.deletedAt).toBeNull();
  });

  // SVC-22: Location archive semantics - cannot create in archived location
  it('should reject create in archived location', () => {
    db.prepare(
      "UPDATE t_location SET archive_status = 'ARCHIVED', archived_at = ? WHERE id = ?",
    ).run(new Date().toISOString(), LOCATION_ID);
    expect(() => service.createBlockingPreset(createPresetInput())).toThrow(HairuiboError);
    try {
      service.createBlockingPreset(createPresetInput());
    } catch (e) {
      expect((e as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_LOCATION_ARCHIVED,
      );
    }
  });

  // SVC-25: no Character truth coupling
  it('should not require character coupling for participant slots', () => {
    const input = createPresetInput({
      participantSlots: [{ slotId: 'slot-1', label: 'Generic Role', sortOrder: 0 }],
    });
    const result = service.createBlockingPreset(input);
    expect(result.participantSlots.length).toBe(1);
    expect(result.participantSlots[0]!.label).toBe('Generic Role');
  });

  // SVC-26: no Shot Entity
  it('should treat camera setup as blocking data not shot entity', () => {
    const input = createPresetInput({
      cameraSetups: [
        {
          id: 'c1',
          presetId: '',
          cameraSlot: 'K1',
          position: { x: 1, y: 2, z: 3 },
          facing: null,
          sortOrder: 0,
        },
        { id: 'c2', presetId: '', cameraSlot: 'K2', position: null, facing: null, sortOrder: 1 },
      ],
    });
    const result = service.createBlockingPreset(input);
    expect(result.cameraSetups.length).toBe(2);
    expect(result.cameraSetups[0]!.cameraSlot).toBe('K1');
    expect(result.cameraSetups[1]!.cameraSlot).toBe('K2');
  });

  // SVC-27: no Preview
  it('should return structured data without preview generation', () => {
    const input = createPresetInput({
      participantSlots: [{ slotId: 'slot-1', label: 'A', sortOrder: 0 }],
      actorMarks: [
        {
          id: 'm1',
          presetId: '',
          slotId: 'slot-1',
          kind: 'START',
          position: { x: 1, y: 2 },
          facing: null,
          sortOrder: 0,
        },
      ],
    });
    const result = service.createBlockingPreset(input);
    expect(result.participantSlots).toBeDefined();
    expect(result.actorMarks).toBeDefined();
    expect(result.movementPaths).toBeDefined();
    expect(result.actionAxes).toBeDefined();
    expect(result.cameraSetups).toBeDefined();
    expect(result.interactionPoints).toBeDefined();
    expect(result.impactPoints).toBeDefined();
  });

  // Summary test
  it('should return preset summary with counts', () => {
    const input = createPresetInput({
      participantSlots: [
        { slotId: 'slot-1', label: 'A', sortOrder: 0 },
        { slotId: 'slot-2', label: 'B', sortOrder: 1 },
      ],
      cameraSetups: [
        { id: 'c1', presetId: '', cameraSlot: 'K1', position: null, facing: null, sortOrder: 0 },
      ],
      actorMarks: [
        {
          id: 'm1',
          presetId: '',
          slotId: 'slot-1',
          kind: 'START',
          position: null,
          facing: null,
          sortOrder: 0,
        },
      ],
    });
    const created = service.createBlockingPreset(input);
    const summary = service.getBlockingPresetSummary(created.id, PROJECT_ID);
    expect(summary.participantSlotCount).toBe(2);
    expect(summary.cameraSetupCount).toBe(1);
    expect(summary.actorMarkCount).toBe(1);
    expect(summary.movementPathCount).toBe(0);
  });

  // getDetail test
  it('should return full detail with all children', () => {
    const input = createPresetInput({
      participantSlots: [{ slotId: 'slot-1', label: 'A', sortOrder: 0 }],
      actorMarks: [
        {
          id: 'm1',
          presetId: '',
          slotId: 'slot-1',
          kind: 'START',
          position: null,
          facing: null,
          sortOrder: 0,
        },
      ],
      movementPaths: [
        {
          id: 'p1',
          presetId: '',
          slotId: 'slot-1',
          orderedPoints: [
            { x: 0, y: 0 },
            { x: 1, y: 1 },
          ],
          sortOrder: 0,
        },
      ],
      actionAxes: [
        { id: 'ax1', presetId: '', start: { x: 0, y: 0 }, end: { x: 1, y: 1 }, sortOrder: 0 },
      ],
      cameraSetups: [
        { id: 'c1', presetId: '', cameraSlot: 'K1', position: null, facing: null, sortOrder: 0 },
      ],
      interactionPoints: [
        { id: 'ip1', presetId: '', position: null, participantSlotIds: ['slot-1'], sortOrder: 0 },
      ],
      impactPoints: [
        { id: 'imp1', presetId: '', position: null, participantSlotIds: ['slot-1'], sortOrder: 0 },
      ],
    });
    const created = service.createBlockingPreset(input);
    const detail = service.getBlockingPresetDetail(created.id, PROJECT_ID);
    expect(detail.participantSlots.length).toBe(1);
    expect(detail.actorMarks.length).toBe(1);
    expect(detail.movementPaths.length).toBe(1);
    expect(detail.actionAxes.length).toBe(1);
    expect(detail.cameraSetups.length).toBe(1);
    expect(detail.interactionPoints.length).toBe(1);
    expect(detail.impactPoints.length).toBe(1);
  });
});
