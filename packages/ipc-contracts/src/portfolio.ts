import type { PortfolioWorkspaceState, PortfolioEditDraft } from '@hairuibo/portfolio-domain';
import type {
  PersistedPortfolioProduction,
  PersistedPortfolioWorkspace,
  PersistedPortfolioDraft,
  PortfolioPromptView,
  PortfolioCharacterView,
  PortfolioShotView,
  PortfolioExecutionView,
  PortfolioVideoView,
} from '@hairuibo/portfolio-domain';
import type { PromptWorkspaceState } from '@hairuibo/prompt-domain';
import type { PromptRequestScope, PromptSourceOptions } from './prompt-workspace';
import type { PortfolioCommand, PortfolioSegmentSelection } from './portfolio-command';
import type { VideoPreparationView } from './video-preparation';
export const PORTFOLIO_CHANNELS = {
  LOAD: 'hairuibo:portfolio:load',
  SOURCE_VERSION: 'hairuibo:portfolio:source-version',
  PREPARATION: 'hairuibo:portfolio:preparation',
  MUTATE: 'hairuibo:portfolio:mutate',
  SEGMENT_VIEW: 'hairuibo:portfolio:segment-view',
  WORKSPACE_LOAD: 'hairuibo:portfolio:workspace-load',
  WORKSPACE_SAVE: 'hairuibo:portfolio:workspace-save',
  DRAFT_LOAD: 'hairuibo:portfolio:draft-load',
  DRAFT_SAVE: 'hairuibo:portfolio:draft-save',
  MEDIA: 'hairuibo:portfolio:media',
} as const;
export type PortfolioRequestScope = PromptRequestScope;
export interface PortfolioMutationRequest extends PortfolioRequestScope {
  command: PortfolioCommand;
}
export interface PortfolioSegmentRequest extends PortfolioRequestScope, PortfolioSegmentSelection {}
export interface PortfolioWorkspaceRequest extends PortfolioRequestScope {
  workId?: string;
  actOrEpisodeId?: string;
  latest?: boolean;
}
export interface PortfolioWorkspaceSaveRequest extends PortfolioRequestScope {
  state: PortfolioWorkspaceState;
}
export interface PortfolioDraftSaveRequest extends PortfolioSegmentRequest {
  state: PortfolioEditDraft;
}
export interface PortfolioMediaRequest extends PortfolioRequestScope {
  assetId: string;
  assetVersionId?: string;
}
export type PortfolioAssetCategoryKind = 'CHARACTER' | 'SCENE' | 'PROP' | 'COSTUME' | 'OTHER';

export interface PortfolioAssetMeta {
  kind: PortfolioAssetCategoryKind;
  ownerName?: string;
  stateName?: string;
  roleLabel?: string;
  entryId?: string;
  isTurnaround?: boolean;
  sceneNumbers?: number[];
  stateNote?: string;
}

export interface PortfolioMaterialVariantOption {
  readonly assetId: string;
  readonly label: string;
  readonly role: string;
  readonly scenes?: readonly number[];
  readonly note?: string;
  readonly recommended?: boolean;
}

export interface PortfolioMatchedMaterialEntry {
  id: string;
  source: 'WORK_ENTRY' | 'LOCATION';
  kind: 'SCENE' | 'PROP' | 'COSTUME';
  name: string;
  description?: string | null;
  assetIds: string[];
  variants?: PortfolioMaterialVariantOption[];
}

export interface PortfolioSources {
  works: { id: string; title: string; sourceGap: boolean }[];
  divisions: {
    id: string;
    workId: string;
    title: string;
    sourceGap: boolean;
    scene?: {
      location: string | null;
      timeOfDay: string | null;
      summary: string | null;
      estimatedDurationSeconds?: number | null;
    };
  }[];
  characters: PromptSourceOptions['characters'];
  characterSnapshotNames?: Record<string, string>;
  characterVoiceSeeds?: Record<
    string,
    { assetId: string; label: string; provider: string; speakerLabel?: string }
  >;
  assets: (PromptSourceOptions['assets'][number] & { versionIds: string[] })[];
  assetMeta?: Record<string, PortfolioAssetMeta>;
  promptHistory: PromptWorkspaceState['history'] | null;
}
export interface PortfolioLoadView {
  production: PersistedPortfolioProduction | null;
  sources: PortfolioSources;
  sourceVersion?: string;
}
export interface PortfolioSegmentView {
  prompt: PortfolioPromptView;
  characters: PortfolioCharacterView[];
  shots: PortfolioShotView[];
  packages: PortfolioExecutionView[];
  results: PortfolioVideoView[];
  matchedMaterials?: {
    scenes: PortfolioMatchedMaterialEntry[];
    props: PortfolioMatchedMaterialEntry[];
    costumes: PortfolioMatchedMaterialEntry[];
  };
}
export interface PortfolioIpcRequestMap {
  'hairuibo:portfolio:load': PortfolioRequestScope;
  'hairuibo:portfolio:source-version': PortfolioRequestScope;
  'hairuibo:portfolio:preparation': PortfolioRequestScope & { workId?: string };
  'hairuibo:portfolio:mutate': PortfolioMutationRequest;
  'hairuibo:portfolio:segment-view': PortfolioSegmentRequest;
  'hairuibo:portfolio:workspace-load': PortfolioWorkspaceRequest;
  'hairuibo:portfolio:workspace-save': PortfolioWorkspaceSaveRequest;
  'hairuibo:portfolio:draft-load': PortfolioSegmentRequest;
  'hairuibo:portfolio:draft-save': PortfolioDraftSaveRequest;
  'hairuibo:portfolio:media': PortfolioMediaRequest;
}
export interface PortfolioIpcResponseMap {
  'hairuibo:portfolio:load': PortfolioLoadView;
  'hairuibo:portfolio:source-version': string;
  'hairuibo:portfolio:preparation': VideoPreparationView;
  'hairuibo:portfolio:mutate': PersistedPortfolioProduction;
  'hairuibo:portfolio:segment-view': PortfolioSegmentView;
  'hairuibo:portfolio:workspace-load': PersistedPortfolioWorkspace | null;
  'hairuibo:portfolio:workspace-save': PersistedPortfolioWorkspace;
  'hairuibo:portfolio:draft-load': PersistedPortfolioDraft | null;
  'hairuibo:portfolio:draft-save': PersistedPortfolioDraft;
  'hairuibo:portfolio:media': { mimeType: string; data: string };
}
export type PortfolioApi = {
  [Key in keyof typeof PORTFOLIO_CHANNELS]: (
    request: PortfolioIpcRequestMap[(typeof PORTFOLIO_CHANNELS)[Key]],
  ) => Promise<PortfolioIpcResponseMap[(typeof PORTFOLIO_CHANNELS)[Key]]>;
};
