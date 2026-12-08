import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { assertPromptSourceId } from '@hairuibo/prompt-domain';
import { nowIso } from '@hairuibo/database';
import type { PersistedPromptWorkspace, PromptWorkspaceState } from './workspace-state';
import {
  assertWorkspaceStateShape,
  validateWorkspaceState,
  type WorkspaceValidationOptions,
} from './state-validation';
function invalid(): never {
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_PERSISTENCE_INVALID,
    'Invalid Prompt Workspace row or database operation.',
  );
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
const workspaceCache = new WeakMap<Database.Database, Map<string, PersistedPromptWorkspace>>();
function getCachedWorkspace(db: Database.Database, projectId: string): PersistedPromptWorkspace | undefined {
  return workspaceCache.get(db)?.get(projectId);
}
function setCachedWorkspace(db: Database.Database, projectId: string, value: PersistedPromptWorkspace | null): void {
  let map = workspaceCache.get(db);
  if (value === null) {
    map?.delete(projectId);
    return;
  }
  if (!map) {
    map = new Map();
    workspaceCache.set(db, map);
  }
  map.set(projectId, value);
}

export class PromptWorkspaceRepository {
  constructor(private readonly db: Database.Database) {}
  readRevision(projectId: string): number {
    assertPromptSourceId(projectId, 'projectId');
    const row: unknown = this.db
      .prepare('SELECT revision FROM t_prompt_workspace WHERE project_id=?')
      .get(projectId);
    if (row === undefined) return 0;
    if (
      !record(row) ||
      typeof row['revision'] !== 'number' ||
      !Number.isSafeInteger(row['revision']) ||
      row['revision'] < 1
    )
      invalid();
    return row['revision'];
  }
  private decode(value: unknown, projectId: string): PersistedPromptWorkspace {
    if (
      !record(value) ||
      typeof value['id'] !== 'string' ||
      value['project_id'] !== projectId ||
      typeof value['revision'] !== 'number' ||
      typeof value['created_at'] !== 'string' ||
      typeof value['updated_at'] !== 'string' ||
      typeof value['workspace_json'] !== 'string'
    )
      invalid();
    let state: unknown;
    try {
      state = JSON.parse(value['workspace_json']);
    } catch {
      return invalid();
    }
    assertWorkspaceStateShape(state, projectId);
    if (
      value['workspace_schema'] !== state.schemaVersion ||
      value['creative_profile'] !== (state.configuration.creativeProfile ?? null)
    )
      invalid();
    return {
      id: value['id'],
      projectId,
      revision: value['revision'],
      createdAt: value['created_at'],
      updatedAt: value['updated_at'],
      state,
    };
  }
  async loadReadOnly(projectId: string): Promise<PersistedPromptWorkspace | null> {
    const rev = this.readRevision(projectId);
    if (rev === 0) {
      setCachedWorkspace(this.db, projectId, null);
      return null;
    }
    const cached = getCachedWorkspace(this.db, projectId);
    if (cached && cached.revision === rev) return cached;
    const row: unknown = this.db
      .prepare('SELECT * FROM t_prompt_workspace WHERE project_id=?')
      .get(projectId);
    if (row === undefined) {
      setCachedWorkspace(this.db, projectId, null);
      return null;
    }
    const result = this.decode(row, projectId);
    try {
      await validateWorkspaceState(result.state);
    } catch (error) {
      if (error instanceof HairuiboError) throw error;
      invalid();
    }
    setCachedWorkspace(this.db, projectId, result);
    return result;
  }
  async load(projectId: string): Promise<PersistedPromptWorkspace | null> {
    const result = await this.loadReadOnly(projectId);
    return result ? globalThis.structuredClone(result) : null;
  }
  async save(
    projectId: string,
    value: unknown,
    expectedRevision: number,
    beforeCommit?: () => void,
    options: WorkspaceValidationOptions = {},
  ): Promise<PersistedPromptWorkspace> {
    assertPromptSourceId(projectId, 'projectId');
    assertWorkspaceStateShape(value, projectId);
    const state: PromptWorkspaceState = globalThis.structuredClone(value);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) invalid();
    const previous = await this.loadReadOnly(projectId);
    if (state.originProjectId !== previous?.state.originProjectId ||
        JSON.stringify(state.previousProjectIds ?? []) !== JSON.stringify(previous?.state.previousProjectIds ?? []))
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
        'Clone provenance cannot be created or changed by workspace save.',
      );
    if ((previous?.revision ?? 0) !== expectedRevision)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_STALE_SESSION,
        'Workspace revision changed before save.',
      );
    try {
      await validateWorkspaceState(state, previous?.state, options);
    } catch (error) {
      if (error instanceof HairuiboError) throw error;
      invalid();
    }
    const json = JSON.stringify(state);
    if (json.length > 64 * 1024 * 1024) invalid();
    const timestamp = nowIso();
    const id = previous?.id ?? randomUUID();
    this.db.transaction(() => {
      beforeCommit?.();
      const actual = this.db
        .prepare('SELECT revision FROM t_prompt_workspace WHERE project_id=?')
        .get(projectId);
      if ((record(actual) ? actual['revision'] : 0) !== expectedRevision)
        throw new HairuiboError(
          PROMPT_ERROR_CODES.PROMPT_STALE_SESSION,
          'Workspace revision changed during save.',
        );
      if (previous)
        this.db
          .prepare(
            'UPDATE t_prompt_workspace SET creative_profile=?, revision=revision+1, workspace_schema=?, workspace_json=?, updated_at=? WHERE project_id=? AND revision=?',
          )
          .run(
            state.configuration.creativeProfile ?? null,
            state.schemaVersion,
            json,
            timestamp,
            projectId,
            expectedRevision,
          );
      else
        this.db
          .prepare(
            'INSERT INTO t_prompt_workspace (id, project_id, creative_profile, revision, workspace_schema, workspace_json, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?)',
          )
          .run(
            id,
            projectId,
            state.configuration.creativeProfile ?? null,
            state.schemaVersion,
            json,
            timestamp,
            timestamp,
          );
    })();
    const persisted: PersistedPromptWorkspace = {
      id,
      projectId,
      revision: expectedRevision + 1,
      createdAt: previous?.createdAt ?? timestamp,
      updatedAt: timestamp,
      state,
    };
    setCachedWorkspace(this.db, projectId, persisted);
    return globalThis.structuredClone(persisted);
  }
  async delete(projectId: string, expectedRevision: number): Promise<void> {
    const previous = await this.loadReadOnly(projectId);
    if (!previous || previous.revision !== expectedRevision)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_STALE_SESSION,
        'Workspace revision changed before delete.',
      );
    this.db
      .prepare('DELETE FROM t_prompt_workspace WHERE project_id=? AND revision=?')
      .run(projectId, expectedRevision);
    setCachedWorkspace(this.db, projectId, null);
  }
}
