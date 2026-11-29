import type { PortfolioVideoInput, PortfolioVideoView } from '@hairuibo/portfolio-domain';
export type { PortfolioVideoInput, PortfolioVideoView } from '@hairuibo/portfolio-domain';
import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { nowIso } from '@hairuibo/database';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { VideoResultBinding } from '@hairuibo/portfolio-domain';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { PortfolioProductionService } from './production-service';
import type { PersistedPortfolioProduction } from './production-repository';
import { executionGeneration, canonicalExecutionPackage } from './execution-scope';
import { readPortfolioVideoSource } from './video-source';
import { conflict } from './production-mutations';

function assertInput(value: unknown): asserts value is PortfolioVideoInput {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    conflict('Malformed video result.');
  const input = value as Record<string, unknown>;
  const fields =
    input['status'] === 'SUCCEEDED'
      ? ['status', 'assetId', 'assetVersionId']
      : ['status', 'failure'];
  if (
    !['SUCCEEDED', 'FAILED'].includes(String(input['status'])) ||
    Object.keys(input).some((key) => !fields.includes(key))
  )
    conflict('Malformed video result.');
  if (
    input['status'] === 'SUCCEEDED' &&
    (typeof input['assetId'] !== 'string' || typeof input['assetVersionId'] !== 'string')
  )
    conflict('Video source references are required.');
}
/** Result metadata and references only; no provider execution, Prompt duplication or video stitching. */
export class PortfolioVideoService {
  private readonly production: PortfolioProductionService;
  constructor(
    private readonly db: Database.Database,
    private readonly projectRoot: string,
    private readonly beforeCommit?: () => void,
  ) {
    this.production = new PortfolioProductionService(db, beforeCommit);
  }
  async attach(
    projectId: string,
    revision: number,
    segmentId: string,
    shotId: string,
    generationId: string,
    packageBindingId: string,
    input: PortfolioVideoInput,
  ): Promise<PersistedPortfolioProduction> {
    const saved = this.production.repository.load(projectId);
    if (!saved || saved.revision !== revision)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
        'Portfolio revision has changed.',
      );
    const generation = executionGeneration(saved.state, segmentId, shotId, generationId);
    const pkg = saved.state.packageBindings.find(
      (item) => item.id === packageBindingId && item.generationSegmentId === generationId,
    );
    if (!pkg) conflict('Result package differs from the scoped GenerationSegment.');
    const canonical = await new PromptWorkspaceRepository(this.db).load(projectId);
    if (!canonical) conflict('Canonical result package source is missing.');
    canonicalExecutionPackage(canonical.state, pkg, generation);
    assertInput(input);
    const source =
      input.status === 'SUCCEEDED'
        ? readPortfolioVideoSource(
            this.db,
            this.projectRoot,
            projectId,
            input.assetId,
            input.assetVersionId,
          )
        : null;
    if (
      input.status === 'FAILED' &&
      (typeof input.failure !== 'string' || !input.failure.trim() || input.failure.length > 1000)
    )
      conflict('Failure explanation must be bounded text.');
    const createdAt = nowIso();
    const result: VideoResultBinding = {
      resultId: randomUUID(),
      projectId,
      workId: generation.workId,
      actOrEpisodeId: generation.actOrEpisodeId,
      segmentId,
      shotId,
      generationSegmentId: generationId,
      executionPackageBindingId: pkg.id,
      executionPackageId: pkg.executionPackageId,
      status: input.status,
      durationSeconds: source?.durationSeconds ?? null,
      createdAt,
      provenance: {
        sourceId: pkg.executionPackageId,
        sourceRevision: pkg.capabilityVersion,
        ...(source ? { sourceFingerprint: source.fingerprint } : {}),
        createdAt,
        confirmed: true,
      },
      ...(input.status === 'SUCCEEDED'
        ? { assetId: input.assetId, assetVersionId: input.assetVersionId }
        : { failure: input.failure }),
    };
    saved.state.results.push(result);
    return this.production.repository.save(projectId, saved.state, revision, () => {
      this.beforeCommit?.();
      if (input.status === 'SUCCEEDED')
        readPortfolioVideoSource(
          this.db,
          this.projectRoot,
          projectId,
          input.assetId,
          input.assetVersionId,
        );
    });
  }
  async adopt(
    projectId: string,
    revision: number,
    segmentId: string,
    shotId: string,
    generationId: string,
    resultId: string,
    confirmReplace = false,
  ): Promise<PersistedPortfolioProduction> {
    return this.production.mutate(projectId, revision, (state) => {
      const generation = executionGeneration(state, segmentId, shotId, generationId);
      const result = state.results.find(
        (item) => item.resultId === resultId && item.generationSegmentId === generationId,
      );
      if (!result || result.status !== 'SUCCEEDED' || !result.assetId || !result.assetVersionId)
        conflict('Result is not a playable success in this GenerationSegment.');
      readPortfolioVideoSource(
        this.db,
        this.projectRoot,
        projectId,
        result.assetId,
        result.assetVersionId,
      );
      if (generation.adoptedResultId && generation.adoptedResultId !== resultId && !confirmReplace)
        conflict('Another result is adopted. Confirm replacement.');
      generation.adoptedResultId = resultId;
    });
  }
  async view(projectId: string, segmentId: string): Promise<{ results: PortfolioVideoView[] }> {
    const state = this.production.state(projectId);
    if (!state.segments.some((item) => item.id === segmentId))
      conflict('Result segment is missing.');
    const canonical = await new PromptWorkspaceRepository(this.db).load(projectId);
    return {
      results: state.results
        .filter((item) => item.segmentId === segmentId)
        .map((binding) => {
          const adopted = state.generationSegments.some(
            (item) => item.adoptedResultId === binding.resultId,
          );
          if (binding.status === 'FAILED')
            return { binding, adopted, status: 'FAILED', sourceGap: false };
          try {
            if (
              !binding.assetId ||
              !binding.assetVersionId ||
              !canonical?.state.executionPackages.some(
                (item) => item.id === binding.executionPackageId,
              )
            )
              conflict('Result source is missing.');
            readPortfolioVideoSource(
              this.db,
              this.projectRoot,
              projectId,
              binding.assetId,
              binding.assetVersionId,
            );
            return { binding, adopted, status: 'SUCCEEDED', sourceGap: false };
          } catch (error) {
            if (!(error instanceof HairuiboError)) throw error;
            return { binding, adopted, status: 'MISSING', sourceGap: true };
          }
        }),
    };
  }
}
