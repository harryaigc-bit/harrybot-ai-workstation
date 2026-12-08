import type Database from 'better-sqlite3';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid } from './uuid';
import { nowIso } from './timestamp';
export interface BaseEntity {
  readonly id: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}
export interface FindManyOptions {
  readonly includeDeleted?: boolean;
  readonly limit?: number;
  readonly offset?: number;
  readonly orderBy?: string;
}
export interface FindManyResult<T> {
  readonly records: readonly T[];
  readonly total: number;
}
export abstract class RepositoryBase<TEntity extends BaseEntity, TCreateInput, TUpdateInput> {
  protected readonly db: Database.Database;
  constructor(db: Database.Database) {
    this.db = db;
  }
  protected abstract readonly tableName: string;
  protected abstract mapRow(row: Record<string, unknown>): TEntity;
  protected abstract mapCreateInput(
    input: TCreateInput,
    id: string,
    now: string,
  ): Record<string, unknown>;
  protected abstract mapUpdateInput(input: TUpdateInput, now: string): Record<string, unknown>;
  findById(id: string, includeDeleted = false): TEntity | null {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE id = ?`
      : `SELECT * FROM ${this.tableName} WHERE id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id) as Record<string, unknown> | undefined;
    if (row === undefined) {
      return null;
    }
    return this.mapRow(row);
  }
  protected validateOrderBy(order: string): string {
    const term = /^[a-z_][a-z0-9_]*(?:\s+(?:asc|desc))?(?:\s+nulls\s+(?:first|last))?$/iu;
    if (typeof order !== 'string' || !order.split(',').every((part) => term.test(part.trim()))) {
      throw new Error('Invalid sort order');
    }
    return order;
  }
  findMany(options: FindManyOptions = {}): FindManyResult<TEntity> {
    const {
      includeDeleted = false,
      limit = 100,
      offset = 0,
      orderBy = 'created_at DESC',
    } = options;
    const whereClause = includeDeleted ? '' : 'WHERE deleted_at IS NULL';
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} ${whereClause}`;
    const dataSql = `SELECT * FROM ${this.tableName} ${whereClause} ORDER BY ${this.validateOrderBy(orderBy)} LIMIT ? OFFSET ?`;
    const countRow = this.db.prepare(countSql).get() as { total: number };
    const rows = this.db.prepare(dataSql).all(limit, offset) as Record<string, unknown>[];
    return {
      records: rows.map((row) => this.mapRow(row)),
      total: countRow.total,
    };
  }
  create(input: TCreateInput): TEntity {
    const id = generateUuid();
    const now = nowIso();
    const values = this.mapCreateInput(input, id, now);
    const columns = Object.keys(values);
    const placeholders = columns.map(() => '?').join(', ');
    const sql = `INSERT INTO ${this.tableName} (${columns.join(', ')}) VALUES (${placeholders})`;
    try {
      this.db.prepare(sql).run(...columns.map((col) => values[col]));
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('UNIQUE constraint failed')) {
        throw new HairuiboError(
          DB_ERROR_CODES.RECORD_ALREADY_EXISTS,
          `Record already exists in ${this.tableName}`,
          { table: this.tableName, id },
        );
      }
      throw new HairuiboError(
        DB_ERROR_CODES.REGISTRY_WRITE_FAILED,
        `Failed to create record in ${this.tableName}: ${message}`,
        { table: this.tableName },
      );
    }
    const created = this.findById(id, true);
    if (created === null) {
      throw new HairuiboError(
        DB_ERROR_CODES.RECORD_NOT_FOUND,
        `Created record not found in ${this.tableName}`,
        { table: this.tableName, id },
      );
    }
    return created;
  }
  update(id: string, input: TUpdateInput): TEntity {
    const existing = this.findById(id);
    if (existing === null) {
      throw new HairuiboError(
        DB_ERROR_CODES.RECORD_NOT_FOUND,
        `Record not found in ${this.tableName}`,
        { table: this.tableName, id },
      );
    }
    const now = nowIso();
    const values = this.mapUpdateInput(input, now);
    const setClauses = Object.keys(values)
      .map((key) => `${key} = ?`)
      .join(', ');
    const sql = `UPDATE ${this.tableName} SET ${setClauses} WHERE id = ? AND deleted_at IS NULL`;
    const result = this.db.prepare(sql).run(...Object.keys(values).map((key) => values[key]), id);
    if (result.changes === 0) {
      throw new HairuiboError(
        DB_ERROR_CODES.RECORD_NOT_FOUND,
        `No changes applied to ${this.tableName}`,
        { table: this.tableName, id },
      );
    }
    const updated = this.findById(id);
    if (updated === null) {
      throw new HairuiboError(
        DB_ERROR_CODES.RECORD_NOT_FOUND,
        `Updated record not found in ${this.tableName}`,
        { table: this.tableName, id },
      );
    }
    return updated;
  }
  softDelete(id: string): void {
    const now = nowIso();
    const sql = `UPDATE ${this.tableName} SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`;
    const result = this.db.prepare(sql).run(now, now, id);
    if (result.changes === 0) {
      throw new HairuiboError(
        DB_ERROR_CODES.RECORD_NOT_FOUND,
        `Record not found or already deleted in ${this.tableName}`,
        { table: this.tableName, id },
      );
    }
  }
  restore(id: string): void {
    const now = nowIso();
    const sql = `UPDATE ${this.tableName} SET deleted_at = NULL, updated_at = ? WHERE id = ? AND deleted_at IS NOT NULL`;
    const result = this.db.prepare(sql).run(now, id);
    if (result.changes === 0) {
      throw new HairuiboError(
        DB_ERROR_CODES.RECORD_NOT_FOUND,
        `Record not found or not deleted in ${this.tableName}`,
        { table: this.tableName, id },
      );
    }
  }
  transaction<T>(fn: () => T): T {
    const txn = this.db.transaction(fn);
    return txn();
  }
}
