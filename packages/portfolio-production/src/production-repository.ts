import type { PersistedPortfolioProduction } from '@hairuibo/portfolio-domain';
export type { PersistedPortfolioProduction } from '@hairuibo/portfolio-domain';
import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { nowIso } from '@hairuibo/database';
import { HairuiboError, PORTFOLIO_ERROR_CODES, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import { StoryService } from '@hairuibo/story-engine';
import {
  assertPortfolioHistory,
  type PortfolioRemoveSegmentStitch,
  type PortfolioRestoreSceneSnapshot,
} from './production-history';
import { WorkCharacterSnapshotRepository } from './character-snapshot-repository';
import { PortfolioDirectorRevisionRepository } from './director-revision-repository';
import { assertGenerationBindings } from './generation-binding-validation';
import {
  assertPortfolioProductionState,
  type PortfolioProductionState,
} from '@hairuibo/portfolio-domain';
export type PortfolioPreparedCommit = (beforeCommit?: () => void) => PersistedPortfolioProduction;
export interface PortfolioSaveOptions {
  readonly discardHistory?: boolean;
  readonly relocatePromptResult?: { resultId: string; versionIds: readonly string[] };
  readonly removeSegmentStitch?: PortfolioRemoveSegmentStitch;
  readonly restoreSceneSnapshot?: PortfolioRestoreSceneSnapshot;
}
function persistence(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID,
    'Portfolio persistence could not be completed.',
  );
}
function stale(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
    'Portfolio revision has changed.',
  );
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
const portfolioCache = new WeakMap<Database.Database, Map<string, PersistedPortfolioProduction>>();
function getCachedPortfolio(db: Database.Database, projectId: string): PersistedPortfolioProduction | undefined {
  return portfolioCache.get(db)?.get(projectId);
}
function setCachedPortfolio(db: Database.Database, projectId: string, value: PersistedPortfolioProduction | null): void {
  let map = portfolioCache.get(db);
  if (value === null) {
    map?.delete(projectId);
    return;
  }
  if (!map) {
    map = new Map();
    portfolioCache.set(db, map);
  }
  map.set(projectId, value);
}

export class PortfolioProductionRepository {
  constructor(private readonly db: Database.Database) {}

  loadReadOnly(projectId: string): PersistedPortfolioProduction | null {
    const revRow: unknown = this.db
      .prepare('SELECT revision FROM t_portfolio_production WHERE project_id=?')
      .get(projectId);
    if (revRow === undefined) {
      setCachedPortfolio(this.db, projectId, null);
      return null;
    }
    const cached = getCachedPortfolio(this.db, projectId);
    if (record(revRow) && typeof revRow['revision'] === 'number' && cached && cached.revision === revRow['revision']) {
      return cached;
    }
    const row: unknown = this.db
      .prepare('SELECT * FROM t_portfolio_production WHERE project_id=?')
      .get(projectId);
    if (row === undefined) {
      setCachedPortfolio(this.db, projectId, null);
      return null;
    }
    if (
      !record(row) ||
      typeof row['id'] !== 'string' ||
      row['project_id'] !== projectId ||
      typeof row['revision'] !== 'number' ||
      !Number.isSafeInteger(row['revision']) ||
      row['revision'] < 1 ||
      typeof row['created_at'] !== 'string' ||
      typeof row['updated_at'] !== 'string' ||
      typeof row['production_json'] !== 'string'
    )
      persistence();
    let state: unknown;
    try {
      state = JSON.parse(row['production_json']);
    } catch {
      persistence();
    }
    assertPortfolioProductionState(state, projectId);
    if (row['production_schema'] !== state.schemaVersion) persistence();
    const persisted: PersistedPortfolioProduction = {
      id: row['id'],
      projectId,
      revision: row['revision'],
      createdAt: row['created_at'],
      updatedAt: row['updated_at'],
      state,
    };
    setCachedPortfolio(this.db, projectId, persisted);
    return persisted;
  }

  load(projectId: string): PersistedPortfolioProduction | null {
    const persisted = this.loadReadOnly(projectId);
    return persisted ? globalThis.structuredClone(persisted) : null;
  }
  private assertSourceParents(state: PortfolioProductionState): void {
    assertGenerationBindings(this.db, state);
    const directors = new PortfolioDirectorRevisionRepository(this.db);
    for (const shot of state.shots) {
      if (!shot.directorRevisionId) continue;
      const artifact = directors.get(state.projectId, shot.segmentId, shot.directorRevisionId);
      if (
        !artifact ||
        artifact.workId !== shot.workId ||
        artifact.actOrEpisodeId !== shot.actOrEpisodeId ||
        artifact.fingerprint !== shot.provenance.sourceRevision ||
        !artifact.director.planning.directorIR.scenes.some((scene) =>
          scene.shots.some((source) => source.id === shot.coreShotId),
        )
      )
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
          'Shot Director revision differs from its scoped immutable source.',
        );
    }
    const snapshots = new WorkCharacterSnapshotRepository(this.db);
    for (const binding of state.characterBindings) {
      if (
        binding.workCharacterSnapshotId &&
        !snapshots.get(
          state.projectId,
          binding.workId,
          binding.characterId,
          binding.workCharacterSnapshotId,
        )
      )
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
          'Character snapshot differs from its scoped association.',
        );
    }
    const stories = new StoryService(this.db);
    for (const work of state.works) {
      try {
        stories.getStory(work.id, state.projectId);
      } catch {
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_OWNERSHIP_MISMATCH,
          'Work has no matching scoped canonical Story.',
        );
      }
    }
    for (const division of state.divisions) {
      if (division.detachedAt !== undefined) continue;
      try {
        let actId = division.id;
        if (division.kind === 'SCENE') {
          const scene = stories.getScene(division.id, state.projectId);
          actId = stories.getSequence(scene.sequenceId, state.projectId).actId;
          if (actId !== division.parentActId)
            throw new HairuiboError(
              PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
              'Scene differs from its canonical Act.',
            );
        }
        if (stories.getAct(actId, state.projectId).storyId !== division.workId)
          throw new HairuiboError(
            PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
            'Division differs from its canonical Story parent.',
          );
      } catch (error) {
        if (
          error instanceof HairuiboError &&
          error.code === PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT
        )
          throw error;
        if (error instanceof HairuiboError && (error.code === STORY_ERROR_CODES.STORY_ACT_NOT_FOUND ||
          error.code === STORY_ERROR_CODES.STORY_SCENE_NOT_FOUND ||
          error.code === STORY_ERROR_CODES.STORY_SEQUENCE_NOT_FOUND))
          continue;
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_OWNERSHIP_MISMATCH,
          'Division has no matching scoped canonical Act.',
        );
      }
    }
  }
  prepareSave(
    projectId: string,
    value: unknown,
    expectedRevision: number,
    options: PortfolioSaveOptions = {},
  ): PortfolioPreparedCommit {
    assertPortfolioProductionState(value, projectId);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) persistence();
    const state = globalThis.structuredClone(value);
    this.assertSourceParents(state);
    const previous = this.loadReadOnly(projectId);
    if ((previous?.revision ?? 0) !== expectedRevision) stale();
    if (previous && options.discardHistory !== true)
      assertPortfolioHistory(
        previous.state,
        state,
        options.relocatePromptResult,
        options.removeSegmentStitch,
        options.restoreSceneSnapshot,
      );
    const encoded = JSON.stringify(state);
    if (encoded.length > 64 * 1024 * 1024) persistence();
    const timestamp = nowIso();
    const result: PersistedPortfolioProduction = {
      id: previous?.id ?? randomUUID(),
      projectId,
      revision: expectedRevision + 1,
      createdAt: previous?.createdAt ?? timestamp,
      updatedAt: timestamp,
      state,
    };
    return (beforeCommit) => {
      this.db.transaction(() => {
        beforeCommit?.();
        this.assertSourceParents(state);
        const current: unknown = this.db
          .prepare('SELECT revision FROM t_portfolio_production WHERE project_id=?')
          .get(projectId);
        if ((record(current) ? current['revision'] : 0) !== expectedRevision) stale();
        if (previous)
          this.db
            .prepare(
              'UPDATE t_portfolio_production SET revision=revision+1, production_schema=?, production_json=?, updated_at=? WHERE project_id=? AND revision=?',
            )
            .run(state.schemaVersion, encoded, timestamp, projectId, expectedRevision);
        else
          this.db
            .prepare(
              'INSERT INTO t_portfolio_production (id,project_id,revision,production_schema,production_json,created_at,updated_at) VALUES (?,?,1,?,?,?,?)',
            )
            .run(result.id, projectId, state.schemaVersion, encoded, timestamp, timestamp);
      })();
      setCachedPortfolio(this.db, projectId, result);
      return globalThis.structuredClone(result);
    };
  }
  save(
    projectId: string,
    value: unknown,
    expectedRevision: number,
    beforeCommit?: () => void,
    options: PortfolioSaveOptions = {},
  ): PersistedPortfolioProduction {
    return this.prepareSave(projectId, value, expectedRevision, options)(beforeCommit);
  }
}
