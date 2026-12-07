import { GENERAL_LIBRARY_PROJECT_ID } from '@hairuibo/ipc-contracts';
import type { Character, CharacterActionLinkInput, CharacterIpMode, CharacterState } from '@hairuibo/shared-types';
import { characterFrom, statesFrom } from './character-shapes';
import { isRecord } from '../writing-desk/legacy-story-shapes';

export interface TransferInput {
  readonly fromProjectId: string;
  readonly toProjectId: string;
  readonly characterId: string;
  readonly toCollectionId: string;
  readonly mode?: CharacterIpMode;
  /** Names already used in the target 合集: the copy takes the next free "名称 副本" when its own name is taken. */
  readonly takenNames: readonly string[];
}

export interface TransferResult {
  readonly characterId: string;
  readonly name: string;
}

/** The name the copy gets: its own, else "名称 副本", "名称 副本 2", … */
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

/** The text fields of a state the update channel carries over as they are. */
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
  'metadata',
] as const;

const GENERAL_PROFILE_KEYS = new Set([
  'gender',
  'height',
  'bodyType',
  'skinTone',
  'hairStyle',
  'hairColor',
  'face',
  'features',
  'bodyTraits',
  'voiceTimbre',
]);

function stateWrite(state: CharacterState, toGeneral: boolean): Record<string, unknown> {
  if (toGeneral) {
    const write: Record<string, unknown> = {
      name: state.name,
      ageLabel: state.ageLabel,
      aliasesOverride: state.aliasesOverride,
      baseVoiceReferenceOverride: state.baseVoiceReferenceOverride,
      visualMetadata: state.visualMetadata,
    };
    const filteredProfile = Object.fromEntries(
      Object.entries(state.profileFields ?? {}).filter(([key]) => GENERAL_PROFILE_KEYS.has(key)),
    );
    if (Object.keys(filteredProfile).length > 0) write['profileFields'] = filteredProfile;
    const rawMeta = isRecord(state.metadata ? (() => { try { return JSON.parse(state.metadata); } catch { return null; } })() : null)
      ? JSON.parse(state.metadata!) as Record<string, unknown>
      : {};
    if (typeof rawMeta['appearanceNotes'] === 'string' && rawMeta['appearanceNotes'].trim()) {
      write['metadata'] = JSON.stringify({ appearanceNotes: rawMeta['appearanceNotes'] });
    }
    return write;
  }
  const write: Record<string, unknown> = { name: state.name, ageLabel: state.ageLabel };
  for (const field of STATE_TEXT_FIELDS) write[field] = state[field];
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
  if (api.transferCharacterBetweenProjects) {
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
  // Older preload hosts can still complete the original text-only transfer.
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
    for (const state of states) {
      const isDefault = state.id === original.defaultStateId;
      let targetStateId = copy.defaultStateId;
      if (!isDefault) {
        const made = await api.createCharacterState({
          projectId: input.toProjectId,
          characterId: copy.id,
          name: state.name,
        });
        targetStateId = (made as { state?: { id?: string } }).state?.id ?? '';
        if (targetStateId === '') throw new Error('角色状态没有复制成功');
      }
      await api.updateCharacterState({
        projectId: input.toProjectId,
        stateId: targetStateId,
        ...stateWrite(state, toGeneral),
      });
    }
  } catch (error) {
    // never leave a half-made character: remove the copy (it was made a moment ago and nothing refers to it)
    await api
      .deleteCharacter({ projectId: input.toProjectId, characterId: copy.id, force: true })
      .catch(() => undefined);
    throw error;
  }
  return { characterId: copy.id, name };
}
