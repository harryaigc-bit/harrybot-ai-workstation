import type { Project } from '@hairuibo/project-core';
import type {
  Character,
  CharacterState,
  CharacterTimelineEvent,
  EffectiveCharacterProfile,
} from '@hairuibo/character-core';
import type { Story, StoryScene } from '@hairuibo/story-engine';
import type { ScriptDocumentFull } from '@hairuibo/screenplay-engine';
import type { AssetGetResult, AssetVersion } from '@hairuibo/asset-core';
import type {
  LocationRow,
  SceneDpLockRow,
  SceneEnvironmentStateRow,
  SpatialAnchorRow,
  BlockingPresetService,
  PlaceService,
  RouteService,
} from '@hairuibo/database';
import type {
  ResolvedExpressionPerformance,
  Expression,
  DatabaseEntry,
  SequenceTimelineDTO,
  DialogueTimelineDTO,
} from '@hairuibo/database-entry-core';
import type { GenerateDirectorPlanRequest } from '@prompt-skills/h3-prompt-director';
import type {
  PromptFactGap,
  PromptSourceProvenance,
  PromptSourceSnapshot,
} from '@hairuibo/prompt-domain';

export interface SelectedCharacterFacts {
  character: Character;
  state: CharacterState;
  effective: EffectiveCharacterProfile;
  readonly allStates?: readonly CharacterState[];
  readonly timelineEvents?: readonly CharacterTimelineEvent[];
}
export interface SelectedAssetFacts {
  asset: AssetGetResult;
  version: AssetVersion | null;
}
export interface SelectedExpressionFacts {
  expression: Expression | null;
  entry: DatabaseEntry | null;
  performance: ResolvedExpressionPerformance;
}
export type BlockingFacts = ReturnType<BlockingPresetService['getBlockingPresetDetail']>;
export type PlaceFacts = ReturnType<PlaceService['getPlace']>;
export type RouteFacts = ReturnType<RouteService['getRoute']>;

export interface CoverageSetupPromptFact {
  readonly shotId: string;
  readonly segmentId: string;
  readonly label: string;
  readonly coverageRole?: string;
  readonly cameraSlot?: string;
  readonly blockingCameraSetupId?: string;
  readonly lensMm?: number;
  readonly axisSide?: string;
  readonly targetCharacterIds?: readonly string[];
  readonly coverageStartOffsetSec?: number;
  readonly coverageDurationSec?: number;
  readonly notes?: string;
}

/** Ports bind directly to scoped M08 public service methods in Main. */
export interface M08PromptFactReaders {
  characterStates?(projectId: string, characterId: string): readonly CharacterState[];
  characterTimelineEvents?(projectId: string, characterId: string): readonly CharacterTimelineEvent[];
  characterReferences?(
    projectId: string,
    characterId: string,
    stateId: string,
  ): readonly { assetId: string; purpose: 'identity' | 'appearance' }[];
  characterCandidates?(
    projectId: string,
  ): readonly import('@hairuibo/prompt-domain').CharacterNameCandidate[];
  characterLookSummary?(
    projectId: string,
    characterId: string,
    stateId: string,
  ): { stateName: string; summary: string } | null;
  characterExpressions?(
    projectId: string,
    characterId: string,
  ): readonly { id: string; name: string; promptDescription: string | null; isDefault: boolean }[];
  characterVoiceSeed?(
    projectId: string,
    characterId: string,
    stateId?: string,
  ): { assetId: string; speakerLabel?: string; provider?: string } | null;
  sceneCharacterIds?(projectId: string, sceneId: string): readonly string[];
  librarySource?(owner: string, id: string): PromptSourceProvenance | undefined;
  project(projectId: string): Project | null;
  story(id: string, projectId: string): Story;
  scene(id: string, projectId: string): StoryScene;
  script(id: string, projectId: string): ScriptDocumentFull;
  character(projectId: string, id: string, stateId?: string): SelectedCharacterFacts;
  location(id: string, projectId: string): LocationRow;
  environment(sceneId: string, projectId: string): SceneEnvironmentStateRow | null;
  sceneDpLock?(sceneId: string, projectId: string): SceneDpLockRow | null;
  portfolioSetup?(projectId: string, shotId: string): CoverageSetupPromptFact | null;
  anchor(id: string, projectId: string): SpatialAnchorRow;
  blocking(id: string, projectId: string): BlockingFacts;
  place(id: string, projectId: string): PlaceFacts;
  route(id: string, projectId: string): RouteFacts;
  asset(projectId: string, id: string): SelectedAssetFacts;
  expression(id: string): SelectedExpressionFacts;
  action(id: string): SequenceTimelineDTO | null;
  dialogue(id: string): DialogueTimelineDTO;
  idiom(id: string): DatabaseEntry;
}

export interface PromptSourceFacts {
  project: PromptSourceSnapshot<Project>;
  story?: PromptSourceSnapshot<Story>;
  scene?: PromptSourceSnapshot<StoryScene>;
  script?: PromptSourceSnapshot<ScriptDocumentFull>;
  location?: PromptSourceSnapshot<LocationRow>;
  environment?: PromptSourceSnapshot<SceneEnvironmentStateRow>;
  dpLock?: PromptSourceSnapshot<SceneDpLockRow>;
  setupSpec?: PromptSourceSnapshot<CoverageSetupPromptFact>;
  characters: PromptSourceSnapshot<SelectedCharacterFacts>[];
  assets: PromptSourceSnapshot<SelectedAssetFacts>[];
  expressions: PromptSourceSnapshot<SelectedExpressionFacts>[];
  actions: PromptSourceSnapshot<SequenceTimelineDTO>[];
  dialogues: PromptSourceSnapshot<DialogueTimelineDTO>[];
  idioms: PromptSourceSnapshot<DatabaseEntry>[];
  anchors: PromptSourceSnapshot<SpatialAnchorRow>[];
  blocking: PromptSourceSnapshot<BlockingFacts>[];
  places: PromptSourceSnapshot<PlaceFacts>[];
  routes: PromptSourceSnapshot<RouteFacts>[];
  requiredFacts: string[];
}

export interface PromptFactProjection {
  context: Pick<
    GenerateDirectorPlanRequest['context'],
    'project' | 'chapter' | 'characters' | 'materials' | 'databaseContext'
  >;
  sourceProvenance: PromptSourceProvenance[];
  gaps: PromptFactGap[];
}
