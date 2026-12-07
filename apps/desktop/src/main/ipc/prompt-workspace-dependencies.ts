import type { PromptModelAdapter, ModelMediaInput } from '@prompt-skills/h3-prompt-director';
import type { AssetGetResult } from '@hairuibo/asset-core';
import type { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import type { PromptModelOptions, ReferenceFormatTrack, ReferenceWorkScope } from '@hairuibo/ipc-contracts';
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
  /** Lists active candidate characters, scenes, and props so segmentation can allocate per-segment entities. */
  sceneMaterialCatalog?(input: {
    projectId: string;
    workId: string;
    actOrEpisodeId?: string;
  }): {
    characters: string[];
    scenes: string[];
    props: string[];
  };
  /** Syncs planned Story-Beat segment counts/durations directly into the matching Portfolio scene timeline. */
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
  /** Versions of this Project that something outside the prompt workspace refers to (e.g. a Portfolio prompt binding). */
  referencedVersionIds?(projectId: string): ReadonlySet<string>;
  /** The reference library package the brief is searched in (absent / null: no retrieval). */
  referenceLibrary?(): import('../reference-library/reference-library').ReferenceLibrary | null;
  referenceTrack?(scope: ReferenceWorkScope): ReferenceFormatTrack | undefined;
  /** Retrieve hits from the active work's 数据库 › 作品集 & user-created 通用总库 entries. */
  customLibrary?(
    briefText: string,
    workId?: string,
  ): import('@hairuibo/prompt-engine').PromptLibraryFact[];
  /** Prevent OS/app suspension while long multi-batch generations are active; returns a release callback. */
  acquireWakeLock?(): () => void;
  /** Delay in ms before automatically retrying a failed batch after reconnecting the planner adapter. */
  batchRetryDelayMs?: number;
  /** Imports compiled prompt versions from the current run directly into Portfolio (`update-existing`). */
  fillPortfolioBatch?(input: {
    projectId: string;
    workId: string;
    actOrEpisodeId: string;
    resultId: string;
    versionIds: readonly string[];
  }): Promise<void>;
  /** Describe an unannotated reference image for text-only planning models and cache into `t_asset.description`. */
  describeImageAsset?(input: {
    projectId: string;
    assetId: string;
    base64: string;
    mimeType: string;
    label: string;
    signal: AbortSignal;
  }): Promise<string | null>;
  blockingCameraHints?(projectId: string, presetId: string): readonly BlockingCameraHint[];
  applyCoverageSheet?(input: {
    projectId: string;
    workId: string;
    actOrEpisodeId: string;
    maxSegmentSeconds?: number;
    reason?: string;
    beats: CoverageSheetPlan['beats'];
  }): Promise<{ segmentCount: number; setupCount: number; totalSeconds: number } | undefined>;
}
