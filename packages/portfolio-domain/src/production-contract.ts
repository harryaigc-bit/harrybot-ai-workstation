import type { Story, StoryAct } from '@hairuibo/shared-types';
import type {
  SegmentPromptBinding,
  SegmentCharacterBinding,
  SegmentShotBinding,
  ShotPromptBinding,
  GenerationSegmentBinding,
  ExecutionPackageBinding,
  VideoResultBinding,
} from './binding-contract';
export type SegmentProductionMode = 'LINEAR' | 'COVERAGE';
export type CoverageSetupRole =
  | 'MASTER'
  | 'OTS'
  | 'CU'
  | 'MCU'
  | 'WIDE'
  | 'INSERT'
  | 'REACTION'
  | 'CUSTOM';
export type CoverageAxisSide = 'LEFT' | 'RIGHT' | 'NEUTRAL';
export interface PortfolioWork extends Pick<Story, 'id' | 'projectId'> {
  kind: 'MOVIE' | 'SHORT_DRAMA';
}
export interface ActOrEpisodeRef extends Pick<StoryAct, 'id' | 'projectId'> {
  workId: string;
  kind: 'ACT' | 'EPISODE' | 'SCENE';
  parentActId?: string;
  detachedTitle?: string;
  detachedAt?: string;
}
export interface PortfolioScope {
  projectId: string;
  workId: string;
  actOrEpisodeId: string;
}
export interface PortfolioSegmentScope extends PortfolioScope {
  segmentId: string;
}
export interface PortfolioShotScope extends PortfolioSegmentScope {
  shotId: string;
}
export interface PortfolioGenerationScope extends PortfolioShotScope {
  generationSegmentId: string;
}
export interface PortfolioTimeline extends PortfolioScope {
  id: string;
  totalDurationSeconds: number;
  displayScale: 0.6 | 1 | 1.6;
}
export interface TimelineNode extends PortfolioScope {
  id: string;
  timelineId: string;
  order: number;
  timeSeconds: number;
  label: string;
  state: 'ACTIVE' | 'ARCHIVED';
}
export interface PortfolioSegment extends PortfolioScope {
  id: string;
  timelineId: string;
  startNodeId: string;
  endNodeId: string;
  order: number;
  durationSeconds: number;
  sourceRevision: number;
  state: 'ACTIVE' | 'ARCHIVED';
  sourceSceneId?: string;
  sourceBeatId?: string;
  productionMode?: SegmentProductionMode;
  linkedAssetIds?: string[];
  previousSegmentIds?: string[];
  adoptedPromptBindingId?: string;
  plannedCharacters?: string[];
  plannedScenes?: string[];
  plannedProps?: string[];
  firstFrameAssetId?: string;
  firstFrameVersionId?: string;
  lastFrameAssetId?: string;
  lastFrameVersionId?: string;
}
export interface PortfolioBindingProvenance {
  sourceId: string;
  sourceRevision: string | null;
  createdAt: string;
  confirmed: boolean;
  sourceFingerprint?: string;
}
export interface PortfolioSceneSnapshotNode {
  id: string;
  order: number;
  timeSeconds: number;
  label: string;
}
export interface PortfolioSceneSnapshotSegment {
  id: string;
  order: number;
  durationSeconds: number;
  adoptedPromptBindingId?: string;
  linkedAssetIds?: string[];
  plannedCharacters?: string[];
  plannedScenes?: string[];
  plannedProps?: string[];
  firstFrameAssetId?: string;
  firstFrameVersionId?: string;
  lastFrameAssetId?: string;
  lastFrameVersionId?: string;
}
export interface PortfolioSceneSnapshotShot {
  shotId: string;
  segmentId: string;
  order: number;
  state: 'ACTIVE' | 'ARCHIVED';
  adoptedShotPromptBindingId?: string;
  coreShotId?: string;
  firstFrameAssetId?: string;
  firstFrameVersionId?: string;
  lastFrameAssetId?: string;
  lastFrameVersionId?: string;
}
export interface PortfolioSceneSnapshot {
  id: string;
  projectId: string;
  workId: string;
  actOrEpisodeId: string;
  timelineId: string;
  createdAt: string;
  reason: string;
  framesCaptured?: true;
  totalDurationSeconds: number;
  nodes: PortfolioSceneSnapshotNode[];
  segments: PortfolioSceneSnapshotSegment[];
  shots?: PortfolioSceneSnapshotShot[];
}
export interface PortfolioProductionState {
  schemaVersion: 'hairuibo-portfolio-production/1';
  projectId: string;
  works: PortfolioWork[];
  divisions: ActOrEpisodeRef[];
  timelines: PortfolioTimeline[];
  nodes: TimelineNode[];
  segments: PortfolioSegment[];
  promptBindings: SegmentPromptBinding[];
  characterBindings: SegmentCharacterBinding[];
  shots: SegmentShotBinding[];
  shotPromptBindings: ShotPromptBinding[];
  generationSegments: GenerationSegmentBinding[];
  packageBindings: ExecutionPackageBinding[];
  results: VideoResultBinding[];
  sceneSnapshots?: PortfolioSceneSnapshot[];
}
export const MIN_TIMELINE_NODE_GAP_SECONDS = 3;
export const MAX_TIMELINE_SEGMENT_SECONDS = 30;
