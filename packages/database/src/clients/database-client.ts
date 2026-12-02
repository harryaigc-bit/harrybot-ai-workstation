/**
 * Database Client - Wraps better-sqlite3 with connection management.
 *
 * Uses better-sqlite3 directly for Electron compatibility.
 * Prisma schemas are used for type generation and documentation only.
 * Runtime migrations use raw SQL, not Prisma CLI.
 */

import Database from 'better-sqlite3';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import type { DatabaseScope } from '../contexts/database-scope';
import { getDatabaseFileName } from '../contexts/database-scope';
import { DEFAULT_PRAGMAS } from '../contexts/database-context';

/** Options for creating a database client */
export interface DatabaseClientOptions {
  /** Open an existing database with SQLite write protection. */
  readonly readonly?: boolean;
  /** The scope of this database */
  readonly scope: DatabaseScope;
  /** Absolute path to the directory containing the database file */
  readonly directoryPath: string;
  /** Custom pragmas (merged with defaults) */
  readonly pragmas?: Record<string, string>;
  /** Logger instance */
  readonly logger?: ILogger;
}

/** Manages a single better-sqlite3 connection */
/** `NODE_MODULE_VERSION n … requires NODE_MODULE_VERSION m` and the other ways a wrong-ABI addon refuses to load. */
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

  /** Get the database file path */
  getFilePath(): string {
    const path = require('node:path') as typeof import('node:path');
    return path.join(this.directoryPath, getDatabaseFileName(this.scope));
  }

  /** Get the database scope */
  getScope(): DatabaseScope {
    return this.scope;
  }

  /** Check if the client is connected */
  isConnected(): boolean {
    return this.db !== null && !this.disposed;
  }

  /** Connect to the database */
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

    // Ensure directory exists
    if (!this.readonly && !fs.existsSync(this.directoryPath)) {
      fs.mkdirSync(this.directoryPath, { recursive: true });
    }

    const filePath = this.getFilePath();
    this.logger?.debug('Connecting to database', { scope: this.scope, path: filePath });

    try {
      this.db = new Database(filePath, { readonly: this.readonly, fileMustExist: this.readonly });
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
        // Not a problem of this database file: the native addon itself cannot be loaded by this runtime.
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

  /** Disconnect from the database */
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

  /** Dispose the client permanently */
  dispose(): void {
    this.disconnect();
    this.disposed = true;
  }

  /** Get the raw database instance (for repository use) */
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

  /** Execute a function within a transaction */
  transaction<T>(fn: () => T): T {
    const db = this.getDb();
    return db.transaction(fn)();
  }

  /** Apply configured pragmas */
  private applyPragmas(): void {
    if (this.db === null) return;
    for (const [key, value] of Object.entries(this.pragmas)) {
      if (!/^[a-z_][a-z0-9_]*$/iu.test(key) || !/^(?:-?[0-9]+|[a-z_]+)$/iu.test(value)) {
        throw new Error('Invalid SQLite pragma setting');
      }
      // Setting journal mode can write even before any application SQL executes.
      if (this.readonly && key === 'journal_mode') continue;
      this.db.pragma(`${key} = ${value}`);
    }
    this.logger?.debug('Pragmas applied', {
      scope: this.scope,
      pragmas: Object.keys(this.pragmas),
    });
  }
}
