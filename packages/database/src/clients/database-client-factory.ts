import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import type { DatabaseScope } from '../contexts/database-scope';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import { DatabaseClient } from './database-client';
export interface DatabaseClientFactoryConfig {
  readonly userDataPath: string;
  readonly logger?: ILogger;
}
export class DatabaseClientFactory {
  private readonly clients: Map<DatabaseScope, DatabaseClient> = new Map();
  private readonly config: DatabaseClientFactoryConfig;
  constructor(config: DatabaseClientFactoryConfig) {
    this.config = config;
  }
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
  async removeClient(scope: DatabaseScope): Promise<void> {
    const client = this.clients.get(scope);
    if (client === undefined) {
      return;
    }
    client.dispose();
    this.clients.delete(scope);
  }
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
  hasClient(scope: DatabaseScope): boolean {
    return this.clients.has(scope);
  }
  getConnectedScopes(): DatabaseScope[] {
    return Array.from(this.clients.keys());
  }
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
