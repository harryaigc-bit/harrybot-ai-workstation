/**
 * Project clone/import for M13 execution history. Task, transition and result rows are rekeyed to the
 * new project; generated asset references follow the asset owner's remap. Source identities stay as
 * immutable origin history (`originProjectId`). A copied task that was still active is closed with a
 * recorded INTERRUPTED failure, so a copy never tracks the origin's runtime execution.
 */
import type Database from 'better-sqlite3';
import { remapOwnedProjectEntities } from '@hairuibo/project-core';
import type {
  ProjectCloneContributor,
  ProjectImportContributor,
  ProjectLifecycleRemap,
  ProjectRemapTable,
} from '@hairuibo/project-core';
import { EXECUTION_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { applyExecutionTransition, createExecutionFailure } from '@hairuibo/execution-domain';
import type { ExecutionResultAsset, ExecutionTask } from '@hairuibo/execution-domain';
import { ExecutionRepository } from './execution-repository';

function payload<T>(value: unknown): T {
  if (typeof value !== 'string')
    throw new HairuiboError(
      EXECUTION_ERROR_CODES.EXECUTION_PERSISTENCE,
      '生成任务生命周期数据无效。',
    );
  return JSON.parse(value) as T;
}
const mapped = (remap: ProjectLifecycleRemap, table: string, value: string): string => {
  const next = remap.id(table, value);
  return typeof next === 'string' ? next : value;
};

export class ExecutionLifecycleContributor
  implements ProjectCloneContributor, ProjectImportContributor
{
  readonly name = 'm13-execution';
  readonly remapTables: readonly ProjectRemapTable[] = [
    {
      table: 't_execution_task',
      rewrite: (row, remap) => {
        const task = payload<ExecutionTask>(row['task_json']);
        const next: ExecutionTask = {
          ...task,
          id: mapped(remap, 't_execution_task', task.id),
          retryOfTaskId:
            task.retryOfTaskId === null
              ? null
              : mapped(remap, 't_execution_task', task.retryOfTaskId),
          source: { ...task.source, projectId: remap.targetProjectId },
          outputAssetIds: task.outputAssetIds.map((id) => mapped(remap, 't_asset', id)),
          originProjectId: task.originProjectId ?? remap.sourceProjectId,
        };
        return { task_json: JSON.stringify(next) };
      },
    },
    { table: 't_execution_transition' },
    {
      table: 't_execution_result',
      references: { asset_id: 't_asset', asset_version_id: 't_asset_version' },
      rewrite: (row, remap) => {
        const result = payload<ExecutionResultAsset>(row['result_json']);
        const next: ExecutionResultAsset = {
          ...result,
          id: mapped(remap, 't_execution_result', result.id),
          taskId: mapped(remap, 't_execution_task', result.taskId),
          projectId: remap.targetProjectId,
          assetId: mapped(remap, 't_asset', result.assetId),
          assetVersionId: mapped(remap, 't_asset_version', result.assetVersionId),
          originProjectId: result.originProjectId ?? remap.sourceProjectId,
        };
        return { result_json: JSON.stringify(next) };
      },
    },
  ];

  contributeClone(
    sourceProjectId: string,
    _sourceRoot: string,
    _targetProjectId: string,
    _targetRoot: string,
    db: Database.Database,
  ): void {
    new ExecutionRepository(db).list(sourceProjectId, { offset: 0, limit: 1 });
  }

  remapProjectReferences(
    _source: string,
    target: string,
    db: Database.Database,
    remap?: ProjectLifecycleRemap,
  ): void {
    if (!remap)
      throw new HairuiboError(
        EXECUTION_ERROR_CODES.EXECUTION_PERSISTENCE,
        '缺少项目生命周期重映射。',
      );
    remapOwnedProjectEntities(db, remap, this.remapTables);
    closeCopiedActiveTasks(db, target);
  }

  contributeImport(
    source: string,
    target: string,
    _root: string,
    db: Database.Database,
    remap?: ProjectLifecycleRemap,
  ): void {
    this.remapProjectReferences(source, target, db, remap);
  }

  validateClone(projectId: string, _root: string, db: Database.Database): boolean {
    const repository = new ExecutionRepository(db);
    for (const task of repository.list(projectId, { offset: 0, limit: 200 }))
      repository.results(projectId, task.id);
    return (
      repository.listActive(projectId).length === 0 &&
      db.prepare('PRAGMA foreign_key_check').all().length === 0
    );
  }

  validateImport(projectId: string, root: string, db: Database.Database): boolean {
    return this.validateClone(projectId, root, db);
  }
}

/** Close every non-terminal copied task with a recorded INTERRUPTED failure. */
export function closeCopiedActiveTasks(
  db: Database.Database,
  projectId: string,
  now: () => string = () => new Date().toISOString(),
): number {
  const repository = new ExecutionRepository(db);
  const active = repository.listActive(projectId);
  for (const task of active) {
    const at = now();
    const failure = createExecutionFailure({
      code: 'INTERRUPTED',
      stage: task.status,
      attempt: task.attempt,
      occurredAt: at,
      detail: '项目副本不继续跟踪来源项目中的执行。',
    });
    const next = applyExecutionTransition(task, 'FAILED', at, repository.nextSeq(task.id), {
      failure,
      note: '项目复制或导入后关闭',
    });
    repository.transition(task, next.task, next.transition);
  }
  return active.length;
}
