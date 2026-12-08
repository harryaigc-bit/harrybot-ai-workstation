import { validateExpressionDraftContent } from '@hairuibo/ipc-contracts';
import { FIELD_PERSISTENCE } from '../authoring/draft-model';
import type { PreviewDriverPort, PreviewStageProvider } from './preview-stage';
export interface FACSAuthoringCapabilities {
  readonly supports3DPreview: boolean;
  readonly supportsMorphPreview: boolean;
  readonly supportsIndependentLateralityIntensity: boolean;
  readonly supportsDynamicPhases: boolean;
  readonly supportsHeadPose: boolean;
  readonly supportsAsymmetry: boolean;
  readonly supportsBuiltInCopy: boolean;
  readonly supportsUserDelete: boolean;
}
export interface CapabilitySources {
  readonly previewStage: PreviewStageProvider;
  readonly previewDriver: Pick<PreviewDriverPort, 'kind' | 'deforms'>;
  readonly canDeleteUserExpression: boolean;
  readonly canReadBuiltInSeed: boolean;
}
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
