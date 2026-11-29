/**
 * Character Engine Entity Types (M05)
 *
 * Domain types for the Character Engine.
 * These types represent the core entities stored in project.db.
 */

import type {
  CharacterActionLinkPatch,
  CharacterCollection as SharedCharacterCollection,
  Character as SharedCharacter,
  CharacterState as SharedCharacterState,
  CharacterTimelineEvent as SharedTimelineEvent,
  CharacterTimelineEventParticipant as SharedTimelineParticipant,
} from '@hairuibo/shared-types';

// Re-export shared types for convenience
export type {
  CharacterCollection,
  Character,
  CharacterState,
  CharacterTimelineEvent,
  CharacterTimelineEventParticipant,
  CharacterDeleteGuardResult,
  CharacterDeleteGuardReference,
} from '@hairuibo/shared-types';

// ---- Character Collection Input Types ----

export interface CreateCharacterCollectionInput {
  readonly projectId: string;
  readonly name: string;
  readonly sortOrder?: number;
  /** M14 C-2: the platform the collection is created under (电影台 / 短剧台). */
  readonly platform?: 'MOVIE' | 'SHORT_DRAMA';
}

export interface UpdateCharacterCollectionInput {
  readonly name?: string;
  readonly sortOrder?: number;
}

// ---- Character Input Types ----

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

// ---- Character State Input Types ----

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
  /** M14 C-1: a patch of the extended profile fields (see `character-profile-fields.ts`). */
  readonly profileFields?: Readonly<Record<string, string | null>>;
  /** M14 C-1: add or remove 动作联动 (see `character-action-link-repository.ts`). */
  readonly actionLinks?: CharacterActionLinkPatch;
}

// ---- Timeline Event Input Types ----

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

// ---- Timeline Participant Input Types ----

export interface AddTimelineParticipantInput {
  readonly projectId: string;
  readonly eventId: string;
  readonly characterId: string;
  readonly resultingStateId?: string;
  readonly participantRole?: string;
  readonly note?: string;
  readonly metadata?: string;
}

// ---- Effective Profile (resolved base + override) ----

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
  /** M14 C-1 extended fields of the state; null when none is set. */
  readonly profileFields: Readonly<Record<string, string>> | null;
}

// ---- Resolved Asset for Portrait/Voice ----

export interface ResolvedCharacterAsset {
  readonly assetId: string | null;
  readonly referenceId: string | null;
  readonly role: string;
  readonly stateId: string;
}

// ---- AI Proposal (provider-neutral stub) ----

export interface AIProposalInfo {
  readonly proposalId: string;
  readonly proposalType: string;
  readonly characterId: string | null;
  readonly status: string;
  readonly suggestions: Record<string, unknown>;
  readonly createdAt: string;
}

// ---- Copy Result ----

export interface CharacterCopyResult {
  readonly character: SharedCharacter;
  readonly states: SharedCharacterState[];
  readonly defaultStateId: string;
  readonly idRemap: Map<string, string>;
}

// ---- Character List Filter ----

export interface CharacterListFilter {
  readonly collectionId?: string;
  readonly archiveFilter?: string;
  readonly nameContains?: string;
  readonly roleLabel?: string;
  readonly limit?: number;
  readonly offset?: number;
}

// ---- Timeline Event List Filter ----

export interface TimelineEventListFilter {
  readonly characterId?: string;
  readonly eventType?: string;
  readonly limit?: number;
  readonly offset?: number;
}

// ---- Character Inventory Manifest (for lifecycle contributors) ----

export interface CharacterInventoryManifest {
  readonly collections: SharedCharacterCollection[];
  readonly characters: SharedCharacter[];
  readonly states: SharedCharacterState[];
  readonly timelineEvents: SharedTimelineEvent[];
  readonly timelineParticipants: SharedTimelineParticipant[];
}

// ---- ID Remap Map (for clone/copy) ----

export type CharacterIdRemapMap = Map<string, string>;
