/**
 * FACSAuthoringCapabilities — what the Authoring UI may offer, derived from real system facts.
 *
 * Every value is computed from something that exists today (the preview driver, the stored
 * field-persistence table, the draft contract validator, the ports that are actually wired);
 * none is a hand-set promise about a future phase. In particular `supportsMorphPreview` stays
 * false until a driver that really deforms the head is installed (F02), and
 * `supportsIndependentLateralityIntensity` stays false until the persisted AU contract can carry
 * separate left / right intensities (see UI_DOMAIN_GAP in the integration report).
 */

import { validateExpressionDraftContent } from '@hairuibo/ipc-contracts';
import { FIELD_PERSISTENCE } from '../authoring/draft-model';
import type { PreviewDriverPort, PreviewStageProvider } from './preview-stage';

export interface FACSAuthoringCapabilities {
  /** The sealed F01 head preview is embedded in the workspace. */
  readonly supports3DPreview: boolean;
  /** A driver that really deforms the head is installed (F02). */
  readonly supportsMorphPreview: boolean;
  /** The persisted AU record can store separate left / right intensities. */
  readonly supportsIndependentLateralityIntensity: boolean;
  readonly supportsDynamicPhases: boolean;
  /** Head pose has a persisted domain field. */
  readonly supportsHeadPose: boolean;
  /** Asymmetry has a persisted domain field. */
  readonly supportsAsymmetry: boolean;
  /** A built-in expression can be turned into a NEW user draft. */
  readonly supportsBuiltInCopy: boolean;
  /** A user expression can be deleted through the existing expression service. */
  readonly supportsUserDelete: boolean;
}

/** Ports and facts the capability values are derived from. */
export interface CapabilitySources {
  readonly previewStage: PreviewStageProvider;
  readonly previewDriver: Pick<PreviewDriverPort, 'kind' | 'deforms'>;
  /** The library port exposes a user-expression delete. */
  readonly canDeleteUserExpression: boolean;
  /** The authoring port can read a built-in seed to copy from. */
  readonly canReadBuiltInSeed: boolean;
}

/**
 * Probe: does the persisted AU contract keep separate side intensities? The Main-side trust
 * boundary rebuilds a clean AU object from validated values, so unknown keys are dropped. The
 * persisted contract carries `leftValue` / `rightValue` (migration m08c_facs_final_expression_side_values);
 * if they survive that rebuild, the domain really supports independent sides.
 */
export function probeIndependentSideIntensity(): boolean {
  const checked = validateExpressionDraftContent({
    name: 'probe',
    mode: 'STATIC',
    aus: [{ auNumber: 'AU1', intensity: 0.5, laterality: 'bilateral' }],
  });
  if (!checked.ok) return false;
  const withSides = validateExpressionDraftContent({
    name: 'probe',
    mode: 'STATIC',
    aus: [
      {
        auNumber: 'AU1',
        intensity: 0.5,
        laterality: 'bilateral',
        leftValue: 0.3,
        rightValue: 0.7,
      },
    ],
  });
  if (!withSides.ok) return false;
  const au: object | undefined = withSides.value.aus[0];
  return au !== undefined && 'leftValue' in au && 'rightValue' in au;
}

export function resolveFacsAuthoringCapabilities(
  sources: CapabilitySources,
): FACSAuthoringCapabilities {
  return {
    supports3DPreview: sources.previewStage.available,
    supportsMorphPreview: sources.previewDriver.kind === 'FACS3D' && sources.previewDriver.deforms,
    supportsIndependentLateralityIntensity: probeIndependentSideIntensity(),
    supportsDynamicPhases:
      FIELD_PERSISTENCE['phases.phaseType'] === 'persisted' &&
      FIELD_PERSISTENCE['phases.aus'] === 'persisted',
    supportsHeadPose: FIELD_PERSISTENCE['headPose'] === 'persisted',
    supportsAsymmetry: FIELD_PERSISTENCE['asymmetry'] === 'persisted',
    supportsBuiltInCopy: sources.canReadBuiltInSeed,
    supportsUserDelete: sources.canDeleteUserExpression,
  };
}

/** Recorded in the integration report: where the final UI expects more than the domain stores. */
export interface FacsDomainGap {
  readonly id: string;
  readonly uiExpected: string;
  readonly domainSupported: string;
  readonly minimalExtension: string;
}

export const FACS_DOMAIN_GAPS: readonly FacsDomainGap[] = [
  {
    id: 'INDEPENDENT_SIDE_INTENSITY',
    uiExpected: 'Separate L and R intensity per AU (and per phase) with a sync switch.',
    domainSupported:
      'One intensity (0–1) plus one laterality (left | right | bilateral | unilateral) per AU.',
    minimalExtension:
      'Two nullable intensity columns on expression_au / phase AU rows (left, right) with the same 0–1 range; intensity stays the master value.',
  },
  {
    id: 'EXPRESSION_TAGS',
    uiExpected: 'Tag chips on the expression card.',
    domainSupported: 'The Expression record has no tag field.',
    minimalExtension: 'A tags column (JSON text array) on the expression table.',
  },
  {
    id: 'HEAD_POSE_ASYMMETRY',
    uiExpected: 'Head and Asymmetry selectors in the Expression Info panel.',
    domainSupported: 'No persisted field (FIELD_PERSISTENCE marks both as future).',
    minimalExtension: 'Two nullable text columns for head pose and asymmetry state.',
  },
  {
    id: 'PHASE_DURATION_UNIT',
    uiExpected: 'Phase duration shown in seconds.',
    domainSupported: 'duration is stored as a bare REAL > 0; the domain does not fix the unit.',
    minimalExtension: 'None required: the UI contract treats the stored number as seconds.',
  },
];
