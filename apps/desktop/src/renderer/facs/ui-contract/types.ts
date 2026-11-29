import type { ExpressionDraft, DraftAu } from '../authoring/draft-model';
import type { WorkspaceState } from '../authoring/draft-state';
import type { ExpressionPhaseType } from '@hairuibo/shared-types';

export interface FacsCameraState {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
}
/** Runtime guard for camera snapshots read from JSON or caller state. */
export function isFacsCameraState(value: unknown): value is FacsCameraState {
  if (typeof value !== 'object' || value === null) return false;
  const object = value as Record<string, unknown>;
  const vector = (candidate: unknown): candidate is readonly number[] =>
    Array.isArray(candidate) &&
    candidate.length === 3 &&
    candidate.every((n: unknown) => typeof n === 'number' && Number.isFinite(n));
  const position = object['position'];
  const target = object['target'];
  return vector(position) && vector(target) && position.some((n, i) => n !== target[i]);
}
export interface FacsUIError {
  readonly code: string;
  readonly message: string;
}
export interface FacsAUViewModel {
  readonly auId: string;
  readonly displayName: string;
  readonly description: string;
  readonly facialRegion: string;
  readonly supportsLaterality: boolean;
  readonly allowedLateralities: readonly ('LEFT' | 'RIGHT' | 'BILATERAL')[];
  readonly currentValue: number;
  readonly leftValue: number;
  readonly rightValue: number;
  readonly enabled: boolean;
  readonly runtimeAvailable: boolean;
  readonly canonicalReadOnly: true;
  readonly active: boolean;
  readonly dirty: boolean;
}
export interface FacsWorkspaceCapabilities {
  readonly canonicalReadOnly: true;
  readonly systemExpressionReadOnly: true;
  readonly preciseIntensityInput: true;
  readonly preview: 'THREE_JS';
  readonly library: 'EXPRESSION';
  readonly phases: readonly ExpressionPhaseType[];
  readonly durationUnit: 'SECONDS';
  readonly automaticCorrectives: true;
}
export interface FacsExpressionDetail {
  readonly id: string | null;
  readonly source: 'SYSTEM' | 'USER';
  readonly editable: boolean;
  readonly createdAt: string | null;
  readonly updatedAt: string | null;
  readonly draft: ExpressionDraft;
  readonly phases: readonly {
    phase: ExpressionPhaseType;
    order: number;
    durationSeconds: number | null;
    aus: readonly DraftAu[];
    performanceNote: string | null;
  }[];
}
export interface FacsPreviewState {
  readonly status: 'empty' | 'loading' | 'ready' | 'error';
  readonly headLoaded: boolean;
  readonly loading: boolean;
  readonly error: FacsUIError | null;
  readonly activeAUs: readonly FacsAUViewModel[];
  readonly currentExpression: {
    id: string | null;
    source: 'SYSTEM' | 'USER';
    mode: 'STATIC' | 'DYNAMIC';
  };
  readonly cameraState: FacsCameraState | null;
  readonly runtimeCapabilities: FacsWorkspaceCapabilities;
  readonly resetState: 'NEUTRAL' | 'ACTIVE';
}
/** Same draft/reducer model as the existing authoring workspace; no Three.js values. */
export interface FacsWorkspaceSnapshot {
  readonly version: 1;
  readonly workspace: WorkspaceState;
  readonly selectedAU: string | null;
  readonly selectedPhase: ExpressionPhaseType | null;
  readonly cameraState: FacsCameraState | null;
  readonly dirty: boolean;
  readonly loading: boolean;
  readonly error: FacsUIError | null;
}
export interface FacsExpressionListItem {
  readonly id: string;
  readonly source: 'SYSTEM' | 'USER';
  readonly storage: 'ROW' | 'KNOWLEDGE';
  readonly name: string;
  readonly editable: boolean;
}
