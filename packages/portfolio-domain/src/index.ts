export { MIN_TIMELINE_NODE_GAP_SECONDS, MAX_TIMELINE_SEGMENT_SECONDS } from './production-contract';
export type {
  SegmentProductionMode,
  CoverageSetupRole,
  CoverageAxisSide,
  PortfolioWork,
  ActOrEpisodeRef,
  PortfolioScope,
  PortfolioSegmentScope,
  PortfolioShotScope,
  PortfolioGenerationScope,
  PortfolioTimeline,
  TimelineNode,
  PortfolioSegment,
  PortfolioBindingProvenance,
  PortfolioSceneSnapshotNode,
  PortfolioSceneSnapshotSegment,
  PortfolioSceneSnapshotShot,
  PortfolioSceneSnapshot,
  PortfolioProductionState,
} from './production-contract';
export type {
  SegmentPromptBinding,
  SegmentCharacterBinding,
  SegmentShotBinding,
  ShotPromptBinding,
  GenerationSegmentBinding,
  ExecutionPackageBinding,
  VideoResultBinding,
} from './binding-contract';
export { coverageSetupSpecKey } from './binding-contract';
export { assertPortfolioProductionState } from './production-validation';
export {
  createPortfolioWorkspace,
  assertPortfolioWorkspace,
  assertPortfolioEditDraft,
} from './workspace-contract';
export type { PortfolioWorkspaceState, PortfolioEditDraft } from './workspace-contract';
export type { WorkCharacterSnapshot } from './character-snapshot-contract';
export { assertWorkCharacterSnapshot } from './character-snapshot-contract';

import type { PortfolioProductionState } from './production-contract';
import { uuid } from './validation-primitives';
export function createEmptyPortfolioProduction(projectId: string): PortfolioProductionState {
  uuid(projectId);
  return {
    schemaVersion: 'hairuibo-portfolio-production/1',
    projectId,
    works: [],
    divisions: [],
    timelines: [],
    nodes: [],
    segments: [],
    promptBindings: [],
    characterBindings: [],
    shots: [],
    shotPromptBindings: [],
    generationSegments: [],
    packageBindings: [],
    results: [],
  };
}

export type {
  PersistedPortfolioProduction,
  PersistedPortfolioWorkspace,
  PersistedPortfolioDraft,
  PortfolioPromptBindingView,
  PortfolioPromptView,
  PortfolioCharacterOptions,
  PortfolioCharacterPatch,
  PortfolioCharacterView,
  PortfolioShotPatch,
  PortfolioShotView,
  PortfolioExecutionView,
  PortfolioVideoInput,
  PortfolioVideoView,
} from './production-transfer-contract';

export { portfolioSegmentAssetIds } from './segment-assets';
