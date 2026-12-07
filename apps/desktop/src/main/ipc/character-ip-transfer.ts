import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type Database from 'better-sqlite3';
import {
  AssetImportService, AssetReferenceService, AssetService, type AssetGetResult, type StagedAssetFile,
} from '@hairuibo/asset-core';
import { CharacterAssetService, CharacterService, type UpdateCharacterStateInput } from '@hairuibo/character-core';
import { HairuiboError, CHARACTER_ERROR_CODES, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { GENERAL_LIBRARY_PROJECT_ID, type CharacterIpTransferRequest } from '@hairuibo/ipc-contracts';
import { normalizeWorkName, WorkLinkService } from '@hairuibo/portfolio-production';
import {
  characterBehaviors, characterLookNotes, readCharacterIpOrigin, upsertCharacterIpAppearance,
  withCharacterBehaviors, withCharacterIpOrigin, withCharacterLookNotes,
  type Character, type CharacterBehavior, type CharacterIpMode, type CharacterState,
} from '@hairuibo/shared-types';
import { StoryCastService } from '@hairuibo/story-engine';

export interface CharacterIpScope { projectId: string; projectRoot: string; db: Database.Database }
type Staged = { asset: AssetGetResult; file: StagedAssetFile; storagePath: string };
const skeletonRoles = new Set(['PORTRAIT', 'FACE_CLOSEUP', 'HALF_BODY', 'FULL_BODY', 'BACK_VIEW', 'SIDE_VIEW', 'TURNAROUND']);
const generalMasterRoles = new Set([...skeletonRoles, 'VOICEPRINT', 'VOICE_SAMPLE']);
const skeletonFields = new Set(['gender', 'height', 'bodyType', 'skinTone', 'hairStyle', 'hairColor', 'face', 'features', 'bodyTraits']);
const generalMasterProfileFields = new Set([...skeletonFields, 'voiceTimbre']);

function invalid(message: string): never {
  throw new HairuiboError(CHARACTER_ERROR_CODES.CHARACTER_PROFILE_INVALID, message);
}

function record(input: unknown): Record<string, unknown> {
  return input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {};
}

function metadata(input: string | null | undefined): Record<string, unknown> {
  try { return input ? record(JSON.parse(input)) : {}; } catch { return {}; }
}

function availableName(name: string, characters: readonly Character[]): string {
  const used = new Set(characters.map((character) => character.name));
  if (!used.has(name)) return name;
  const copy = name + ' 副本';
  if (!used.has(copy)) return copy;
  let number = 2;
  while (used.has(copy + ' ' + number)) number++;
  return copy + ' ' + number;
}

export async function characterAssetSourcePath(root: string, storagePath: string): Promise<string> {
  const directory = await realpath(root);
  const path = await realpath(resolve(directory, storagePath)).catch(() => invalid('角色关联素材缺失，请先重新链接素材。'));
  const rel = relative(directory, path);
  if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep))
    invalid('角色关联素材不在来源项目的素材目录内。');
  return path;
}

function knownBehaviors(state: CharacterState): CharacterBehavior[] {
  try { return characterBehaviors(state.metadata); } catch { return []; }
}

export function portableCharacterStateMetadata(
  state: CharacterState, mode: CharacterIpMode, stateIds: ReadonlyMap<string, string>,
  timelineIds: ReadonlyMap<string, string>, assetIds: ReadonlyMap<string, string>, referenceIds: ReadonlyMap<string, string>,
): string {
  const output = metadata(state.metadata);
  // Scene bindings, work-library IDs and IP history belong to the source.
  for (const key of ['sceneLooks', 'characterBehaviors', 'ipOrigin', 'ipAppearances', 'relatedAssetCards']) delete output[key];
  for (const [key, value] of Object.entries(output)) {
    const wardrobe = record(value);
    if (Array.isArray(wardrobe['boundSceneRefs'])) output[key] = { ...wardrobe, boundSceneRefs: [] };
  }
  if (mode === 'skeleton_link') return JSON.stringify(
    typeof output['appearanceNotes'] === 'string' ? { appearanceNotes: output['appearanceNotes'] } : {},
  );
  const sourceCards = metadata(state.metadata)['relatedAssetCards'];
  if (Array.isArray(sourceCards)) output['relatedAssetCards'] = sourceCards.flatMap((raw) => {
    const { workEntryId, referenceId, ...card } = record(raw);
    const reference = typeof referenceId === 'string' ? referenceIds.get(referenceId) : undefined;
    if (workEntryId && !reference) return [];
    return [{ ...card, referenceId: reference ?? null }];
  });
  const behaviors = knownBehaviors(state).map((item): CharacterBehavior => {
    const { syncedWorkEntryId: _workEntry, syncedGlobalEntryId: _globalEntry, ...behavior } = item;
    const binding = behavior.lookBinding;
    const localStates = binding?.mode === 'SPECIFIC' ? binding.stateIds.flatMap((id) => stateIds.get(id) ?? []) : [];
    const ownState = stateIds.get(state.id)!;
    const rebind = binding?.mode === 'SPECIFIC' ? {
      mode: 'SPECIFIC' as const, stateIds: localStates.length ? localStates : [ownState],
    } : binding?.mode === 'FROM_TIMELINE' ? {
      mode: 'FROM_TIMELINE' as const, anchorKind: binding.anchorKind,
      ...(binding.fromStateId && stateIds.has(binding.fromStateId) ? { fromStateId: stateIds.get(binding.fromStateId) } : {}),
      ...(binding.fromTimelineEventId && timelineIds.has(binding.fromTimelineEventId)
        ? { fromTimelineEventId: timelineIds.get(binding.fromTimelineEventId) } : {}),
      anchorLabel: binding.anchorLabel,
    } : binding;
    const portableBinding = rebind?.mode === 'FROM_TIMELINE' &&
      !(('fromStateId' in rebind && rebind.fromStateId) || ('fromTimelineEventId' in rebind && rebind.fromTimelineEventId))
      ? { mode: 'SPECIFIC' as const, stateIds: [ownState] } : rebind;
    return {
      ...behavior, id: randomUUID(), lookBinding: portableBinding,
      targetStateId: behavior.targetStateId ? stateIds.get(behavior.targetStateId) ?? null : null,
      referenceAssetIds: behavior.referenceAssetIds?.flatMap((id) => assetIds.get(id) ?? []),
      source: behavior.source?.kind === 'WORK_LIBRARY' ? { kind: 'CUSTOM', label: behavior.source.label } : behavior.source,
    };
  });
  const json = JSON.stringify(output);
  return behaviors.length ? withCharacterBehaviors(json, behaviors) : json;
}

function stateFields(state: CharacterState, mode: CharacterIpMode, toWork: boolean): UpdateCharacterStateInput {
  const { name, ageLabel, visualMetadata, profileFields, aliasesOverride, birthDateOverride, birthplaceOverride,
    coreBiographyOverride, corePersonalityOverride, baseSpeechStyleOverride, baseBehaviorHabitsOverride,
    backgroundStoryOverride, generalNotesOverride, baseRelationshipNotesOverride, baseVoiceReferenceOverride,
  } = state;
  if (mode === 'skeleton_link') {
    const allowedFields = toWork ? skeletonFields : generalMasterProfileFields;
    return {
      name, ageLabel, visualMetadata,
      ...(!toWork ? { aliasesOverride, baseVoiceReferenceOverride } : {}),
      profileFields: Object.fromEntries(Object.entries(profileFields ?? {}).filter(([key]) => allowedFields.has(key))),
    };
  }
  return {
    name, ageLabel, visualMetadata, profileFields: profileFields ?? {},
    aliasesOverride, birthDateOverride, birthplaceOverride, coreBiographyOverride, corePersonalityOverride,
    baseSpeechStyleOverride, baseBehaviorHabitsOverride, backgroundStoryOverride, generalNotesOverride,
    baseRelationshipNotesOverride, baseVoiceReferenceOverride,
    actionLinks: { add: state.actionLinks?.map(({ actionId, name, category, bodyRegion, promptDescription }) =>
      ({ actionId, name, category, bodyRegion, promptDescription })) },
  };
}

function mergeMissingMasterFields(
  target: CharacterState,
  source: CharacterState,
): { readonly patch: UpdateCharacterStateInput; readonly metadata: string | null } | null {
  let changed = false;
  const patch: { -readonly [K in keyof UpdateCharacterStateInput]: UpdateCharacterStateInput[K] } = {};
  if (!target.ageLabel?.trim() && source.ageLabel?.trim()) {
    patch.ageLabel = source.ageLabel.trim();
    changed = true;
  }
  if (!target.aliasesOverride?.trim() && source.aliasesOverride?.trim()) {
    patch.aliasesOverride = source.aliasesOverride.trim();
    changed = true;
  }
  if (!target.baseVoiceReferenceOverride?.trim() && source.baseVoiceReferenceOverride?.trim()) {
    patch.baseVoiceReferenceOverride = source.baseVoiceReferenceOverride.trim();
    changed = true;
  }
  if (!target.visualMetadata && source.visualMetadata) {
    patch.visualMetadata = source.visualMetadata;
    changed = true;
  }
  const mergedProfile: Record<string, string | null> = { ...(target.profileFields ?? {}) };
  let profileChanged = false;
  for (const key of generalMasterProfileFields) {
    const existing = mergedProfile[key];
    const incoming = source.profileFields?.[key];
    if ((!existing || !existing.trim()) && incoming?.trim()) {
      mergedProfile[key] = incoming.trim();
      profileChanged = true;
    }
  }
  if (profileChanged) {
    patch.profileFields = mergedProfile;
    changed = true;
  }
  let nextMeta = target.metadata;
  const incomingNotes = characterLookNotes(source.metadata);
  if (!characterLookNotes(target.metadata) && incomingNotes) {
    nextMeta = withCharacterLookNotes(target.metadata, incomingNotes);
    changed = true;
  }
  return changed ? { patch, metadata: nextMeta } : null;
}

export function copyCharacterTimeline(
  source: Pick<CharacterIpScope, 'projectId'>, target: Pick<CharacterIpScope, 'projectId'>, from: CharacterService, to: CharacterService,
  characterId: string, copyId: string, stateIds: ReadonlyMap<string, string>,
): Map<string, string> {
  const ids = new Map<string, string>();
  for (const member of from.getTimelineParticipantRepository().findByCharacterId(characterId)) {
    const event = from.getTimelineEvent(source.projectId, member.eventId);
    const { title, eventType, description, storyTimeLabel, exactDate, orderIndex } = event;
    const made = to.createTimelineEvent({
      projectId: target.projectId, title, eventType, description: description ?? undefined,
      storyTimeLabel: storyTimeLabel ?? undefined, exactDate: exactDate ?? undefined, orderIndex,
    });
    to.addTimelineParticipant({
      projectId: target.projectId, eventId: made.id, characterId: copyId,
      resultingStateId: member.resultingStateId ? stateIds.get(member.resultingStateId) : undefined,
      participantRole: member.participantRole ?? undefined, note: member.note ?? undefined,
    });
    ids.set(event.id, made.id);
  }
  return ids;
}

const transfers = new Set<string>();

export async function transferCharacterIp(
  work: CharacterIpScope, general: CharacterIpScope, request: CharacterIpTransferRequest, check: () => void,
): Promise<{ copies: readonly { characterId: string; name: string; collectionId: string }[] }> {
  const toWork = request.direction === 'to_work';
  const mode = toWork ? request.mode ?? 'full_copy' : request.mode ?? 'skeleton_link';
  const from = toWork ? general : work;
  const to = toWork ? work : general;
  if (work.projectId === GENERAL_LIBRARY_PROJECT_ID || general.projectId !== GENERAL_LIBRARY_PROJECT_ID ||
      work.projectId !== request.projectId || work.db.readonly || general.db.readonly)
    throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE, '请在可写的当前项目中传输个人 IP。');
  check();
  const key = from.projectId + ':' + request.characterId;
  if (transfers.has(key)) invalid('这个角色正在传输，请稍后再试。');
  const importer = new AssetImportService(to.db, { projectRoot: to.projectRoot });
  transfers.add(key);
  const placed = new Map<string, Map<string, Staged>>();
  const copiedFiles = new Set<string>();
  let undoSource: (() => void) | undefined;
  try {
    const fromChars = new CharacterService(from.db);
    const toChars = new CharacterService(to.db);
    const { character, states } = fromChars.getCharacterWithStates(from.projectId, request.characterId);
    if (character.archiveStatus !== 'ACTIVE' || character.archivedAt) invalid('请先恢复归档角色。');
    const defaultState = states.find(({ id }) => id === character.defaultStateId) ?? invalid('角色缺少默认形象。');
    const collections = request.targetCollectionIds.map((id) => toChars.getCollection(to.projectId, id));
    const sourceAssets = new AssetService(from.db);
    const sourceRefs = new CharacterAssetService(from.db, new AssetReferenceService(from.db));
    const destAssets = new CharacterAssetService(to.db, new AssetReferenceService(to.db));
    const statesToCopy = !toWork && mode === 'skeleton_link' ? [defaultState] : states;
    const allowedAssetRoles = toWork ? skeletonRoles : generalMasterRoles;
    const refs = statesToCopy.flatMap((state) => sourceRefs.listStateReferences(from.projectId, state.id).references)
      .filter(({ role }) => mode === 'full_copy' || allowedAssetRoles.has(role));
    const ids = new Set(refs.map(({ assetId }) => assetId));
    if (mode === 'full_copy') for (const state of statesToCopy) for (const behavior of knownBehaviors(state))
      for (const assetId of behavior.referenceAssetIds ?? []) ids.add(assetId);
    const origin = readCharacterIpOrigin(defaultState.metadata);
    const existingMaster = !toWork
      ? toChars.listCharacters(to.projectId, { collectionId: collections[0]!.id }).find(
          (candidate) =>
            !candidate.archivedAt &&
            (origin?.generalCharacterId === candidate.id ||
              normalizeWorkName(candidate.name) === normalizeWorkName(character.name)),
        )
      : undefined;
    const existingCopy = (collectionId: string) => toWork ?
      toChars.listCharacters(to.projectId, { collectionId }).find((actor) => {
        const ip = readCharacterIpOrigin(toChars.getState(to.projectId, actor.defaultStateId).metadata);
        return ip?.generalCharacterId === character.id && ip.mode === mode;
      }) : existingMaster;
    for (const collection of collections) {
      if (existingCopy(collection.id)) continue;
      const files = new Map<string, Staged>();
      placed.set(collection.id, files);
      for (const assetId of ids) {
        check();
        const asset = sourceAssets.get(from.projectId, assetId);
        const file = await importer.stageExternalFile(await characterAssetSourcePath(from.projectRoot, asset.storagePath));
        try {
          const storagePath = await importer.placeStagedFile(file);
          files.set(assetId, { asset, file, storagePath });
        } catch (error) { await importer.discardStaged(file); throw error; }
      }
    }
    check();
    const now = new Date().toISOString();
    const works = new WorkLinkService(work.db).list(work.projectId);
    const appearance = (collectionId: string, actor: Character) => {
      const story = works.find((item) => item.collectionId === collectionId);
      const collection = new CharacterService(work.db).getCollection(work.projectId, collectionId);
      const project = work.db.prepare('SELECT name FROM t_project WHERE id=?').get(work.projectId) as { name: string } | undefined;
      return {
        projectId: work.projectId, projectName: project?.name, storyId: story?.storyId ?? null,
        workTitle: story?.title ?? collection.name, collectionId, characterId: actor.id, characterName: actor.name, linkedAt: now,
      };
    };
    const result = to.db.transaction(() => {
      if (fromChars.getState(from.projectId, defaultState.id).metadata !== defaultState.metadata)
        invalid('来源角色刚刚更新，请重新开始传输。');
      const copies: Character[] = [];
      for (const collection of collections) {
        const existing = toChars.listCharacters(to.projectId, { collectionId: collection.id });
        const found = existingCopy(collection.id);
        if (found) {
          if (!toWork) {
            const masterState = toChars.getState(to.projectId, found.defaultStateId);
            const backfill = mergeMissingMasterFields(masterState, defaultState);
            if (backfill) {
              toChars.updateState(to.projectId, found.defaultStateId, {
                ...backfill.patch,
                metadata: backfill.metadata,
              });
            }
          }
          copies.push(found);
          continue;
        }
        const files = placed.get(collection.id) ?? invalid('目标角色刚刚发生变化，请重新开始传输。');
        const { character: copy } = toChars.createCharacter({
          projectId: to.projectId, collectionId: collection.id, name: availableName(character.name, existing),
          ...(character.aliases !== null ? { aliases: character.aliases } : {}),
          ...(toWork && mode === 'full_copy' && character.roleLabel !== null ? { roleLabel: character.roleLabel } : {}),
        });
        const stateIds = new Map(statesToCopy.map((state) => [state.id, state.id === defaultState.id ? copy.defaultStateId :
          toChars.createState({ projectId: to.projectId, characterId: copy.id, name: state.name }).id]));
        const timelineIds = mode === 'full_copy'
          ? copyCharacterTimeline(from, to, fromChars, toChars, character.id, copy.id, stateIds) : new Map<string, string>();
        const assetIds = new Map<string, string>();
        for (const [assetId, item] of files) {
          const copyAsset = importer.registerPlacedFile(to.projectId, item.file, item.storagePath, {
            name: item.asset.name, description: item.asset.description ?? undefined,
          });
          assetIds.set(assetId, copyAsset.assetId);
          copiedFiles.add(item.storagePath);
          if (item.asset.durationMs !== null) {
            to.db.prepare('UPDATE t_asset SET duration_ms=? WHERE id=?').run(item.asset.durationMs, copyAsset.assetId);
            to.db.prepare('UPDATE t_asset_version SET duration_ms=? WHERE id=?').run(item.asset.durationMs, copyAsset.assetVersionId);
          }
        }
        const referenceIds = new Map(refs.map((ref) => {
          const stateId = stateIds.get(ref.targetId)!;
          const context = metadata(ref.context);
          delete context['workEntryId'];
          const binding = destAssets.bindAssetToState(to.projectId, assetIds.get(ref.assetId)!, stateId, ref.role,
            { ...context, characterId: copy.id, stateId });
          return [ref.referenceId, binding.referenceId];
        }));
        for (const state of statesToCopy) {
          let next = portableCharacterStateMetadata(state, mode, stateIds, timelineIds, assetIds, referenceIds);
          if (toWork && state.id === defaultState.id) next = withCharacterIpOrigin(next, {
            generalCharacterId: character.id, generalCharacterName: character.name, importedAt: now, mode,
          });
          toChars.updateState(to.projectId, stateIds.get(state.id)!, { ...stateFields(state, mode, toWork), metadata: next });
        }
        if (toWork) new StoryCastService(to.db).syncCharacterToBoundWork(to.projectId, collection.id, copy.id);
        copies.push(copy);
      }
      const master = toWork ? character : copies[0]!;
      const masterId = master.defaultStateId;
      const masterMetadata = toWork ? defaultState.metadata : toChars.getState(to.projectId, masterId).metadata;
      const history = toWork ? copies.map((copy) => appearance(copy.collectionId, copy))
        : [appearance(character.collectionId, character)];
      let nextMasterMetadata = masterMetadata;
      for (const item of history) nextMasterMetadata = upsertCharacterIpAppearance(nextMasterMetadata, item);
      if (!toWork) toChars.updateState(to.projectId, masterId, { metadata: nextMasterMetadata });
      const nextSourceMetadata = toWork ? nextMasterMetadata : withCharacterIpOrigin(defaultState.metadata, {
        generalCharacterId: master.id, generalCharacterName: master.name, importedAt: origin?.importedAt ?? now,
        mode: origin?.generalCharacterId === master.id ? origin.mode : 'full_copy',
      });
      fromChars.updateState(from.projectId, defaultState.id, { metadata: nextSourceMetadata });
      undoSource = () => {
        from.db.prepare('UPDATE t_character_state SET metadata=?, updated_at=? WHERE id=? AND metadata=?')
          .run(defaultState.metadata, defaultState.updatedAt, defaultState.id, nextSourceMetadata);
      };
      return copies.map(({ id: characterId, name, collectionId }) => ({ characterId, name, collectionId }));
    }).immediate();
    undoSource = undefined;
    return { copies: result };
  } catch (error) {
    copiedFiles.clear();
    undoSource?.();
    throw error;
  } finally {
    try {
      await Promise.all([...placed.values()].flatMap((files) => [...files.values()])
        .filter(({ storagePath }) => !copiedFiles.has(storagePath))
        .map(({ storagePath }) => importer.removePlacedFile(storagePath)));
    } finally {
      transfers.delete(key);
    }
  }
}
