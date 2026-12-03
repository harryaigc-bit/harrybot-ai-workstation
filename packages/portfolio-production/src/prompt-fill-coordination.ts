import { randomUUID } from 'node:crypto';
import { nowIso } from '@hairuibo/database';
import type { PortfolioProductionState, PortfolioSegment } from '@hairuibo/portfolio-domain';
import type { PromptWorkspaceState } from '@hairuibo/prompt-domain';
import { conflict } from './production-mutations';
import { bindPortfolioPrompt } from './prompt-binding-mutations';
import { portfolioSegmentIsEmpty } from './prompt-fill-layout';
import { ensureSceneSegmentsForFill } from './scene-duration-plan';
import { overwriteSceneSegmentsInState } from './scene-snapshots';
import { appendPortfolioShot, markPortfolioShotStale } from './shot-mutations';
import { roundTimelineSeconds } from './timeline-precision';

export type PromptFillMode = 'auto' | 'update-existing' | 'append' | 'overwrite';

export interface SceneFillGroupBase {
  preferredSegmentId?: string;
  durationSeconds: number;
}

function durationMatches(a: number, b: number): boolean {
  return Math.abs(roundTimelineSeconds(a) - roundTimelineSeconds(b)) <= 0.15;
}

function formatDurationsSummary(durations: readonly number[]): string {
  return durations.map((d) => `${roundTimelineSeconds(d)}s`).join(' / ');
}

function findMatchingInPlaceTargets(
  activeSceneSegments: readonly PortfolioSegment[],
  groups: readonly SceneFillGroupBase[],
): PortfolioSegment[] | null {
  if (activeSceneSegments.length === 0 || groups.length === 0) return null;
  if (groups.every((group) => group.preferredSegmentId !== undefined)) {
    const used = new Set<string>();
    const preferred: PortfolioSegment[] = [];
    for (const group of groups) {
      const target = activeSceneSegments.find(
        (seg) => seg.id === group.preferredSegmentId && !used.has(seg.id),
      );
      if (!target) break;
      used.add(target.id);
      preferred.push(target);
    }
    if (preferred.length === groups.length) return preferred;
  }
  if (
    activeSceneSegments.length === groups.length &&
    activeSceneSegments.every((seg, idx) => durationMatches(seg.durationSeconds, groups[idx]!.durationSeconds))
  ) {
    return [...activeSceneSegments];
  }
  return null;
}

/**
 * Coordinates how a compiled prompt result (V1..VN) maps onto a scene timeline:
 * - Empty scenes: align/reuse exact segment slots.
 * - Occupied scenes matching layout (same segments/durations): update in-place across versions (no duplicate segments).
 * - Occupied scenes with mismatched layout: reject unless `mode === 'append'`, preventing accidental duplication.
 */
export function resolveSceneFillTargets<T extends SceneFillGroupBase>(input: {
  state: PortfolioProductionState;
  workId: string;
  actOrEpisodeId: string;
  groups: readonly T[];
  owned: ReadonlySet<string>;
  alreadyPlaced: boolean;
  groupSegmentsIfPlaced: readonly (string | null)[];
  planCoversAllClips: boolean;
  plannedCoversAllClips: boolean;
  mode?: PromptFillMode;
}): { placed: (T & { target: PortfolioSegment })[]; inPlaceUpdate: boolean } {
  const {
    state,
    workId,
    actOrEpisodeId,
    groups,
    owned,
    alreadyPlaced,
    groupSegmentsIfPlaced,
    planCoversAllClips,
    plannedCoversAllClips,
    mode = 'auto',
  } = input;

  if (alreadyPlaced) {
    return {
      inPlaceUpdate: false,
      placed: groups.map((group, groupIdx) => {
        const segmentId = groupSegmentsIfPlaced[groupIdx]!;
        const target = state.segments.find(
          (segment) => segment.id === segmentId && segment.state === 'ACTIVE',
        );
        if (!target) conflict('原制作段已变化，未补回角色与素材。');
        return { ...group, target };
      }),
    };
  }

  const activeSceneSegments = state.segments
    .filter(
      (segment) =>
        segment.workId === workId &&
        segment.actOrEpisodeId === actOrEpisodeId &&
        segment.state === 'ACTIVE',
    )
    .sort((a, b) => a.order - b.order);

  const candidates = activeSceneSegments.filter(
    (segment) => owned.has(segment.id) || portfolioSegmentIsEmpty(state, segment.id),
  );

  const matchEmptyCandidates = (): (T & { target: PortfolioSegment })[] | null => {
    const usedIds = new Set<string>();
    const out: (T & { target: PortfolioSegment })[] = [];
    for (const group of groups) {
      let target =
        group.preferredSegmentId !== undefined && !usedIds.has(group.preferredSegmentId)
          ? candidates.find((candidate) => candidate.id === group.preferredSegmentId)
          : undefined;
      if (!target) {
        target =
          candidates.find(
            (candidate) =>
              !usedIds.has(candidate.id) &&
              Math.abs(candidate.durationSeconds - group.durationSeconds) <= 0.002,
          ) ??
          candidates.find(
            (candidate) =>
              !usedIds.has(candidate.id) &&
              candidate.durationSeconds + 0.002 >= group.durationSeconds,
          );
      }
      if (!target) return null;
      usedIds.add(target.id);
      out.push({ ...group, target });
    }
    return out;
  };

  const allEmpty = activeSceneSegments.every((segment) => portfolioSegmentIsEmpty(state, segment.id));

  if (owned.size === 0 && mode === 'overwrite') {
    const { segments: created } = overwriteSceneSegmentsInState(
      state,
      workId,
      actOrEpisodeId,
      groups.map((group) => group.durationSeconds),
      { reason: '保存覆盖前自动备份' },
    );
    return {
      inPlaceUpdate: false,
      placed: groups.map((group, idx) => ({ ...group, target: created[idx]! })),
    };
  }

  if (
    owned.size === 0 &&
    mode !== 'append' &&
    groups.every((group) => group.preferredSegmentId !== undefined)
  ) {
    const preferredTargets = findMatchingInPlaceTargets(activeSceneSegments, groups);
    if (preferredTargets) {
      return {
        inPlaceUpdate: true,
        placed: groups.map((group, idx) => ({ ...group, target: preferredTargets[idx]! })),
      };
    }
  }

  if (owned.size === 0 && allEmpty) {
    const exactMatch =
      activeSceneSegments.length === groups.length &&
      activeSceneSegments.every((segment, idx) =>
        durationMatches(segment.durationSeconds, groups[idx]!.durationSeconds),
      );
    const targets = exactMatch
      ? activeSceneSegments
      : ensureSceneSegmentsForFill(
          state,
          workId,
          actOrEpisodeId,
          groups.map((group) => group.durationSeconds),
        );
    return {
      inPlaceUpdate: false,
      placed: groups.map((group, idx) => ({ ...group, target: targets[idx]! })),
    };
  }

  if (owned.size === 0 && !allEmpty) {
    const inPlaceTargets =
      mode !== 'append' ? findMatchingInPlaceTargets(activeSceneSegments, groups) : null;
    if (inPlaceTargets) {
      return {
        inPlaceUpdate: true,
        placed: groups.map((group, idx) => ({ ...group, target: inPlaceTargets[idx]! })),
      };
    }

    if (mode === 'append' || (planCoversAllClips && mode === 'auto')) {
      const matched = matchEmptyCandidates();
      if (matched) return { inPlaceUpdate: false, placed: matched };
      if (mode === 'append' || plannedCoversAllClips) {
        const created = ensureSceneSegmentsForFill(
          state,
          workId,
          actOrEpisodeId,
          groups.map((group) => group.durationSeconds),
        );
        return {
          inPlaceUpdate: false,
          placed: groups.map((group, idx) => ({ ...group, target: created[idx]! })),
        };
      }
    }

    const curDurs = formatDurationsSummary(activeSceneSegments.map((s) => s.durationSeconds));
    const newDurs = formatDurationsSummary(groups.map((g) => g.durationSeconds));
    conflict(
      `当前场已有 ${activeSceneSegments.length} 个已制作段（${curDurs}），与本次提示词的 ${groups.length} 个分段（${newDurs}）不一致，未覆盖也未重复追加。请先调整分段，或在保存时明确选择「追加到现有段之后」。`,
    );
  }

  const matched = matchEmptyCandidates();
  if (!matched) {
    conflict(
      `当前场需要 ${groups.length} 个时长足够的空白段，当前可用 ${candidates.length} 个；已有内容保持不变。`,
    );
  }
  return { inPlaceUpdate: false, placed: matched };
}

/** Binds and adopts a prompt version onto a segment, reusing existing shots in in-place multi-version saves. */
export function bindPromptVersionToSegment(input: {
  state: PortfolioProductionState;
  promptsState: PromptWorkspaceState;
  projectId: string;
  workId: string;
  actOrEpisodeId: string;
  target: PortfolioSegment;
  shot: { id: string };
  versionId: string;
  resultId: string;
  sourceFingerprint: string;
  itemIndex: number;
  globalShotCounter: number;
  inPlaceUpdate: boolean;
  reservedShotIds?: ReadonlySet<string>;
}): string {
  const {
    state,
    promptsState,
    projectId,
    workId,
    actOrEpisodeId,
    target,
    shot,
    versionId,
    resultId,
    sourceFingerprint,
    itemIndex,
    globalShotCounter,
    inPlaceUpdate,
  } = input;

  const binding = bindPortfolioPrompt(state, promptsState, target.id, versionId, {
    adopt: itemIndex === 0 && (inPlaceUpdate || !target.adoptedPromptBindingId),
    confirmReplace: inPlaceUpdate,
  });

  const activeShotsInSegment = state.shots
    .filter((item) => item.segmentId === target.id && item.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);
  const available = activeShotsInSegment.filter((item) => !input.reservedShotIds?.has(item.shotId));
  const reusableShot = inPlaceUpdate
    ? (available.find((item) => item.coreShotId === shot.id) ??
      available.find(
        (item) =>
          item.order === itemIndex &&
          !item.manualConfirmed &&
          !item.linkedAssetIds.length &&
          !item.directorRevisionId &&
          !state.generationSegments.some((generation) => generation.shotId === item.shotId),
      ))
    : undefined;

  if (reusableShot) {
    if (reusableShot.adoptedShotPromptBindingId !== undefined) {
      const active = state.shotPromptBindings.find((link) => link.id === reusableShot.adoptedShotPromptBindingId);
      if (active?.promptBindingId !== binding.id) markPortfolioShotStale(state, reusableShot.shotId);
    }
    reusableShot.coreShotId = shot.id;
    const existingLink = state.shotPromptBindings.find(
      (link) => link.shotId === reusableShot.shotId && link.promptBindingId === binding.id,
    );
    if (existingLink) {
      reusableShot.adoptedShotPromptBindingId = existingLink.id;
      return reusableShot.shotId;
    }
    const linkId = randomUUID();
    state.shotPromptBindings.push({
      id: linkId,
      projectId,
      workId,
      actOrEpisodeId,
      segmentId: target.id,
      shotId: reusableShot.shotId,
      promptBindingId: binding.id,
      provenance: {
        sourceId: binding.id,
        sourceRevision: binding.provenance.sourceRevision,
        createdAt: nowIso(),
        confirmed: true,
      },
    });
    reusableShot.adoptedShotPromptBindingId = linkId;
    return reusableShot.shotId;
  }

  const shotRecord = appendPortfolioShot(state, target.id, `镜头${globalShotCounter}`, {
    coreShotId: shot.id,
    provenance: {
      sourceId: shot.id,
      sourceRevision: resultId,
      sourceFingerprint,
      createdAt: nowIso(),
      confirmed: true,
    },
  });
  const linkId = randomUUID();
  state.shotPromptBindings.push({
    id: linkId,
    projectId,
    workId,
    actOrEpisodeId,
    segmentId: target.id,
    shotId: shotRecord.shotId,
    promptBindingId: binding.id,
    provenance: {
      sourceId: binding.id,
      sourceRevision: binding.provenance.sourceRevision,
      createdAt: nowIso(),
      confirmed: true,
    },
  });
  shotRecord.adoptedShotPromptBindingId = linkId;
  return shotRecord.shotId;
}
