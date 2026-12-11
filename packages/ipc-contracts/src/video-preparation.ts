export interface VideoPreparationCharacter {
  readonly name: string;
  readonly look: string | null;
  readonly missingViews: readonly string[];
  readonly nanoRefined?: boolean;
}
import type {
  CoverageAxisSide,
  CoverageSetupRole,
  SegmentProductionMode,
} from '@hairuibo/portfolio-domain';
import type { SceneDpLockDto } from './film-production';
export interface VideoPreparationSetup {
  readonly shotId: string;
  readonly order: number;
  readonly label: string;
  readonly coverageRole: CoverageSetupRole;
  readonly cameraSlot?: string;
  readonly blockingCameraSetupId?: string;
  readonly lensMm?: number;
  readonly axisSide?: CoverageAxisSide;
  readonly targetCharacterIds?: readonly string[];
  readonly coverageStartOffsetSec?: number;
  readonly coverageDurationSec?: number;
  readonly manualConfirmed: boolean;
  readonly prompt: 'missing' | 'unadopted' | 'stale' | 'ready';
  readonly circleTakeId?: string | null;
  readonly takeCount: number;
}
export interface VideoPreparationSegment {
  readonly id: string;
  readonly divisionId: string;
  readonly order: number;
  readonly durationSeconds: number;
  readonly productionMode?: SegmentProductionMode;
  readonly prompt: 'missing' | 'unadopted' | 'stale' | 'ready';
  readonly characters: readonly (VideoPreparationCharacter & { readonly linked: boolean })[];
  readonly castReview: boolean;
  readonly references: { readonly images: number; readonly videos: number; readonly audio: number };
  readonly materialGaps: readonly string[];
  readonly materialReview: boolean;
  readonly preparedWorkflow: boolean;
  readonly setups?: readonly VideoPreparationSetup[];
}
export interface VideoPreparationScene {
  readonly id: string;
  readonly title: string;
  readonly divisionId: string | null;
  readonly divisionKind?: 'SCENE' | 'EPISODE';
  readonly script: 'saved' | 'missing' | 'unlinked';
  readonly cast: readonly VideoPreparationCharacter[];
  readonly location: { readonly name: string; readonly assetSaved: boolean } | null;
  readonly segments: readonly VideoPreparationSegment[];
  readonly dpLock?: SceneDpLockDto | null;
  readonly coverageSummary?: {
    readonly totalSetups: number;
    readonly circledSetups: number;
    readonly filmedSetups?: number;
    readonly readyPrompts: number;
    readonly coverageBeats: number;
    readonly editDurationSec?: number;
    readonly rawFootageDurationSec?: number;
    readonly shootingRatio?: number;
  };
}
export interface VideoPreparationProfile {
  readonly introductionSaved: boolean;
  readonly outline: {
    readonly acts: number;
    readonly scenes: number;
    readonly purposes?: number;
    readonly beats?: number;
    readonly scenesWithBeats?: number;
  };
  readonly worldEntries: number;
  readonly people: readonly {
    readonly name: string;
    readonly draftSaved: boolean;
    readonly created: boolean;
    readonly profileGaps: readonly string[];
    readonly looks: readonly VideoPreparationCharacter[];
    readonly voiceprintSaved?: boolean;
  }[];
  readonly materials: readonly {
    readonly kind: 'SCENE' | 'PROP' | 'SOUND';
    readonly name: string;
    readonly entrySaved: boolean;
    readonly imageSaved: boolean;
    readonly nanoRefined: boolean;
  }[];
}
export interface VideoPreparationSopStage {
  readonly id: string;
  readonly status: 'complete' | 'incomplete' | 'pending' | 'blocked';
  readonly missingSlots: readonly string[];
  readonly evidenceIds: readonly string[];
}
export interface VideoPreparationSopEvidence {
  readonly stages: readonly VideoPreparationSopStage[];
  readonly completedSopStages: readonly string[];
  readonly earliestIncompleteSopStage: string | null;
  readonly missingSlotsToFill: readonly string[];
}
export interface VideoPreparationView {
  readonly works: readonly { readonly id: string; readonly title: string }[];
  readonly work: {
    readonly id: string;
    readonly title: string;
    readonly formatTrack?: 'MOVIE' | 'SHORT_DRAMA';
    readonly authoredSceneCount: number;
    readonly profile: VideoPreparationProfile;
    readonly scenes: readonly VideoPreparationScene[];
    readonly sopEvidence?: VideoPreparationSopEvidence;
  } | null;
}
