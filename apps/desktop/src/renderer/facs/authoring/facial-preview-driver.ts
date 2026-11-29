/**
 * Facial preview hook (the F02 boundary).
 *
 * The workspace describes the selected expression as FacialPreviewState. Drivers can record
 * that state or apply it to the production head without changing the authoring draft.
 */

import type { ExpressionPhaseType } from '@hairuibo/shared-types';
import type { ExpressionDraft } from './draft-model';

export interface FacialPreviewAu {
  readonly code: string;
  /** Domain value 0.0–1.0. */
  readonly intensity: number;
  readonly laterality: string | null;
}

export interface FacialPreviewState {
  /** Enabled AUs only (muted AUs are not part of the previewed face). */
  readonly activeAUs: readonly FacialPreviewAu[];
  /** Explicit preview mutes also veto performance shortcuts. Optional for older callers. */
  readonly mutedAUs?: readonly string[];
  /** Selected phase of a DYNAMIC expression, else null. */
  readonly phase: ExpressionPhaseType | null;
  readonly gaze: { readonly direction: string | null; readonly intensity: number | null } | null;
  readonly blink: { readonly mode: string | null; readonly rate: number | null } | null;
  /** No domain field yet (reserved). */
  readonly head: null;
  readonly jaw: { readonly state: string | null; readonly intensity: number | null } | null;
  /** Optional for older preview callers. */
  readonly lips?: { readonly state: string | null; readonly intensity: number | null } | null;
}

export interface FacialPreviewDriver {
  /** 'NONE' = nothing is deformed; a future F02 driver reports 'FACS3D'. */
  readonly kind: 'NONE' | 'FACS3D';
  /** True only for a driver that really deforms the head. */
  readonly deforms: boolean;
  applyFacialState(state: FacialPreviewState): void;
}

/** Records the last state; deforms nothing. */
export class NoopFacialPreviewDriver implements FacialPreviewDriver {
  readonly kind = 'NONE' as const;
  readonly deforms = false;
  lastState: FacialPreviewState | null = null;
  applyFacialState(state: FacialPreviewState): void {
    this.lastState = state;
  }
}

/**
 * The state for a draft at the selected phase. For a phase with AU overrides the phase AU
 * intensity replaces the base AU's (same rule as the existing ExpressionResolverService).
 */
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
