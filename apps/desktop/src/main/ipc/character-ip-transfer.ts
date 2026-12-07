import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type Database from 'better-sqlite3';
import {
  AssetImportService, AssetReferenceService, AssetService, type AssetGetResult, type StagedAssetFile,
} from '@hairuibo/asset-core';
import { CharacterAssetService, CharacterService, type UpdateCharacterStateInput } from '@hairuibo/character-core';
import { HairuiboError, CHARACTER_ERROR_CODES, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import {
  GENERAL_LIBRARY_PROJECT_ID,
  type CharacterIpCopyLookAcrossWorksRequest,
  type CharacterIpCopyLookAcrossWorksResponse,
  type CharacterIpSyncAppearanceRequest,
  type CharacterIpSyncAppearanceResponse,
  type CharacterIpTransferRequest,
} from '@hairuibo/ipc-contracts';
import { normalizeWorkName, WorkLinkService } from '@hairuibo/portfolio-production';
import {
  INNATE_PHYSIQUE_PROFILE_KEYS,
  OPTIONAL_STYLING_PROFILE_KEYS,
  characterBehaviors,
  characterLookNotes,
  readCharacterIpOrigin,
  upsertCharacterIpAppearance,
  withCharacterBehaviors,
  withCharacterIpOrigin,
  withCharacterLookNotes,
  type Character,
  type CharacterBehavior,
  type CharacterIpMode,
  type CharacterState,
} from '@hairuibo/shared-types';
import { StoryCastService } from '@hairuibo/story-engine';

export interface CharacterIpScope { projectId: string; projectRoot: string; db: Database.Database }
type Staged = { asset: AssetGetResult; file: StagedAssetFile; storagePath: string };
const skeletonRoles = new Set(['PORTRAIT', 'FACE_CLOSEUP', 'HALF_BODY', 'FULL_BODY', 'BACK_VIEW', 'SIDE_VIEW', 'TURNAROUND']);
const generalMasterRoles = new Set([...skeletonRoles, 'VOICEPRINT', 'VOICE_SAMPLE']);
const skeletonFields = new Set(['gender', 'height', 'bodyType', 'skinTone', 'face', 'bodyTraits']);
const generalMasterProfileFields = new Set([...skeletonFields, 'voiceTimbre']);
const allVisualLookFields: readonly string[] = [...INNATE_PHYSIQUE_PROFILE_KEYS, ...OPTIONAL_STYLING_PROFILE_KEYS];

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

function remapVoiceIdentity(
  rawVoiceIdentity: unknown,
  assetIds?: ReadonlyMap<string, string>,
): Record<string, unknown> | null {
  const voice = record(rawVoiceIdentity);
  if (typeof voice['provider'] !== 'string' || typeof voice['seedAudioAssetId'] !== 'string') {
    return null;
  }
  const seedAudioAssetId = assetIds?.get(voice['seedAudioAssetId']) ?? voice['seedAudioAssetId'];
  const rawImgId = typeof voice['voiceprintImageAssetId'] === 'string' ? voice['voiceprintImageAssetId'] : '';
  const voiceprintImageAssetId = rawImgId ? (assetIds?.get(rawImgId) ?? rawImgId) : '';
  return {
    ...voice,
    seedAudioAssetId,
    voiceprintImageAssetId,
  };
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
  const remappedVoice = remapVoiceIdentity(output['voiceIdentity'], assetIds);
  if (remappedVoice) output['voiceIdentity'] = remappedVoice;
  else delete output['voiceIdentity'];

  if (mode === 'skeleton_link') {
    return remappedVoice ? JSON.stringify({ voiceIdentity: remappedVoice }) : '{}';
  }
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
  let nextMetadata = target.metadata;
  const targetMetaObj = metadata(target.metadata);
  const srcVoice = remapVoiceIdentity(metadata(source.metadata)['voiceIdentity']);
  if (!remapVoiceIdentity(targetMetaObj['voiceIdentity']) && srcVoice) {
    nextMetadata = JSON.stringify({ ...targetMetaObj, voiceIdentity: srcVoice });
    changed = true;
  }
  return changed ? { patch, metadata: nextMetadata } : null;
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
  const sameNameStrategy = toWork ? (request.onExistingSameName ?? 'LINK_AND_SYNC') : 'LINK_AND_SYNC';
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
    const selectedStage = toWork && request.sourceGeneralStateId
      ? (states.find(({ id }) => id === request.sourceGeneralStateId) ?? invalid('所选成长阶段形象不存在。'))
      : defaultState;
    const primarySourceState = selectedStage;
    const desiredName = toWork && request.inWorkName?.trim() ? request.inWorkName.trim() : character.name;
    const desiredRoleLabel = toWork && request.inWorkRoleLabel?.trim() ? request.inWorkRoleLabel.trim() : undefined;
    const collections = request.targetCollectionIds.map((id) => toChars.getCollection(to.projectId, id));
    const sourceAssets = new AssetService(from.db);
    const sourceRefs = new CharacterAssetService(from.db, new AssetReferenceService(from.db));
    const destAssets = new CharacterAssetService(to.db, new AssetReferenceService(to.db));
    const statesToCopy = !toWork && mode === 'skeleton_link'
      ? [defaultState]
      : toWork && mode === 'skeleton_link'
        ? [selectedStage]
        : states;
    const allowedAssetRoles = generalMasterRoles;
    const refsForState = (state: CharacterState) => {
      const own = sourceRefs.listStateReferences(from.projectId, state.id).references;
      if (toWork && state.id === selectedStage.id && selectedStage.id !== defaultState.id) {
        const ownRoles = new Set(own.map(({ role }) => role));
        const fallback = sourceRefs.listStateReferences(from.projectId, defaultState.id).references
          .filter(({ role }) => !ownRoles.has(role))
          .map((ref) => ({ ...ref, targetId: selectedStage.id }));
        return [...own, ...fallback];
      }
      return own;
    };
    const refs = statesToCopy.flatMap((state) => refsForState(state))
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
        if (actor.archivedAt) return false;
        const ip = readCharacterIpOrigin(toChars.getState(to.projectId, actor.defaultStateId).metadata);
        return ip?.generalCharacterId === character.id && ip.mode === mode;
      }) : existingMaster;
    const findUnlinkedSameName = (collectionId: string): Character | undefined => {
      if (!toWork || sameNameStrategy === 'CREATE_COPY') return undefined;
      return toChars.listCharacters(to.projectId, { collectionId }).find((actor) => {
        if (actor.archivedAt) return false;
        if (normalizeWorkName(actor.name) !== normalizeWorkName(desiredName)) return false;
        const ip = readCharacterIpOrigin(toChars.getState(to.projectId, actor.defaultStateId).metadata);
        return !ip;
      });
    };
    for (const collection of collections) {
      if (existingCopy(collection.id)) continue;
      const sameNameTarget = findUnlinkedSameName(collection.id);
      if (sameNameTarget && sameNameStrategy === 'SKIP') continue;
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
    const mergedStageProfile = (stage: CharacterState): Record<string, string> => {
      const baseEntries = Object.entries(defaultState.profileFields ?? {}).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim() !== '',
      );
      if (!toWork || stage.id !== primarySourceState.id || stage.id === defaultState.id) {
        return Object.fromEntries(
          Object.entries(stage.profileFields ?? {}).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        );
      }
      const merged: Record<string, string> = Object.fromEntries(baseEntries);
      for (const [k, v] of Object.entries(stage.profileFields ?? {})) {
        if (typeof v === 'string' && v.trim() !== '') {
          merged[k] = v;
        }
      }
      return merged;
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
        const sameNameTarget = findUnlinkedSameName(collection.id);
        if (sameNameTarget && sameNameStrategy === 'SKIP') {
          continue;
        }
        const files = placed.get(collection.id) ?? invalid('目标角色刚刚发生变化，请重新开始传输。');
        if (sameNameTarget && sameNameStrategy === 'LINK_AND_SYNC') {
          const targetDefault = toChars.getState(to.projectId, sameNameTarget.defaultStateId);
          const stageProfile = mergedStageProfile(primarySourceState);
          const mergedProfile: Record<string, string | null> = { ...(targetDefault.profileFields ?? {}) };
          let profileChanged = false;
          for (const keyName of INNATE_PHYSIQUE_PROFILE_KEYS) {
            const cur = mergedProfile[keyName];
            const inc = stageProfile[keyName];
            if ((!cur || !cur.trim()) && inc?.trim()) {
              mergedProfile[keyName] = inc.trim();
              profileChanged = true;
            }
          }
          const ipMeta = withCharacterIpOrigin(targetDefault.metadata, {
            generalCharacterId: character.id,
            generalCharacterName: character.name,
            importedAt: now,
            mode,
            ...(primarySourceState.id !== defaultState.id ? { sourceGeneralStateId: primarySourceState.id } : {}),
          });
          const srcNotes = characterLookNotes(primarySourceState.metadata) ?? characterLookNotes(defaultState.metadata);
          const nextMeta = !characterLookNotes(targetDefault.metadata) && srcNotes
            ? withCharacterLookNotes(ipMeta, srcNotes)
            : ipMeta;
          toChars.updateState(to.projectId, targetDefault.id, {
            ...(!targetDefault.ageLabel?.trim() && (primarySourceState.ageLabel ?? defaultState.ageLabel)?.trim()
              ? { ageLabel: (primarySourceState.ageLabel ?? defaultState.ageLabel)!.trim() }
              : {}),
            ...(!targetDefault.baseVoiceReferenceOverride?.trim() &&
              (primarySourceState.baseVoiceReferenceOverride ?? defaultState.baseVoiceReferenceOverride)?.trim()
              ? {
                  baseVoiceReferenceOverride: (
                    primarySourceState.baseVoiceReferenceOverride ?? defaultState.baseVoiceReferenceOverride
                  )!.trim(),
                }
              : {}),
            ...(profileChanged ? { profileFields: mergedProfile } : {}),
            metadata: nextMeta,
          });
          const existingRoles = new Set(
            destAssets.listStateReferences(to.projectId, targetDefault.id).references.map((r) => r.role),
          );
          const primaryRefs = refs.filter((ref) => ref.targetId === primarySourceState.id);
          const registeredIds = new Map<string, string>();
          for (const ref of primaryRefs) {
            if (existingRoles.has(ref.role)) continue;
            const item = files.get(ref.assetId);
            if (!item) continue;
            let destAssetId = registeredIds.get(ref.assetId);
            if (!destAssetId) {
              const copyAsset = importer.registerPlacedFile(to.projectId, item.file, item.storagePath, {
                name: item.asset.name,
                description: item.asset.description ?? undefined,
              });
              destAssetId = copyAsset.assetId;
              registeredIds.set(ref.assetId, destAssetId);
              copiedFiles.add(item.storagePath);
              if (item.asset.durationMs !== null) {
                to.db.prepare('UPDATE t_asset SET duration_ms=? WHERE id=?').run(item.asset.durationMs, copyAsset.assetId);
                to.db.prepare('UPDATE t_asset_version SET duration_ms=? WHERE id=?').run(item.asset.durationMs, copyAsset.assetVersionId);
              }
            }
            const context = metadata(ref.context);
            delete context['workEntryId'];
            destAssets.bindAssetToState(to.projectId, destAssetId, targetDefault.id, ref.role, {
              ...context,
              characterId: sameNameTarget.id,
              stateId: targetDefault.id,
            });
            existingRoles.add(ref.role);
          }
          const srcVoice = remapVoiceIdentity(
            metadata(primarySourceState.metadata)['voiceIdentity'] ?? metadata(defaultState.metadata)['voiceIdentity'],
            registeredIds,
          );
          if (srcVoice) {
            const latestTarget = toChars.getState(to.projectId, targetDefault.id);
            const targetMetaObj = metadata(latestTarget.metadata);
            if (!remapVoiceIdentity(targetMetaObj['voiceIdentity'])) {
              toChars.updateState(to.projectId, targetDefault.id, {
                metadata: JSON.stringify({ ...targetMetaObj, voiceIdentity: srcVoice }),
              });
            }
          }
          new StoryCastService(to.db).syncCharacterToBoundWork(to.projectId, collection.id, sameNameTarget.id);
          copies.push(sameNameTarget);
          continue;
        }
        const { character: copy } = toChars.createCharacter({
          projectId: to.projectId, collectionId: collection.id, name: availableName(desiredName, existing),
          ...(character.aliases !== null ? { aliases: character.aliases } : {}),
          ...(desiredRoleLabel
            ? { roleLabel: desiredRoleLabel }
            : toWork && mode === 'full_copy' && character.roleLabel !== null
              ? { roleLabel: character.roleLabel }
              : {}),
        });
        const stateIds = new Map(statesToCopy.map((state) => [state.id, state.id === primarySourceState.id ? copy.defaultStateId :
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
          if (toWork && state.id === primarySourceState.id) next = withCharacterIpOrigin(next, {
            generalCharacterId: character.id,
            generalCharacterName: character.name,
            importedAt: now,
            mode,
            ...(primarySourceState.id !== defaultState.id ? { sourceGeneralStateId: primarySourceState.id } : {}),
          });
          const effectiveState = state.id === primarySourceState.id && primarySourceState.id !== defaultState.id
            ? { ...state, profileFields: mergedStageProfile(state) }
            : state;
          toChars.updateState(to.projectId, stateIds.get(state.id)!, { ...stateFields(effectiveState, mode, toWork), metadata: next });
        }
        if (toWork) new StoryCastService(to.db).syncCharacterToBoundWork(to.projectId, collection.id, copy.id);
        copies.push(copy);
      }
      if (copies.length === 0) {
        return [];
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

export async function syncCharacterIpAppearance(
  work: CharacterIpScope,
  general: CharacterIpScope,
  request: CharacterIpSyncAppearanceRequest,
  check: () => void,
): Promise<CharacterIpSyncAppearanceResponse> {
  if (
    work.projectId === GENERAL_LIBRARY_PROJECT_ID ||
    general.projectId !== GENERAL_LIBRARY_PROJECT_ID ||
    work.projectId !== request.projectId
  ) {
    throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH, '请先打开要同步外貌的项目。');
  }
  if (
    (request.direction === 'master_to_work' && work.db.readonly) ||
    (request.direction === 'work_to_master' && general.db.readonly)
  ) {
    throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE, '目标库当前为只读状态，无法同步外貌。');
  }

  const generalChars = new CharacterService(general.db);
  const workChars = new CharacterService(work.db);
  const master = generalChars.getCharacter(general.projectId, request.generalCharacterId);
  const workActor = workChars.getCharacter(work.projectId, request.workCharacterId);
  const generalStateId = request.generalStateId ?? master.defaultStateId;
  const generalState = generalChars.getState(general.projectId, generalStateId);
  if (generalState.characterId !== master.id) {
    invalid('所选成长阶段不属于该通用角色。');
  }
  const workState = workChars.getState(work.projectId, workActor.defaultStateId);

  const masterToWork = request.direction === 'master_to_work';
  const fromScope = masterToWork ? general : work;
  const toScope = masterToWork ? work : general;
  const fromState = masterToWork ? generalState : workState;
  const toState = masterToWork ? workState : generalState;
  const toChars = masterToWork ? workChars : generalChars;

  const allowedKeys: readonly string[] = request.includeStyling === true
    ? allVisualLookFields
    : INNATE_PHYSIQUE_PROFILE_KEYS;
  const fromProfile = fromState.profileFields ?? {};
  const nextProfile: Record<string, string | null> = { ...(toState.profileFields ?? {}) };
  const updatedFields: string[] = [];

  for (const fieldKey of allowedKeys) {
    const val = fromProfile[fieldKey];
    if (typeof val === 'string' && val.trim() !== '') {
      const trimmed = val.trim();
      if (nextProfile[fieldKey] !== trimmed) {
        nextProfile[fieldKey] = trimmed;
        updatedFields.push(fieldKey);
      }
    }
  }

  let nextAgeLabel: string | undefined;
  if (fromState.ageLabel?.trim() && fromState.ageLabel.trim() !== toState.ageLabel) {
    nextAgeLabel = fromState.ageLabel.trim();
    updatedFields.push('ageLabel');
  }

  let nextVoiceRef: string | undefined;
  if (
    fromState.baseVoiceReferenceOverride?.trim() &&
    fromState.baseVoiceReferenceOverride.trim() !== toState.baseVoiceReferenceOverride
  ) {
    nextVoiceRef = fromState.baseVoiceReferenceOverride.trim();
    updatedFields.push('baseVoiceReferenceOverride');
  }

  let nextMeta: string | undefined;
  const fromNotes = request.includeStyling === true ? characterLookNotes(fromState.metadata)?.trim() : undefined;
  if (fromNotes && fromNotes !== characterLookNotes(toState.metadata)?.trim()) {
    nextMeta = withCharacterLookNotes(toState.metadata, fromNotes);
    updatedFields.push('appearanceNotes');
  }

  const includeAssets = request.includeAssets !== false;
  const importer = new AssetImportService(toScope.db, { projectRoot: toScope.projectRoot });
  const sourceAssets = new AssetService(fromScope.db);
  const sourceRefs = new CharacterAssetService(fromScope.db, new AssetReferenceService(fromScope.db));
  const destRefs = new CharacterAssetService(toScope.db, new AssetReferenceService(toScope.db));

  const refsToCopy = includeAssets
    ? sourceRefs
        .listStateReferences(fromScope.projectId, fromState.id)
        .references.filter((r) => {
          if (!generalMasterRoles.has(r.role)) return false;
          try {
            const asset = sourceAssets.get(fromScope.projectId, r.assetId);
            return !asset.deletedAt;
          } catch {
            return false;
          }
        })
    : [];

  const staged = new Map<string, Staged>();
  const copiedStoragePaths = new Set<string>();
  try {
    for (const ref of refsToCopy) {
      if (staged.has(ref.assetId)) continue;
      check();
      const asset = sourceAssets.get(fromScope.projectId, ref.assetId);
      const file = await importer.stageExternalFile(
        await characterAssetSourcePath(fromScope.projectRoot, asset.storagePath),
      );
      try {
        const storagePath = await importer.placeStagedFile(file);
        staged.set(ref.assetId, { asset, file, storagePath });
      } catch (error) {
        await importer.discardStaged(file);
        throw error;
      }
    }
    check();

    let copiedAssetCount = 0;
    toScope.db.transaction(() => {
      toChars.updateState(toScope.projectId, toState.id, {
        ...(nextAgeLabel !== undefined ? { ageLabel: nextAgeLabel } : {}),
        ...(nextVoiceRef !== undefined ? { baseVoiceReferenceOverride: nextVoiceRef } : {}),
        profileFields: nextProfile,
        ...(nextMeta !== undefined ? { metadata: nextMeta } : {}),
      });

      const registeredIds = new Map<string, string>();
      if (refsToCopy.length > 0) {
        const existingTargetRefs = destRefs.listStateReferences(toScope.projectId, toState.id).references;
        const incomingRoles = new Set(refsToCopy.map((r) => r.role));
        for (const oldRef of existingTargetRefs) {
          if (incomingRoles.has(oldRef.role)) {
            destRefs.unbindAssetFromState(toScope.projectId, oldRef.referenceId);
          }
        }
        for (const ref of refsToCopy) {
          const item = staged.get(ref.assetId);
          if (!item) continue;
          let destAssetId = registeredIds.get(ref.assetId);
          if (!destAssetId) {
            const registered = importer.registerPlacedFile(toScope.projectId, item.file, item.storagePath, {
              name: item.asset.name,
              description: item.asset.description ?? undefined,
            });
            destAssetId = registered.assetId;
            registeredIds.set(ref.assetId, destAssetId);
            copiedStoragePaths.add(item.storagePath);
            if (item.asset.durationMs !== null) {
              toScope.db.prepare('UPDATE t_asset SET duration_ms=? WHERE id=?').run(item.asset.durationMs, registered.assetId);
              toScope.db.prepare('UPDATE t_asset_version SET duration_ms=? WHERE id=?').run(item.asset.durationMs, registered.assetVersionId);
            }
          }
          const context = metadata(ref.context);
          delete context['workEntryId'];
          destRefs.bindAssetToState(toScope.projectId, destAssetId, toState.id, ref.role, {
            ...context,
            characterId: toState.characterId,
            stateId: toState.id,
          });
          copiedAssetCount++;
        }
      }
      const fromVoice = remapVoiceIdentity(metadata(fromState.metadata)['voiceIdentity'], registeredIds);
      const toMetaObj = metadata(nextMeta ?? toState.metadata);
      const hasToVoice = Boolean(remapVoiceIdentity(toMetaObj['voiceIdentity']));
      if (fromVoice && (!hasToVoice || includeAssets)) {
        nextMeta = JSON.stringify({ ...toMetaObj, voiceIdentity: fromVoice });
        if (!updatedFields.includes('voiceIdentity')) updatedFields.push('voiceIdentity');
        toChars.updateState(toScope.projectId, toState.id, { metadata: nextMeta });
      }
    }).immediate();

    return {
      updatedFields,
      copiedAssetCount,
      targetStateId: toState.id,
    };
  } catch (error) {
    copiedStoragePaths.clear();
    throw error;
  } finally {
    await Promise.all(
      [...staged.values()]
        .filter(({ storagePath }) => !copiedStoragePaths.has(storagePath))
        .map(({ storagePath }) => importer.removePlacedFile(storagePath)),
    );
  }
}

export function copyCharacterLookAcrossWorks(
  work: CharacterIpScope,
  request: CharacterIpCopyLookAcrossWorksRequest,
  check: () => void,
): CharacterIpCopyLookAcrossWorksResponse {
  if (work.projectId === GENERAL_LIBRARY_PROJECT_ID || work.projectId !== request.projectId) {
    throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH, '请先打开作品所在项目。');
  }
  if (work.db.readonly) {
    throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE, '当前项目以只读方式打开，不能复用造型。');
  }
  check();

  const chars = new CharacterService(work.db);
  const sourceActor = chars.getCharacter(work.projectId, request.sourceWorkCharacterId);
  const sourceState = chars.getState(work.projectId, request.sourceStateId);
  if (sourceState.characterId !== sourceActor.id) {
    invalid('所选造型状态不属于来源角色。');
  }
  const sourceBase = chars.getState(work.projectId, sourceActor.defaultStateId);
  const worksByCollection = new Map(
    new WorkLinkService(work.db).list(work.projectId).map((w) => [w.collectionId, w]),
  );
  const sourceWorkTitle = worksByCollection.get(sourceActor.collectionId)?.title ?? '来源作品';

  const sourceAssets = new AssetService(work.db);
  const refs = new CharacterAssetService(work.db, new AssetReferenceService(work.db));
  const ownRefs = refs.listStateReferences(work.projectId, sourceState.id).references;
  const ownRoles = new Set(ownRefs.map((r) => r.role));
  const baseRefs =
    sourceState.id === sourceBase.id
      ? []
      : refs
          .listStateReferences(work.projectId, sourceBase.id)
          .references.filter((r) => !ownRoles.has(r.role));
  const imageRefs = [...ownRefs, ...baseRefs].filter((ref) => {
    if (ref.role === 'VOICEPRINT' || ref.role === 'VOICE_SAMPLE') return false;
    try {
      const asset = sourceAssets.get(work.projectId, ref.assetId);
      return asset.type === 'IMAGE' && !asset.deletedAt;
    } catch {
      return false;
    }
  });

  const uniqueTargets = [...new Set(request.targetWorkCharacterIds)].filter(
    (id) => id !== request.sourceWorkCharacterId,
  );
  if (uniqueTargets.length === 0) {
    return { createdStates: [] };
  }

  const desiredBaseName = request.newStateName?.trim() || sourceState.name;
  const profileFields = Object.fromEntries(
    allVisualLookFields.flatMap((field) => {
      const val = sourceState.profileFields?.[field]?.trim() || sourceBase.profileFields?.[field]?.trim();
      return val ? [[field, val] as const] : [];
    }),
  );
  const lookNotesText = characterLookNotes(sourceState.metadata) ?? characterLookNotes(sourceBase.metadata) ?? '';

  const createdStates = work.db.transaction(() => {
    const out: Array<{ characterId: string; stateId: string; stateName: string }> = [];
    for (const targetCharId of uniqueTargets) {
      const targetActor = chars.getCharacter(work.projectId, targetCharId);
      if (targetActor.archiveStatus !== 'ACTIVE' || targetActor.archivedAt) {
        invalid(`目标角色「${targetActor.name}」已归档，无法复用造型。`);
      }
      const existingNames = new Set(chars.listStates(work.projectId, targetActor.id).map((s) => s.name));
      let nextName = desiredBaseName;
      for (let i = 1; existingNames.has(nextName); i++) {
        const suffix = i === 1 ? '（复用）' : `（复用 ${i}）`;
        nextName = desiredBaseName.slice(0, 100 - suffix.length) + suffix;
      }
      const created = chars.createState({
        projectId: work.projectId,
        characterId: targetActor.id,
        name: nextName,
      });
      for (const ref of imageRefs) {
        refs.bindAssetToState(work.projectId, ref.assetId, created.id, ref.role, {
          characterId: targetActor.id,
          stateId: created.id,
        });
      }
      const meta = withCharacterLookNotes(
        JSON.stringify({
          lookReuseOrigin: {
            source: 'work',
            stateId: sourceState.id,
            stateName: sourceState.name,
            characterName: sourceActor.name,
            workTitle: sourceWorkTitle,
            importedAt: new Date().toISOString(),
          },
        }),
        lookNotesText,
      );
      chars.updateState(work.projectId, created.id, {
        ageLabel: sourceState.ageLabel ?? sourceBase.ageLabel,
        visualMetadata: sourceState.visualMetadata ?? sourceBase.visualMetadata,
        profileFields,
        metadata: meta,
      });
      out.push({ characterId: targetActor.id, stateId: created.id, stateName: nextName });
    }
    return out;
  }).immediate();

  return { createdStates };
}
