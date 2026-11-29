/**
 * Database Context
 *
 * Represents a connected database instance with its scope, path, and client.
 */

import type { DatabaseScope } from './database-scope';

/** Configuration for a database connection */
export interface DatabaseConfig {
  /** The scope of this database */
  readonly scope: DatabaseScope;
  /** Absolute path to the directory containing the database file */
  readonly directoryPath: string;
  /** SQLite pragmas to apply on connection */
  readonly pragmas?: Record<string, string>;
}

/** Default SQLite pragmas for all databases */
export const DEFAULT_PRAGMAS: Record<string, string> = {
  foreign_keys: 'ON',
  journal_mode: 'WAL',
  busy_timeout: '5000',
} as const;

/** State of a database connection */
export const CONNECTION_STATES = {
  DISCONNECTED: 'disconnected',
  CONNECTING: 'connecting',
  CONNECTED: 'connected',
  DISCONNECTING: 'disconnecting',
  ERROR: 'error',
} as const;

/** Connection state type */
export type ConnectionState = (typeof CONNECTION_STATES)[keyof typeof CONNECTION_STATES];

/** Database context holding connection state and metadata */
export class DatabaseContext {
  public readonly scope: DatabaseScope;
  public readonly directoryPath: string;
  public readonly pragmas: Record<string, string>;
  private state: ConnectionState = CONNECTION_STATES.DISCONNECTED;

  constructor(config: DatabaseConfig) {
    this.scope = config.scope;
    this.directoryPath = config.directoryPath;
    this.pragmas = { ...DEFAULT_PRAGMAS, ...config.pragmas };
  }

  /** Get current connection state */
  getState(): ConnectionState {
    return this.state;
  }

  /** Transition to a new state */
  setState(newState: ConnectionState): void {
    this.state = newState;
  }

  /** Check if the database is connected */
  isConnected(): boolean {
    return this.state === CONNECTION_STATES.CONNECTED;
  }

  /** Check if the database is in a transitional state */
  isTransitioning(): boolean {
    return (
      this.state === CONNECTION_STATES.CONNECTING || this.state === CONNECTION_STATES.DISCONNECTING
    );
  }
}
