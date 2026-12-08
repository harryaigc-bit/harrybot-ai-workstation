export interface PromptCharacterSelection {
  characterId: string;
  stateId?: string;
}
export interface PromptLibraryReference {
  table: string;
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
  libraryRefs?: PromptLibraryReference[];
  requiredFacts?: string[];
}
