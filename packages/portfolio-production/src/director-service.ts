import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { nowIso } from '@hairuibo/database';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import { loadDirectorCore, validateWorkspaceGenerationPlanning } from '@hairuibo/prompt-engine';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { PortfolioProductionService } from './production-service';
import type { PersistedPortfolioProduction } from './production-repository';
import {
  PortfolioDirectorRevisionRepository,
  type PortfolioDirectorRevision,
} from './director-revision-repository';
import { activePortfolioSegment } from './prompt-binding-mutations';
import { appendPortfolioShot } from './shot-mutations';
import { conflict } from './production-mutations';

export class PortfolioDirectorService {
  private readonly production: PortfolioProductionService;
  private readonly revisions: PortfolioDirectorRevisionRepository;
  private readonly prompts: PromptWorkspaceRepository;
  constructor(
    private readonly db: Database.Database,
    private readonly beforeCommit?: () => void,
  ) {
    this.production = new PortfolioProductionService(db, beforeCommit);
    this.revisions = new PortfolioDirectorRevisionRepository(db);
    this.prompts = new PromptWorkspaceRepository(db);
  }
  private snapshot(
    projectId: string,
    revision: number,
    segmentId: string,
  ): PersistedPortfolioProduction {
    const saved = this.production.repository.load(projectId);
    if (!saved || saved.revision !== revision)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
        'Portfolio revision has changed.',
      );
    activePortfolioSegment(saved.state, segmentId);
    return saved;
  }
  async history(projectId: string, segmentId: string): Promise<PortfolioDirectorRevision[]> {
    const state = this.production.state(projectId);
    const segment = state.segments.find((item) => item.id === segmentId);
    if (!segment) conflict('Director history segment is unavailable.');
    const core = await loadDirectorCore();
    const history = this.revisions.history(projectId, segmentId);
    for (const item of history) {
      if (
        item.workId !== segment.workId ||
        item.actOrEpisodeId !== segment.actOrEpisodeId ||
        core.directorIRHash(item.director) !== item.fingerprint ||
        !core.validateDirectorIRV2(item.director.planning.directorIR).valid
      )
        conflict('Director revision differs from its immutable source or scope.');
      for (const planning of item.director.generationPlanning ?? [])
        await validateWorkspaceGenerationPlanning(planning, item.director.context);
    }
    return history;
  }
  async importAccepted(
    projectId: string,
    revision: number,
    segmentId: string,
  ): Promise<PersistedPortfolioProduction> {
    this.snapshot(projectId, revision, segmentId);
    const canonical = await this.prompts.load(projectId);
    if (!canonical?.state.director)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_SOURCE_GAP,
        'Accepted Director source is missing.',
      );
    const core = await loadDirectorCore();
    const director = canonical.state.director;
    const fingerprint = core.directorIRHash(director);
    const saved = this.snapshot(projectId, revision, segmentId);
    const segment = activePortfolioSegment(saved.state, segmentId);
    const history = await this.history(projectId, segmentId);
    this.snapshot(projectId, revision, segmentId);
    const guard = (): void => {
      this.beforeCommit?.();
      const current: unknown = this.db
        .prepare('SELECT revision FROM t_prompt_workspace WHERE project_id=?')
        .get(projectId);
      if (
        !current ||
        typeof current !== 'object' ||
        !('revision' in current) ||
        current.revision !== canonical.revision
      )
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
          'Accepted Director source has changed.',
        );
    };
    guard();
    if (
      history.some(
        (item) =>
          item.fingerprint === fingerprint && item.sourceSegmentRevision === segment.sourceRevision,
      )
    )
      return saved;
    const artifact: PortfolioDirectorRevision = {
      schemaVersion: 'hairuibo-portfolio-director-revision/1',
      id: randomUUID(),
      projectId,
      originProjectId: director.context.coreContext.project?.id ?? projectId,
      workId: segment.workId,
      actOrEpisodeId: segment.actOrEpisodeId,
      segmentId,
      revision: history.length + 1,
      sourceSegmentRevision: segment.sourceRevision,
      fingerprint,
      directorIRVersion: director.planning.directorIR.irVersion,
      createdAt: nowIso(),
      director: globalThis.structuredClone(director),
    };
    return new PortfolioProductionService(this.db, guard).mutate(projectId, revision, (state) => {
      this.revisions.append(artifact);
      for (const [order, shot] of director.planning.directorIR.scenes
        .flatMap((scene) => scene.shots)
        .entries()) {
        if (
          state.shots.some(
            (existing) =>
              existing.segmentId === segmentId &&
              existing.coreShotId === shot.id &&
              existing.provenance.sourceRevision === fingerprint,
          )
        )
          continue;
        appendPortfolioShot(state, segmentId, `镜头${order + 1}`, {
          coreShotId: shot.id,
          directorRevisionId: artifact.id,
          provenance: {
            sourceId: shot.id,
            sourceRevision: fingerprint,
            sourceFingerprint: director.sourceFingerprint,
            createdAt: artifact.createdAt,
            confirmed: false,
          },
        });
      }
    });
  }
}
