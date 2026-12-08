import type { PreviewState } from '../head-preview-controller';
import type { FacialPreviewDriver, FacialPreviewState } from '../authoring/facial-preview-driver';
export type PreviewDriverPort = FacialPreviewDriver;
export type PreviewDriverInput = FacialPreviewState;
export type PreviewStageStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  /** The chosen asset does not exist in the current project. */
  | 'asset-missing'
  /** WebGL / the 3D renderer could not be initialised. */
  | 'renderer-unavailable'
  /** Any other load / parse failure. */
  | 'error';
export function toPreviewStageStatus(state: PreviewState): PreviewStageStatus {
  switch (state.status) {
    case 'idle':
      return 'idle';
    case 'loading':
      return 'loading';
    case 'loaded':
      return 'ready';
    case 'error':
      if (state.errorKind === 'missing-asset') return 'asset-missing';
      if (state.errorKind === 'renderer-init') return 'renderer-unavailable';
      return 'error';
  }
}
export type PreviewDeformationMode = 'neutral' | 'morph';
export interface PreviewStageViewModel {
  readonly status: PreviewStageStatus;
  readonly deformationMode: PreviewDeformationMode;
  readonly deformationApplied: boolean;
  readonly assetId: string | null;
  readonly activeAuCount: number;
  readonly selectedAuCode: string | null;
  readonly phase: FacialPreviewState['phase'];
}
export function buildPreviewStageViewModel(input: {
  readonly status: PreviewStageStatus;
  readonly assetId: string | null;
  readonly driver: Pick<PreviewDriverPort, 'deforms' | 'kind'>;
  readonly facialState: FacialPreviewState;
  readonly selectedAuCode: string | null;
}): PreviewStageViewModel {
  const morph = input.driver.kind === 'FACS3D' && input.driver.deforms;
  return {
    status: input.status,
    deformationMode: morph ? 'morph' : 'neutral',
    deformationApplied: morph,
    assetId: input.assetId,
    activeAuCount: input.facialState.activeAUs.length,
    selectedAuCode: input.selectedAuCode,
    phase: input.facialState.phase,
  };
}
export interface FACSPreviewStageProps {
  readonly assetId: string | null;
  readonly driver: PreviewDriverPort;
  readonly facialState: FacialPreviewState;
  readonly selectedAuCode: string | null;
  readonly onAssetChange: (assetId: string | null) => void;
  readonly onStatusChange?: (status: PreviewStageStatus) => void;
}
export interface PreviewStageProvider {
  readonly provider: 'F01_THREE_HEAD_PREVIEW';
  readonly available: boolean;
}
export const PRODUCTION_PREVIEW_STAGE_PROVIDER: PreviewStageProvider = {
  provider: 'F01_THREE_HEAD_PREVIEW',
  available: true,
};
