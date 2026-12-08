import initSqlJs, { type SqlJsDatabase, type SqlJsStatic } from 'sql.js';
let SQL: SqlJsStatic | null = null;
export async function initSqlJsOnce(): Promise<void> {
  if (SQL === null) {
    SQL = await initSqlJs();
  }
}
export function createTestDatabase(): BetterSqlite3Compat {
  if (SQL === null) {
    throw new Error('Call initSqlJsOnce() before creating test databases');
  }
  const db = new SQL.Database();
  db.run('PRAGMA foreign_keys = ON');
  return new BetterSqlite3Compat(db);
}
export interface BetterSqlite3Database {
  prepare(sql: string): BetterSqlite3Statement;
  exec(sql: string): void;
  pragma(pragma: string): Record<string, unknown>[];
  transaction<T>(fn: (...args: unknown[]) => T): (...args: unknown[]) => T;
  close(): void;
}
export interface BetterSqlite3Statement {
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Record<string, unknown>[];
}
class BetterSqlite3Compat implements BetterSqlite3Database {
  private db: SqlJsDatabase;
  constructor(db: SqlJsDatabase) {
    this.db = db;
  }
  prepare(sql: string): BetterSqlite3Statement {
    return new SqlJsStatementCompat(this.db, sql);
  }
  exec(sql: string): void {
    this.db.run(sql);
  }
  pragma(pragma: string): Record<string, unknown>[] {
    const stmt = this.db.prepare(`PRAGMA ${pragma}`);
    const rows: Record<string, unknown>[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  }
  transaction<T>(fn: (...args: unknown[]) => T): (...args: unknown[]) => T {
    return (...args: unknown[]) => {
      this.db.run('BEGIN');
      try {
        const result = fn(...args);
        this.db.run('COMMIT');
        return result;
      } catch (error) {
        this.db.run('ROLLBACK');
        throw error;
      }
    };
  }
  close(): void {
    this.db.close();
  }
}
class SqlJsStatementCompat implements BetterSqlite3Statement {
  private db: SqlJsDatabase;
  private sql: string;
  constructor(db: SqlJsDatabase, sql: string) {
    this.db = db;
    this.sql = sql;
  }
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint } {
    if (params.length > 0) {
      this.db.run(this.sql, params);
    } else {
      this.db.run(this.sql);
    }
    return {
      changes: this.db.getRowsModified(),
      lastInsertRowid: 0,
    };
  }
  get(...params: unknown[]): Record<string, unknown> | undefined {
    const stmt = this.db.prepare(this.sql);
    if (params.length > 0) {
      stmt.bind(params);
    }
    if (stmt.step()) {
      const row = stmt.getAsObject();
      stmt.free();
      return row;
    }
    stmt.free();
    return undefined;
  }
  all(...params: unknown[]): Record<string, unknown>[] {
    const rows: Record<string, unknown>[] = [];
    const stmt = this.db.prepare(this.sql);
    if (params.length > 0) {
      stmt.bind(params);
    }
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  }
}
