import type { DatabaseScope } from './database-scope';
export interface DatabaseConfig {
  readonly scope: DatabaseScope;
  readonly directoryPath: string;
  readonly pragmas?: Record<string, string>;
}
export const DEFAULT_PRAGMAS: Record<string, string> = {
  foreign_keys: 'ON',
  journal_mode: 'WAL',
  synchronous: 'NORMAL',
  temp_store: 'MEMORY',
  cache_size: '-65536',
  mmap_size: '268435456',
  busy_timeout: '5000',
} as const;
export const CONNECTION_STATES = {
  DISCONNECTED: 'disconnected',
  CONNECTING: 'connecting',
  CONNECTED: 'connected',
  DISCONNECTING: 'disconnecting',
  ERROR: 'error',
} as const;
export type ConnectionState = (typeof CONNECTION_STATES)[keyof typeof CONNECTION_STATES];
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
  getState(): ConnectionState {
    return this.state;
  }
  setState(newState: ConnectionState): void {
    this.state = newState;
  }
  isConnected(): boolean {
    return this.state === CONNECTION_STATES.CONNECTED;
  }
  isTransitioning(): boolean {
    return (
      this.state === CONNECTION_STATES.CONNECTING || this.state === CONNECTION_STATES.DISCONNECTING
    );
  }
}
