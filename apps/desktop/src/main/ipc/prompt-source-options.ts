import type { PromptSourceOptions, PromptSourceOptionsRequest } from '@hairuibo/ipc-contracts';
import { StoryService } from '@hairuibo/story-engine';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { CharacterService } from '@hairuibo/character-core';
import { LocationService } from '@hairuibo/database';
import { getGlobalDatabase, getSharedProjectSession } from './project-session-access';
import { PromptSessionGuard } from './prompt-session-guard';

type Option = { id: string; label: string };

/**
 * The user's own library items the brief can reference with `@` (app database). Only items the prompt fact readers
 * can resolve are offered: an expression needs its library entry.
 */
function readLibraryOptions(
  globalDb: Awaited<ReturnType<typeof getGlobalDatabase>>,
  limit: number,
): Pick<PromptSourceOptions, 'expressions' | 'actionSequences' | 'dialogueCases' | 'idioms'> {
  const rows = (sql: string): Option[] => {
    try {
      return globalDb.prepare(sql).all(limit) as Option[];
    } catch {
      return [];
    }
  };
  return {
    expressions: rows(
      'SELECT id, name AS label FROM t_expression WHERE deleted_at IS NULL AND entry_id IS NOT NULL ORDER BY sort_order, name LIMIT ?',
    ),
    actionSequences: rows(
      `SELECT s.id AS id, coalesce(e.name, a.name, s.description, '动作序列') AS label FROM t_action_sequence s
         JOIN t_action a ON a.id = s.action_id AND a.deleted_at IS NULL
         LEFT JOIN t_database_entry e ON e.id = a.entry_id AND e.deleted_at IS NULL
        WHERE s.deleted_at IS NULL ORDER BY label LIMIT ?`,
    ),
    dialogueCases: rows(
      'SELECT id, name AS label FROM t_dialogue_case WHERE deleted_at IS NULL ORDER BY sort_order, name LIMIT ?',
    ),
    idioms: rows(
      "SELECT id, name AS label FROM t_database_entry WHERE deleted_at IS NULL AND entry_type = 'IDIOM' ORDER BY sort_order, name LIMIT ?",
    ),
  };
}

/** Bounded names/IDs for selection; the UI never supplies replacement facts. */
export async function readPromptSourceOptions(
  request: PromptSourceOptionsRequest,
): Promise<PromptSourceOptions> {
  const session = getSharedProjectSession();
  const guard = new PromptSessionGuard(() => session.getCurrentContext());
  const token = guard.begin(request, false);
  const library = readLibraryOptions(await getGlobalDatabase(), 100);
  guard.check(token);
  const db = session.getDb(),
    owner = request.projectId,
    limit = 100;
  const story = new StoryService(db),
    characters = new CharacterService(db);
  const stories = story.listStories(owner).records.slice(0, limit);
  const storyCategoryById = new Map<string, 'MOVIE' | 'SHORT_DRAMA'>();
  try {
    const linkRows = db
      .prepare('SELECT story_id AS storyId, category FROM t_work_link WHERE project_id = ?')
      .all(owner) as { storyId: string; category: string }[];
    for (const row of linkRows) {
      if (row.category === 'MOVIE' || row.category === 'SHORT_DRAMA') {
        storyCategoryById.set(row.storyId, row.category);
      }
    }
  } catch {
    /* Optional work link table may be omitted in minimal test databases. */
  }
  const scenes: PromptSourceOptions['scenes'] = [];
  if (request.storyId) {
    story.getStory(request.storyId, owner);
    const sceneRows = db
      .prepare(
        `SELECT sc.id AS id, sc.title AS title
         FROM t_story_scene sc
         INNER JOIN t_story_sequence sq ON sq.id = sc.sequence_id AND sq.deleted_at IS NULL
         INNER JOIN t_story_act a ON a.id = sq.act_id AND a.deleted_at IS NULL
         WHERE a.story_id = ? AND sc.project_id = ? AND sc.deleted_at IS NULL
         ORDER BY a.sort_order ASC, a.created_at ASC, sq.sort_order ASC, sq.created_at ASC, sc.sort_order ASC, sc.created_at ASC
         LIMIT ?`,
      )
      .all(request.storyId, owner, limit) as { id: string; title: string | null }[];
    for (const scene of sceneRows) {
      scenes.push({ id: scene.id, label: scene.title ?? '未命名场景' });
    }
  }
  const characterList = characters.listCharacters(owner).slice(0, limit);
  const statesByCharacter = new Map<string, Option[]>();
  const stateRows = db
    .prepare(
      `SELECT id, character_id AS characterId, name
       FROM t_character_state
       WHERE project_id = ?
       ORDER BY name ASC`,
    )
    .all(owner) as { id: string; characterId: string; name: string }[];
  for (const st of stateRows) {
    let list = statesByCharacter.get(st.characterId);
    if (!list) {
      list = [];
      statesByCharacter.set(st.characterId, list);
    }
    list.push({ id: st.id, label: st.name });
  }
  const assetRows = db
    .prepare(
      `SELECT id, name AS label, mime_type AS mimeType, type, current_version_id AS versionId
       FROM t_asset
       WHERE project_id = ? AND deleted_at IS NULL AND lifecycle_state = 'ACTIVE'
       ORDER BY updated_at DESC
       LIMIT ?`,
    )
    .all(owner, limit) as PromptSourceOptions['assets'][number][];
  type AssetCategory = NonNullable<PromptSourceOptions['assets'][number]['category']>;
  const categoryByAssetId = new Map<
    string,
    { category: AssetCategory; categoryLabel: string }
  >();
  const CATEGORY_PRIORITY: Readonly<Record<AssetCategory, number>> = {
    CHARACTER: 5,
    SCENE: 4,
    PROP: 3,
    COSTUME: 2,
    PROJECT: 1,
  };
  try {
    const refRows = db
      .prepare(
        `SELECT r.asset_id AS assetId, r.domain_type AS domainType, r.target_type AS targetType, w.library_key AS libraryKey
         FROM t_asset_reference r
         LEFT JOIN t_work_entry w ON r.target_type = 'WORK_ENTRY' AND w.id = r.target_id
         WHERE r.project_id = ?`,
      )
      .all(owner) as {
      assetId: string;
      domainType: string | null;
      targetType: string | null;
      libraryKey: string | null;
    }[];
    for (const ref of refRows) {
      let mapped: { category: AssetCategory; categoryLabel: string } | null = null;
      if (
        ref.targetType === 'CHARACTER' ||
        ref.targetType === 'CHARACTER_STATE' ||
        ref.domainType === 'CHARACTER'
      ) {
        mapped = { category: 'CHARACTER', categoryLabel: '角色' };
      } else if (
        ref.libraryKey === 'SCENE' ||
        ref.targetType === 'LOCATION' ||
        ref.domainType === 'LOCATION'
      ) {
        mapped = { category: 'SCENE', categoryLabel: '场景' };
      } else if (ref.libraryKey === 'PROP') {
        mapped = { category: 'PROP', categoryLabel: '道具' };
      } else if (ref.libraryKey === 'COSTUME') {
        mapped = { category: 'COSTUME', categoryLabel: '服装' };
      }
      if (!mapped) continue;
      const existing = categoryByAssetId.get(ref.assetId);
      if (!existing || CATEGORY_PRIORITY[mapped.category] > CATEGORY_PRIORITY[existing.category]) {
        categoryByAssetId.set(ref.assetId, mapped);
      }
    }
  } catch {
    /* Optional category metadata falls back to 项目素材 when reference tables are absent. */
  }
  let workEntries: NonNullable<PromptSourceOptions['workEntries']>;
  try {
    const sql = request.storyId
      ? `SELECT id, name AS label, library_key AS libraryKey
         FROM t_work_entry
         WHERE project_id = ? AND (work_id = ? OR work_id IS NULL)
           AND library_key IN ('SCENE', 'PROP', 'COSTUME')
         ORDER BY updated_at DESC, name ASC
         LIMIT ?`
      : `SELECT id, name AS label, library_key AS libraryKey
         FROM t_work_entry
         WHERE project_id = ?
           AND library_key IN ('SCENE', 'PROP', 'COSTUME')
         ORDER BY updated_at DESC, name ASC
         LIMIT ?`;
    const rows = (
      request.storyId
        ? db.prepare(sql).all(owner, request.storyId, limit)
        : db.prepare(sql).all(owner, limit)
    ) as NonNullable<PromptSourceOptions['workEntries']>;
    workEntries = rows.filter(
      (row) => typeof row.label === 'string' && row.label.trim().length > 0,
    );
  } catch {
    workEntries = [];
  }
  const result = {
    stories: stories.map((item) => {
      const category = storyCategoryById.get(item.id);
      return {
        id: item.id,
        label: item.title,
        ...(category ? { category } : {}),
      };
    }),
    scenes,
    scripts: new ScriptService(db)
      .listDocumentsByProject(owner)
      .slice(0, limit)
      .map((item) => ({ id: item.id, label: item.title })),
    characters: characterList.map((item) => ({
      id: item.id,
      label: item.name,
      states: statesByCharacter.get(item.id) ?? [],
    })),
    locations: new LocationService(db)
      .listLocations(owner, { limit, offset: 0 })
      .records.map((item) => ({ id: item.id, label: item.name })),
    assets: assetRows.map((item) => {
      const cat = categoryByAssetId.get(item.id) ?? {
        category: 'PROJECT' as const,
        categoryLabel: '项目素材',
      };
      return {
        id: item.id,
        label: item.label,
        mimeType: item.mimeType,
        type: item.type,
        versionId: item.versionId ?? null,
        category: cat.category,
        categoryLabel: cat.categoryLabel,
      };
    }),
    workEntries,
    ...library,
    limit,
  };
  guard.check(token);
  return result;
}
