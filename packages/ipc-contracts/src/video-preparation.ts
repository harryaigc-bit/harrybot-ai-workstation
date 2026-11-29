export interface VideoPreparationCharacter {
  readonly name: string;
  readonly look: string | null;
  readonly missingViews: readonly string[];
  readonly nanoRefined?: boolean;
}

export interface VideoPreparationSegment {
  readonly id: string;
  readonly divisionId: string;
  readonly order: number;
  readonly durationSeconds: number;
  readonly prompt: 'missing' | 'unadopted' | 'stale' | 'ready';
  readonly characters: readonly (VideoPreparationCharacter & { readonly linked: boolean })[];
  readonly castReview: boolean;
  readonly references: { readonly images: number; readonly videos: number; readonly audio: number };
  readonly materialGaps: readonly string[];
  readonly materialReview: boolean;
  readonly preparedWorkflow: boolean;
}

export interface VideoPreparationScene {
  readonly id: string;
  readonly title: string;
  readonly divisionId: string | null;
  readonly divisionKind?: 'SCENE' | 'EPISODE';
  readonly script: 'saved' | 'missing' | 'unlinked';
  readonly cast: readonly VideoPreparationCharacter[];
  readonly location: { readonly name: string; readonly assetSaved: boolean } | null;
  readonly segments: readonly VideoPreparationSegment[];
}

export interface VideoPreparationProfile {
  readonly introductionSaved: boolean;
  readonly outline: {
    readonly acts: number;
    readonly scenes: number;
    readonly purposes?: number;
    readonly beats?: number;
    readonly scenesWithBeats?: number;
  };
  readonly worldEntries: number;
  readonly people: readonly {
    readonly name: string;
    readonly draftSaved: boolean;
    readonly created: boolean;
    readonly profileGaps: readonly string[];
    readonly looks: readonly VideoPreparationCharacter[];
    readonly voiceprintSaved?: boolean;
  }[];
  readonly materials: readonly {
    readonly kind: 'SCENE' | 'PROP' | 'SOUND';
    readonly name: string;
    readonly entrySaved: boolean;
    readonly imageSaved: boolean;
    readonly nanoRefined: boolean;
  }[];
}

export interface VideoPreparationView {
  readonly works: readonly { readonly id: string; readonly title: string }[];
  readonly work: {
    readonly id: string;
    readonly title: string;
    readonly authoredSceneCount: number;
    readonly profile: VideoPreparationProfile;
    readonly scenes: readonly VideoPreparationScene[];
  } | null;
}
