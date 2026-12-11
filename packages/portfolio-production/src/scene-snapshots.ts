import { randomUUID } from 'node:crypto';
import { nowIso } from '@hairuibo/database';
import {
  MAX_TIMELINE_SEGMENT_SECONDS,
  MIN_TIMELINE_NODE_GAP_SECONDS,
  type PortfolioProductionState,
  type PortfolioSceneSnapshot,
  type PortfolioSceneSnapshotShot,
  type PortfolioScope,
  type PortfolioSegment,
  type TimelineNode,
} from '@hairuibo/portfolio-domain';
import type { PortfolioRestoreSceneSnapshot } from './production-history';
import { conflict, markSegmentStale } from './production-mutations';
import {
  applyPlannedEntitiesToSegment,
  type PlannedSegmentEntities,
} from './scene-duration-plan';
import { roundTimelineSeconds } from './timeline-precision';
export const MAX_SCENE_SNAPSHOTS_PER_DIVISION = 20;
const frameKeys = [
  'firstFrameAssetId', 'firstFrameVersionId', 'lastFrameAssetId', 'lastFrameVersionId',
] as const;
type FrameBindings = Pick<PortfolioSegment, (typeof frameKeys)[number]>;
function snapshotFrames(source: FrameBindings): FrameBindings {
  const frames: FrameBindings = {};
  for (const key of frameKeys) {
    const value = source[key];
    if (value !== undefined) frames[key] = value;
  }
  return frames;
}
function sameFrames(active: FrameBindings, captured: FrameBindings, complete: boolean): boolean {
  return frameKeys.every((key) => (!complete && captured[key] === undefined) || active[key] === captured[key]);
}
function restoreFrames(active: FrameBindings, captured: FrameBindings, complete: boolean): void {
  for (const key of frameKeys) {
    const value = captured[key];
    if (value !== undefined) active[key] = value;
    else if (complete) delete active[key];
  }
}
function requireActiveDivision(
  state: PortfolioProductionState,
  workId: string,
  actOrEpisodeId: string,
): { sourceSceneId?: string } {
  const division = state.divisions.find(
    (item) =>
      item.id === actOrEpisodeId &&
      item.workId === workId &&
      !item.detachedAt &&
      (item.kind === 'SCENE' || item.kind === 'EPISODE'),
  );
  if (!division) conflict('所选作品集场次不可用或已归档，无法修改分段。');
  return division.kind === 'SCENE' ? { sourceSceneId: division.id } : {};
}
function activeMatchesSnapshot(
  activeSegments: readonly PortfolioSegment[],
  activeShots: readonly PortfolioSceneSnapshotShot[],
  snapshot: PortfolioSceneSnapshot,
): boolean {
  if (activeSegments.length !== snapshot.segments.length) return false;
  const segMatch = activeSegments.every((seg, idx) => {
    const snapSeg = snapshot.segments[idx]!;
    return (
      seg.id === snapSeg.id &&
      Math.abs(seg.durationSeconds - snapSeg.durationSeconds) <= 1e-6 &&
      seg.adoptedPromptBindingId === snapSeg.adoptedPromptBindingId &&
      sameFrames(seg, snapSeg, snapshot.framesCaptured === true) &&
      JSON.stringify(seg.linkedAssetIds ?? []) === JSON.stringify(snapSeg.linkedAssetIds ?? [])
    );
  });
  if (!segMatch) return false;
  const snapShots = snapshot.shots ?? [];
  return activeShots.length === snapShots.length && activeShots.every((shot, index) => {
    const other = snapShots[index]!;
    return shot.shotId === other.shotId && shot.segmentId === other.segmentId &&
      shot.order === other.order && shot.state === other.state && shot.coreShotId === other.coreShotId &&
      shot.adoptedShotPromptBindingId === other.adoptedShotPromptBindingId &&
      sameFrames(shot, other, snapshot.framesCaptured === true);
  });
}
export function captureSceneSnapshotInState(
  state: PortfolioProductionState,
  workId: string,
  actOrEpisodeId: string,
  reason: string,
): PortfolioSceneSnapshot | null {
  const timeline = state.timelines.find((item) => item.actOrEpisodeId === actOrEpisodeId);
  if (!timeline || timeline.workId !== workId) return null;
  const activeSegments = state.segments
    .filter((segment) => segment.timelineId === timeline.id && segment.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);
  const activeNodes = state.nodes
    .filter((node) => node.timelineId === timeline.id && node.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);
  if (activeSegments.length === 0 || activeNodes.length < 2) return null;
  const segIdSet = new Set(activeSegments.map((seg) => seg.id));
  const shots: PortfolioSceneSnapshotShot[] = state.shots
    .filter((shot) => segIdSet.has(shot.segmentId))
    .map((shot) => ({
      shotId: shot.shotId,
      segmentId: shot.segmentId,
      order: shot.order,
      state: shot.state,
      ...snapshotFrames(shot),
      ...(shot.coreShotId ? { coreShotId: shot.coreShotId } : {}),
      ...(shot.adoptedShotPromptBindingId
        ? { adoptedShotPromptBindingId: shot.adoptedShotPromptBindingId }
        : {}),
    }));
  const snapshot: PortfolioSceneSnapshot = {
    id: randomUUID(),
    projectId: state.projectId,
    workId,
    actOrEpisodeId,
    timelineId: timeline.id,
    createdAt: nowIso(),
    reason,
    framesCaptured: true,
    totalDurationSeconds: roundTimelineSeconds(
      activeNodes.at(-1)?.timeSeconds ?? timeline.totalDurationSeconds,
    ),
    nodes: activeNodes.map((node) => ({
      id: node.id,
      order: node.order,
      timeSeconds: node.timeSeconds,
      label: node.label,
    })),
    segments: activeSegments.map((seg) => ({
      id: seg.id,
      order: seg.order,
      durationSeconds: seg.durationSeconds,
      ...snapshotFrames(seg),
      ...(seg.adoptedPromptBindingId
        ? { adoptedPromptBindingId: seg.adoptedPromptBindingId }
        : {}),
      ...(seg.linkedAssetIds?.length ? { linkedAssetIds: [...seg.linkedAssetIds] } : {}),
      ...(seg.plannedCharacters !== undefined
        ? { plannedCharacters: [...seg.plannedCharacters] }
        : {}),
      ...(seg.plannedScenes !== undefined ? { plannedScenes: [...seg.plannedScenes] } : {}),
      ...(seg.plannedProps !== undefined ? { plannedProps: [...seg.plannedProps] } : {}),
    })),
    shots,
  };
  const existing = state.sceneSnapshots ?? [];
  const otherDivisions = existing.filter(
    (item) => item.workId !== workId || item.actOrEpisodeId !== actOrEpisodeId,
  );
  const sameDivision = [
    ...existing.filter(
      (item) => item.workId === workId && item.actOrEpisodeId === actOrEpisodeId,
    ),
    snapshot,
  ];
  const trimmedSame = sameDivision.slice(-MAX_SCENE_SNAPSHOTS_PER_DIVISION);
  state.sceneSnapshots = [...otherDivisions, ...trimmedSame];
  return snapshot;
}
export function overwriteSceneSegmentsInState(
  state: PortfolioProductionState,
  workId: string,
  actOrEpisodeId: string,
  durations: readonly number[],
  options: {
    reason?: string;
    maxSegmentSeconds?: number;
    segmentEntities?: readonly PlannedSegmentEntities[];
  } = {},
): { segments: PortfolioSegment[]; snapshot: PortfolioSceneSnapshot | null } {
  const { sourceSceneId } = requireActiveDivision(state, workId, actOrEpisodeId);
  if (durations.length === 0) conflict('覆盖分段失败：分段列表不能为空。');
  const maxAllowed = Math.min(
    MAX_TIMELINE_SEGMENT_SECONDS,
    Math.max(MIN_TIMELINE_NODE_GAP_SECONDS, options.maxSegmentSeconds ?? MAX_TIMELINE_SEGMENT_SECONDS),
  );
  const normalized = durations.map((dur) => {
    const rounded = roundTimelineSeconds(dur);
    if (!Number.isFinite(rounded) || rounded < MIN_TIMELINE_NODE_GAP_SECONDS) {
      conflict(`覆盖分段失败：每段时长不能少于 ${MIN_TIMELINE_NODE_GAP_SECONDS} 秒。`);
    }
    if (rounded > maxAllowed + 0.001) {
      conflict(`覆盖分段失败：存在超过单段上限 ${maxAllowed} 秒的片段。`);
    }
    return rounded;
  });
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
  const snapshot = captureSceneSnapshotInState(
    state,
    workId,
    actOrEpisodeId,
    options.reason ?? '覆盖生成前自动备份',
  );
  for (const segment of state.segments.filter(
    (item) => item.timelineId === timeline.id && item.state === 'ACTIVE',
  )) {
    segment.state = 'ARCHIVED';
    markSegmentStale(state, segment.id);
  }
  for (const node of state.nodes.filter(
    (item) => item.timelineId === timeline.id && item.state === 'ACTIVE',
  )) {
    node.state = 'ARCHIVED';
  }
  let prevNode: TimelineNode = {
    id: randomUUID(),
    ...scope,
    timelineId: timeline.id,
    order: 0,
    timeSeconds: 0,
    label: '开始',
    state: 'ACTIVE',
  };
  state.nodes.push(prevNode);
  let cursorTicks = 0;
  const created: PortfolioSegment[] = [];
  for (const [idx, durationSeconds] of normalized.entries()) {
    const durTicks = Math.round(durationSeconds * 10);
    cursorTicks += durTicks;
    const endNode: TimelineNode = {
      id: randomUUID(),
      ...scope,
      timelineId: timeline.id,
      order: idx + 1,
      timeSeconds: cursorTicks / 10,
      label: `节点${idx + 2}`,
      state: 'ACTIVE',
    };
    state.nodes.push(endNode);
    const segment: PortfolioSegment = {
      id: randomUUID(),
      ...scope,
      timelineId: timeline.id,
      startNodeId: prevNode.id,
      endNodeId: endNode.id,
      order: idx,
      durationSeconds: durTicks / 10,
      sourceRevision: 1,
      state: 'ACTIVE',
      ...(sourceSceneId ? { sourceSceneId } : {}),
    };
    applyPlannedEntitiesToSegment(segment, options.segmentEntities?.[idx]);
    state.segments.push(segment);
    created.push(segment);
    prevNode = endNode;
  }
  timeline.totalDurationSeconds = cursorTicks / 10;
  return { segments: created, snapshot };
}
export function restoreSceneSnapshotInState(
  state: PortfolioProductionState,
  workId: string,
  actOrEpisodeId: string,
  snapshotId: string,
): PortfolioRestoreSceneSnapshot {
  requireActiveDivision(state, workId, actOrEpisodeId);
  const snapshot = state.sceneSnapshots?.find(
    (item) =>
      item.id === snapshotId &&
      item.workId === workId &&
      item.actOrEpisodeId === actOrEpisodeId,
  );
  if (!snapshot) conflict('未找到可回退的历史分段快照。');
  const timeline = state.timelines.find((item) => item.id === snapshot.timelineId);
  if (!timeline) conflict('所属时间线缺失，无法回退此快照。');
  const restoredSegIds = snapshot.segments.map((seg) => seg.id);
  const restoredNodeIds = snapshot.nodes.map((node) => node.id);
  for (const segId of restoredSegIds) {
    if (state.segments.some((other) => other.previousSegmentIds?.includes(segId))) {
      conflict('该历史分段已被后续合并或覆盖引用，无法直接回退。');
    }
  }
  const activeSegments = state.segments
    .filter((segment) => segment.timelineId === timeline.id && segment.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);
  const activeSegSet = new Set(activeSegments.map((seg) => seg.id));
  const activeShots: PortfolioSceneSnapshotShot[] = state.shots
    .filter((shot) => activeSegSet.has(shot.segmentId))
    .map((shot) => ({
      shotId: shot.shotId,
      segmentId: shot.segmentId,
      order: shot.order,
      state: shot.state,
      ...snapshotFrames(shot),
      ...(shot.coreShotId ? { coreShotId: shot.coreShotId } : {}),
      ...(shot.adoptedShotPromptBindingId
        ? { adoptedShotPromptBindingId: shot.adoptedShotPromptBindingId }
        : {}),
    }));
  if (activeMatchesSnapshot(activeSegments, activeShots, snapshot)) {
    return {
      workId,
      actOrEpisodeId,
      restoredNodeIds: [],
      restoredSegmentIds: [],
    };
  }
  captureSceneSnapshotInState(state, workId, actOrEpisodeId, '回退前自动备份');
  const restoredNodeSet = new Set(restoredNodeIds);
  const restoredSegSet = new Set(restoredSegIds);
  for (const segment of activeSegments) {
    if (!restoredSegSet.has(segment.id)) {
      segment.state = 'ARCHIVED';
    }
  }
  for (const node of state.nodes.filter(
    (item) => item.timelineId === timeline.id && item.state === 'ACTIVE',
  )) {
    if (!restoredNodeSet.has(node.id)) {
      node.state = 'ARCHIVED';
    }
  }
  const nodeMap = new Map(state.nodes.map((node) => [node.id, node]));
  for (const snapNode of snapshot.nodes) {
    const node = nodeMap.get(snapNode.id);
    if (!node) conflict('快照中的时间线节点已缺失，无法回退。');
    node.order = snapNode.order;
    node.timeSeconds = snapNode.timeSeconds;
    node.label = snapNode.label;
    node.state = 'ACTIVE';
  }
  const segMap = new Map(state.segments.map((seg) => [seg.id, seg]));
  for (const snapSeg of snapshot.segments) {
    const seg = segMap.get(snapSeg.id);
    if (!seg) conflict('快照中的制作段已缺失，无法回退。');
    seg.order = snapSeg.order;
    seg.state = 'ACTIVE';
    restoreFrames(seg, snapSeg, snapshot.framesCaptured === true);
    const startNode = nodeMap.get(seg.startNodeId);
    const endNode = nodeMap.get(seg.endNodeId);
    seg.durationSeconds =
      startNode && endNode
        ? roundTimelineSeconds(endNode.timeSeconds - startNode.timeSeconds)
        : snapSeg.durationSeconds;
    if (snapSeg.adoptedPromptBindingId !== undefined) {
      seg.adoptedPromptBindingId = snapSeg.adoptedPromptBindingId;
    } else {
      delete seg.adoptedPromptBindingId;
    }
    if (snapSeg.linkedAssetIds !== undefined) {
      seg.linkedAssetIds = [...snapSeg.linkedAssetIds];
    } else {
      delete seg.linkedAssetIds;
    }
    if (snapSeg.plannedCharacters !== undefined) {
      seg.plannedCharacters = [...snapSeg.plannedCharacters];
    } else {
      delete seg.plannedCharacters;
    }
    if (snapSeg.plannedScenes !== undefined) {
      seg.plannedScenes = [...snapSeg.plannedScenes];
    } else {
      delete seg.plannedScenes;
    }
    if (snapSeg.plannedProps !== undefined) {
      seg.plannedProps = [...snapSeg.plannedProps];
    } else {
      delete seg.plannedProps;
    }
    for (const binding of state.promptBindings) {
      if (
        binding.segmentId === seg.id &&
        binding.provenance.sourceRevision === String(seg.sourceRevision)
      ) {
        binding.stale = false;
        binding.needsRegeneration = false;
      }
    }
  }
  if (snapshot.shots) {
    const members = new Set(snapshot.shots.map((shot) => shot.shotId));
    for (const shot of state.shots) {
      if (restoredSegSet.has(shot.segmentId) && !members.has(shot.shotId)) shot.state = 'ARCHIVED';
    }
  }
  const shotMap = new Map(state.shots.map((shot) => [shot.shotId, shot]));
  for (const snapShot of snapshot.shots ?? []) {
    const shot = shotMap.get(snapShot.shotId);
    if (!shot) continue;
    shot.order = snapShot.order;
    if (snapShot.coreShotId) shot.coreShotId = snapShot.coreShotId;
    shot.state = snapShot.state;
    restoreFrames(shot, snapShot, snapshot.framesCaptured === true);
    if (snapShot.adoptedShotPromptBindingId !== undefined) {
      shot.adoptedShotPromptBindingId = snapShot.adoptedShotPromptBindingId;
    } else {
      delete shot.adoptedShotPromptBindingId;
    }
  }
  const maxTime = Math.max(0, ...snapshot.nodes.map((node) => node.timeSeconds));
  timeline.totalDurationSeconds = roundTimelineSeconds(maxTime || snapshot.totalDurationSeconds);
  return {
    workId,
    actOrEpisodeId,
    restoredNodeIds: snapshot.nodes
      .filter((node) => nodeMap.get(node.id)?.state === 'ACTIVE')
      .map((node) => node.id),
    restoredSegmentIds: snapshot.segments
      .filter((seg) => segMap.get(seg.id)?.state === 'ACTIVE')
      .map((seg) => seg.id),
  };
}
export function deleteSceneSnapshotInState(
  state: PortfolioProductionState,
  workId: string,
  actOrEpisodeId: string,
  snapshotId: string,
): void {
  requireActiveDivision(state, workId, actOrEpisodeId);
  const existing = state.sceneSnapshots ?? [];
  const found = existing.some(
    (item) =>
      item.id === snapshotId &&
      item.workId === workId &&
      item.actOrEpisodeId === actOrEpisodeId,
  );
  if (!found) conflict('未找到要删除的历史分段快照。');
  state.sceneSnapshots = existing.filter(
    (item) =>
      !(
        item.id === snapshotId &&
        item.workId === workId &&
        item.actOrEpisodeId === actOrEpisodeId
      ),
  );
}
