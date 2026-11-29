import { randomUUID } from 'node:crypto';
import { nowIso } from '@hairuibo/database';
import type {
  PortfolioProductionState,
  SegmentShotBinding,
  PortfolioBindingProvenance,
} from '@hairuibo/portfolio-domain';
import { activePortfolioSegment } from './prompt-binding-mutations';
import { conflict } from './production-mutations';

export function activePortfolioShots(
  state: PortfolioProductionState,
  segmentId: string,
): SegmentShotBinding[] {
  return state.shots
    .filter((item) => item.segmentId === segmentId && item.state === 'ACTIVE')
    .sort((a, b) => a.order - b.order);
}
export function scopedPortfolioShot(
  state: PortfolioProductionState,
  segmentId: string,
  shotId: string,
  archived = false,
): SegmentShotBinding {
  activePortfolioSegment(state, segmentId);
  const shot = state.shots.find(
    (item) =>
      item.shotId === shotId &&
      item.segmentId === segmentId &&
      item.state === (archived ? 'ARCHIVED' : 'ACTIVE'),
  );
  if (!shot) conflict('Shot is unavailable in this segment scope.');
  return shot;
}
export function appendPortfolioShot(
  state: PortfolioProductionState,
  segmentId: string,
  label: string,
  source?: {
    coreShotId: string;
    provenance: PortfolioBindingProvenance;
    directorRevisionId?: string;
  },
): SegmentShotBinding {
  const segment = activePortfolioSegment(state, segmentId);
  const shot: SegmentShotBinding = {
    shotId: randomUUID(),
    projectId: state.projectId,
    workId: segment.workId,
    actOrEpisodeId: segment.actOrEpisodeId,
    segmentId,
    order: activePortfolioShots(state, segmentId).length,
    label,
    notes: '',
    linkedAssetIds: [],
    manualConfirmed: !source,
    state: 'ACTIVE',
    ...(source
      ? {
          coreShotId: source.coreShotId,
          ...(source.directorRevisionId ? { directorRevisionId: source.directorRevisionId } : {}),
        }
      : {}),
    provenance: source?.provenance ?? {
      sourceId: segment.id,
      sourceRevision: String(segment.sourceRevision),
      createdAt: nowIso(),
      confirmed: true,
    },
  };
  state.shots.push(shot);
  return shot;
}
export function markPortfolioShotStale(state: PortfolioProductionState, shotId: string): void {
  for (const item of state.generationSegments.filter((row) => row.shotId === shotId))
    item.status = 'STALE';
  for (const item of state.packageBindings.filter((row) => row.shotId === shotId))
    item.status = 'STALE';
}
