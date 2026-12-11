import type { PortfolioSegment, PortfolioVideoView } from '@hairuibo/portfolio-domain';
import type { PortfolioUiState } from './portfolio-ui-state';
export type PortfolioVideoClipScope = 'SEGMENT' | 'RANGE' | 'SCENE';
export interface PortfolioVideoClipEntry {
  readonly id: string;
  readonly scope: PortfolioVideoClipScope;
  readonly segmentIds: readonly string[];
  readonly shotId?: string;
  readonly label: string;
  readonly assetId: string;
  readonly assetVersionId?: string;
  readonly mimeType: string;
  readonly source: 'IMPORTED' | 'GENERATED' | 'COMPOSED';
  readonly createdAt: string;
}
export interface SceneVideoPlaylistItem {
  readonly id: string;
  readonly label: string;
  readonly segmentIds: readonly string[];
  readonly primarySegmentId: string | null;
  readonly assetId: string;
  readonly assetVersionId?: string;
  readonly sourceKind: 'CLIP' | 'RESULT';
  readonly scope: PortfolioVideoClipScope;
}
const storageKey = (projectId: string, divisionId: string): string =>
  `hairuibo.portfolio.videoClips.v1.${projectId}.${divisionId}`;
function isValidClipEntry(value: unknown): value is PortfolioVideoClipEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec['id'] === 'string' &&
    (rec['scope'] === 'SEGMENT' || rec['scope'] === 'RANGE' || rec['scope'] === 'SCENE') &&
    Array.isArray(rec['segmentIds']) &&
    rec['segmentIds'].every((id) => typeof id === 'string') &&
    typeof rec['label'] === 'string' &&
    typeof rec['assetId'] === 'string' &&
    typeof rec['mimeType'] === 'string' &&
    typeof rec['createdAt'] === 'string'
  );
}
export function loadSceneVideoClips(
  projectId: string,
  divisionId: string,
): PortfolioVideoClipEntry[] {
  if (!projectId || !divisionId || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey(projectId, divisionId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidClipEntry);
  } catch {
    return [];
  }
}
export function saveSceneVideoClips(
  projectId: string,
  divisionId: string,
  clips: readonly PortfolioVideoClipEntry[],
): void {
  if (!projectId || !divisionId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(projectId, divisionId), JSON.stringify(clips));
  } catch {
    /* Persistence in localStorage is best-effort. */
  }
}
export function addSceneVideoClip(
  projectId: string,
  divisionId: string,
  clip: PortfolioVideoClipEntry,
): PortfolioVideoClipEntry[] {
  const existing = loadSceneVideoClips(projectId, divisionId);
  const next = [clip, ...existing.filter((item) => item.id !== clip.id)];
  saveSceneVideoClips(projectId, divisionId, next);
  return next;
}
export function removeSceneVideoClip(
  projectId: string,
  divisionId: string,
  clipId: string,
): PortfolioVideoClipEntry[] {
  const existing = loadSceneVideoClips(projectId, divisionId);
  const next = existing.filter((item) => item.id !== clipId);
  saveSceneVideoClips(projectId, divisionId, next);
  return next;
}
export function clipsForSegment(
  clips: readonly PortfolioVideoClipEntry[],
  segmentId: string,
): PortfolioVideoClipEntry[] {
  const exact = clips.filter(
    (item) => item.scope === 'SEGMENT' && item.segmentIds.includes(segmentId),
  );
  const ranged = clips.filter(
    (item) => item.scope === 'RANGE' && item.segmentIds.includes(segmentId),
  );
  return [...exact, ...ranged];
}
export function sceneLevelClips(
  clips: readonly PortfolioVideoClipEntry[],
): PortfolioVideoClipEntry[] {
  return clips.filter((item) => item.scope === 'SCENE');
}
export function resolveSegmentBackendResult(
  state: PortfolioUiState,
  segmentId: string,
): PortfolioVideoView | undefined {
  if (segmentId === state.navigation?.selectedSegmentId && state.segmentView?.results) {
    const results = state.segmentView.results;
    return (
      results.find((item) => item.adopted && !item.sourceGap && item.status === 'SUCCEEDED') ??
      [...results]
        .reverse()
        .find((item) => item.status === 'SUCCEEDED' && !item.sourceGap && item.binding.assetId) ??
      results.find((item) => item.adopted) ??
      results.at(-1)
    );
  }
  const prod = state.production?.state;
  if (!prod) return undefined;
  const segResults = prod.results.filter((item) => item.segmentId === segmentId);
  if (segResults.length === 0) return undefined;
  const adoptedIds = new Set(
    prod.generationSegments
      .filter((gen) => gen.segmentId === segmentId && gen.adoptedResultId)
      .map((gen) => gen.adoptedResultId as string),
  );
  const adoptedSucceeded = segResults.find(
    (item) => adoptedIds.has(item.resultId) && item.status === 'SUCCEEDED' && item.assetId,
  );
  const latestSucceeded = [...segResults]
    .reverse()
    .find((item) => item.status === 'SUCCEEDED' && item.assetId);
  const fallback = segResults.find((item) => adoptedIds.has(item.resultId)) ?? segResults.at(-1);
  const picked = adoptedSucceeded ?? latestSucceeded ?? fallback;
  if (!picked) return undefined;
  return {
    binding: picked,
    adopted: adoptedIds.has(picked.resultId),
    status: picked.status,
    sourceGap: false,
  };
}
export function buildSceneVideoCoverage(
  segments: readonly PortfolioSegment[],
  clips: readonly PortfolioVideoClipEntry[],
  state: PortfolioUiState,
): {
  readonly readySegmentIds: ReadonlySet<string>;
  readonly playlist: readonly SceneVideoPlaylistItem[];
  readonly segmentClipMap: ReadonlyMap<string, PortfolioVideoClipEntry | PortfolioVideoView>;
} {
  const sorted = [...segments].sort((a, b) => a.order - b.order);
  const readySegmentIds = new Set<string>();
  const playlist: SceneVideoPlaylistItem[] = [];
  const segmentClipMap = new Map<string, PortfolioVideoClipEntry | PortfolioVideoView>();
  const seenClipIds = new Set<string>();
  for (const segment of sorted) {
    const segClips = clipsForSegment(clips, segment.id);
    const preferredClip = segClips[0];
    if (preferredClip) {
      segmentClipMap.set(segment.id, preferredClip);
      for (const coveredId of preferredClip.segmentIds) {
        readySegmentIds.add(coveredId);
      }
      readySegmentIds.add(segment.id);
      if (!seenClipIds.has(preferredClip.id)) {
        seenClipIds.add(preferredClip.id);
        playlist.push({
          id: preferredClip.id,
          label: preferredClip.label,
          segmentIds: preferredClip.segmentIds,
          primarySegmentId: preferredClip.segmentIds[0] ?? segment.id,
          assetId: preferredClip.assetId,
          ...(preferredClip.assetVersionId
            ? { assetVersionId: preferredClip.assetVersionId }
            : {}),
          sourceKind: 'CLIP',
          scope: preferredClip.scope,
        });
      }
      continue;
    }
    const result = resolveSegmentBackendResult(state, segment.id);
    if (result && result.status === 'SUCCEEDED' && !result.sourceGap && result.binding.assetId) {
      segmentClipMap.set(segment.id, result);
      readySegmentIds.add(segment.id);
      playlist.push({
        id: result.binding.resultId,
        label: `第${segment.order + 1}段`,
        segmentIds: [segment.id],
        primarySegmentId: segment.id,
        assetId: result.binding.assetId,
        ...(result.binding.assetVersionId
          ? { assetVersionId: result.binding.assetVersionId }
          : {}),
        sourceKind: 'RESULT',
        scope: 'SEGMENT',
      });
    }
  }
  return { readySegmentIds, playlist, segmentClipMap };
}
