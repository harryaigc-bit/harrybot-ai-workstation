/**
 * Database Client Factory
 *
 * Creates and manages DatabaseClient instances for each scope.
 * Ensures only one client per scope exists at a time.
 */

import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import type { DatabaseScope } from '../contexts/database-scope';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import { DatabaseClient } from './database-client';

/** Factory configuration */
export interface DatabaseClientFactoryConfig {
  /** Base directory for app data (e.g., Electron app.getPath('userData')) */
  readonly userDataPath: string;
  /** Logger instance */
  readonly logger?: ILogger;
}

/** Creates and manages database clients */
export class DatabaseClientFactory {
  private readonly clients: Map<DatabaseScope, DatabaseClient> = new Map();
  private readonly config: DatabaseClientFactoryConfig;

  constructor(config: DatabaseClientFactoryConfig) {
    this.config = config;
  }

  /** Get or create a client for the given scope */
  getClient(scope: DatabaseScope): DatabaseClient {
    const existing = this.clients.get(scope);
    if (existing !== undefined) {
      return existing;
    }
    throw new HairuiboError(
      DB_ERROR_CODES.CLIENT_NOT_INITIALIZED,
      `No client initialized for scope: ${scope}`,
      { scope },
    );
  }

  /** Create and connect a client for the given scope */
  async createClient(scope: DatabaseScope, directoryPath?: string): Promise<DatabaseClient> {
    if (this.clients.has(scope)) {
      throw new HairuiboError(
        DB_ERROR_CODES.CLIENT_ALREADY_CONNECTED,
        `Client already exists for scope: ${scope}`,
        { scope },
      );
    }

    const resolvedPath = directoryPath ?? this.getDefaultDirectoryPath(scope);

    const client = new DatabaseClient({
      scope,
      directoryPath: resolvedPath,
      logger: this.config.logger,
    });

    client.connect();
    this.clients.set(scope, client);
    return client;
  }

  /** Disconnect and remove a client for the given scope */
  async removeClient(scope: DatabaseScope): Promise<void> {
    const client = this.clients.get(scope);
    if (client === undefined) {
      return;
    }
    client.dispose();
    this.clients.delete(scope);
  }

  /** Disconnect all clients */
  async disposeAll(): Promise<void> {
    for (const [scope, client] of this.clients) {
      try {
        client.dispose();
      } catch {
        this.config.logger?.error('Failed to dispose client', DB_ERROR_CODES.CLIENT_DISPOSED, {
          scope,
        });
      }
    }
    this.clients.clear();
  }

  /** Check if a client exists for the given scope */
  hasClient(scope: DatabaseScope): boolean {
    return this.clients.has(scope);
  }

  /** Get all connected scopes */
  getConnectedScopes(): DatabaseScope[] {
    return Array.from(this.clients.keys());
  }

  /** Get the default directory path for a scope */
  private getDefaultDirectoryPath(scope: DatabaseScope): string {
    const path = require('node:path') as typeof import('node:path');
    switch (scope) {
      case DATABASE_SCOPES.APP_REGISTRY:
        return path.join(this.config.userDataPath, 'registry');
      case DATABASE_SCOPES.GLOBAL:
        return path.join(this.config.userDataPath, 'data');
      case DATABASE_SCOPES.PROJECT:
        return path.join(this.config.userDataPath, 'projects');
      default:
        throw new HairuiboError(
          DB_ERROR_CODES.INVALID_QUERY_PARAMS,
          `Unknown scope: ${scope as string}`,
          { scope },
        );
    }
  }
}
