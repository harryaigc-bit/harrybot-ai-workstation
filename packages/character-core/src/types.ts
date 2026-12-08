import type {
  CharacterActionLinkPatch,
  CharacterCollection as SharedCharacterCollection,
  Character as SharedCharacter,
  CharacterState as SharedCharacterState,
  CharacterTimelineEvent as SharedTimelineEvent,
  CharacterTimelineEventParticipant as SharedTimelineParticipant,
} from '@hairuibo/shared-types';
export type {
  CharacterCollection,
  Character,
  CharacterState,
  CharacterTimelineEvent,
  CharacterTimelineEventParticipant,
  CharacterDeleteGuardResult,
  CharacterDeleteGuardReference,
} from '@hairuibo/shared-types';
export interface CreateCharacterCollectionInput {
  readonly projectId: string;
  readonly name: string;
  readonly sortOrder?: number;
  readonly platform?: 'MOVIE' | 'SHORT_DRAMA';
}
export interface UpdateCharacterCollectionInput {
  readonly name?: string;
  readonly sortOrder?: number;
}
export interface CreateCharacterInput {
  readonly projectId: string;
  readonly collectionId: string;
  readonly name: string;
  readonly aliases?: string;
  readonly roleLabel?: string;
}
export interface UpdateCharacterInput {
  readonly name?: string;
  readonly aliases?: string | null;
  readonly roleLabel?: string | null;
}
export interface CreateCharacterStateInput {
  readonly projectId: string;
  readonly characterId: string;
  readonly name: string;
  readonly ageLabel?: string;
  readonly copyFromStateId?: string;
}
export interface UpdateCharacterStateInput {
  readonly name?: string;
  readonly ageLabel?: string | null;
  readonly aliasesOverride?: string | null;
  readonly birthDateOverride?: string | null;
  readonly birthplaceOverride?: string | null;
  readonly coreBiographyOverride?: string | null;
  readonly corePersonalityOverride?: string | null;
  readonly baseSpeechStyleOverride?: string | null;
  readonly baseBehaviorHabitsOverride?: string | null;
  readonly backgroundStoryOverride?: string | null;
  readonly generalNotesOverride?: string | null;
  readonly baseRelationshipNotesOverride?: string | null;
  readonly baseVoiceReferenceOverride?: string | null;
  readonly visualMetadata?: string | null;
  readonly metadata?: string | null;
  readonly profileFields?: Readonly<Record<string, string | null>>;
  readonly actionLinks?: CharacterActionLinkPatch;
}
export interface CreateTimelineEventInput {
  readonly projectId: string;
  readonly eventType: string;
  readonly title: string;
  readonly description?: string;
  readonly storyTimeLabel?: string;
  readonly exactDate?: string;
  readonly orderIndex?: number;
  readonly metadata?: string;
}
export interface UpdateTimelineEventInput {
  readonly title?: string;
  readonly description?: string | null;
  readonly storyTimeLabel?: string | null;
  readonly exactDate?: string | null;
  readonly orderIndex?: number;
  readonly metadata?: string | null;
}
export interface AddTimelineParticipantInput {
  readonly projectId: string;
  readonly eventId: string;
  readonly characterId: string;
  readonly resultingStateId?: string;
  readonly participantRole?: string;
  readonly note?: string;
  readonly metadata?: string;
}
export interface EffectiveCharacterProfile {
  readonly appearanceNotes?: string;
  readonly characterId: string;
  readonly stateId: string;
  readonly characterName: string;
  readonly stateName: string;
  readonly ageLabel: string | null;
  readonly aliases: string | null;
  readonly birthDate: string | null;
  readonly birthplace: string | null;
  readonly coreBiography: string | null;
  readonly corePersonality: string | null;
  readonly baseSpeechStyle: string | null;
  readonly baseBehaviorHabits: string | null;
  readonly backgroundStory: string | null;
  readonly generalNotes: string | null;
  readonly baseRelationshipNotes: string | null;
  readonly baseVoiceReference: string | null;
  readonly visualMetadata: string | null;
  readonly profileFields: Readonly<Record<string, string>> | null;
}
export interface ResolvedCharacterAsset {
  readonly assetId: string | null;
  readonly referenceId: string | null;
  readonly role: string;
  readonly stateId: string;
}
export interface AIProposalInfo {
  readonly proposalId: string;
  readonly proposalType: string;
  readonly characterId: string | null;
  readonly status: string;
  readonly suggestions: Record<string, unknown>;
  readonly createdAt: string;
}
export interface CharacterCopyResult {
  readonly character: SharedCharacter;
  readonly states: SharedCharacterState[];
  readonly defaultStateId: string;
  readonly idRemap: Map<string, string>;
}
export interface CharacterListFilter {
  readonly collectionId?: string;
  readonly archiveFilter?: string;
  readonly nameContains?: string;
  readonly roleLabel?: string;
  readonly limit?: number;
  readonly offset?: number;
}
export interface TimelineEventListFilter {
  readonly characterId?: string;
  readonly eventType?: string;
  readonly limit?: number;
  readonly offset?: number;
}
export interface CharacterInventoryManifest {
  readonly collections: SharedCharacterCollection[];
  readonly characters: SharedCharacter[];
  readonly states: SharedCharacterState[];
  readonly timelineEvents: SharedTimelineEvent[];
  readonly timelineParticipants: SharedTimelineParticipant[];
}
export type CharacterIdRemapMap = Map<string, string>;
