import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { nowIso } from '@hairuibo/database';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import { loadDirectorCore, createWorkspaceExecutionHandoff } from '@hairuibo/prompt-engine';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { PortfolioProductionService } from './production-service';
import type { PersistedPortfolioProduction } from './production-repository';
import {
  PortfolioGenerationPlanRepository,
  type PortfolioGenerationPlan,
  type PortfolioGenerationTarget,
} from './generation-plan-repository';
import { scopedPortfolioShot } from './shot-mutations';
import { canonicalPromptVersion } from './prompt-binding-mutations';
import { assertPortfolioAssets } from './character-source';
import { conflict } from './production-mutations';
import { portfolioShotDirector } from './director-revision-repository';

/** Existing Core execution handoff owns timing and splitting; this owner persists scoped refs. */
export class PortfolioGenerationService {
  private readonly production: PortfolioProductionService;
  private readonly repository: PortfolioGenerationPlanRepository;
  private readonly prompts: PromptWorkspaceRepository;
  constructor(
    private readonly db: Database.Database,
    private readonly beforeCommit?: () => void,
  ) {
    this.production = new PortfolioProductionService(db, beforeCommit);
    this.repository = new PortfolioGenerationPlanRepository(db);
    this.prompts = new PromptWorkspaceRepository(db);
  }
  private snapshot(projectId: string, revision: number): PersistedPortfolioProduction {
    const saved = this.production.repository.load(projectId);
    if (!saved || saved.revision !== revision)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
        'Portfolio revision has changed.',
      );
    return saved;
  }
  async plans(projectId: string, shotId: string): Promise<PortfolioGenerationPlan[]> {
    const state = this.production.state(projectId);
    const shot = state.shots.find((item) => item.shotId === shotId);
    if (!shot) conflict('Scoped generation Shot is unavailable.');
    const core = await loadDirectorCore();
    const plans = this.repository.history(projectId, shotId);
    for (const plan of plans) {
      if (
        plan.segmentId !== shot.segmentId ||
        plan.workId !== shot.workId ||
        plan.actOrEpisodeId !== shot.actOrEpisodeId ||
        !core.validateGenerationPlanningHandoff(plan.handoff).valid
      )
        conflict('Generation plan differs from its scoped Shot or Core contract.');
      core.assertNoCredentials(plan);
      const fingerprint = core.directorIRHash({
        versionId: plan.promptVersionId,
        coreShotId: plan.coreShotId,
        generationMode: plan.generationMode,
        sourceSegmentRevision: plan.sourceSegmentRevision,
        target: plan.target,
        handoff: plan.handoff,
      });
      if (fingerprint !== plan.fingerprint) conflict('Generation plan source hash has changed.');
    }
    return plans;
  }
  async create(
    projectId: string,
    revision: number,
    segmentId: string,
    shotId: string,
    promptBindingId: string,
    target: PortfolioGenerationTarget,
    assetIds: string[] = [],
  ): Promise<PersistedPortfolioProduction> {
    const saved = this.snapshot(projectId, revision);
    const shot = scopedPortfolioShot(saved.state, segmentId, shotId);
    const binding = saved.state.promptBindings.find(
      (item) => item.id === promptBindingId && item.segmentId === segmentId,
    );
    if (!binding || binding.stale || binding.needsRegeneration)
      conflict('Current scoped Prompt binding is required for generation.');
    const canonical = await this.prompts.load(projectId);
    if (!canonical) conflict('Canonical Prompt source is unavailable.');
    const version = canonicalPromptVersion(canonical.state, binding.promptVersionId);
    if (version.stale || (shot.coreShotId && shot.coreShotId !== version.shotId))
      conflict('Prompt Version differs from its Shot or is stale.');
    const core = await loadDirectorCore();
    core.assertNoCredentials(target);
    if (shot.coreShotId) {
      const director = await portfolioShotDirector(this.db, shot, canonical.state.director);
      if (
        core.directorIRHash(version.sourceDirectorIR) !==
        core.directorIRHash(director.planning.directorIR)
      )
        conflict('Prompt Version Director source differs from the immutable Shot revision.');
    }
    if (
      !['bundled_default', 'host_override', 'verified_host_profile', 'test_override'].includes(
        target.source,
      )
    )
      conflict('Capability provenance is unknown.');
    const profile = target.profile;
    if (version.legacyVersion.capability.capabilityProfileVersion !== profile.capabilityVersion)
      conflict(
        'Capability version differs from the compiled Prompt. Recompile accepted IR with this capability first.',
      );
    if (
      target.source === 'bundled_default' &&
      core.directorIRHash(
        core.createDefaultTargetPlatform().capabilities.get(profile.targetModelId) ?? null,
      ) !== core.directorIRHash(profile)
    )
      conflict('Supplied capability differs from the declared bundled source.');
    const limit = profile.maxSingleClipDurationSeconds;
    if (
      profile.targetModelId !== version.modelId ||
      profile.modelVersion !== version.legacyVersion.target.targetModelVersion ||
      !profile.capabilityVersion ||
      !profile.supportedGenerationModes.includes(version.legacyVersion.target.generationMode) ||
      limit === null ||
      !Number.isFinite(limit) ||
      limit <= 0
    )
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_CAPABILITY_UNAVAILABLE,
        'Confirmed matching model capability is required.',
      );
    assertPortfolioAssets(this.db, projectId, assetIds);
    const handoff = await createWorkspaceExecutionHandoff(
      version,
      limit,
      canonical.state.history.origins[version.id]?.generationPlanning,
    );
    const segment = saved.state.segments.find((item) => item.id === segmentId);
    if (!segment) conflict('Generation source segment is unavailable.');
    const fingerprint = core.directorIRHash({
      versionId: version.id,
      coreShotId: version.shotId,
      generationMode: version.legacyVersion.target.generationMode,
      sourceSegmentRevision: segment.sourceRevision,
      target,
      handoff,
    });
    const plans = await this.plans(projectId, shotId);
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
          'Canonical Prompt source has changed.',
        );
    };
    this.snapshot(projectId, revision);
    guard();
    if (
      plans.some(
        (plan) =>
          plan.fingerprint === fingerprint &&
          saved.state.generationSegments
            .filter((item) => item.generationPlanId === plan.id)
            .every(
              (item) =>
                item.status !== 'STALE' &&
                JSON.stringify(item.assetIds) === JSON.stringify(assetIds),
            ),
      )
    )
      return saved;
    const plan: PortfolioGenerationPlan = {
      schemaVersion: 'hairuibo-portfolio-generation-plan/1',
      id: randomUUID(),
      projectId,
      originProjectId: projectId,
      workId: shot.workId,
      actOrEpisodeId: shot.actOrEpisodeId,
      segmentId,
      shotId,
      promptBindingId,
      promptVersionId: version.id,
      coreShotId: version.shotId,
      generationMode: version.legacyVersion.target.generationMode,
      sourceSegmentRevision: segment.sourceRevision,
      fingerprint,
      createdAt: nowIso(),
      target: globalThis.structuredClone(target),
      handoff,
    };
    return new PortfolioProductionService(this.db, guard).mutate(projectId, revision, (state) => {
      assertPortfolioAssets(this.db, projectId, assetIds);
      this.repository.append(plan);
      for (const source of handoff.plan.segments)
        state.generationSegments.push({
          generationSegmentId: randomUUID(),
          generationPlanId: plan.id,
          projectId,
          workId: shot.workId,
          actOrEpisodeId: shot.actOrEpisodeId,
          segmentId,
          shotId,
          coreGenerationSegmentId: source.id,
          order: source.index,
          durationSeconds: source.duration,
          targetModel: profile.targetModelId,
          modelVersion: profile.modelVersion ?? '',
          generationMode: version.legacyVersion.target.generationMode,
          promptBindingId,
          assetIds: [...assetIds],
          capabilityVersion: profile.capabilityVersion,
          capabilityLimitSeconds: limit,
          capabilitySource: target.source,
          status: 'READY',
          provenance: {
            sourceId: source.id,
            sourceRevision: fingerprint,
            sourceFingerprint: canonical.state.history.origins[version.id]?.sourceFingerprint,
            createdAt: plan.createdAt,
            confirmed: true,
          },
        });
    });
  }
}
