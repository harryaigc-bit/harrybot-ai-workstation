/**
 * Project-database persistence for M13 execution tasks, their recorded status transitions and the
 * generated result assets. Every status change is written together with its transition row in one
 * SQLite transaction, guarded by the task revision (compare-and-set).
 */
import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { EXECUTION_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import {
  EXECUTION_RESULT_SCHEMA,
  EXECUTION_UUID,
  assertExecutionTask,
  isExecutionStatus,
  isTerminalExecutionStatus,
  runtimeOutputKey,
} from '@hairuibo/execution-domain';
import type {
  ExecutionFailure,
  ExecutionResultAsset,
  ExecutionTask,
  ExecutionTransition,
} from '@hairuibo/execution-domain';

export interface StoredExecutionTransition extends ExecutionTransition {
  failure: ExecutionFailure | null;
}

interface TaskRow {
  task_json: string;
}
interface TransitionRow {
  seq: number;
  from_status: string | null;
  to_status: string;
  at: string;
  note: string | null;
  failure_json: string | null;
}
interface ResultRow {
  result_json: string;
}

const TERMINAL_SQL = "('COMPLETED','FAILED','CANCELLED')";

function persistence(message: string): never {
  throw new HairuiboError(EXECUTION_ERROR_CODES.EXECUTION_PERSISTENCE, message);
}
function stale(): never {
  throw new HairuiboError(EXECUTION_ERROR_CODES.EXECUTION_STALE, '生成任务已被其他操作更新。');
}
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return persistence('生成任务记录已损坏。');
  }
}

export class ExecutionRepository {
  constructor(private readonly db: Database.Database) {}

  create(task: ExecutionTask, transition: ExecutionTransition): void {
    assertExecutionTask(task);
    if (task.status !== 'CREATED' || transition.seq !== 1 || transition.to !== 'CREATED')
      persistence('新任务必须从“等待中”开始。');
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO t_execution_task (id, project_id, status, generation_segment_id, workflow_package_id,
            retry_of_task_id, created_at, updated_at, revision, task_json) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          task.id,
          task.source.projectId,
          task.status,
          task.source.generationSegmentId,
          task.source.workflowPackageId,
          task.retryOfTaskId,
          task.createdAt,
          task.updatedAt,
          task.revision,
          JSON.stringify(task),
        );
      this.insertTransition(task, transition);
    })();
  }

  /** Persist a status change and its transition record atomically; refuses lost updates. */
  transition(previous: ExecutionTask, next: ExecutionTask, transition: ExecutionTransition): void {
    assertExecutionTask(next);
    if (
      next.id !== previous.id ||
      next.revision !== previous.revision + 1 ||
      transition.from !== previous.status ||
      transition.to !== next.status ||
      next.status === previous.status
    )
      persistence('状态变更记录不一致。');
    this.db.transaction(() => {
      if (transition.seq !== this.nextSeq(previous.id)) stale();
      this.update(previous, next);
      this.insertTransition(next, transition);
    })();
  }

  /** Persist runtime progress (queue position, phase, check time) without a status change. */
  saveProgress(previous: ExecutionTask, next: ExecutionTask): void {
    assertExecutionTask(next);
    if (
      next.id !== previous.id ||
      next.status !== previous.status ||
      next.revision !== previous.revision + 1
    )
      persistence('执行进度记录不一致。');
    this.db.transaction(() => this.update(previous, next))();
  }

  get(projectId: string, taskId: string): ExecutionTask | null {
    const row = this.db
      .prepare('SELECT task_json FROM t_execution_task WHERE id=? AND project_id=?')
      .get(taskId, projectId) as TaskRow | undefined;
    return row ? this.parseTask(row, projectId) : null;
  }

  /** Newest first; reads at most `limit` rows. */
  list(projectId: string, page: { offset: number; limit: number }): ExecutionTask[] {
    const limit = Math.min(Math.max(Math.trunc(page.limit), 1), 200);
    const offset = Math.max(Math.trunc(page.offset), 0);
    return (
      this.db
        .prepare(
          `SELECT task_json FROM t_execution_task WHERE project_id=?
           ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
        )
        .all(projectId, limit, offset) as TaskRow[]
    ).map((row) => this.parseTask(row, projectId));
  }

  /** Non-terminal tasks of the project, oldest first (recovery order). */
  listActive(projectId: string): ExecutionTask[] {
    return (
      this.db
        .prepare(
          `SELECT task_json FROM t_execution_task WHERE project_id=? AND status NOT IN ${TERMINAL_SQL}
           ORDER BY created_at, id`,
        )
        .all(projectId) as TaskRow[]
    ).map((row) => this.parseTask(row, projectId));
  }

  nextSeq(taskId: string): number {
    const row = this.db
      .prepare('SELECT MAX(seq) AS seq FROM t_execution_transition WHERE task_id=?')
      .get(taskId) as { seq: number | null } | undefined;
    return (row?.seq ?? 0) + 1;
  }

  transitions(projectId: string, taskId: string): StoredExecutionTransition[] {
    return (
      this.db
        .prepare(
          `SELECT seq, from_status, to_status, at, note, failure_json FROM t_execution_transition
           WHERE task_id=? AND project_id=? ORDER BY seq`,
        )
        .all(taskId, projectId) as TransitionRow[]
    ).map((row) => {
      const to = row.to_status;
      const from = row.from_status;
      if (!isExecutionStatus(to) || (from !== null && !isExecutionStatus(from)))
        return persistence('状态变更记录已损坏。');
      return {
        seq: row.seq,
        from,
        to,
        at: row.at,
        note: row.note,
        failure:
          row.failure_json === null ? null : (parseJson(row.failure_json) as ExecutionFailure),
      };
    });
  }

  saveResult(result: ExecutionResultAsset): void {
    if (!EXECUTION_UUID.test(result.id)) persistence('结果记录无效。');
    const task = this.get(result.projectId, result.taskId);
    if (!task || isTerminalExecutionStatus(task.status)) persistence('结果所属任务不可写。');
    this.db
      .prepare(
        `INSERT INTO t_execution_result (id, project_id, task_id, asset_id, asset_version_id, output_key,
          created_at, result_json) VALUES (?,?,?,?,?,?,?,?)`,
      )
      .run(
        result.id,
        result.projectId,
        result.taskId,
        result.assetId,
        result.assetVersionId,
        runtimeOutputKey(result.runtimeOutput),
        result.createdAt,
        JSON.stringify(result),
      );
  }

  results(projectId: string, taskId: string): ExecutionResultAsset[] {
    return (
      this.db
        .prepare(
          `SELECT result_json FROM t_execution_result WHERE task_id=? AND project_id=?
           ORDER BY created_at, id`,
        )
        .all(taskId, projectId) as ResultRow[]
    ).map((row) => this.parseResult(row, projectId, taskId));
  }

  /** Whether this runtime output of the task was already collected (idempotent collection). */
  hasResultFor(taskId: string, key: string): boolean {
    return (
      this.db
        .prepare('SELECT 1 FROM t_execution_result WHERE task_id=? AND output_key=?')
        .get(taskId, key) !== undefined
    );
  }

  private update(previous: ExecutionTask, next: ExecutionTask): void {
    const changed = this.db
      .prepare(
        `UPDATE t_execution_task SET status=?, updated_at=?, revision=?, task_json=?
         WHERE id=? AND project_id=? AND revision=?`,
      )
      .run(
        next.status,
        next.updatedAt,
        next.revision,
        JSON.stringify(next),
        next.id,
        next.source.projectId,
        previous.revision,
      ).changes;
    if (changed !== 1) stale();
  }

  private insertTransition(task: ExecutionTask, transition: ExecutionTransition): void {
    this.db
      .prepare(
        `INSERT INTO t_execution_transition (id, project_id, task_id, seq, from_status, to_status, at, note,
          failure_json) VALUES (?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        randomUUID(),
        task.source.projectId,
        task.id,
        transition.seq,
        transition.from,
        transition.to,
        transition.at,
        transition.note,
        transition.to === 'FAILED' && task.failure ? JSON.stringify(task.failure) : null,
      );
  }

  private parseTask(row: TaskRow, projectId: string): ExecutionTask {
    const value = parseJson(row.task_json);
    try {
      assertExecutionTask(value);
    } catch {
      return persistence('生成任务记录已损坏。');
    }
    if (value.source.projectId !== projectId) persistence('生成任务不属于当前项目。');
    return value;
  }

  private parseResult(row: ResultRow, projectId: string, taskId: string): ExecutionResultAsset {
    const value = parseJson(row.result_json);
    if (value === null || typeof value !== 'object' || Array.isArray(value))
      return persistence('结果记录已损坏。');
    const result = value as Record<string, unknown>;
    if (
      result['schemaVersion'] !== EXECUTION_RESULT_SCHEMA ||
      result['projectId'] !== projectId ||
      result['taskId'] !== taskId
    )
      persistence('结果记录已损坏。');
    return value as ExecutionResultAsset;
  }
}
