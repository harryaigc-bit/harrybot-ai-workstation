import type { PersistedPortfolioDraft } from '@hairuibo/portfolio-domain';
export type { PersistedPortfolioDraft } from '@hairuibo/portfolio-domain';
import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { nowIso } from '@hairuibo/database';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import {
  assertPortfolioEditDraft,
  createEmptyPortfolioProduction,
} from '@hairuibo/portfolio-domain';
import { PortfolioProductionService } from './production-service';

function invalid(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID,
    'Invalid portfolio business draft.',
  );
}
export class PortfolioDraftRepository {
  constructor(private readonly db: Database.Database) {}
  load(projectId: string, segmentId: string): PersistedPortfolioDraft | null {
    createEmptyPortfolioProduction(projectId);
    createEmptyPortfolioProduction(segmentId);
    const value: unknown = this.db
      .prepare('SELECT * FROM t_portfolio_draft WHERE project_id=? AND segment_id=?')
      .get(projectId, segmentId);
    if (value === undefined) return null;
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
    const row = value as Record<string, unknown>;
    if (
      typeof row['id'] !== 'string' ||
      row['project_id'] !== projectId ||
      typeof row['draft_json'] !== 'string' ||
      typeof row['revision'] !== 'number' ||
      !Number.isSafeInteger(row['revision']) ||
      row['revision'] < 1 ||
      typeof row['updated_at'] !== 'string'
    )
      invalid();
    let state: unknown;
    try {
      state = JSON.parse(row['draft_json']);
    } catch {
      invalid();
    }
    assertPortfolioEditDraft(state, projectId);
    if (state.segmentId !== segmentId) invalid();
    return {
      id: row['id'],
      projectId,
      revision: row['revision'],
      updatedAt: row['updated_at'],
      state,
    };
  }
  save(
    projectId: string,
    value: unknown,
    expectedRevision: number,
    beforeCommit?: () => void,
  ): PersistedPortfolioDraft {
    assertPortfolioEditDraft(value, projectId);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) invalid();
    const state = globalThis.structuredClone(value);
    return this.db.transaction(() => {
      beforeCommit?.();
      const business = new PortfolioProductionService(this.db).state(projectId);
      const part = business.segments.find(
        (item) => item.id === state.segmentId && item.state === 'ACTIVE',
      );
      if (
        !part ||
        part.workId !== state.workId ||
        part.actOrEpisodeId !== state.actOrEpisodeId ||
        (state.nodeId && state.nodeId !== part.startNodeId && state.nodeId !== part.endNodeId)
      )
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
          'Draft differs from its live segment boundary.',
        );
      const previous = this.load(projectId, state.segmentId);
      if ((previous?.revision ?? 0) !== expectedRevision)
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
          'Draft revision has changed.',
        );
      const id = previous?.id ?? randomUUID();
      const timestamp = nowIso();
      this.db
        .prepare(
          'INSERT INTO t_portfolio_draft (id,project_id,segment_id,revision,draft_json,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(project_id,segment_id) DO UPDATE SET revision=excluded.revision,draft_json=excluded.draft_json,updated_at=excluded.updated_at',
        )
        .run(
          id,
          projectId,
          state.segmentId,
          expectedRevision + 1,
          JSON.stringify(state),
          timestamp,
        );
      return {
        id,
        projectId,
        revision: expectedRevision + 1,
        updatedAt: timestamp,
        state: globalThis.structuredClone(state),
      };
    })();
  }
  clear(
    projectId: string,
    segmentId: string,
    expectedRevision: number,
    beforeCommit?: () => void,
  ): void {
    this.db.transaction(() => {
      beforeCommit?.();
      const previous = this.load(projectId, segmentId);
      if ((previous?.revision ?? 0) !== expectedRevision)
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
          'Draft revision has changed.',
        );
      this.db
        .prepare('DELETE FROM t_portfolio_draft WHERE project_id=? AND segment_id=?')
        .run(projectId, segmentId);
    })();
  }
}
