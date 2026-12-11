import type { PortfolioShotPatch, PortfolioShotView } from '@hairuibo/portfolio-domain';
export type { PortfolioShotPatch, PortfolioShotView } from '@hairuibo/portfolio-domain';
import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { nowIso } from '@hairuibo/database';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { loadDirectorCore } from '@hairuibo/prompt-engine';
import { PortfolioProductionService } from './production-service';
import type { PersistedPortfolioProduction } from './production-repository';
import { conflict } from './production-mutations';
import { activePortfolioSegment, canonicalPromptVersion } from './prompt-binding-mutations';
import {
  activePortfolioShots,
  scopedPortfolioShot,
  appendPortfolioShot,
  markPortfolioShotStale,
} from './shot-mutations';
import { assertPortfolioAssets } from './character-source';
import {
  assertProjectBlockingCameraSetup,
  assertProjectCharacterIds,
  hashCoverageSetupSpec,
} from './coverage-service';
export class PortfolioShotService {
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
  create(
    projectId: string,
    revision: number,
    segmentId: string,
    label: string,
  ): PersistedPortfolioProduction {
    return this.production.mutate(projectId, revision, (state) => {
      appendPortfolioShot(state, segmentId, label);
    });
  }
  async importDirector(
    projectId: string,
    revision: number,
    segmentId: string,
  ): Promise<PersistedPortfolioProduction> {
    this.snapshot(projectId, revision, segmentId);
    const core = await loadDirectorCore();
    const canonical = await this.prompts.load(projectId);
    if (!canonical?.state.director)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_SOURCE_GAP,
        'Accepted public Director result is missing.',
      );
    const director = canonical.state.director;
    const fingerprint = core.directorIRHash(director);
    const sources = director.planning.directorIR.scenes.flatMap((scene) => scene.shots);
    const saved = this.snapshot(projectId, revision, segmentId);
    this.beforeCommit?.();
    if (
      sources.every((source) =>
        saved.state.shots.some(
          (shot) =>
            shot.segmentId === segmentId &&
            shot.coreShotId === source.id &&
            shot.provenance.sourceRevision === fingerprint,
        ),
      )
    )
      return saved;
    return this.production.mutate(projectId, revision, (state) => {
      const actual: unknown = this.db
        .prepare('SELECT revision FROM t_prompt_workspace WHERE project_id=?')
        .get(projectId);
      if (
        !actual ||
        typeof actual !== 'object' ||
        !('revision' in actual) ||
        actual.revision !== canonical.revision
      )
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
          'Canonical Director source has changed.',
        );
      for (const [order, source] of sources.entries()) {
        if (
          !state.shots.some(
            (shot) =>
              shot.segmentId === segmentId &&
              shot.coreShotId === source.id &&
              shot.provenance.sourceRevision === fingerprint,
          )
        )
          appendPortfolioShot(state, segmentId, `镜头${order + 1}`, {
            coreShotId: source.id,
            provenance: {
              sourceId: source.id,
              sourceRevision: fingerprint,
              sourceFingerprint: director.sourceFingerprint,
              createdAt: nowIso(),
              confirmed: false,
            },
          });
      }
    });
  }
  edit(
    projectId: string,
    revision: number,
    segmentId: string,
    shotId: string,
    patch: PortfolioShotPatch,
  ): PersistedPortfolioProduction {
    const allowedKeys = new Set([
      'label',
      'notes',
      'linkedAssetIds',
      'manualConfirmed',
      'coverageRole',
      'cameraSlot',
      'blockingCameraSetupId',
      'lensMm',
      'axisSide',
      'targetCharacterIds',
      'coverageStartOffsetSec',
      'coverageDurationSec',
      'firstFrameAssetId',
      'firstFrameVersionId',
      'lastFrameAssetId',
      'lastFrameVersionId',
    ]);
    const supplied: unknown = patch;
    if (
      !supplied ||
      typeof supplied !== 'object' ||
      Array.isArray(supplied) ||
      Object.keys(patch).some((key) => !allowedKeys.has(key))
    )
      conflict('Unsupported Shot edit field.');
    return this.production.mutate(projectId, revision, (state) => {
      const segment = activePortfolioSegment(state, segmentId);
      const shot = scopedPortfolioShot(state, segmentId, shotId);
      if (patch.linkedAssetIds) assertPortfolioAssets(this.db, projectId, patch.linkedAssetIds);
      const frameAssets = [patch.firstFrameAssetId, patch.lastFrameAssetId].filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0,
      );
      if (frameAssets.length > 0) assertPortfolioAssets(this.db, projectId, [...new Set(frameAssets)]);
      if (patch.targetCharacterIds) {
        assertProjectCharacterIds(this.db, projectId, patch.targetCharacterIds);
      }
      if (patch.blockingCameraSetupId) {
        assertProjectBlockingCameraSetup(this.db, projectId, patch.blockingCameraSetupId);
      }
      if (patch.lensMm !== undefined && (patch.lensMm < 12 || patch.lensMm > 300)) {
        conflict('机位焦段必须在 12mm 至 300mm 之间。');
      }
      const nextOffset = patch.coverageStartOffsetSec ?? shot.coverageStartOffsetSec ?? 0;
      const nextDuration = patch.coverageDurationSec ?? shot.coverageDurationSec;
      if (nextOffset < 0 || nextOffset > segment.durationSeconds + 1e-6) {
        conflict('机位起始偏移超出所属 Beat 时长范围。');
      }
      if (
        nextDuration !== undefined &&
        (nextDuration <= 0 || nextOffset + nextDuration > segment.durationSeconds + 1e-6)
      ) {
        conflict('机位覆盖区间超出所属 Beat 时长范围。');
      }
      const {
        firstFrameAssetId,
        firstFrameVersionId,
        lastFrameAssetId,
        lastFrameVersionId,
        ...restPatch
      } = patch;
      Object.assign(shot, restPatch);
      const setFrameField = (
        key: 'firstFrameAssetId' | 'firstFrameVersionId' | 'lastFrameAssetId' | 'lastFrameVersionId',
        val: string | null | undefined,
      ): void => {
        if (val === undefined) return;
        if (val === null || val === '') delete shot[key];
        else shot[key] = val;
      };
      setFrameField('firstFrameAssetId', firstFrameAssetId);
      setFrameField('firstFrameVersionId', firstFrameVersionId);
      setFrameField('lastFrameAssetId', lastFrameAssetId);
      setFrameField('lastFrameVersionId', lastFrameVersionId);
      if (firstFrameAssetId === null) delete shot.firstFrameVersionId;
      if (lastFrameAssetId === null) delete shot.lastFrameVersionId;
      markPortfolioShotStale(state, shotId);
    });
  }
  reorder(
    projectId: string,
    revision: number,
    segmentId: string,
    ids: string[],
  ): PersistedPortfolioProduction {
    return this.production.mutate(projectId, revision, (state) => {
      activePortfolioSegment(state, segmentId);
      const shots = activePortfolioShots(state, segmentId);
      if (
        ids.length !== shots.length ||
        new Set(ids).size !== ids.length ||
        ids.some((id) => !shots.some((shot) => shot.shotId === id))
      )
        conflict('Shot order must contain each active scoped Shot exactly once.');
      for (const [order, id] of ids.entries())
        scopedPortfolioShot(state, segmentId, id).order = order;
    });
  }
  remove(
    projectId: string,
    revision: number,
    segmentId: string,
    shotId: string,
    confirmArchive = false,
  ): PersistedPortfolioProduction {
    return this.production.mutate(projectId, revision, (state) => {
      const shot = scopedPortfolioShot(state, segmentId, shotId);
      if (
        !confirmArchive &&
        [
          ...state.shotPromptBindings,
          ...state.generationSegments,
          ...state.packageBindings,
          ...state.results,
        ].some((item) => item.shotId === shotId)
      )
        conflict('Shot has production history. Confirm archival; all bindings will be retained.');
      shot.state = 'ARCHIVED';
      markPortfolioShotStale(state, shotId);
      for (const [order, active] of activePortfolioShots(state, segmentId).entries())
        active.order = order;
    });
  }
  restore(
    projectId: string,
    revision: number,
    segmentId: string,
    shotId: string,
  ): PersistedPortfolioProduction {
    return this.production.mutate(projectId, revision, (state) => {
      const shot = scopedPortfolioShot(state, segmentId, shotId, true);
      shot.order = activePortfolioShots(state, segmentId).length;
      shot.state = 'ACTIVE';
    });
  }
  async bindPrompt(
    projectId: string,
    revision: number,
    segmentId: string,
    shotId: string,
    promptBindingId: string,
    confirmReplace = false,
  ): Promise<PersistedPortfolioProduction> {
    this.snapshot(projectId, revision, segmentId);
    const canonical = await this.prompts.load(projectId);
    if (!canonical)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_SOURCE_GAP,
        'Canonical Prompt Workspace is missing.',
      );
    return this.production.mutate(projectId, revision, (state) => {
      const shot = scopedPortfolioShot(state, segmentId, shotId);
      const binding = state.promptBindings.find(
        (item) => item.id === promptBindingId && item.segmentId === segmentId,
      );
      if (!binding) conflict('Prompt binding differs from its Shot segment.');
      const version = canonicalPromptVersion(canonical.state, binding.promptVersionId);
      if (shot.coreShotId && version.shotId !== shot.coreShotId)
        conflict('Prompt Version belongs to another Core Shot.');
      let existing = state.shotPromptBindings.find(
        (item) => item.shotId === shotId && item.promptBindingId === promptBindingId,
      );
      if (
        shot.adoptedShotPromptBindingId &&
        shot.adoptedShotPromptBindingId !== existing?.id &&
        !confirmReplace
      )
        conflict('Shot already adopts another Prompt. Confirm replacement.');
      const setupSpecHash = hashCoverageSetupSpec(shot);
      if (!existing) {
        existing = {
          id: randomUUID(),
          projectId,
          workId: shot.workId,
          actOrEpisodeId: shot.actOrEpisodeId,
          segmentId,
          shotId,
          promptBindingId,
          setupSpecHash,
          provenance: {
            sourceId: binding.id,
            sourceRevision: binding.provenance.sourceRevision,
            createdAt: nowIso(),
            confirmed: true,
          },
        };
        state.shotPromptBindings.push(existing);
      } else {
        existing.setupSpecHash = setupSpecHash;
      }
      shot.adoptedShotPromptBindingId = existing.id;
    });
  }
  view(projectId: string, segmentId: string): { segmentId: string; shots: PortfolioShotView[] } {
    const state = this.production.state(projectId);
    activePortfolioSegment(state, segmentId);
    return {
      segmentId,
      shots: activePortfolioShots(state, segmentId).map((shot) => ({
        shot,
        promptBinding:
          state.shotPromptBindings.find((item) => item.id === shot.adoptedShotPromptBindingId) ??
          null,
        generationSegmentCount: state.generationSegments.filter(
          (item) => item.shotId === shot.shotId,
        ).length,
      })),
    };
  }
}
