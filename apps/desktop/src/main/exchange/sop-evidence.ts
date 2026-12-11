import type Database from 'better-sqlite3';
import { CharacterService } from '@hairuibo/character-core';
import {
  characterLookScenes,
  characterProfileTierFromMetadata,
  EXCHANGE_SOP_STAGES,
  EXCHANGE_SOP_VERSION,
  inferCharacterProfileTier,
  type BreakpointCursor,
  type CharacterProfileTier,
} from '@hairuibo/shared-types';
import { WritingNoteService } from '@hairuibo/story-engine';
import type { VideoPreparationView } from '@hairuibo/ipc-contracts';
import type { ExchangeResumeContext } from '../../shared/gemini-exchange';
import { readVideoPreparation, readWorkProductionEvidence } from '../ipc/video-preparation';
import { readExchangeSnapshot, type ExchangeSnapshot } from './export-creative-pack';
type StageId = typeof EXCHANGE_SOP_STAGES[number];
type StageStatus = 'complete' | 'incomplete' | 'pending' | 'blocked';
export interface SopStageEvidence {
  readonly id: StageId;
  readonly status: StageStatus;
  readonly missingSlots: string[];
  readonly evidenceIds: string[];
}
export interface SopEvidence {
  readonly stages: SopStageEvidence[];
  readonly completedSopStages: StageId[];
  readonly earliestIncompleteSopStage: StageId | null;
  readonly missingSlotsToFill: string[];
}
const textValue = (value: unknown): string | null =>
  typeof value === 'string' ? value.trim().slice(0, 4000) || null : null;
function meaningful(value: unknown): boolean {
  const text = textValue(value);
  return text !== null && !/^(?:待定|待填写|待确认|未知|未确定|TBD|N\/A)$/iu.test(text);
}
function record(raw: unknown): Readonly<Record<string, unknown>> {
  if (typeof raw === 'string') {
    try { return record(JSON.parse(raw) as unknown); } catch { return {}; }
  }
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw)
    ? raw as Readonly<Record<string, unknown>> : {};
}
function missingFields(fields: Readonly<Record<string, unknown>>, prefix: string): string[] {
  return Object.entries(fields).flatMap(([field, value]) => meaningful(value) ? [] : [`${prefix}·${field}`]);
}
const SCENE_ASSET_FIELDS = ['doorWindowOrientation', 'keyLightPosition', 'landmarkProps', 'colorAndMaterial'];
const PROP_ASSET_FIELDS = ['holderCharacterName', 'styleAndEra', 'material', 'scaleProportion', 'physicalState'];
export interface SopAssetPlan {
  readonly id: string;
  readonly kind: 'SCENE' | 'PROP';
  readonly name: string;
  readonly fields: Record<string, string | null>;
  readonly sceneIds: string[];
  readonly media: { assetId: string; role: string; type: string; source: string | null; upscaleStatus: string | null }[];
}
export function readSopAssetPlans(db: Database.Database, projectId: string, storyId: string): SopAssetPlan[] {
  const entries = db.prepare(`SELECT id, library_key AS kind, name, fields_json AS data FROM t_work_entry
    WHERE project_id = ? AND work_id = ? AND library_key IN ('SCENE', 'PROP') ORDER BY id`)
    .all(projectId, storyId) as { id: string; kind: SopAssetPlan['kind']; name: string; data: string }[];
  const linkedMedia = db.prepare(`SELECT a.id AS assetId, r.role, a.type,
    CASE WHEN json_valid(r.context) THEN json_extract(r.context, '$.source') END AS source,
    CASE WHEN json_valid(r.context) THEN json_extract(r.context, '$.upscale.status') END AS upscaleStatus
    FROM t_asset_reference AS r
    JOIN t_asset AS a ON a.id = r.asset_id AND a.project_id = r.project_id
    JOIN t_asset_version AS v ON v.id = a.current_version_id AND v.asset_id = a.id
    WHERE r.project_id = ? AND r.target_id = ? AND r.target_type = 'WORK_ENTRY'
      AND a.deleted_at IS NULL AND a.lifecycle_state = 'ACTIVE' AND a.health_state IN ('HEALTHY', 'UNKNOWN')
    ORDER BY r.created_at, r.id`);
  const noteBindings = db.prepare(
    `SELECT scene_id AS sceneId FROM t_wd_note
     WHERE project_id = ? AND story_id = ? AND origin = 'IMPORTED' AND title = ? AND scene_id IS NOT NULL`,
  );
  return entries.map((entry) => {
    const data = record(entry.data);
    const sceneSet = new Set<string>();
    try {
      const ids: unknown = JSON.parse(textValue(data['boundSceneRefs']) ?? '[]');
      if (Array.isArray(ids)) {
        for (const id of ids) if (typeof id === 'string' && id !== '') sceneSet.add(id);
      }
    } catch {
      // A legacy or corrupt field cannot prove a scene binding.
    }
    for (const row of noteBindings.all(projectId, storyId, '视觉资产设计：' + entry.id) as { sceneId: string }[]) {
      if (row.sceneId) sceneSet.add(row.sceneId);
    }
    const sceneIds = [...sceneSet];
    const columns = entry.kind === 'SCENE' ? SCENE_ASSET_FIELDS : PROP_ASSET_FIELDS;
    const fields = Object.fromEntries(
      ['geminiAssetKey', 'planStatus', 'existingAssetId', 'sceneDbId', 'referenceTitle', ...columns]
        .map((name) => [name, textValue(data[name])]),
    );
    return { id: entry.id, kind: entry.kind, name: entry.name, fields, sceneIds,
      media: linkedMedia.all(projectId, entry.id) as SopAssetPlan['media'] };
  });
}
function stage(id: StageId, missingSlots: string[], evidenceIds: string[], state?: StageStatus): SopStageEvidence {
  return { id, status: state ?? (missingSlots.length ? 'incomplete' : 'complete'),
    missingSlots, evidenceIds: [...new Set(evidenceIds)] };
}
function summarize(stages: SopStageEvidence[]): SopEvidence {
  return {
    stages,
    completedSopStages: stages.filter(({ status }) => status === 'complete').map(({ id }) => id),
    earliestIncompleteSopStage: stages.find(({ status }) => status !== 'complete')?.id ?? null,
    missingSlotsToFill: stages.flatMap(({ missingSlots }) => missingSlots).slice(0, 512),
  };
}
export function scriptScenes(snapshot: ExchangeSnapshot) {
  const scenes = snapshot.outline.acts.flatMap((act, actIndex) => {
    let sceneOrder = 0;
    return act.sequences.flatMap(({ scenes }) => scenes.map((scene) => ({
      ...scene, actIndex: actIndex + 1, sceneOrder: ++sceneOrder,
    })));
  });
  const byId = new Map(scenes.map((scene) => [scene.sceneId, scene]));
  const main = snapshot.screenplay.documents.find((doc) => doc.type === 'MAIN');
  const authored = new Map<string, {
    scriptId: string; headingBlockId: string | null; heading: string; narrative: string[];
  }>();
  let previous: string | null = null;
  let unlinked = 0;
  for (const block of main?.blocks ?? []) {
    if (block.type === 'SCENE_HEADING') {
      previous = block.sceneId && byId.has(block.sceneId) && !authored.get(block.sceneId)?.headingBlockId ? block.sceneId : null;
      if (previous && main) authored.set(previous, { scriptId: main.documentId, headingBlockId: block.blockId,
        heading: block.text, narrative: authored.get(previous)?.narrative ?? [] });
      else unlinked++;
    } else if (block.type !== 'NOTE' && meaningful(block.text) && main) {
      const sceneId: string | null = block.sceneId ?? previous;
      if (sceneId && byId.has(sceneId)) {
        const scene = authored.get(sceneId) ?? { scriptId: main.documentId, headingBlockId: null, heading: '', narrative: [] };
        scene.narrative.push(block.text);
        authored.set(sceneId, scene);
        if (sceneId !== previous) unlinked++;
      } else {
        unlinked++;
      }
    }
  }
  return { scenes, authored, main: main?.documentId ?? null, unlinked };
}
export const CORE_APPEARANCE_8_KEYS = [
  'height',
  'bodyType',
  'skinTone',
  'hairStyle',
  'hairColor',
  'face',
  'features',
  'bodyTraits',
] as const;
export const CORE_PERSONALITY_5_KEYS = [
  'strengths',
  'weaknesses',
  'fears',
  'desires',
  'motives',
] as const;
const CORE_PROFILE_DETAIL_KEYS = [
  'gender',
  ...CORE_APPEARANCE_8_KEYS,
  'topWear',
  'bottomWear',
  'shoes',
  'accessories',
  'props',
  ...CORE_PERSONALITY_5_KEYS,
  'speechPace',
  'catchphrase',
  'voiceTimbre',
  'emotionActions',
  'signatureActions',
] as const;
const CORE_EVIDENCE_DIRECT_KEYS = new Set(['gender', 'voiceTimbre', 'speechPace', 'catchphrase']);
const SUPPORT_VISUAL_KEYS = ['face', 'hairStyle', 'topWear'] as const;
export function missingCharacterProfileFieldKeys(
  profileFields: Readonly<Record<string, string | undefined>> | null | undefined,
  tier: CharacterProfileTier,
  appearanceNotes?: string | null,
): string[] {
  const fields = profileFields ?? {};
  if (tier === 'EXTRAS') {
    const hasVisual =
      SUPPORT_VISUAL_KEYS.some((key) => meaningful(fields[key])) || meaningful(appearanceNotes);
    return hasVisual ? [] : ['visualAnchor(face/hairStyle/topWear)'];
  }
  const keys = tier === 'SUPPORT' ? SUPPORT_VISUAL_KEYS : CORE_PROFILE_DETAIL_KEYS;
  return keys.filter((key) => !meaningful(fields[key]));
}
function characterEvidence(db: Database.Database, snapshot: ExchangeSnapshot) {
  const { projectId } = snapshot;
  const service = new CharacterService(db);
  const events = db.prepare(`SELECT p.character_id AS id, e.id AS evidenceId
    FROM t_character_timeline_event_participant p
    JOIN t_character_timeline_event e ON e.id = p.event_id AND e.project_id = p.project_id
    WHERE e.project_id = ?`).all(projectId) as { id: string; evidenceId: string }[];
  const missing = [];
  const evidence = snapshot.characters.drafts.filter((note) => meaningful(note.body)).map((note) => note.id);
  if (!evidence.length) missing.push('characterPatches·写作台人物草稿');
  if (!snapshot.characters.formal.length) missing.push('characterPatches·正式角色库');
  const looks = new Map<string, ReturnType<CharacterService['listStates']>>();
  for (const entry of snapshot.characters.formal) {
    const states = service.listStates(projectId, entry.characterId);
    const base = service.getEffectiveProfile(projectId, entry.characterId);
    const fields = base.profileFields ?? {};
    const defaultState = states.find((state) => state.id === entry.defaultStateId);
    const voice = record(record(defaultState?.metadata)['geminiVoiceProfile']);
    const storedTier = characterProfileTierFromMetadata(defaultState?.metadata);
    const effectiveTier: CharacterProfileTier =
      storedTier ?? (entry.role ? inferCharacterProfileTier({ roleLabel: entry.role }) : 'CORE');
    const prefix = `characterPatches·${entry.name}`;
    evidence.push(entry.characterId, ...states.map((state) => state.id),
      ...events.filter((event) => event.id === entry.characterId).map((event) => event.evidenceId));
    looks.set(entry.characterId, states);
    if (effectiveTier === 'EXTRAS') {
      missing.push(...missingFields({
        name: entry.name,
        identity: entry.identity ?? entry.positioning,
      }, prefix));
      if (missingCharacterProfileFieldKeys(fields, 'EXTRAS', entry.appearanceNotes).length > 0) {
        missing.push(`${prefix}·coreVisualAnchor`);
      }
      continue;
    }
    if (effectiveTier === 'SUPPORT') {
      missing.push(...missingFields({
        name: entry.name,
        identity: entry.identity ?? entry.positioning,
        face: fields['face'],
        hairStyle: fields['hairStyle'],
        topWear: fields['topWear'],
      }, prefix));
      continue;
    }
    missing.push(...missingFields({
      name: entry.name, gender: fields['gender'], age: entry.age, identity: entry.identity,
      subtitleTag: entry.role, background: entry.background ?? entry.biography, coreGoal: entry.goal,
      relationships: entry.relationships.length ? '已保存' : base.baseRelationshipNotes,
      personality: entry.personality, speechStyle: entry.speechStyle,
      'voiceProfile.timbre': voice['timbre'] ?? fields['voiceTimbre'], 'voiceProfile.pace': voice['pace'] ?? fields['speechPace'],
      'voiceProfile.habitualTone': voice['habitualTone'], 'voiceProfile.catchphrase': voice['catchphrase'] ?? fields['catchphrase'],
    }, prefix));
    for (const key of missingCharacterProfileFieldKeys(fields, 'CORE')) {
      if (CORE_EVIDENCE_DIRECT_KEYS.has(key)) continue;
      missing.push(`${prefix}·profileFields.${key}`);
    }
    if (!entry.characterBehaviors.length) missing.push(`${prefix}·characterBehaviors`);
    if (!events.some((event) => event.id === entry.characterId)) missing.push(`${prefix}·timelineEvents`);
    const wardrobe = states.filter((state) => record(state.metadata)['geminiExchangeLook']);
    if (!wardrobe.length) missing.push(`${prefix}·sceneLooks`);
    for (const state of wardrobe) {
      const look = record(record(state.metadata)['geminiExchangeLook']);
      const profile = record(look['profileFields']);
      const continuation = record(look['continuityState']);
      const label = `${prefix}·${state.name}`;
      missing.push(...missingFields(Object.fromEntries([
        'face', 'body', 'hairstyle', 'topWear', 'bottomWear', 'shoes', 'accessories', 'carriedItems', 'appearanceNotes',
      ].map((key) => [key, profile[key]])), label));
      if (!Number.isInteger(continuation['dayIndex'])) missing.push(`${label}·dayIndex`);
      missing.push(...missingFields(Object.fromEntries(['weatherState', 'generalState', 'damageState', 'injuryState']
        .map((key) => [key, continuation[key]])), label));
    }
  }
  return { stage: stage('SOP-04', missing, evidence), looks };
}
function stage02to03(snapshot: ExchangeSnapshot) {
  const brief = snapshot.brief;
  const synopsis = textValue(brief.synopsis);
  const briefMissing = missingFields({
    title: brief.title, genre: brief.genre, tone: brief.tone, synopsis,
    coreTheme: brief.coreTheme, coreConflict: brief.coreConflict,
  }, 'briefPatch');
  if (!(snapshot.formatTrack === 'SHORT_DRAMA' ? brief.targetEpisodeCount : brief.targetDurationMinutes))
    briefMissing.push('briefPatch·目标篇幅');
  if (snapshot.formatTrack === 'SHORT_DRAMA' && synopsis && synopsis.split(/\r?\n\s*\r?\n/u).length < 2)
    briefMissing.push('briefPatch·两段式短剧梗概');
  const missingWorld = snapshot.worldBible.sections.flatMap((section) =>
    (section.sectionId === 'continuity' ? meaningful(section.fields['invariants'])
      : Object.values(section.fields).some(meaningful))
      ? [] : [`worldBiblePatch·${section.title}`]);
  return [
    stage('SOP-02', briefMissing, [snapshot.storyId]),
    stage('SOP-03', missingWorld, snapshot.worldBible.sections.flatMap((section) => section.entryId ? [section.entryId] : [])),
  ];
}
function stage05to07(db: Database.Database, snapshot: ExchangeSnapshot, scripts: ReturnType<typeof scriptScenes>) {
  const { scenes, authored, main, unlinked } = scripts;
  const meta = new Map(snapshot.sopContext.scenes.map((scene) => [scene.sceneId, scene]));
  const shortDrama = snapshot.formatTrack === 'SHORT_DRAMA';
  const outlineMissing = [];
  const scriptMissing = [];
  const plansMissing = [];
  if (!snapshot.outline.acts.length) outlineMissing.push('outlinePatch·幕或集');
  const targetEpisodes = snapshot.brief.targetEpisodeCount;
  if (shortDrama && targetEpisodes && snapshot.outline.acts.length < targetEpisodes)
    outlineMissing.push(`outlinePatch·已建 ${snapshot.outline.acts.length} / ${targetEpisodes} 集，需补齐目标集数`);
  for (const [index, act] of snapshot.outline.acts.entries())
    if (!act.sequences.some((sequence) => sequence.scenes.length))
      outlineMissing.push(`outlinePatch·${act.title || `第 ${index + 1} ${shortDrama ? '集' : '幕'}`}·分场`);
  if (shortDrama && !snapshot.outline.phaseSummaries.some((note) => meaningful(note.body)))
    outlineMissing.push('outlinePatch·分阶段大纲与卡点');
  if (!scenes.length) {
    outlineMissing.push('outlinePatch·分场');
    scriptMissing.push('screenplayPatches·已绑定分场的主剧本');
    plansMissing.push('assetPlanPatches·已绑定真实分场的场景／道具卡');
  }
  const versionIds = main ? (db.prepare('SELECT id FROM t_script_version WHERE document_id = ? ORDER BY version_number')
    .all(main) as { id: string }[]).map(({ id }) => id) : [];
  if (scenes.length && !versionIds.length) scriptMissing.push('screenplayPatches·保存版本记录');
  if (unlinked) scriptMissing.push(`screenplayPatches·${unlinked} 条正文或场头未绑定真实分场`);
  const outlineEvidence = snapshot.outline.acts.map((act) => act.actId);
  const scriptEvidence = [...versionIds];
  const plansEvidence = [];
  for (const scene of scenes) {
    const label = scene.title ?? scene.sceneId;
    const details = meta.get(scene.sceneId);
    const anchor = details?.spatialAnchor;
    outlineEvidence.push(scene.sceneId, ...scene.beats.map((beat) => beat.beatId));
    outlineMissing.push(...missingFields({
      sceneCode: details?.sceneCode, title: scene.title, location: scene.location, intExt: details?.intExt,
      timeOfDay: scene.timeOfDay, summary: scene.summary, purpose: scene.purpose,
      north: anchor?.north, south: anchor?.south, east: anchor?.east, west: anchor?.west,
    }, `outlinePatch·${label}`));
    if (scene.beats.filter((beat) => meaningful(beat.content) || meaningful(beat.title)).length < 3)
      outlineMissing.push(`outlinePatch·${label}·至少 3 条已保存节拍`);
    const script = authored.get(scene.sceneId);
    if (script?.headingBlockId && script.narrative.length) scriptEvidence.push(script.headingBlockId);
    else scriptMissing.push(`screenplayPatches·${label}·绑定正文`);
    const requirements = snapshot.screenplay.requirements.filter((note) => note.anchorId === scene.sceneId);
    const wardrobe = snapshot.sopContext.wardrobeRequirements.some((note) => note.anchorId === scene.sceneId);
    const continuity = snapshot.sopContext.productionContinuity.find((note) => note.anchorId === scene.sceneId);
    const checks = record(record(continuity?.body)['continuityCheck']);
    const workText = script?.narrative.join('\n') ?? '';
    for (const kind of ['场景需求', '道具需求', '服装绑定']) {
      if (requirements.some((note) => note.title?.startsWith(kind + '：')) || (kind === '服装绑定' && wardrobe) ||
          new RegExp(`(?:^|\\n)(?:△\\s*)?${kind}[：:][^\\n]+`, 'u').test(workText)) continue;
      scriptMissing.push(`screenplayPatches·${label}·${kind}`);
    }
    scriptMissing.push(...missingFields({
      characterGoals: checks['characterGoals'], previousSceneCarryover: checks['previousSceneCarryover'],
      informationBoundary: checks['informationBoundary'],
    }, `screenplayPatches·${label}·连续性`));
    const assetPlans = snapshot.assetPlans.filter((plan) => plan.sceneIds.includes(scene.sceneId));
    if (meaningful(scene.location) && !assetPlans.some((plan) => plan.kind === 'SCENE'))
      plansMissing.push(`assetPlanPatches·${label}·场景设计卡`);
    const propRequirements = requirements.filter((note) => note.title?.startsWith('道具需求：'));
    for (const requirement of propRequirements) {
      const name = requirement.title?.slice('道具需求：'.length).trim();
      if (name && !assetPlans.some((plan) => plan.kind === 'PROP' && plan.name === name))
        plansMissing.push(`assetPlanPatches·${label}·道具设计卡：${name}`);
    }
  }
  for (const plan of snapshot.assetPlans) {
    const prefix = `assetPlanPatches·${plan.name}`;
    const fields = plan.kind === 'SCENE' ? SCENE_ASSET_FIELDS : PROP_ASSET_FIELDS;
    plansEvidence.push(plan.id);
    if (!plan.sceneIds.length || plan.sceneIds.some((sceneId) => !meta.has(sceneId))) plansMissing.push(`${prefix}·真实分场绑定`);
    if (!['reuse', 'new', 'supplement_image'].includes(plan.fields['planStatus'] ?? '')) plansMissing.push(`${prefix}·planStatus`);
    plansMissing.push(...missingFields(Object.fromEntries(fields.map((field) => [field, plan.fields[field]])), prefix));
  }
  if (!snapshot.sopContext.referenceCitations.some((note) => {
    try {
      const citations: unknown = JSON.parse(note.body);
      return Array.isArray(citations) && citations.some((value: unknown) => {
        const item = record(value);
        return meaningful(item['table']) && typeof item['id'] === 'number' && item['id'] > 0;
      });
    } catch { return false; }
  })) plansMissing.push('referenceCitations·资料引用');
  return [
    stage('SOP-05', outlineMissing, outlineEvidence),
    stage('SOP-06', scriptMissing, scriptEvidence),
    stage('SOP-07', plansMissing, plansEvidence),
  ];
}
function stage08to10(
  db: Database.Database,
  snapshot: ExchangeSnapshot,
  looks: ReturnType<typeof characterEvidence>['looks'],
  scripts: ReturnType<typeof scriptScenes>,
  preparedWork?: VideoPreparationView['work'] | null,
) {
  const { projectId, storyId, assetPlans } = snapshot;
  const production = readWorkProductionEvidence(db, projectId, storyId);
  const prepared = preparedWork !== undefined ? preparedWork : readVideoPreparation(db, projectId, storyId, production).work;
  const savedMedia = db.prepare(`SELECT a.id AS assetId, r.role, a.type,
    CASE WHEN json_valid(r.context) THEN json_extract(r.context, '$.source') END AS source,
    CASE WHEN json_valid(r.context) THEN json_extract(r.context, '$.upscale.status') END AS upscaleStatus
    FROM t_asset_reference r
    JOIN t_asset a ON a.id = r.asset_id AND a.project_id = r.project_id
    JOIN t_asset_version v ON v.id = a.current_version_id AND v.asset_id = a.id
    WHERE r.project_id = ? AND r.target_type = 'CHARACTER_STATE' AND r.target_id = ?
      AND a.deleted_at IS NULL AND a.lifecycle_state = 'ACTIVE' AND a.health_state IN ('HEALTHY', 'UNKNOWN')
    ORDER BY a.id`);
  const roleCheck = ['TURNAROUND', 'FACE_CLOSEUP', 'PORTRAIT', 'SIDE_VIEW', 'BACK_VIEW'];
  const mediaEvidence: string[] = [];
  const mediaMissing: string[] = [];
  if (!looks.size && !assetPlans.length) mediaMissing.push('多模态·先完成角色与视觉规划');
  for (const character of snapshot.characters.formal) {
    const label = `多模态·${character.name}`;
    const states = looks.get(character.characterId) ?? [];
    let voicePair = false;
    for (const state of states) {
      const refs = savedMedia.all(projectId, state.id) as SopAssetPlan['media'];
      const images = refs.filter((ref) => ref.type === 'IMAGE');
      mediaEvidence.push(...refs.map((ref) => ref.assetId));
      if (refs.some((ref) => ref.type === 'AUDIO' && ref.role === 'VOICE_SAMPLE') &&
          images.some((ref) => ref.role === 'VOICEPRINT')) voicePair = true;
      const wardrobe = record(state.metadata)['geminiExchangeLook'];
      if (state.id !== character.defaultStateId && !wardrobe && !images.length) continue;
      const prefix = `${label}·${state.name}`;
      for (const role of roleCheck) {
        if (!images.some((ref) => ref.role === role)) mediaMissing.push(`${prefix}·${role}`);
      }
      if (!images.some((ref) => ref.source === 'nano-refined-sheet')) mediaMissing.push(`${prefix}·Nano 精修`);
      if (!images.some((ref) => ref.upscaleStatus === 'complete' || ref.source?.includes('upscaled')))
        mediaMissing.push(`${prefix}·超分`);
    }
    if (!voicePair) mediaMissing.push(`${label}·声线音频、声纹图和角色绑定`);
  }
  for (const plan of assetPlans) {
    const images = plan.media.filter((ref) => ref.type === 'IMAGE');
    mediaEvidence.push(...images.map((ref) => ref.assetId));
    if (!images.length) mediaMissing.push(`多模态·${plan.name}·原图`);
    if (!images.some((ref) => ref.source === 'nano-refined-reference')) mediaMissing.push(`多模态·${plan.name}·Nano 精修`);
    if (!images.some((ref) => ref.upscaleStatus === 'complete' || ref.source?.includes('upscaled')))
      mediaMissing.push(`多模态·${plan.name}·超分`);
  }
  const segmentEvidence: string[] = [];
  const segmentMissing: string[] = [];
  if (!scripts.scenes.length) segmentMissing.push('导演提示词·先保存制作分场');
  for (const scene of scripts.scenes) {
    const actual = prepared?.scenes.find((row) => row.id === scene.sceneId);
    const label = scene.title ?? scene.sceneId;
    if (!actual?.segments.length) segmentMissing.push(`导演提示词·${label}·尚未确认分段`);
    for (const segment of actual?.segments ?? []) {
      segmentEvidence.push(segment.id);
      const prefix = `导演提示词·${label}·第 ${segment.order} 段`;
      if (segment.prompt !== 'ready') segmentMissing.push(`${prefix}·实际采用的提示词版本`);
      if (segment.materialReview || segment.materialGaps.length || segment.castReview ||
          segment.characters.some((char) => !char.linked))
        segmentMissing.push(`${prefix}·场景／道具和角色造型确认绑定`);
    }
  }
  const resultRows = production.results;
  const mediaExists = db.prepare(`SELECT a.id FROM t_asset a JOIN t_asset_version v ON v.asset_id = a.id
    WHERE a.project_id = ? AND a.id = ? AND v.id = ? AND a.type = 'VIDEO' AND a.deleted_at IS NULL
      AND a.lifecycle_state = 'ACTIVE' AND a.health_state IN ('HEALTHY', 'UNKNOWN')`);
  const results = resultRows.filter((row) => row.status === 'SUCCEEDED' && row.assetId && row.assetVersionId &&
    mediaExists.get(projectId, row.assetId, row.assetVersionId));
  const executionIds = production.generationSegments
    .flatMap((row) => [row.generationSegmentId, row.coreGenerationSegmentId]);
  const tasks = executionIds.length ? db.prepare(`SELECT id, status FROM t_execution_task
    WHERE project_id = ? AND generation_segment_id IN (SELECT value FROM json_each(?)) ORDER BY id`)
    .all(projectId, JSON.stringify(executionIds)) as { id: string; status: string }[] : [];
  const queued = tasks.filter((task) => ['READY', 'RUNNING', 'PROCESSING_OUTPUT'].includes(task.status));
  return [
    stage('SOP-08', mediaMissing, mediaEvidence, mediaMissing.length && !mediaEvidence.length ? 'blocked' : undefined),
    stage('SOP-09', segmentMissing, [...segmentEvidence, ...snapshot.stagedPrompts.map((note) => note.id)],
      segmentMissing.length && snapshot.stagedPrompts.length ? 'pending' : undefined),
    stage('SOP-10', results.length ? [] : [queued.length ? '视频正在队列中，等待已入库成片' : '缺少真实视频任务／入库成片'],
      [...tasks.map((task) => task.id), ...results.map((row) => row.resultId)], results.length ? undefined : queued.length ? 'pending' : 'blocked'),
  ];
}
export function readSopEvidence(
  db: Database.Database,
  projectId: string,
  storyId: string,
  preparedWork?: VideoPreparationView['work'] | null,
  existingSnapshot?: ExchangeSnapshot,
): SopEvidence {
  return db.transaction(() =>
    evidenceFromSnapshot(db, existingSnapshot ?? readExchangeSnapshot(db, projectId, storyId).snapshot, preparedWork),
  )();
}
function writingStages(
  db: Database.Database, snapshot: ExchangeSnapshot,
  scripts: ReturnType<typeof scriptScenes>, characters: ReturnType<typeof characterEvidence>,
) {
  return [
    stage('SOP-01', [], [snapshot.storyId]),
    ...stage02to03(snapshot),
    characters.stage,
    ...stage05to07(db, snapshot, scripts),
  ];
}
export function readLightweightWritingEvidence(db: Database.Database, snapshot: ExchangeSnapshot): SopEvidence {
  return summarize(writingStages(db, snapshot, scriptScenes(snapshot), characterEvidence(db, snapshot)));
}
function evidenceFromSnapshot(
  db: Database.Database,
  snapshot: ExchangeSnapshot,
  preparedWork?: VideoPreparationView['work'] | null,
): SopEvidence {
  const scripts = scriptScenes(snapshot);
  const characters = characterEvidence(db, snapshot);
  return summarize([
    ...writingStages(db, snapshot, scripts, characters),
    ...stage08to10(db, snapshot, characters.looks, scripts, preparedWork),
  ]);
}
function oneValue<T>(values: readonly (T | null)[]): T | null {
  const nonNull = new Set(values.filter((item): item is T => item !== null));
  return nonNull.size === 1 ? [...nonNull][0] ?? null : null;
}
function cursorFromSave(
  db: Database.Database, snapshot: ExchangeSnapshot, evidence: SopEvidence, context?: ExchangeResumeContext,
): BreakpointCursor {
  const { projectId, storyId, formatTrack } = snapshot;
  const { scenes, authored } = scriptScenes(snapshot);
  const firstUnwritten = scenes.findIndex((candidate) => !authored.get(candidate.sceneId)?.narrative.length);
  const next = scenes[firstUnwritten];
  const selected = context?.checkpointSceneId
    ? scenes.find((candidate) => candidate.sceneId === context.checkpointSceneId && authored.get(candidate.sceneId)?.narrative.length)
    : !context && firstUnwritten !== 0 ? scenes.at(firstUnwritten < 0 ? -1 : firstUnwritten - 1) : undefined;
  const scenePointer = (scene: (typeof scenes)[number], heading?: string) => {
    const code = textValue(snapshot.sopContext.scenes.find(({ sceneId }) => sceneId === scene.sceneId)?.sceneCode) ??
      /^\s*(\d+[-—－]\d+)/u.exec(heading ?? '')?.[1] ??
      (formatTrack === 'SHORT_DRAMA' ? `${scene.actIndex}-${scene.sceneOrder}` : `第${scene.actIndex}幕第${scene.sceneOrder}场`);
    return {
      ...(formatTrack === 'SHORT_DRAMA' ? { episodeIndex: scene.actIndex } : { actIndex: scene.actIndex }),
      sceneCode: code.slice(0, 256), sceneId: scene.sceneId,
    };
  };
  const common = {
    sopVersion: EXCHANGE_SOP_VERSION,
    completedSopStages: evidence.completedSopStages,
    earliestIncompleteSopStage: evidence.earliestIncompleteSopStage,
    missingSlotsToFill: evidence.missingSlotsToFill,
    ...(!context && next ? { nextUnwrittenPointer: scenePointer(next, authored.get(next.sceneId)?.heading) } : {}),
  } as const;
  const fallback = initialBreakpointCursor();
  if (!selected) return { ...fallback, ...common };
  const { sceneId } = selected;
  const screenplay = authored.get(sceneId)!;
  const service = new CharacterService(db);
  const involved = new Set(selected.characterIds);
  const transitionRoles = snapshot.characters.formal.map((character) => {
    const states = service.listStates(projectId, character.characterId);
    const active = states.find((state) => {
      const look = record(record(state.metadata)['geminiExchangeLook']);
      if (Array.isArray(look['boundSceneRefs']) && look['boundSceneRefs'].includes(sceneId)) return true;
      try {
        return characterLookScenes(state.metadata).some(
          (binding) => binding.scriptId === screenplay.scriptId && binding.headingBlockId === screenplay.headingBlockId,
        );
      } catch { return false; }
    });
    if (!active && !involved.has(character.characterId)) return null;
    const state = active ?? states.find((item) => item.id === character.defaultStateId);
    const metadata = record(state?.metadata);
    const clothing = record(metadata['geminiExchangeLook']);
    const continuity = record(clothing['continuityState']);
    const dayIndex = continuity['dayIndex'];
    const descriptions = [
      ['状态', continuity['generalState']],
      ['污损', continuity['damageState']],
      ['伤势', continuity['injuryState']],
    ].flatMap(([label, value]) => textValue(value) ? [`${label}：${textValue(value)}`] : []);
    const emotion = textValue(continuity['emotionalCarryover']) ?? textValue(metadata['emotionalCarryover']);
    return {
      day: typeof dayIndex === 'number' && Number.isSafeInteger(dayIndex) && dayIndex >= 0 ? dayIndex : null,
      weather: textValue(continuity['weatherState']) ?? textValue(metadata['weather']),
      value: {
        characterId: character.characterId, name: character.name,
        activeLookKey: textValue(clothing['lookKey']) ?? state?.id ?? null,
        location: textValue(continuity['location']) ?? textValue(selected.location),
        damageAndInjury: textValue(descriptions.join('；')),
        emotionalCarryover: emotion,
      },
    };
  }).filter((item) => item !== null).slice(0, 1000);
  const notes = new WritingNoteService(db).list(projectId, storyId);
  const sceneNotes = notes.filter((note) => note.anchorType === 'SCENE' && note.anchorId === sceneId);
  const continuity = record(sceneNotes.find((note) => note.title === '剧本连续性检查：Gemini')?.body);
  const savedCheck = record(continuity['continuityCheck']);
  const explicitBoundary = textValue(savedCheck['informationBoundary']);
  const ledger = sceneNotes.filter((note) => /^(?:已知事实|已知信息|信息边界)(?:[：:]|$)/u.test(note.title ?? ''))
    .flatMap((note) => textValue(note.body) ? [textValue(`[场次笔记·${note.title}] ${note.body}`)!] : []);
  if (explicitBoundary) ledger.push(textValue(`[场次连续性检查] ${explicitBoundary}`)!);
  const hooks = sceneNotes.filter((note) => /^(?:未解悬念|集尾钩子|未回收线索)(?:[：:]|$)/u.test(note.title ?? ''))
    .flatMap((note) => textValue(note.body) ? [textValue(`[场次笔记·${note.title}] ${note.body}`)!] : []);
  const hookType = textValue(continuity['cliffhangerType']);
  const tail = screenplay.narrative.at(-1);
  if (hookType && tail && continuity['isEpisodeEnd'] === true)
    hooks.push(textValue(`[已保存集尾·${hookType}；末段原文] ${tail}`)!);
  return {
    ...common,
    lastCompletedPointer: scenePointer(selected, screenplay.heading),
    carryoverState: {
      storyDayIndex: oneValue(transitionRoles.map((role) => role.day)),
      weather: oneValue(transitionRoles.map((role) => role.weather)),
      characterStates: transitionRoles.map((role) => role.value),
      knownFactsLedger: ledger.slice(0, 512),
      unresolvedHooks: hooks.slice(0, 512),
    },
  };
}
export function readBreakpointCursor(
  db: Database.Database, projectId: string, storyId: string, context?: ExchangeResumeContext,
  existingSnapshot?: ExchangeSnapshot, existingEvidence?: SopEvidence,
): BreakpointCursor {
  return db.transaction(() => {
    const snapshot = existingSnapshot ?? readExchangeSnapshot(db, projectId, storyId).snapshot;
    return cursorFromSave(db, snapshot, existingEvidence ?? evidenceFromSnapshot(db, snapshot), context);
  })();
}
export function initialBreakpointCursor(): BreakpointCursor {
  return {
    sopVersion: EXCHANGE_SOP_VERSION,
    completedSopStages: [],
    earliestIncompleteSopStage: 'SOP-01',
    missingSlotsToFill: ['SOP-01·确认新作品的标题、电影或短剧赛道与创作方向'],
    lastCompletedPointer: null,
    carryoverState: { storyDayIndex: null, weather: null, characterStates: [], knownFactsLedger: [], unresolvedHooks: [] },
  };
}
