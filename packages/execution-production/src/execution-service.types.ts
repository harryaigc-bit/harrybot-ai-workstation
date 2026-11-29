import type Database from 'better-sqlite3';
import type {
  ExecutionResultAsset,
  ExecutionTask,
  RuntimeAdapter,
} from '@hairuibo/execution-domain';
import type { StoredExecutionTransition } from './execution-repository';
import type { ExecutionResultCollector } from './execution-polling';

export interface ExecutionServiceOptions {
  db: Database.Database;
  runtime: RuntimeAdapter;
  collector: ExecutionResultCollector;
  now?: () => string;
  newId?: () => string;
  /** Throws when the project session that owns `db` is no longer current. */
  guard?: () => void;
  onChange?: (task: ExecutionTask) => void;
  /** Background step errors that could not be recorded on a task (session closed, storage). */
  onError?: (error: unknown) => void;
  /** RUNNING longer than this fails with EXECUTION_TIMEOUT (default 3 hours). */
  timeoutMs?: number;
  /** Consecutive UNKNOWN runtime reports before the task fails (default 3). */
  unknownLimit?: number;
}

export interface ExecutionTaskDetail {
  task: ExecutionTask;
  transitions: StoredExecutionTransition[];
  results: ExecutionResultAsset[];
}
