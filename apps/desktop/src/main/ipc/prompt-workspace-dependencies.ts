import type { PromptModelAdapter, ModelMediaInput } from '@prompt-skills/h3-prompt-director';
import type { AssetGetResult } from '@hairuibo/asset-core';
import type { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import type {
  PromptModelOptions,
  ReferenceFormatTrack,
  ReferenceWorkScope,
  WorkSeriesBibleDto,
} from '@hairuibo/ipc-contracts';
import type {
  BlockingCameraHint,
  CoverageSheetPlan,
  M08PromptFactReaders,
  WorkspaceExecutionPackageInput,
  WorkspaceProviderResolver,
} from '@hairuibo/prompt-engine';
export interface PromptExecutionTarget {
  profile: WorkspaceExecutionPackageInput['profile'];
  definition: WorkspaceExecutionPackageInput['definition'];
  source: WorkspaceExecutionPackageInput['capabilitySource'];
  providerId: string;
  resolver: WorkspaceProviderResolver;
}
export interface PromptWorkspaceDependencies {
  repository: PromptWorkspaceRepository;
  readers: M08PromptFactReaders;
  guard: import('./prompt-session-guard').PromptSessionGuard;
  media(asset: AssetGetResult): Promise<ModelMediaInput>;
  planning(
    modelProfileId: string,
    signal: AbortSignal,
    onEvent?: (event: import('./prompt-call-log').PromptCallEvent) => void,
    antigravityModelId?: string,
  ): Promise<PromptModelAdapter & { dispose?(): void }>;
  execution(
    modelProfileId: string,
    target: string,
    version: string,
  ): Promise<PromptExecutionTarget>;
  modelOptions(discoverCliModels?: boolean): Promise<PromptModelOptions>;
  production?(): import('@hairuibo/portfolio-domain').PortfolioProductionState | null;
  sceneMaterialCatalog?(input: {
    projectId: string;
    workId: string;
    actOrEpisodeId?: string;
  }): {
    characters: string[];
    scenes: string[];
    props: string[];
  };
  syncSceneSegments?(input: {
    projectId: string;
    workId: string;
    actOrEpisodeId: string;
    segmentDurations: readonly number[];
    maxSegmentSeconds: number;
    overwriteExisting?: boolean;
    snapshotReason?: string;
    segmentEntities?: readonly {
      readonly characters?: readonly string[];
      readonly scenes?: readonly string[];
      readonly props?: readonly string[];
    }[];
  }):
    | {
        changed: boolean;
        count: number;
        totalSeconds: number;
        segmentIds?: string[];
        skippedReason?: string;
      }
    | Promise<{
        changed: boolean;
        count: number;
        totalSeconds: number;
        segmentIds?: string[];
        skippedReason?: string;
      }>;
  referencedVersionIds?(projectId: string): ReadonlySet<string>;
  referenceLibrary?(): import('../reference-library/reference-library').ReferenceLibrary | null;
  referenceTrack?(scope: ReferenceWorkScope): ReferenceFormatTrack | undefined;
  customLibrary?(
    briefText: string,
    workId?: string,
  ): import('@hairuibo/prompt-engine').PromptLibraryFact[];
  acquireWakeLock?(): () => void;
  batchRetryDelayMs?: number;
  fillPortfolioBatch?(input: {
    projectId: string;
    workId: string;
    actOrEpisodeId: string;
    resultId: string;
    versionIds: readonly string[];
  }): Promise<void>;
  describeImageAsset?(input: {
    projectId: string;
    assetId: string;
    base64: string;
    mimeType: string;
    label: string;
    signal: AbortSignal;
  }): Promise<string | null>;
  blockingCameraHints?(projectId: string, presetId: string): readonly BlockingCameraHint[];
  seriesBible?(
    projectId: string,
    storyTitle: string,
    category?: string | null,
  ): WorkSeriesBibleDto | null;
  resolveSeriesSharedAssets?(
    projectId: string,
    sharedAssetIds: readonly string[],
  ): readonly { readonly assetId: string; readonly name: string; readonly libraryKey?: string }[];
  applyCoverageSheet?(input: {
    projectId: string;
    workId: string;
    actOrEpisodeId: string;
    maxSegmentSeconds?: number;
    reason?: string;
    beats: CoverageSheetPlan['beats'];
  }): Promise<{ segmentCount: number; setupCount: number; totalSeconds: number; droppedCharacterNames?: readonly string[] } | undefined>;
}
