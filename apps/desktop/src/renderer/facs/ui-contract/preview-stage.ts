/**
 * FACSPreviewStage boundary (AUTHORING-B interface preparation).
 *
 *   Authoring Draft ──▶ FacialPreviewState ──▶ PreviewDriverPort ──▶ Neutral preview (today)
 *                                                                └─▶ F02 morph driver (future)
 *
 * The stage owns the *shell* around the sealed F01 head preview. The shell's size, position and
 * styling can change freely: F01's controller is created once per mount and never sees them.
 * The UI only ever sees the stable `PreviewStageStatus` below — never Three.js objects and never
 * the controller's internal state.
 *
 * Nothing here deforms the head. `PreviewDriverPort` is the existing AUTHORING-A
 * `FacialPreviewDriver`; when F02 lands only the driver implementation is replaced.
 */

import type { PreviewState } from '../head-preview-controller';
import type { FacialPreviewDriver, FacialPreviewState } from '../authoring/facial-preview-driver';

/** The replaceable seam between the draft and any head deformation. */
export type PreviewDriverPort = FacialPreviewDriver;
export type PreviewDriverInput = FacialPreviewState;

/** What the UI may know about the preview. Deliberately coarse and stable. */
export type PreviewStageStatus =
  /** No model asset chosen yet. */
  | 'idle'
  | 'loading'
  | 'ready'
  /** The chosen asset does not exist in the current project. */
  | 'asset-missing'
  /** WebGL / the 3D renderer could not be initialised. */
  | 'renderer-unavailable'
  /** Any other load / parse failure. */
  | 'error';

/** F01 controller state → UI status. Total over `PreviewState`. */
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

/** Whether the current driver really moves the face, as the UI should describe it. */
export type PreviewDeformationMode = 'neutral' | 'morph';

export interface PreviewStageViewModel {
  readonly status: PreviewStageStatus;
  /** 'neutral' until a driver that really deforms the head is installed (F02). */
  readonly deformationMode: PreviewDeformationMode;
  /** Mirrors the driver: false means parameter edits do not change the head. */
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

/**
 * Props of the stage component. The shell around F01 is replaceable; `onStatusChange` is how the
 * UI learns the preview status without touching the controller.
 */
export interface FACSPreviewStageProps {
  readonly assetId: string | null;
  readonly driver: PreviewDriverPort;
  readonly facialState: FacialPreviewState;
  readonly selectedAuCode: string | null;
  readonly onAssetChange: (assetId: string | null) => void;
  readonly onStatusChange?: (status: PreviewStageStatus) => void;
}

/** Facts about the production preview provider (F01) used by the capability contract. */
export interface PreviewStageProvider {
  readonly provider: 'F01_THREE_HEAD_PREVIEW';
  /** The sealed F01 preview is embedded in the workspace. */
  readonly available: boolean;
}

export const PRODUCTION_PREVIEW_STAGE_PROVIDER: PreviewStageProvider = {
  provider: 'F01_THREE_HEAD_PREVIEW',
  available: true,
};
