import type { ExpressionPhaseType } from '@hairuibo/shared-types';
import type { ExpressionDraft } from './draft-model';
export interface FacialPreviewAu {
  readonly code: string;
  readonly intensity: number;
  readonly laterality: string | null;
}
export interface FacialPreviewState {
  readonly activeAUs: readonly FacialPreviewAu[];
  readonly mutedAUs?: readonly string[];
  readonly phase: ExpressionPhaseType | null;
  readonly gaze: { readonly direction: string | null; readonly intensity: number | null } | null;
  readonly blink: { readonly mode: string | null; readonly rate: number | null } | null;
  readonly head: null;
  readonly jaw: { readonly state: string | null; readonly intensity: number | null } | null;
  readonly lips?: { readonly state: string | null; readonly intensity: number | null } | null;
}
export interface FacialPreviewDriver {
  readonly kind: 'NONE' | 'FACS3D';
  readonly deforms: boolean;
  applyFacialState(state: FacialPreviewState): void;
}
export class NoopFacialPreviewDriver implements FacialPreviewDriver {
  readonly kind = 'NONE' as const;
  readonly deforms = false;
  lastState: FacialPreviewState | null = null;
  applyFacialState(state: FacialPreviewState): void {
    this.lastState = state;
  }
}
export function buildFacialPreviewState(
  draft: ExpressionDraft,
  phase: ExpressionPhaseType | null,
): FacialPreviewState {
  const selected =
    draft.mode === 'DYNAMIC' && phase !== null
      ? draft.phases.find((candidate) => candidate.phaseType === phase)
      : undefined;
  const overrides = new Map(
    (selected?.aus ?? []).filter((au) => au.enabled).map((au) => [au.auNumber, au]),
  );
  const base = draft.aus.filter((au) => au.enabled).map((au) => overrides.get(au.auNumber) ?? au);
  const extra = [...overrides.values()].filter(
    (au) => !draft.aus.some((candidate) => candidate.auNumber === au.auNumber && candidate.enabled),
  );
  const p = draft.performance;
  return {
    mutedAUs: [
      ...new Set(
        [...draft.aus, ...(selected?.aus ?? [])]
          .filter((au) => !au.enabled)
          .map((au) => au.auNumber),
      ),
    ],
    activeAUs: [...base, ...extra].flatMap<FacialPreviewAu>((au) =>
      au.leftValue !== undefined && au.rightValue !== undefined
        ? [
            { code: au.auNumber, intensity: au.leftValue, laterality: 'left' },
            { code: au.auNumber, intensity: au.rightValue, laterality: 'right' },
          ]
        : [{ code: au.auNumber, intensity: au.intensity, laterality: au.laterality }],
    ),
    phase: selected ? selected.phaseType : null,
    gaze:
      p.gazeDirection !== null || p.gazeIntensity !== null
        ? { direction: p.gazeDirection, intensity: p.gazeIntensity }
        : null,
    blink:
      p.blinkMode !== null || p.blinkRate !== null
        ? { mode: p.blinkMode, rate: p.blinkRate }
        : null,
    head: null,
    jaw:
      p.jawState !== null || p.jawIntensity !== null
        ? { state: p.jawState, intensity: p.jawIntensity }
        : null,
    lips:
      p.lipsState !== null || p.lipsIntensity !== null
        ? { state: p.lipsState, intensity: p.lipsIntensity }
        : null,
  };
}
