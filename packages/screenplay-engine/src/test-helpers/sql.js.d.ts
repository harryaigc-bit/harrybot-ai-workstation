declare module 'sql.js' {
  export interface SqlJsStatement {
    bind(params?: unknown[] | Record<string, unknown>): boolean;
    step(): boolean;
    get(): unknown[] | null;
    getAsObject(): Record<string, unknown>;
    getColumn(index: number): unknown;
    free(): boolean;
    reset?(): void;
  }
  export interface Statement extends SqlJsStatement {}
  export interface QueryExecResult {
    columns: string[];
    values: unknown[][];
  }
  export interface SqlJsDatabase {
    run(sql: string, params?: unknown[] | Record<string, unknown>): SqlJsDatabase;
    exec(sql: string, params?: unknown[] | Record<string, unknown>): QueryExecResult[];
    prepare(sql: string, params?: unknown[]): SqlJsStatement;
    getRowsModified(): number;
    export(): Uint8Array;
    close(): void;
  }
  export interface Database extends SqlJsDatabase {}
  export interface SqlJsStatic {
    Database: new (data?: ArrayLike<number> | Buffer | null) => SqlJsDatabase;
  }
  export default function initSqlJs(config?: unknown): Promise<SqlJsStatic>;
}
