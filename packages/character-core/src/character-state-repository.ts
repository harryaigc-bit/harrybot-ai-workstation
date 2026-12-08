import type Database from 'better-sqlite3';
import { HairuiboError, CHARACTER_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { CharacterState, CreateCharacterStateInput, UpdateCharacterStateInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';
import { withCharacterLookScenes, characterLookScenes } from '@hairuibo/shared-types';
import {
  CharacterActionLinkRepository,
  normalizeActionLinkPatch,
} from './character-action-link-repository';
import { CharacterProfileRepository } from './character-profile-repository';
import { normalizeProfilePatch } from './character-profile-fields';
export class CharacterStateRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_character_state';
  private readonly profiles: CharacterProfileRepository;
  private readonly links: CharacterActionLinkRepository;
  constructor(db: Database.Database) {
    this.db = db;
    this.profiles = new CharacterProfileRepository(db);
    this.links = new CharacterActionLinkRepository(db);
  }
  private mapRow(
    row: Record<string, unknown>,
    preloaded?: {
      profiles: Map<string, ReturnType<CharacterProfileRepository['get']>>;
      links: Map<string, ReturnType<CharacterActionLinkRepository['list']>>;
    },
  ): CharacterState {
    const stateId = row['id'] as string;
    return {
      id: stateId,
      projectId: row['project_id'] as string,
      characterId: row['character_id'] as string,
      name: row['name'] as string,
      ageLabel: row['age_label'] as string | null,
      aliasesOverride: row['aliases_override'] as string | null,
      birthDateOverride: row['birth_date_override'] as string | null,
      birthplaceOverride: row['birthplace_override'] as string | null,
      coreBiographyOverride: row['core_biography_override'] as string | null,
      corePersonalityOverride: row['core_personality_override'] as string | null,
      baseSpeechStyleOverride: row['base_speech_style_override'] as string | null,
      baseBehaviorHabitsOverride: row['base_behavior_habits_override'] as string | null,
      backgroundStoryOverride: row['background_story_override'] as string | null,
      generalNotesOverride: row['general_notes_override'] as string | null,
      baseRelationshipNotesOverride: row['base_relationship_notes_override'] as string | null,
      baseVoiceReferenceOverride: row['base_voice_reference_override'] as string | null,
      visualMetadata: row['visual_metadata'] as string | null,
      metadata: row['metadata'] as string | null,
      profileFields: preloaded ? (preloaded.profiles.get(stateId) ?? null) : this.profiles.get(stateId),
      actionLinks: preloaded ? (preloaded.links.get(stateId) ?? null) : this.links.list(stateId),
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }
  findById(id: string): CharacterState | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findByIdAndProject(id: string, projectId: string): CharacterState | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ?`)
      .get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findByCharacterId(characterId: string): CharacterState[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE character_id = ? ORDER BY name ASC`)
      .all(characterId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }
  findByProject(projectId: string): CharacterState[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE project_id = ? ORDER BY name ASC`)
      .all(projectId) as Record<string, unknown>[];
    if (rows.length === 0) return [];
    const preloaded = {
      profiles: this.profiles.getMapByProject(projectId),
      links: this.links.listMapByProject(projectId),
    };
    return rows.map((r) => this.mapRow(r, preloaded));
  }
  countByCharacter(characterId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE character_id = ?`)
      .get(characterId) as Record<string, unknown> | undefined;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    return (row?.['cnt'] as number) ?? 0;
  }
  findByNameAndCharacter(name: string, characterId: string): CharacterState | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE name = ? AND character_id = ?`)
      .get(name, characterId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  create(input: CreateCharacterStateInput): CharacterState {
    const id = generateUuid();
    const now = nowIso();
    try {
      this.db
        .prepare(
          `INSERT INTO ${this.tableName} (id, project_id, character_id, name, age_label, aliases_override, birth_date_override, birthplace_override, core_biography_override, core_personality_override, base_speech_style_override, base_behavior_habits_override, background_story_override, general_notes_override, base_relationship_notes_override, base_voice_reference_override, visual_metadata, metadata, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?)`,
        )
        .run(id, input.projectId, input.characterId, input.name, input.ageLabel ?? null, now, now);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('UNIQUE constraint failed')) {
        throw new HairuiboError(
          CHARACTER_ERROR_CODES.CHARACTER_STATE_ALREADY_EXISTS,
          `State with name "${input.name}" already exists for this character`,
        );
      }
      throw error;
    }
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in character-state-repository.ts',
    );
  }
  copyFromState(
    sourceStateId: string,
    newCharacterId: string,
    newName: string,
    newProjectId: string,
  ): CharacterState {
    const source = this.findById(sourceStateId);
    if (!source) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_STATE_NOT_FOUND,
        `Source state not found: ${sourceStateId}`,
      );
    }
    const id = generateUuid();
    const now = nowIso();
    try {
      this.db
        .prepare(
          `INSERT INTO ${this.tableName} (id, project_id, character_id, name, age_label, aliases_override, birth_date_override, birthplace_override, core_biography_override, core_personality_override, base_speech_style_override, base_behavior_habits_override, background_story_override, general_notes_override, base_relationship_notes_override, base_voice_reference_override, visual_metadata, metadata, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          newProjectId,
          newCharacterId,
          newName,
          source.ageLabel,
          source.aliasesOverride,
          source.birthDateOverride,
          source.birthplaceOverride,
          source.coreBiographyOverride,
          source.corePersonalityOverride,
          source.baseSpeechStyleOverride,
          source.baseBehaviorHabitsOverride,
          source.backgroundStoryOverride,
          source.generalNotesOverride,
          source.baseRelationshipNotesOverride,
          source.baseVoiceReferenceOverride,
          source.visualMetadata,
          characterLookScenes(source.metadata).length
            ? withCharacterLookScenes(source.metadata, [])
            : source.metadata,
          now,
          now,
        );
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('UNIQUE constraint failed')) {
        throw new HairuiboError(
          CHARACTER_ERROR_CODES.CHARACTER_STATE_NAME_CONFLICT,
          `State name "${newName}" already exists for this character`,
        );
      }
      throw error;
    }
    this.profiles.copy(sourceStateId, id, newProjectId);
    this.links.copy(sourceStateId, id, newProjectId);
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in character-state-repository.ts',
    );
  }
  update(id: string, projectId: string, input: UpdateCharacterStateInput): CharacterState {
    const existing = this.findByIdAndProject(id, projectId);
    if (!existing) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_STATE_NOT_FOUND,
        `State not found: ${id}`,
      );
    }
    const profilePatch =
      input.profileFields === undefined ? null : normalizeProfilePatch(input.profileFields);
    const linkPatch =
      input.actionLinks === undefined ? null : normalizeActionLinkPatch(input.actionLinks);
    const extrasChange =
      (profilePatch !== null && Object.keys(profilePatch).length > 0) ||
      (linkPatch !== null && (linkPatch.add.length > 0 || linkPatch.remove.length > 0));
    const writeExtras = (): void => {
      if (profilePatch !== null) this.profiles.update(projectId, id, profilePatch);
      if (linkPatch !== null) this.links.apply(projectId, id, linkPatch);
    };
    const sets: string[] = [];
    const params: unknown[] = [];
    const fields: Array<[string, string | null | undefined]> = [
      ['name', input.name],
      ['age_label', input.ageLabel],
      ['aliases_override', input.aliasesOverride],
      ['birth_date_override', input.birthDateOverride],
      ['birthplace_override', input.birthplaceOverride],
      ['core_biography_override', input.coreBiographyOverride],
      ['core_personality_override', input.corePersonalityOverride],
      ['base_speech_style_override', input.baseSpeechStyleOverride],
      ['base_behavior_habits_override', input.baseBehaviorHabitsOverride],
      ['background_story_override', input.backgroundStoryOverride],
      ['general_notes_override', input.generalNotesOverride],
      ['base_relationship_notes_override', input.baseRelationshipNotesOverride],
      ['base_voice_reference_override', input.baseVoiceReferenceOverride],
      ['visual_metadata', input.visualMetadata],
      ['metadata', input.metadata],
    ];
    for (const [col, val] of fields) {
      if (val !== undefined) {
        sets.push(`${col} = ?`);
        params.push(val);
      }
    }
    if (sets.length === 0) {
      if (!extrasChange) return existing;
      this.db.transaction(() => {
        writeExtras();
        this.db
          .prepare(`UPDATE ${this.tableName} SET updated_at = ? WHERE id = ? AND project_id = ?`)
          .run(nowIso(), id, projectId);
      })();
      return assertDefined(
        this.findByIdAndProject(id, projectId),
        'Expected defined value (this.findByIdAndProject(id, projectId)) in character-state-repository.ts',
      );
    }
    sets.push('updated_at = ?');
    params.push(nowIso());
    params.push(id);
    params.push(projectId);
    try {
      this.db.transaction(() => {
        this.db
          .prepare(
            `UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ? AND project_id = ?`,
          )
          .run(...params);
        writeExtras();
      })();
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('UNIQUE constraint failed')) {
        throw new HairuiboError(
          CHARACTER_ERROR_CODES.CHARACTER_STATE_NAME_CONFLICT,
          `State name already exists for this character`,
        );
      }
      throw error;
    }
    return assertDefined(
      this.findByIdAndProject(id, projectId),
      'Expected defined value (this.findByIdAndProject(id, projectId)) in character-state-repository.ts',
    );
  }
  deleteById(id: string, projectId: string): boolean {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE id = ? AND project_id = ?`)
      .run(id, projectId);
    return result.changes > 0;
  }
}
