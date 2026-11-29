import { MIN_TIMELINE_NODE_GAP_SECONDS } from '@hairuibo/portfolio-domain';
import { roundTimelineSeconds } from './timeline-precision';
import { randomUUID } from 'node:crypto';
import type {
  PortfolioProductionState,
  PortfolioSegment,
  TimelineNode,
} from '@hairuibo/portfolio-domain';
import { conflict, hasSegmentBindings, markSegmentStale } from './production-mutations';

function archive(
  state: PortfolioProductionState,
  parts: PortfolioSegment[],
  confirm: boolean,
): void {
  if (!confirm && parts.some((part) => hasSegmentBindings(state, part.id)))
    conflict(
      'Node mutation affects production bindings. Explicit archival confirmation is required.',
    );
  for (const part of parts) {
    part.state = 'ARCHIVED';
    markSegmentStale(state, part.id);
  }
}
function replaceGaps(
  state: PortfolioProductionState,
  timelineId: string,
  previous: PortfolioSegment[],
): void {
  const nodes = state.nodes
    .filter((node) => node.timelineId === timelineId && node.state === 'ACTIVE')
    .sort((a, b) => a.timeSeconds - b.timeSeconds);
  for (const [order, node] of nodes.entries()) {
    node.order = order;
    const end = nodes[order + 1];
    if (!end) continue;
    const existing = state.segments.find(
      (part) =>
        part.state === 'ACTIVE' && part.startNodeId === node.id && part.endNodeId === end.id,
    );
    if (existing) {
      existing.order = order;
      continue;
    }
    state.segments.push({
      id: randomUUID(),
      projectId: node.projectId,
      workId: node.workId,
      actOrEpisodeId: node.actOrEpisodeId,
      timelineId,
      startNodeId: node.id,
      endNodeId: end.id,
      order,
      durationSeconds: roundTimelineSeconds(end.timeSeconds - node.timeSeconds),
      state: 'ACTIVE',
      sourceRevision: 1,
      previousSegmentIds: previous.map((part) => part.id),
    });
  }
}
export function insertTimelineNode(
  state: PortfolioProductionState,
  segmentId: string,
  timeSeconds: number,
  label: string,
  confirm: boolean,
): void {
  const part = state.segments.find((item) => item.id === segmentId && item.state === 'ACTIVE');
  if (!part) conflict('Segment is no longer active.');
  const start = state.nodes.find((item) => item.id === part.startNodeId);
  const end = state.nodes.find((item) => item.id === part.endNodeId);
  if (
    !start ||
    !end ||
    !Number.isFinite(timeSeconds) ||
    Math.round((timeSeconds - start.timeSeconds) * 10) < MIN_TIMELINE_NODE_GAP_SECONDS * 10 ||
    Math.round((end.timeSeconds - timeSeconds) * 10) < MIN_TIMELINE_NODE_GAP_SECONDS * 10
  )
    conflict('新增节点两侧必须各保留至少 5 秒。');
  archive(state, [part], confirm);
  const node: TimelineNode = {
    id: randomUUID(),
    projectId: part.projectId,
    workId: part.workId,
    actOrEpisodeId: part.actOrEpisodeId,
    timelineId: part.timelineId,
    order: 0,
    timeSeconds,
    label,
    state: 'ACTIVE',
  };
  state.nodes.push(node);
  replaceGaps(state, part.timelineId, [part]);
}
export function removeTimelineNode(
  state: PortfolioProductionState,
  nodeId: string,
  confirm: boolean,
): void {
  const node = state.nodes.find((item) => item.id === nodeId && item.state === 'ACTIVE');
  if (!node) conflict('Node is no longer active.');
  const active = state.nodes.filter(
    (item) => item.timelineId === node.timelineId && item.state === 'ACTIVE',
  );
  if (active.length <= 2) conflict('A timeline requires at least two valid nodes.');
  const previous = state.segments
    .filter(
      (item) =>
        item.state === 'ACTIVE' && (item.startNodeId === nodeId || item.endNodeId === nodeId),
    )
    .sort((a, b) => a.order - b.order);
  archive(state, previous, confirm);
  node.state = 'ARCHIVED';
  replaceGaps(state, node.timelineId, previous);
  const timeline = state.timelines.find((item) => item.id === node.timelineId);
  const remainingLast = state.nodes
    .filter((item) => item.timelineId === node.timelineId && item.state === 'ACTIVE')
    .sort((a, b) => a.timeSeconds - b.timeSeconds)
    .at(-1);
  if (timeline && remainingLast && node.timeSeconds > remainingLast.timeSeconds) {
    timeline.totalDurationSeconds = remainingLast.timeSeconds;
  }
}
