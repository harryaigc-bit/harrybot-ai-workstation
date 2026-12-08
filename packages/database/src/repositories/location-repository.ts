import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import { nowIso } from './timestamp';
import {
  type CreateLocationInput,
  type UpdateLocationInput,
  type LocationDimensions,
  type LocationScaleMetadata,
  type LocationVisualTrait,
  type LocationBaseEnvironment,
  type CoverAssetRef,
  type LocationArchiveStatus,
  LOCATION_ARCHIVE_STATUSES,
} from '@hairuibo/shared-types';
import { HairuiboError, DB_ERROR_CODES, LOCATION_ERROR_CODES } from '@hairuibo/error-codes';
export interface LocationRow extends BaseEntity {
  readonly projectId: string;
  readonly name: string;
  readonly type: string;
  readonly indoorOutdoor: string;
  readonly description: string | null;
  readonly architectureSummary: string | null;
  readonly dimensions: LocationDimensions | null;
  readonly scaleMetadata: LocationScaleMetadata | null;
  readonly visualTraits: readonly LocationVisualTrait[];
  readonly baseEnvironment: LocationBaseEnvironment | null;
  readonly coverAssetRef: CoverAssetRef | null;
  readonly archiveStatus: LocationArchiveStatus;
  readonly archivedAt: string | null;
  readonly spatialAreaId: string | null;
  readonly sortOrder: number;
}
export interface FindByProjectOptions {
  readonly query?: string;
  readonly includeArchived?: boolean;
  readonly orderBy?: string;
  readonly limit?: number;
  readonly offset?: number;
}
export interface FindByProjectResult {
  readonly records: readonly LocationRow[];
  readonly total: number;
}
function isValidArchiveStatus(status: string): status is LocationArchiveStatus {
  return LOCATION_ARCHIVE_STATUSES.includes(status as LocationArchiveStatus);
}
function safeParseJson<T>(text: string | null | undefined): T | null {
  if (text === null || text === undefined || text === '') return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
export class LocationRepository extends RepositoryBase<
  LocationRow,
  CreateLocationInput,
  UpdateLocationInput
> {
  protected readonly tableName = 't_location';
  constructor(db: Database.Database) {
    super(db);
  }
  protected mapRow(row: Record<string, unknown>): LocationRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      name: row['name'] as string,
      type: row['type'] as string,
      indoorOutdoor: row['indoor_outdoor'] as string,
      description: (row['description'] as string | null) ?? null,
      architectureSummary: (row['architecture_summary'] as string | null) ?? null,
      dimensions: safeParseJson<LocationDimensions>(row['dimensions_json'] as string | null),
      scaleMetadata: safeParseJson<LocationScaleMetadata>(
        row['scale_metadata_json'] as string | null,
      ),
      visualTraits:
        safeParseJson<LocationVisualTrait[]>(row['visual_traits_json'] as string | null) ?? [],
      baseEnvironment: safeParseJson<LocationBaseEnvironment>(
        row['base_environment_json'] as string | null,
      ),
      coverAssetRef: safeParseJson<CoverAssetRef>(row['cover_asset_ref_json'] as string | null),
      archiveStatus: (row['archive_status'] ?? 'ACTIVE') as LocationArchiveStatus,
      archivedAt: (row['archived_at'] as string | null) ?? null,
      spatialAreaId: (row['spatial_area_id'] as string | null) ?? null,
      sortOrder: (row['sort_order'] ?? 0) as number,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }
  protected mapCreateInput(
    input: CreateLocationInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      name: input.name,
      type: input.type ?? 'UNDEFINED',
      indoor_outdoor: input.indoorOutdoor ?? 'UNDEFINED',
      description: input.description ?? null,
      architecture_summary: input.architectureSummary ?? null,
      dimensions_json: input.dimensions ? JSON.stringify(input.dimensions) : null,
      scale_metadata_json: input.scaleMetadata ? JSON.stringify(input.scaleMetadata) : null,
      visual_traits_json:
        input.visualTraits && input.visualTraits.length > 0
          ? JSON.stringify(input.visualTraits)
          : null,
      base_environment_json: input.baseEnvironment ? JSON.stringify(input.baseEnvironment) : null,
      cover_asset_ref_json: input.coverAssetRef ? JSON.stringify(input.coverAssetRef) : null,
      archive_status: 'ACTIVE',
      archived_at: null,
      spatial_area_id: input.spatialAreaId ?? null,
      sort_order: input.sortOrder ?? 0,
      created_at: now,
      updated_at: now,
    };
  }
  protected mapUpdateInput(input: UpdateLocationInput, now: string): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };
    if (input.name !== undefined) values['name'] = input.name;
    if (input.type !== undefined) values['type'] = input.type;
    if (input.indoorOutdoor !== undefined) values['indoor_outdoor'] = input.indoorOutdoor;
    if (input.description !== undefined) values['description'] = input.description;
    if (input.architectureSummary !== undefined)
      values['architecture_summary'] = input.architectureSummary;
    if (input.dimensions !== undefined) {
      values['dimensions_json'] = input.dimensions ? JSON.stringify(input.dimensions) : null;
    }
    if (input.scaleMetadata !== undefined) {
      values['scale_metadata_json'] = input.scaleMetadata
        ? JSON.stringify(input.scaleMetadata)
        : null;
    }
    if (input.visualTraits !== undefined) {
      values['visual_traits_json'] =
        input.visualTraits.length > 0 ? JSON.stringify(input.visualTraits) : null;
    }
    if (input.baseEnvironment !== undefined) {
      values['base_environment_json'] = input.baseEnvironment
        ? JSON.stringify(input.baseEnvironment)
        : null;
    }
    if (input.coverAssetRef !== undefined) {
      values['cover_asset_ref_json'] = input.coverAssetRef
        ? JSON.stringify(input.coverAssetRef)
        : null;
    }
    if (input.archiveStatus !== undefined) {
      if (!isValidArchiveStatus(input.archiveStatus)) {
        throw new HairuiboError(
          LOCATION_ERROR_CODES.LOCATION_ARCHIVE_STATUS_INVALID,
          `Invalid archive status: ${input.archiveStatus}`,
          { archiveStatus: input.archiveStatus },
        );
      }
      values['archive_status'] = input.archiveStatus;
      if (input.archiveStatus === 'ARCHIVED') {
        values['archived_at'] = now;
      } else {
        values['archived_at'] = null;
      }
    }
    if (input.sortOrder !== undefined) values['sort_order'] = input.sortOrder;
    if (input.spatialAreaId !== undefined) values['spatial_area_id'] = input.spatialAreaId ?? null;
    return values;
  }
  findByProjectId(projectId: string, options: FindByProjectOptions = {}): FindByProjectResult {
    const {
      includeArchived = false,
      orderBy = 'sort_order ASC, created_at ASC',
      limit = 100,
      offset = 0,
    } = options;
    const orderTerm =
      /^(?:id|project_id|name|type|indoor_outdoor|description|architecture_summary|archive_status|archived_at|spatial_area_id|sort_order|created_at|updated_at)(?:\s+(?:ASC|DESC))?$/i;
    if (
      !Number.isSafeInteger(limit) ||
      limit < 0 ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      typeof orderBy !== 'string' ||
      !orderBy.split(',').every((term) => orderTerm.test(term.trim())) ||
      (options.query !== undefined && typeof options.query !== 'string')
    ) {
      throw new HairuiboError(
        DB_ERROR_CODES.INVALID_QUERY_PARAMS,
        'Invalid Location query parameters',
      );
    }
    const conditions = ['project_id = ?', 'deleted_at IS NULL'];
    const params: (string | number)[] = [projectId];
    if (!includeArchived) conditions.push("archive_status = 'ACTIVE'");
    const query = options.query?.trim();
    if (query) {
      const pattern = `%${query.replace(/[%_\\]/g, '\\$&')}%`;
      conditions.push(
        "(name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR architecture_summary LIKE ? ESCAPE '\\')",
      );
      params.push(pattern, pattern, pattern);
    }
    const where = conditions.join(' AND ');
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} WHERE ${where}`;
    const dataSql = `SELECT * FROM ${this.tableName} WHERE ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`;
    const countRow = this.db.prepare(countSql).get(...params) as { total: number };
    const rows = this.db.prepare(dataSql).all(...params, limit, offset) as Record<
      string,
      unknown
    >[];
    return {
      records: rows.map((row) => this.mapRow(row)),
      total: countRow.total,
    };
  }
  findByIdAndProject(id: string, projectId: string): LocationRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findByArchiveStatus(projectId: string, archiveStatus: LocationArchiveStatus): LocationRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND archive_status = ? AND deleted_at IS NULL ORDER BY sort_order ASC`;
    const rows = this.db.prepare(sql).all(projectId, archiveStatus) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  archive(id: string): LocationRow {
    const existing = this.findById(id);
    if (existing === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${id}`,
        { id },
      );
    }
    const now = nowIso();
    const sql = `UPDATE ${this.tableName} SET archive_status = 'ARCHIVED', archived_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`;
    const result = this.db.prepare(sql).run(now, now, id);
    if (result.changes === 0) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Failed to archive location: ${id}`,
        { id },
      );
    }
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return this.findById(id)!;
  }
  restoreFromArchive(id: string): LocationRow {
    const existing = this.findById(id);
    if (existing === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${id}`,
        { id },
      );
    }
    const now = nowIso();
    const sql = `UPDATE ${this.tableName} SET archive_status = 'ACTIVE', archived_at = NULL, updated_at = ? WHERE id = ? AND deleted_at IS NULL`;
    const result = this.db.prepare(sql).run(now, id);
    if (result.changes === 0) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Failed to restore location from archive: ${id}`,
        { id },
      );
    }
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return this.findById(id)!;
  }
  reorder(projectId: string, orderedIds: readonly string[]): void {
    const txn = this.db.transaction(() => {
      const checkSql = `SELECT id, project_id FROM ${this.tableName} WHERE id = ? AND deleted_at IS NULL`;
      const now = nowIso();
      for (const id of orderedIds) {
        const row = this.db.prepare(checkSql).get(id) as Record<string, unknown> | undefined;
        if (row === undefined) {
          throw new HairuiboError(
            LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
            `Location not found for reorder: ${id}`,
            { id, projectId },
          );
        }
        if ((row['project_id'] as string) !== projectId) {
          throw new HairuiboError(
            LOCATION_ERROR_CODES.LOCATION_PROJECT_MISMATCH,
            `Location ${id} does not belong to project ${projectId}`,
            { id, expectedProjectId: projectId, actualProjectId: row['project_id'] as string },
          );
        }
      }
      const updateSql = `UPDATE ${this.tableName} SET sort_order = ?, updated_at = ? WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
      for (let i = 0; i < orderedIds.length; i++) {
        this.db.prepare(updateSql).run(i, now, orderedIds[i], projectId);
      }
    });
    txn();
  }
  bindSpatialArea(locationId: string, spatialAreaId: string): void {
    const now = nowIso();
    const sql = `UPDATE ${this.tableName} SET spatial_area_id = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`;
    const result = this.db.prepare(sql).run(spatialAreaId, now, locationId);
    if (result.changes === 0) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found or deleted: ${locationId}`,
        { locationId },
      );
    }
  }
  unbindSpatialArea(locationId: string): void {
    const now = nowIso();
    const sql = `UPDATE ${this.tableName} SET spatial_area_id = NULL, updated_at = ? WHERE id = ? AND deleted_at IS NULL`;
    const result = this.db.prepare(sql).run(now, locationId);
    if (result.changes === 0) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found or deleted: ${locationId}`,
        { locationId },
      );
    }
  }
  findBySpatialAreaId(spatialAreaId: string, projectId: string): LocationRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE spatial_area_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(spatialAreaId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  countBySpatialAreaId(spatialAreaId: string): number {
    const sql = `SELECT COUNT(*) as count FROM ${this.tableName} WHERE spatial_area_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(spatialAreaId) as { count: number };
    return row.count;
  }
  countBySpatialAreaIdIncludeDeleted(spatialAreaId: string): number {
    const sql = `SELECT COUNT(*) as count FROM ${this.tableName} WHERE spatial_area_id = ?`;
    const row = this.db.prepare(sql).get(spatialAreaId) as { count: number };
    return row.count;
  }
  findByIdAndProjectIncludeDeleted(id: string, projectId: string): LocationRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ?`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
}
