import { MIN_TIMELINE_NODE_GAP_SECONDS } from '@hairuibo/portfolio-domain';
import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';
import { markSegmentStale } from './production-mutations';

export const roundTimelineSeconds = (seconds: number): number => Math.round(seconds * 10) / 10;

/** Bring editable timelines onto tenth-second boundaries while retaining source identities. */
export function normalizeTimelinePrecision(state: PortfolioProductionState): boolean {
  const editable = new Set(
    state.divisions.filter((item) => !item.detachedAt).map((item) => item.id),
  );
  const changedNodes = new Set<string>();
  let changed = false;
  for (const timeline of state.timelines) {
    if (!editable.has(timeline.actOrEpisodeId)) continue;
    const nodes = state.nodes
      .filter((node) => node.timelineId === timeline.id && node.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    if (nodes.length === 0) {
      if (timeline.totalDurationSeconds !== 0) {
        timeline.totalDurationSeconds = 0;
        changed = true;
      }
      continue;
    }
    const gapTicks = MIN_TIMELINE_NODE_GAP_SECONDS * 10;
    let previousTick = -gapTicks;
    for (const node of nodes) {
      const tick = Math.max(previousTick + gapTicks, Math.round(node.timeSeconds * 10));
      previousTick = tick;
      if (node.timeSeconds !== tick / 10) {
        node.timeSeconds = tick / 10;
        changedNodes.add(node.id);
        changed = true;
      }
    }
    const total = Math.max(roundTimelineSeconds(timeline.totalDurationSeconds), previousTick / 10);
    if (timeline.totalDurationSeconds !== total) {
      timeline.totalDurationSeconds = total;
      changed = true;
    }
  }
  const nodes = new Map(state.nodes.map((node) => [node.id, node]));
  for (const part of state.segments) {
    if (part.state !== 'ACTIVE' || !editable.has(part.actOrEpisodeId)) continue;
    const start = nodes.get(part.startNodeId),
      end = nodes.get(part.endNodeId);
    if (!start || !end) continue;
    const duration = roundTimelineSeconds(end.timeSeconds - start.timeSeconds);
    if (
      part.durationSeconds !== duration ||
      changedNodes.has(start.id) ||
      changedNodes.has(end.id)
    ) {
      part.durationSeconds = duration;
      part.sourceRevision += 1;
      markSegmentStale(state, part.id);
      changed = true;
    }
  }
  return changed;
}
