import type Database from 'better-sqlite3';
import { remapOwnedProjectEntities } from '@hairuibo/project-core';
import type {
  ProjectCloneContributor,
  ProjectImportContributor,
  ProjectLifecycleRemap,
  ProjectRemapTable,
} from '@hairuibo/project-core';
import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type { WorkflowTemplate, WorkflowExportRecord } from '@hairuibo/workflow-domain';
import { WorkflowRepository } from './workflow-repository';
function payload<T>(value: unknown): T {
  if (typeof value !== 'string')
    throw new WorkflowContractError('WORKFLOW_PERSISTENCE', '工作流生命周期数据无效。');
  return JSON.parse(value) as T;
}
export class WorkflowLifecycleContributor
  implements ProjectCloneContributor, ProjectImportContributor
{
  readonly name = 'm11-workflow';
  readonly remapTables: readonly ProjectRemapTable[] = [
    { table: 't_workflow_template' },
    {
      table: 't_workflow_template_revision',
      references: { template_id: 't_workflow_template' },
      rewrite: (row, remap) => {
        const template = payload<WorkflowTemplate>(row['content_json']);
        return {
          content_json: JSON.stringify({
            ...template,
            id: remap.id('t_workflow_template', template.id),
            projectId: remap.targetProjectId,
          }),
        };
      },
    },
    {
      table: 't_workflow_export_record',
      rewrite: (row, remap) => {
        const record = payload<WorkflowExportRecord>(row['record_json']);
        // Archive identities/checksums and external locations are immutable origin history.
        // Clone/import ownership never grants authority to open the origin's output path.
        return {
          record_json: JSON.stringify({
            ...record,
            id: remap.id('t_workflow_export_record', record.id),
            projectId: remap.targetProjectId,
            originProjectId: record.originProjectId ?? remap.sourceProjectId,
            locationAuthority: 'HISTORICAL_ORIGIN',
          }),
        };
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
    new WorkflowRepository(db).listTemplates(sourceProjectId);
    new WorkflowRepository(db).listRecords(sourceProjectId);
  }
  remapProjectReferences(
    _source: string,
    _target: string,
    db: Database.Database,
    remap?: ProjectLifecycleRemap,
  ): void {
    if (!remap) throw new WorkflowContractError('WORKFLOW_PERSISTENCE', '缺少项目生命周期重映射。');
    remapOwnedProjectEntities(db, remap, this.remapTables);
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
    new WorkflowRepository(db).listTemplates(projectId);
    new WorkflowRepository(db).listRecords(projectId);
    return db.prepare('PRAGMA foreign_key_check').all().length === 0;
  }
  validateImport(projectId: string, root: string, db: Database.Database): boolean {
    return this.validateClone(projectId, root, db);
  }
}
