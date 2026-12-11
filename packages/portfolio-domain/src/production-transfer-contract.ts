import type { PortfolioProductionState } from './production-contract';
import type {
  SegmentPromptBinding,
  SegmentCharacterBinding,
  SegmentShotBinding,
  ShotPromptBinding,
  ExecutionPackageBinding,
  VideoResultBinding,
} from './binding-contract';
import type { PortfolioWorkspaceState, PortfolioEditDraft } from './workspace-contract';
import type { WorkCharacterSnapshot } from './character-snapshot-contract';
import type { PromptWorkspaceState, PromptConfiguration } from '@hairuibo/prompt-domain';
export interface PersistedPortfolioProduction {
  id: string;
  projectId: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  state: PortfolioProductionState;
}
export interface PersistedPortfolioWorkspace {
  id: string;
  projectId: string;
  revision: number;
  updatedAt: string;
  state: PortfolioWorkspaceState;
}
export interface PersistedPortfolioDraft {
  id: string;
  projectId: string;
  revision: number;
  updatedAt: string;
  state: PortfolioEditDraft;
}
export interface PortfolioPromptBindingView {
  binding: SegmentPromptBinding;
  version: PromptWorkspaceState['history']['core']['versions'][number] | null;
  configuration: PromptConfiguration | null;
  active: boolean;
  adopted: boolean;
  stale: boolean;
  needsRegeneration: boolean;
  sourceGap: boolean;
}
export interface PortfolioPromptView {
  segmentId: string;
  bindings: PortfolioPromptBindingView[];
}
export interface PortfolioCharacterOptions {
  role: string;
  usage: string;
  selectedAssetIds: string[];
  costumeAssetIds?: string[];
  propAssetIds?: string[];
  stateId?: string;
}
export type PortfolioCharacterPatch = Partial<
  Pick<
    SegmentCharacterBinding,
    | 'role'
    | 'usage'
    | 'selectedAssetIds'
    | 'stateId'
    | 'costumeAssetIds'
    | 'propAssetIds'
    | 'relationshipNotes'
  >
>;
export interface PortfolioCharacterView {
  binding: SegmentCharacterBinding;
  snapshot: WorkCharacterSnapshot | null;
  sourceGap: boolean;
  updateAvailable: boolean;
}
export type PortfolioShotPatch = Partial<
  Pick<
    SegmentShotBinding,
    | 'label'
    | 'notes'
    | 'linkedAssetIds'
    | 'manualConfirmed'
    | 'coverageRole'
    | 'cameraSlot'
    | 'blockingCameraSetupId'
    | 'lensMm'
    | 'axisSide'
    | 'targetCharacterIds'
    | 'coverageStartOffsetSec'
    | 'coverageDurationSec'
  >
> & {
  firstFrameAssetId?: string | null;
  firstFrameVersionId?: string | null;
  lastFrameAssetId?: string | null;
  lastFrameVersionId?: string | null;
};
export interface PortfolioShotView {
  shot: SegmentShotBinding;
  promptBinding: ShotPromptBinding | null;
  generationSegmentCount: number;
}
export interface PortfolioExecutionView {
  binding: ExecutionPackageBinding;
  package: PromptWorkspaceState['executionPackages'][number] | null;
  adopted: boolean;
  sourceGap: boolean;
}
export type PortfolioVideoInput =
  | { status: 'SUCCEEDED'; assetId: string; assetVersionId: string }
  | { status: 'FAILED'; failure: string };
export interface PortfolioVideoView {
  binding: VideoResultBinding;
  adopted: boolean;
  status: VideoResultBinding['status'];
  sourceGap: boolean;
}
