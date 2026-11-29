import { randomUUID } from 'node:crypto';
import {
  MAX_TIMELINE_SEGMENT_SECONDS,
  MIN_TIMELINE_NODE_GAP_SECONDS,
  type PortfolioProductionState,
  type PortfolioScope,
  type PortfolioSegment,
  type TimelineNode,
} from '@hairuibo/portfolio-domain';
import { portfolioSegmentIsEmpty } from './prompt-fill-layout';
import type { PortfolioRemoveSegmentStitch } from './production-history';
import { conflict, hasSegmentBindings, markSegmentStale } from './production-mutations';
import { captureSceneSnapshotInState } from './scene-snapshots';
import { roundTimelineSeconds } from './timeline-precision';

/** MiniMax H3 native clip ceiling in seconds (matches Director Core H3 skill limit). */
export const H3_MAX_SEGMENT_SECONDS = 15;

/**
 * Splits `totalSeconds` into sequential segment durations inside `[5.0, maxSegmentSeconds]`
 * whose sum matches `totalSeconds` at exact 0.1s precision.
 */
export function planH3SegmentDurations(
  totalSeconds: number,
  maxSegmentSeconds = H3_MAX_SEGMENT_SECONDS,
): number[] {
  const minTicks = Math.round(MIN_TIMELINE_NODE_GAP_SECONDS * 10);
  const clampedMax = Math.min(
    MAX_TIMELINE_SEGMENT_SECONDS,
    Math.max(MIN_TIMELINE_NODE_GAP_SECONDS, maxSegmentSeconds),
  );
  const maxTicks = Math.round(clampedMax * 10);
  const totalTicks = Math.round(totalSeconds * 10);
  if (!Number.isFinite(totalSeconds) || !Number.isSafeInteger(totalTicks) || totalTicks < minTicks) {
    conflict(`目标总时长至少为 ${MIN_TIMELINE_NODE_GAP_SECONDS} 秒。`);
  }
  if (totalTicks <= maxTicks) {
    return [totalTicks / 10];
  }
  const full = Math.floor(totalTicks / maxTicks);
  const rem = totalTicks % maxTicks;
  if (rem === 0) {
    return Array.from({ length: full }, () => maxTicks / 10);
  }
  if (rem >= minTicks) {
    return [...Array.from({ length: full }, () => maxTicks / 10), rem / 10];
  }
  // Balance the last full chunk with the remainder so every chunk is >= 5.0s and <= maxSegmentSeconds.
  const combined = maxTicks + rem;
  const firstTail = Math.ceil(combined / 2);
  const secondTail = combined - firstTail;
  return [
    ...Array.from({ length: Math.max(0, full - 1) }, () => maxTicks / 10),
    firstTail / 10,
    secondTail / 10,
  ];
}

export interface PlannedSegmentEntities {
  readonly characters?: readonly string[];
  readonly scenes?: readonly string[];
  readonly props?: readonly string[];
}

function sanitizeEntityArray(raw: readonly string[] | undefined): string[] | undefined {
  if (raw === undefined) return undefined;
  const out: string[] = [];
  for (const item of raw) {
    const trimmed = item.trim();
    if (!trimmed || out.includes(trimmed)) continue;
    out.push(trimmed);
  }
  return out;
}

/** Writes normalized planned entities onto a segment and returns true when anything changed. */
export function applyPlannedEntitiesToSegment(
  segment: PortfolioSegment,
  entities: PlannedSegmentEntities | undefined,
): boolean {
  if (!entities) return false;
  let changed = false;
  const pairs = [
    ['plannedCharacters', sanitizeEntityArray(entities.characters)],
    ['plannedScenes', sanitizeEntityArray(entities.scenes)],
    ['plannedProps', sanitizeEntityArray(entities.props)],
  ] as const;
  for (const [key, nextVal] of pairs) {
    if (nextVal === undefined) continue;
    const prevVal = segment[key];
    if (JSON.stringify(prevVal) !== JSON.stringify(nextVal)) {
      segment[key] = nextVal;
      changed = true;
    }
  }
  return changed;
}

function appendPlannedSegments(
  state: PortfolioProductionState,
  scope: PortfolioScope,
  timelineId: string,
  fromNode: TimelineNode,
  durations: readonly number[],
  previousSegmentIds: readonly string[],
  sourceSceneId?: string,
  segmentEntities?: readonly PlannedSegmentEntities[],
): PortfolioSegment[] {
  let prev = fromNode;
  let cursorTicks = Math.round(fromNode.timeSeconds * 10);
  let nodeSerial =
    state.nodes.filter((item) => item.timelineId === timelineId && item.state === 'ACTIVE')
      .length + 1;
  const created: PortfolioSegment[] = [];
  for (const [index, durationSeconds] of durations.entries()) {
    const durTicks = Math.round(durationSeconds * 10);
    cursorTicks += durTicks;
    const nextNode: TimelineNode = {
      id: randomUUID(),
      ...scope,
      timelineId,
      order: 0,
      timeSeconds: cursorTicks / 10,
      label: `节点${nodeSerial++}`,
      state: 'ACTIVE',
    };
    state.nodes.push(nextNode);
    const segment: PortfolioSegment = {
      id: randomUUID(),
      ...scope,
      timelineId,
      startNodeId: prev.id,
      endNodeId: nextNode.id,
      order: 0,
      durationSeconds: durTicks / 10,
      sourceRevision: 1,
      state: 'ACTIVE',
      ...(sourceSceneId ? { sourceSceneId } : {}),
      ...(previousSegmentIds.length ? { previousSegmentIds: [...previousSegmentIds] } : {}),
    };
    applyPlannedEntitiesToSegment(segment, segmentEntities?.[index]);
    state.segments.push(segment);
    created.push(segment);
    prev = nextNode;
  }
  return created;
}

function reindexActiveTimeline(state: PortfolioProductionState, timelineId: string): number {
  const activeNodes = state.nodes
    .filter((node) => node.timelineId === timelineId && node.state === 'ACTIVE')
    .sort((a, b) => a.timeSeconds - b.timeSeconds);
  const nodeById = new Map<string, TimelineNode>();
  for (const [index, node] of activeNodes.entries()) {
    node.order = index;
    nodeById.set(node.id, node);
  }
  const activeSegments = state.segments
    .filter((segment) => segment.timelineId === timelineId && segment.state === 'ACTIVE')
    .sort((a, b) => {
      const aTime = nodeById.get(a.startNodeId)?.timeSeconds ?? 0;
      const bTime = nodeById.get(b.startNodeId)?.timeSeconds ?? 0;
      return aTime - bTime;
    });
  for (const [index, segment] of activeSegments.entries()) {
    segment.order = index;
    const start = nodeById.get(segment.startNodeId);
    const end = nodeById.get(segment.endNodeId);
    if (start && end) {
      segment.durationSeconds = roundTimelineSeconds(end.timeSeconds - start.timeSeconds);
    }
  }
  const finalTime = roundTimelineSeconds(activeNodes.at(-1)?.timeSeconds ?? 0);
  const timeline = state.timelines.find((item) => item.id === timelineId);
  if (timeline) timeline.totalDurationSeconds = finalTime;
  return finalTime;
}

export interface AlignSceneDurationOptions {
  /** Maximum segment duration in seconds (defaults to 15s when no custom plan is supplied). */
  maxSegmentSeconds?: number;
  /** Whether trailing empty segments exceeding target duration should be trimmed. Defaults to true. */
  replaceEmptySegments?: boolean;
  /** Optional explicit per-segment durations (Story-Beat plan) to write onto the scene timeline. */
  segmentDurations?: readonly number[];
  /** Optional per-segment planned entity breakdown (characters / scenes / props). */
  segmentEntities?: readonly PlannedSegmentEntities[];
}

/**
 * Aligns a scene or episode timeline to `targetDurationSeconds` using either `options.segmentDurations`
 * or planned chunks `<= maxSegmentSeconds`, archiving replaced empty nodes/segments and never removing
 * or overwriting occupied segments. Returns `false` when the timeline already matches without changes.
 */
export function alignSceneTimelineInState(
  state: PortfolioProductionState,
  workId: string,
  actOrEpisodeId: string,
  targetDurationSeconds: number,
  options: AlignSceneDurationOptions = {},
): boolean {
  const division = state.divisions.find(
    (item) =>
      item.id === actOrEpisodeId &&
      item.workId === workId &&
      !item.detachedAt &&
      (item.kind === 'SCENE' || item.kind === 'EPISODE'),
  );
  if (!division) conflict('所选作品集场次不可用或已归档，无法对齐时长。');

  const rawExplicit = options.segmentDurations?.filter(
    (value) => typeof value === 'number' && Number.isFinite(value) && value > 0,
  );
  const explicitMax =
    rawExplicit && rawExplicit.length > 0
      ? Math.max(...rawExplicit.map((value) => roundTimelineSeconds(value)))
      : 0;
  const maxSegmentSeconds =
    options.maxSegmentSeconds ??
    (rawExplicit && rawExplicit.length > 0
      ? Math.max(H3_MAX_SEGMENT_SECONDS, explicitMax)
      : H3_MAX_SEGMENT_SECONDS);
  const maxAllowed = Math.min(
    MAX_TIMELINE_SEGMENT_SECONDS,
    Math.max(MIN_TIMELINE_NODE_GAP_SECONDS, maxSegmentSeconds),
  );
  const explicitDurations =
    rawExplicit && rawExplicit.length > 0
      ? rawExplicit.map((duration) =>
          Math.min(
            maxAllowed,
            Math.max(MIN_TIMELINE_NODE_GAP_SECONDS, roundTimelineSeconds(duration)),
          ),
        )
      : undefined;
  const plannedDurations =
    explicitDurations ?? planH3SegmentDurations(targetDurationSeconds, maxAllowed);
  const targetTicks = explicitDurations
    ? Math.round(plannedDurations.reduce((sum, item) => sum + item, 0) * 10)
    : Math.round(targetDurationSeconds * 10);
  const maxSegTicks = Math.round(maxAllowed * 10);
  const sourceSceneId = division.kind === 'SCENE' ? division.id : undefined;
  const scope: PortfolioScope = { projectId: state.projectId, workId, actOrEpisodeId };

  let timeline = state.timelines.find((item) => item.actOrEpisodeId === actOrEpisodeId);
  if (!timeline) {
    timeline = {
      id: randomUUID(),
      ...scope,
      totalDurationSeconds: roundTimelineSeconds(targetTicks / 10),
      displayScale: 1,
    };
    state.timelines.push(timeline);
    const startNode: TimelineNode = {
      id: randomUUID(),
      ...scope,
      timelineId: timeline.id,
      order: 0,
      timeSeconds: 0,
      label: '开始',
      state: 'ACTIVE',
    };
    state.nodes.push(startNode);
    appendPlannedSegments(
      state,
      scope,
      timeline.id,
      startNode,
      plannedDurations,
      [],
      sourceSceneId,
      options.segmentEntities,
    );
    reindexActiveTimeline(state, timeline.id);
    return true;
  }

  const activeSegments = state.segments
    .filter((segment) => segment.timelineId === timeline.id && segment.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);
  const activeNodes = state.nodes
    .filter((node) => node.timelineId === timeline.id && node.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);

  const occupiedFlags = activeSegments.map((segment) => !portfolioSegmentIsEmpty(state, segment.id));
  const lastOccupiedIdx = occupiedFlags.lastIndexOf(true);

  if (lastOccupiedIdx < 0) {
    const currentTicks = Math.round((activeNodes.at(-1)?.timeSeconds ?? 0) * 10);
    const allWithinLimit =
      activeSegments.length > 0 &&
      activeSegments.every((segment) => Math.round(segment.durationSeconds * 10) <= maxSegTicks);
    const matchesExplicit =
      explicitDurations === undefined ||
      (activeSegments.length === explicitDurations.length &&
        activeSegments.every(
          (segment, idx) =>
            Math.round(segment.durationSeconds * 10) === Math.round(explicitDurations[idx]! * 10),
        ));
    if (
      activeSegments.length > 0 &&
      currentTicks === targetTicks &&
      Math.round(timeline.totalDurationSeconds * 10) === targetTicks &&
      allWithinLimit &&
      matchesExplicit
    ) {
      let entityChanged = false;
      if (options.segmentEntities) {
        for (const [idx, segment] of activeSegments.entries()) {
          if (applyPlannedEntitiesToSegment(segment, options.segmentEntities[idx])) {
            entityChanged = true;
          }
        }
      }
      return entityChanged;
    }
    let startNode = activeNodes[0];
    if (!startNode) {
      startNode = {
        id: randomUUID(),
        ...scope,
        timelineId: timeline.id,
        order: 0,
        timeSeconds: 0,
        label: '开始',
        state: 'ACTIVE',
      };
      state.nodes.push(startNode);
    } else if (Math.round(startNode.timeSeconds * 10) !== 0) {
      conflict('当前场时间线起始节点异常，无法重建分段。');
    }
    const archivedIds = activeSegments.map((segment) => segment.id);
    for (const segment of activeSegments) segment.state = 'ARCHIVED';
    for (const node of activeNodes) {
      if (node.id !== startNode.id) node.state = 'ARCHIVED';
    }
    appendPlannedSegments(
      state,
      scope,
      timeline.id,
      startNode,
      plannedDurations,
      archivedIds,
      sourceSceneId,
      options.segmentEntities,
    );
    reindexActiveTimeline(state, timeline.id);
    return true;
  }

  let changed = false;

  // Step 1: Split any empty segment wider than maxAllowed without moving any occupied segment.
  for (const segment of activeSegments) {
    if (!portfolioSegmentIsEmpty(state, segment.id)) continue;
    const segTicks = Math.round(segment.durationSeconds * 10);
    if (segTicks <= maxSegTicks) continue;
    const start = state.nodes.find((node) => node.id === segment.startNodeId);
    const end = state.nodes.find((node) => node.id === segment.endNodeId);
    if (!start || !end) continue;
    const parts = planH3SegmentDurations(segTicks / 10, maxAllowed);
    segment.state = 'ARCHIVED';
    let prev = start;
    let cursorTicks = Math.round(start.timeSeconds * 10);
    for (let i = 0; i < parts.length; i++) {
      const partTicks = Math.round(parts[i]! * 10);
      cursorTicks += partTicks;
      const isLast = i === parts.length - 1;
      const nextNode: TimelineNode = isLast
        ? end
        : {
            id: randomUUID(),
            ...scope,
            timelineId: timeline.id,
            order: 0,
            timeSeconds: cursorTicks / 10,
            label: `分段${i + 2}`,
            state: 'ACTIVE',
          };
      if (!isLast) state.nodes.push(nextNode);
      state.segments.push({
        id: randomUUID(),
        ...scope,
        timelineId: timeline.id,
        startNodeId: prev.id,
        endNodeId: nextNode.id,
        order: 0,
        durationSeconds: partTicks / 10,
        sourceRevision: 1,
        state: 'ACTIVE',
        previousSegmentIds: [segment.id],
        ...(sourceSceneId ? { sourceSceneId } : {}),
      });
      prev = nextNode;
    }
    changed = true;
  }

  if (changed) reindexActiveTimeline(state, timeline.id);

  // Step 2: Re-evaluate trailing duration relative to targetTicks.
  const updatedSegments = state.segments
    .filter((segment) => segment.timelineId === timeline.id && segment.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);
  const updatedNodes = state.nodes
    .filter((node) => node.timelineId === timeline.id && node.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);
  const updatedLastOccupiedIdx = updatedSegments.reduce(
    (best, segment, idx) => (!portfolioSegmentIsEmpty(state, segment.id) ? idx : best),
    -1,
  );
  const endNode = updatedNodes.at(-1);
  if (!endNode) conflict('时间线缺少结束节点。');
  const currentTicks = Math.round(endNode.timeSeconds * 10);
  const minGapTicks = Math.round(MIN_TIMELINE_NODE_GAP_SECONDS * 10);

  if (currentTicks < targetTicks) {
    const gapTicks = targetTicks - currentTicks;
    if (gapTicks >= minGapTicks) {
      const explicitTail =
        explicitDurations &&
        explicitDurations.length > updatedSegments.length &&
        Math.round(
          explicitDurations.slice(updatedSegments.length).reduce((s, d) => s + d, 0) * 10,
        ) === gapTicks
          ? explicitDurations.slice(updatedSegments.length)
          : undefined;
      const extraDurations = explicitTail ?? planH3SegmentDurations(gapTicks / 10, maxAllowed);
      const tailEntities = explicitTail ? options.segmentEntities?.slice(updatedSegments.length) : undefined;
      appendPlannedSegments(
        state,
        scope,
        timeline.id,
        endNode,
        extraDurations,
        [],
        sourceSceneId,
        tailEntities,
      );
      changed = true;
    } else {
      const lastSeg = updatedSegments.at(-1);
      if (lastSeg && portfolioSegmentIsEmpty(state, lastSeg.id)) {
        const lastStart = updatedNodes.find((node) => node.id === lastSeg.startNodeId);
        if (!lastStart) conflict('尾段起始节点缺失。');
        const combinedTicks = Math.round(lastSeg.durationSeconds * 10) + gapTicks;
        lastSeg.state = 'ARCHIVED';
        endNode.state = 'ARCHIVED';
        appendPlannedSegments(
          state,
          scope,
          timeline.id,
          lastStart,
          planH3SegmentDurations(combinedTicks / 10, maxAllowed),
          [lastSeg.id],
          sourceSceneId,
        );
        changed = true;
      } else {
        conflict('已有制作内容距离预计时长不足最短单段 5 秒，无法在不改动已占段的情况下自动补齐；请手动微调最后一段时长。');
      }
    }
  } else if (currentTicks > targetTicks && options.replaceEmptySegments !== false) {
    const lockedSegment = updatedSegments[updatedLastOccupiedIdx]!;
    const lockedEndNode = updatedNodes.find((node) => node.id === lockedSegment.endNodeId);
    if (!lockedEndNode) conflict('已占制作段的结束节点缺失。');
    const lockedEndTicks = Math.round(lockedEndNode.timeSeconds * 10);
    if (lockedEndTicks > targetTicks) {
      conflict(
        `已有制作内容占至 ${roundTimelineSeconds(lockedEndTicks / 10)} 秒，已超过预计时长 ${roundTimelineSeconds(targetTicks / 10)} 秒；已有内容保持不变。`,
      );
    }
    const trailingSegments = updatedSegments.slice(updatedLastOccupiedIdx + 1);
    const trailingNodes = updatedNodes.filter((node) => node.order > lockedEndNode.order);
    const remainingTicks = targetTicks - lockedEndTicks;
    if (remainingTicks > 0 && remainingTicks < minGapTicks) {
      conflict('已有制作内容之后的剩余预计时长不足最短单段 5 秒，请手动微调分段时长。');
    }
    const archivedIds = trailingSegments.map((segment) => segment.id);
    for (const segment of trailingSegments) segment.state = 'ARCHIVED';
    for (const node of trailingNodes) node.state = 'ARCHIVED';
    if (remainingTicks >= minGapTicks) {
      const explicitTail =
        explicitDurations &&
        explicitDurations.length > updatedLastOccupiedIdx + 1 &&
        Math.round(
          explicitDurations.slice(updatedLastOccupiedIdx + 1).reduce((s, d) => s + d, 0) * 10,
        ) === remainingTicks
          ? explicitDurations.slice(updatedLastOccupiedIdx + 1)
          : undefined;
      const tailEntities = explicitTail
        ? options.segmentEntities?.slice(updatedLastOccupiedIdx + 1)
        : undefined;
      appendPlannedSegments(
        state,
        scope,
        timeline.id,
        lockedEndNode,
        explicitTail ?? planH3SegmentDurations(remainingTicks / 10, maxAllowed),
        archivedIds,
        sourceSceneId,
        tailEntities,
      );
    }
    changed = true;
  }

  const prevTotalTicks = Math.round(timeline.totalDurationSeconds * 10);
  const finalTime = reindexActiveTimeline(state, timeline.id);
  if (Math.round(finalTime * 10) !== prevTotalTicks) changed = true;
  return changed;
}

/**
 * Ensures active Portfolio segments match `groupDurations` when saving generated prompt results:
 * - On an empty or cleared scene, archives empty test segments and creates exact segments from 0s.
 * - On a scene with occupied segments, preserves every occupied segment and appends new segments after them.
 */
export function ensureSceneSegmentsForFill(
  state: PortfolioProductionState,
  workId: string,
  actOrEpisodeId: string,
  groupDurations: readonly number[],
): PortfolioSegment[] {
  const division = state.divisions.find(
    (item) =>
      item.id === actOrEpisodeId &&
      item.workId === workId &&
      !item.detachedAt &&
      (item.kind === 'SCENE' || item.kind === 'EPISODE'),
  );
  if (!division) conflict('所选作品集场次不可用或已归档，无法创建制作段。');
  if (groupDurations.length === 0) conflict('缺少有效分段时长，无法创建制作段。');
  const normalizedDurations = groupDurations.map((duration) =>
    Math.min(
      MAX_TIMELINE_SEGMENT_SECONDS,
      Math.max(MIN_TIMELINE_NODE_GAP_SECONDS, roundTimelineSeconds(duration)),
    ),
  );
  const sourceSceneId = division.kind === 'SCENE' ? division.id : undefined;
  const scope: PortfolioScope = { projectId: state.projectId, workId, actOrEpisodeId };

  let timeline = state.timelines.find((item) => item.actOrEpisodeId === actOrEpisodeId);
  if (!timeline) {
    timeline = {
      id: randomUUID(),
      ...scope,
      totalDurationSeconds: 0,
      displayScale: 1,
    };
    state.timelines.push(timeline);
  }

  const activeSegments = state.segments
    .filter((segment) => segment.timelineId === timeline.id && segment.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);
  const activeNodes = state.nodes
    .filter((node) => node.timelineId === timeline.id && node.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);

  const lastOccupiedIdx = activeSegments.reduce(
    (best, segment, idx) => (!portfolioSegmentIsEmpty(state, segment.id) ? idx : best),
    -1,
  );

  if (lastOccupiedIdx < 0) {
    let startNode = activeNodes[0];
    if (!startNode) {
      startNode = {
        id: randomUUID(),
        ...scope,
        timelineId: timeline.id,
        order: 0,
        timeSeconds: 0,
        label: '开始',
        state: 'ACTIVE',
      };
      state.nodes.push(startNode);
    } else if (Math.round(startNode.timeSeconds * 10) !== 0) {
      conflict('当前场时间线起始节点异常，无法创建分段。');
    }
    const archivedIds = activeSegments.map((segment) => segment.id);
    for (const segment of activeSegments) {
      segment.state = 'ARCHIVED';
      markSegmentStale(state, segment.id);
    }
    for (const node of activeNodes) {
      if (node.id !== startNode.id) node.state = 'ARCHIVED';
    }
    const created = appendPlannedSegments(
      state,
      scope,
      timeline.id,
      startNode,
      normalizedDurations,
      archivedIds,
      sourceSceneId,
    );
    reindexActiveTimeline(state, timeline.id);
    return created;
  }

  const lockedSegment = activeSegments[lastOccupiedIdx]!;
  const lockedEndNode = activeNodes.find((node) => node.id === lockedSegment.endNodeId);
  if (!lockedEndNode) conflict('已占制作段的结束节点缺失，无法追加制作段。');
  const trailingSegments = activeSegments.slice(lastOccupiedIdx + 1);
  const trailingNodes = activeNodes.filter((node) => node.order > lockedEndNode.order);
  const archivedIds = trailingSegments.map((segment) => segment.id);
  for (const segment of trailingSegments) {
    segment.state = 'ARCHIVED';
    markSegmentStale(state, segment.id);
  }
  for (const node of trailingNodes) node.state = 'ARCHIVED';

  const created = appendPlannedSegments(
    state,
    scope,
    timeline.id,
    lockedEndNode,
    normalizedDurations,
    archivedIds,
    sourceSceneId,
  );
  reindexActiveTimeline(state, timeline.id);
  return created;
}

/**
 * Removes an active segment from the timeline by archiving it and compacting subsequent node timestamps
 * (whereas legacy `deleteSegment` leaves an empty slot of identical duration in place).
 */
export function removeSegmentInState(
  state: PortfolioProductionState,
  segmentId: string,
  confirmArchive = false,
): PortfolioRemoveSegmentStitch | undefined {
  const target = state.segments.find((item) => item.id === segmentId && item.state === 'ACTIVE');
  if (!target) conflict('制作段不存在或已归档。');
  if (!confirmArchive && hasSegmentBindings(state, target.id))
    conflict('该制作段已有绑定内容，请确认归档移除。');

  const timeline = state.timelines.find((item) => item.id === target.timelineId);
  if (!timeline) conflict('所属时间线缺失。');

  const activeSegments = state.segments
    .filter((item) => item.timelineId === timeline.id && item.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);
  const activeNodes = state.nodes
    .filter((item) => item.timelineId === timeline.id && item.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);

  const idx = activeSegments.findIndex((item) => item.id === target.id);
  const startNode = activeNodes.find((item) => item.id === target.startNodeId);
  const endNode = activeNodes.find((item) => item.id === target.endNodeId);
  if (idx < 0 || !startNode || !endNode) conflict('时间线节点状态异常，无法移除此段。');

  const deltaTicks = Math.round(endNode.timeSeconds * 10) - Math.round(startNode.timeSeconds * 10);
  target.state = 'ARCHIVED';
  markSegmentStale(state, target.id);

  if (activeSegments.length === 1) {
    startNode.state = 'ARCHIVED';
    endNode.state = 'ARCHIVED';
    timeline.totalDurationSeconds = 0;
    return undefined;
  }

  if (idx === activeSegments.length - 1) {
    endNode.state = 'ARCHIVED';
    timeline.totalDurationSeconds = roundTimelineSeconds(startNode.timeSeconds);
    return undefined;
  }

  if (idx === 0) {
    startNode.state = 'ARCHIVED';
    const remainingNodes = activeNodes.filter((item) => item.id !== startNode.id);
    for (const [position, node] of remainingNodes.entries()) {
      node.order = position;
      node.timeSeconds = roundTimelineSeconds((Math.round(node.timeSeconds * 10) - deltaTicks) / 10);
    }
    const remainingSegments = activeSegments.filter((item) => item.id !== target.id);
    for (const [position, seg] of remainingSegments.entries()) seg.order = position;
    timeline.totalDurationSeconds = roundTimelineSeconds(remainingNodes.at(-1)?.timeSeconds ?? 0);
    return undefined;
  }

  const nextSegment = activeSegments[idx + 1]!;
  const endOrder = endNode.order;
  endNode.state = 'ARCHIVED';
  nextSegment.startNodeId = target.startNodeId;
  const remainingNodes = activeNodes.filter((item) => item.id !== endNode.id);
  for (const [position, node] of remainingNodes.entries()) {
    node.order = position;
    if (position >= endOrder) {
      node.timeSeconds = roundTimelineSeconds((Math.round(node.timeSeconds * 10) - deltaTicks) / 10);
    }
  }
  const remainingSegments = activeSegments.filter((item) => item.id !== target.id);
  for (const [position, seg] of remainingSegments.entries()) seg.order = position;
  timeline.totalDurationSeconds = roundTimelineSeconds(remainingNodes.at(-1)?.timeSeconds ?? 0);
  return {
    segmentId: nextSegment.id,
    oldStartNodeId: endNode.id,
    newStartNodeId: target.startNodeId,
  };
}

/**
 * Archives every active segment and active node in a scene or episode timeline so it becomes empty (0 segments).
 */
export function clearSceneSegmentsInState(
  state: PortfolioProductionState,
  workId: string,
  actOrEpisodeId: string,
  confirmArchive = false,
): boolean {
  const division = state.divisions.find(
    (item) =>
      item.id === actOrEpisodeId &&
      item.workId === workId &&
      !item.detachedAt &&
      (item.kind === 'SCENE' || item.kind === 'EPISODE'),
  );
  if (!division) conflict('所选作品集场次不可用或已归档。');

  const timeline = state.timelines.find((item) => item.actOrEpisodeId === actOrEpisodeId);
  if (!timeline) return false;

  const activeSegments = state.segments.filter(
    (item) => item.timelineId === timeline.id && item.state === 'ACTIVE',
  );
  const activeNodes = state.nodes.filter(
    (item) => item.timelineId === timeline.id && item.state === 'ACTIVE',
  );
  if (activeSegments.length === 0 && activeNodes.length === 0) return false;

  if (!confirmArchive && activeSegments.some((segment) => hasSegmentBindings(state, segment.id)))
    conflict('本场有制作段包含绑定内容，请确认归档清空全部制作段。');

  captureSceneSnapshotInState(state, workId, actOrEpisodeId, '清空前自动备份');
  for (const segment of activeSegments) {
    segment.state = 'ARCHIVED';
    markSegmentStale(state, segment.id);
  }
  for (const node of activeNodes) node.state = 'ARCHIVED';
  timeline.totalDurationSeconds = 0;
  return true;
}
