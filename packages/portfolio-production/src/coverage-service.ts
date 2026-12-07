import type Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import { nowIso } from '@hairuibo/database';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import {
  coverageSetupSpecKey,
  type CoverageAxisSide,
  type CoverageSetupRole,
  type PortfolioProductionState,
  type SegmentProductionMode,
  type SegmentShotBinding,
} from '@hairuibo/portfolio-domain';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { assertPortfolioAssets } from './character-source';
import { conflict } from './production-mutations';
import { type PersistedPortfolioProduction } from './production-repository';
import { PortfolioProductionService } from './production-service';
import {
  activePortfolioSegment,
  bindPortfolioPrompt,
  canonicalPromptVersion,
} from './prompt-binding-mutations';
import { overwriteSceneSegmentsInState } from './scene-snapshots';
import { appendPortfolioShot, markPortfolioShotStale, scopedPortfolioShot } from './shot-mutations';

export interface CoverageSetupInput {
  readonly label: string;
  readonly notes?: string;
  readonly linkedAssetIds?: readonly string[];
  readonly manualConfirmed?: boolean;
  readonly coverageRole: CoverageSetupRole;
  readonly cameraSlot?: string;
  readonly blockingCameraSetupId?: string;
  readonly lensMm?: number;
  readonly axisSide?: CoverageAxisSide;
  readonly targetCharacterIds?: readonly string[];
  readonly coverageStartOffsetSec?: number;
  readonly coverageDurationSec?: number;
}

export interface CoverageBeatInput {
  readonly sourceBeatId?: string;
  readonly durationSeconds: number;
  readonly plannedCharacters?: readonly string[];
  readonly plannedScenes?: readonly string[];
  readonly plannedProps?: readonly string[];
  readonly setups: readonly CoverageSetupInput[];
}

export interface CoverageSheetApplyInput {
  readonly reason?: string;
  readonly maxSegmentSeconds?: number;
  readonly beats: readonly CoverageBeatInput[];
}

export interface ShotPromptBatchBindingInput {
  readonly segmentId: string;
  readonly shotId: string;
  readonly promptVersionId: string;
}

export function hashCoverageSetupSpec(shot: Partial<SegmentShotBinding>): string {
  return createHash('sha256').update(coverageSetupSpecKey(shot)).digest('hex');
}

export function assertProjectCharacterIds(
  db: Database.Database,
  projectId: string,
  characterIds: readonly string[],
): void {
  if (new Set(characterIds).size !== characterIds.length) {
    conflict('机位目标角色列表包含重复 ID。');
  }
  const stmt = db.prepare(
    'SELECT id FROM t_character WHERE id = ? AND project_id = ? AND archived_at IS NULL',
  );
  for (const id of characterIds) {
    if (!stmt.get(id, projectId)) {
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_OWNERSHIP_MISMATCH,
        `Target character is unavailable in project scope: ${id}`,
      );
    }
  }
}

export function assertProjectBlockingCameraSetup(
  db: Database.Database,
  projectId: string,
  blockingCameraSetupId: string,
): void {
  const row = db
    .prepare(
      `SELECT bcs.id
       FROM t_blocking_camera_setup bcs
       JOIN t_blocking_preset bp ON bp.id = bcs.preset_id
       WHERE bcs.id = ? AND bp.project_id = ? AND bp.deleted_at IS NULL`,
    )
    .get(blockingCameraSetupId, projectId);
  if (!row) {
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_OWNERSHIP_MISMATCH,
      `Blocking camera setup is unavailable in project scope: ${blockingCameraSetupId}`,
    );
  }
}

function assertMovieWork(state: PortfolioProductionState, workId: string): void {
  const work = state.works.find((item) => item.id === workId);
  if (!work) {
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
      `Portfolio work not found: ${workId}`,
    );
  }
  if (work.kind !== 'MOVIE') {
    conflict('仅电影台作品支持多机位实拍（Coverage）模式，短剧台固定为线性分段。');
  }
}

export class PortfolioCoverageService {
  private readonly production: PortfolioProductionService;
  private readonly prompts: PromptWorkspaceRepository;

  constructor(
    private readonly db: Database.Database,
    beforeCommit?: () => void,
  ) {
    this.production = new PortfolioProductionService(db, beforeCommit);
    this.prompts = new PromptWorkspaceRepository(db);
  }

  setSegmentProductionMode(
    projectId: string,
    revision: number,
    segmentId: string,
    mode: SegmentProductionMode,
  ): PersistedPortfolioProduction {
    return this.production.mutate(projectId, revision, (state) => {
      const segment = activePortfolioSegment(state, segmentId);
      if (mode === 'COVERAGE') {
        assertMovieWork(state, segment.workId);
      }
      segment.productionMode = mode;
    });
  }

  applyCoverageSheet(
    projectId: string,
    revision: number,
    workId: string,
    divisionId: string,
    sheet: CoverageSheetApplyInput,
  ): PersistedPortfolioProduction {
    if (sheet.beats.length === 0) {
      conflict('拆机位方案至少需要包含 1 个戏剧节拍（Beat）。');
    }

    const beatStmt = this.db.prepare(
      'SELECT id FROM t_story_beat WHERE id = ? AND project_id = ? AND deleted_at IS NULL',
    );
    for (const beat of sheet.beats) {
      if (beat.setups.length === 0) {
        conflict('每个戏剧节拍（Beat）至少需要配置 1 个机位（Setup）。');
      }
      if (beat.sourceBeatId && !beatStmt.get(beat.sourceBeatId, projectId)) {
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_OWNERSHIP_MISMATCH,
          `Source story beat is unavailable in project scope: ${beat.sourceBeatId}`,
        );
      }
      for (const setup of beat.setups) {
        if (setup.lensMm !== undefined && (setup.lensMm < 12 || setup.lensMm > 300)) {
          conflict('机位焦段必须在 12mm 至 300mm 之间。');
        }
        const offset = setup.coverageStartOffsetSec ?? 0;
        const dur = setup.coverageDurationSec ?? beat.durationSeconds;
        if (offset < 0 || dur <= 0 || offset + dur > beat.durationSeconds + 1e-6) {
          conflict('机位覆盖区间超出所属 Beat 时长范围。');
        }
        if (setup.linkedAssetIds?.length) {
          assertPortfolioAssets(this.db, projectId, setup.linkedAssetIds);
        }
        if (setup.targetCharacterIds?.length) {
          assertProjectCharacterIds(this.db, projectId, setup.targetCharacterIds);
        }
        if (setup.blockingCameraSetupId) {
          assertProjectBlockingCameraSetup(this.db, projectId, setup.blockingCameraSetupId);
        }
      }
    }

    return this.production.mutate(projectId, revision, (state) => {
      assertMovieWork(state, workId);
      const { segments } = overwriteSceneSegmentsInState(
        state,
        workId,
        divisionId,
        sheet.beats.map((b) => b.durationSeconds),
        {
          reason: sheet.reason ?? '应用多机位 Coverage 拆表前自动备份',
          ...(sheet.maxSegmentSeconds !== undefined
            ? { maxSegmentSeconds: sheet.maxSegmentSeconds }
            : {}),
        },
      );

      for (const [idx, segment] of segments.entries()) {
        const beat = sheet.beats[idx]!;
        segment.productionMode = 'COVERAGE';
        if (beat.sourceBeatId) segment.sourceBeatId = beat.sourceBeatId;
        if (beat.plannedCharacters !== undefined) {
          segment.plannedCharacters = [...beat.plannedCharacters];
        }
        if (beat.plannedScenes !== undefined) {
          segment.plannedScenes = [...beat.plannedScenes];
        }
        if (beat.plannedProps !== undefined) {
          segment.plannedProps = [...beat.plannedProps];
        }

        for (const setup of beat.setups) {
          const shot = appendPortfolioShot(state, segment.id, setup.label);
          if (setup.notes !== undefined) shot.notes = setup.notes;
          if (setup.linkedAssetIds !== undefined) shot.linkedAssetIds = [...setup.linkedAssetIds];
          if (setup.manualConfirmed !== undefined) shot.manualConfirmed = setup.manualConfirmed;
          shot.coverageRole = setup.coverageRole;
          if (setup.cameraSlot !== undefined) shot.cameraSlot = setup.cameraSlot;
          if (setup.blockingCameraSetupId !== undefined) {
            shot.blockingCameraSetupId = setup.blockingCameraSetupId;
          }
          if (setup.lensMm !== undefined) shot.lensMm = setup.lensMm;
          if (setup.axisSide !== undefined) shot.axisSide = setup.axisSide;
          if (setup.targetCharacterIds !== undefined) {
            shot.targetCharacterIds = [...setup.targetCharacterIds];
          }
          if (setup.coverageStartOffsetSec !== undefined) {
            shot.coverageStartOffsetSec = setup.coverageStartOffsetSec;
          }
          if (setup.coverageDurationSec !== undefined) {
            shot.coverageDurationSec = setup.coverageDurationSec;
          }
        }
      }
    });
  }

  /**
   * [FIX-4] Atomically binds & adopts prompt versions for multiple setups in a single
   * portfolio revision increment so batch multi-cam prompt runs never suffer optimistic-lock races.
   */
  async adoptShotPromptsBatch(
    projectId: string,
    revision: number,
    bindings: readonly ShotPromptBatchBindingInput[],
    options?: { readonly confirmReplace?: boolean },
  ): Promise<PersistedPortfolioProduction> {
    if (bindings.length === 0) {
      const existing = this.production.repository.load(projectId);
      if (!existing || existing.revision !== revision) {
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
          'Portfolio revision has changed.',
        );
      }
      return existing;
    }

    const seenShots = new Set<string>();
    for (const item of bindings) {
      if (seenShots.has(item.shotId)) {
        conflict(`批量采纳包含重复机位 ID：${item.shotId}`);
      }
      seenShots.add(item.shotId);
    }

    const canonical = await this.prompts.load(projectId);
    if (!canonical) {
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_SOURCE_GAP,
        'Canonical Prompt Workspace is missing.',
      );
    }
    for (const item of bindings) {
      canonicalPromptVersion(canonical.state, item.promptVersionId);
    }

    const confirmReplace = options?.confirmReplace ?? false;

    return this.production.mutate(projectId, revision, (state) => {
      for (const item of bindings) {
        const shot = scopedPortfolioShot(state, item.segmentId, item.shotId);
        const segmentPromptBinding = bindPortfolioPrompt(
          state,
          canonical.state,
          item.segmentId,
          item.promptVersionId,
          { adopt: false },
        );
        const version = canonicalPromptVersion(canonical.state, item.promptVersionId);
        if (shot.coreShotId && version.shotId !== shot.coreShotId) {
          conflict('Prompt Version belongs to another Core Shot.');
        }

        let shotPromptBinding = state.shotPromptBindings.find(
          (row) => row.shotId === item.shotId && row.promptBindingId === segmentPromptBinding.id,
        );
        if (
          shot.adoptedShotPromptBindingId &&
          shot.adoptedShotPromptBindingId !== shotPromptBinding?.id &&
          !confirmReplace
        ) {
          conflict('Shot already adopts another Prompt. Confirm replacement.');
        }

        const setupSpecHash = hashCoverageSetupSpec(shot);
        if (!shotPromptBinding) {
          shotPromptBinding = {
            id: randomUUID(),
            projectId,
            workId: shot.workId,
            actOrEpisodeId: shot.actOrEpisodeId,
            segmentId: item.segmentId,
            shotId: item.shotId,
            promptBindingId: segmentPromptBinding.id,
            setupSpecHash,
            provenance: {
              sourceId: segmentPromptBinding.id,
              sourceRevision: segmentPromptBinding.provenance.sourceRevision,
              ...(segmentPromptBinding.provenance.sourceFingerprint
                ? { sourceFingerprint: segmentPromptBinding.provenance.sourceFingerprint }
                : {}),
              createdAt: nowIso(),
              confirmed: true,
            },
          };
          state.shotPromptBindings.push(shotPromptBinding);
        } else {
          shotPromptBinding.setupSpecHash = setupSpecHash;
        }

        if (shot.adoptedShotPromptBindingId !== shotPromptBinding.id) {
          shot.adoptedShotPromptBindingId = shotPromptBinding.id;
          markPortfolioShotStale(state, shot.shotId);
        }
      }
    });
  }
}
