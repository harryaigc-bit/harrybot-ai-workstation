import type Database from 'better-sqlite3';
import type { DatabaseClient } from '@hairuibo/database';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
export interface CurrentProjectContext {
  readonly projectId: string;
  readonly projectRoot: string;
  readonly projectDbPath: string;
  readonly openedAt: string;
  readonly projectFormatVersion: number;
  readonly sessionId: string;
  readonly readOnly: boolean;
}
export class ProjectSessionState {
  private _context: CurrentProjectContext | null = null;
  private _dbClient: DatabaseClient | null = null;
  get context(): CurrentProjectContext | null {
    return this._context;
  }
  get dbClient(): DatabaseClient | null {
    return this._dbClient;
  }
  getDb(): Database.Database {
    if (this._dbClient === null) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_NOT_OPEN,
        'Project session is not open. Cannot access database.',
      );
    }
    return this._dbClient.getDb();
  }
  get isOpen(): boolean {
    return this._context !== null && this._dbClient !== null;
  }
  get isReadOnly(): boolean {
    return this._context?.readOnly ?? false;
  }
  establish(context: CurrentProjectContext, dbClient: DatabaseClient): void {
    if (this._context !== null) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_ALREADY_OPEN,
        `Cannot establish session: project ${this._context.projectId} is already open. Close it first.`,
      );
    }
    this._context = context;
    this._dbClient = dbClient;
  }
  clear(): CurrentProjectContext | null {
    const previousContext = this._context;
    this._context = null;
    this._dbClient = null;
    return previousContext;
  }
  updateContext(partial: Partial<CurrentProjectContext>): void {
    if (this._context === null) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_NOT_OPEN,
        'Cannot update context: no project session is active.',
      );
    }
    this._context = { ...this._context, ...partial };
  }
}
