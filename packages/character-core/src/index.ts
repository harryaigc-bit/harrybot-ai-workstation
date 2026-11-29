/**
 * @hairuibo/character-core
 *
 * Character Engine for Hairuibo AI Workstation.
 * Collection, Character, State, Timeline, Profile, Lifecycle management.
 */

// Types
export type {
  CharacterCollection,
  Character,
  CharacterState,
  CharacterTimelineEvent,
  CharacterTimelineEventParticipant,
  CharacterDeleteGuardResult,
  CharacterDeleteGuardReference,
} from '@hairuibo/shared-types';

export type {
  CreateCharacterCollectionInput,
  UpdateCharacterCollectionInput,
  CreateCharacterInput,
  UpdateCharacterInput,
  CreateCharacterStateInput,
  UpdateCharacterStateInput,
  CreateTimelineEventInput,
  UpdateTimelineEventInput,
  AddTimelineParticipantInput,
  EffectiveCharacterProfile,
  ResolvedCharacterAsset,
  AIProposalInfo,
  CharacterCopyResult,
  CharacterListFilter,
  TimelineEventListFilter,
  CharacterInventoryManifest,
  CharacterIdRemapMap,
} from './types';

// Repositories
export { CharacterCollectionRepository } from './character-collection-repository';
export { CharacterRepository } from './character-repository';
export { CharacterStateRepository } from './character-state-repository';
export {
  CharacterTimelineEventRepository,
  CharacterTimelineParticipantRepository,
} from './character-timeline-repository';

// Services
export { CharacterService } from './character-service';
export {
  CharacterAIProposalService,
  CHARACTER_AI_UNAVAILABLE_MESSAGE,
} from './character-ai-proposal-service';
export {
  CharacterRelationService,
  CHARACTER_RELATION_TONES,
  CHARACTER_RELATION_LABEL_MAX,
  CHARACTER_RELATION_NOTE_MAX,
} from './character-relation-service';
export type {
  CharacterRelation,
  CharacterRelationTone,
  CreateCharacterRelationInput,
  UpdateCharacterRelationInput,
} from './character-relation-service';
export { CharacterAssetService } from './character-asset-service';
export {
  CHARACTER_ASSET_ROLES,
  CHARACTER_ASSET_ROLE_VALUES,
  CHARACTER_ASSET_EXTENDED_ROLES,
  CHARACTER_ASSET_BINDABLE_ROLE_VALUES,
  PORTRAIT_ROLES,
  VOICE_ROLES,
  CHARACTER_DOMAIN_TYPE,
  CHARACTER_STATE_TARGET_TYPE,
} from './character-asset-service';
export type { CharacterAssetRole } from './character-asset-service';

// ---- Project Lifecycle Contributors (M05-20) ----
export {
  CharacterCloneContributor,
  CharacterBackupContributor,
  CharacterRestoreContributor,
  CharacterExportContributor,
  CharacterImportContributor,
  registerCharacterContributors,
  verifyCharacterForeignKeyIntegrity,
} from './character-project-lifecycle-contributor';
export type {
  CharacterInventoryManifestV2,
  CharacterIdRemapMapV2,
} from './character-project-lifecycle-contributor';

export {
  APPROVED_PROFILE_FIELDS,
  PROFILE_FIELD_DEFINITIONS,
  PROFILE_FIELD_KEYS,
  isProfileFieldKey,
  normalizeProfilePatch,
} from './character-profile-fields';
export type {
  ProfileFieldDefinition,
  ProfileFieldKey,
  ProfileFields,
  ProfileFieldsPatch,
} from './character-profile-fields';
export { CharacterProfileRepository } from './character-profile-repository';
export { CharacterPlatformRepository } from './character-platform-repository';
