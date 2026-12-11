import type { PromptConfiguration } from '@hairuibo/prompt-domain';
import type {
  CoverageAxisSide,
  CoverageSetupRole,
  PortfolioCharacterOptions,
  PortfolioCharacterPatch,
  PortfolioShotPatch,
  SegmentProductionMode,
  PortfolioVideoInput,
} from '@hairuibo/portfolio-domain';
export interface PortfolioDivisionScope {
  workId: string;
  actOrEpisodeId: string;
}
export interface PortfolioSegmentSelection extends PortfolioDivisionScope {
  segmentId: string;
}
export interface PortfolioShotSelection extends PortfolioSegmentSelection {
  shotId: string;
}
export interface PortfolioGenerationSelection extends PortfolioShotSelection {
  generationSegmentId: string;
}
type Division = PortfolioDivisionScope;
type Segment = PortfolioSegmentSelection;
type Shot = PortfolioShotSelection;
type Generation = PortfolioGenerationSelection;
export type PortfolioCommand =
  | (Division & {
      action: 'fill-prompts';
      resultId: string;
      versionIds: string[];
      mode?: 'auto' | 'update-existing' | 'append' | 'overwrite';
    })
  | (Division & { action: 'restore-scene-snapshot'; snapshotId: string })
  | (Division & { action: 'delete-scene-snapshot'; snapshotId: string })
  | (Division & {
      action: 'align-scene-duration';
      targetDurationSeconds: number;
      maxSegmentSeconds?: number;
      replaceEmptySegments?: boolean;
      segmentDurations?: number[];
    })
  | (Division & { action: 'sync-scene-assets'; segmentId?: string })
  | { action: 'create-division'; workId: string; title: string }
  | (Division & { action: 'create-segment'; durationSeconds: number })
  | (Segment & { action: 'resize-segment'; durationSeconds: number })
  | (Segment & { action: 'set-segment-assets'; assetIds: string[] })
  | (Segment & {
      action: 'set-segment-frames';
      shotId?: string;
      firstFrameAssetId?: string | null;
      firstFrameVersionId?: string | null;
      lastFrameAssetId?: string | null;
      lastFrameVersionId?: string | null;
    })
  | (Segment & { action: 'delete-segment'; confirmArchive?: boolean })
  | (Segment & { action: 'remove-segment'; confirmArchive?: boolean })
  | (Division & { action: 'clear-scene-segments'; confirmArchive?: boolean })
  | (Segment & { action: 'add-node'; timeSeconds: number; label: string; confirmArchive?: boolean })
  | (Division & {
      action: 'edit-node';
      nodeId: string;
      patch: { label?: string; timeSeconds?: number };
      consumeDraft?: { segmentId: string; revision: number };
    })
  | (Division & { action: 'delete-node'; nodeId: string; confirmArchive?: boolean })
  | (Division & {
      action: 'timeline-settings';
      timelineId: string;
      patch: { totalDurationSeconds?: number; displayScale?: 0.6 | 1 | 1.6 };
    })
  | (Segment & {
      action: 'bind-prompt';
      versionId: string;
      adopt?: boolean;
      confirmReplace?: boolean;
    })
  | (Segment & { action: 'adopt-prompt'; bindingId: string; confirmReplace?: boolean })
  | (Segment & { action: 'archive-prompt'; bindingId: string })
  | (Segment & { action: 'edit-prompt'; bindingId: string; text: string; confirmReplace?: boolean })
  | (Segment & {
      action: 'compile-prompt';
      configuration: PromptConfiguration;
      modelProfileId: string;
      shotId?: string;
      adopt?: boolean;
      confirmReplace?: boolean;
    })
  | (Segment & { action: 'add-character'; characterId: string; options: PortfolioCharacterOptions })
  | (Segment & { action: 'remove-character'; bindingId: string })
  | (Segment & { action: 'edit-character'; bindingId: string; patch: PortfolioCharacterPatch })
  | { action: 'sync-character'; workId: string; characterId: string }
  | (Segment & { action: 'import-director' })
  | (Segment & { action: 'create-shot'; label: string })
  | (Shot & { action: 'edit-shot'; patch: PortfolioShotPatch })
  | (Segment & { action: 'reorder-shots'; shotIds: string[] })
  | (Shot & { action: 'archive-shot'; confirmArchive?: boolean })
  | (Shot & { action: 'restore-shot' })
  | (Shot & { action: 'bind-shot-prompt'; promptBindingId: string; confirmReplace?: boolean })
  | (Shot & {
      action: 'create-generation';
      promptBindingId: string;
      modelProfileId: string;
      assetIds: string[];
    })
  | (Generation & { action: 'create-package'; modelProfileId: string })
  | (Generation & { action: 'adopt-package'; packageBindingId: string; confirmReplace?: boolean })
  | (Generation & { action: 'attach-result'; packageBindingId: string; input: PortfolioVideoInput })
  | (Generation & { action: 'adopt-result'; resultId: string; confirmReplace?: boolean })
  | (Segment & { action: 'set-segment-production-mode'; productionMode: SegmentProductionMode })
  | (Division & {
      action: 'apply-coverage-sheet';
      reason?: string;
      maxSegmentSeconds?: number;
      beats: readonly {
        readonly sourceBeatId?: string;
        readonly durationSeconds: number;
        readonly plannedCharacters?: readonly string[];
        readonly plannedScenes?: readonly string[];
        readonly plannedProps?: readonly string[];
        readonly setups: readonly {
          readonly label: string;
          readonly notes?: string;
          readonly linkedAssetIds?: readonly string[];
          readonly manualConfirmed?: boolean;
          readonly coverageRole: CoverageSetupRole;
          readonly cameraSlot?: string;
          readonly blockingCameraSetupId?: string;
          readonly lensMm?: number;
          readonly axisSide?: CoverageAxisSide;
          readonly targetCharacterIds?: readonly string[];
          readonly coverageStartOffsetSec?: number;
          readonly coverageDurationSec?: number;
        }[];
      }[];
    })
  | (Division & {
      action: 'adopt-shot-prompts-batch';
      bindings: readonly {
        readonly segmentId: string;
        readonly shotId: string;
        readonly promptVersionId: string;
      }[];
      confirmReplace?: boolean;
    });
