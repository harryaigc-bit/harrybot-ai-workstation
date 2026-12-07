import type {
  ArtifactCutawaySuggestion,
  AssemblyClip,
  DailiesSeedTake,
  InitCutFromDailiesInput,
  K16PropBeatSpec,
  K16PropContinuityWarning,
  TrimClipEdgeOptions,
} from './types';

function clipDuration(clip: AssemblyClip): number {
  return Math.max(1, clip.sourceOutMs - clip.sourceInMs);
}

function chooseLatestTake(takes: readonly DailiesSeedTake[]): DailiesSeedTake | undefined {
  if (takes.length === 0) return undefined;
  return takes.slice().sort((a, b) => b.takeNumber - a.takeNumber)[0];
}

export function initCutFromDailies(input: InitCutFromDailiesInput): AssemblyClip[] {
  const orderedSegs = input.segments.slice().sort((a, b) => a.order - b.order);
  const fallback = input.fallbackToLatest !== false;
  const clips: AssemblyClip[] = [];
  let cursorMs = 0;

  for (const [idx, seg] of orderedSegs.entries()) {
    const segTakes = input.takes.filter(
      (t) =>
        t.segmentId === seg.segmentId ||
        (t.segmentIds !== undefined && t.segmentIds.includes(seg.segmentId)),
    );
    if (segTakes.length === 0) continue;

    let selected: DailiesSeedTake | undefined;
    if (seg.preferredMasterShotId) {
      const masterTakes = segTakes.filter((t) => t.shotId === seg.preferredMasterShotId);
      selected =
        masterTakes.find((t) => t.isCircleTake) ??
        (fallback ? chooseLatestTake(masterTakes) : undefined);
    }
    if (!selected) {
      const roleMasters = segTakes.filter((t) => t.coverageRole === 'MASTER');
      selected =
        roleMasters.find((t) => t.isCircleTake) ??
        segTakes.find((t) => t.isCircleTake) ??
        (fallback ? chooseLatestTake(roleMasters) ?? chooseLatestTake(segTakes) : undefined);
    }
    if (!selected) continue;

    const durMs = Math.max(500, selected.durationMs || seg.defaultDurationMs);
    clips.push({
      id: input.idFactory(),
      trackId: 'V1',
      clipOrder: idx,
      sourceTakeId: selected.takeId,
      assetId: selected.assetId,
      assetVersionId: selected.assetVersionId,
      divisionId: seg.divisionId,
      segmentId: seg.segmentId,
      shotId: selected.shotId,
      label: selected.label,
      timelineStartMs: cursorMs,
      sourceInMs: 0,
      sourceOutMs: durMs,
      audioInMs: null,
      audioOutMs: null,
      audioUnlinked: false,
      muted: false,
      volumeDb: 0,
      fadeInMs: 0,
      fadeOutMs: 0,
      transitionIn: 'cut',
      transitionMs: 0,
      hasAudio: selected.hasAudio,
      sourceDurationMs: durMs,
    });
    cursorMs += durMs;
  }

  return clips;
}

/**
 * Trims either IN or OUT edge of a clip. When `unlinkAudio: true` is passed (Alt-drag),
 * creates a J-Cut (audio IN leads video) or L-Cut (audio OUT trails video) without shifting video bounds.
 */
export function trimClipEdge(
  clips: readonly AssemblyClip[],
  clipId: string,
  opts: TrimClipEdgeOptions,
): AssemblyClip[] {
  const minDur = opts.minDurationMs ?? 200;
  return clips.map((clip) => {
    if (clip.id !== clipId) return clip;
    const maxBound =
      opts.maxSourceDurationMs ?? clip.sourceDurationMs ?? Math.max(clip.sourceOutMs, clip.audioOutMs ?? 0);

    if (opts.unlinkAudio) {
      const curAIn = clip.audioInMs ?? clip.sourceInMs;
      const curAOut = clip.audioOutMs ?? clip.sourceOutMs;
      if (opts.edge === 'IN') {
        const nextAIn = Math.max(0, Math.min(curAOut - minDur, curAIn + opts.deltaMs));
        return {
          ...clip,
          audioUnlinked: true,
          audioInMs: nextAIn,
          audioOutMs: curAOut,
        };
      }
      const nextAOut = Math.min(maxBound, Math.max(curAIn + minDur, curAOut + opts.deltaMs));
      return {
        ...clip,
        audioUnlinked: true,
        audioInMs: curAIn,
        audioOutMs: nextAOut,
      };
    }

    if (opts.edge === 'IN') {
      const maxAdvance = clip.sourceOutMs - minDur - clip.sourceInMs;
      const clampedDelta = Math.max(-clip.sourceInMs, Math.min(maxAdvance, opts.deltaMs));
      const actualDelta =
        clip.timelineStartMs + clampedDelta < 0 ? -clip.timelineStartMs : clampedDelta;
      return {
        ...clip,
        timelineStartMs: Math.max(0, clip.timelineStartMs + actualDelta),
        sourceInMs: clip.sourceInMs + actualDelta,
      };
    }

    const nextOut = Math.min(maxBound, Math.max(clip.sourceInMs + minDur, clip.sourceOutMs + opts.deltaMs));
    return {
      ...clip,
      sourceOutMs: nextOut,
    };
  });
}

/**
 * Blade split (`B` key): splits a clip cleanly into two contiguous pieces at `timelineMs`.
 */
export function splitClipAt(
  clips: readonly AssemblyClip[],
  clipId: string,
  timelineMs: number,
  idFactory: () => string,
): AssemblyClip[] {
  const idx = clips.findIndex((c) => c.id === clipId);
  if (idx < 0) return [...clips];
  const target = clips[idx]!;
  const dur = clipDuration(target);
  const offsetInClip = timelineMs - target.timelineStartMs;
  if (offsetInClip < 100 || dur - offsetInClip < 100) {
    throw new Error('切分点太靠近片段首尾边界（每段至少保留 100ms）');
  }

  const splitSource = target.sourceInMs + offsetInClip;
  const splitAudio =
    target.audioUnlinked && target.audioInMs !== null && target.audioOutMs !== null
      ? Math.max(target.audioInMs + 1, Math.min(target.audioOutMs - 1, target.audioInMs + offsetInClip))
      : null;

  const left: AssemblyClip = {
    ...target,
    sourceOutMs: splitSource,
    ...(target.audioUnlinked && splitAudio !== null
      ? { audioOutMs: splitAudio }
      : {}),
  };

  const right: AssemblyClip = {
    ...target,
    id: idFactory(),
    clipOrder: target.clipOrder + 1,
    timelineStartMs: target.timelineStartMs + offsetInClip,
    sourceInMs: splitSource,
    transitionIn: 'cut',
    transitionMs: 0,
    ...(target.audioUnlinked && splitAudio !== null
      ? { audioInMs: splitAudio }
      : {}),
  };

  const out: AssemblyClip[] = [];
  for (let i = 0; i < clips.length; i++) {
    if (i === idx) {
      out.push(left, right);
    } else {
      const item = clips[i]!;
      out.push(
        item.trackId === target.trackId && item.clipOrder > target.clipOrder
          ? { ...item, clipOrder: item.clipOrder + 1 }
          : item,
      );
    }
  }
  return out;
}

/**
 * Live multi-cam switching on a Beat:
 * - `REPLACE_V1`: hot-swaps the primary V1 clip to another angle/take
 * - `OVERLAY_V2`: leaves V1 & its dialogue intact and places the alternate shot as a V2 cutaway overlay
 */
export function switchSetupOnClip(
  clips: readonly AssemblyClip[],
  clipId: string,
  targetTake: DailiesSeedTake,
  mode: 'REPLACE_V1' | 'OVERLAY_V2',
  idFactory: () => string,
  overlayWindow?: { readonly timelineStartMs?: number; readonly durationMs?: number },
): AssemblyClip[] {
  const target = clips.find((c) => c.id === clipId);
  if (!target) return [...clips];

  if (mode === 'REPLACE_V1') {
    const desiredDur = clipDuration(target);
    const boundedDur = Math.max(
      200,
      Math.min(desiredDur, targetTake.durationMs || desiredDur),
    );
    return clips.map((clip) =>
      clip.id === clipId
        ? {
            ...clip,
            sourceTakeId: targetTake.takeId,
            assetId: targetTake.assetId,
            assetVersionId: targetTake.assetVersionId,
            shotId: targetTake.shotId,
            label: targetTake.label,
            sourceInMs: 0,
            sourceOutMs: boundedDur,
            hasAudio: targetTake.hasAudio,
            sourceDurationMs: targetTake.durationMs,
          }
        : clip,
    );
  }

  const v1Dur = clipDuration(target);
  const startMs = Math.max(
    target.timelineStartMs,
    overlayWindow?.timelineStartMs ?? target.timelineStartMs,
  );
  const maxDur = Math.min(
    target.timelineStartMs + v1Dur - startMs,
    targetTake.durationMs || v1Dur,
  );
  const durMs = Math.max(200, Math.min(maxDur, overlayWindow?.durationMs ?? maxDur));
  const v2Order = clips.filter((c) => c.trackId === 'V2').length;

  const overlayClip: AssemblyClip = {
    id: idFactory(),
    trackId: 'V2',
    clipOrder: v2Order,
    sourceTakeId: targetTake.takeId,
    assetId: targetTake.assetId,
    assetVersionId: targetTake.assetVersionId,
    divisionId: target.divisionId,
    segmentId: target.segmentId,
    shotId: targetTake.shotId,
    label: `${targetTake.label}（遮盖）`,
    timelineStartMs: startMs,
    sourceInMs: 0,
    sourceOutMs: durMs,
    audioInMs: null,
    audioOutMs: null,
    audioUnlinked: false,
    muted: true,
    volumeDb: 0,
    fadeInMs: 0,
    fadeOutMs: 0,
    transitionIn: 'cut',
    transitionMs: 0,
    hasAudio: targetTake.hasAudio,
    sourceDurationMs: targetTake.durationMs,
  };

  return [...clips, overlayClip];
}

const CUTAWAY_ROLE_PRIORITY: readonly string[] = ['CU', 'INSERT', 'OTS', 'REACTION', 'MCU', 'WIDE'];

function cutawayRoleRank(role?: string | null): number {
  if (!role) return 99;
  const idx = CUTAWAY_ROLE_PRIORITY.indexOf(role);
  return idx >= 0 ? idx : 50;
}

/**
 * Inspects V1 clips whose source take has `ARTIFACT` or `BLOCKER` markers,
 * computes a ±400ms patch interval, and suggests clean alternate coverage takes
 * from the same Beat (`CU -> INSERT -> OTS -> REACTION -> MCU`) for V2 overlay.
 */
export function suggestArtifactCutaways(
  clips: readonly AssemblyClip[],
  takes: readonly DailiesSeedTake[],
): ArtifactCutawaySuggestion[] {
  const takeById = new Map<string, DailiesSeedTake>(takes.map((t) => [t.takeId, t]));
  const suggestions: ArtifactCutawaySuggestion[] = [];

  for (const clip of clips) {
    if (clip.trackId !== 'V1' || !clip.sourceTakeId || !clip.segmentId) continue;
    const sourceTake = takeById.get(clip.sourceTakeId);
    if (!sourceTake?.issueMarkers || sourceTake.issueMarkers.length === 0) continue;

    const v1Dur = clipDuration(clip);
    const clipEndTimeline = clip.timelineStartMs + v1Dur;

    for (const marker of sourceTake.issueMarkers) {
      if (marker.severity !== 'ARTIFACT' && marker.severity !== 'BLOCKER') continue;
      if (marker.timeMs < clip.sourceInMs || marker.timeMs > clip.sourceOutMs) continue;

      const markerLocalStart = marker.timeMs - clip.sourceInMs;
      const markerLocalEnd = Math.max(
        markerLocalStart,
        (marker.endMs ?? marker.timeMs) - clip.sourceInMs,
      );
      const patchTimelineStartMs = Math.max(
        clip.timelineStartMs,
        clip.timelineStartMs + markerLocalStart - 400,
      );
      const patchTimelineEndMs = Math.min(
        clipEndTimeline,
        clip.timelineStartMs + markerLocalEnd + 400,
      );
      const patchDurationMs = Math.max(800, patchTimelineEndMs - patchTimelineStartMs);

      const candidates = takes
        .filter((cand) => {
          if (cand.takeId === sourceTake.takeId) return false;
          const sameSeg =
            cand.segmentId === clip.segmentId ||
            (cand.segmentIds !== undefined && cand.segmentIds.includes(clip.segmentId!));
          if (!sameSeg) return false;
          const hasHazard = (cand.issueMarkers ?? []).some(
            (m) => m.severity === 'ARTIFACT' || m.severity === 'BLOCKER',
          );
          return !hasHazard && cand.durationMs >= Math.min(800, patchDurationMs);
        })
        .slice()
        .sort((a, b) => {
          if (a.isCircleTake !== b.isCircleTake) return a.isCircleTake ? -1 : 1;
          const rankDiff = cutawayRoleRank(a.coverageRole) - cutawayRoleRank(b.coverageRole);
          if (rankDiff !== 0) return rankDiff;
          return b.takeNumber - a.takeNumber;
        });

      const best = candidates[0];
      if (!best) continue;

      suggestions.push({
        v1ClipId: clip.id,
        segmentId: clip.segmentId,
        markerId: marker.id,
        markerCategory: marker.category,
        markerNote: marker.note,
        patchTimelineStartMs,
        patchDurationMs: Math.min(patchDurationMs, best.durationMs),
        candidateTake: best,
      });
    }
  }

  return suggestions;
}

/**
 * Checks whether trimming/switching a clip touches a Beat that holds K16 critical prop/continuity beats.
 */
export function checkK16KeyPropContinuity(
  affectedClip: Pick<AssemblyClip, 'segmentId'>,
  keyPropBeats: readonly K16PropBeatSpec[],
): K16PropContinuityWarning | null {
  if (!affectedClip.segmentId) return null;
  const match = keyPropBeats.find((b) => b.segmentId === affectedClip.segmentId);
  if (!match || match.propNames.length === 0) return null;
  return {
    segmentId: match.segmentId,
    propNames: match.propNames,
    message: `注意（K16 孤证保护）：该段涉及关键道具「${match.propNames.join('、')}」交接连戏，裁切或换机位后请核对上下镜头因果连续性。`,
  };
}
