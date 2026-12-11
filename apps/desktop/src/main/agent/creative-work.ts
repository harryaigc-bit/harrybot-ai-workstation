import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { characterLookNotes, creativeMcpBatchPatchesSchema } from '@hairuibo/shared-types';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { PlainTextExportAdapter, ScriptService } from '@hairuibo/screenplay-engine';
import { CharacterRepository, CharacterService } from '@hairuibo/character-core';
import { OutlineService, SceneCharacterReferenceRepository, StoryCastService, StoryService } from '@hairuibo/story-engine';
import { CREATIVE_CORE_VERSION, CREATIVE_KNOWLEDGE_VERSION, CREATIVE_STAGES } from '../../shared/creative-flow';
import { writingTrackGuidance } from '../../shared/writing-track-guidance';
import { loadDirectorCore, type DirectorCorePublicApi } from '@hairuibo/prompt-engine';
import { applyExchangePatches, UnboundScreenplayCastError } from '../exchange/apply-patches';
import { PortfolioVideoLockedError } from '../exchange/apply-portfolio-segments';
import { validateExchangeAssetImages } from '../exchange/apply-asset-plan';
import { validateCreativeBindings } from '../exchange/creative-candidates';
import { creativeEntityRevisions, creativeSha } from '../exchange/creative-pack-contract';
import { creativePatchIds, creativeRevisionItems, exchangeRevision } from '../exchange/exchange-review';
import { readExchangeLookDetails, readExchangeSnapshot, type ExchangeSnapshot } from '../exchange/export-creative-pack';
import { missingCharacterProfileFieldKeys, readBreakpointCursor, readLightweightWritingEvidence, readSopEvidence } from '../exchange/sop-evidence';
import { creativeMcpCallRules, portableCreativeSkill } from '../exchange/creative-knowledge';
import { renderDouyinSubmission } from '../ipc/douyin-screenplay-export';
import type { ReferenceLibrary } from '../reference-library/reference-library';
import { safeSceneLooks } from './character-context';
import { AgentError, identifier } from './contracts';
import { hasNarrative, mainScreenplayScenes, planCreativeWorkChanges } from './creative-work-changes';
import { earlierSeriesWorks, linkSeriesCharacters, seriesCharacterLinks } from './creative-series-characters';
const track = z.enum(['MOVIE', 'SHORT_DRAMA']);
const selectScene = z.array(identifier).min(1).max(3);
const revision = z.number().int().safe().nonnegative();
const existingTargetAliases = new Set(['update', 'edit', 'current', 'existing_work', 'existing_story']);
const newTargetAliases = new Set(['create', 'new_work']);
const targetUnion = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('new'), title: z.string().trim().min(1).max(200), platform: track }).strict(),
  z.object({ kind: z.literal('existing'), storyId: identifier, expectedRevision: revision }).strict(),
]);
const target = z.preprocess((raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const obj = raw as Record<string, unknown>;
  const kind = obj['kind'];
  const hasStoryId = typeof obj['storyId'] === 'string' && obj['storyId'].trim().length > 0;
  const hasTitle = typeof obj['title'] === 'string' && obj['title'].trim().length > 0;
  if ((kind === undefined || (typeof kind === 'string' && existingTargetAliases.has(kind))) && hasStoryId && !hasTitle) {
    return { ...obj, kind: 'existing' };
  }
  if ((kind === undefined || (typeof kind === 'string' && newTargetAliases.has(kind))) && hasTitle && !hasStoryId) {
    return { ...obj, kind: 'new' };
  }
  return raw;
}, targetUnion);
let cachedDirectorCore: DirectorCorePublicApi | null = null;
void loadDirectorCore()
  .then((core) => {
    cachedDirectorCore = core;
  })
  .catch(() => {
    /* fallback handled when desktop-services preloads directorCore */
  });
export const creativeWorkDefinitions = {
  get_creative_work: {
    description: 'List authorized works, or get a work’s revision, formal cast summaries, earlier works in the same series, outline summary, scene IDs and completion status. By default formal cast returns lightweight summaries (characterDetail: "summary"); pass characterIds (up to 20) or characterDetail: "full" to read complete profileFields, sceneLooks and characterBehaviors on demand. For an imported personal IP role, ipOrigin identifies its source and characterId identifies the editable copy in this work. Read a source work by storyId to obtain reusable cast IDs. Pass one to three sceneIds for the corresponding screenplay blocks and creative context. The response always includes MCP call rules. Use includeSkill for the full creative skill.',
    schema: z.object({
      storyId: identifier.optional(), platform: track.optional(), sceneIds: selectScene.optional(), includeSkill: z.boolean().optional(),
      characterDetail: z.enum(['summary', 'full']).optional(),
      characterIds: z.array(identifier).min(1).max(20).optional(),
    }).strict(),
    readOnly: true,
  },
  save_creative_work: {
    description: 'Save work details and up to three screenplay scenes per call, only when the user requests changes. For an existing work pass target: { kind: "existing", storyId, expectedRevision }; for a new work pass target: { kind: "new", title, platform }. Group related updates to the same work in one call. For large character edits, send small batches of changed fields in patches.characterPatches and wait for each receipt before submitting the next batch. When creating or deepening CORE formal characters, follow atomic field separation: appearance 8 fields must all be filled in profileFields without mixing (height separate from bodyType, hairColor separate from hairStyle, face for bone structure/contour/aura, features required for eyes/brows/nose/lips/ears, skinTone, and innate bodyTraits without scene-transient injuries), and personality MUST fill BOTH top-level personality AND profileFields.{strengths, weaknesses, fears, desires, motives}. Also write complete text voice characteristics: profileFields.gender (中文：男/女/其他/未知), age, voiceTimbre, speechPace, catchphrase, voiceProfile (with habitualTone including a 20-35 char audition line), speechStyle, and baseVoiceReferenceOverride — never invoke audio/voiceprint generation or video render queues. Send up to three scenes in patches.screenplayPatches using rawFormattedText and saved cast names. Use patches.segmentAndPromptPatches to directly write timeline segments (t_portfolio_production), asset/character-look bindings, and adopted shot prompts (t_prompt_workspace) so the Portfolio studio opens ready-to-shoot: for MOVIE scenes, default to Beat (sum = estimated scene duration, each Beat durationSec <= target model single-clip limit) with nested setups[] (2-4 overlapping setups per Beat: 1 full-Beat MASTER starting at 0s + 1-3 sub-setups OTS/MCU/CU/REACTION/INSERT targeting 2.5x-4x raw footage ratio), whereas SHORT_DRAMA must remain LINEAR without setups[]. Overwrite of divisions that already have generated videos (including SETUP takes) is blocked unless overwriteExistingVideos: true is explicitly set. After each save use the returned revision.',
    schema: z.object({
      operationId: z.string().uuid(), target, patches: creativeMcpBatchPatchesSchema,
      characterLinks: seriesCharacterLinks.optional(),
      applyRevision: z.literal(true).optional(),
      reviewRevision: z.object({ summary: z.string().trim().min(1).max(200) }).optional(),
    }).strict(),
    readOnly: false,
  },
  list_work_character_states: {
    description: 'Read the looks of one to eight specified characters in one work. Pass its storyId and local characterIds from get_creative_work. The default response contains state IDs, names, continuity day, look keys and update times. Set includeDetails only to inspect appearance fields, continuity or scene bindings. Read-only.',
    schema: z.object({
      storyId: identifier, characterIds: z.array(identifier).min(1).max(8),
      includeDetails: z.boolean().optional(),
    }).strict(),
    readOnly: true,
  },
  export_creative_script: {
    description: 'Read the saved screenplay in export format when it has at most three scenes. For longer works, read one to three scenes with get_creative_work or use the workstation to export the whole script. Short dramas use the Douyin submission format and movies use plain text.',
    schema: z.object({ storyId: identifier }).strict(),
    readOnly: true,
  },
} as const;
const metadata = {
  coreVersion: CREATIVE_CORE_VERSION,
  knowledgeVersion: CREATIVE_KNOWLEDGE_VERSION,
  mcpCallRules: creativeMcpCallRules,
  stages: CREATIVE_STAGES.map(([id, title, prerequisites]) => ({ id, title, prerequisites })),
};
function fail(code: string, message: string): never {
  throw new AgentError(code, message);
}
function screenplayBaseline(snapshot: ExchangeSnapshot) {
  const looks = new Map<string, { fingerprint: string; bound: boolean }>();
  const formal = snapshot.characters.formal.map(({ sceneLooks, ...character }) => {
    for (const look of sceneLooks) {
      looks.set(look.stateId, {
        fingerprint: creativeSha(JSON.stringify([character.characterId, look])),
        bound: look.boundScriptScenes.length > 0,
      });
    }
    return character;
  });
  return {
    fingerprint: creativeSha(JSON.stringify({ ...snapshot, characters: { ...snapshot.characters, formal } })),
    looks,
  };
}
type ScreenplayBaseline = ReturnType<typeof screenplayBaseline> & { revision: number };
const recentScreenplayBaselines = new WeakMap<Database.Database, Map<string, ScreenplayBaseline>>();
function screenplayBaselineKey(ownerId: string, snapshot: ExchangeSnapshot): string {
  return JSON.stringify([ownerId, snapshot.projectId, snapshot.storyId]);
}
function rememberScreenplayBaseline(
  db: Database.Database, ownerId: string, snapshot: ExchangeSnapshot, revision: number,
): void {
  const entries = recentScreenplayBaselines.get(db) ?? new Map<string, ScreenplayBaseline>();
  const key = screenplayBaselineKey(ownerId, snapshot);
  if (entries.get(key)?.revision === revision) return;
  entries.delete(key);
  entries.set(key, { ...screenplayBaseline(snapshot), revision });
  if (entries.size > 32) entries.delete(entries.keys().next().value!);
  recentScreenplayBaselines.set(db, entries);
}
function onlyAddedUnboundLooks(
  db: Database.Database, ownerId: string, snapshot: ExchangeSnapshot, expectedRevision: number,
): boolean {
  const previous = recentScreenplayBaselines.get(db)?.get(screenplayBaselineKey(ownerId, snapshot));
  if (previous?.revision !== expectedRevision) return false;
  const current = screenplayBaseline(snapshot);
  if (current.fingerprint !== previous.fingerprint || current.looks.size <= previous.looks.size) return false;
  for (const [id, { fingerprint }] of previous.looks) {
    if (current.looks.get(id)?.fingerprint !== fingerprint) return false;
  }
  for (const [id, { bound }] of current.looks) {
    if (bound && !previous.looks.has(id)) return false;
  }
  return true;
}
function selectedWriting(snapshot: ExchangeSnapshot, sceneIds: readonly string[] | undefined) {
  const requested = new Set(sceneIds ?? []);
  const all = snapshot.outline.acts.flatMap((act) => act.sequences.flatMap((sequence) => sequence.scenes));
  if ((sceneIds ?? []).some((id) => !all.some((scene) => scene.sceneId === id)))
    fail('CREATIVE_SCENE_SCOPE', '指定场次不属于当前作品。');
  return snapshot.screenplay.documents.map(({ blocks, ...document }) => ({
    ...document,
    blocks: blocks.filter((block) => block.sceneId !== null && requested.has(block.sceneId)),
  }));
}
function workDirectory(snapshot: ExchangeSnapshot) {
  const scripted = mainScreenplayScenes(snapshot);
  const excerpt = (text: string | null, max: number) => text?.slice(0, max) ?? null;
  const { storyId, formatTrack, brief, outline } = snapshot;
  const sceneCodes = new Map(snapshot.sopContext.scenes.map((scene) => [scene.sceneId, scene.sceneCode]));
  return {
    storyId, formatTrack,
    brief: { title: brief.title, logline: excerpt(brief.logline, 500), synopsis: excerpt(brief.synopsis, 1_500) },
    characters: { formal: snapshot.characters.formal.map(({ characterId, name, role, ipOrigin }) => ({
      characterId, name, role, ...(ipOrigin ? { ipOrigin } : {}),
    })) },
    outline: { acts: outline.acts.map(({ sequences, summary, updatedAt: _updatedAt, ...act }) => ({
      ...act, summary: excerpt(summary, 400),
      sequences: sequences.map(({ sequenceId, title, summary: intro, scenes }) => ({
        sequenceId, title, summary: excerpt(intro, 400),
        scenes: scenes.map(({ sceneId, title: sceneTitle, location, timeOfDay, summary: sceneSummary }) => ({
          sceneId, title: sceneTitle, sceneCode: sceneCodes.get(sceneId), location, timeOfDay,
          summary: excerpt(sceneSummary, 300), hasScreenplay: scripted.get(sceneId)?.some(hasNarrative) ?? false,
        })),
      })),
    })) },
  };
}
function readWritingEvidence(
  db: Database.Database, projectId: string, storyId: string, existingSnapshot?: ExchangeSnapshot,
  evidence = readSopEvidence(db, projectId, storyId, undefined, existingSnapshot),
) {
  const stages = evidence.stages.filter(({ id }) => id !== 'SOP-10');
  return {
    stages,
    completedSopStages: stages.filter(({ status }) => status === 'complete').map(({ id }) => id),
    earliestIncompleteSopStage: stages.find(({ status }) => status !== 'complete')?.id ?? null,
    missingSlotsToFill: stages.flatMap(({ missingSlots }) => missingSlots),
  };
}
function readLightweightWritingSummary(db: Database.Database, snapshot: ExchangeSnapshot) {
  const { completedSopStages, earliestIncompleteSopStage, stages, missingSlotsToFill } =
    readLightweightWritingEvidence(db, snapshot);
  return {
    completedSopStages, earliestIncompleteSopStage,
    missingSlotCount: missingSlotsToFill.length,
    stages: stages.map(({ id, status, missingSlots }) => ({ id, status, missingSlotCount: missingSlots.length })),
  };
}
function readCreativeResult(
  db: Database.Database, projectId: string, storyId: string, ownerId?: string,
  { snapshot }: { snapshot: ExchangeSnapshot } = readExchangeSnapshot(db, projectId, storyId),
) {
  const revision = exchangeRevision(snapshot);
  if (ownerId) rememberScreenplayBaseline(db, ownerId, snapshot, revision);
  return {
    storyId,
    revision,
    documentId: snapshot.screenplay.documents.find((item) => item.type === 'MAIN')?.documentId ?? null,
  };
}
function formatCharacterZodIssue(issue: z.ZodIssue, rawPatches: unknown): string | null {
  const path = issue.path;
  if (path[0] !== 'patches' || path[1] !== 'characterPatches' || typeof path[2] !== 'number') {
    return null;
  }
  const patchIndex = path[2];
  const rawList = Array.isArray(rawPatches) ? (rawPatches as unknown[]) : [];
  const rawItem = rawList[patchIndex];
  const itemObj =
    rawItem && typeof rawItem === 'object' && !Array.isArray(rawItem)
      ? (rawItem as Record<string, unknown>)
      : {};
  const idLabel =
    typeof itemObj['characterId'] === 'string' && itemObj['characterId']
      ? itemObj['characterId']
      : typeof itemObj['tempCharacterKey'] === 'string' && itemObj['tempCharacterKey']
        ? itemObj['tempCharacterKey']
        : '未指定ID';
  const charName =
    typeof itemObj['name'] === 'string' && itemObj['name'].trim()
      ? itemObj['name'].trim()
      : '未命名角色';
  const rest = path
    .slice(3)
    .map((seg, i) => (typeof seg === 'number' ? `[${seg}]` : i === 0 ? `${seg}` : `.${seg}`))
    .join('');
  const fieldPath = rest ? `characterPatches[${patchIndex}].${rest}` : `characterPatches[${patchIndex}]`;
  let reason = issue.message;
  if (issue.code === 'too_big' && issue.type === 'string' && path.at(-1) === 'displayName') {
    reason = `超过 ${issue.maximum} 字上限`;
  } else if (issue.code === 'too_big' && issue.type === 'string') {
    reason = `超过 ${issue.maximum} 字符上限`;
  } else if (issue.code === 'too_small' && issue.type === 'string') {
    reason = '不能为空';
  }
  return `${fieldPath}（${charName} / ${idLabel}）：${reason}`;
}
function parseSaveCreativeWorkInput(input: Record<string, unknown>) {
  const parsed = creativeWorkDefinitions.save_creative_work.schema.safeParse(input);
  if (parsed.success) return parsed.data;
  const rawPatches = (input['patches'] as Record<string, unknown> | undefined)?.['characterPatches'];
  const charIssues = parsed.error.issues
    .map((issue) => formatCharacterZodIssue(issue, rawPatches))
    .filter((msg): msg is string => Boolean(msg));
  if (charIssues.length > 0) {
    fail('CREATIVE_VALIDATION_ERROR', charIssues.slice(0, 4).join('；'));
  }
  throw parsed.error;
}
export function invokeCreativeWork(
  db: Database.Database, projectId: string, ownerId: string, readOnly: boolean,
  tool: string, input: Record<string, unknown>, library?: ReferenceLibrary | null,
  options: {
    rewriteRunScene?: boolean;
    scheduledRun?: boolean;
    deepenRunCharacterId?: string;
    directorCore?: DirectorCorePublicApi | null;
  } = {},
): unknown {
  const wrapValidation = <T>(fn: () => T): T => {
    try {
      return fn();
    } catch (error) {
      if (error instanceof AgentError) throw error;
      if (error instanceof Error && /[\p{Script=Han}]/u.test(error.message))
        throw new AgentError('CREATIVE_VALIDATION_ERROR', error.message.slice(0, 500));
      throw error;
    }
  };
  if (tool === 'get_creative_work') {
    const request = creativeWorkDefinitions.get_creative_work.schema.parse(input);
    if (request.sceneIds?.length && !request.storyId)
      fail('CREATIVE_SCENE_SCOPE', '读取场次时请指定作品。');
    if (request.characterIds?.length && !request.storyId)
      fail('CREATIVE_CHARACTER_SCOPE', '读取指定角色档案时请指定作品。');
    if (!request.storyId) return {
      ...metadata,
      projectId, readOnly,
      writingRules: writingTrackGuidance(request.platform ?? null),
      ...(request.platform && request.includeSkill ? { creativeSkill: portableCreativeSkill(request.platform) } : {}),
      works: new WorkLinkService(db).list(projectId).map(({ storyId, title, category }) => ({ storyId, title, category })),
    };
    return wrapValidation(() => db.transaction(() => {
      const { snapshot } = readExchangeSnapshot(db, projectId, request.storyId!);
      if (request.platform && request.platform !== snapshot.formatTrack)
        fail('CREATIVE_TRACK_CONFLICT', '请求赛道与保存的作品赛道不符。');
      const formalIds = new Set(snapshot.characters.formal.map((role) => role.characterId));
      if (request.characterIds?.some((id) => !formalIds.has(id))) {
        fail('CREATIVE_CHARACTER_SCOPE', '指定角色不属于当前作品，请使用本部角色 ID。');
      }
      const evidence = readSopEvidence(db, projectId, snapshot.storyId, undefined, snapshot);
      const breakpoint = readBreakpointCursor(db, projectId, snapshot.storyId, undefined, snapshot, evidence);
      const { stages: _stages, ...sopProgress } = readWritingEvidence(db, projectId, snapshot.storyId, snapshot, evidence);
      const works = new WorkLinkService(db);
      const currentWork = works.get(projectId, snapshot.storyId);
      const sources = earlierSeriesWorks(works.list(projectId), currentWork);
      const sourceStoryByCollection = new Map(sources.map(({ collectionId, storyId }) => [collectionId, storyId]));
      const roles = new CharacterRepository(db);
      const work = request.sceneIds
        ? { ...snapshot, screenplay: { ...snapshot.screenplay, documents: selectedWriting(snapshot, request.sceneIds) } }
        : workDirectory(snapshot);
      const fullIds = new Set(request.characterIds ?? []);
      const wantFull = (characterId: string) => request.characterDetail === 'full' || fullIds.has(characterId);
      const formal = snapshot.characters.formal.map((role) => {
        const collectionId = roles.findByIdAndProject(role.characterId, projectId)?.collectionId;
        const profileEditableInWork = Boolean(collectionId) && collectionId === currentWork.collectionId;
        const sourceStoryId = collectionId && !profileEditableInWork ? sourceStoryByCollection.get(collectionId) ?? null : null;
        const missingProfileFields = missingCharacterProfileFieldKeys(
          role.profileFields,
          role.profileTier,
          role.appearanceNotes,
        );
        if (wantFull(role.characterId)) {
          return {
            ...role,
            roleLabel: role.role,
            profileEditableInWork,
            sourceStoryId,
            missingProfileFields,
          };
        }
        return {
          characterId: role.characterId,
          name: role.name,
          role: role.role,
          roleLabel: role.role,
          profileTier: role.profileTier,
          identity: role.identity,
          group: role.group,
          traits: role.traits,
          positioning: role.positioning,
          goal: role.goal,
          ...(role.ipOrigin ? { ipOrigin: role.ipOrigin } : {}),
          profileEditableInWork,
          sourceStoryId,
          defaultStateId: role.defaultStateId,
          lookSummaries: role.sceneLooks.map((look) => ({
            stateId: look.stateId,
            ...(look.wardrobe?.lookKey ? { lookKey: look.wardrobe.lookKey } : {}),
            name: look.label,
          })),
          behaviorCount: role.characterBehaviors.length,
          missingProfileFields,
        };
      });
      const revision = exchangeRevision(snapshot);
      if (!readOnly) rememberScreenplayBaseline(db, ownerId, snapshot, revision);
      return {
        ...metadata, projectId, readOnly, revision,
        writingRules: writingTrackGuidance(snapshot.formatTrack),
        ...(request.includeSkill ? { creativeSkill: portableCreativeSkill(snapshot.formatTrack) } : {}),
        seriesSources: sources.map(({ storyId, title, ordinal }) => ({ storyId, title, ordinal })),
        work: { ...work, characters: { ...work.characters, formal } },
        ...(request.sceneIds ? { baseRev: creativeEntityRevisions(snapshot) } : {}),
        breakpoint: { ...breakpoint, ...sopProgress },
      };
    })());
  }
  if (tool === 'list_work_character_states') {
    const { storyId, characterIds, includeDetails } = creativeWorkDefinitions.list_work_character_states.schema.parse(input);
    return wrapValidation(() => db.transaction(() => {
      const work = new WorkLinkService(db).get(projectId, storyId);
      const castIds = new Set(new StoryCastService(db).list(projectId, storyId).map(({ characterId }) => characterId));
      const repository = new CharacterRepository(db);
      const service = new CharacterService(db);
      const characters = [...new Set(characterIds)].map((characterId) => {
        const character = repository.findByIdAndProject(characterId, projectId);
        const inCollection = work.collectionId !== null && character?.collectionId === work.collectionId;
        if (!character || (!inCollection && !castIds.has(characterId)))
          fail('CREATIVE_CHARACTER_SCOPE', '指定角色不属于当前作品，请使用本部角色 ID。');
        const states = service.listStates(projectId, characterId).map((state) => {
          const look = readExchangeLookDetails(state.metadata);
          const summary = {
            stateId: state.id, name: state.name, isDefault: state.id === character.defaultStateId,
            dayIndex: look?.continuityState?.dayIndex ?? null, lookKey: look?.lookKey ?? null, updatedAt: state.updatedAt,
          };
          if (!includeDetails) return summary;
          let appearanceNotes: string | null = null;
          try {
            appearanceNotes = characterLookNotes(state.metadata);
          } catch {
            // Malformed notes in historical states should not hide the other look details.
          }
          return {
            ...summary, appearanceNotes, profileFields: state.profileFields ?? null,
            continuityState: look?.continuityState ?? null, visualPromptZh: look?.visualPromptZh ?? null,
            boundSceneRefs: look?.boundSceneRefs ?? [], boundScriptScenes: safeSceneLooks(state.metadata),
          };
        });
        return { characterId, name: character.name, states };
      });
      return { storyId, characters };
    })());
  }
  if (tool === 'export_creative_script') {
    const { storyId } = creativeWorkDefinitions.export_creative_script.schema.parse(input);
    const { snapshot } = wrapValidation(() => readExchangeSnapshot(db, projectId, storyId));
    const status = wrapValidation(() => readCreativeResult(db, projectId, storyId, readOnly ? undefined : ownerId, { snapshot }));
    if (!status.documentId) fail('CREATIVE_SCRIPT_MISSING', '此作品还没有保存的主剧本。');
    const blocks = new ScriptService(db).listBlocks(status.documentId);
    const sceneIds = new Set(blocks.flatMap(({ sceneId, type, id }) =>
      sceneId ? [sceneId] : type === 'SCENE_HEADING' ? [id] : []));
    if (sceneIds.size > 3)
      fail('CREATIVE_EXPORT_BATCH', '通过 MCP 一次最多读取 3 场。请分批读取正文，或在工作站导出整部剧本。');
    let content: string;
    if (snapshot.formatTrack === 'SHORT_DRAMA') {
      const refs = new SceneCharacterReferenceRepository(db);
      const cast = new CharacterRepository(db);
      const outline = new OutlineService(db).generateOutlineTree(storyId, projectId);
      content = renderDouyinSubmission(blocks, outline, (sceneId) => refs.findByFilter({ projectId, sceneId }).records
        .map(({ characterId }) => cast.findByIdAndProject(characterId, projectId)?.name)
        .filter((name): name is string => Boolean(name)));
    } else {
      content = new PlainTextExportAdapter().render(blocks);
    }
    if (!content.trim()) fail('CREATIVE_SCRIPT_MISSING', '此作品还没有可导出的正文。');
    return { ...status, sopEvidence: readWritingEvidence(db, projectId, storyId, snapshot),
      platform: snapshot.formatTrack, format: snapshot.formatTrack === 'SHORT_DRAMA' ? 'douyin_submission' : 'plain_text', content };
  }
  if (readOnly) fail('PROJECT_READ_ONLY', '当前项目以只读方式打开，不能保存创作内容。');
  const request = wrapValidation(() => parseSaveCreativeWorkInput(input));
  const namespace = 'mcp:' + ownerId;
  const screenplayBaselineOwner = options.scheduledRun ? undefined : ownerId;
  const fingerprint = creativeSha(JSON.stringify(request, (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : value));
  return wrapValidation(() => db.transaction(() => {
    const receipt = db.prepare(`SELECT r.story_id, r.fingerprint, r.scene_mapping_json,
      r.applied_items_json, r.applied_sections_json
      FROM t_gemini_exchange_reply r JOIN t_story s ON s.id = r.story_id
      WHERE s.project_id = ? AND s.deleted_at IS NULL AND r.request_id = ? AND r.reply_id = ?`)
      .get(projectId, namespace, request.operationId) as {
        story_id: string; fingerprint: string; scene_mapping_json: string;
        applied_items_json: string; applied_sections_json: string;
      } | undefined;
    const candidate = db.prepare(`SELECT c.story_id, c.id, c.fingerprint, json_extract(c.payload_json, '$.patchIds') AS patchIds
      FROM t_creative_exchange_candidate c JOIN t_story s ON s.id = c.story_id
      WHERE s.project_id = ? AND s.deleted_at IS NULL AND c.request_id = ? AND c.reply_id = ?`)
      .get(projectId, namespace, request.operationId) as {
        story_id: string; id: string; fingerprint: string; patchIds: string;
      } | undefined;
    if (receipt || candidate) {
      if ((receipt && receipt.fingerprint !== fingerprint) || (candidate && candidate.fingerprint !== fingerprint))
        fail('CREATIVE_OPERATION_CONFLICT', '该操作编号已经用于另一份内容，请读取原回执。');
      const id = (receipt ?? candidate)!.story_id;
      const applied = receipt ? JSON.parse(receipt.applied_items_json) as string[] : [];
      const meta = receipt ? JSON.parse(receipt.applied_sections_json) as Record<string, string> : {};
      const saved = readExchangeSnapshot(db, projectId, id);
      return {
        ...readCreativeResult(db, projectId, id, screenplayBaselineOwner, saved),
        sopEvidence: readLightweightWritingSummary(db, saved.snapshot), saved: applied.length > 0, reused: true,
        scenes: receipt ? JSON.parse(receipt.scene_mapping_json) : {}, savedPatchIds: applied,
        ...(meta['mcpRevisionId'] ? { revisionId: meta['mcpRevisionId'] } : {}),
        ...(candidate ? { pendingReview: true, candidateId: candidate.id, reviewPatchIds: JSON.parse(candidate.patchIds) } : {}),
        ...(!candidate && meta['mcpReview'] === 'pending' ? { reviewDismissed: true } : {}),
        ...(meta['mcpNoChanges'] ? { noChanges: true } : {}),
        ...(meta['mcpUnboundCast'] ? { unboundCast: JSON.parse(meta['mcpUnboundCast']) } : {}),
      };
    }
    const works = new WorkLinkService(db);
    const destination = request.target;
    if ((request.applyRevision || request.reviewRevision) && destination.kind !== 'existing')
      fail('CREATIVE_REVIEW_SCOPE', '修订必须指定一部现有作品。');
    if (request.characterLinks && (destination.kind !== 'existing' || options.scheduledRun))
      fail('CREATIVE_BINDING_INVALID', 'characterLinks：请指定要关联角色的现有作品，并通过普通保存入口提交。');
    const patchIds = creativePatchIds(request.patches);
    if (!patchIds.length && !request.characterLinks) fail('CREATIVE_EMPTY_PATCH', '请提交本批需要写入的创作字段。');
    let storyId: string;
    if (destination.kind === 'new') {
      if (works.list(projectId).some(({ title }) => title.normalize('NFKC') === destination.title.normalize('NFKC')))
        fail('CREATIVE_WORK_EXISTS', '同名作品已经存在，请按现有作品续写。');
      if (request.patches.briefPatch?.title && request.patches.briefPatch.title !== destination.title)
        fail('CREATIVE_TRACK_CONFLICT', '作品标题和简介补丁的标题不一致。');
      storyId = works.createWithCategory(projectId, destination.title, destination.platform).storyId;
    } else {
      storyId = destination.storyId;
    }
    const current = readExchangeSnapshot(db, projectId, storyId);
    const { snapshot } = current;
    const currentRevision = exchangeRevision(snapshot);
    if (destination.kind === 'existing' && destination.expectedRevision !== currentRevision) {
      const scenes = request.patches.screenplayPatches;
      const screenplayOnly = patchIds.length === 1 && patchIds[0] === 'screenplay'
        && Boolean(scenes?.length) && scenes!.every((scene) => Boolean(scene.sceneId));
      if (!screenplayBaselineOwner || !screenplayOnly || request.characterLinks ||
        !onlyAddedUnboundLooks(db, screenplayBaselineOwner, snapshot, destination.expectedRevision)) {
        fail('CREATIVE_REVISION_CONFLICT', `作品修订已经变化（当前 revision=${currentRevision}）。` +
          '请用 get_creative_work 重新读取本作品和受影响场次，保留已保存内容，修正后用新 operationId 提交本批。');
      }
    }
    const activeRun = !options.scheduledRun && destination.kind === 'existing'
      ? db.prepare(`SELECT id, json_extract(state_json, '$.driver') AS driver FROM t_gemini_creative_run WHERE project_id = ?
          AND json_extract(state_json, '$.storyId') = ?
          AND json_extract(state_json, '$.status') IN ('active', 'paused')
          AND json_extract(state_json, '$.revision') = ? LIMIT 1`)
        .get(projectId, storyId, currentRevision) as { id: string; driver: string | null } | undefined
      : undefined;
    if (activeRun)
      fail('CREATIVE_RUN_ACTIVE', activeRun.driver && activeRun.driver !== 'gemini_mcp'
        ? '这部作品由工作站全自动创作任务管理。请在任务中心继续创作，或结束追踪后再直接写入。'
        : `这部作品正在按网页创作任务续写。请通过 gemini_creative_run 继续任务 ${activeRun.id}。`);
    const linked = request.characterLinks
      ? linkSeriesCharacters(db, projectId, works.get(projectId, storyId), works.list(projectId), request.characterLinks) : [];
    const withLinks = linked.length ? readExchangeSnapshot(db, projectId, storyId).snapshot : snapshot;
    const baseline = creativeEntityRevisions(withLinks);
    try {
      validateCreativeBindings(withLinks, request.patches, baseline, baseline);
      if (request.patches.assetPlanPatches) validateExchangeAssetImages(db, projectId, request.patches.assetPlanPatches);
    } catch (error) {
      fail('CREATIVE_BINDING_INVALID', error instanceof Error ? error.message : '创作补丁的实体关联无效。');
    }
    let direct = request.patches;
    if (destination.kind === 'existing') {
      const order = new Map(new StoryService(db).listActs(storyId).records.map(({ id, sortOrder }) => [id, sortOrder]));
      const changes = planCreativeWorkChanges(withLinks, direct, order, options.rewriteRunScene ?? false, options.deepenRunCharacterId);
      const edits = creativePatchIds(changes.pending);
      const additions = creativePatchIds(changes.direct);
      if (options.scheduledRun && edits.length)
        fail('CREATIVE_AUTHOR_EDIT', '当前自动续写步骤会改动已有稿件。请用普通创作工具针对该作品提交明确的修改。');
      if (!edits.length && (additions.length || !options.scheduledRun)) direct = changes.direct;
    }
    const applied = creativePatchIds(direct);
    let committed: ReturnType<typeof applyExchangePatches> | undefined;
    try {
      if (applied.length) committed = applyExchangePatches(db, projectId, storyId, direct, library, undefined, {
        preserveExistingAssetSceneLinks: destination.kind === 'existing',
        preserveExistingScreenplayNotes: true,
        requireBoundCast: true,
        directorCore: options.directorCore ?? cachedDirectorCore,
      });
    } catch (error) {
      if (error instanceof UnboundScreenplayCastError) fail('CREATIVE_CAST_UNBOUND', error.message);
      if (error instanceof PortfolioVideoLockedError) fail('CREATIVE_PORTFOLIO_VIDEO_LOCKED', error.message);
      throw error;
    }
    if (linked.length && !applied.includes('characters')) applied.push('characters');
    const changed = Boolean(committed) || linked.length > 0;
    const saved = changed ? readExchangeSnapshot(db, projectId, storyId) : current;
    const scenes = committed?.scenes ?? {};
    const items = changed && destination.kind === 'existing'
      ? creativeRevisionItems(snapshot, saved.snapshot, direct, scenes, linked) : [];
    const revisionId = items.length ? randomUUID() : undefined;
    const receiptMeta = {
      ...(revisionId ? {
        mcpRevisionId: revisionId,
        mcpRevision: JSON.stringify({ title: saved.title, summary: request.reviewRevision?.summary ?? 'Gemini 已写入', items }),
      } : {}),
      ...(!changed ? { mcpNoChanges: 'true' } : {}),
      ...(committed?.unboundCast?.length ? { mcpUnboundCast: JSON.stringify(committed.unboundCast) } : {}),
    };
    db.prepare(`INSERT INTO t_gemini_exchange_reply
      (story_id, request_id, reply_id, fingerprint, applied_items_json, applied_sections_json, scene_mapping_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(storyId, namespace, request.operationId, fingerprint, JSON.stringify(applied),
        JSON.stringify(receiptMeta), JSON.stringify(scenes), new Date().toISOString());
    return {
      ...readCreativeResult(db, projectId, storyId, screenplayBaselineOwner, saved),
      sopEvidence: readLightweightWritingSummary(db, saved.snapshot), saved: changed, reused: false, scenes, savedPatchIds: applied,
      ...(committed?.portfolioSegmentsApplied
        ? { portfolioSegmentsApplied: committed.portfolioSegmentsApplied }
        : {}),
      ...(revisionId ? { revisionId } : {}),
      ...(!changed ? { noChanges: true } : {}),
      ...(committed?.unboundCast?.length ? { unboundCast: committed.unboundCast } : {}),
    };
  }).immediate());
}
