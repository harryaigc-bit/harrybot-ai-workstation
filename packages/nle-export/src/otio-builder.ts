import { framesToOtioRationalTime, msToFrameCount } from './timebase';
import type {
  NleAudioClip,
  NleClip,
  NleExportProject,
  NleFrameRate,
  NleIssueMarker,
  NleMediaRef,
} from './types';
import { filePathToRfc3986Uri } from './uri';

function otioMarkerColor(severity: NleIssueMarker['severity']): string {
  switch (severity) {
    case 'BLOCKER':
      return 'RED';
    case 'ARTIFACT':
      return 'ORANGE';
    default:
      return 'CYAN';
  }
}

function buildOtioMarkers(
  markers: readonly NleIssueMarker[] | undefined,
  sourceStartFrames: number,
  fps: NleFrameRate,
): Record<string, unknown>[] {
  if (!markers || markers.length === 0) return [];
  return markers.map((marker) => {
    const durationFrames =
      marker.endMs !== undefined && marker.endMs > marker.timeMs
        ? Math.max(1, msToFrameCount(marker.endMs - marker.timeMs, fps))
        : 0;
    return {
      OTIO_SCHEMA: 'Marker.1',
      name: `[${marker.severity}/${marker.category}] ${marker.note}`.trim(),
      marked_range: {
        OTIO_SCHEMA: 'TimeRange.1',
        start_time: framesToOtioRationalTime(
          sourceStartFrames + msToFrameCount(marker.timeMs, fps),
          fps,
        ),
        duration: framesToOtioRationalTime(durationFrames, fps),
      },
      color: otioMarkerColor(marker.severity),
      metadata: {
        id: marker.id,
        severity: marker.severity,
        category: marker.category,
        note: marker.note,
      },
    };
  });
}

function makeOtioGap(frames: number, fps: NleFrameRate): Record<string, unknown> {
  return {
    OTIO_SCHEMA: 'Gap.1',
    name: 'Gap',
    source_range: {
      OTIO_SCHEMA: 'TimeRange.1',
      start_time: framesToOtioRationalTime(0, fps),
      duration: framesToOtioRationalTime(frames, fps),
    },
    effects: [],
    markers: [],
    metadata: {},
  };
}

function makeOtioTrackChildren(
  items: readonly (NleClip | NleAudioClip)[],
  mediaById: ReadonlyMap<string, NleMediaRef>,
  fps: NleFrameRate,
): Record<string, unknown>[] {
  const sorted = items.slice().sort((a, b) => a.timelineOffsetMs - b.timelineOffsetMs);
  const children: Record<string, unknown>[] = [];
  let cursorFrames = 0;

  for (const item of sorted) {
    const startFrames = Math.max(cursorFrames, msToFrameCount(item.timelineOffsetMs, fps));
    if (startFrames > cursorFrames) {
      children.push(makeOtioGap(startFrames - cursorFrames, fps));
    }
    const sourceStartFrames = msToFrameCount(item.sourceStartMs, fps);
    const durationFrames = Math.max(1, msToFrameCount(item.durationMs, fps));
    const media = mediaById.get(item.mediaId);
    const clipItem = item as NleClip;

    children.push({
      OTIO_SCHEMA: 'Clip.1',
      name: item.name,
      source_range: {
        OTIO_SCHEMA: 'TimeRange.1',
        start_time: framesToOtioRationalTime(sourceStartFrames, fps),
        duration: framesToOtioRationalTime(durationFrames, fps),
      },
      media_reference: media
        ? {
            OTIO_SCHEMA: 'ExternalReference.1',
            target_url: filePathToRfc3986Uri(media.absPath),
            available_range: {
              OTIO_SCHEMA: 'TimeRange.1',
              start_time: framesToOtioRationalTime(0, fps),
              duration: framesToOtioRationalTime(
                Math.max(durationFrames, msToFrameCount(media.durationMs, fps)),
                fps,
              ),
            },
            name: media.name,
            metadata: {},
          }
        : {
            OTIO_SCHEMA: 'MissingReference.1',
            name: item.name,
            metadata: {},
          },
      effects: [],
      markers: buildOtioMarkers(clipItem.markers, sourceStartFrames, fps),
      metadata: {
        ...(clipItem.sceneId ? { sceneId: clipItem.sceneId } : {}),
        ...(clipItem.segmentId ? { segmentId: clipItem.segmentId } : {}),
        ...(clipItem.shotId ? { shotId: clipItem.shotId } : {}),
        ...(clipItem.takeId ? { takeId: clipItem.takeId } : {}),
        ...(clipItem.coverageRole ? { coverageRole: clipItem.coverageRole } : {}),
        ...(clipItem.cameraSlot ? { cameraSlot: clipItem.cameraSlot } : {}),
        ...(clipItem.lensMm !== undefined && clipItem.lensMm !== null
          ? { lensMm: clipItem.lensMm }
          : {}),
        ...(clipItem.takeNumber !== undefined ? { takeNumber: clipItem.takeNumber } : {}),
        ...(clipItem.isCircleTake !== undefined ? { isCircleTake: clipItem.isCircleTake } : {}),
        ...(clipItem.slateNote ? { slateNote: clipItem.slateNote } : {}),
      },
    });
    cursorFrames = startFrames + durationFrames;
  }

  return children;
}

export function buildOtioObject(project: NleExportProject): Record<string, unknown> {
  const { fps } = project;
  const mediaById = new Map<string, NleMediaRef>(project.media.map((m) => [m.id, m]));

  const clipsByLane = new Map<number, NleClip[]>();
  for (const clip of project.clips) {
    const bucket = clipsByLane.get(clip.lane) ?? [];
    bucket.push(clip);
    clipsByLane.set(clip.lane, bucket);
  }
  const sortedLanes = [...clipsByLane.keys()].sort((a, b) => a - b);
  if (sortedLanes.length === 0) sortedLanes.push(0);

  const videoTracks = sortedLanes.map((lane) => ({
    OTIO_SCHEMA: 'Track.1',
    name: lane === 0 ? 'V1 (Main / Master)' : `V${lane + 1} (Coverage Lane ${lane})`,
    kind: 'Video',
    children: makeOtioTrackChildren(clipsByLane.get(lane) ?? [], mediaById, fps),
    effects: [],
    markers:
      lane === 0 && project.sceneMarkers
        ? project.sceneMarkers.map((sm) => ({
            OTIO_SCHEMA: 'Marker.1',
            name: sm.name,
            marked_range: {
              OTIO_SCHEMA: 'TimeRange.1',
              start_time: framesToOtioRationalTime(msToFrameCount(sm.timeMs, fps), fps),
              duration: framesToOtioRationalTime(0, fps),
            },
            color: 'GREEN',
            metadata: sm.note ? { note: sm.note } : {},
          }))
        : [],
    metadata: {},
  }));

  const audioByLane = new Map<number, NleAudioClip[]>();
  for (const clip of project.audioClips ?? []) {
    const laneKey = clip.lane < 0 ? Math.abs(clip.lane) : Math.max(1, clip.lane + 1);
    const bucket = audioByLane.get(laneKey) ?? [];
    bucket.push(clip);
    audioByLane.set(laneKey, bucket);
  }
  const audioTracks = [...audioByLane.keys()]
    .sort((a, b) => a - b)
    .map((laneIdx) => ({
      OTIO_SCHEMA: 'Track.1',
      name: `A${laneIdx}`,
      kind: 'Audio',
      children: makeOtioTrackChildren(audioByLane.get(laneIdx) ?? [], mediaById, fps),
      effects: [],
      markers: [],
      metadata: {},
    }));

  return {
    OTIO_SCHEMA: 'Timeline.1',
    name: project.sequenceName,
    global_start_time: framesToOtioRationalTime(0, fps),
    tracks: {
      OTIO_SCHEMA: 'Stack.1',
      name: 'tracks',
      children: [...videoTracks, ...audioTracks],
      effects: [],
      markers: [],
      metadata: {},
    },
    metadata: {
      harrybotProjectId: project.projectId,
      harrybotProjectName: project.projectName,
      aspectRatio: project.aspectRatio,
      width: project.width,
      height: project.height,
    },
  };
}

export function buildOtio(project: NleExportProject): string {
  return `${JSON.stringify(buildOtioObject(project), null, 2)}\n`;
}
