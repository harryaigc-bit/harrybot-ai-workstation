import type Database from 'better-sqlite3';
import { CharacterService, CharacterStateRepository } from '@hairuibo/character-core';
import {
  characterBehaviorProfileFields, characterLookNotes, collectCharacterBehaviors,
  withCharacterLookNotes, type CharacterState,
} from '@hairuibo/shared-types';
import {
  normalizeCharacterProfileFields,
  TRANSIENT_SCENE_STATE_RE,
} from '../exchange/character-profile-normalize';
const INNATE_APPEARANCE_BACKFILL_KEYS = [
  'height',
  'bodyType',
  'skinTone',
  'hairStyle',
  'hairColor',
  'face',
  'features',
  'bodyTraits',
] as const;
function appearanceMetadata(value: string | null): Record<string, unknown> | null {
  try {
    const parsed: unknown = value ? JSON.parse(value) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch { return null; }
}
function appearanceNote(state: CharacterState): string | undefined {
  try {
    const notes = characterLookNotes(state.metadata);
    if (notes) return notes;
  } catch { /* Older metadata may contain a malformed note. */ }
  const look = appearanceMetadata(state.metadata)?.['geminiExchangeLook'];
  if (look && typeof look === 'object' && 'visualPromptZh' in look && typeof look.visualPromptZh === 'string')
    return Array.from(look.visualPromptZh.trim()).slice(0, 4000).join('') || undefined;
  return undefined;
}
export function backfillCharacterBaseFields(
  db: Database.Database, projectId: string, characterId?: string,
  explicitBehaviorFields: ReadonlySet<string> = new Set(),
): void {
  if (db.readonly) return;
  const candidates = db.prepare(`SELECT c.id, c.default_state_id AS defaultStateId
    FROM t_character c JOIN t_character_state s ON s.id = c.default_state_id
    WHERE c.project_id = ? AND c.archive_status = 'ACTIVE' AND c.archived_at IS NULL
      AND (? IS NULL OR c.id = ?)
      AND (s.metadata LIKE '%characterBehaviors%' OR s.metadata LIKE '%geminiExchangeLook%'
        OR EXISTS (SELECT 1 FROM t_character_state child WHERE child.character_id = c.id AND child.id <> s.id)
        OR EXISTS (SELECT 1 FROM t_char_profile p WHERE p.state_id = s.id))`).all(projectId, characterId ?? null, characterId ?? null) as { id: string; defaultStateId: string }[];
  if (!candidates.length) return;
  const characters = new CharacterService(db);
  const states = new CharacterStateRepository(db);
  db.transaction(() => {
    for (const actor of candidates) {
      const all = characters.listStates(projectId, actor.id);
      const base = all.find(({ id }) => id === actor.defaultStateId);
      if (!base) continue;
      const looks = all.filter(({ id }) => id !== base.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const profileFields: Record<string, string> = {};
      const normalizedBase = normalizeCharacterProfileFields(base.profileFields, { isDefaultState: true });
      for (const [key, nextVal] of Object.entries(normalizedBase)) {
        const prevVal = base.profileFields?.[key]?.trim() ?? '';
        if (nextVal !== prevVal) {
          profileFields[key] = nextVal;
        }
      }
      const normalizedLooks = looks.map((item) =>
        normalizeCharacterProfileFields(item.profileFields, { isDefaultState: true }),
      );
      for (const key of INNATE_APPEARANCE_BACKFILL_KEYS) {
        if (base.profileFields?.[key]?.trim() || profileFields[key]?.trim()) continue;
        const value = normalizedLooks
          .map((item) => item[key]?.trim())
          .find((candidate) => Boolean(candidate) && !TRANSIENT_SCENE_STATE_RE.test(candidate!));
        if (value) profileFields[key] = value;
      }
      const behavior = characterBehaviorProfileFields(collectCharacterBehaviors(all, base.id));
      for (const key of ['emotionActions', 'signatureActions'] as const) {
        if (behavior[key] && !explicitBehaviorFields.has(key) && !base.profileFields?.[key]?.trim())
          profileFields[key] = behavior[key];
      }
      const habits = explicitBehaviorFields.has('habits') || base.baseBehaviorHabitsOverride?.trim() ? undefined : behavior.habits;
      const originalMetadata = appearanceMetadata(base.metadata);
      const note = originalMetadata && !('appearanceNotes' in originalMetadata && typeof originalMetadata['appearanceNotes'] === 'string' &&
        originalMetadata['appearanceNotes'].trim())
        ? appearanceNote(base) ?? looks.map(appearanceNote).find((text) => Boolean(text) && !TRANSIENT_SCENE_STATE_RE.test(text!))
        : undefined;
      if (habits || Object.keys(profileFields).length || note) {
        states.update(base.id, projectId, {
          baseBehaviorHabitsOverride: habits, profileFields,
          ...(note ? { metadata: withCharacterLookNotes(base.metadata, note) } : {}),
        });
      }
    }
  })();
}
