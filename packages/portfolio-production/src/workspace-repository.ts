import type { PersistedPortfolioWorkspace } from '@hairuibo/portfolio-domain';
export type { PersistedPortfolioWorkspace } from '@hairuibo/portfolio-domain';
import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { nowIso } from '@hairuibo/database';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import {
  assertPortfolioWorkspace,
  createPortfolioWorkspace,
  type PortfolioProductionState,
} from '@hairuibo/portfolio-domain';
import { PortfolioProductionService } from './production-service';
import {
  assertWorkspaceSources,
  restorePortfolioWorkspace,
  workspaceContextKey,
  type PortfolioViewportBounds,
} from './workspace-restoration';

function invalid(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID,
    'Invalid saved portfolio workspace.',
  );
}
function row(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function decode(value: unknown, projectId: string): PersistedPortfolioWorkspace {
  if (
    !row(value) ||
    value['project_id'] !== projectId ||
    typeof value['id'] !== 'string' ||
    typeof value['workspace_json'] !== 'string' ||
    typeof value['revision'] !== 'number' ||
    !Number.isSafeInteger(value['revision']) ||
    value['revision'] < 1 ||
    typeof value['updated_at'] !== 'string'
  )
    invalid();
  let state: unknown;
  try {
    state = JSON.parse(value['workspace_json']);
  } catch {
    invalid();
  }
  assertPortfolioWorkspace(state, projectId);
  if (value['context_key'] !== workspaceContextKey(state.workId, state.actOrEpisodeId)) invalid();
  return {
    id: value['id'],
    projectId,
    revision: value['revision'],
    updatedAt: value['updated_at'],
    state,
  };
}
export class PortfolioWorkspaceRepository {
  constructor(private readonly db: Database.Database) {}
  private business(projectId: string): PortfolioProductionState {
    return new PortfolioProductionService(this.db).state(projectId);
  }
  load(
    projectId: string,
    workId: string | null = null,
    actOrEpisodeId: string | null = null,
    bounds?: PortfolioViewportBounds,
  ): PersistedPortfolioWorkspace | null {
    createPortfolioWorkspace(projectId, workId, actOrEpisodeId);
    const value: unknown = this.db
      .prepare('SELECT * FROM t_portfolio_workspace WHERE project_id=? AND context_key=?')
      .get(projectId, workspaceContextKey(workId, actOrEpisodeId));
    if (value === undefined) return null;
    const saved = decode(value, projectId);
    saved.state = restorePortfolioWorkspace(saved.state, this.business(projectId), bounds);
    return saved;
  }
  loadLatest(
    projectId: string,
    bounds?: PortfolioViewportBounds,
  ): PersistedPortfolioWorkspace | null {
    createPortfolioWorkspace(projectId);
    const value: unknown = this.db
      .prepare(
        'SELECT * FROM t_portfolio_workspace WHERE project_id=? ORDER BY updated_at DESC, rowid DESC LIMIT 1',
      )
      .get(projectId);
    if (value === undefined) return null;
    const saved = decode(value, projectId);
    saved.state = restorePortfolioWorkspace(saved.state, this.business(projectId), bounds);
    return saved;
  }
  save(
    projectId: string,
    value: unknown,
    expectedRevision: number,
    beforeCommit?: () => void,
  ): PersistedPortfolioWorkspace {
    assertPortfolioWorkspace(value, projectId);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) invalid();
    const state = globalThis.structuredClone(value);
    const key = workspaceContextKey(state.workId, state.actOrEpisodeId);
    return this.db.transaction(() => {
      beforeCommit?.();
      assertWorkspaceSources(state, this.business(projectId));
      const existing: unknown = this.db
        .prepare('SELECT * FROM t_portfolio_workspace WHERE project_id=? AND context_key=?')
        .get(projectId, key);
      const previous = existing === undefined ? null : decode(existing, projectId);
      if ((previous?.revision ?? 0) !== expectedRevision)
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
          'Workspace revision has changed.',
        );
      const id = previous?.id ?? randomUUID();
      const latest: unknown = this.db
        .prepare(
          'SELECT MAX(updated_at) AS timestamp FROM t_portfolio_workspace WHERE project_id=?',
        )
        .get(projectId);
      const lastTime =
        row(latest) && typeof latest['timestamp'] === 'string'
          ? Date.parse(latest['timestamp'])
          : 0;
      if (!Number.isFinite(lastTime)) invalid();
      const timestamp = new Date(Math.max(Date.parse(nowIso()), lastTime + 1)).toISOString();
      this.db
        .prepare(
          'INSERT INTO t_portfolio_workspace (id,project_id,context_key,revision,workspace_json,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(project_id,context_key) DO UPDATE SET revision=excluded.revision,workspace_json=excluded.workspace_json,updated_at=excluded.updated_at',
        )
        .run(id, projectId, key, expectedRevision + 1, JSON.stringify(state), timestamp);
      return {
        id,
        projectId,
        revision: expectedRevision + 1,
        updatedAt: timestamp,
        state: globalThis.structuredClone(state),
      };
    })();
  }
}
