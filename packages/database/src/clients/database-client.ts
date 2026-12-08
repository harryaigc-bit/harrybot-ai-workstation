import Database from 'better-sqlite3';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import type { DatabaseScope } from '../contexts/database-scope';
import { getDatabaseFileName } from '../contexts/database-scope';
import { DEFAULT_PRAGMAS } from '../contexts/database-context';
export interface DatabaseClientOptions {
  readonly readonly?: boolean;
  readonly scope: DatabaseScope;
  readonly directoryPath: string;
  readonly pragmas?: Record<string, string>;
  readonly logger?: ILogger;
}
const instrumentedDbs = new WeakSet<Database.Database>();
const MAX_STMT_CACHE = 512;

export function instrumentPreparedStatementCache(db: Database.Database): Database.Database {
  if (instrumentedDbs.has(db)) return db;
  instrumentedDbs.add(db);
  const cache = new Map<string, Database.Statement>();
  const origPrepare = db.prepare.bind(db);
  const origExec = db.exec.bind(db);
  const origClose = db.close.bind(db);

  (db as unknown as { prepare: Database.Database['prepare'] }).prepare = ((sql: string) => {
    const hit = cache.get(sql);
    if (hit !== undefined && db.open) return hit;
    const stmt = origPrepare(sql);
    if (cache.size >= MAX_STMT_CACHE) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(sql, stmt);
    return stmt;
  }) as Database.Database['prepare'];

  (db as unknown as { exec: Database.Database['exec'] }).exec = ((sql: string) => {
    cache.clear();
    return origExec(sql);
  }) as Database.Database['exec'];

  (db as unknown as { close: Database.Database['close'] }).close = (() => {
    cache.clear();
    return origClose();
  }) as Database.Database['close'];

  return db;
}

export function isNativeModuleMismatch(message: string): boolean {
  return /NODE_MODULE_VERSION|compiled against a different Node\.js version|did not self-register|is not a valid Win32 application|invalid ELF header/i.test(
    message,
  );
}
export class DatabaseClient {
  private db: Database.Database | null = null;
  private readonly scope: DatabaseScope;
  private readonly directoryPath: string;
  private readonly pragmas: Record<string, string>;
  private readonly logger?: ILogger;
  private disposed = false;
  private readonly readonly: boolean;
  constructor(options: DatabaseClientOptions) {
    this.scope = options.scope;
    this.directoryPath = options.directoryPath;
    this.pragmas = { ...DEFAULT_PRAGMAS, ...options.pragmas };
    this.logger = options.logger;
    this.readonly = options.readonly ?? false;
  }
  getFilePath(): string {
    const path = require('node:path') as typeof import('node:path');
    return path.join(this.directoryPath, getDatabaseFileName(this.scope));
  }
  getScope(): DatabaseScope {
    return this.scope;
  }
  isConnected(): boolean {
    return this.db !== null && !this.disposed;
  }
  connect(): void {
    if (this.disposed) {
      throw new HairuiboError(
        DB_ERROR_CODES.CLIENT_DISPOSED,
        'Cannot connect: client is disposed',
        { scope: this.scope },
      );
    }
    if (this.db !== null) {
      throw new HairuiboError(
        DB_ERROR_CODES.CLIENT_ALREADY_CONNECTED,
        'Client is already connected',
        { scope: this.scope },
      );
    }
    const fs = require('node:fs') as typeof import('node:fs');
    if (!this.readonly && !fs.existsSync(this.directoryPath)) {
      fs.mkdirSync(this.directoryPath, { recursive: true });
    }
    const filePath = this.getFilePath();
    this.logger?.debug('Connecting to database', { scope: this.scope, path: filePath });
    try {
      this.db = instrumentPreparedStatementCache(
        new Database(filePath, { readonly: this.readonly, fileMustExist: this.readonly }),
      );
      this.applyPragmas();
      this.logger?.info('Database connected', { scope: this.scope, path: filePath });
    } catch (error: unknown) {
      const failed = this.db;
      this.db = null;
      if (failed?.open) failed.close();
      const message = error instanceof Error ? error.message : String(error);
      this.logger?.error('Database connection failed', DB_ERROR_CODES.CONNECTION_FAILED, {
        scope: this.scope,
        error: message,
      });
      if (isNativeModuleMismatch(message)) {
        throw new HairuiboError(
          DB_ERROR_CODES.NATIVE_MODULE_UNAVAILABLE,
          `The better-sqlite3 binary does not match this runtime: ${message}`,
          { scope: this.scope },
        );
      }
      throw new HairuiboError(
        DB_ERROR_CODES.CONNECTION_FAILED,
        `Failed to connect to ${this.scope} database: ${message}`,
        { scope: this.scope, path: filePath },
      );
    }
  }
  disconnect(): void {
    if (this.disposed) {
      return;
    }
    if (this.db === null) {
      return;
    }
    this.logger?.debug('Disconnecting from database', { scope: this.scope });
    try {
      this.db.close();
      this.db = null;
      this.logger?.info('Database disconnected', { scope: this.scope });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger?.error('Database disconnect failed', DB_ERROR_CODES.CONNECTION_FAILED, {
        scope: this.scope,
        error: message,
      });
      throw new HairuiboError(
        DB_ERROR_CODES.CONNECTION_FAILED,
        `Failed to disconnect from ${this.scope} database: ${message}`,
        { scope: this.scope },
      );
    }
  }
  dispose(): void {
    this.disconnect();
    this.disposed = true;
  }
  getDb(): Database.Database {
    if (this.disposed) {
      throw new HairuiboError(DB_ERROR_CODES.CLIENT_DISPOSED, 'Client is disposed', {
        scope: this.scope,
      });
    }
    if (this.db === null) {
      throw new HairuiboError(DB_ERROR_CODES.CLIENT_NOT_INITIALIZED, 'Client is not connected', {
        scope: this.scope,
      });
    }
    return this.db;
  }
  transaction<T>(fn: () => T): T {
    const db = this.getDb();
    return db.transaction(fn)();
  }
  private applyPragmas(): void {
    if (this.db === null) return;
    for (const [key, value] of Object.entries(this.pragmas)) {
      if (!/^[a-z_][a-z0-9_]*$/iu.test(key) || !/^(?:-?[0-9]+|[a-z_]+)$/iu.test(value)) {
        throw new Error('Invalid SQLite pragma setting');
      }
      if (this.readonly && (key === 'journal_mode' || key === 'synchronous')) continue;
      this.db.pragma(`${key} = ${value}`);
    }
    this.logger?.debug('Pragmas applied', {
      scope: this.scope,
      pragmas: Object.keys(this.pragmas),
    });
  }
}
