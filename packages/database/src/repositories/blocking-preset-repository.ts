/**
 * BlockingPreset Repository — M08-A23
 *
 * Project-scoped aggregate repository for t_blocking_preset + 7 sub-tables.
 * Extends RepositoryBase with BlockingPreset-specific queries:
 * - findByIdAndProject: FK safety check
 * - findByLocationId: find presets for a location
 * - getDetail: aggregate read (parent + all children)
 * - createWithChildren: transactional create (parent + children)
 * - updateWithChildren: transactional update (parent + delete-then-insert children)
 *
 * A23 Key Design:
 * - Location-centric: BlockingPreset belongs to Location, NOT to Scene
 * - All queries project-safe (WHERE project_id = ? AND deleted_at IS NULL)
 * - Structured columns: position_x/y/z, facing_yaw/pitch/roll (A22 contract)
 * - JSON columns: ordered_points_json, target_position_json, participant_slot_ids_json, preview_data_json
 * - Deterministic ordering: all child tables ORDER BY sort_order ASC, id ASC
 * - Transactional children: create/update uses delete-then-insert for sub-tables
 */

import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import { HairuiboError, LOCATION_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid } from './uuid';
import { nowIso } from './timestamp';
import type {
  SpatialPosition,
  SpatialOrientation,
  BlockingPreset,
  BlockingParticipantSlot,
  BlockingActorMark,
  BlockingMovementPath,
  BlockingActionAxis,
  BlockingCameraSetup,
  BlockingInteractionPoint,
  BlockingImpactPoint,
  CreateBlockingPresetInput,
  UpdateBlockingPresetInput,
} from '@hairuibo/shared-types';

// ---- Row types for sub-tables ----

/** Database row for t_blocking_participant_slot */
export interface ParticipantSlotRow {
  readonly id: string;
  readonly presetId: string;
  readonly slotId: string;
  readonly label: string;
  readonly role: string | null;
  readonly sortOrder: number;
}

/** Database row for t_blocking_actor_mark */
export interface ActorMarkRow {
  readonly id: string;
  readonly presetId: string;
  readonly slotId: string;
  readonly kind: string;
  readonly position: SpatialPosition | null;
  readonly facing: SpatialOrientation | null;
  readonly hold: string | null;
  readonly time: number | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}

/** Database row for t_blocking_movement_path */
export interface MovementPathRow {
  readonly id: string;
  readonly presetId: string;
  readonly slotId: string;
  readonly orderedPoints: readonly SpatialPosition[];
  readonly direction: string | null;
  readonly startTime: number | null;
  readonly endTime: number | null;
  readonly speed: number | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}

/** Database row for t_blocking_action_axis */
export interface ActionAxisRow {
  readonly id: string;
  readonly presetId: string;
  readonly start: SpatialPosition;
  readonly end: SpatialPosition;
  readonly notes: string | null;
  readonly sortOrder: number;
}

/** Database row for t_blocking_camera_setup */
export interface CameraSetupRow {
  readonly id: string;
  readonly presetId: string;
  readonly cameraSlot: string;
  readonly position: SpatialPosition | null;
  readonly facing: SpatialOrientation | null;
  readonly targetPosition: SpatialPosition | null;
  readonly shotSize: string | null;
  readonly lensRef: string | null;
  readonly movement: string | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}

/** Database row for t_blocking_interaction_point */
export interface InteractionPointRow {
  readonly id: string;
  readonly presetId: string;
  readonly position: SpatialPosition | null;
  readonly participantSlotIds: readonly string[];
  readonly type: string | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}

/** Database row for t_blocking_impact_point */
export interface ImpactPointRow {
  readonly id: string;
  readonly presetId: string;
  readonly position: SpatialPosition | null;
  readonly participantSlotIds: readonly string[];
  readonly type: string | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}

// ---- JSON helpers ----

/** Safely parse JSON, return null on failure */
function safeParseJson<T>(text: string | null | undefined): T | null {
  if (text === null || text === undefined || text === '') return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/** Safely stringify a value, return null for null/undefined */
function safeStringifyJson(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

// ---- Structured column extractors (A22 contract) ----

/** Extract SpatialPosition from structured columns */
function extractPosition(row: Record<string, unknown>, prefix = ''): SpatialPosition | null {
  const px = row[prefix + 'position_x'] as number | null;
  const py = row[prefix + 'position_y'] as number | null;
  if (px !== null && py !== null) {
    const pz = row[prefix + 'position_z'] as number | null;
    return { x: px, y: py, ...(pz !== null ? { z: pz } : {}) };
  }
  return null;
}

/** Extract SpatialOrientation from structured columns */
function extractOrientation(row: Record<string, unknown>, prefix = ''): SpatialOrientation | null {
  const yaw = row[prefix + 'facing_yaw'] as number | null;
  if (yaw !== null) {
    const pitch = row[prefix + 'facing_pitch'] as number | null;
    const roll = row[prefix + 'facing_roll'] as number | null;
    return { yaw, ...(pitch !== null ? { pitch } : {}), ...(roll !== null ? { roll } : {}) };
  }
  return null;
}

/** Extract SpatialPosition from start_ structured columns (for action axis) */
function extractStartPosition(row: Record<string, unknown>): SpatialPosition | null {
  const sx = row['start_x'] as number | null;
  const sy = row['start_y'] as number | null;
  if (sx !== null && sy !== null) {
    const sz = row['start_z'] as number | null;
    return { x: sx, y: sy, ...(sz !== null ? { z: sz } : {}) };
  }
  return null;
}

/** Extract SpatialPosition from end_ structured columns (for action axis) */
function extractEndPosition(row: Record<string, unknown>): SpatialPosition | null {
  const ex = row['end_x'] as number | null;
  const ey = row['end_y'] as number | null;
  if (ex !== null && ey !== null) {
    const ez = row['end_z'] as number | null;
    return { x: ex, y: ey, ...(ez !== null ? { z: ez } : {}) };
  }
  return null;
}

// ---- Sub-table row mappers ----

function mapParticipantSlot(row: Record<string, unknown>): ParticipantSlotRow {
  return {
    id: row['id'] as string,
    presetId: row['preset_id'] as string,
    slotId: row['slot_id'] as string,
    label: row['label'] as string,
    role: (row['role'] as string | null) ?? null,
    sortOrder: (row['sort_order'] ?? 0) as number,
  };
}

function mapActorMark(row: Record<string, unknown>): ActorMarkRow {
  return {
    id: row['id'] as string,
    presetId: row['preset_id'] as string,
    slotId: row['slot_id'] as string,
    kind: row['kind'] as string,
    position: extractPosition(row),
    facing: extractOrientation(row),
    hold: (row['hold'] as string | null) ?? null,
    time: (row['time'] as number | null) ?? null,
    notes: (row['notes'] as string | null) ?? null,
    sortOrder: (row['sort_order'] ?? 0) as number,
  };
}

function mapMovementPath(row: Record<string, unknown>): MovementPathRow {
  return {
    id: row['id'] as string,
    presetId: row['preset_id'] as string,
    slotId: row['slot_id'] as string,
    orderedPoints: safeParseJson<SpatialPosition[]>(row['ordered_points_json'] as string) ?? [],
    direction: (row['direction'] as string | null) ?? null,
    startTime: (row['start_time'] as number | null) ?? null,
    endTime: (row['end_time'] as number | null) ?? null,
    speed: (row['speed'] as number | null) ?? null,
    notes: (row['notes'] as string | null) ?? null,
    sortOrder: (row['sort_order'] ?? 0) as number,
  };
}

function mapActionAxis(row: Record<string, unknown>): ActionAxisRow {
  return {
    id: row['id'] as string,
    presetId: row['preset_id'] as string,
    start: extractStartPosition(row) ?? { x: 0, y: 0 },
    end: extractEndPosition(row) ?? { x: 0, y: 0 },
    notes: (row['notes'] as string | null) ?? null,
    sortOrder: (row['sort_order'] ?? 0) as number,
  };
}

function mapCameraSetup(row: Record<string, unknown>): CameraSetupRow {
  return {
    id: row['id'] as string,
    presetId: row['preset_id'] as string,
    cameraSlot: row['camera_slot'] as string,
    position: extractPosition(row),
    facing: extractOrientation(row),
    targetPosition: safeParseJson<SpatialPosition>(row['target_position_json'] as string),
    shotSize: (row['shot_size'] as string | null) ?? null,
    lensRef: (row['lens_ref'] as string | null) ?? null,
    movement: (row['movement'] as string | null) ?? null,
    notes: (row['notes'] as string | null) ?? null,
    sortOrder: (row['sort_order'] ?? 0) as number,
  };
}

function mapInteractionPoint(row: Record<string, unknown>): InteractionPointRow {
  return {
    id: row['id'] as string,
    presetId: row['preset_id'] as string,
    position: extractPosition(row),
    participantSlotIds: safeParseJson<string[]>(row['participant_slot_ids_json'] as string) ?? [],
    type: (row['type'] as string | null) ?? null,
    notes: (row['notes'] as string | null) ?? null,
    sortOrder: (row['sort_order'] ?? 0) as number,
  };
}

function mapImpactPoint(row: Record<string, unknown>): ImpactPointRow {
  return {
    id: row['id'] as string,
    presetId: row['preset_id'] as string,
    position: extractPosition(row),
    participantSlotIds: safeParseJson<string[]>(row['participant_slot_ids_json'] as string) ?? [],
    type: (row['type'] as string | null) ?? null,
    notes: (row['notes'] as string | null) ?? null,
    sortOrder: (row['sort_order'] ?? 0) as number,
  };
}
// ---- Aggregate detail type ----

/** BlockingPreset with all child rows loaded (aggregate read result) */
export interface BlockingPresetDetail extends Omit<
  BlockingPreset,
  | 'participantSlots'
  | 'actorMarks'
  | 'movementPaths'
  | 'actionAxes'
  | 'cameraSetups'
  | 'interactionPoints'
  | 'impactPoints'
> {
  readonly participantSlots: ParticipantSlotRow[];
  readonly actorMarks: ActorMarkRow[];
  readonly movementPaths: MovementPathRow[];
  readonly actionAxes: ActionAxisRow[];
  readonly cameraSetups: CameraSetupRow[];
  readonly interactionPoints: InteractionPointRow[];
  readonly impactPoints: ImpactPointRow[];
}

// ---- Parent row type ----

/** BlockingPreset entity row (extends BaseEntity with A23 fields) */
export interface BlockingPresetRow extends BaseEntity {
  readonly projectId: string;
  readonly locationId: string;
  readonly name: string;
  readonly description: string | null;
  readonly previewData: Record<string, unknown> | null;
  readonly metadata: Record<string, unknown> | null;
  readonly isDefault: boolean;
  readonly sortOrder: number;
}

// ---- Repository ----

/**
 * BlockingPreset Repository
 *
 * Manages t_blocking_preset rows in the Project database.
 * A23 structured sub-tables are mapped transparently.
 * Aggregate operations (getDetail, createWithChildren, updateWithChildren)
 * handle parent + children in a single transactional unit.
 */
export class BlockingPresetRepository extends RepositoryBase<
  BlockingPresetRow,
  CreateBlockingPresetInput,
  UpdateBlockingPresetInput
> {
  protected readonly tableName = 't_blocking_preset';

  constructor(db: Database.Database) {
    super(db);
  }

  // ---- Row mapping ----

  protected mapRow(row: Record<string, unknown>): BlockingPresetRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      locationId: row['location_id'] as string,
      name: row['name'] as string,
      description: (row['description'] as string | null) ?? null,
      previewData: safeParseJson<Record<string, unknown>>(row['preview_data_json'] as string),
      metadata: safeParseJson<Record<string, unknown>>(row['metadata'] as string),
      isDefault: (row['is_default'] as number) === 1,
      sortOrder: (row['sort_order'] ?? 0) as number,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }

  protected mapCreateInput(
    input: CreateBlockingPresetInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      location_id: input.locationId,
      name: input.name,
      description: input.description ?? null,
      preview_data_json: safeStringifyJson(input.previewData),
      is_default: input.isDefault ? 1 : 0,
      sort_order: input.sortOrder ?? 0,
      metadata: safeStringifyJson(input.metadata),
      created_at: now,
      updated_at: now,
    };
  }

  protected mapUpdateInput(input: UpdateBlockingPresetInput, now: string): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };

    if (input.name !== undefined) values['name'] = input.name;
    if (input.description !== undefined) values['description'] = input.description;
    if (input.previewData !== undefined)
      values['preview_data_json'] = safeStringifyJson(input.previewData);
    if (input.metadata !== undefined) values['metadata'] = safeStringifyJson(input.metadata);
    if (input.isDefault !== undefined) values['is_default'] = input.isDefault ? 1 : 0;
    if (input.sortOrder !== undefined) values['sort_order'] = input.sortOrder;

    return values;
  }

  // ---- BlockingPreset-specific queries ----

  /** Find preset by ID within a specific project (FK safety check) */
  findByIdAndProject(id: string, projectId: string): BlockingPresetRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find all presets for a location within a project */
  findByLocationId(locationId: string, projectId: string): BlockingPresetRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE location_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(locationId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Check if a preset exists by ID within a project */
  existsByIdAndProject(id: string, projectId: string): boolean {
    const sql = `SELECT 1 FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`;
    const row = this.db.prepare(sql).get(id, projectId);
    return row !== undefined;
  }

  // ---- Aggregate read ----

  /** Get preset with all child rows loaded (aggregate read) */
  getDetail(id: string, projectId: string): BlockingPresetDetail | null {
    const preset = this.findByIdAndProject(id, projectId);
    if (!preset) return null;
    return this.buildDetail(preset);
  }

  /** Get detail for a preset row already loaded (no project check) */
  getDetailUnchecked(id: string): BlockingPresetDetail | null {
    const preset = this.findById(id);
    if (!preset) return null;
    return this.buildDetail(preset);
  }

  /** Build detail from a loaded preset row */
  private buildDetail(preset: BlockingPresetRow): BlockingPresetDetail {
    return {
      ...preset,
      participantSlots: this.listParticipantSlots(preset.id),
      actorMarks: this.listActorMarks(preset.id),
      movementPaths: this.listMovementPaths(preset.id),
      actionAxes: this.listActionAxes(preset.id),
      cameraSetups: this.listCameraSetups(preset.id),
      interactionPoints: this.listInteractionPoints(preset.id),
      impactPoints: this.listImpactPoints(preset.id),
    };
  }

  // ---- Transactional create with children ----

  /** Create preset with all child rows in a single transaction */
  createWithChildren(input: CreateBlockingPresetInput): BlockingPresetDetail {
    const id = generateUuid();
    const now = nowIso();

    const insertParent = this.db.prepare(`
      INSERT INTO t_blocking_preset (id, project_id, location_id, name, description, preview_data_json, is_default, sort_order, metadata, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const transaction = this.db.transaction(() => {
      const parentValues = this.mapCreateInput(input, id, now);
      const cols = [
        'id',
        'project_id',
        'location_id',
        'name',
        'description',
        'preview_data_json',
        'is_default',
        'sort_order',
        'metadata',
        'created_at',
        'updated_at',
      ];
      insertParent.run(...cols.map((c) => parentValues[c]));

      if (input.participantSlots?.length) {
        this.insertParticipantSlots(id, input.participantSlots);
      }
      if (input.actorMarks?.length) {
        this.insertActorMarks(id, input.actorMarks);
      }
      if (input.movementPaths?.length) {
        this.insertMovementPaths(id, input.movementPaths);
      }
      if (input.actionAxes?.length) {
        this.insertActionAxes(id, input.actionAxes);
      }
      if (input.cameraSetups?.length) {
        this.insertCameraSetups(id, input.cameraSetups);
      }
      if (input.interactionPoints?.length) {
        this.insertInteractionPoints(id, input.interactionPoints);
      }
      if (input.impactPoints?.length) {
        this.insertImpactPoints(id, input.impactPoints);
      }
    });

    transaction();

    const result = this.getDetail(id, input.projectId);
    if (!result) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_NOT_FOUND,
        `BlockingPreset not found after create: ${id}`,
      );
    }
    return result;
  }

  // ---- Transactional update with children ----

  /** Update preset and replace all child rows in a single transaction (delete-then-insert) */
  updateWithChildren(
    id: string,
    projectId: string,
    input: UpdateBlockingPresetInput,
  ): BlockingPresetDetail {
    const existing = this.findByIdAndProject(id, projectId);
    if (!existing) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_NOT_FOUND,
        `BlockingPreset not found: ${id}`,
      );
    }

    const now = nowIso();
    const updateCols = this.mapUpdateInput(input, now);
    const setClause = Object.keys(updateCols)
      .map((k) => `${k} = ?`)
      .join(', ');
    const updateParent = this.db.prepare(
      `UPDATE t_blocking_preset SET ${setClause} WHERE id = ? AND deleted_at IS NULL`,
    );

    const transaction = this.db.transaction(() => {
      const parentValues = [...Object.keys(updateCols).map((k) => updateCols[k]), id];
      updateParent.run(...parentValues);

      if (input.participantSlots !== undefined) {
        this.deleteParticipantSlots(id);
        if (input.participantSlots.length > 0) {
          this.insertParticipantSlots(id, input.participantSlots);
        }
      }
      if (input.actorMarks !== undefined) {
        this.deleteActorMarks(id);
        if (input.actorMarks.length > 0) {
          this.insertActorMarks(id, input.actorMarks);
        }
      }
      if (input.movementPaths !== undefined) {
        this.deleteMovementPaths(id);
        if (input.movementPaths.length > 0) {
          this.insertMovementPaths(id, input.movementPaths);
        }
      }
      if (input.actionAxes !== undefined) {
        this.deleteActionAxes(id);
        if (input.actionAxes.length > 0) {
          this.insertActionAxes(id, input.actionAxes);
        }
      }
      if (input.cameraSetups !== undefined) {
        this.deleteCameraSetups(id);
        if (input.cameraSetups.length > 0) {
          this.insertCameraSetups(id, input.cameraSetups);
        }
      }
      if (input.interactionPoints !== undefined) {
        this.deleteInteractionPoints(id);
        if (input.interactionPoints.length > 0) {
          this.insertInteractionPoints(id, input.interactionPoints);
        }
      }
      if (input.impactPoints !== undefined) {
        this.deleteImpactPoints(id);
        if (input.impactPoints.length > 0) {
          this.insertImpactPoints(id, input.impactPoints);
        }
      }
    });

    transaction();

    const result = this.getDetail(id, projectId);
    if (!result) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.BLOCKING_PRESET_NOT_FOUND,
        `BlockingPreset not found after update: ${id}`,
      );
    }
    return result;
  }
  // ---- Sub-table: list operations ----

  listParticipantSlots(presetId: string): ParticipantSlotRow[] {
    const sql = `SELECT * FROM t_blocking_participant_slot WHERE preset_id = ? ORDER BY sort_order ASC, id ASC`;
    return (this.db.prepare(sql).all(presetId) as Record<string, unknown>[]).map(
      mapParticipantSlot,
    );
  }

  listActorMarks(presetId: string): ActorMarkRow[] {
    const sql = `SELECT * FROM t_blocking_actor_mark WHERE preset_id = ? ORDER BY sort_order ASC, id ASC`;
    return (this.db.prepare(sql).all(presetId) as Record<string, unknown>[]).map(mapActorMark);
  }

  listMovementPaths(presetId: string): MovementPathRow[] {
    const sql = `SELECT * FROM t_blocking_movement_path WHERE preset_id = ? ORDER BY sort_order ASC, id ASC`;
    return (this.db.prepare(sql).all(presetId) as Record<string, unknown>[]).map(mapMovementPath);
  }

  listActionAxes(presetId: string): ActionAxisRow[] {
    const sql = `SELECT * FROM t_blocking_action_axis WHERE preset_id = ? ORDER BY sort_order ASC, id ASC`;
    return (this.db.prepare(sql).all(presetId) as Record<string, unknown>[]).map(mapActionAxis);
  }

  listCameraSetups(presetId: string): CameraSetupRow[] {
    const sql = `SELECT * FROM t_blocking_camera_setup WHERE preset_id = ? ORDER BY sort_order ASC, id ASC`;
    return (this.db.prepare(sql).all(presetId) as Record<string, unknown>[]).map(mapCameraSetup);
  }

  listInteractionPoints(presetId: string): InteractionPointRow[] {
    const sql = `SELECT * FROM t_blocking_interaction_point WHERE preset_id = ? ORDER BY sort_order ASC, id ASC`;
    return (this.db.prepare(sql).all(presetId) as Record<string, unknown>[]).map(
      mapInteractionPoint,
    );
  }

  listImpactPoints(presetId: string): ImpactPointRow[] {
    const sql = `SELECT * FROM t_blocking_impact_point WHERE preset_id = ? ORDER BY sort_order ASC, id ASC`;
    return (this.db.prepare(sql).all(presetId) as Record<string, unknown>[]).map(mapImpactPoint);
  }

  // ---- Sub-table: insert operations ----

  insertParticipantSlots(presetId: string, slots: readonly BlockingParticipantSlot[]): void {
    const stmt = this.db.prepare(`
      INSERT INTO t_blocking_participant_slot (id, preset_id, slot_id, label, role, sort_order)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const slot of slots) {
      stmt.run(
        generateUuid(),
        presetId,
        slot.slotId,
        slot.label,
        slot.role ?? null,
        slot.sortOrder,
      );
    }
  }

  insertActorMarks(presetId: string, marks: readonly BlockingActorMark[]): void {
    const stmt = this.db.prepare(`
      INSERT INTO t_blocking_actor_mark (id, preset_id, slot_id, kind, position_x, position_y, position_z, facing_yaw, facing_pitch, facing_roll, hold, time, notes, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const mark of marks) {
      stmt.run(
        mark.id,
        presetId,
        mark.slotId,
        mark.kind,
        mark.position?.x ?? null,
        mark.position?.y ?? null,
        mark.position?.z ?? null,
        mark.facing?.yaw ?? null,
        mark.facing?.pitch ?? null,
        mark.facing?.roll ?? null,
        mark.hold ?? null,
        mark.time ?? null,
        mark.notes ?? null,
        mark.sortOrder,
      );
    }
  }

  insertMovementPaths(presetId: string, paths: readonly BlockingMovementPath[]): void {
    const stmt = this.db.prepare(`
      INSERT INTO t_blocking_movement_path (id, preset_id, slot_id, ordered_points_json, direction, start_time, end_time, speed, notes, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const path of paths) {
      stmt.run(
        path.id,
        presetId,
        path.slotId,
        safeStringifyJson(path.orderedPoints) ?? '[]',
        path.direction ?? null,
        path.startTime ?? null,
        path.endTime ?? null,
        path.speed ?? null,
        path.notes ?? null,
        path.sortOrder,
      );
    }
  }

  insertActionAxes(presetId: string, axes: readonly BlockingActionAxis[]): void {
    const stmt = this.db.prepare(`
      INSERT INTO t_blocking_action_axis (id, preset_id, start_x, start_y, start_z, end_x, end_y, end_z, notes, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const axis of axes) {
      stmt.run(
        axis.id,
        presetId,
        axis.start.x,
        axis.start.y,
        axis.start.z ?? null,
        axis.end.x,
        axis.end.y,
        axis.end.z ?? null,
        axis.notes ?? null,
        axis.sortOrder,
      );
    }
  }

  insertCameraSetups(presetId: string, setups: readonly BlockingCameraSetup[]): void {
    const stmt = this.db.prepare(`
      INSERT INTO t_blocking_camera_setup (id, preset_id, camera_slot, position_x, position_y, position_z, facing_yaw, facing_pitch, facing_roll, target_position_json, shot_size, lens_ref, movement, notes, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const setup of setups) {
      stmt.run(
        setup.id,
        presetId,
        setup.cameraSlot,
        setup.position?.x ?? null,
        setup.position?.y ?? null,
        setup.position?.z ?? null,
        setup.facing?.yaw ?? null,
        setup.facing?.pitch ?? null,
        setup.facing?.roll ?? null,
        safeStringifyJson(setup.targetPosition),
        setup.shotSize ?? null,
        setup.lensRef ?? null,
        setup.movement ?? null,
        setup.notes ?? null,
        setup.sortOrder,
      );
    }
  }

  insertInteractionPoints(presetId: string, points: readonly BlockingInteractionPoint[]): void {
    const stmt = this.db.prepare(`
      INSERT INTO t_blocking_interaction_point (id, preset_id, position_x, position_y, position_z, participant_slot_ids_json, type, notes, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const point of points) {
      stmt.run(
        point.id,
        presetId,
        point.position?.x ?? null,
        point.position?.y ?? null,
        point.position?.z ?? null,
        safeStringifyJson(point.participantSlotIds) ?? '[]',
        point.type ?? null,
        point.notes ?? null,
        point.sortOrder,
      );
    }
  }

  insertImpactPoints(presetId: string, points: readonly BlockingImpactPoint[]): void {
    const stmt = this.db.prepare(`
      INSERT INTO t_blocking_impact_point (id, preset_id, position_x, position_y, position_z, participant_slot_ids_json, type, notes, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const point of points) {
      stmt.run(
        point.id,
        presetId,
        point.position?.x ?? null,
        point.position?.y ?? null,
        point.position?.z ?? null,
        safeStringifyJson(point.participantSlotIds) ?? '[]',
        point.type ?? null,
        point.notes ?? null,
        point.sortOrder,
      );
    }
  }

  // ---- Sub-table: delete operations ----

  deleteParticipantSlots(presetId: string): void {
    this.db.prepare(`DELETE FROM t_blocking_participant_slot WHERE preset_id = ?`).run(presetId);
  }

  deleteActorMarks(presetId: string): void {
    this.db.prepare(`DELETE FROM t_blocking_actor_mark WHERE preset_id = ?`).run(presetId);
  }

  deleteMovementPaths(presetId: string): void {
    this.db.prepare(`DELETE FROM t_blocking_movement_path WHERE preset_id = ?`).run(presetId);
  }

  deleteActionAxes(presetId: string): void {
    this.db.prepare(`DELETE FROM t_blocking_action_axis WHERE preset_id = ?`).run(presetId);
  }

  deleteCameraSetups(presetId: string): void {
    this.db.prepare(`DELETE FROM t_blocking_camera_setup WHERE preset_id = ?`).run(presetId);
  }

  deleteInteractionPoints(presetId: string): void {
    this.db.prepare(`DELETE FROM t_blocking_interaction_point WHERE preset_id = ?`).run(presetId);
  }

  deleteImpactPoints(presetId: string): void {
    this.db.prepare(`DELETE FROM t_blocking_impact_point WHERE preset_id = ?`).run(presetId);
  }
}
