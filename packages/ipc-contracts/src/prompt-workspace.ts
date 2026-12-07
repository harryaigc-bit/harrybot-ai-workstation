import type { CoverageAxisSide, CoverageSetupRole } from '@hairuibo/portfolio-domain';
import type {
  PromptConfiguration,
  PromptFactSelection,
  PromptInput,
  PromptInputControls,
  PromptSegmentPlanItem,
  WorkspaceModelOption,
  PromptAssetSelection,
  PromptMaterialPlacement,
  PromptProviderResolution,
  PromptWorkspaceState,
} from '@hairuibo/prompt-domain';

export const PROMPT_CHANNELS = {
  LOAD: 'hairuibo:prompt:load',
  BUILD_CONTEXT: 'hairuibo:prompt:build-context',
  GENERATE: 'hairuibo:prompt:generate',
  PLAN_SEGMENTS: 'hairuibo:prompt:plan-segments',
  PLAN_COVERAGE: 'hairuibo:prompt:plan-coverage',
  COMPILE: 'hairuibo:prompt:compile',
  SAVE: 'hairuibo:prompt:save',
  SET_ACTIVE: 'hairuibo:prompt:set-active',
  EDIT: 'hairuibo:prompt:edit',
  CLEAR_VERSIONS: 'hairuibo:prompt:clear-versions',
  EVALUATE_STALE: 'hairuibo:prompt:evaluate-stale',
  BUILD_EXECUTION: 'hairuibo:prompt:build-execution',
  RESOLVE_PROVIDER: 'hairuibo:prompt:resolve-provider',
  MODEL_OPTIONS: 'hairuibo:prompt:model-options',
  SOURCE_OPTIONS: 'hairuibo:prompt:source-options',
  CANCEL: 'hairuibo:prompt:cancel',
  CALL_LOG: 'hairuibo:prompt:call-log',
} as const;

export interface PromptRequestScope {
  projectId: string;
  sessionId: string;
  requestId: string;
  revision: number;
}
export interface PromptWorkspaceDraft {
  configuration: PromptConfiguration;
  selection: PromptFactSelection;
  input: PromptInput;
  controls: PromptInputControls;
  assetSelections: PromptAssetSelection[];
  materialPlacements: PromptMaterialPlacement[];
}
export interface PromptBuildContextRequest extends PromptRequestScope {
  draft: PromptWorkspaceDraft;
}
export interface PromptGenerateRequest extends PromptBuildContextRequest {
  planningModelProfileId: string;
  targetModelProfileId?: string;
  antigravityModelId?: string;
}
export interface PromptPlanCoverageRequest extends PromptGenerateRequest {
  maxSegmentSeconds?: number;
  applyToPortfolio?: boolean;
}
export interface PromptCoveragePlanSetup {
  readonly label: string;
  readonly coverageRole: CoverageSetupRole;
  readonly cameraSlot?: string;
  readonly blockingCameraSetupId?: string;
  readonly lensMm?: number;
  readonly axisSide?: CoverageAxisSide;
  readonly targetCharacterNames?: readonly string[];
  readonly coverageStartOffsetSec: number;
  readonly coverageDurationSec: number;
  readonly notes?: string;
}
export interface PromptCoveragePlanBeat {
  readonly sourceBeatId?: string;
  readonly durationSeconds: number;
  readonly reason: string;
  readonly characters?: readonly string[];
  readonly scenes?: readonly string[];
  readonly props?: readonly string[];
  readonly setups: readonly PromptCoveragePlanSetup[];
}
export interface PromptPlanCoverageResponse {
  readonly totalSeconds: number;
  readonly maxSetupSeconds: number;
  readonly beats: readonly PromptCoveragePlanBeat[];
  readonly appliedPortfolio?: {
    readonly segmentCount: number;
    readonly setupCount: number;
    readonly totalSeconds: number;
  };
}
export interface PromptPlanSegmentsRequest extends PromptGenerateRequest {
  maxSegmentSeconds?: number;
  syncToPortfolio?: boolean;
}
export interface PromptPlanSegmentsResponse {
  totalSeconds: number;
  maxSegmentSeconds: number;
  requestedByUser: boolean;
  segments: (PromptSegmentPlanItem & { reason: string })[];
  syncedPortfolio?: {
    changed: boolean;
    count: number;
    totalSeconds: number;
    skippedReason?: string;
  };
}
export interface PromptCompileRequest extends PromptRequestScope {
  configuration: PromptConfiguration;
  targetModelProfileId?: string;
  /** Compile the prompt of this accepted Core Shot (a segment of a smart-segmented plan); omitted: the first. */
  shotId?: string;
}
export interface PromptVersionRequest extends PromptRequestScope {
  versionId: string;
}
export interface PromptEditRequest extends PromptVersionRequest {
  text: string;
}
/** 清除: keep only these versions of their platform, delete the platform's other versions, renumber the kept ones from 1. */
export interface PromptClearVersionsRequest extends PromptRequestScope {
  keepVersionIds: string[];
}
export interface PromptExecutionRequest extends PromptVersionRequest {
  modelProfileId: string;
  segmentId?: string;
}
export interface PromptProviderRequest extends PromptRequestScope {
  packageId: string;
  modelProfileId: string;
}
export interface PromptCancelRequest extends PromptRequestScope {
  cancelledRequestId: string;
}
/** The call log of one generation: what the main process did and each model call, as it happens. */
export interface PromptCallLogRequest extends PromptRequestScope {
  /** The requestId the generation was started with. */
  logRequestId: string;
}
export interface PromptCallLogEntry {
  /** ISO time. */
  at: string;
  level: 'info' | 'ok' | 'error';
  text: string;
}
export interface PromptCallLogView {
  requestId: string;
  /** `unknown`: no such generation (never started, or too old). */
  status: 'unknown' | 'running' | 'done' | 'failed' | 'cancelled';
  entries: PromptCallLogEntry[];
}
export interface PromptSourceOptionsRequest extends PromptRequestScope {
  storyId?: string;
}
export interface PromptSourceOptions {
  stories: { id: string; label: string; category?: 'MOVIE' | 'SHORT_DRAMA' | null }[];
  scenes: { id: string; label: string }[];
  scripts: { id: string; label: string }[];
  locations: { id: string; label: string }[];
  characters: { id: string; label: string; states: { id: string; label: string }[] }[];
  assets: {
    id: string;
    label: string;
    mimeType: string;
    type: string;
    versionId?: string | null;
    category?: 'CHARACTER' | 'SCENE' | 'PROP' | 'COSTUME' | 'PROJECT';
    categoryLabel?: string;
  }[];
  workEntries?: { id: string; label: string; libraryKey: 'SCENE' | 'PROP' | 'COSTUME' }[];
  /** The user's own library items the brief can reference with `@` (app database; filled into the fact selection). */
  expressions?: { id: string; label: string }[];
  actionSequences?: { id: string; label: string }[];
  dialogueCases?: { id: string; label: string }[];
  idioms?: { id: string; label: string }[];
  limit: number;
}
export interface PromptWorkspaceView {
  revision: number;
  state: PromptWorkspaceState;
  /** Transient flag set when main-process `generate` has already compiled, saved, and streamed results to Portfolio. */
  portfolioStreamed?: boolean;
}
export interface PromptModelOptions {
  execution?: {
    id: string;
    providerId: string;
    label: string;
    targetModel: string | null;
    modelVersion: string | null;
    available: boolean;
    reason?: string;
  }[];
  targets: WorkspaceModelOption[];
  planning: {
    id: string;
    providerId: string;
    label: string;
    available: boolean;
    reason?: string;
  }[];
  antigravityModels?: {
    id: string;
    label: string;
  }[];
}

export interface PromptWorkspaceIpcRequestMap {
  'hairuibo:prompt:load': PromptRequestScope;
  'hairuibo:prompt:build-context': PromptBuildContextRequest;
  'hairuibo:prompt:generate': PromptGenerateRequest;
  'hairuibo:prompt:plan-segments': PromptPlanSegmentsRequest;
  'hairuibo:prompt:plan-coverage': PromptPlanCoverageRequest;
  'hairuibo:prompt:compile': PromptCompileRequest;
  'hairuibo:prompt:save': PromptRequestScope;
  'hairuibo:prompt:set-active': PromptVersionRequest;
  'hairuibo:prompt:edit': PromptEditRequest;
  'hairuibo:prompt:clear-versions': PromptClearVersionsRequest;
  'hairuibo:prompt:evaluate-stale': PromptRequestScope;
  'hairuibo:prompt:build-execution': PromptExecutionRequest;
  'hairuibo:prompt:resolve-provider': PromptProviderRequest;
  'hairuibo:prompt:model-options': PromptRequestScope & { discoverCliModels?: boolean };
  'hairuibo:prompt:source-options': PromptSourceOptionsRequest;
  'hairuibo:prompt:cancel': PromptCancelRequest;
  'hairuibo:prompt:call-log': PromptCallLogRequest;
}
export interface PromptWorkspaceIpcResponseMap {
  'hairuibo:prompt:load': PromptWorkspaceView;
  'hairuibo:prompt:build-context': PromptWorkspaceView;
  'hairuibo:prompt:generate': PromptWorkspaceView;
  'hairuibo:prompt:plan-segments': PromptPlanSegmentsResponse;
  'hairuibo:prompt:plan-coverage': PromptPlanCoverageResponse;
  'hairuibo:prompt:compile': PromptWorkspaceView;
  'hairuibo:prompt:save': PromptWorkspaceView;
  'hairuibo:prompt:set-active': PromptWorkspaceView;
  'hairuibo:prompt:edit': PromptWorkspaceView;
  'hairuibo:prompt:clear-versions': PromptWorkspaceView;
  'hairuibo:prompt:evaluate-stale': PromptWorkspaceView;
  'hairuibo:prompt:build-execution': PromptWorkspaceView;
  'hairuibo:prompt:resolve-provider': PromptProviderResolution;
  'hairuibo:prompt:model-options': PromptModelOptions;
  'hairuibo:prompt:source-options': PromptSourceOptions;
  'hairuibo:prompt:cancel': { cancelled: boolean };
  'hairuibo:prompt:call-log': PromptCallLogView;
}
export type PromptWorkspaceApi = {
  [Key in keyof typeof PROMPT_CHANNELS]: (
    request: PromptWorkspaceIpcRequestMap[(typeof PROMPT_CHANNELS)[Key]],
  ) => Promise<PromptWorkspaceIpcResponseMap[(typeof PROMPT_CHANNELS)[Key]]>;
};
