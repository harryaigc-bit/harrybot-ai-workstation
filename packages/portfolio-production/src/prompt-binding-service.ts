import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { nowIso } from '@hairuibo/database';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { PersistedPromptWorkspace, PromptWorkspaceState } from '@hairuibo/prompt-domain';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import {
  compileWorkspaceModel,
  editWorkspacePromptVersion,
  type WorkspaceModelCompilationInput,
} from '@hairuibo/prompt-engine';
import { PortfolioProductionService } from './production-service';
import type { PersistedPortfolioProduction } from './production-repository';
import {
  activePortfolioSegment,
  adoptPortfolioPrompt,
  bindPortfolioPrompt,
  canonicalPromptVersion,
  type PortfolioPromptBindOptions,
} from './prompt-binding-mutations';
import { portfolioPromptView, type PortfolioPromptView } from './prompt-binding-view';
import { conflict } from './production-mutations';
import { scopedPortfolioShot } from './shot-mutations';
import { portfolioShotDirector } from './director-revision-repository';

export class PortfolioPromptBindingService {
  private readonly production: PortfolioProductionService;
  private readonly prompts: PromptWorkspaceRepository;
  constructor(
    private readonly db: Database.Database,
    private readonly beforeCommit?: () => void,
  ) {
    this.production = new PortfolioProductionService(db, beforeCommit);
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
  private async canonical(projectId: string): Promise<PersistedPromptWorkspace> {
    const saved = await this.prompts.load(projectId);
    if (!saved)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_SOURCE_GAP,
        'Canonical Prompt Workspace is missing.',
      );
    return saved;
  }
  async view(projectId: string, segmentId: string): Promise<PortfolioPromptView> {
    const business = this.production.state(projectId);
    if (!business.segments.some((item) => item.id === segmentId))
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
        'Portfolio segment is missing.',
      );
    const canonical = await this.prompts.load(projectId);
    return portfolioPromptView(business, canonical?.state ?? null, segmentId);
  }
  async bind(
    projectId: string,
    revision: number,
    segmentId: string,
    versionId: string,
    options: PortfolioPromptBindOptions = {},
  ): Promise<PersistedPortfolioProduction> {
    const saved = this.snapshot(projectId, revision, segmentId);
    const canonical = await this.canonical(projectId);
    bindPortfolioPrompt(saved.state, canonical.state, segmentId, versionId, options);
    return this.production.repository.save(projectId, saved.state, revision, this.beforeCommit);
  }
  async adopt(
    projectId: string,
    revision: number,
    segmentId: string,
    bindingId: string,
    confirmReplace = false,
  ): Promise<PersistedPortfolioProduction> {
    const saved = this.snapshot(projectId, revision, segmentId);
    const binding = saved.state.promptBindings.find(
      (item) => item.id === bindingId && item.segmentId === segmentId,
    );
    if (!binding)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
        'Prompt binding is missing.',
      );
    canonicalPromptVersion((await this.canonical(projectId)).state, binding.promptVersionId);
    adoptPortfolioPrompt(saved.state, segmentId, bindingId, confirmReplace);
    return this.production.repository.save(projectId, saved.state, revision, this.beforeCommit);
  }
  async archive(
    projectId: string,
    revision: number,
    segmentId: string,
    bindingId: string,
  ): Promise<PersistedPortfolioProduction> {
    const saved = this.snapshot(projectId, revision, segmentId);
    const segment = activePortfolioSegment(saved.state, segmentId);
    const binding = saved.state.promptBindings.find(
      (item) => item.id === bindingId && item.segmentId === segmentId,
    );
    if (!binding)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
        'Prompt binding is missing.',
      );
    const usedByActiveShot = saved.state.shots.some((shot) => {
      if (
        shot.segmentId !== segmentId ||
        shot.state !== 'ACTIVE' ||
        !shot.adoptedShotPromptBindingId
      )
        return false;
      const link = saved.state.shotPromptBindings.find(
        (entry) => entry.id === shot.adoptedShotPromptBindingId,
      );
      return link?.promptBindingId === bindingId;
    });
    if (segment.adoptedPromptBindingId === bindingId || usedByActiveShot) {
      conflict('当前正在采用的提示词不能删除，请先切换采用其他版本。');
    }
    if (binding.state === 'ARCHIVED') return saved;
    binding.state = 'ARCHIVED';
    return this.production.repository.save(projectId, saved.state, revision, this.beforeCommit);
  }
  /** Existing M09 repository owns the outer transaction; both owners publish or neither. */
  private async publish(
    saved: PersistedPortfolioProduction,
    source: PersistedPromptWorkspace,
    next: PromptWorkspaceState,
  ): Promise<PersistedPortfolioProduction> {
    const commit = this.production.repository.prepareSave(
      saved.projectId,
      saved.state,
      saved.revision,
    );
    const publication: { result?: PersistedPortfolioProduction } = {};
    await this.prompts.save(saved.projectId, next, source.revision, () => {
      publication.result = commit(this.beforeCommit);
      this.beforeCommit?.();
    });
    if (!publication.result)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID,
        'Joint Prompt publication did not complete.',
      );
    return publication.result;
  }
  async edit(
    projectId: string,
    revision: number,
    segmentId: string,
    bindingId: string,
    text: string,
    createdAt: string,
  ): Promise<PersistedPortfolioProduction> {
    const saved = this.snapshot(projectId, revision, segmentId);
    const source = await this.canonical(projectId);
    const binding = saved.state.promptBindings.find(
      (item) => item.id === bindingId && item.segmentId === segmentId,
    );
    if (!binding)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
        'Prompt binding is missing.',
      );
    const history = await editWorkspacePromptVersion(
      source.state.history,
      binding.promptVersionId,
      text,
      createdAt,
    );
    const version = history.core.versions.at(-1);
    if (!version)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_SOURCE_GAP,
        'Edited Prompt Version is unavailable.',
      );
    const next = { ...source.state, history };
    const created = bindPortfolioPrompt(saved.state, next, segmentId, version.id, {
      confirmReplace: true,
    });
    for (const shot of saved.state.shots) {
      if (
        shot.segmentId !== segmentId ||
        shot.state !== 'ACTIVE' ||
        !shot.adoptedShotPromptBindingId
      )
        continue;
      const currentLink = saved.state.shotPromptBindings.find(
        (link) => link.id === shot.adoptedShotPromptBindingId,
      );
      if (currentLink?.promptBindingId !== binding.id) continue;
      const linkId = randomUUID();
      saved.state.shotPromptBindings.push({
        id: linkId,
        projectId,
        workId: shot.workId,
        actOrEpisodeId: shot.actOrEpisodeId,
        segmentId,
        shotId: shot.shotId,
        promptBindingId: created.id,
        provenance: {
          sourceId: created.id,
          sourceRevision: created.provenance.sourceRevision,
          createdAt: createdAt || nowIso(),
          confirmed: true,
        },
      });
      shot.adoptedShotPromptBindingId = linkId;
    }
    return this.publish(saved, source, next);
  }
  async compile(
    projectId: string,
    revision: number,
    segmentId: string,
    selection: WorkspaceModelCompilationInput['selection'],
    createdAt: string,
    options: PortfolioPromptBindOptions = {},
    adapterOptions?: WorkspaceModelCompilationInput['adapterOptions'],
    shotId?: string,
    portfolioShotId?: string,
  ): Promise<PersistedPortfolioProduction> {
    const saved = this.snapshot(projectId, revision, segmentId);
    const source = await this.canonical(projectId);
    if (!source.state.director)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_SOURCE_GAP,
        'Accepted Director Planning is missing.',
      );
    const shot = portfolioShotId
      ? scopedPortfolioShot(saved.state, segmentId, portfolioShotId)
      : null;
    const director = shot
      ? await portfolioShotDirector(this.db, shot, source.state.director)
      : source.state.director;
    if (shot && shot.coreShotId !== shotId)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
        'Selected Core Shot differs from its immutable business source.',
      );
    const result = await compileWorkspaceModel({
      director,
      history: source.state.history,
      selection,
      createdAt,
      ...(adapterOptions ? { adapterOptions } : {}),
      ...(shotId ? { shotId } : {}),
    });
    const next = { ...source.state, history: result.history };
    bindPortfolioPrompt(saved.state, next, segmentId, result.version.id, options);
    return this.publish(saved, source, next);
  }
}
