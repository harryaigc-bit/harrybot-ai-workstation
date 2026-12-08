import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import type { TerrainEditOperationType } from '@hairuibo/shared-types';
export interface TerrainEditOperationRow extends BaseEntity {
  readonly projectId: string;
  readonly terrainId: string;
  readonly regionId: string | null;
  readonly operationType: TerrainEditOperationType;
  readonly parametersJson: string;
  readonly sortOrder: number;
  readonly enabled: boolean;
}
export class TerrainEditOperationRepository extends RepositoryBase<
  TerrainEditOperationRow,
  CreateTerrainEditOperationInput,
  UpdateTerrainEditOperationInput
> {
  protected readonly tableName = 't_terrain_edit_operation';
  constructor(db: Database.Database) {
    super(db);
  }
  protected mapRow(row: Record<string, unknown>): TerrainEditOperationRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      terrainId: row['terrain_id'] as string,
      regionId: (row['region_id'] as string | null) ?? null,
      operationType: row['operation_type'] as TerrainEditOperationType,
      parametersJson: row['parameters_json'] as string,
      sortOrder: (row['sort_order'] ?? 0) as number,
      enabled: (row['enabled'] ?? 1) === 1,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }
  protected mapCreateInput(
    input: CreateTerrainEditOperationInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      terrain_id: input.terrainId,
      region_id: input.regionId ?? null,
      operation_type: input.operationType,
      parameters_json: input.parametersJson,
      sort_order: input.sortOrder ?? 0,
      enabled: input.enabled !== false ? 1 : 0,
      created_at: now,
      updated_at: now,
    };
  }
  protected mapUpdateInput(
    input: UpdateTerrainEditOperationInput,
    now: string,
  ): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };
    if (input.regionId !== undefined) values['region_id'] = input.regionId;
    if (input.operationType !== undefined) values['operation_type'] = input.operationType;
    if (input.parametersJson !== undefined) values['parameters_json'] = input.parametersJson;
    if (input.sortOrder !== undefined) values['sort_order'] = input.sortOrder;
    if (input.enabled !== undefined) values['enabled'] = input.enabled ? 1 : 0;
    return values;
  }
  findByIdAndProject(id: string, projectId: string): TerrainEditOperationRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findByTerrainId(terrainId: string, projectId: string): TerrainEditOperationRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE terrain_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(terrainId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  findEnabledByTerrainId(terrainId: string, projectId: string): TerrainEditOperationRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE terrain_id = ? AND project_id = ? AND enabled = 1 AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(terrainId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  findByRegionId(regionId: string, projectId: string): TerrainEditOperationRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE region_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(regionId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  findByProjectId(projectId: string): TerrainEditOperationRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  deleteByTerrainId(terrainId: string): number {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE terrain_id = ?`)
      .run(terrainId);
    return result.changes;
  }
  deleteByRegionId(regionId: string): number {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE region_id = ?`)
      .run(regionId);
    return result.changes;
  }
}
export interface CreateTerrainEditOperationInput {
  readonly projectId: string;
  readonly terrainId: string;
  readonly regionId: string | null;
  readonly operationType: TerrainEditOperationType;
  readonly parametersJson: string;
  readonly sortOrder?: number;
  readonly enabled?: boolean;
}
export interface UpdateTerrainEditOperationInput {
  readonly regionId?: string | null;
  readonly operationType?: TerrainEditOperationType;
  readonly parametersJson?: string;
  readonly sortOrder?: number;
  readonly enabled?: boolean;
}
