import {
  frameDurationFcpString,
  framesToFcpRational,
  msToFrameCount,
} from './timebase';
import type { NleAudioClip, NleClip, NleExportProject, NleIssueMarker, NleMediaRef, NleSceneMarker } from './types';
import { filePathToRfc3986Uri } from './uri';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

interface PlacedPrimary {
  readonly kind: 'clip' | 'gap';
  readonly offsetFrames: number;
  readonly durationFrames: number;
  readonly sourceStartFrames: number;
  readonly clip?: NleClip;
}

interface ChildAttachment {
  readonly kind: 'video' | 'audio';
  readonly lane: number;
  readonly timelineStartFrames: number;
  readonly durationFrames: number;
  readonly sourceStartFrames: number;
  readonly name: string;
  readonly mediaId: string;
  readonly role?: string;
  readonly markers?: readonly NleIssueMarker[];
}

function buildMarkerXml(
  markers: readonly NleIssueMarker[] | undefined,
  clipSourceStartFrames: number,
  clipDurationFrames: number,
  fps: NleExportProject['fps'],
  indent: string,
): string[] {
  if (!markers || markers.length === 0) return [];
  const lines: string[] = [];
  for (const marker of markers) {
    const markerOffset = msToFrameCount(marker.timeMs, fps);
    const localFrames = clipSourceStartFrames + Math.min(markerOffset, Math.max(0, clipDurationFrames - 1));
    const durationFrames =
      marker.endMs !== undefined && marker.endMs > marker.timeMs
        ? Math.max(1, msToFrameCount(marker.endMs - marker.timeMs, fps))
        : 1;
    const label = `[${marker.severity}/${marker.category}] ${marker.note}`.trim();
    const completedAttr = marker.severity === 'NOTE' ? '' : ' completed="0"';
    lines.push(
      `${indent}<marker start="${framesToFcpRational(localFrames, fps)}" duration="${framesToFcpRational(durationFrames, fps)}" value="${escapeXml(label)}"${completedAttr}/>`,
    );
  }
  return lines;
}

function attachToParent(
  parents: readonly PlacedPrimary[],
  timelineStartFrames: number,
): PlacedPrimary | undefined {
  for (const parent of parents) {
    if (
      timelineStartFrames >= parent.offsetFrames &&
      timelineStartFrames < parent.offsetFrames + parent.durationFrames
    ) {
      return parent;
    }
  }
  return parents[parents.length - 1];
}

export function buildFcpxml(project: NleExportProject): string {
  const { fps } = project;
  const tcFormat = fps === 23.976 ? 'NDF' : 'NDF';
  const formatId = 'r1';
  const audioRate = project.audioSampleRate ?? 48000;
  const audioChannels = project.audioChannels ?? 2;

  const assetIdByMedia = new Map<string, string>();
  const mediaById = new Map<string, NleMediaRef>();
  let nextResourceNum = 2;
  for (const media of project.media) {
    mediaById.set(media.id, media);
    assetIdByMedia.set(media.id, `r${nextResourceNum++}`);
  }

  const primaryClips = project.clips
    .filter((c) => c.lane === 0)
    .slice()
    .sort((a, b) => a.timelineOffsetMs - b.timelineOffsetMs);
  const overlayClips = project.clips
    .filter((c) => c.lane !== 0)
    .slice()
    .sort((a, b) => a.timelineOffsetMs - b.timelineOffsetMs || a.lane - b.lane);
  const audioClips: readonly NleAudioClip[] = (project.audioClips ?? [])
    .slice()
    .sort((a, b) => a.timelineOffsetMs - b.timelineOffsetMs || b.lane - a.lane);

  const spineElements: PlacedPrimary[] = [];
  let cursorFrames = 0;
  for (const clip of primaryClips) {
    const startFrames = Math.max(cursorFrames, msToFrameCount(clip.timelineOffsetMs, fps));
    if (startFrames > cursorFrames) {
      spineElements.push({
        kind: 'gap',
        offsetFrames: cursorFrames,
        durationFrames: startFrames - cursorFrames,
        sourceStartFrames: 0,
      });
    }
    const durationFrames = Math.max(1, msToFrameCount(clip.durationMs, fps));
    const sourceStartFrames = msToFrameCount(clip.sourceStartMs, fps);
    spineElements.push({
      kind: 'clip',
      offsetFrames: startFrames,
      durationFrames,
      sourceStartFrames,
      clip,
    });
    cursorFrames = startFrames + durationFrames;
  }

  // Ensure any overlay/audio clip that starts beyond primary cursor still has a covering gap
  const allChildTimes = [
    ...overlayClips.map((c) => msToFrameCount(c.timelineOffsetMs + c.durationMs, fps)),
    ...audioClips.map((c) => msToFrameCount(c.timelineOffsetMs + c.durationMs, fps)),
  ];
  const maxEndFrames = Math.max(cursorFrames, ...allChildTimes, 0);
  if (maxEndFrames > cursorFrames) {
    spineElements.push({
      kind: 'gap',
      offsetFrames: cursorFrames,
      durationFrames: maxEndFrames - cursorFrames,
      sourceStartFrames: 0,
    });
    cursorFrames = maxEndFrames;
  }

  const childrenByParentOffset = new Map<number, ChildAttachment[]>();
  const sceneMarkersByParentOffset = new Map<number, NleSceneMarker[]>();

  const pushChild = (attachment: ChildAttachment): void => {
    const parent = attachToParent(spineElements, attachment.timelineStartFrames);
    if (!parent) return;
    const bucket = childrenByParentOffset.get(parent.offsetFrames) ?? [];
    bucket.push(attachment);
    childrenByParentOffset.set(parent.offsetFrames, bucket);
  };

  for (const overlay of overlayClips) {
    pushChild({
      kind: 'video',
      lane: overlay.lane,
      timelineStartFrames: msToFrameCount(overlay.timelineOffsetMs, fps),
      durationFrames: Math.max(1, msToFrameCount(overlay.durationMs, fps)),
      sourceStartFrames: msToFrameCount(overlay.sourceStartMs, fps),
      name: overlay.name,
      mediaId: overlay.mediaId,
      ...(overlay.markers ? { markers: overlay.markers } : {}),
    });
  }

  for (const audio of audioClips) {
    pushChild({
      kind: 'audio',
      lane: audio.lane < 0 ? audio.lane : -1,
      timelineStartFrames: msToFrameCount(audio.timelineOffsetMs, fps),
      durationFrames: Math.max(1, msToFrameCount(audio.durationMs, fps)),
      sourceStartFrames: msToFrameCount(audio.sourceStartMs, fps),
      name: audio.name,
      mediaId: audio.mediaId,
      ...(audio.role ? { role: audio.role.toLowerCase() } : {}),
    });
  }

  for (const sm of project.sceneMarkers ?? []) {
    const markerFrames = msToFrameCount(sm.timeMs, fps);
    const parent = attachToParent(spineElements, markerFrames);
    if (!parent) continue;
    const bucket = sceneMarkersByParentOffset.get(parent.offsetFrames) ?? [];
    bucket.push(sm);
    sceneMarkersByParentOffset.set(parent.offsetFrames, bucket);
  }

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE fcpxml>',
    '<fcpxml version="1.10">',
    '  <resources>',
    `    <format id="${formatId}" name="FFVideoFormat_${project.width}x${project.height}_${String(fps)}" frameDuration="${frameDurationFcpString(fps)}" width="${project.width}" height="${project.height}" colorSpace="1-1-1 (Rec. 709)"/>`,
  ];

  for (const media of project.media) {
    const resId = assetIdByMedia.get(media.id)!;
    const hasVideo = media.hasVideo !== false ? '1' : '0';
    const hasAudio = media.hasAudio ? '1' : '0';
    const durFrames = Math.max(1, msToFrameCount(media.durationMs, fps));
    const audioAttrs = media.hasAudio
      ? ` audioSources="1" audioChannels="${media.audioChannels ?? audioChannels}" audioRate="${media.audioSampleRate ?? audioRate}"`
      : '';
    lines.push(
      `    <asset id="${resId}" name="${escapeXml(media.name)}" start="0s" duration="${framesToFcpRational(durFrames, fps)}" hasVideo="${hasVideo}" format="${formatId}" hasAudio="${hasAudio}"${audioAttrs}>`,
    );
    lines.push(
      `      <media-rep kind="original-media" src="${escapeXml(filePathToRfc3986Uri(media.absPath))}"/>`,
    );
    lines.push('    </asset>');
  }

  lines.push('  </resources>');
  lines.push(`  <library location="">`);
  lines.push(`    <event name="${escapeXml(project.projectName)}">`);
  lines.push(`      <project name="${escapeXml(project.sequenceName)}">`);
  lines.push(
    `        <sequence format="${formatId}" duration="${framesToFcpRational(cursorFrames, fps)}" tcStart="0s" tcFormat="${tcFormat}" audioLayout="${audioChannels === 1 ? 'mono' : 'stereo'}" audioRate="${audioRate >= 48000 ? '48k' : '44.1k'}">`,
  );
  lines.push('          <spine>');

  for (const elem of spineElements) {
    const children = childrenByParentOffset.get(elem.offsetFrames) ?? [];
    const sceneMarks = sceneMarkersByParentOffset.get(elem.offsetFrames) ?? [];

    if (elem.kind === 'gap' || !elem.clip) {
      const hasNested = children.length > 0 || sceneMarks.length > 0;
      const openTag = `            <gap name="Gap" offset="${framesToFcpRational(elem.offsetFrames, fps)}" start="0s" duration="${framesToFcpRational(elem.durationFrames, fps)}"${hasNested ? '>' : '/>'}`;
      lines.push(openTag);
      if (hasNested) {
        for (const sm of sceneMarks) {
          const localStart = Math.max(0, msToFrameCount(sm.timeMs, fps) - elem.offsetFrames);
          lines.push(
            `              <chapter-marker start="${framesToFcpRational(localStart, fps)}" duration="${framesToFcpRational(1, fps)}" value="${escapeXml(sm.name)}"/>`,
          );
        }
        for (const child of children) {
          const resId = assetIdByMedia.get(child.mediaId);
          if (!resId) continue;
          const localOffset = Math.max(0, child.timelineStartFrames - elem.offsetFrames);
          const roleAttr = child.role ? ` role="${escapeXml(child.role)}"` : '';
          const childMarkers = buildMarkerXml(
            child.markers,
            child.sourceStartFrames,
            child.durationFrames,
            fps,
            '                ',
          );
          if (childMarkers.length > 0) {
            lines.push(
              `              <asset-clip ref="${resId}" lane="${child.lane}" offset="${framesToFcpRational(localOffset, fps)}" name="${escapeXml(child.name)}" start="${framesToFcpRational(child.sourceStartFrames, fps)}" duration="${framesToFcpRational(child.durationFrames, fps)}"${roleAttr}>`,
            );
            lines.push(...childMarkers);
            lines.push('              </asset-clip>');
          } else {
            lines.push(
              `              <asset-clip ref="${resId}" lane="${child.lane}" offset="${framesToFcpRational(localOffset, fps)}" name="${escapeXml(child.name)}" start="${framesToFcpRational(child.sourceStartFrames, fps)}" duration="${framesToFcpRational(child.durationFrames, fps)}"${roleAttr}/>`,
            );
          }
        }
        lines.push('            </gap>');
      }
      continue;
    }

    const resId = assetIdByMedia.get(elem.clip.mediaId);
    if (!resId) continue;
    const clipMarkers = buildMarkerXml(
      elem.clip.markers,
      elem.sourceStartFrames,
      elem.durationFrames,
      fps,
      '              ',
    );
    const noteXml = elem.clip.slateNote
      ? [`              <note>${escapeXml(elem.clip.slateNote)}</note>`]
      : [];
    const hasNested =
      children.length > 0 || sceneMarks.length > 0 || clipMarkers.length > 0 || noteXml.length > 0;
    const audioRoleAttr =
      mediaById.get(elem.clip.mediaId)?.hasAudio === false ? '' : ' audioRole="dialogue"';
    lines.push(
      `            <asset-clip ref="${resId}" offset="${framesToFcpRational(elem.offsetFrames, fps)}" name="${escapeXml(elem.clip.name)}" start="${framesToFcpRational(elem.sourceStartFrames, fps)}" duration="${framesToFcpRational(elem.durationFrames, fps)}" tcFormat="${tcFormat}"${audioRoleAttr}${hasNested ? '>' : '/>'}`,
    );

    if (hasNested) {
      lines.push(...noteXml);
      for (const sm of sceneMarks) {
        const localStart =
          elem.sourceStartFrames + Math.max(0, msToFrameCount(sm.timeMs, fps) - elem.offsetFrames);
        lines.push(
          `              <chapter-marker start="${framesToFcpRational(localStart, fps)}" duration="${framesToFcpRational(1, fps)}" value="${escapeXml(sm.name)}"/>`,
        );
      }
      lines.push(...clipMarkers);
      for (const child of children) {
        const childResId = assetIdByMedia.get(child.mediaId);
        if (!childResId) continue;
        // FCPXML 1.10 connected clip offset is in parent clip's local media timeline
        const localOffset =
          elem.sourceStartFrames + (child.timelineStartFrames - elem.offsetFrames);
        const roleAttr = child.role ? ` role="${escapeXml(child.role)}"` : '';
        const childMarks = buildMarkerXml(
          child.markers,
          child.sourceStartFrames,
          child.durationFrames,
          fps,
          '                ',
        );
        if (childMarks.length > 0) {
          lines.push(
            `              <asset-clip ref="${childResId}" lane="${child.lane}" offset="${framesToFcpRational(Math.max(0, localOffset), fps)}" name="${escapeXml(child.name)}" start="${framesToFcpRational(child.sourceStartFrames, fps)}" duration="${framesToFcpRational(child.durationFrames, fps)}"${roleAttr}>`,
          );
          lines.push(...childMarks);
          lines.push('              </asset-clip>');
        } else {
          lines.push(
            `              <asset-clip ref="${childResId}" lane="${child.lane}" offset="${framesToFcpRational(Math.max(0, localOffset), fps)}" name="${escapeXml(child.name)}" start="${framesToFcpRational(child.sourceStartFrames, fps)}" duration="${framesToFcpRational(child.durationFrames, fps)}"${roleAttr}/>`,
          );
        }
      }
      lines.push('            </asset-clip>');
    }
  }

  lines.push('          </spine>');
  lines.push('        </sequence>');
  lines.push('      </project>');
  lines.push('    </event>');
  lines.push('  </library>');
  lines.push('</fcpxml>');
  return `${lines.join('\n')}\n`;
}
