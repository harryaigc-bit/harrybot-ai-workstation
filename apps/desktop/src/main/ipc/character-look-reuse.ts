import { AssetImportService, AssetReferenceService, AssetService, type StagedAssetFile } from '@hairuibo/asset-core';
import { CharacterAssetService, CharacterService } from '@hairuibo/character-core';
import { normalizeWorkName, WorkLinkService } from '@hairuibo/portfolio-production';
import { characterLookNotes, readCharacterIpAppearances, readCharacterIpOrigin, withCharacterLookNotes, type CharacterState } from '@hairuibo/shared-types';
import { HairuiboError, CHARACTER_ERROR_CODES } from '@hairuibo/error-codes';
import type { CharacterLookReuseOption, CharacterLookReuseRequest, CharacterLookReuseTargetRequest } from '@hairuibo/ipc-contracts';
import { readWorkPackPart } from '../../shared/work-pack';
import { characterAssetSourcePath, type CharacterIpScope } from './character-ip-transfer';

const visualFields = ['gender', 'height', 'bodyType', 'skinTone', 'hairStyle', 'hairColor', 'face', 'features', 'bodyTraits',
  'topWear', 'bottomWear', 'shoes', 'accessories', 'props'] as const;

function invalid(message: string): never {
  throw new HairuiboError(CHARACTER_ERROR_CODES.CHARACTER_PROFILE_INVALID, message);
}

function metadata(value: string | null): Record<string, unknown> {
  try {
    const parsed: unknown = value ? JSON.parse(value) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch { return {}; }
}

function seriesOrigins(state: CharacterState): readonly string[] {
  const ids = metadata(state.metadata)['seriesSourceCharacterIds'];
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}

function lookNotes(state: CharacterState): string | null {
  try { return characterLookNotes(state.metadata); } catch { return null; }
}

export function characterLookReuseOptions(
  work: CharacterIpScope, ip: CharacterIpScope, input: CharacterLookReuseTargetRequest,
): CharacterLookReuseOption[] {
  const target = input.target === 'ip' ? ip : work;
  const targetService = new CharacterService(target.db);
  const actor = targetService.getCharacter(target.projectId, input.characterId);
  const defaultState = targetService.getState(target.projectId, actor.defaultStateId);
  if (actor.archiveStatus !== 'ACTIVE' || actor.archivedAt) return [];
  const workService = new CharacterService(work.db);
  const ipService = new CharacterService(ip.db);
  const works = new Map(new WorkLinkService(work.db).list(work.projectId).map((entry) => [entry.collectionId, entry]));
  const workActors = workService.listCharacters(work.projectId, { archiveFilter: 'ACTIVE' });
  const currentWork = input.target === 'work' ? works.get(actor.collectionId) : undefined;
  const currentPack = currentWork ? readWorkPackPart(currentWork.title)?.name : undefined;
  const targetOrigins = seriesOrigins(defaultState);
  const inheritedIpIds = input.target === 'work' ? new Set(workActors.flatMap((candidate) => {
    if (!targetOrigins.includes(candidate.id)) return [];
    const id = readCharacterIpOrigin(workService.getState(work.projectId, candidate.defaultStateId).metadata)?.generalCharacterId;
    return id ? [id] : [];
  })) : new Set<string>();
  const generalId = input.target === 'ip' ? actor.id : readCharacterIpOrigin(defaultState.metadata)?.generalCharacterId ??
    (inheritedIpIds.size === 1 ? inheritedIpIds.values().next().value : undefined);
  const generalActor = generalId
    ? ipService.listCharacters(ip.projectId, { archiveFilter: 'ACTIVE' }).find(({ id, archivedAt }) => id === generalId && !archivedAt)
    : undefined;
  const appearances = generalActor ? readCharacterIpAppearances(ipService.getState(ip.projectId, generalActor.defaultStateId).metadata) : [];
  const knownActors = new Set(appearances.filter(({ projectId }) => projectId === work.projectId).map(({ characterId }) => characterId));
  const options: CharacterLookReuseOption[] = [];
  function add(scope: 'work' | 'ip', service: CharacterService, projectId: string, characterId: string, name: string, workTitle: string) {
    for (const state of service.listStates(projectId, characterId)) {
      const preview = [state.profileFields?.['topWear'], state.profileFields?.['bottomWear'], state.profileFields?.['hairStyle'], lookNotes(state)]
        .filter(Boolean).join(' · ').slice(0, 180);
      options.push({ source: scope, stateId: state.id, stateName: state.name, characterName: name, workTitle, preview });
    }
  }
  if (generalActor && input.target === 'work') add('ip', ipService, ip.projectId, generalActor.id, generalActor.name, '个人 IP');
  for (const candidate of workActors) {
    if (candidate.archivedAt || (input.target === 'work' && candidate.id === actor.id)) continue;
    const sourceWork = works.get(candidate.collectionId);
    const sameName = normalizeWorkName(actor.name) === normalizeWorkName(candidate.name);
    const samePack = Boolean(currentPack && sourceWork && sourceWork.category === currentWork?.category &&
      readWorkPackPart(sourceWork.title)?.name === currentPack);
    const candidateState = workService.getState(work.projectId, candidate.defaultStateId);
    const candidateOrigins = seriesOrigins(candidateState);
    const fromSameIp = Boolean(generalId && (knownActors.has(candidate.id) || candidateOrigins.some((id) => knownActors.has(id)) ||
      readCharacterIpOrigin(candidateState.metadata)?.generalCharacterId === generalId));
    const fromSameRole = input.target === 'work' && (targetOrigins.includes(candidate.id) || candidateOrigins.includes(actor.id) ||
      candidateOrigins.some((id) => targetOrigins.includes(id)));
    if (fromSameIp || fromSameRole || (samePack && sameName))
      add('work', workService, work.projectId, candidate.id, candidate.name, sourceWork?.title ?? '作品角色');
  }
  return options.sort((a, b) => a.source === b.source
    ? a.workTitle.localeCompare(b.workTitle, 'zh-CN', { numeric: true }) : a.source === 'ip' ? -1 : 1);
}

export async function reuseCharacterLook(
  work: CharacterIpScope, ip: CharacterIpScope, input: CharacterLookReuseRequest, checkSession: () => void,
): Promise<CharacterState> {
  const choice = characterLookReuseOptions(work, ip, input)
    .find(({ source, stateId }) => source === input.source && stateId === input.sourceStateId)
    ?? invalid('无法复用此形象，请重新选择来源。');
  const from = input.source === 'ip' ? ip : work;
  const to = input.target === 'ip' ? ip : work;
  const sourceCharacters = new CharacterService(from.db);
  const targetCharacters = new CharacterService(to.db);
  const source = sourceCharacters.getState(from.projectId, choice.stateId);
  const sourceActor = sourceCharacters.getCharacter(from.projectId, source.characterId);
  const base = sourceCharacters.getState(from.projectId, sourceActor.defaultStateId);
  const importer = new AssetImportService(to.db, { projectRoot: to.projectRoot });
  const sourceAssets = new AssetService(from.db);
  const refs = new CharacterAssetService(from.db, new AssetReferenceService(from.db)).listStateReferences(from.projectId, source.id).references;
  const explicitRoles = new Set(refs.map(({ role }) => role));
  const baseRefs = source.id === base.id ? [] :
    new CharacterAssetService(from.db, new AssetReferenceService(from.db)).listStateReferences(from.projectId, base.id).references;
  const visual = [...refs, ...baseRefs.filter(({ role }) => !explicitRoles.has(role))]
    .filter(({ role }) => role !== 'VOICEPRINT')
    .flatMap((ref) => {
      const asset = sourceAssets.get(from.projectId, ref.assetId);
      return asset.type === 'IMAGE' && !asset.deletedAt ? [{ ref, asset }] : [];
    });
  const staged = new Map<string, { file: StagedAssetFile; path: string; name: string }>();
  try {
    for (const { asset, ref } of visual) {
      if (from.db === to.db || staged.has(ref.assetId)) continue;
      checkSession();
      const file = await importer.stageExternalFile(await characterAssetSourcePath(from.projectRoot, asset.storagePath));
      try {
        const path = await importer.placeStagedFile(file);
        staged.set(ref.assetId, { file, path, name: asset.name });
      } catch (error) {
        await importer.discardStaged(file);
        throw error;
      }
    }
    checkSession();
    return to.db.transaction(() => {
      const actor = targetCharacters.getCharacter(to.projectId, input.characterId);
      if (actor.archiveStatus !== 'ACTIVE' || actor.archivedAt) invalid('请先恢复归档角色。');
      const names = new Set(targetCharacters.listStates(to.projectId, actor.id).map(({ name }) => name));
      let name = source.name;
      for (let index = 1; names.has(name); index++) {
        const suffix = index === 1 ? '（复用）' : `（复用 ${index}）`;
        name = source.name.slice(0, 100 - suffix.length) + suffix;
      }
      const look = targetCharacters.createState({ projectId: to.projectId, characterId: actor.id, name });
      const copied = new Map([...staged.entries()].map(([id, entry]) => [id,
        importer.registerPlacedFile(to.projectId, entry.file, entry.path, { name: entry.name }).assetId]));
      const assets = new CharacterAssetService(to.db, new AssetReferenceService(to.db));
      for (const { ref } of visual) {
        assets.bindAssetToState(to.projectId, copied.get(ref.assetId) ?? ref.assetId, look.id, ref.role,
          { characterId: actor.id, stateId: look.id });
      }
      const profileFields = Object.fromEntries(visualFields.flatMap((field) => {
        const value = source.profileFields?.[field]?.trim() || base.profileFields?.[field]?.trim();
        return value ? [[field, value] as const] : [];
      }));
      const { preview: _preview, ...identifiers } = choice;
      const origin = JSON.stringify({ lookReuseOrigin: { ...identifiers, importedAt: new Date().toISOString() } });
      return targetCharacters.updateState(to.projectId, look.id, {
        ageLabel: source.ageLabel ?? base.ageLabel, visualMetadata: source.visualMetadata ?? base.visualMetadata,
        profileFields, metadata: withCharacterLookNotes(origin, lookNotes(source) ?? lookNotes(base) ?? ''),
      });
    }).immediate();
  } catch (error) {
    await Promise.all([...staged.values()].map(({ path }) => importer.removePlacedFile(path)));
    throw error;
  }
}
