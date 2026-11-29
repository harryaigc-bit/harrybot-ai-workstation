export interface PromptCharacterSelection {
  characterId: string;
  stateId?: string;
}

/** An entry of the reference library (the delivered database package) the author referenced with `@`. */
export interface PromptLibraryReference {
  /** The package table (e.g. `actions`, `scenes`). */
  table: string;
  /** The row id inside that table. */
  id: number;
}

export interface PromptFactSelection {
  storyId?: string;
  sceneId?: string;
  scriptId?: string;
  locationId?: string;
  characters: PromptCharacterSelection[];
  assets: string[];
  expressionIds?: string[];
  actionSequenceIds?: string[];
  dialogueCaseIds?: string[];
  idiomEntryIds?: string[];
  anchorIds?: string[];
  blockingPresetIds?: string[];
  placeIds?: string[];
  routeIds?: string[];
  /** Reference library entries referenced with `@` (the brief's own database hits are found by Main). */
  libraryRefs?: PromptLibraryReference[];
  requiredFacts?: string[];
}
