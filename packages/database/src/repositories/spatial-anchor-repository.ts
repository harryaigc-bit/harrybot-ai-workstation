/**
 * SpatialAnchor Repository — M08-A22
 *
 * Project-scoped repository for t_spatial_anchor CRUD operations.
 * Extends RepositoryBase with SpatialAnchor-specific queries:
 * - findByLocationId: find anchors for a location
 * - findByProjectId: find anchors for a project
 * - findByIdAndProject: FK safety check
 * - Backward-compatible mapRow: type ?? anchor_type, position from structured columns
 *
 * A22 Key Design:
 * - Location-centric: SpatialAnchor belongs to Location, NOT to Scene
 * - All queries project-safe (WHERE project_id = ? AND deleted_at IS NULL)
 * - Structured columns: position_x/y/z, orientation_yaw/pitch/roll, dimensions_w/h/d
 * - Legacy fallback: type ?? anchor_type, position from position_x/y/z ?? position_json
 * - fixed: INTEGER (0=false, 1=true) — SQLite boolean convention
 * - assetRef: M04 Asset Engine stable reference string
 */

import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import type {
  SpatialAnchorType,
  SpatialPosition,
  SpatialOrientation,
  SpatialDimensions,
  CreateSpatialAnchorInput,
  UpdateSpatialAnchorInput,
} from '@hairuibo/shared-types';

/** SpatialAnchor entity (extends BaseEntity with A22 fields) */
export interface SpatialAnchorRow extends BaseEntity {
  readonly projectId: string;
  readonly locationId: string;
  readonly type: SpatialAnchorType;
  readonly name: string;
  readonly position: SpatialPosition | null;
  readonly orientation: SpatialOrientation | null;
  readonly dimensions: SpatialDimensions | null;
  readonly fixed: boolean;
  readonly assetRef: string | null;
  readonly description: string | null;
  readonly sortOrder: number;
  readonly metadata: string | null;
}

/** Safely parse JSON, return null on failure */
function safeParseJson<T>(text: string | null | undefined): T | null {
  if (text === null || text === undefined || text === '') return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/**
 * Extract SpatialPosition from structured columns.
 * Falls back to position_json if structured columns are all NULL (pre-A22 rows).
 */
function extractPosition(row: Record<string, unknown>): SpatialPosition | null {
  const px = row['position_x'] as number | null;
  const py = row['position_y'] as number | null;
  // Structured columns take priority
  if (px !== null && py !== null) {
    const pz = row['position_z'] as number | null;
    return {
      x: px,
      y: py,
      ...(pz !== null ? { z: pz } : {}),
    };
  }
  // Legacy fallback: position_json
  const positionJson = row['position_json'] as string | null;
  if (positionJson) {
    return safeParseJson<SpatialPosition>(positionJson);
  }
  return null;
}

/**
 * Extract SpatialOrientation from structured columns.
 */
function extractOrientation(row: Record<string, unknown>): SpatialOrientation | null {
  const yaw = row['orientation_yaw'] as number | null;
  if (yaw !== null) {
    const pitch = row['orientation_pitch'] as number | null;
    const roll = row['orientation_roll'] as number | null;
    return {
      yaw,
      ...(pitch !== null ? { pitch } : {}),
      ...(roll !== null ? { roll } : {}),
    };
  }
  return null;
}

/**
 * Extract SpatialDimensions from structured columns.
 */
function extractDimensions(row: Record<string, unknown>): SpatialDimensions | null {
  const w = row['dimensions_width'] as number | null;
  if (w !== null) {
    const h = row['dimensions_height'] as number | null;
    const d = row['dimensions_depth'] as number | null;
    return {
      width: w,
      ...(h !== null ? { height: h } : {}),
      ...(d !== null ? { depth: d } : {}),
    };
  }
  return null;
}

/**
 * SpatialAnchor Repository
 *
 * Manages t_spatial_anchor rows in the Project database.
 * A22 structured columns are mapped transparently with legacy read fallback.
 * Write strategy (M08-F03): the canonical `type` column is the read authority. Create
 * also writes the legacy `anchor_type` column because it is still NOT NULL (no default)
 * on real migrated databases; position_json stays canonical-only because it is nullable.
 * Update writes canonical columns only — anchor_type keeps its create-time value and is
 * never read once `type` is set. Legacy columns otherwise remain read-only fallback.
 */
export class SpatialAnchorRepository extends RepositoryBase<
  SpatialAnchorRow,
  CreateSpatialAnchorInput,
  UpdateSpatialAnchorInput
> {
  protected readonly tableName = 't_spatial_anchor';

  constructor(db: Database.Database) {
    super(db);
  }

  // ---- Row mapping ----

  protected mapRow(row: Record<string, unknown>): SpatialAnchorRow {
    // A22: type takes priority over legacy anchor_type
    const type = (row['type'] as string | null) ?? (row['anchor_type'] as string | null) ?? 'PROP';
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      locationId: row['location_id'] as string,
      type,
      name: row['name'] as string,
      position: extractPosition(row),
      orientation: extractOrientation(row),
      dimensions: extractDimensions(row),
      // SQLite: INTEGER 0=false, 1=true
      fixed: (row['fixed'] as number) === 1,
      assetRef: (row['asset_ref'] as string | null) ?? null,
      description: (row['description'] as string | null) ?? null,
      sortOrder: (row['sort_order'] ?? 0) as number,
      metadata: (row['metadata'] as string | null) ?? null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }

  protected mapCreateInput(
    input: CreateSpatialAnchorInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      location_id: input.locationId,
      // A22 canonical column (read authority).
      type: input.type,
      // Legacy compatibility column. Migration M08-A19 created `anchor_type TEXT NOT NULL`
      // with no default and A22 only ADDED a nullable `type` column (it cannot relax the
      // old NOT NULL constraint on SQLite). A canonical-only INSERT therefore fails on
      // every real migrated database, so the legacy column MUST be populated too. `type`
      // remains the read authority in mapRow (type ?? anchor_type). M08-F03.
      anchor_type: input.type,
      name: input.name,
      // A22: Structured position columns
      position_x: input.position?.x ?? null,
      position_y: input.position?.y ?? null,
      position_z: input.position?.z ?? null,
      // position_json: legacy column — NOT written on create (historical read fallback only)
      // A22: Orientation columns
      orientation_yaw: input.orientation?.yaw ?? null,
      orientation_pitch: input.orientation?.pitch ?? null,
      orientation_roll: input.orientation?.roll ?? null,
      // A22: Dimensions columns
      dimensions_width: input.dimensions?.width ?? null,
      dimensions_height: input.dimensions?.height ?? null,
      dimensions_depth: input.dimensions?.depth ?? null,
      // A22: Fixed flag
      fixed: input.fixed ? 1 : 0,
      // A22: Asset reference
      asset_ref: input.assetRef ?? null,
      description: input.description ?? null,
      sort_order: input.sortOrder ?? 0,
      metadata: input.metadata ?? null,
      created_at: now,
      updated_at: now,
    };
  }

  protected mapUpdateInput(input: UpdateSpatialAnchorInput, now: string): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };

    if (input.type !== undefined) {
      values['type'] = input.type;
      // anchor_type: legacy column — NOT synced on update (historical read fallback only)
    }
    if (input.name !== undefined) values['name'] = input.name;
    if (input.position !== undefined) {
      values['position_x'] = input.position?.x ?? null;
      values['position_y'] = input.position?.y ?? null;
      values['position_z'] = input.position?.z ?? null;
      // position_json: legacy column — NOT synced on update (historical read fallback only)
    }
    if (input.orientation !== undefined) {
      values['orientation_yaw'] = input.orientation?.yaw ?? null;
      values['orientation_pitch'] = input.orientation?.pitch ?? null;
      values['orientation_roll'] = input.orientation?.roll ?? null;
    }
    if (input.dimensions !== undefined) {
      values['dimensions_width'] = input.dimensions?.width ?? null;
      values['dimensions_height'] = input.dimensions?.height ?? null;
      values['dimensions_depth'] = input.dimensions?.depth ?? null;
    }
    if (input.fixed !== undefined) values['fixed'] = input.fixed ? 1 : 0;
    if (input.assetRef !== undefined) values['asset_ref'] = input.assetRef;
    if (input.description !== undefined) values['description'] = input.description;
    if (input.sortOrder !== undefined) values['sort_order'] = input.sortOrder;
    if (input.metadata !== undefined) values['metadata'] = input.metadata;

    return values;
  }

  // ---- SpatialAnchor-specific queries ----

  /** Find anchor by ID within a specific project (FK safety check) */
  findByIdAndProject(id: string, projectId: string): SpatialAnchorRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find all anchors for a location within a project */
  findByLocationId(locationId: string, projectId: string): SpatialAnchorRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE location_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(locationId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all anchors for a project */
  findByProjectId(projectId: string): SpatialAnchorRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find anchors by type within a project */
  findByType(projectId: string, type: SpatialAnchorType): SpatialAnchorRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND type = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(projectId, type) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Check if an anchor exists by ID within a project */
  existsByIdAndProject(id: string, projectId: string): boolean {
    const sql = `SELECT 1 FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`;
    const row = this.db.prepare(sql).get(id, projectId);
    return row !== undefined;
  }

  /** Count anchors for a location within a project */
  countByLocationId(locationId: string, projectId: string): number {
    const sql = `SELECT COUNT(*) as count FROM ${this.tableName} WHERE location_id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(locationId, projectId) as { count: number };
    return row.count;
  }
}
