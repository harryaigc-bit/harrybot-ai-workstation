declare module 'sql.js' {
  export interface SqlJsStatic {
    Database: new (data?: ArrayLike<number>) => SqlJsDatabase;
  }
  export interface SqlJsDatabase {
    export(): Uint8Array;
    run(sql: string, params?: unknown[]): void;
    prepare(sql: string): SqlJsStatement;
    getRowsModified(): number;
    close(): void;
  }
  export interface SqlJsStatement {
    bind(params: unknown[]): boolean;
    step(): boolean;
    getAsObject(): Record<string, unknown>;
    free(): boolean;
  }
  export default function initSqlJs(): Promise<SqlJsStatic>;
}
