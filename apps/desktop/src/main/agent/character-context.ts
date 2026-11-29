import type Database from 'better-sqlite3';
import {
  characterLookScenes,
  characterTagMetaFromMetadata,
  collectCharacterBehaviors,
  resolveCharacterTags,
  resolveEffectiveBehaviorsForState,
  type CharacterBehavior,
  type ResolvedCharacterTags,
} from '@hairuibo/shared-types';
import {
  CharacterService,
  CharacterStateRepository,
  CharacterAssetService,
  CharacterRelationService,
} from '@hairuibo/character-core';
import { AssetReferenceService, AssetService } from '@hairuibo/asset-core';
import { AgentError } from './contracts';
import type {
  Character,
  CharacterCollection,
  EffectiveCharacterProfile,
  CharacterTimelineEvent,
} from '@hairuibo/character-core';

export function safeSceneLooks(metadata: string | null): ReturnType<typeof characterLookScenes> {
  try {
    return characterLookScenes(metadata);
  } catch {
    return [];
  }
}

function safeMetadataObject(metadata: string | null): Record<string, unknown> {
  if (!metadata) return {};
  try {
    const parsed: unknown = JSON.parse(metadata);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export interface AgentCharacterContext {
  character: Pick<Character, 'id' | 'name' | 'roleLabel' | 'aliases' | 'identity' | 'tagMeta'>;
  tags: ResolvedCharacterTags;
  collection: CharacterCollection;
  profile: EffectiveCharacterProfile;
  behaviors: CharacterBehavior[];
  effectiveBehaviors: CharacterBehavior[];
  stateMetadata: Record<string, unknown>;
  assets: { assetId: string; role: string; name: string; type: string; versionId: string | null }[];
  identityAssets: AgentCharacterContext['assets'];
  relations: ReturnType<CharacterRelationService['listForCharacter']>;
  timeline: CharacterTimelineEvent[];
  states: {
    id: string;
    name: string;
    isDefault: boolean;
    sceneLooks: ReturnType<typeof characterLookScenes>;
    behaviors: CharacterBehavior[];
  }[];
}

export function readAgentCharacter(
  db: Database.Database,
  projectId: string,
  selection: { characterId?: string; stateId?: string },
): AgentCharacterContext | null {
  if (!selection.characterId && !selection.stateId) return null;
  const service = new CharacterService(db);
  const stateRepo = new CharacterStateRepository(db);
  const requestedState = selection.stateId
    ? stateRepo.findById(selection.stateId)
    : null;
  if (selection.stateId && (!requestedState || requestedState.projectId !== projectId))
    throw new AgentError('CHARACTER_STATE_MISSING', '角色状态不属于当前授权范围。');
  const characterId = selection.characterId ?? requestedState?.characterId;
  if (!characterId) throw new AgentError('CHARACTER_MISSING', '请先选择角色。');
  const character = service.getCharacter(projectId, characterId);
  if (requestedState && requestedState.characterId !== character.id)
    throw new AgentError('CHARACTER_STATE_MISMATCH', '角色与状态不匹配。');
  const profile = service.getEffectiveProfile(projectId, character.id, requestedState?.id);
  const activeState = stateRepo.findById(profile.stateId);
  const references = new CharacterAssetService(
    db,
    new AssetReferenceService(db),
  ).listStateReferences(projectId, profile.stateId).references;
  const assets = new AssetService(db);
  const identityReferences =
    profile.stateId === character.defaultStateId
      ? []
      : new CharacterAssetService(db, new AssetReferenceService(db))
          .listStateReferences(projectId, character.defaultStateId)
          .references.filter((item) => item.role === 'FACE_CLOSEUP');
  const allStates = service.listStates(projectId, character.id);
  const timeline = service.listTimelineEvents(projectId, { characterId: character.id, limit: 50 });
  const allBehaviors = collectCharacterBehaviors(allStates, character.defaultStateId);
  const timelineCtx = {
    defaultStateId: character.defaultStateId,
    states: allStates,
    timelineEvents: timeline,
  };
  const defaultStateMetadata =
    allStates.find((item) => item.id === character.defaultStateId)?.metadata ?? null;
  const resolvedTagMeta =
    character.tagMeta ?? characterTagMetaFromMetadata(defaultStateMetadata);
  const resolvedIdentity = profile.profileFields?.['identity'] ?? character.identity ?? null;
  return {
    character: {
      id: character.id,
      name: character.name,
      roleLabel: character.roleLabel,
      aliases: character.aliases,
      ...(resolvedIdentity ? { identity: resolvedIdentity } : {}),
      ...(resolvedTagMeta ? { tagMeta: resolvedTagMeta } : {}),
    },
    tags: resolveCharacterTags({
      roleLabel: character.roleLabel,
      identity: resolvedIdentity,
      tagMeta: resolvedTagMeta,
    }),
    collection: service.getCollection(projectId, character.collectionId),
    profile,
    behaviors: allBehaviors,
    effectiveBehaviors: resolveEffectiveBehaviorsForState(allBehaviors, timelineCtx, {
      stateId: profile.stateId,
    }),
    stateMetadata: safeMetadataObject(activeState?.metadata ?? null),
    assets: references.slice(0, 50).map((reference) => {
      const asset = assets.get(projectId, reference.assetId);
      return {
        assetId: reference.assetId,
        role: reference.role,
        name: asset.name,
        type: asset.type,
        versionId: asset.currentVersionId,
      };
    }),
    identityAssets: identityReferences.map((reference) => {
      const asset = assets.get(projectId, reference.assetId);
      return {
        assetId: reference.assetId,
        role: reference.role,
        name: asset.name,
        type: asset.type,
        versionId: asset.currentVersionId,
      };
    }),
    relations: new CharacterRelationService(db).listForCharacter(projectId, character.id),
    timeline,
    states: allStates.map((state) => ({
      id: state.id,
      name: state.name,
      isDefault: state.id === character.defaultStateId,
      sceneLooks: safeSceneLooks(state.metadata),
      behaviors: resolveEffectiveBehaviorsForState(allBehaviors, timelineCtx, {
        stateId: state.id,
      }),
    })),
  };
}

export function characterVisualDescription(
  context: NonNullable<ReturnType<typeof readAgentCharacter>>,
): string {
  const { stateId, stateName, ageLabel, profileFields, appearanceNotes, ...rest } = context.profile;
  return JSON.stringify({
    character: context.character,
    profile: { stateId, stateName, ageLabel, profileFields, appearanceNotes, ...rest },
    collection: { name: context.collection.name },
  }).slice(0, 20_000);
}
