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
  guard?: () => void;
  onChange?: (task: ExecutionTask) => void;
  onError?: (error: unknown) => void;
  timeoutMs?: number;
  unknownLimit?: number;
}
export interface ExecutionTaskDetail {
  task: ExecutionTask;
  transitions: StoredExecutionTransition[];
  results: ExecutionResultAsset[];
}
