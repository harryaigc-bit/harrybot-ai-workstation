import { AssetReferenceService } from '@hairuibo/asset-core';
import { assertPortfolioAssets } from './character-source';
import {
  MIN_TIMELINE_NODE_GAP_SECONDS,
  portfolioSegmentAssetIds,
} from '@hairuibo/portfolio-domain';
import { normalizeTimelinePrecision, roundTimelineSeconds } from './timeline-precision';
import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { CharacterRepository, CharacterService, type Character } from '@hairuibo/character-core';
import { matchCharacterNames, parseSceneOrdinal, promptScriptScenes } from '@hairuibo/prompt-domain';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { StoryService, SceneCharacterReferenceRepository } from '@hairuibo/story-engine';
import {
  appendPortfolioCharacterBinding,
  syncPortfolioCharacterBinding,
} from './character-binding-mutations';
import {
  alignSceneTimelineInState,
  clearSceneSegmentsInState,
  removeSegmentInState,
  type AlignSceneDurationOptions,
  type PlannedSegmentEntities,
} from './scene-duration-plan';
import {
  deleteSceneSnapshotInState,
  overwriteSceneSegmentsInState,
  restoreSceneSnapshotInState,
} from './scene-snapshots';
import {
  extractActivePromptCharacterText,
  findMatchingScriptScene,
} from './segment-material-matching';
import {
  filterActiveProjectAssets,
  listCharacterStateAssetIds,
  listNonTurnaroundCharacterAssetIds,
  loadSceneMaterialCatalog,
  resolveCharacterStateForScene,
  resolveCharacterStateForSegment,
  resolveCharacterStateMaterials,
  resolveSegmentSceneAndPropAssets,
} from './segment-material-resolver';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import {
  createEmptyPortfolioProduction,
  type PortfolioProductionState,
  type PortfolioScope,
  type PortfolioSegment,
} from '@hairuibo/portfolio-domain';
import {
  PortfolioProductionRepository,
  type PersistedPortfolioProduction,
} from './production-repository';
import { conflict, hasSegmentBindings, markSegmentStale } from './production-mutations';
import { insertTimelineNode, removeTimelineNode } from './production-nodes';
function workCharacters(db: Database.Database, projectId: string, workId: string): Character[] {
  const work = db
    .prepare(
      'SELECT collection_id AS collectionId FROM t_work_link WHERE project_id = ? AND story_id = ?',
    )
    .get(projectId, workId) as { collectionId: string | null } | undefined;
  if (work?.collectionId) {
    return new CharacterService(db).listCharacters(projectId, {
      collectionId: work.collectionId,
      archiveFilter: 'ACTIVE',
    });
  }
  const cast = db
    .prepare(
      `SELECT character_id AS characterId FROM t_cast_member WHERE project_id = ? AND story_id = ?
       ORDER BY created_at, id`,
    )
    .all(projectId, workId) as { characterId: string }[];
  const repository = new CharacterRepository(db);
  return cast.flatMap(({ characterId }) => {
    const character = repository.findByIdAndProject(characterId, projectId);
    return character?.archiveStatus === 'ACTIVE' ? [character] : [];
  });
}
function missing(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
    'Portfolio parent is missing.',
  );
}
function resizeSegmentInState(
  state: PortfolioProductionState,
  segmentId: string,
  ticks: number,
): void {
  const segment =
    state.segments.find((item) => item.id === segmentId && item.state === 'ACTIVE') ?? missing();
  const end =
    state.nodes.find((item) => item.id === segment.endNodeId && item.state === 'ACTIVE') ??
    missing();
  const timeline = state.timelines.find((item) => item.id === segment.timelineId) ?? missing();
  const delta = ticks - Math.round(segment.durationSeconds * 10);
  if (delta === 0) return;
  for (const node of state.nodes) {
    if (
      node.timelineId === segment.timelineId &&
      node.state === 'ACTIVE' &&
      node.order >= end.order
    )
      node.timeSeconds = (Math.round(node.timeSeconds * 10) + delta) / 10;
  }
  timeline.totalDurationSeconds = (Math.round(timeline.totalDurationSeconds * 10) + delta) / 10;
  segment.durationSeconds = ticks / 10;
  segment.sourceRevision += 1;
  markSegmentStale(state, segment.id);
}
export class PortfolioProductionService {
  readonly repository: PortfolioProductionRepository;
  private readonly stories: StoryService;
  constructor(
    private readonly db: Database.Database,
    private readonly beforeCommit?: () => void,
    private readonly maximumSegmentSeconds = Number.POSITIVE_INFINITY,
  ) {
    this.repository = new PortfolioProductionRepository(db);
    this.stories = new StoryService(db);
  }
  state(projectId: string): PortfolioProductionState {
    return this.repository.load(projectId)?.state ?? createEmptyPortfolioProduction(projectId);
  }
  mutate(
    projectId: string,
    revision: number,
    change: (state: PortfolioProductionState) => void,
  ): PersistedPortfolioProduction {
    const existing = this.repository.load(projectId);
    if ((existing?.revision ?? 0) !== revision)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
        'Portfolio revision has changed.',
      );
    const next = existing?.state ?? createEmptyPortfolioProduction(projectId);
    return this.db.transaction(() => {
      this.beforeCommit?.();
      normalizeTimelinePrecision(next);
      change(next);
      for (const segment of next.segments) {
        if (
          segment.state === 'ACTIVE' &&
          segment.durationSeconds > this.maximumSegmentSeconds &&
          next.divisions.some((unit) => unit.id === segment.actOrEpisodeId && !unit.detachedAt)
        )
          conflict(`每段时长不能超过 ${this.maximumSegmentSeconds} 秒。`);
      }
      return this.repository.save(projectId, next, revision, this.beforeCommit);
    })();
  }
  workContent(projectId: string, storyId: string): Readonly<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const [key, value] of Object.entries(this.state(projectId))) {
      if (key === 'works' || key === 'divisions' || !Array.isArray(value)) continue;
      const hits = (value as readonly Record<string, unknown>[]).filter(
        (entry) => entry['workId'] === storyId,
      ).length;
      if (hits > 0) counts[key] = hits;
    }
    return counts;
  }
  purgeWork(projectId: string, storyId: string): PersistedPortfolioProduction | null {
    const existing = this.repository.load(projectId);
    if (existing === null || !existing.state.works.some((work) => work.id === storyId)) return null;
    const next = existing.state;
    const owned = (entry: { readonly workId: string }): boolean => entry.workId === storyId;
    const segmentIds = next.segments.filter(owned).map((segment) => segment.id);
    const generationSegmentIds = next.generationSegments
      .filter(owned)
      .map((segment) => segment.generationSegmentId);
    return this.db.transaction(() => {
      this.beforeCommit?.();
      next.divisions = next.divisions.filter((entry) => !owned(entry));
      next.timelines = next.timelines.filter((entry) => !owned(entry));
      next.nodes = next.nodes.filter((entry) => !owned(entry));
      next.segments = next.segments.filter((entry) => !owned(entry));
      next.promptBindings = next.promptBindings.filter((entry) => !owned(entry));
      next.characterBindings = next.characterBindings.filter((entry) => !owned(entry));
      next.shots = next.shots.filter((entry) => !owned(entry));
      next.shotPromptBindings = next.shotPromptBindings.filter((entry) => !owned(entry));
      next.generationSegments = next.generationSegments.filter((entry) => !owned(entry));
      next.packageBindings = next.packageBindings.filter((entry) => !owned(entry));
      next.results = next.results.filter((entry) => !owned(entry));
      if (next.sceneSnapshots) {
        next.sceneSnapshots = next.sceneSnapshots.filter((entry) => !owned(entry));
      }
      next.works = next.works.filter((entry) => entry.id !== storyId);
      const saved = this.repository.save(projectId, next, existing.revision, this.beforeCommit, {
        discardHistory: true,
      });
      for (const table of [
        't_portfolio_character_snapshot',
        't_portfolio_director_revision',
        't_portfolio_generation_plan',
      ])
        this.db
          .prepare(`DELETE FROM ${table} WHERE project_id = ? AND work_id = ?`)
          .run(projectId, storyId);
      const segments = JSON.stringify(segmentIds);
      this.db
        .prepare(
          'DELETE FROM t_portfolio_draft WHERE project_id = ? AND segment_id IN (SELECT value FROM json_each(?))',
        )
        .run(projectId, segments);
      const tasks = `SELECT id FROM t_execution_task WHERE project_id = ? AND (generation_segment_id IN (SELECT value FROM json_each(?)) OR json_extract(task_json, '$.source.workId') = ?)`;
      const generations = JSON.stringify(generationSegmentIds);
      this.db
        .prepare(
          `UPDATE t_execution_task SET retry_of_task_id = NULL WHERE retry_of_task_id IN (${tasks})`,
        )
        .run(projectId, generations, storyId);
      this.db
        .prepare(
          `DELETE FROM t_execution_task WHERE id IN (${tasks})`,
        )
        .run(projectId, generations, storyId);
      if (
        this.db
          .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 't_dailies_take'")
          .get() !== undefined
      ) {
        this.db
          .prepare('DELETE FROM t_dailies_take WHERE project_id = ? AND work_id = ?')
          .run(projectId, storyId);
      }
      return saved;
    })();
  }
  createWork(
    projectId: string,
    revision: number,
    kind: 'MOVIE' | 'SHORT_DRAMA',
    title: string,
  ): PersistedPortfolioProduction {
    return this.mutate(projectId, revision, (state) => {
      const story = this.stories.createStory({ projectId, title });
      state.works.push({ id: story.id, projectId, kind });
    });
  }
  adoptStoryAsWork(
    projectId: string,
    storyId: string,
    kind: 'MOVIE' | 'SHORT_DRAMA',
  ): PersistedPortfolioProduction {
    const existing = this.repository.load(projectId);
    return this.mutate(projectId, existing?.revision ?? 0, (state) => {
      this.stories.getStory(storyId, projectId);
      if (state.works.some((work) => work.id === storyId)) missing();
      state.works.push({ id: storyId, projectId, kind });
    });
  }
  createDivision(
    projectId: string,
    revision: number,
    workId: string,
    title: string,
  ): PersistedPortfolioProduction {
    return this.mutate(projectId, revision, (state) => {
      const work = state.works.find((item) => item.id === workId) ?? missing();
      const act = this.stories.createAct({ projectId, storyId: workId, title });
      state.divisions.push({
        id: act.id,
        projectId,
        workId,
        kind: work.kind === 'MOVIE' ? 'ACT' : 'EPISODE',
      });
    });
  }
  createSegment(
    projectId: string,
    revision: number,
    divisionId: string,
    durationSeconds: number,
  ): PersistedPortfolioProduction {
    durationSeconds = roundTimelineSeconds(durationSeconds);
    if (!Number.isFinite(durationSeconds) || durationSeconds < MIN_TIMELINE_NODE_GAP_SECONDS)
      conflict(`每段时长至少为 ${MIN_TIMELINE_NODE_GAP_SECONDS} 秒。`);
    return this.mutate(projectId, revision, (state) => {
      const division = state.divisions.find((item) => item.id === divisionId) ?? missing();
      const scope: PortfolioScope = {
        projectId,
        workId: division.workId,
        actOrEpisodeId: divisionId,
      };
      let timeline = state.timelines.find((item) => item.actOrEpisodeId === divisionId);
      if (!timeline) {
        timeline = {
          id: randomUUID(),
          ...scope,
          totalDurationSeconds: durationSeconds,
          displayScale: 1,
        };
        state.timelines.push(timeline);
        state.nodes.push({
          id: randomUUID(),
          ...scope,
          timelineId: timeline.id,
          order: 0,
          timeSeconds: 0,
          label: '开始',
          state: 'ACTIVE',
        });
      }
      const nodes = state.nodes
        .filter((node) => node.timelineId === timeline.id && node.state === 'ACTIVE')
        .sort((a, b) => a.order - b.order);
      let start = nodes.at(-1);
      if (!start) {
        start = {
          id: randomUUID(),
          ...scope,
          timelineId: timeline.id,
          order: 0,
          timeSeconds: 0,
          label: '开始',
          state: 'ACTIVE',
        };
        state.nodes.push(start);
        nodes.push(start);
      }
      const end = {
        id: randomUUID(),
        ...scope,
        timelineId: timeline.id,
        order: nodes.length,
        timeSeconds: roundTimelineSeconds(start.timeSeconds + durationSeconds),
        label: `节点${nodes.length + 1}`,
        state: 'ACTIVE' as const,
      };
      state.nodes.push(end);
      timeline.totalDurationSeconds = Math.max(timeline.totalDurationSeconds, end.timeSeconds);
      state.segments.push({
        id: randomUUID(),
        ...scope,
        timelineId: timeline.id,
        startNodeId: start.id,
        endNodeId: end.id,
        ...(division.kind === 'SCENE' ? { sourceSceneId: division.id } : {}),
        order: nodes.length - 1,
        durationSeconds,
        sourceRevision: 1,
        state: 'ACTIVE',
      });
    });
  }
  deleteSegment(
    projectId: string,
    revision: number,
    segmentId: string,
    confirmArchive = false,
  ): PersistedPortfolioProduction {
    return this.mutate(projectId, revision, (state) => {
      const old =
        state.segments.find((item) => item.id === segmentId && item.state === 'ACTIVE') ??
        missing();
      if (!confirmArchive && hasSegmentBindings(state, old.id))
        conflict('This segment has production bindings. Confirm archival to preserve its history.');
      old.state = 'ARCHIVED';
      markSegmentStale(state, old.id);
      const replacement: PortfolioSegment = {
        id: randomUUID(),
        projectId,
        workId: old.workId,
        actOrEpisodeId: old.actOrEpisodeId,
        timelineId: old.timelineId,
        startNodeId: old.startNodeId,
        endNodeId: old.endNodeId,
        order: old.order,
        durationSeconds: old.durationSeconds,
        sourceRevision: 1,
        state: 'ACTIVE',
        previousSegmentIds: [old.id],
      };
      state.segments.push(replacement);
    });
  }
  removeSegment(
    projectId: string,
    revision: number,
    segmentId: string,
    confirmArchive = false,
  ): PersistedPortfolioProduction {
    const existing = this.repository.load(projectId);
    if ((existing?.revision ?? 0) !== revision)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
        'Portfolio revision has changed.',
      );
    const next = existing?.state ?? createEmptyPortfolioProduction(projectId);
    return this.db.transaction(() => {
      this.beforeCommit?.();
      normalizeTimelinePrecision(next);
      const stitch = removeSegmentInState(next, segmentId, confirmArchive);
      return this.repository.save(
        projectId,
        next,
        revision,
        this.beforeCommit,
        stitch ? { removeSegmentStitch: stitch } : {},
      );
    })();
  }
  clearSceneSegments(
    projectId: string,
    revision: number,
    workId: string,
    actOrEpisodeId: string,
    confirmArchive = false,
  ): PersistedPortfolioProduction {
    const existing = this.repository.load(projectId);
    if ((existing?.revision ?? 0) !== revision)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
        'Portfolio revision has changed.',
      );
    const next = existing?.state ?? createEmptyPortfolioProduction(projectId);
    return this.db.transaction(() => {
      this.beforeCommit?.();
      normalizeTimelinePrecision(next);
      const changed = clearSceneSegmentsInState(next, workId, actOrEpisodeId, confirmArchive);
      if (!changed && existing) return existing;
      return this.repository.save(projectId, next, revision, this.beforeCommit);
    })();
  }
  overwriteSceneSegments(
    projectId: string,
    revision: number,
    workId: string,
    actOrEpisodeId: string,
    segmentDurations: readonly number[],
    options: {
      reason?: string;
      maxSegmentSeconds?: number;
      segmentEntities?: readonly PlannedSegmentEntities[];
    } = {},
  ): PersistedPortfolioProduction {
    const existing = this.repository.load(projectId);
    if ((existing?.revision ?? 0) !== revision)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
        'Portfolio revision has changed.',
      );
    const next = existing?.state ?? createEmptyPortfolioProduction(projectId);
    return this.db.transaction(() => {
      this.beforeCommit?.();
      normalizeTimelinePrecision(next);
      overwriteSceneSegmentsInState(next, workId, actOrEpisodeId, segmentDurations, options);
      for (const segment of next.segments) {
        if (
          segment.state === 'ACTIVE' &&
          segment.durationSeconds > this.maximumSegmentSeconds &&
          next.divisions.some((unit) => unit.id === segment.actOrEpisodeId && !unit.detachedAt)
        )
          conflict(`每段时长不能超过 ${this.maximumSegmentSeconds} 秒。`);
      }
      return this.repository.save(projectId, next, revision, this.beforeCommit);
    })();
  }
  restoreSceneSnapshot(
    projectId: string,
    revision: number,
    workId: string,
    actOrEpisodeId: string,
    snapshotId: string,
  ): PersistedPortfolioProduction {
    const existing = this.repository.load(projectId);
    if (!existing || existing.revision !== revision)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
        'Portfolio revision has changed.',
      );
    const next = existing.state;
    return this.db.transaction(() => {
      this.beforeCommit?.();
      normalizeTimelinePrecision(next);
      const restoreSceneSnapshot = restoreSceneSnapshotInState(
        next,
        workId,
        actOrEpisodeId,
        snapshotId,
      );
      if (
        restoreSceneSnapshot.restoredNodeIds.length === 0 &&
        restoreSceneSnapshot.restoredSegmentIds.length === 0
      ) {
        return existing;
      }
      return this.repository.save(projectId, next, revision, this.beforeCommit, {
        restoreSceneSnapshot,
      });
    })();
  }
  deleteSceneSnapshot(
    projectId: string,
    revision: number,
    workId: string,
    actOrEpisodeId: string,
    snapshotId: string,
  ): PersistedPortfolioProduction {
    return this.mutate(projectId, revision, (state) => {
      deleteSceneSnapshotInState(state, workId, actOrEpisodeId, snapshotId);
    });
  }
  addNode(
    projectId: string,
    revision: number,
    segmentId: string,
    timeSeconds: number,
    label: string,
    confirmArchive = false,
  ): PersistedPortfolioProduction {
    return this.mutate(projectId, revision, (state) =>
      insertTimelineNode(
        state,
        segmentId,
        roundTimelineSeconds(timeSeconds),
        label,
        confirmArchive,
      ),
    );
  }
  deleteNode(
    projectId: string,
    revision: number,
    nodeId: string,
    confirmArchive = false,
  ): PersistedPortfolioProduction {
    return this.mutate(projectId, revision, (state) =>
      removeTimelineNode(state, nodeId, confirmArchive),
    );
  }
  resizeSegment(
    projectId: string,
    revision: number,
    segmentId: string,
    durationSeconds: number,
  ): PersistedPortfolioProduction {
    if (!Number.isFinite(durationSeconds) || durationSeconds < MIN_TIMELINE_NODE_GAP_SECONDS)
      conflict(`每段时长至少为 ${MIN_TIMELINE_NODE_GAP_SECONDS} 秒。`);
    const ticks = Math.round(durationSeconds * 10);
    if (!Number.isSafeInteger(ticks)) conflict('时长超出可用范围。');
    return this.mutate(projectId, revision, (state) =>
      resizeSegmentInState(state, segmentId, ticks),
    );
  }
  setSegmentAssets(
    projectId: string,
    revision: number,
    segmentId: string,
    assetIds: string[],
  ): PersistedPortfolioProduction {
    assertPortfolioAssets(this.db, projectId, assetIds);
    return this.mutate(projectId, revision, (state) => {
      const segment =
        state.segments.find((item) => item.id === segmentId && item.state === 'ACTIVE') ??
        missing();
      const previous = portfolioSegmentAssetIds(state, segmentId);
      segment.linkedAssetIds = [...assetIds];
      if (JSON.stringify(previous) !== JSON.stringify(assetIds)) {
        for (const item of state.generationSegments.filter((item) => item.segmentId === segmentId))
          item.status = 'STALE';
        for (const item of state.packageBindings.filter((item) => item.segmentId === segmentId))
          item.status = 'STALE';
      }
    });
  }
  setSegmentFrames(
    projectId: string,
    revision: number,
    segmentId: string,
    patch: {
      shotId?: string;
      firstFrameAssetId?: string | null;
      firstFrameVersionId?: string | null;
      lastFrameAssetId?: string | null;
      lastFrameVersionId?: string | null;
    },
  ): PersistedPortfolioProduction {
    const assetIdsToCheck = [patch.firstFrameAssetId, patch.lastFrameAssetId].filter(
      (id): id is string => typeof id === 'string' && id.trim().length > 0,
    );
    if (assetIdsToCheck.length > 0) {
      assertPortfolioAssets(this.db, projectId, [...new Set(assetIdsToCheck)]);
    }
    return this.mutate(projectId, revision, (state) => {
      const segment =
        state.segments.find((item) => item.id === segmentId && item.state === 'ACTIVE') ??
        missing();
      const target = patch.shotId
        ? (state.shots.find(
            (item) =>
              item.shotId === patch.shotId &&
              item.segmentId === segmentId &&
              item.state === 'ACTIVE',
          ) ?? missing())
        : segment;

      const assignOrClear = (
        key:
          | 'firstFrameAssetId'
          | 'firstFrameVersionId'
          | 'lastFrameAssetId'
          | 'lastFrameVersionId',
        val: string | null | undefined,
      ): void => {
        if (val === undefined) return;
        if (val === null || val === '') {
          delete target[key];
        } else {
          target[key] = val;
        }
      };

      const prevFingerprint = JSON.stringify([
        target.firstFrameAssetId ?? null,
        target.firstFrameVersionId ?? null,
        target.lastFrameAssetId ?? null,
        target.lastFrameVersionId ?? null,
      ]);
      assignOrClear('firstFrameAssetId', patch.firstFrameAssetId);
      assignOrClear('firstFrameVersionId', patch.firstFrameVersionId);
      assignOrClear('lastFrameAssetId', patch.lastFrameAssetId);
      assignOrClear('lastFrameVersionId', patch.lastFrameVersionId);
      if (patch.firstFrameAssetId === null) delete target.firstFrameVersionId;
      if (patch.lastFrameAssetId === null) delete target.lastFrameVersionId;
      const nextFingerprint = JSON.stringify([
        target.firstFrameAssetId ?? null,
        target.firstFrameVersionId ?? null,
        target.lastFrameAssetId ?? null,
        target.lastFrameVersionId ?? null,
      ]);

      if (prevFingerprint !== nextFingerprint) {
        if (patch.shotId) {
          for (const item of state.generationSegments.filter((row) => row.shotId === patch.shotId)) {
            item.status = 'STALE';
          }
          for (const item of state.packageBindings.filter((row) => row.shotId === patch.shotId)) {
            item.status = 'STALE';
          }
        } else {
          for (const item of state.generationSegments.filter((row) => row.segmentId === segmentId)) {
            item.status = 'STALE';
          }
          for (const item of state.packageBindings.filter((row) => row.segmentId === segmentId)) {
            item.status = 'STALE';
          }
        }
      }
    });
  }
  editNode(
    projectId: string,
    revision: number,
    nodeId: string,
    patch: { label?: string; timeSeconds?: number },
  ): PersistedPortfolioProduction {
    return this.mutate(projectId, revision, (state) => {
      const node =
        state.nodes.find((item) => item.id === nodeId && item.state === 'ACTIVE') ?? missing();
      if (patch.label !== undefined) node.label = patch.label;
      if (patch.timeSeconds === undefined) return;
      const time = roundTimelineSeconds(patch.timeSeconds);
      if (node.order === 0) {
        if (time !== node.timeSeconds) conflict('The timeline start time is fixed.');
        return;
      }
      const segment =
        state.segments.find((item) => item.state === 'ACTIVE' && item.endNodeId === nodeId) ??
        missing();
      const start = state.nodes.find((item) => item.id === segment.startNodeId) ?? missing();
      const ticks = Math.round(time * 10) - Math.round(start.timeSeconds * 10);
      if (
        !Number.isFinite(time) ||
        !Number.isSafeInteger(ticks) ||
        ticks < MIN_TIMELINE_NODE_GAP_SECONDS * 10
      )
        conflict(`每段时长至少为 ${MIN_TIMELINE_NODE_GAP_SECONDS} 秒。`);
      resizeSegmentInState(state, segment.id, ticks);
    });
  }
  setTimelineSettings(
    projectId: string,
    revision: number,
    timelineId: string,
    patch: { totalDurationSeconds?: number; displayScale?: 0.6 | 1 | 1.6 },
  ): PersistedPortfolioProduction {
    return this.mutate(projectId, revision, (state) => {
      const timeline = state.timelines.find((item) => item.id === timelineId) ?? missing();
      if (patch.totalDurationSeconds !== undefined)
        timeline.totalDurationSeconds = roundTimelineSeconds(patch.totalDurationSeconds);
      if (patch.displayScale !== undefined) timeline.displayScale = patch.displayScale;
    });
  }
  alignSceneDuration(
    projectId: string,
    revision: number,
    workId: string,
    actOrEpisodeId: string,
    targetDurationSeconds: number,
    options: AlignSceneDurationOptions = {},
  ): PersistedPortfolioProduction {
    const existing = this.repository.load(projectId);
    if ((existing?.revision ?? 0) !== revision)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
        'Portfolio revision has changed.',
      );
    const next = existing?.state ?? createEmptyPortfolioProduction(projectId);
    return this.db.transaction(() => {
      this.beforeCommit?.();
      normalizeTimelinePrecision(next);
      const changed = alignSceneTimelineInState(
        next,
        workId,
        actOrEpisodeId,
        targetDurationSeconds,
        options,
      );
      if (!changed && existing) return existing;
      for (const segment of next.segments) {
        if (
          segment.state === 'ACTIVE' &&
          segment.durationSeconds > this.maximumSegmentSeconds &&
          next.divisions.some((unit) => unit.id === segment.actOrEpisodeId && !unit.detachedAt)
        )
          conflict(`每段时长不能超过 ${this.maximumSegmentSeconds} 秒。`);
      }
      return this.repository.save(projectId, next, revision, this.beforeCommit);
    })();
  }
  async syncSceneAssets(
    projectId: string,
    revision: number,
    workId: string,
    actOrEpisodeId: string,
    targetSegmentId?: string,
  ): Promise<PersistedPortfolioProduction> {
    const existing = this.repository.load(projectId);
    if (!existing || existing.revision !== revision)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION,
        'Portfolio revision has changed.',
      );
    const next = existing.state;
    const division = next.divisions.find(
      (item) =>
        item.id === actOrEpisodeId &&
        item.workId === workId &&
        !item.detachedAt &&
        (item.kind === 'SCENE' || item.kind === 'EPISODE'),
    );
    if (!division) conflict('所选作品集场次不可用或已归档，无法补齐素材。');
    const prompts = await new PromptWorkspaceRepository(this.db).load(projectId);
    const versionById = new Map(
      (prompts?.state.history.core.versions ?? []).map((item) => [item.id, item]),
    );
    const library = workCharacters(this.db, projectId, workId);
    let divisionTitle = '';
    if (division.kind === 'SCENE') {
      try {
        divisionTitle = this.stories.getScene(division.id, projectId).title ?? '';
      } catch {
        divisionTitle = '';
      }
    }
    let scriptId = prompts?.state.selection.scriptId;
    let scriptScene: ReturnType<typeof promptScriptScenes>[number] | undefined;
    try {
      const doc = (this.db
        .prepare(
          `SELECT id FROM t_script_document
           WHERE project_id = ? AND story_id = ? AND status = 'ACTIVE'
           ORDER BY CASE WHEN document_type = 'MAIN' THEN 0 ELSE 1 END, updated_at DESC
           LIMIT 1`,
        )
        .get(projectId, workId) ?? undefined) as { id: string } | undefined;
      if (doc?.id) {
        scriptId = doc.id;
        const rows = this.db
          .prepare(
            `SELECT id, "index", type, text, scene_id AS sceneId
             FROM t_script_block WHERE document_id = ? ORDER BY "index" ASC`,
          )
          .all(doc.id) as {
          id: string;
          index: number;
          type: string;
          text: string;
          sceneId: string | null;
        }[];
        const parsed = promptScriptScenes(rows);
        const targetOrd = parseSceneOrdinal(divisionTitle);
        scriptScene = findMatchingScriptScene(parsed, actOrEpisodeId, targetOrd);
      }
    } catch {
      /* Optional script lookup fallback. */
    }
    const activeLibraryIds = new Set(library.map((item) => item.id));
    const sceneCastIds: string[] = [];
    const pushSceneCast = (characterId: string): void => {
      if (characterId && activeLibraryIds.has(characterId) && !sceneCastIds.includes(characterId)) {
        sceneCastIds.push(characterId);
      }
    };
    if (division.kind === 'SCENE') {
      try {
        for (const ref of new SceneCharacterReferenceRepository(this.db).findByFilter({
          projectId,
          sceneId: actOrEpisodeId,
        }).records) {
          pushSceneCast(ref.characterId);
        }
      } catch {
        /* Optional scene cast lookup. */
      }
    }
    if (scriptScene) {
      const matched = matchCharacterNames(scriptScene.text, library, sceneCastIds);
      for (const character of matched.characters) {
        pushSceneCast(character.id);
      }
    }
    const promptSelectedIds: string[] = [];
    for (const item of prompts?.state.selection.characters ?? []) {
      if (
        item.characterId &&
        activeLibraryIds.has(item.characterId) &&
        !promptSelectedIds.includes(item.characterId)
      ) {
        promptSelectedIds.push(item.characterId);
      }
    }
    const preferredIds = [
      ...sceneCastIds,
      ...promptSelectedIds.filter((id) => !sceneCastIds.includes(id)),
    ];
    const fallbackCastIds = sceneCastIds.length > 0 ? sceneCastIds : promptSelectedIds;
    const promptUnitId =
      prompts?.state.input.kind === 'SCRIPT' ? prompts.state.input.portfolioUnit?.id : undefined;
    const matchesPromptUnit = !promptUnitId || promptUnitId === actOrEpisodeId;
    const explicitStateForCharacter = (characterId: string): string | undefined =>
      matchesPromptUnit
        ? prompts?.state.selection.characters.find((item) => item.characterId === characterId)
            ?.stateId
        : undefined;
    const sceneCatalog = loadSceneMaterialCatalog(this.db, projectId, workId, actOrEpisodeId);
    const sceneHeadingText = [divisionTitle, scriptScene?.title, sceneCatalog.sceneContextText]
      .filter(Boolean)
      .join('\n');
    const sceneFallbackAssets = resolveSegmentSceneAndPropAssets(
      sceneCatalog,
      '',
      sceneHeadingText,
    ).sceneAssetIds;
    const castFallbackAssets = filterActiveProjectAssets(
      this.db,
      projectId,
      fallbackCastIds.flatMap((characterId) => {
        const explicitStateId = explicitStateForCharacter(characterId);
        const chosenState = resolveCharacterStateForScene(this.db, projectId, characterId, {
          ...(explicitStateId ? { explicitStateId } : {}),
          ...(scriptId ? { scriptId } : {}),
          ...(scriptScene?.headingBlockId ? { headingBlockId: scriptScene.headingBlockId } : {}),
          ...(division.kind === 'SCENE' ? { sceneId: actOrEpisodeId } : {}),
        });
        return resolveCharacterStateMaterials(this.db, projectId, characterId, chosenState)
          .turnaroundAssetIds;
      }),
    );
    const nonTurnaroundCharAssetIds = listNonTurnaroundCharacterAssetIds(this.db, projectId);
    const originByVersionId = prompts?.state.history.origins ?? {};
    const isNaturalInput = prompts?.state.input.kind === 'NATURAL_LANGUAGE';
    const naturalBriefText = isNaturalInput
      ? [
          prompts.state.input.kind === 'NATURAL_LANGUAGE' ? prompts.state.input.text : '',
          prompts.state.context?.coreContext.creationText ?? '',
        ]
          .filter(Boolean)
          .join('\n')
      : '';
    const naturalLocationAssetIds =
      isNaturalInput && prompts?.state.selection.locationId
        ? filterActiveProjectAssets(
            this.db,
            projectId,
            sceneCatalog.locations.find((loc) => loc.id === prompts.state.selection.locationId)
              ?.assetIds ?? [],
          )
        : [];
    const naturalSceneAssetIds =
      isNaturalInput && prompts?.state.selection.sceneId
        ? filterActiveProjectAssets(
            this.db,
            projectId,
            new AssetReferenceService(this.db)
              .list(projectId, undefined, 'SCENE', prompts.state.selection.sceneId)
              .references.map((ref) => ref.assetId),
          )
        : [];
    const naturalSubjectBoundAssetIds = (characterId: string): string[] =>
      isNaturalInput
        ? filterActiveProjectAssets(
            this.db,
            projectId,
            (prompts?.state.assetSelections ?? [])
              .filter(
                (item) =>
                  item.owner === 'asset' && item.subjectBindings?.includes(characterId),
              )
              .map((item) => item.id),
          )
        : [];
    const boundPromptAssetIds = new Set(
      (prompts?.state.assetSelections ?? [])
        .filter(
          (item) =>
            item.owner === 'asset' && item.subjectBindings && item.subjectBindings.length > 0,
        )
        .map((item) => item.id),
    );
    const naturalNonCharAssetIds = isNaturalInput
      ? filterActiveProjectAssets(this.db, projectId, [
          ...(prompts?.state.assetSelections ?? [])
            .filter(
              (item) =>
                item.owner === 'asset' &&
                (!item.subjectBindings || item.subjectBindings.length === 0),
            )
            .map((item) => item.id),
          ...(prompts?.state.selection.assets ?? []).filter(
            (id) => !boundPromptAssetIds.has(id),
          ),
        ])
      : [];
    const allActiveSegments = next.segments
      .filter(
        (item) =>
          item.workId === workId &&
          item.actOrEpisodeId === actOrEpisodeId &&
          item.state === 'ACTIVE',
      )
      .sort((a, b) => a.order - b.order);
    const activeSegments = targetSegmentId
      ? allActiveSegments.filter((item) => item.id === targetSegmentId)
      : allActiveSegments;
    if (targetSegmentId && activeSegments.length === 0) {
      conflict('未找到要对齐素材的目标制作段。');
    }
    const behaviorCuesForCharacter = (
      characterId: string,
    ): { name: string; matched?: string; targetStateId?: string }[] =>
      (prompts?.state.context?.characterBehaviors ?? [])
        .filter((cue) => cue.characterId === characterId)
        .map((cue) => ({
          name: cue.name,
          matched: cue.matched,
          ...(cue.targetStateId ? { targetStateId: cue.targetStateId } : {}),
        }));
    let changed = false;
    return this.db.transaction(() => {
      this.beforeCommit?.();
      for (const segment of activeSegments) {
        const adoptedBinding = segment.adoptedPromptBindingId
          ? next.promptBindings.find((item) => item.id === segment.adoptedPromptBindingId)
          : next.promptBindings
              .filter((item) => item.segmentId === segment.id)
              .at(-1);
        const adoptedOrigin = adoptedBinding
          ? originByVersionId[adoptedBinding.promptVersionId]
          : undefined;
        const isNaturalSegment = Boolean(
          isNaturalInput &&
            segment.plannedCharacters === undefined &&
            adoptedBinding?.promptVersionId &&
            (!prompts?.state.director?.resultId ||
              !adoptedOrigin?.resultId ||
              adoptedOrigin.resultId === prompts.state.director.resultId),
        );
        const promptText = adoptedBinding
          ? (versionById.get(adoptedBinding.promptVersionId)?.prompt ?? '')
          : '';
        const naturalSearchText = isNaturalSegment
          ? [promptText, naturalBriefText].filter(Boolean).join('\n')
          : '';
        const segmentTextForMatch = isNaturalSegment
          ? naturalSearchText || scriptScene?.text || ''
          : promptText || scriptScene?.text || '';
        const activePromptCharText = extractActivePromptCharacterText(promptText);
        const promptActionMatchSource =
          activePromptCharText || (segment.plannedCharacters === undefined ? promptText : '');
        const promptActionMatchedChars = promptActionMatchSource
          ? matchCharacterNames(promptActionMatchSource, library, preferredIds).characters
          : [];
        const promptActionMatchedIds = promptActionMatchedChars.map((character) => character.id);
        const plannedCharText = segment.plannedCharacters?.length
          ? segment.plannedCharacters.join('\n')
          : '';
        const plannedMatchedIds = plannedCharText
          ? matchCharacterNames(plannedCharText, library, preferredIds).characters.map(
              (character) => character.id,
            )
          : [];
        const ensureCharacterBindingsForSegment = (
          characterIds: readonly string[],
          usage: string,
        ): void => {
          for (const characterId of characterIds) {
            const exists = next.characterBindings.some(
              (item) =>
                item.segmentId === segment.id &&
                item.characterId === characterId &&
                item.state !== 'ARCHIVED',
            );
            if (exists) continue;
            const explicitId = explicitStateForCharacter(characterId);
            const charCues = behaviorCuesForCharacter(characterId);
            const stateSelection = resolveCharacterStateForSegment(this.db, projectId, characterId, {
              ...(explicitId ? { explicitStateId: explicitId } : {}),
              ...(scriptId ? { scriptId } : {}),
              ...(scriptScene?.headingBlockId
                ? { headingBlockId: scriptScene.headingBlockId }
                : {}),
              ...(division.kind === 'SCENE' ? { sceneId: actOrEpisodeId } : {}),
              segmentText: segmentTextForMatch,
              ...(charCues.length > 0 ? { behaviorCues: charCues } : {}),
            });
            const materials = resolveCharacterStateMaterials(
              this.db,
              projectId,
              characterId,
              stateSelection.stateId,
              stateSelection.extraStateIds,
            );
            const explicitAssets = isNaturalSegment
              ? naturalSubjectBoundAssetIds(characterId)
              : [];
            const primaryAssets = filterActiveProjectAssets(this.db, projectId, [
              ...explicitAssets,
              ...materials.primaryAssetIds,
            ]);
            const costumeAssets = filterActiveProjectAssets(this.db, projectId, materials.costumeAssetIds);
            const propAssets = filterActiveProjectAssets(this.db, projectId, materials.propAssetIds);
            const libChar = library.find((entry) => entry.id === characterId);
            appendPortfolioCharacterBinding(this.db, next, segment.id, characterId, {
              role: [libChar?.roleLabel, libChar?.identity].filter(Boolean).join(' · ') || '出场角色',
              usage,
              selectedAssetIds: primaryAssets,
              ...(costumeAssets.length > 0 ? { costumeAssetIds: costumeAssets } : {}),
              ...(propAssets.length > 0 ? { propAssetIds: propAssets } : {}),
              ...(stateSelection.stateId ? { stateId: stateSelection.stateId } : {}),
            });
            changed = true;
          }
        };
        const hasExplicitSegmentCast =
          segment.plannedCharacters !== undefined || promptText.trim().length > 0;
        const prunedCharacterIds: string[] = [];
        if (isNaturalSegment) {
          const matchedNaturalIds = naturalSearchText
            ? matchCharacterNames(naturalSearchText, library, preferredIds).characters.map(
                (character) => character.id,
              )
            : [];
          const desiredNaturalCharIds = [...new Set([...matchedNaturalIds, ...promptSelectedIds])];
          if (desiredNaturalCharIds.length > 0) {
            ensureCharacterBindingsForSegment(desiredNaturalCharIds, '创作引用');
          }
        } else if (hasExplicitSegmentCast) {
          const matchedIds = new Set<string>([
            ...plannedMatchedIds,
            ...promptActionMatchedIds,
          ]);
          if (
            Array.isArray(segment.plannedCharacters) &&
            segment.plannedCharacters.length === 0 &&
            promptActionMatchedChars.length > 0
          ) {
            segment.plannedCharacters = promptActionMatchedChars.map((c) => c.name);
            changed = true;
          }
          if (matchedIds.size > 0) {
            ensureCharacterBindingsForSegment([...matchedIds], '剧本出场');
          }
          for (const binding of next.characterBindings) {
            if (binding.segmentId !== segment.id || binding.state === 'ARCHIVED') continue;
            if (matchedIds.has(binding.characterId)) continue;
            if (
              binding.usage === '本场出场' ||
              (segment.plannedCharacters !== undefined && binding.usage === '剧本出场')
            ) {
              binding.state = 'ARCHIVED';
              prunedCharacterIds.push(binding.characterId);
              changed = true;
            }
          }
        } else {
          const hasExistingBindings = next.characterBindings.some(
            (item) => item.segmentId === segment.id && item.state !== 'ARCHIVED',
          );
          if (!hasExistingBindings && fallbackCastIds.length > 0) {
            ensureCharacterBindingsForSegment(fallbackCastIds, '本场出场');
          }
        }
        const segBindings = next.characterBindings.filter(
          (item) => item.segmentId === segment.id && item.state !== 'ARCHIVED',
        );
        const segCharAssetIds: string[] = [];
        for (const binding of segBindings) {
          const charExists = library.some((item) => item.id === binding.characterId);
          if (!charExists) continue;
          const charCues = behaviorCuesForCharacter(binding.characterId);
          const fallbackExplicitState =
            binding.stateId ?? explicitStateForCharacter(binding.characterId);
          const stateSelection = resolveCharacterStateForSegment(
            this.db,
            projectId,
            binding.characterId,
            {
              ...(fallbackExplicitState ? { explicitStateId: fallbackExplicitState } : {}),
              ...(scriptId ? { scriptId } : {}),
              ...(scriptScene?.headingBlockId
                ? { headingBlockId: scriptScene.headingBlockId }
                : {}),
              ...(division.kind === 'SCENE' ? { sceneId: actOrEpisodeId } : {}),
              segmentText: segmentTextForMatch,
              ...(charCues.length > 0 ? { behaviorCues: charCues } : {}),
            },
          );
          const materials = resolveCharacterStateMaterials(
            this.db,
            projectId,
            binding.characterId,
            stateSelection.stateId,
            stateSelection.extraStateIds,
          );
          const explicitAssets = isNaturalSegment
            ? naturalSubjectBoundAssetIds(binding.characterId)
            : [];
          const primaryAssets = filterActiveProjectAssets(this.db, projectId, [
            ...explicitAssets,
            ...materials.primaryAssetIds,
          ]);
          const turnaroundAssets = filterActiveProjectAssets(
            this.db,
            projectId,
            materials.turnaroundAssetIds,
          );
          const costumeAssets = filterActiveProjectAssets(this.db, projectId, materials.costumeAssetIds);
          const propAssets = filterActiveProjectAssets(this.db, projectId, materials.propAssetIds);
          if (
            syncPortfolioCharacterBinding(this.db, next, binding, {
              ...(stateSelection.stateId ? { stateId: stateSelection.stateId } : {}),
              selectedAssetIds: primaryAssets,
              costumeAssetIds: costumeAssets,
              propAssetIds: propAssets,
              replaceSelectedAssets: primaryAssets.length > 0,
            })
          ) {
            changed = true;
          }
          for (const tid of turnaroundAssets) {
            if (!segCharAssetIds.includes(tid)) segCharAssetIds.push(tid);
          }
        }
        const hasPlannedEntities =
          segment.plannedCharacters !== undefined ||
          segment.plannedScenes !== undefined ||
          segment.plannedProps !== undefined;
        const segSceneAndProp = resolveSegmentSceneAndPropAssets(
          sceneCatalog,
          isNaturalSegment ? naturalSearchText : promptText,
          sceneHeadingText,
          {
            ...(segment.plannedScenes !== undefined ? { scenes: segment.plannedScenes } : {}),
            ...(segment.plannedProps !== undefined ? { props: segment.plannedProps } : {}),
          },
        );
        const resolved = filterActiveProjectAssets(this.db, projectId, [
          ...segCharAssetIds,
          ...segSceneAndProp.sceneAssetIds,
          ...segSceneAndProp.propAssetIds,
          ...(isNaturalSegment
            ? [...naturalLocationAssetIds, ...naturalSceneAssetIds, ...naturalNonCharAssetIds]
            : []),
        ]);
        const desired =
          resolved.length > 0 || hasPlannedEntities
            ? resolved
            : filterActiveProjectAssets(this.db, projectId, [
                ...sceneFallbackAssets,
                ...castFallbackAssets,
              ]);
        const activeCharAssetSet = new Set(segCharAssetIds);
        const supersededCharAssets = new Set<string>(nonTurnaroundCharAssetIds);
        for (const characterId of [
          ...segBindings.map((binding) => binding.characterId),
          ...prunedCharacterIds,
        ]) {
          for (const candidateId of listCharacterStateAssetIds(this.db, projectId, characterId)) {
            if (!activeCharAssetSet.has(candidateId)) {
              supersededCharAssets.add(candidateId);
            }
          }
        }
        const desiredSet = new Set(desired);
        const supersededWorkEntryAssets = new Set<string>();
        for (const matchedEntry of [
          ...segSceneAndProp.matchedScenes,
          ...segSceneAndProp.matchedProps,
          ...segSceneAndProp.matchedCostumes,
        ]) {
          if (matchedEntry.variants && matchedEntry.variants.length > 1) {
            for (const variant of matchedEntry.variants) {
              if (!desiredSet.has(variant.assetId)) {
                supersededWorkEntryAssets.add(variant.assetId);
              }
            }
          }
        }
        const existingLinked = segment.linkedAssetIds ?? [];
        const cleanedExisting = existingLinked.filter(
          (id) => !supersededCharAssets.has(id) && !supersededWorkEntryAssets.has(id),
        );
        const mergedLinked = [...cleanedExisting];
        for (const id of desired) {
          if (!mergedLinked.includes(id)) mergedLinked.push(id);
        }
        if (JSON.stringify(mergedLinked) !== JSON.stringify(existingLinked)) {
          segment.linkedAssetIds = mergedLinked;
          changed = true;
        }
      }
      if (!changed) return existing;
      return this.repository.save(projectId, next, revision, this.beforeCommit);
    })();
  }
  async reconcileMissingPromptCharacters(
    projectId: string,
    revision: number,
    options?: {
      readonly workId?: string;
      readonly actOrEpisodeId?: string;
      readonly segmentId?: string;
    },
  ): Promise<PersistedPortfolioProduction | null> {
    const existing = this.repository.load(projectId);
    if (!existing) return null;
    if (existing.revision !== revision) return existing;
    const prompts = await new PromptWorkspaceRepository(this.db).load(projectId);
    const versions = prompts?.state.history.core.versions ?? [];
    if (versions.length === 0) return existing;
    const versionById = new Map(versions.map((item) => [item.id, item]));
    const libraries = new Map<string, ReturnType<typeof workCharacters>>();
    const libraryFor = (workId: string): ReturnType<typeof workCharacters> => {
      const cached = libraries.get(workId);
      if (cached) return cached;
      const library = workCharacters(this.db, projectId, workId);
      libraries.set(workId, library);
      return library;
    };
    const next = structuredClone(existing.state);
    const activeDivisions = new Map(
      next.divisions
        .filter(
          (unit) =>
            !unit.detachedAt &&
            (unit.kind === 'SCENE' || unit.kind === 'EPISODE') &&
            (!options?.workId || unit.workId === options.workId) &&
            (!options?.actOrEpisodeId || unit.id === options.actOrEpisodeId),
        )
        .map((unit) => [unit.id, unit]),
    );
    if (activeDivisions.size === 0) return existing;
    const existingPairKeys = new Set(
      next.characterBindings.map((item) => `${item.segmentId}:${item.characterId}`),
    );
    const parsedScriptCache = new Map<
      string,
      { scriptId: string; scenes: ReturnType<typeof promptScriptScenes> } | null
    >();
    const loadScriptForWork = (workId: string) => {
      if (parsedScriptCache.has(workId)) return parsedScriptCache.get(workId) ?? null;
      try {
        const doc = this.db
          .prepare(
            `SELECT id FROM t_script_document
             WHERE project_id = ? AND story_id = ? AND status = 'ACTIVE'
             ORDER BY CASE WHEN document_type = 'MAIN' THEN 0 ELSE 1 END, updated_at DESC
             LIMIT 1`,
          )
          .get(projectId, workId) as { id: string } | undefined;
        if (!doc?.id) {
          parsedScriptCache.set(workId, null);
          return null;
        }
        const rows = this.db
          .prepare(
            `SELECT id, "index", type, text, scene_id AS sceneId
             FROM t_script_block WHERE document_id = ? ORDER BY "index" ASC`,
          )
          .all(doc.id) as {
          id: string;
          index: number;
          type: string;
          text: string;
          sceneId: string | null;
        }[];
        const parsed = { scriptId: doc.id, scenes: promptScriptScenes(rows) };
        parsedScriptCache.set(workId, parsed);
        return parsed;
      } catch {
        parsedScriptCache.set(workId, null);
        return null;
      }
    };
    const scriptSceneForDivision = (
      workId: string,
      division: { readonly id: string; readonly kind: string },
    ): { readonly scriptId?: string; readonly headingBlockId?: string } => {
      const loaded = loadScriptForWork(workId);
      if (!loaded) return {};
      let title = '';
      if (division.kind === 'SCENE') {
        try {
          title = this.stories.getScene(division.id, projectId).title ?? '';
        } catch {
          title = '';
        }
      }
      const matched = findMatchingScriptScene(loaded.scenes, division.id, parseSceneOrdinal(title));
      return {
        scriptId: loaded.scriptId,
        ...(matched?.headingBlockId ? { headingBlockId: matched.headingBlockId } : {}),
      };
    };
    let changed = false;
    for (const segment of next.segments) {
      if (segment.state !== 'ACTIVE') continue;
      if (options?.segmentId && segment.id !== options.segmentId) continue;
      const division = activeDivisions.get(segment.actOrEpisodeId);
      if (!division) continue;
      const adoptedBinding = segment.adoptedPromptBindingId
        ? next.promptBindings.find(
            (item) => item.id === segment.adoptedPromptBindingId && item.state !== 'ARCHIVED',
          )
        : next.promptBindings
            .filter((item) => item.segmentId === segment.id && item.state !== 'ARCHIVED')
            .at(-1);
      if (!adoptedBinding) continue;
      const promptText = versionById.get(adoptedBinding.promptVersionId)?.prompt ?? '';
      const activeText = extractActivePromptCharacterText(promptText);
      if (!activeText) continue;
      const library = libraryFor(division.workId);
      const matchedChars = matchCharacterNames(activeText, library).characters;
      if (matchedChars.length === 0) continue;
      const missingChars = matchedChars.filter(
        (char) => !existingPairKeys.has(`${segment.id}:${char.id}`),
      );
      if (missingChars.length === 0) continue;
      const scriptMeta = scriptSceneForDivision(division.workId, division);
      for (const char of missingChars) {
        const stateSelection = resolveCharacterStateForSegment(this.db, projectId, char.id, {
          ...(scriptMeta.scriptId ? { scriptId: scriptMeta.scriptId } : {}),
          ...(scriptMeta.headingBlockId ? { headingBlockId: scriptMeta.headingBlockId } : {}),
          ...(division.kind === 'SCENE' ? { sceneId: division.id } : {}),
          segmentText: promptText,
        });
        const materials = resolveCharacterStateMaterials(
          this.db,
          projectId,
          char.id,
          stateSelection.stateId,
          stateSelection.extraStateIds,
        );
        const primaryAssets = filterActiveProjectAssets(this.db, projectId, materials.primaryAssetIds);
        const costumeAssets = filterActiveProjectAssets(this.db, projectId, materials.costumeAssetIds);
        const propAssets = filterActiveProjectAssets(this.db, projectId, materials.propAssetIds);
        const libChar = library.find((entry) => entry.id === char.id);
        appendPortfolioCharacterBinding(this.db, next, segment.id, char.id, {
          role: [libChar?.roleLabel, libChar?.identity].filter(Boolean).join(' · ') || '出场角色',
          usage: '剧本出场',
          selectedAssetIds: primaryAssets,
          ...(costumeAssets.length > 0 ? { costumeAssetIds: costumeAssets } : {}),
          ...(propAssets.length > 0 ? { propAssetIds: propAssets } : {}),
          ...(stateSelection.stateId ? { stateId: stateSelection.stateId } : {}),
        });
        existingPairKeys.add(`${segment.id}:${char.id}`);
        if (
          Array.isArray(segment.plannedCharacters) &&
          !segment.plannedCharacters.includes(char.name)
        ) {
          segment.plannedCharacters = [...segment.plannedCharacters, char.name];
        }
        changed = true;
      }
    }
    if (!changed) return existing;
    return this.db.transaction(() => {
      this.beforeCommit?.();
      return this.repository.save(projectId, next, revision, this.beforeCommit);
    })();
  }
}
