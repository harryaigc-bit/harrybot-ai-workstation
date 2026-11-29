declare module 'sql.js' {
  export interface SqlJsStatic {
    Database: new (data?: ArrayLike<number>) => SqlJsDatabase;
  }
  export interface SqlJsDatabase {
    run(sql: string, params?: unknown[]): SqlJsDatabase;
    exec(sql: string, params?: unknown[]): { columns: string[]; values: unknown[][] }[];
    prepare(sql: string): SqlJsStatement;
    getRowsModified(): number;
    close(): void;
  }
  export interface SqlJsStatement {
    bind(params?: unknown[]): boolean;
    step(): boolean;
    get(): unknown[] | null;
    getAsObject(): Record<string, unknown>;
    getColumn(index: number): unknown;
    free(): boolean;
  }
  export default function initSqlJs(config?: {
    locateFile?: (file: string) => string;
  }): Promise<SqlJsStatic>;
}
