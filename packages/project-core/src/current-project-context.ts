/**
 * Current Project Context
 *
 * Represents the active project session in the application.
 * V1: One active project session per desktop window.
 *
 * All M04+ services (Asset, Character, Story, Script, Prompt, Shot, Workflow, Generation)
 * should access project-scoped data through this context:
 * - projectId
 * - projectRoot
 * - scoped DB (via DatabaseClient)
 *
 * Context MUST NOT store API secrets.
 */

import type Database from 'better-sqlite3';
import type { DatabaseClient } from '@hairuibo/database';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';

// ---- Context Interface ----

/** The active project session context */
export interface CurrentProjectContext {
  /** Project UUID (immutable) */
  readonly projectId: string;
  /** Absolute path to the project root directory */
  readonly projectRoot: string;
  /** Absolute path to the project.db file */
  readonly projectDbPath: string;
  /** ISO 8601 timestamp when the project was opened */
  readonly openedAt: string;
  /** Project format version from project.db */
  readonly projectFormatVersion: number;
  /** Unique session identifier (for logging/lock correlation) */
  readonly sessionId: string;
  /** Whether the project is opened in read-only mode */
  readonly readOnly: boolean;
}

// ---- Session State ----

/** Internal session state managed by ProjectSessionService */
export class ProjectSessionState {
  private _context: CurrentProjectContext | null = null;
  private _dbClient: DatabaseClient | null = null;

  /** Get current context (null if no project is open) */
  get context(): CurrentProjectContext | null {
    return this._context;
  }

  /** Get current DB client (null if no project is open) */
  get dbClient(): DatabaseClient | null {
    return this._dbClient;
  }

  /** Get the raw database instance (throws if not open) */
  getDb(): Database.Database {
    if (this._dbClient === null) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_NOT_OPEN,
        'Project session is not open. Cannot access database.',
      );
    }
    return this._dbClient.getDb();
  }

  /** Check if a project session is currently active */
  get isOpen(): boolean {
    return this._context !== null && this._dbClient !== null;
  }

  /** Check if the session is read-only */
  get isReadOnly(): boolean {
    return this._context?.readOnly ?? false;
  }

  /** Establish a new project session */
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

  /** Clear the current session state (does NOT dispose DB client) */
  clear(): CurrentProjectContext | null {
    const previousContext = this._context;
    this._context = null;
    this._dbClient = null;
    return previousContext;
  }

  /** Update the context (e.g., after rename changes projectFormatVersion) */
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
