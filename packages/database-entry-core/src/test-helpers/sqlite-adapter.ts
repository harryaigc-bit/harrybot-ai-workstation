import initSqlJs, { type Database as SqlJsDatabase, type SqlJsStatic } from 'sql.js';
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
    try {
      this.db.exec(sql);
    } catch {
      this.db.run(sql);
    }
  }
  private transactionDepth = 0;
  transaction<T>(fn: (...args: unknown[]) => T): (...args: unknown[]) => T {
    return (...args: unknown[]) => {
      const nested = this.transactionDepth > 0;
      const savepoint = `sp_${this.transactionDepth}`;
      this.db.run(nested ? `SAVEPOINT ${savepoint}` : 'BEGIN');
      this.transactionDepth += 1;
      try {
        const result = fn(...args);
        this.db.run(nested ? `RELEASE ${savepoint}` : 'COMMIT');
        return result;
      } catch (error) {
        if (nested) {
          this.db.run(`ROLLBACK TO ${savepoint}`);
          this.db.run(`RELEASE ${savepoint}`);
        } else {
          this.db.run('ROLLBACK');
        }
        throw error;
      } finally {
        this.transactionDepth -= 1;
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
