import { characterStateScope } from './character-state-scope';
import { GENERAL_LIBRARY_PROJECT_ID } from '@hairuibo/ipc-contracts';
import {
  withoutCharacterIpMetadata,
  type Character,
  type CharacterActionLinkInput,
  type CharacterIpMode,
  type CharacterState,
} from '@hairuibo/shared-types';
import { characterFrom, statesFrom } from './character-shapes';
import { isRecord } from '../writing-desk/legacy-story-shapes';
export interface TransferInput {
  readonly fromProjectId: string;
  readonly toProjectId: string;
  readonly characterId: string;
  readonly toCollectionId: string;
  readonly mode?: CharacterIpMode;
  readonly takenNames: readonly string[];
}
export interface TransferResult {
  readonly characterId: string;
  readonly name: string;
}
export function freeName(name: string, taken: readonly string[]): string {
  const used = new Set(taken);
  if (!used.has(name)) return name;
  const first = `${name} 副本`;
  if (!used.has(first)) return first;
  for (let n = 2; ; n += 1) {
    const candidate = `${first} ${n}`;
    if (!used.has(candidate)) return candidate;
  }
}
const STATE_TEXT_FIELDS = [
  'aliasesOverride',
  'birthDateOverride',
  'birthplaceOverride',
  'coreBiographyOverride',
  'corePersonalityOverride',
  'baseSpeechStyleOverride',
  'baseBehaviorHabitsOverride',
  'backgroundStoryOverride',
  'generalNotesOverride',
  'baseRelationshipNotesOverride',
  'baseVoiceReferenceOverride',
  'visualMetadata',
] as const;
const GENERAL_PROFILE_KEYS = new Set([
  'gender',
  'height',
  'bodyType',
  'skinTone',
  'face',
  'bodyTraits',
  'voiceTimbre',
]);
export function sanitizeTransferredStateMetadata(
  rawMeta: string | null,
  toGeneral: boolean,
): string | null {
  const baseRaw = toGeneral ? withoutCharacterIpMetadata(rawMeta) : rawMeta;
  if (!baseRaw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(baseRaw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const next: Record<string, unknown> = { ...parsed };
  delete next['sceneLooks'];
  if (isRecord(next['geminiExchangeLook'])) {
    next['geminiExchangeLook'] = {
      ...next['geminiExchangeLook'],
      boundSceneRefs: [],
      pendingSceneRefs: [],
    };
  }
  return Object.keys(next).length > 0 ? JSON.stringify(next) : null;
}

function stateWrite(state: CharacterState, toGeneral: boolean): Record<string, unknown> {
  const cleanedMetadata = sanitizeTransferredStateMetadata(state.metadata, toGeneral);
  if (toGeneral) {
    const write: Record<string, unknown> = {
      name: state.name,
      ageLabel: state.ageLabel,
      aliasesOverride: state.aliasesOverride,
      baseVoiceReferenceOverride: state.baseVoiceReferenceOverride,
      visualMetadata: state.visualMetadata,
      metadata: cleanedMetadata,
    };
    const filteredProfile = Object.fromEntries(
      Object.entries(state.profileFields ?? {}).filter(([key]) => GENERAL_PROFILE_KEYS.has(key)),
    );
    if (Object.keys(filteredProfile).length > 0) write['profileFields'] = filteredProfile;
    return write;
  }
  const write: Record<string, unknown> = { name: state.name, ageLabel: state.ageLabel };
  for (const field of STATE_TEXT_FIELDS) write[field] = state[field];
  write['metadata'] = cleanedMetadata;
  const profile = state.profileFields;
  if (profile !== null && isRecord(profile) && Object.keys(profile).length > 0) {
    write['profileFields'] = profile;
  }
  const links = state.actionLinks ?? [];
  if (links.length > 0) {
    write['actionLinks'] = {
      add: links.map((link): CharacterActionLinkInput => ({
        actionId: link.actionId,
        name: link.name,
        category: link.category,
        bodyRegion: link.bodyRegion,
        promptDescription: link.promptDescription,
      })),
    };
  }
  return write;
}
export async function transferCharacter(input: TransferInput): Promise<TransferResult> {
  const api = window.hairuiboAPI;
  const involvesGeneral =
    input.fromProjectId === GENERAL_LIBRARY_PROJECT_ID ||
    input.toProjectId === GENERAL_LIBRARY_PROJECT_ID;
  if (involvesGeneral && api.transferCharacterBetweenProjects) {
    const toWork = input.fromProjectId === GENERAL_LIBRARY_PROJECT_ID;
    const result = await api.transferCharacterBetweenProjects({
      projectId: toWork ? input.toProjectId : input.fromProjectId,
      direction: toWork ? 'to_work' : 'to_general', characterId: input.characterId,
      targetCollectionIds: [input.toCollectionId], mode: input.mode ?? (toWork ? 'full_copy' : 'skeleton_link'),
    });
    const copy = result.copies[0];
    if (!copy) throw new Error('角色传输没有返回目标档案。');
    return copy;
  }
  const toGeneral = input.toProjectId === GENERAL_LIBRARY_PROJECT_ID;
  const source = await api.getCharacterWithStates({
    projectId: input.fromProjectId,
    characterId: input.characterId,
  });
  const original: Character = characterFrom(source);
  const states = statesFrom(source);
  const name = freeName(original.name, input.takenNames);
  const created = await api.createCharacter({
    projectId: input.toProjectId,
    collectionId: input.toCollectionId,
    name,
    ...(original.aliases !== null ? { aliases: original.aliases } : {}),
    ...(!toGeneral && original.roleLabel !== null ? { roleLabel: original.roleLabel } : {}),
  });
  const copy = characterFrom(created);
  try {
    const scope = await characterStateScope(input.toProjectId, input.toCollectionId);
    for (const state of states) {
      const isDefault = state.id === original.defaultStateId;
      let targetStateId = copy.defaultStateId;
      const patch = stateWrite(state, toGeneral);
      if (!isDefault) {
        const made = await api.createCharacterState({
          storyId: scope,
          projectId: input.toProjectId,
          characterId: copy.id,
          name: state.name,
          ...(typeof patch['metadata'] === 'string' ? { metadata: patch['metadata'] } : {}),
        });
        targetStateId = (made as { state?: { id?: string } }).state?.id ?? '';
        if (targetStateId === '') throw new Error('角色状态没有复制成功');
      }
      await api.updateCharacterState({
        storyId: scope,
        projectId: input.toProjectId,
        stateId: targetStateId,
        ...patch,
      });
    }
  } catch (error) {
    await api
      .deleteCharacter({ projectId: input.toProjectId, characterId: copy.id, force: true })
      .catch(() => undefined);
    throw error;
  }
  return { characterId: copy.id, name };
}
