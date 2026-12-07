export type AssemblyTrackId = 'V1' | 'V2' | 'A1' | 'A2';
export type AssemblyTransitionKind = 'cut' | 'fade' | 'black';

export interface AssemblyIssueMarker {
  readonly id: string;
  readonly timeMs: number;
  readonly endMs?: number;
  readonly severity: 'NOTE' | 'ARTIFACT' | 'BLOCKER';
  readonly category: 'HAND' | 'FACE' | 'PHYSICS' | 'CONTINUITY' | 'AUDIO' | 'OTHER';
  readonly note: string;
}

export interface AssemblyClip {
  readonly id: string;
  readonly trackId: AssemblyTrackId;
  readonly clipOrder: number;
  readonly sourceTakeId: string | null;
  readonly assetId: string;
  readonly assetVersionId: string | null;
  readonly divisionId: string | null;
  readonly segmentId: string | null;
  readonly shotId: string | null;
  readonly label: string;
  readonly timelineStartMs: number;
  readonly sourceInMs: number;
  readonly sourceOutMs: number;
  readonly audioInMs: number | null;
  readonly audioOutMs: number | null;
  readonly audioUnlinked: boolean;
  readonly muted: boolean;
  readonly volumeDb: number;
  readonly fadeInMs: number;
  readonly fadeOutMs: number;
  readonly transitionIn: AssemblyTransitionKind;
  readonly transitionMs: number;
  readonly hasAudio: boolean;
  readonly sourceDurationMs?: number | null;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface DailiesSeedTake {
  readonly takeId: string;
  readonly assetId: string;
  readonly assetVersionId: string | null;
  readonly divisionId: string;
  readonly segmentId: string | null;
  readonly segmentIds?: readonly string[];
  readonly shotId: string | null;
  readonly coverageRole?: string | null;
  readonly cameraSlot?: string | null;
  readonly label: string;
  readonly takeNumber: number;
  readonly isCircleTake: boolean;
  readonly durationMs: number;
  readonly hasAudio: boolean;
  readonly issueMarkers?: readonly AssemblyIssueMarker[];
}

export interface SegmentInitSpec {
  readonly segmentId: string;
  readonly divisionId: string;
  readonly order: number;
  readonly defaultDurationMs: number;
  readonly preferredMasterShotId?: string | null;
}

export interface InitCutFromDailiesInput {
  readonly segments: readonly SegmentInitSpec[];
  readonly takes: readonly DailiesSeedTake[];
  readonly idFactory: () => string;
  readonly fallbackToLatest?: boolean;
}

export interface TrimClipEdgeOptions {
  readonly edge: 'IN' | 'OUT';
  readonly deltaMs: number;
  readonly unlinkAudio?: boolean;
  readonly minDurationMs?: number;
  readonly maxSourceDurationMs?: number;
}

export interface ArtifactCutawaySuggestion {
  readonly v1ClipId: string;
  readonly segmentId: string;
  readonly markerId: string;
  readonly markerCategory: AssemblyIssueMarker['category'];
  readonly markerNote: string;
  readonly patchTimelineStartMs: number;
  readonly patchDurationMs: number;
  readonly candidateTake: DailiesSeedTake;
}

export interface K16PropBeatSpec {
  readonly segmentId: string;
  readonly beatLabel?: string;
  readonly propNames: readonly string[];
}

export interface K16PropContinuityWarning {
  readonly segmentId: string;
  readonly propNames: readonly string[];
  readonly message: string;
}
