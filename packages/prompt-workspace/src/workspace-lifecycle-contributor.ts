import type Database from 'better-sqlite3';
import {
  remapOwnedProjectEntities,
  type ProjectCloneContributor,
  type ProjectImportContributor,
  type ProjectLifecycleRemap,
  type ProjectRemapTable,
} from '@hairuibo/project-core';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { PromptWorkspaceRepository } from './workspace-repository';
import { rebindCopiedWorkspace } from './lifecycle-state';

export class PromptWorkspaceLifecycleContributor
  implements ProjectCloneContributor, ProjectImportContributor
{
  readonly name = 'm09-prompt-workspace';
  readonly remapTables: readonly ProjectRemapTable[] = [
    {
      table: 't_prompt_workspace',
      rewrite: (row, remap) => {
        if (typeof row['workspace_json'] !== 'string')
          throw new HairuiboError(
            PROMPT_ERROR_CODES.PROMPT_PERSISTENCE_INVALID,
            'Workspace lifecycle payload is invalid.',
          );
        const state = rebindCopiedWorkspace(JSON.parse(row['workspace_json']) as unknown, remap);
        return { workspace_json: JSON.stringify(state) };
      },
    },
  ];

  async contributeClone(
    sourceProjectId: string,
    _sourceRoot: string,
    _targetProjectId: string,
    _targetRoot: string,
    targetDb: Database.Database,
  ): Promise<void> {
    await new PromptWorkspaceRepository(targetDb).load(sourceProjectId);
  }
  remapProjectReferences(
    _sourceProjectId: string,
    _targetProjectId: string,
    targetDb: Database.Database,
    remap?: ProjectLifecycleRemap,
  ): void {
    if (!remap)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_PERSISTENCE_INVALID,
        'Project lifecycle remap is required.',
      );
    remapOwnedProjectEntities(targetDb, remap, this.remapTables);
  }
  async contributeImport(
    originalProjectId: string,
    newProjectId: string,
    _root: string,
    db: Database.Database,
    remap?: ProjectLifecycleRemap,
  ): Promise<void> {
    await new PromptWorkspaceRepository(db).load(originalProjectId);
    this.remapProjectReferences(originalProjectId, newProjectId, db, remap);
  }
  async validateClone(projectId: string, _root: string, db: Database.Database): Promise<boolean> {
    await new PromptWorkspaceRepository(db).load(projectId);
    return db.prepare('PRAGMA foreign_key_check').all().length === 0;
  }
  async validateImport(projectId: string, root: string, db: Database.Database): Promise<boolean> {
    return this.validateClone(projectId, root, db);
  }
}
