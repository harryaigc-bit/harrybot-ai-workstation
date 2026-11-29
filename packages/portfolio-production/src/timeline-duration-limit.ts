import { randomUUID } from 'node:crypto';
import {
  MAX_TIMELINE_SEGMENT_SECONDS,
  type PortfolioProductionState,
  type TimelineNode,
} from '@hairuibo/portfolio-domain';
import { markSegmentStale } from './production-mutations';

/** Split editable legacy gaps without changing total time or discarding their original facts/bindings. */
export function normalizeLongTimelineSegments(state: PortfolioProductionState): boolean {
  let changed = false;
  const editable = new Set(
    state.divisions.filter((unit) => !unit.detachedAt).map((unit) => unit.id),
  );
  for (const timeline of state.timelines) {
    if (!editable.has(timeline.actOrEpisodeId)) continue;
    const parts = state.segments.filter(
      (part) =>
        part.timelineId === timeline.id &&
        part.state === 'ACTIVE' &&
        part.durationSeconds > MAX_TIMELINE_SEGMENT_SECONDS,
    );
    for (const part of parts) {
      const start = state.nodes.find((node) => node.id === part.startNodeId);
      const end = state.nodes.find((node) => node.id === part.endNodeId);
      if (!start || !end) continue;
      const ticks = Math.round((end.timeSeconds - start.timeSeconds) * 10);
      const count = Math.ceil(ticks / (MAX_TIMELINE_SEGMENT_SECONDS * 10));
      const boundaries: TimelineNode[] = [start];
      for (let index = 1; index < count; index++) {
        const node: TimelineNode = {
          ...start,
          id: randomUUID(),
          timeSeconds:
            (Math.round(start.timeSeconds * 10) + Math.floor((ticks * index) / count)) / 10,
          label: `分段${index + 1}`,
          state: 'ACTIVE',
        };
        state.nodes.push(node);
        boundaries.push(node);
      }
      boundaries.push(end);
      part.state = 'ARCHIVED';
      markSegmentStale(state, part.id);
      for (let index = 0; index < count; index++) {
        const a = boundaries[index],
          b = boundaries[index + 1];
        if (!a || !b) continue;
        state.segments.push({
          id: randomUUID(),
          projectId: part.projectId,
          workId: part.workId,
          actOrEpisodeId: part.actOrEpisodeId,
          timelineId: part.timelineId,
          startNodeId: a.id,
          endNodeId: b.id,
          order: 0,
          durationSeconds: Math.round((b.timeSeconds - a.timeSeconds) * 10) / 10,
          state: 'ACTIVE',
          sourceRevision: 1,
          previousSegmentIds: [part.id],
          ...(part.sourceSceneId ? { sourceSceneId: part.sourceSceneId } : {}),
        });
      }
      changed = true;
    }
    if (parts.length) {
      const nodes = state.nodes
        .filter((node) => node.timelineId === timeline.id && node.state === 'ACTIVE')
        .sort((a, b) => a.timeSeconds - b.timeSeconds);
      for (const [index, node] of nodes.entries()) node.order = index;
      const order = new Map(nodes.map((node) => [node.id, node.order]));
      for (const part of state.segments)
        if (part.timelineId === timeline.id && part.state === 'ACTIVE')
          part.order = order.get(part.startNodeId) ?? part.order;
    }
  }
  return changed;
}
