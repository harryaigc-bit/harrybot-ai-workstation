export type NleFrameRate = 24 | 23.976 | 25 | 30;

export type NleAspectRatio = '21:9' | '2.39:1' | '1.85:1' | '16:9' | '9:16';

export interface NleDimensions {
  readonly aspectRatio: NleAspectRatio;
  readonly width: number;
  readonly height: number;
}

/**
 * [FIX-5] Canonical widescreen / standard / vertical pixel mappings so
 * cinema formats (21:9, 2.39:1, 1.85:1) are never letterboxed inside 1920x1080.
 */
export const ASPECT_RATIO_DIMENSIONS: Readonly<Record<NleAspectRatio, { width: number; height: number }>> =
  {
    '21:9': { width: 2560, height: 1080 },
    '2.39:1': { width: 2048, height: 858 },
    '1.85:1': { width: 1998, height: 1080 },
    '16:9': { width: 1920, height: 1080 },
    '9:16': { width: 1080, height: 1920 },
  };

export function resolveAspectRatioDimensions(ratio?: string | null): NleDimensions {
  if (ratio && ratio in ASPECT_RATIO_DIMENSIONS) {
    const key = ratio as NleAspectRatio;
    const dims = ASPECT_RATIO_DIMENSIONS[key];
    return { aspectRatio: key, width: dims.width, height: dims.height };
  }
  return { aspectRatio: '16:9', width: 1920, height: 1080 };
}

export type NleMarkerSeverity = 'NOTE' | 'ARTIFACT' | 'BLOCKER';

export type NleMarkerCategory =
  | 'HAND'
  | 'FACE'
  | 'PHYSICS'
  | 'CONTINUITY'
  | 'AUDIO'
  | 'OTHER';

export interface NleIssueMarker {
  readonly id: string;
  readonly timeMs: number;
  readonly endMs?: number;
  readonly severity: NleMarkerSeverity;
  readonly category: NleMarkerCategory;
  readonly note: string;
}

export interface NleMediaRef {
  readonly id: string;
  readonly name: string;
  readonly absPath: string;
  readonly durationMs: number;
  readonly hasVideo?: boolean;
  readonly hasAudio?: boolean;
  readonly width?: number | null;
  readonly height?: number | null;
  readonly audioChannels?: number | null;
  readonly audioSampleRate?: number | null;
}

export interface NleClip {
  readonly id: string;
  readonly mediaId: string;
  readonly name: string;
  /** 0 = primary V1 spine; 1..N = synchronized multi-cam coverage / alt lanes. */
  readonly lane: number;
  readonly timelineOffsetMs: number;
  readonly sourceStartMs: number;
  readonly durationMs: number;
  readonly sceneId?: string;
  readonly segmentId?: string;
  readonly shotId?: string | null;
  readonly takeId?: string;
  readonly coverageRole?: string | null;
  readonly cameraSlot?: string | null;
  readonly lensMm?: number | null;
  readonly takeNumber?: number;
  readonly isCircleTake?: boolean;
  readonly slateNote?: string;
  readonly markers?: readonly NleIssueMarker[];
}

export interface NleAudioClip {
  readonly id: string;
  readonly mediaId: string;
  readonly name: string;
  /** Negative lane index (-1, -2, ...) in FCPXML; separate audio track in OTIO. */
  readonly lane: number;
  readonly timelineOffsetMs: number;
  readonly sourceStartMs: number;
  readonly durationMs: number;
  readonly role?: 'DIALOGUE' | 'SFX' | 'AMBIENCE' | 'MUSIC';
}

export interface NleSceneMarker {
  readonly timeMs: number;
  readonly name: string;
  readonly note?: string;
}

export interface NleExportProject {
  readonly projectId: string;
  readonly projectName: string;
  readonly sequenceName: string;
  readonly fps: NleFrameRate;
  readonly aspectRatio: NleAspectRatio;
  readonly width: number;
  readonly height: number;
  readonly audioSampleRate?: number;
  readonly audioChannels?: number;
  readonly media: readonly NleMediaRef[];
  readonly clips: readonly NleClip[];
  readonly audioClips?: readonly NleAudioClip[];
  readonly sceneMarkers?: readonly NleSceneMarker[];
}
