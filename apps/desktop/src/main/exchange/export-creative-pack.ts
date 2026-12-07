import { randomUUID } from 'node:crypto';
import { renameSync, rmSync, writeFileSync } from 'node:fs';
import AdmZip from 'adm-zip';
import type Database from 'better-sqlite3';
import { CharacterRelationService, CharacterService } from '@hairuibo/character-core';
import type { ReferenceFormatTrack, ReferenceTable } from '@hairuibo/ipc-contracts';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { ScriptService } from '@hairuibo/screenplay-engine';
import {
  characterProfileTierFromMetadata,
  characterTagMetaFromMetadata,
  collectCharacterBehaviors,
  inferCharacterProfileTier,
  readCharacterIpOrigin,
  EXCHANGE_PROTOCOL,
  EXCHANGE_SOP_VERSION,
  type BreakpointCursor,
  exchangeRequestManifestSchema,
  type ExchangeFormatTrack,
  type ExchangeRequestManifest,
  type ExchangeTask,
} from '@hairuibo/shared-types';
import {
  StoryCastService,
  StoryProfileService,
  StoryService,
  WritingNoteService,
  WritingWorldService,
  type NoteView,
} from '@hairuibo/story-engine';
import { decodeWorldSection, WORLD_BIBLE_PREFIX, WORLD_SECTIONS } from '../../shared/world-bible';
import type { ExchangeResumeContext } from '../../shared/gemini-exchange';
import { safeSceneLooks } from '../agent/character-context';
import { briefPhrases, findBriefHits } from '../reference-library/brief-retrieval';
import type { ReferenceLibrary } from '../reference-library/reference-library';
import { addPortableProtocol } from './portable-protocol';
import { initialBreakpointCursor, readSopAssetPlans } from './sop-evidence';
import { CREATIVE_CORE_VERSION, CREATIVE_KNOWLEDGE_VERSION, CREATIVE_PACK_VERSION, type CreativeStageId } from '../../shared/creative-flow';
import { creativeKnowledge, portableCreativeSkill } from './creative-knowledge';
import { creativeEntityRevisions, summarizeCreativeFiles } from './creative-pack-contract';

export const EXCHANGE_REQUEST_MAX_BYTES = 512 * 1024;
const EXCHANGE_RESUME_MAX_BYTES = 8 * 1024 * 1024;

function noteData(note: NoteView) {
  return {
    id: note.id,
    title: note.title,
    body: note.body,
    anchorType: note.anchorType,
    anchorId: note.anchorId,
    updatedAt: note.updatedAt,
  };
}

function noteGroup(notes: readonly NoteView[], prefix: string) {
  return notes.filter((note) => note.title?.startsWith(prefix)).map(noteData);
}

function sceneDetails(metadata: string | null) {
  try {
    const scene = JSON.parse(metadata ?? '{}') as {
      geminiSceneCode?: unknown;
      intExt?: unknown;
      spatialAnchor?: { sceneDbId?: unknown; north?: unknown; south?: unknown; east?: unknown; west?: unknown };
    };
    const anchor = scene.spatialAnchor;
    return {
      sceneCode: typeof scene.geminiSceneCode === 'string' ? scene.geminiSceneCode : null,
      intExt: ['内', '外', '内外'].includes(String(scene.intExt)) ? String(scene.intExt) : null,
      spatialAnchor: anchor ? {
        sceneDbId: typeof anchor.sceneDbId === 'number' ? anchor.sceneDbId : null,
        north: typeof anchor.north === 'string' ? anchor.north : null,
        south: typeof anchor.south === 'string' ? anchor.south : null,
        east: typeof anchor.east === 'string' ? anchor.east : null,
        west: typeof anchor.west === 'string' ? anchor.west : null,
      } : null,
    };
  } catch {
    return { sceneCode: null, intExt: null, spatialAnchor: null };
  }
}

export function readExchangeLookDetails(metadata: string | null) {
  try {
    const { geminiExchangeLook: look } = JSON.parse(metadata ?? '{}') as {
      geminiExchangeLook?: {
        lookKey?: unknown;
        costumeDbId?: unknown;
        visualPromptZh?: unknown;
        continuityState?: { dayIndex?: unknown; weatherState?: unknown; damageState?: unknown; injuryState?: unknown };
        boundSceneRefs?: unknown;
      };
    };
    if (!look || typeof look.lookKey !== 'string') return null;
    const continuity = look.continuityState;
    return {
      lookKey: look.lookKey,
      costumeDbId: typeof look.costumeDbId === 'number' ? look.costumeDbId : null,
      visualPromptZh: typeof look.visualPromptZh === 'string' ? look.visualPromptZh : null,
      continuityState: continuity ? {
        dayIndex: typeof continuity.dayIndex === 'number' ? continuity.dayIndex : null,
        weatherState: typeof continuity.weatherState === 'string' ? continuity.weatherState : null,
        damageState: typeof continuity.damageState === 'string' ? continuity.damageState : null,
        injuryState: typeof continuity.injuryState === 'string' ? continuity.injuryState : null,
      } : null,
      boundSceneRefs: Array.isArray(look.boundSceneRefs)
        ? look.boundSceneRefs.filter((id: unknown): id is string => typeof id === 'string') : [],
    };
  } catch {
    return null;
  }
}

function readCast(db: Database.Database, projectId: string, storyId: string, collectionId: string | null) {
  const service = new CharacterService(db);
  const cast = new Map(new StoryCastService(db).list(projectId, storyId).map((member) => [member.characterId, member]));
  const ids = new Set(cast.keys());
  if (collectionId) {
    for (const character of service.listCharacters(projectId, { collectionId })) ids.add(character.id);
  }
  const relations = new CharacterRelationService(db).listForProject(projectId)
    .filter((relation) => ids.has(relation.fromCharacterId) && ids.has(relation.toCharacterId));
  return Array.from(ids).sort().map((characterId) => {
    const character = service.getCharacter(projectId, characterId);
    const profile = service.getEffectiveProfile(projectId, characterId);
    const states = service.listStates(projectId, characterId);
    const defaultState = states.find(({ id }) => id === character.defaultStateId);
    const ipOrigin = readCharacterIpOrigin(defaultState?.metadata);
    const tagMeta = characterTagMetaFromMetadata(defaultState?.metadata);
    const profileTier =
      characterProfileTierFromMetadata(defaultState?.metadata) ??
      inferCharacterProfileTier({ roleLabel: character.roleLabel });
    let behaviors: ReturnType<typeof collectCharacterBehaviors> = [];
    try {
      behaviors = collectCharacterBehaviors(states, character.defaultStateId);
    } catch {
      // Some older states have invalid behavior metadata, which the user can repair in the editor.
    }
    return {
      characterId,
      defaultStateId: character.defaultStateId,
      stage: 'formal_archive' as const,
      name: character.name,
      ...(ipOrigin ? { ipOrigin } : {}),
      aliases: profile.aliases,
      identity: profile.profileFields?.['identity'] ?? character.identity ?? null,
      role: character.roleLabel,
      profileTier,
      group: tagMeta?.group ?? null,
      traits: tagMeta?.traits ?? [],
      age: profile.ageLabel,
      biography: profile.coreBiography,
      background: profile.backgroundStory,
      positioning: cast.get(characterId)?.positioning ?? null,
      goal: cast.get(characterId)?.goal ?? null,
      personality: profile.corePersonality,
      speechStyle: profile.baseSpeechStyle,
      behaviorHabits: profile.baseBehaviorHabits,
      appearanceNotes: profile.appearanceNotes ?? null,
      profileFields: profile.profileFields,
      updatedAt: character.updatedAt,
      characterBehaviors: behaviors,
      sceneLooks: states.map((state) => ({
        stateId: state.id,
        label: state.name,
        age: state.ageLabel,
        profileFields: state.profileFields,
        boundScriptScenes: safeSceneLooks(state.metadata),
        wardrobe: readExchangeLookDetails(state.metadata),
        updatedAt: state.updatedAt,
      })),
      relationships: relations.filter((relation) => relation.fromCharacterId === characterId)
        .map((relation) => ({ targetCharacterId: relation.toCharacterId, relation: relation.label })),
    };
  });
}

function makeSnapshot(
  db: Database.Database, projectId: string, storyId: string, formatTrack: ExchangeFormatTrack,
  collectionId: string | null,
) {
  const { story, acts } = new StoryService(db).getStorySnapshot(storyId, projectId);
  const profiles = new StoryProfileService(db);
  const profile = profiles.getStoryProfile(projectId, storyId);
  const notes = new WritingNoteService(db).list(projectId, storyId);
  const world = new WritingWorldService(db).list(projectId, storyId, { includeSuperseded: true });
  const scripts = new ScriptService(db);
  const maps = db.prepare(
    'SELECT m.id, m.name, m.description, m.updated_at AS updatedAt FROM t_world_map_work_link l '
    + 'JOIN t_world_map m ON m.id = l.world_map_id AND m.project_id = l.project_id '
    + 'WHERE l.project_id = ? AND l.work_id = ? AND m.deleted_at IS NULL ORDER BY m.id',
  ).all(projectId, storyId) as { id: string; name: string; description: string | null; updatedAt: string }[];
  const outline = acts.map(({ act, sequences }, index) => ({
    actId: act.id,
    ...(formatTrack === 'SHORT_DRAMA' ? { episodeId: act.id, episodeNumber: index + 1 } : {}),
    title: act.title,
    summary: act.summary,
    updatedAt: act.updatedAt,
    sequences: sequences.map(({ sequence, scenes }) => ({
      sequenceId: sequence.id,
      title: sequence.title,
      summary: sequence.summary,
      updatedAt: sequence.updatedAt,
      scenes: scenes.map(({ scene, beats, characterRefs }) => {
        const beatTitles = new Map(profiles.listBeatTitles(projectId, scene.id).map((row) => [row.beatId, row.title]));
        return {
          sceneId: scene.id,
          title: scene.title,
          location: scene.location,
          timeOfDay: scene.timeOfDay,
          summary: scene.summary,
          purpose: profiles.getScenePurpose(projectId, scene.id).purpose,
          updatedAt: scene.updatedAt,
          characterIds: characterRefs.map((ref) => ref.characterId),
          beats: beats.map((beat) => ({
            beatId: beat.id,
            title: beatTitles.get(beat.id) ?? null,
            type: beat.beatType,
            content: beat.content,
          })),
        };
      }),
    })),
  }));
  return {
    projectId,
    storyId,
    formatTrack,
    brief: {
      title: story.title,
      logline: story.logline,
      synopsis: story.synopsis,
      genre: story.genre,
      tone: story.tone,
      coreTheme: profile.theme,
      coreConflict: profile.coreConflict,
      targetAudience: profile.targetAudience,
      targetDurationMinutes: profile.targetDurationMinutes,
      targetEpisodeCount: profile.targetEpisodeCount,
      pending: noteGroup(notes, '立项待定事项：'),
    },
    worldBible: {
      sections: WORLD_SECTIONS.map((section) => {
        const entry = world.find((item) => item.subtype === WORLD_BIBLE_PREFIX + section.id && item.status !== 'SUPERSEDED');
        let fields: Readonly<Record<string, string>> = {};
        try {
          if (entry) fields = decodeWorldSection(entry.body, section).fields;
        } catch {
          // Preserve readable legacy text as the fallback body.
        }
        return {
          sectionId: section.id, title: section.title, entryId: entry?.id ?? null,
          status: entry?.status ?? null, fields, body: entry?.body ?? null,
        };
      }),
      entries: world.map(({ id, kind, title, body, subtype, status, links, updatedAt }) => (
        { id, kind, title, body, subtype, status, links, updatedAt }
      )),
    },
    map: { links: maps, proposals: noteGroup(notes, '空间地图草案：') },
    characters: {
      formal: readCast(db, projectId, storyId, collectionId),
      drafts: noteGroup(notes, '人物设定：'),
    },
    outline: { acts: outline, phaseSummaries: noteGroup(notes, '阶段大纲：') },
    screenplay: {
      requirements: [...noteGroup(notes, '场景需求：'), ...noteGroup(notes, '道具需求：')],
      documents: scripts.listDocumentsByStory(projectId, storyId).filter((item) => item.status === 'ACTIVE')
        .map((item) => {
          return {
            documentId: item.id,
            title: item.title,
            type: item.documentType,
            updatedAt: item.updatedAt,
            blocks: scripts.getDocumentFull(item.id, projectId).blocks.map((block) => ({
              blockId: block.id,
              sceneId: block.sceneId,
              index: block.index,
              type: block.type,
              text: block.text,
              updatedAt: block.updatedAt,
            })),
          };
        }),
    },
    stagedPrompts: noteGroup(notes, '待确认分段与导演提示词草稿：'),
    assetPlans: readSopAssetPlans(db, projectId, storyId),
    sopContext: {
      scenes: acts.flatMap(({ sequences }) => sequences.flatMap(({ scenes }) => scenes.map(({ scene }) => ({
        sceneId: scene.id, locationId: scene.locationId, ...sceneDetails(scene.metadata),
      })))),
      wardrobeRequirements: noteGroup(notes, '服装绑定：'),
      productionContinuity: noteGroup(notes, '剧本连续性检查：'),
      referenceCitations: noteGroup(notes, '资料引用：'),
    },
  };
}

export type ExchangeSnapshot = ReturnType<typeof makeSnapshot>;

export function readExchangeSnapshot(db: Database.Database, projectId: string, storyId: string): {
  title: string; formatTrack: ExchangeFormatTrack; snapshot: ExchangeSnapshot;
} {
  return db.transaction(() => {
    const work = new WorkLinkService(db).get(projectId, storyId);
    if (work.category !== 'MOVIE' && work.category !== 'SHORT_DRAMA')
      throw new Error('导出创作包前，请先为作品选择电影或短剧类别。');
    return {
      title: work.title,
      formatTrack: work.category,
      snapshot: makeSnapshot(db, projectId, storyId, work.category, work.collectionId),
    };
  })();
}

function scopedBlocks(blocks: ExchangeSnapshot['screenplay']['documents'][number]['blocks'], relevant: Set<string>) {
  let headingScene: string | null = null;
  return blocks.filter((block) => {
    if (block.type === 'SCENE_HEADING') headingScene = block.sceneId;
    const scene = block.sceneId ?? headingScene;
    return scene !== null && relevant.has(scene);
  });
}

function transferableSnapshot(snapshot: ExchangeSnapshot, manifest: ExchangeRequestManifest) {
  const scope = manifest.task.targetScope;
  const { acts } = snapshot.outline;
  const ordered = acts.flatMap((act) => act.sequences.flatMap((sequence) => sequence.scenes.map((scene) => ({
    sceneId: scene.sceneId,
    actId: act.actId,
    episodeNumber: act.episodeNumber,
  }))));
  if (scope.sceneIds.some((id) => !ordered.some((scene) => scene.sceneId === id)) ||
      scope.actIds.some((id) => !acts.some((act) => act.actId === id)) ||
      scope.characterIds.some((id) => !snapshot.characters.formal.some((c) => c.characterId === id)))
    throw new Error('创作范围含有不属于当前作品的场次、幕或角色。');
  if (scope.episodeNumbers.length > 0 && snapshot.formatTrack !== 'SHORT_DRAMA')
    throw new Error('电影作品请选择幕或场次。');
  const requestedEpisodes = new Set(scope.episodeNumbers);
  const requestedScenes = new Set(scope.sceneIds);
  const requestedActs = new Set(scope.actIds);
  const hasScope = requestedScenes.size > 0 || requestedActs.size > 0 || requestedEpisodes.size > 0;
  if (!hasScope) return { ...snapshot, screenplay: { ...snapshot.screenplay, contextScope: { targetSceneIds: [], adjacentSceneIds: [] } } };

  const targets = new Set<string>();
  const adjacent = new Set<string>();
  ordered.forEach((scene, index) => {
    // Explicitly selected scenes narrow the export even if the same request also mentions acts or episodes.
    const selected = requestedScenes.size > 0 ? requestedScenes.has(scene.sceneId) :
      requestedActs.has(scene.actId) || (scene.episodeNumber !== undefined && requestedEpisodes.has(scene.episodeNumber));
    if (!selected) return;
    targets.add(scene.sceneId);
    for (const neighbor of [ordered[index - 1], ordered[index + 1]]) {
      if (neighbor) adjacent.add(neighbor.sceneId);
    }
  });
  for (const id of targets) adjacent.delete(id);
  const relevant = new Set([...targets, ...adjacent]);
  return {
    ...snapshot,
    screenplay: {
      contextScope: { targetSceneIds: [...targets], adjacentSceneIds: [...adjacent] },
      requirements: snapshot.screenplay.requirements.filter((note) => note.anchorId && relevant.has(note.anchorId)),
      documents: snapshot.screenplay.documents.map((doc) => ({ ...doc, blocks: scopedBlocks(doc.blocks, relevant) })),
    },
  };
}

export function scopeCreativeSnapshot(snapshot: ExchangeSnapshot, manifest: ExchangeRequestManifest) {
  const scoped = transferableSnapshot(snapshot, manifest);
  const scope = manifest.task.targetScope;
  const sceneIds = new Set(scoped.screenplay.contextScope.targetSceneIds);
  const unitFilter = scope.actIds.length > 0 || scope.episodeNumbers.length > 0 || scope.sceneIds.length > 0;
  const byScene = (id: string) => !unitFilter || sceneIds.has(id);
  const acts = scoped.outline.acts.map((act) => ({
    ...act,
    sequences: act.sequences.map((sequence) => ({
      ...sequence,
      scenes: sequence.scenes.filter((scene) => byScene(scene.sceneId)),
    })).filter((sequence) => !unitFilter || sequence.scenes.length),
  })).filter((act) => !unitFilter || act.sequences.length || scope.actIds.includes(act.actId) ||
    (act.episodeNumber !== undefined && scope.episodeNumbers.includes(act.episodeNumber)));
  const characterIds = new Set(scope.characterIds.length ? scope.characterIds :
    acts.flatMap((act) => act.sequences.flatMap((sequence) => sequence.scenes.flatMap((scene) => scene.characterIds))));
  const keepAllCharacters = unitFilter && characterIds.size === 0;
  const limited = unitFilter || scope.characterIds.length > 0;
  return {
    ...scoped,
    ...(limited ? {
      outline: { acts, phaseSummaries: [] },
      characters: {
        formal: keepAllCharacters
          ? scoped.characters.formal
          : scoped.characters.formal.filter((c) => characterIds.has(c.characterId)),
        drafts: [],
      },
      ...(unitFilter ? {
        screenplay: {
          contextScope: { targetSceneIds: [...sceneIds], adjacentSceneIds: [] },
          requirements: scoped.screenplay.requirements.filter((note) => note.anchorId && sceneIds.has(note.anchorId)),
          documents: scoped.screenplay.documents.map((document) => ({
            ...document, blocks: scopedBlocks(document.blocks, sceneIds),
          })).filter((document) => document.blocks.length > 0),
        },
        assetPlans: scoped.assetPlans.filter((asset) => asset.sceneIds.some((id) => sceneIds.has(id))),
        stagedPrompts: scoped.stagedPrompts.filter((note) => note.anchorId && sceneIds.has(note.anchorId)),
        sopContext: {
          scenes: scoped.sopContext.scenes.filter((scene) => sceneIds.has(scene.sceneId)),
          wardrobeRequirements: [], productionContinuity: [], referenceCitations: [],
        },
      } : {}),
      worldBible: { sections: scoped.worldBible.sections, entries: [] },
    } : {}),
    assetFiles: [],
  };
}

const stagesForTask: Record<ExchangeTask['taskType'], readonly CreativeStageId[]> = {
  work_brief: ['C01', 'C02', 'C03', 'C07'],
  outline_and_scenes: ['C07', 'C08', 'C11'],
  screenplay_scenes: ['C09', 'C10', 'C11', 'C12', 'C13'],
  characters_and_wardrobe: ['C04', 'C09', 'C15'],
  world_bible_and_map: ['C05', 'C10'],
  segments_and_prompts: ['C14', 'C15', 'C16', 'C17'],
  full_pipeline: ['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09', 'C10',
    'C11', 'C12', 'C13', 'C14', 'C15', 'C16', 'C17', 'C18'],
};

export interface CreativeExportOptions {
  readonly materials?: readonly { readonly name: string; readonly bytes: Buffer }[];
}

const columns = {
  scenes: ['name_zh', 'distinct_location_zh', 'location_tag', 'cat_secondary', 'overhead_layout_anchor',
    'lighting_notes', 'lighting', 'prompt_zh', 'spatial_anchor_prompt_zh', 'foolproof_prompt_zh'],
  costumes: ['name_zh', 'cat_secondary', 'cat_tertiary', 'prompt_zh', 'foolproof_prompt_zh',
    'incremental_state_prompt_en', 'description'],
  actions: ['name_zh', 'action_name', 'cat_secondary', 'subcategory', 'video_atomic_prompt_zh', 'prompt'],
  expression_instances: ['name_zh', 'au_recipe', 'description_zh', 'observable_prompt_zh'],
  expression_dynamics: ['name_zh', 'phases', 'film_reference', 'description_zh', 'observable_arc_zh'],
  shots: ['name_zh', 'shot_size', 'movement_type', 'camera_movement', 'lighting_ratio', 'focal_length',
    'prompt_zh', 'foolproof_prompt_zh', 'prompt'],
  visual_styles: ['name_zh', 'style_name', 'movement_type', 'lighting_ratio', 'prompt_zh',
    'foolproof_prompt_zh', 'prompt', 'definition'],
  slang: ['term', 'cat_secondary', 'meaning', 'context', 'example', 'era', 'foolproof_prompt_zh'],
} as const satisfies Partial<Record<ReferenceTable, readonly string[]>>;

const actionBreakdown = ['action_id', 'start_pose', 'end_pose', 'phase_setup', 'phase_power',
  'phase_trajectory', 'phase_impact', 'phase_recovery', 'prompt_full', 'breakdown_source', 'breakdown_source_url'];
const douyinRuleFields = ['rule_code', 'module_phase', 'channel_scope', 'rule_title', 'official_requirement',
  'wrong_example_bad', 'right_example_good', 'hard_regex_or_format_check', 'rejection_or_ban_level', 'source_doc', 'source_url'];
const referenceProvenance = ['source', 'source_url', 'license', 'format_track'];

type ReferenceSliceRow = { id: number } & Record<string, unknown>;
export interface ReferenceSlice {
  readonly version: string;
  readonly formatTrack: ReferenceFormatTrack;
  readonly entries: Readonly<Record<string, readonly ReferenceSliceRow[]>>;
}

function nonEmpty(row: ReferenceSliceRow, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return null;
}

function phaseDetails(data: string | null) {
  if (data === null) return null;
  try {
    const phases = JSON.parse(data) as unknown;
    if (!Array.isArray(phases)) return null;
    return phases.filter((phase) => phase && typeof phase === 'object').map((phase) =>
      Object.fromEntries(Object.entries(phase).filter(([key, value]) => (typeof value === 'string' || typeof value === 'number') && [
        'order', 'phase', 'stage', 'label', 'phase_label', 'name', 'hold',
        'duration', 'duration_sec', 'intensity', 'description', 'description_zh', 'visual_action_zh',
      ].includes(key)).concat(
        Array.isArray(phase.au_recipe) ? [['au_recipe', phase.au_recipe.flatMap((recipe: unknown) => {
          if (typeof recipe !== 'object' || recipe === null || !('au' in recipe) || typeof recipe.au !== 'string') return [];
          return [{ au: recipe.au, intensity: 'intensity' in recipe && typeof recipe.intensity === 'string' ? recipe.intensity : '' }];
        })]] : [],
      )),
    );
  } catch {
    return null;
  }
}

function transferableReferenceRow(table: keyof typeof columns, row: ReferenceSliceRow): ReferenceSliceRow {
  const provenance = {
    source: nonEmpty(row, 'source'),
    source_url: nonEmpty(row, 'source_url'),
    license: nonEmpty(row, 'license'),
    format_track: nonEmpty(row, 'format_track') ?? 'universal',
  };
  const base = { id: row.id, ...provenance };
  const category = nonEmpty(row, 'cat_secondary', 'subcategory');
  const prompt = nonEmpty(row, 'prompt_zh', 'foolproof_prompt_zh', 'prompt');
  switch (table) {
    case 'scenes':
      return { ...base, name_zh: nonEmpty(row, 'name_zh', 'distinct_location_zh', 'location_tag'),
        cat_secondary: category, overhead_layout_anchor: nonEmpty(row, 'overhead_layout_anchor'),
        lighting_notes: nonEmpty(row, 'lighting_notes', 'lighting'),
        prompt_zh: nonEmpty(row, 'prompt_zh', 'foolproof_prompt_zh', 'spatial_anchor_prompt_zh') };
    case 'costumes':
      return { ...base, name_zh: nonEmpty(row, 'name_zh'), cat_secondary: category,
        cat_tertiary: nonEmpty(row, 'cat_tertiary'), prompt_zh: prompt,
        incremental_state_prompt_en: nonEmpty(row, 'incremental_state_prompt_en') };
    case 'actions':
      return { ...base, name_zh: nonEmpty(row, 'name_zh', 'action_name'), cat_secondary: category,
        video_atomic_prompt_zh: nonEmpty(row, 'video_atomic_prompt_zh', 'prompt') };
    case 'expression_instances':
    case 'expression_dynamics':
      return { ...base, name_zh: nonEmpty(row, 'name_zh'), au_recipe: nonEmpty(row, 'au_recipe'),
        phases: phaseDetails(nonEmpty(row, 'phases')), film_reference: nonEmpty(row, 'film_reference'),
        description_zh: nonEmpty(row, 'description_zh', 'observable_arc_zh', 'observable_prompt_zh') };
    case 'shots':
    case 'visual_styles':
      return { ...base, name_zh: nonEmpty(row, 'name_zh', 'shot_size', 'style_name'),
        movement_type: nonEmpty(row, 'movement_type', 'camera_movement'),
        lighting_ratio: nonEmpty(row, 'lighting_ratio'), prompt_zh: prompt };
    case 'slang':
      return { ...base, term: nonEmpty(row, 'term'), cat_secondary: category, meaning: nonEmpty(row, 'meaning'),
        context: nonEmpty(row, 'context'), example: nonEmpty(row, 'example'),
        era: nonEmpty(row, 'era'), prompt_zh: prompt };
  }
}

/** Recall existing index matches and serialize only the protocol's text fields. */
export function exchangeReferenceSlice(
  library: ReferenceLibrary | null, manifest: ExchangeRequestManifest, snapshot: ExchangeSnapshot,
): ReferenceSlice | undefined {
  if (!library) return undefined;
  const track = snapshot.formatTrack === 'SHORT_DRAMA' ? 'short_drama' : 'cinema';
  const era = snapshot.worldBible.sections.find((section) => section.sectionId === 'time-place');
  const terms = [
    manifest.task.userPrompt.slice(0, 4000),
    [snapshot.brief.genre, snapshot.brief.tone, ...Object.values(era?.fields ?? {})].filter(Boolean).join('，').slice(0, 2000),
    snapshot.characters.formal.map((character) => character.identity).filter(Boolean).join('，').slice(0, 1000),
  ];
  const ids = new Map<keyof typeof columns, Set<number>>();
  const offer = (table: ReferenceTable, id: number): void => {
    if (!Object.hasOwn(columns, table)) return;
    const key = table as keyof typeof columns;
    const found = ids.get(key) ?? new Set<number>();
    if (found.size < 20) found.add(id);
    ids.set(key, found);
  };
  const brief = terms.filter(Boolean).join('，');
  for (const hit of findBriefHits(library, brief, [], track)) offer(hit.table, hit.id);
  const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
  const phrases = new Set(terms.flatMap((term, index) => [
    ...briefPhrases(term).slice(0, index === 0 ? 6 : 2),
    ...Array.from(segmenter.segment(term))
      .filter((item) => item.isWordLike && item.segment.length >= 2).map((item) => item.segment)
      .slice(0, index === 0 ? 6 : 2),
  ]));
  for (const query of phrases)
    for (const hit of library.search({ query, pageSize: 60, track }).hits) offer(hit.table, hit.id);

  const entries: Record<string, ReferenceSliceRow[]> = {};
  for (const [table, chosen] of ids) {
    const rows = new Map(library.exchangeTextRows(table, [...columns[table], ...referenceProvenance], [...chosen], track)
      .map((row) => [row.id, transferableReferenceRow(table, row)]));
    entries[table] = [...chosen].flatMap((id) => rows.has(id) ? [rows.get(id)!] : []);
  }
  if (entries['actions']?.length) {
    const actions = new Map(entries['actions'].map((row) => [row.id, row]));
    entries['action_breakdowns'] = library.exchangeTextRows('action_breakdowns', actionBreakdown, [...actions.keys()], track)
      .map((row) => {
        const action = actions.get(Number(row['action_id'] ?? row.id));
        return {
          ...row,
          name_zh: action?.['name_zh'] ?? null,
          cat_secondary: action?.['cat_secondary'] ?? null,
          video_atomic_prompt_zh: action?.['video_atomic_prompt_zh'] ?? nonEmpty(row, 'prompt_full'),
          format_track: action?.['format_track'] ?? 'universal',
        };
      });
  }
  if (track === 'short_drama')
    entries['douyin_short_drama_rules'] = library.exchangeTextRows('douyin_short_drama_rules', douyinRuleFields);
  const slice: ReferenceSlice = { version: manifest.referenceDbVersion, formatTrack: track, entries };
  let size = Buffer.byteLength(JSON.stringify(slice), 'utf8');
  const candidates = Object.entries(entries).filter(([table]) => table !== 'douyin_short_drama_rules');
  // Drop the tail of the largest remaining candidate list. The short-drama rule table stays intact.
  while (size >= EXCHANGE_REQUEST_MAX_BYTES) {
    const rows = candidates.reduce<ReferenceSliceRow[]>((largest, [, rows]) =>
      rows.length > largest.length ? rows : largest, []);
    const removed = rows.pop();
    if (!removed) throw new Error('资料库规则切片超过 512 KiB，请检查资料库数据。');
    size -= Buffer.byteLength(JSON.stringify(removed), 'utf8') + (rows.length ? 1 : 0);
  }
  return slice;
}

/** Compose a standard ZIP and publish it atomically after validation and the compressed limit check. */
export function writeExchangeRequest(
  path: string, manifest: ExchangeRequestManifest, snapshot: ExchangeSnapshot,
  referenceData?: ReferenceSlice, taskBrief?: string, resumeContext?: ExchangeResumeContext,
  cursor?: BreakpointCursor, creative?: CreativeExportOptions,
): void {
  const checked = exchangeRequestManifestSchema.parse({
    ...manifest,
    ...(cursor || resumeContext ? { sopVersion: EXCHANGE_SOP_VERSION } : {}),
    ...(resumeContext ? { task: { ...manifest.task, mode: 'continuation' } } : {}),
  });
  if (checked.project.id !== snapshot.projectId || checked.project.formatTrack !== snapshot.formatTrack)
    throw new Error('创作包的作品归属或创作赛道不一致。');
  const zip = new AdmZip();
  const addJson = (name: string, data: unknown): void =>
    void zip.addFile(name, Buffer.from(JSON.stringify(data), 'utf8'));
  const scoped = transferableSnapshot(snapshot, checked);
  let protocol: { workId: string; baseRev: Record<string, string> } | undefined;
  if (creative) {
    const work = scopeCreativeSnapshot(snapshot, checked);
    const current = creativeEntityRevisions(snapshot);
    const scopedRevisions = creativeEntityRevisions(work);
    const checkpointId = resumeContext?.checkpointSceneId;
    const main = snapshot.screenplay.documents.find((document) => document.type === 'MAIN');
    const carryover = checkpointId ? {
      sceneId: checkpointId, read_only: true,
      blocks: scopedBlocks(main?.blocks ?? [], new Set([checkpointId])),
    } : undefined;
    const adjacent = resumeContext
      ? scopedBlocks(main?.blocks ?? [], new Set(scoped.screenplay.contextScope.adjacentSceneIds.filter((id) => id !== checkpointId)))
      : [];
    const workJson = {
      ...work, read_only: true,
      base_rev: Object.fromEntries(Object.entries(current).filter(([id]) => Object.hasOwn(scopedRevisions, id))),
      assetFiles: (creative.materials ?? []).map(({ name }) => name),
      ...(carryover ? { carryover } : {}),
      ...(adjacent.length ? { adjacentContext: { read_only: true, blocks: adjacent } } : {}),
    };
    protocol = { workId: snapshot.storyId, baseRev: workJson.base_rev };
    zip.addFile('work.json', Buffer.from(JSON.stringify(workJson, (key, value: unknown) => {
      if (/^(?:api[_-]?key|token|authorization|credential|account|storage[_-]?path|absolute[_-]?path)$/iu.test(key))
        return undefined;
      return typeof value === 'string' && /^(?:[A-Za-z]:[\\/]|\\\\|file:\/\/)/u.test(value)
        ? '[本地路径未导出]' : value;
    })));
    zip.addFile('creative-requirements.md', Buffer.from([checked.task.userPrompt, taskBrief?.trim()].filter(Boolean).join('\n\n')));
    for (const [name, body] of Object.entries(portableCreativeSkill(checked.project.formatTrack)))
      zip.addFile(name, Buffer.from(body));
    addJson('knowledge-rules.json', {
      status: 'CANDIDATE', version: CREATIVE_KNOWLEDGE_VERSION,
      rules: creativeKnowledge(stagesForTask[checked.task.taskType], checked.task.userPrompt),
    });
    for (const { name, bytes } of creative.materials ?? []) zip.addFile(name, bytes);
  } else {
    addJson('manifest.json', checked);
    if (checked.project.id === 'new_project') {
      for (const [name, body] of Object.entries(portableCreativeSkill(checked.project.formatTrack)))
        zip.addFile(name, Buffer.from(body));
    }
    addJson('project_snapshot.json', resumeContext ? {
      ...snapshot,
      screenplay: { ...snapshot.screenplay, contextScope: scoped.screenplay.contextScope },
    } : scoped);
  }
  if (referenceData) addJson('reference_db_slice.json', referenceData);
  if (!creative && taskBrief?.trim()) zip.addFile('task_brief.md', Buffer.from(taskBrief.trim(), 'utf8'));
  if (resumeContext) addJson('resume_context.json', resumeContext);
  if (cursor) {
    const scope = checked.task.targetScope;
    const limited = scope.actIds.length || scope.sceneIds.length || scope.episodeNumbers.length || scope.characterIds.length;
    if (creative && !resumeContext && limited) {
      const { nextUnwrittenPointer: _next, ...scopedCursor } = cursor;
      const blank = initialBreakpointCursor();
      addJson('breakpoint_cursor.json', { ...scopedCursor, lastCompletedPointer: blank.lastCompletedPointer, carryoverState: blank.carryoverState });
    } else {
      addJson('breakpoint_cursor.json', cursor);
    }
  }
  addPortableProtocol(zip, checked, Boolean(resumeContext), protocol);
  if (creative) addJson('manifest.json', {
    ...checked, schema_version: CREATIVE_PACK_VERSION, package_kind: 'request',
    request_id: checked.requestId, work_id: snapshot.storyId, platform: checked.project.formatTrack,
    base_revision: checked.project.baseRevision, core_version: CREATIVE_CORE_VERSION,
    knowledge_bundle_version: CREATIVE_KNOWLEDGE_VERSION, files: summarizeCreativeFiles(zip.getEntries()),
  });
  const bytes = zip.toBuffer();
  if (bytes.length >= (creative ? 24 * 1024 * 1024 : resumeContext ? EXCHANGE_RESUME_MAX_BYTES : EXCHANGE_REQUEST_MAX_BYTES))
    throw new Error(creative ? '创作包超过 24 MiB，请缩小范围或减少素材。' : resumeContext
      ? '完整续写包超过 8 MiB，已保存作品内容未截断。请按场选择常规创作包。'
      : '创作包超过 512 KiB，请缩小场次范围或精简创作备注后重新导出。');
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, bytes, { flag: 'wx' });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

export function writeNewExchangeTemplate(path: string, options: {
  workstationVersion: string;
  formatTrack: ExchangeFormatTrack;
  title?: string;
  referenceLibrary?: ReferenceLibrary | null;
  task?: ExchangeTask;
  taskBrief?: string;
}): ExchangeRequestManifest {
  const title = options.title?.trim() || '待确认的新作品';
  const manifest = exchangeRequestManifestSchema.parse({
    protocol: EXCHANGE_PROTOCOL,
    sopVersion: EXCHANGE_SOP_VERSION,
    packageType: 'creative_request',
    requestId: `req_${randomUUID()}`,
    exportedAt: new Date().toISOString(),
    workstationVersion: options.workstationVersion,
    referenceDbVersion: options.referenceLibrary?.manifest?.version ?? 'unavailable',
    project: { id: 'new_project', title, formatTrack: options.formatTrack, baseRevision: 0 },
    task: { ...(options.task ?? {
      taskType: 'full_pipeline',
      targetScope: { actIds: [], episodeNumbers: [], sceneIds: [], characterIds: [] },
      strictBeatCheck: true,
      targetVideoModel: 'veo_3_1',
      generationMode: 'r2v',
      directorDepth: 'director',
      userPrompt: '按随包创作要求从零立项。仅询问尚未明确且会影响创作方向的需求。',
    }), mode: 'new_work' },
  });
  const snapshot: ExchangeSnapshot = {
    projectId: 'new_project',
    storyId: '',
    formatTrack: options.formatTrack,
    brief: {
      title, logline: null, synopsis: null, genre: null, tone: null, coreTheme: null,
      coreConflict: null, targetAudience: null, targetDurationMinutes: null, targetEpisodeCount: null,
      pending: [],
    },
    worldBible: {
      sections: WORLD_SECTIONS.map((section) => ({
        sectionId: section.id, title: section.title, entryId: null, status: null, fields: {}, body: null,
      })),
      entries: [],
    },
    map: { links: [], proposals: [] },
    characters: { formal: [], drafts: [] },
    outline: { acts: [], phaseSummaries: [] },
    screenplay: { requirements: [], documents: [] },
    stagedPrompts: [],
    assetPlans: [],
    sopContext: { scenes: [], wardrobeRequirements: [], productionContinuity: [], referenceCitations: [] },
  };
  writeExchangeRequest(
    path, manifest, snapshot,
    exchangeReferenceSlice(options.referenceLibrary ?? null, manifest, snapshot),
    options.taskBrief,
    undefined, initialBreakpointCursor(),
  );
  return manifest;
}
