import type { PortfolioExecutionView } from '@hairuibo/portfolio-domain';
export type { PortfolioExecutionView } from '@hairuibo/portfolio-domain';
import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { nowIso } from '@hairuibo/database';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { ExecutionPackageBinding } from '@hairuibo/portfolio-domain';
import {
  activateWorkspacePromptVersion,
  buildWorkspaceExecutionPackage,
  loadDirectorCore,
} from '@hairuibo/prompt-engine';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { PortfolioProductionService } from './production-service';
import type { PersistedPortfolioProduction } from './production-repository';
import { PortfolioGenerationService } from './generation-service';
import { canonicalPromptVersion } from './prompt-binding-mutations';
import {
  executionGeneration,
  canonicalExecutionPackage,
  type PortfolioExecutionPackage,
} from './execution-scope';
import { assertPortfolioAssets } from './character-source';
import { conflict } from './production-mutations';

export type PortfolioExecutionValidation = (pkg: PortfolioExecutionPackage) => Promise<void>;
/** M09 is the sole canonical package owner; this service writes ID-only production bindings. */
export class PortfolioExecutionService {
  private readonly production: PortfolioProductionService;
  private readonly prompts: PromptWorkspaceRepository;
  constructor(
    private readonly db: Database.Database,
    private readonly beforeCommit?: () => void,
    private readonly validatePackage?: PortfolioExecutionValidation,
  ) {
    this.production = new PortfolioProductionService(db, beforeCommit);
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
  async create(
    projectId: string,
    revision: number,
    segmentId: string,
    shotId: string,
    generationId: string,
  ): Promise<PersistedPortfolioProduction> {
    const saved = this.snapshot(projectId, revision);
    const generation = executionGeneration(saved.state, segmentId, shotId, generationId, true);
    const canonical = await this.prompts.load(projectId);
    if (!canonical) conflict('Canonical Prompt archive is missing.');
    const binding = saved.state.promptBindings.find(
      (item) => item.id === generation.promptBindingId,
    );
    if (!binding) conflict('Generation Prompt binding is missing.');
    const version = canonicalPromptVersion(canonical.state, binding.promptVersionId);
    if (version.stale) conflict('Stale Version cannot create an execution package.');
    const plans = await new PortfolioGenerationService(this.db).plans(projectId, shotId);
    const plan = plans.find((item) => item.id === generation.generationPlanId);
    if (
      !plan ||
      plan.promptVersionId !== version.id ||
      plan.coreShotId !== version.shotId ||
      plan.generationMode !== generation.generationMode
    )
      conflict('Generation plan differs from the compiled Version.');
    assertPortfolioAssets(this.db, projectId, generation.assetIds);
    const core = await loadDirectorCore();
    const definition = core.createDefaultTargetPlatform().models.get(generation.targetModel);
    if (!definition) conflict('Execution model definition is missing.');
    // Temporary public activation satisfies Core's selected-Version contract, without moving
    // another segment's canonical active Version or copying/changing any Prompt content.
    const history = await activateWorkspacePromptVersion(canonical.state.history, version.id);
    const pkg = await buildWorkspaceExecutionPackage({
      history,
      projectId,
      versionId: version.id,
      handoff: plan.handoff,
      segmentId: generation.coreGenerationSegmentId,
      profile: plan.target.profile,
      definition,
      capabilitySource: plan.target.source,
      generatedAt: nowIso(),
      ...(canonical.state.context?.assetContext
        ? { assetContext: canonical.state.context.assetContext }
        : {}),
    });
    await this.validatePackage?.(globalThis.structuredClone(pkg));
    this.snapshot(projectId, revision);
    const record: ExecutionPackageBinding = {
      id: randomUUID(),
      projectId,
      workId: generation.workId,
      actOrEpisodeId: generation.actOrEpisodeId,
      segmentId,
      shotId,
      generationSegmentId: generationId,
      executionPackageId: pkg.id,
      promptBindingId: binding.id,
      promptVersionId: version.id,
      targetModel: generation.targetModel,
      modelVersion: generation.modelVersion,
      capabilityVersion: generation.capabilityVersion,
      createdAt: pkg.generatedAt,
      status: 'PREPARED',
      provenance: {
        sourceId: pkg.id,
        sourceRevision: plan.fingerprint,
        sourceFingerprint: canonical.state.history.origins[version.id]?.sourceFingerprint,
        createdAt: pkg.generatedAt,
        confirmed: true,
      },
    };
    canonicalExecutionPackage(
      { ...canonical.state, executionPackages: [...canonical.state.executionPackages, pkg] },
      record,
      generation,
    );
    saved.state.packageBindings.push(record);
    const commit = this.production.repository.prepareSave(projectId, saved.state, revision);
    const publication: { result?: PersistedPortfolioProduction } = {};
    await this.prompts.save(
      projectId,
      { ...canonical.state, executionPackages: [...canonical.state.executionPackages, pkg] },
      canonical.revision,
      () => {
        publication.result = commit(() => {
          this.beforeCommit?.();
          assertPortfolioAssets(this.db, projectId, generation.assetIds);
        });
        this.beforeCommit?.();
      },
    );
    if (!publication.result) conflict('Joint execution publication did not complete.');
    return publication.result;
  }
  async adopt(
    projectId: string,
    revision: number,
    segmentId: string,
    shotId: string,
    generationId: string,
    packageBindingId: string,
    confirmReplace = false,
  ): Promise<PersistedPortfolioProduction> {
    const saved = this.snapshot(projectId, revision);
    const generation = executionGeneration(saved.state, segmentId, shotId, generationId);
    const binding = saved.state.packageBindings.find(
      (item) => item.id === packageBindingId && item.generationSegmentId === generationId,
    );
    if (!binding) conflict('Execution package binding differs from its scoped GenerationSegment.');
    const canonical = await this.prompts.load(projectId);
    if (!canonical) conflict('Canonical execution source is unavailable.');
    canonicalExecutionPackage(canonical.state, binding, generation);
    if (
      generation.adoptedPackageBindingId &&
      generation.adoptedPackageBindingId !== packageBindingId &&
      !confirmReplace
    )
      conflict('GenerationSegment already adopts another package. Confirm replacement.');
    generation.adoptedPackageBindingId = packageBindingId;
    return this.production.repository.save(projectId, saved.state, revision, this.beforeCommit);
  }
  async view(
    projectId: string,
    segmentId: string,
  ): Promise<{ packages: PortfolioExecutionView[] }> {
    const state = this.production.state(projectId);
    if (!state.segments.some((item) => item.id === segmentId))
      conflict('Execution view segment is missing.');
    const canonical = await this.prompts.load(projectId);
    return {
      packages: state.packageBindings
        .filter((item) => item.segmentId === segmentId)
        .map((binding) => {
          const generation = state.generationSegments.find(
            (item) => item.generationSegmentId === binding.generationSegmentId,
          );
          const pkg =
            canonical?.state.executionPackages.find(
              (item) => item.id === binding.executionPackageId,
            ) ?? null;
          return {
            binding,
            package: pkg,
            adopted: generation?.adoptedPackageBindingId === binding.id,
            sourceGap: !pkg,
          };
        }),
    };
  }
}
