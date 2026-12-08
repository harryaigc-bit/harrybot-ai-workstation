import type {
  GenerateDirectorPlanRequest,
  ParsedScriptDocument,
  AssetContext,
  DirectorPlanningResult,
  PromptVersionHistory,
  TargetVideoModelDefinition,
  TargetVideoModelCapabilityProfile,
  DirectorAssetReference,
  AssetRole,
  PromptMaterialAsset,
  PromptMaterialContext,
  GenerationExecutionPackage,
  ProviderResolver,
  mapScriptDocumentToDirectorIR,
  ScriptDocument,
  GenerationPlanningDirectorContext,
} from '@prompt-skills/h3-prompt-director';
import type { PromptConfiguration } from './prompt-configuration';
import type { PromptInput, PromptInputControls } from './prompt-input';
import type { PromptFactSelection } from './selection';
import type { PromptSourceProvenance, PromptFactGap } from './source-provenance';
export interface PromptCharacterBehaviorCue {
  characterId: string;
  characterName: string;
  behaviorId: string;
  kind: 'SIGNATURE_SEQUENCE' | 'HABIT_ACTION' | 'MICRO_EXPRESSION' | 'ACTION_LINK' | 'EXPRESSION';
  name: string;
  via: 'trigger' | 'name' | 'alwaysActive' | 'linked';
  matched: string;
  triggerContext?: string;
  beats?: { title: string; durationHint?: string; action: string; cameraOrVfx?: string }[];
  videoPrompt: string;
  targetStateId?: string;
  targetStateName?: string;
  targetLookSummary?: string;
}
export interface PromptGoldExemplarAnchor {
  exemplarCode: string;
  titleZh: string;
  genre: string;
  dramaticBeat: string;
  generationMode: string;
  targetModel: string;
  recommendedDurationSec?: number;
  sceneBriefZh?: string;
  exemplarPrompt: string;
  whyItWorks?: string;
}
export interface PromptSensoryRecipeAnchor {
  recipeCode: string;
  nameZh: string;
  applicableGenre: string;
  lightingPromptZh: string;
  lightingPromptEn: string;
  soundscapePromptZh: string;
  soundscapePromptEn: string;
}
export interface PromptStoryBeatAnchor {
  beatCode: string;
  beatNameZh: string;
  genre: string;
  actPosition: string;
  dramaticGoal: string;
  conflictCore: string;
  visualTurningPoint: string;
  cameraAndPacing: string;
  soundCue: string;
  directorPromptSeedZh: string;
}
export interface PromptCharacterArchetypeAnchor {
  archetypeCode: string;
  archetypeNameZh: string;
  genre: string;
  restraintIndex: number;
  signatureBehaviorHabit: string;
  speechStyle: string;
  actingAnchorZh: string;
  defaultCostumeHint?: string;
}
export interface PromptTransitionGrammarAnchor {
  transitionCode: string;
  nameZh: string;
  category: string;
  visualBridgeRule: string;
  soundBridgeRule: string;
  promptInstructionEn: string;
}
export interface PromptSceneDpLockSummary {
  readonly enabled: boolean;
  readonly keyLightDirection: string | null;
  readonly contrastRatio: string | null;
  readonly colorTempKelvin: number | null;
  readonly lutPresetId: string | null;
  readonly colorPaletteNotes: string | null;
  readonly defaultFocalMm: number | null;
  readonly dofStyle: 'SHALLOW' | 'MEDIUM' | 'DEEP' | null;
  readonly aspectRatio: '21:9' | '2.39:1' | '1.85:1' | '16:9' | '9:16';
  readonly axisRuleNote: string | null;
}
export interface PromptCoverageSetupSummary {
  readonly shotId: string;
  readonly segmentId: string;
  readonly label: string;
  readonly coverageRole?: string;
  readonly cameraSlot?: string;
  readonly lensMm?: number;
  readonly axisSide?: string;
  readonly targetCharacterIds?: readonly string[];
  readonly coverageStartOffsetSec?: number;
  readonly coverageDurationSec?: number;
  readonly notes?: string;
}
export interface WorkspacePromptContext {
  schemaVersion: 'hairuibo-workstation-prompt-context/1';
  sourceFingerprint: string;
  sourceIds: string[];
  input: PromptInput;
  configuration: PromptConfiguration;
  coreContext: GenerateDirectorPlanRequest['context'];
  sourceProvenance: PromptSourceProvenance[];
  gaps: PromptFactGap[];
  assetContext?: AssetContext;
  characterBehaviors?: PromptCharacterBehaviorCue[];
  sceneDpLock?: PromptSceneDpLockSummary;
  setupSpec?: PromptCoverageSetupSummary;
  styleAnchors?: {
    goldExemplars?: PromptGoldExemplarAnchor[];
    sensoryRecipes?: PromptSensoryRecipeAnchor[];
    storyBeats?: PromptStoryBeatAnchor[];
    characterArchetypes?: PromptCharacterArchetypeAnchor[];
    transitionGrammars?: PromptTransitionGrammarAnchor[];
    wardrobeAndPropAnchors?: string[];
    spatialSceneAnchors?: string[];
  };
  script?: {
    parsed: ParsedScriptDocument;
    intelligence: ReturnType<typeof mapScriptDocumentToDirectorIR>;
    directorSource?: ScriptDocument;
  };
}
export interface WorkspaceDirectorResult {
  portfolioFill?: {
    workId: string;
    actOrEpisodeId: string;
    targets: {
      segmentId: string;
      sourceRevision: number;
      durationSeconds: number;
      startSeconds: number;
      coreSegmentIds: string[];
      characters?: string[];
      scenes?: string[];
      props?: string[];
    }[];
  };
  plannedSegments?: {
    durationSeconds: number;
    startSeconds: number;
    coreSegmentIds: string[];
    characters?: string[];
    scenes?: string[];
    props?: string[];
  }[];
  resultId?: string;
  planning: DirectorPlanningResult;
  sourceFingerprint: string;
  context: WorkspacePromptContext;
  generationPlanning?: GenerationPlanningDirectorContext[];
}
export interface WorkspacePromptOrigin {
  resultId?: string;
  projectId: string;
  sourceFingerprint: string;
  configuration: PromptConfiguration;
  generationPlanning?: GenerationPlanningDirectorContext;
  plannedSegments?: WorkspaceDirectorResult['plannedSegments'];
  portfolioFill?: WorkspaceDirectorResult['portfolioFill'];
}
export interface WorkspacePromptHistory {
  core: PromptVersionHistory;
  origins: Record<string, WorkspacePromptOrigin>;
  needsRegeneration: boolean;
  hiddenVersionIds?: string[];
}
export interface WorkspaceModelOption {
  definition: TargetVideoModelDefinition;
  capability: TargetVideoModelCapabilityProfile | null;
  compileAvailable: boolean;
  unavailableReason: string | null;
  capabilityWarnings: string[];
}
export interface PromptAssetSelection {
  owner: 'asset' | 'character' | 'scene' | 'location' | 'action' | 'expression';
  id: string;
  type: DirectorAssetReference['type'];
  role: AssetRole;
  subjectBindings?: string[];
}
export interface PromptMaterialPlacement {
  materialId: string;
  slot: keyof PromptMaterialContext;
  referencePurpose?: PromptMaterialAsset['referencePurpose'];
  sourceVideoUsage?: PromptMaterialAsset['sourceVideoUsage'];
}
export interface PromptWorkspaceState {
  schemaVersion: 'hairuibo-prompt-workspace/1';
  projectId: string;
  configuration: PromptConfiguration;
  selection: PromptFactSelection;
  input: PromptInput;
  controls: PromptInputControls;
  context: WorkspacePromptContext | null;
  director: WorkspaceDirectorResult | null;
  history: WorkspacePromptHistory;
  executionPackages: GenerationExecutionPackage[];
  originProjectId?: string;
  previousProjectIds?: string[];
  sourceFactsFingerprint?: string;
  assetSelections?: PromptAssetSelection[];
  materialPlacements?: PromptMaterialPlacement[];
}
export interface PersistedPromptWorkspace {
  id: string;
  projectId: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  state: PromptWorkspaceState;
}
export type PromptProviderResolution = ReturnType<ProviderResolver['resolveForProvider']>;
