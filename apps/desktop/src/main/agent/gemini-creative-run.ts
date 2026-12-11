import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import {
  CHARACTER_PROFILE_FIELDS,
  creativeMcpPatchesSchema,
  inferCharacterProfileTier,
  resolveEffectiveBehaviorsForState,
  type CreativeReplyPatches,
} from '@hairuibo/shared-types';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import type { CreativeAutoDriver, CreativeRunDriver, GeminiRunControl, GeminiRunPhase, GeminiRunStatus } from '../../shared/gemini-creative-run';
import { writingTrackGuidance } from '../../shared/writing-track-guidance';
import { worldPatchFields } from '../exchange/apply-patches';
import { creativeKnowledge } from '../exchange/creative-knowledge';
import { creativeSha } from '../exchange/creative-pack-contract';
import { creativePatchIds, exchangeRevision } from '../exchange/exchange-review';
import { readExchangeSnapshot, type ExchangeSnapshot } from '../exchange/export-creative-pack';
import { normalizeCharacterProfileFields } from '../exchange/character-profile-normalize';
import {
  CORE_APPEARANCE_8_KEYS,
  CORE_PERSONALITY_5_KEYS,
  scriptScenes,
} from '../exchange/sop-evidence';
import type { ReferenceLibrary } from '../reference-library/reference-library';
import { AgentError, creativeRunBriefSchema as begin } from './contracts';
import { invokeCreativeWork } from './creative-work';
import { queueProjectMutation } from '../ipc/project-mutation-queue';
const jobId = z.string().uuid();
const text = (limit: number) => z.string().trim().min(1).max(limit);
const ledgerFields = z.record(text(100), text(220)).refine((value) => Object.keys(value).length <= 18);
const ledgerSchema = z.object({
  storyTimeLabel: text(100), epistemicState: ledgerFields, propHolders: ledgerFields, wardrobeAndInjury: ledgerFields,
}).strict();
const auditSchema = z.object({
  summary: text(300),
  issues: z.array(z.object({ sceneId: jobId, note: text(250) }).strict()).max(12),
}).strict();
const sceneCastSchema = z.object({
  sceneRef: text(256), names: z.array(text(120)).max(18), dayIndex: z.number().int().min(0).max(10_000),
}).strict();
const batchTimeLimit = 130_000;
export const geminiRunDefinition = {
  description: 'Use this one tool throughout full-draft creation. Do not call report_creative_progress or agent_context between steps. Call start once with a new title, format, brief and planned counts. Generate only the returned step and submit it with its operationId. Use the next step returned by submit directly. At a checkpoint stop and report the saved progress in chat. Call its continue action only after the user asks to continue. After interruption call list, then next with the original jobId to retrieve its saved step or checkpoint. Outline submits up to six scenes plus sceneCast for each; scene submits one bound screenplay patch and the continuity ledger. With preserveScreenplay, submit only the ledger and any requested sceneCast. With needsSceneCast, send one entry using the real scene ID. Audit submits only an audit report. Correct failed validation up to three times, then report the blocker. Stop on pause or a stale draft revision, and report the workstation reconciliation status if returned by list.',
  schema: z.object({
    action: z.enum(['list', 'start', 'next', 'submit', 'continue']),
    jobId: jobId.optional(),
    ...begin.partial().shape,
    operationId: jobId.optional(),
    patches: creativeMcpPatchesSchema.optional(),
    sceneCast: z.array(sceneCastSchema).max(6).optional(),
    ledger: ledgerSchema.optional(),
    audit: auditSchema.optional(),
  }).strict(),
  readOnly: false,
};
type Input = z.infer<typeof geminiRunDefinition.schema>;
type Ledger = z.infer<typeof ledgerSchema>;
type Issue = z.infer<typeof auditSchema>['issues'][number];
type SceneCast = Omit<z.infer<typeof sceneCastSchema>, 'sceneRef'>;
type RunScene = { id: string; title: string; actId: string; names: SceneCast['names'] | null; dayIndex: number | null };
type Step = {
  operationId: string; phase: Exclude<GeminiRunPhase, 'complete'>; label: string;
  sceneId?: string; actId?: string; limit?: number; directorNotes: string[]; retake?: boolean;
  preserveScreenplay?: boolean; needsSceneCast?: boolean;
  characterId?: string; characterName?: string; defaultStateId?: string; maxBehaviors?: number; maxLooks?: number;
};
export type CreativeRunStep = Step & { context: unknown };
export type CreativeRunResult = {
  job?: GeminiRunStatus; jobs?: GeminiRunStatus[]; step?: CreativeRunStep; reused?: boolean;
  checkpoint?: { committed: number; instruction: string; continue: { action: 'continue'; jobId: string; operationId: string } };
};
type DeepenQueueItem = { characterId: string; name: string; defaultStateId: string };
type Run = z.infer<typeof begin> & {
  id: string; ownerId: string; storyId: string | null; revision: number | null;
  status: Exclude<GeminiRunStatus['status'], 'stopped'>; step: Step | null; completedCharacters: number;
  castMode?: 'legacy' | 'tiered';
  deepenQueue?: DeepenQueueItem[];
  deepenedCharacters?: string[];
  scenes: RunScene[];
  completed: string[]; ledger: Record<string, Ledger>; audits: Record<string, string>;
  auditRound: Record<string, number>; retakes: Issue[]; notes: string[]; auditNote?: string;
  last?: { operationId: string; fingerprint: string };
  batchCommitted?: number; checkpointId?: string; lastContinuationId?: string;
  batchStartedAt?: number;
  stepIssuedAt?: number;
  driver?: CreativeRunDriver;
  lastError?: string;
  protectedScenes?: string[];
};
function stop(message: string): never {
  throw new AgentError('GEMINI_RUN_INVALID', message);
}
function parseStoredJson<T>(value: string, field: string, id?: string): T | null {
  try {
    return JSON.parse(value) as T;
  } catch {
    console.warn('[gemini-creative-run] Skipping corrupt JSON', { field, id });
    return null;
  }
}
function readRun(db: Database.Database, projectId: string, id: string): Run {
  const row = db.prepare('SELECT state_json FROM t_gemini_creative_run WHERE project_id = ? AND id = ?')
    .get(projectId, id) as { state_json: string } | undefined;
  return row ? parseStoredJson<Run>(row.state_json, 'state_json', id) ?? stop('创作任务记录已损坏。') : stop('当前项目中找不到该创作任务。');
}
function writeRun(db: Database.Database, projectId: string, run: Run): void {
  db.prepare(`INSERT INTO t_gemini_creative_run (id, project_id, state_json, updated_at)
    VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at
    WHERE t_gemini_creative_run.project_id = excluded.project_id`)
    .run(run.id, projectId, JSON.stringify(run), new Date().toISOString());
}
function resolveCastMode(run: Run): 'legacy' | 'tiered' {
  if (run.castMode) return run.castMode;
  if (run.completedCharacters > 0 && !run.deepenQueue) return 'legacy';
  return run.characterCount > 2 ? 'tiered' : 'legacy';
}
function nextPhase(run: Run): GeminiRunPhase {
  if (run.status === 'done' || run.status === 'discarded') return 'complete';
  if (!run.storyId) return 'foundation';
  if (resolveCastMode(run) === 'legacy') {
    if (run.completedCharacters < run.characterCount) return 'cast';
  } else {
    if (run.completedCharacters < run.characterCount) return 'cast_skeleton';
    const deepened = new Set(run.deepenedCharacters ?? []);
    if ((run.deepenQueue ?? []).some((item) => !deepened.has(item.characterId))) {
      return 'character_deepen';
    }
  }
  if (run.scenes.length < run.sceneCount) return 'outline';
  const act = run.scenes.find(({ actId }) => !Object.hasOwn(run.audits, actId))?.actId;
  if (!act) return 'complete';
  if (run.retakes.some((issue) => run.scenes.some((scene) => scene.id === issue.sceneId && scene.actId === act)) ||
      run.scenes.some((scene) => scene.actId === act && !run.ledger[scene.id])) return 'scene';
  return 'audit';
}
function status(run: Run, updatedAt?: string): GeminiRunStatus {
  const waitingSince = run.status === 'active' && (!run.driver || run.driver === 'gemini_mcp') &&
    run.step && !run.checkpointId ? run.stepIssuedAt ?? Date.parse(updatedAt ?? '') : NaN;
  return {
    id: run.id, title: run.title, storyId: run.storyId, status: run.status, phase: run.step?.phase ?? nextPhase(run),
    sceneCount: run.sceneCount, completedScenes: run.completed.length, stepLabel: run.step?.label,
    auditNote: run.auditNote, queuedNotes: run.notes.length,
    driver: run.driver ?? 'gemini_mcp',
    ...(Number.isFinite(waitingSince) ? { waitingSince } : {}),
    ...(run.lastError ? { lastError: run.lastError } : {}),
    ...(run.checkpointId ? { batchPaused: true } : {}),
    scenes: run.scenes.map(({ id, title }) => ({ id, title, written: run.completed.includes(id) })),
  };
}
function prepareStep(run: Run, snapshot: ExchangeSnapshot | null): void {
  if (run.status !== 'active' || run.checkpointId) return;
  if (!run.step) {
    run.step = assign(run, snapshot);
    run.stepIssuedAt = run.step ? Date.now() : undefined;
  }
  if (!run.step) run.status = 'done';
}
function presentRun(run: Run, snapshot: ExchangeSnapshot | null, library?: ReferenceLibrary | null): CreativeRunResult {
  const job = status(run);
  if (run.checkpointId) return { job, checkpoint: { committed: run.batchCommitted ?? 3,
    instruction: 'Report the saved progress in job and stop this turn. Wait for the user to request continuation before calling continue. If paused, first ask the user to resume in the workstation.',
    continue: { action: 'continue', jobId: run.id, operationId: run.checkpointId },
  } };
  if (run.status === 'active' && run.step) return { job, step: { ...run.step, context: contextFor(run, run.step, snapshot, library) } };
  return { job };
}
export function listCreativeRuns(db: Database.Database, projectId: string, includePendingNotes = false, onlyGemini = false): GeminiRunStatus[] {
  const rows = db.prepare(`SELECT id, state_json, updated_at FROM t_gemini_creative_run
    WHERE project_id = ? AND CASE WHEN json_valid(state_json) THEN
      json_extract(state_json, '$.status') <> 'discarded'
      AND (NOT ? OR coalesce(json_extract(state_json, '$.driver'), 'gemini_mcp') = 'gemini_mcp')
      ELSE 1 END
    ORDER BY updated_at DESC LIMIT 200`)
    .all(projectId, Number(onlyGemini)) as { id: string; state_json: string; updated_at: string }[];
  return rows.flatMap(({ id, state_json, updated_at }) => {
    const run = parseStoredJson<Run>(state_json, 'state_json', id);
    if (!run) return [];
    const job = { ...status(run, updated_at), ...(includePendingNotes ? { pendingNotes: run.notes } : {}) };
    if (!run.storyId || (run.status !== 'active' && run.status !== 'paused')) return job;
    const work = db.prepare('SELECT id FROM t_story WHERE id = ? AND project_id = ? AND deleted_at IS NULL').get(run.storyId, projectId);
    if (!work) return job;
    const { snapshot } = readExchangeSnapshot(db, projectId, run.storyId);
    const recovery = recoveryFor(db, run, snapshot);
    return recovery ? {
      ...job, status: 'stopped', stepLabel: undefined, batchPaused: undefined, waitingSince: undefined,
      completedScenes: recovery.preview.writtenScenes, recovery: recovery.preview,
    } : job;
  });
}
function currentSnapshot(db: Database.Database, projectId: string, run: Run): ExchangeSnapshot | null {
  if (!run.storyId) return null;
  const { snapshot } = readExchangeSnapshot(db, projectId, run.storyId);
  if (exchangeRevision(snapshot) !== run.revision)
    throw new AgentError('GEMINI_RUN_STALE', '草稿已在创作任务之外修改。请在工作站查看当前稿件与可用的进度同步选项。');
  return snapshot;
}
function recoveryFor(db: Database.Database, run: Run, snapshot: ExchangeSnapshot) {
  const revision = exchangeRevision(snapshot);
  if (revision === run.revision) return null;
  const { scenes, authored, unlinked } = scriptScenes(snapshot);
  const written = scenes.filter(({ sceneId }) => Boolean(authored.get(sceneId)?.narrative.length)).map(({ sceneId }) => sceneId);
  const counts = { outlinedScenes: scenes.length, writtenScenes: written.length };
  if (run.scenes.length || nextPhase(run) !== 'outline' || !scenes.length || scenes.length > run.sceneCount || unlinked ||
      snapshot.formatTrack !== run.platform) return { preview: counts };
  const rows = db.prepare(`SELECT applied_items_json, scene_mapping_json FROM t_gemini_exchange_reply
    WHERE story_id = ? AND request_id = ?`).all(run.storyId, 'mcp:' + run.ownerId) as
    { applied_items_json: string; scene_mapping_json: string }[];
  const knownScenes = new Set<string>();
  let hasScreenplayReceipt = false;
  for (const row of rows) {
    const parts = parseStoredJson<unknown>(row.applied_items_json, 'applied_items_json', run.id);
    if (!Array.isArray(parts)) continue;
    if (parts.includes('outline')) {
      const mapping = z.record(z.string()).safeParse(parseStoredJson<unknown>(row.scene_mapping_json, 'scene_mapping_json', run.id));
      if (mapping.success) for (const sceneId of Object.values(mapping.data)) knownScenes.add(sceneId);
    }
    if (parts.includes('screenplay')) hasScreenplayReceipt = true;
  }
  if (scenes.some(({ sceneId }) => !knownScenes.has(sceneId)) || (written.length && !hasScreenplayReceipt))
    return { preview: counts };
  const cast = snapshot.characters.formal;
  const planned: RunScene[] = snapshot.outline.acts.flatMap((act) => act.sequences.flatMap((sequence) =>
    sequence.scenes.map((scene) => {
      const members = cast.filter(({ characterId }) => scene.characterIds.includes(characterId));
      const days = new Set(members.flatMap(({ sceneLooks }) => sceneLooks.flatMap(({ wardrobe }) => {
        const day = wardrobe?.continuityState?.dayIndex;
        return typeof day === 'number' && wardrobe?.boundSceneRefs.includes(scene.sceneId) ? [day] : [];
      })));
      return { id: scene.sceneId, title: scene.title ?? '未命名场次', actId: act.actId,
        names: members.length || !cast.length ? members.map(({ name }) => name) : null,
        dayIndex: days.size === 1 ? [...days][0]! : null };
    })));
  return { preview: { ...counts, revision }, planned, written };
}
function assign(run: Run, snapshot: ExchangeSnapshot | null): Step | null {
  const phase = nextPhase(run);
  if (phase === 'complete') return null;
  const base = { operationId: randomUUID(), phase, directorNotes: run.notes.splice(0) };
  if (phase === 'foundation') return { ...base, label: '作品简介与七区世界观' };
  if (phase === 'cast') return { ...base, label: '角色建档', limit: Math.min(3, run.characterCount - run.completedCharacters) };
  if (phase === 'cast_skeleton') {
    return { ...base, label: '角色名册骨架', limit: Math.min(12, run.characterCount - run.completedCharacters) };
  }
  if (phase === 'character_deepen') {
    const deepened = new Set(run.deepenedCharacters ?? []);
    const target = (run.deepenQueue ?? []).find((item) => !deepened.has(item.characterId))!;
    return {
      ...base,
      label: '核心角色深化 · ' + target.name,
      limit: 1,
      characterId: target.characterId,
      characterName: target.name,
      defaultStateId: target.defaultStateId,
      maxBehaviors: 6,
      maxLooks: 3,
    };
  }
  if (phase === 'outline') return { ...base, label: '分场大纲', limit: Math.min(6, run.sceneCount - run.scenes.length) };
  const actId = run.scenes.find((scene) => !Object.hasOwn(run.audits, scene.actId))!.actId;
  if (phase === 'audit') return { ...base, actId, label: '审校 · ' + (snapshot?.outline.acts.find((act) => act.actId === actId)?.title ?? '当前阶段') };
  const scenes = run.scenes.filter((scene) => scene.actId === actId);
  const retake = run.retakes.find(({ sceneId }) => scenes.some(({ id }) => id === sceneId));
  const scene = retake ? scenes.find(({ id }) => id === retake.sceneId)! : scenes.find(({ id }) => !run.ledger[id])!;
  const preserve = !retake && run.completed.includes(scene.id);
  return { ...base, actId, sceneId: scene.id, label: (retake ? '重写 · ' : preserve ? '补记连戏 · ' : '写作 · ') + scene.title,
    retake: Boolean(retake), ...(preserve ? { preserveScreenplay: true } : {}),
    ...(scene.names === null || scene.dayIndex === null ? { needsSceneCast: true } : {}) };
}
const excerpt = (value: string | null | undefined, limit: number) => value?.slice(0, limit) ?? '';
const tail = (lines: readonly string[] | undefined, limit: number) => lines?.join('\n').slice(-limit) ?? '';
const deliverables: Record<Step['phase'], string> = {
  foundation: 'Provide a synopsis and all seven world sections. Include technology and special mechanics and explicit continuity rules.',
  cast: [
    'For every formal character, fill explicit gender (profileFields.gender: 男/女), concrete age (top-level age), top-level personality (核心性格), and all characterPatches[].profileFields atomically without mixing:',
    'appearance 8 fields (height separate from bodyType; hairColor separate from hairStyle; face for bone structure & aura; features required for eyes/brows/nose/lips/ears; skinTone; innate bodyTraits without transient scene injuries),',
    'default clothing (topWear, bottomWear, shoes, accessories, props),',
    'personality 5 sub-fields (strengths, weaknesses, fears, desires, motives),',
    'speech (voiceTimbre with vocal register + resonance + vocal cord texture + breathiness, speechPace, catchphrase), and behavior (emotionActions, signatureActions). Fill speechStyle, baseVoiceReferenceOverride (optional), and voiceProfile: { timbre, pace, habitualTone (including habitual tone, emotional vocal registers, and one 20-35 char audition reference line), catchphrase } so external TTS models can voice directly. Gemini NEVER generates audio or voiceprint files. Fill behaviorHabits alongside characterBehaviors.',
    'Fill sceneLooks[].profileFields with the specific appearance and clothing changes in each look. Read the current work’s looks before adding states. Carry over outfits that match this work’s season, action and continuity, and use local state IDs. Add a local look when clothing or injuries change. Reserve scene bindings until the outline has scene IDs.',
    'Use a preset roleLabel for billing, identity for the short occupation or identity, group for a faction or plotline, and traits for short personal characteristics. Give each behavior a Chinese displayName and a kind. behaviorKey is an internal reference.',
  ].join(' '),
  cast_skeleton: [
    'Submit up to the assigned limit (max 12) of lightweight formal character skeletons with characterId: null, tempCharacterKey, stage: "formal_archive", name, roleLabel, profileTier ("CORE" | "SUPPORT" | "EXTRAS"), identity, positioning, goal/coreGoal, and optional subtitleTag, group, traits.',
    'Keep SUPPORT and EXTRAS lightweight (no need for full 20-field profileFields). Each CORE character will receive a dedicated single-character deepen step next.',
  ].join(' '),
  character_deepen: [
    'Deepen ONLY the single assigned targetCharacter using its real characterId and stage: "formal_archive".',
    'MUST simultaneously fill top-level personality (核心性格) AND all 5 profileFields personality sub-fields (strengths, weaknesses, fears, desires, motives) PLUS all 8 atomic appearance fields (height separate from bodyType, hairColor separate from hairStyle, face for bone structure/contour/aura, features required for eyes/brows/nose/lips/ears, skinTone, innate bodyTraits without scene-transient injuries).',
    'Also fill explicit gender (profileFields.gender: 男/女), concrete age, default clothing 5 items (topWear, bottomWear, shoes, accessories, props), speech (detailed voiceTimbre, speechPace, catchphrase), speechStyle, optional baseVoiceReferenceOverride, and voiceProfile: { timbre, pace, habitualTone (with habitual tone, emotional vocal registers, and a 20-35 char in-character audition line), catchphrase } (never invoke audio/voiceprint tools), up to 6 characterBehaviors (with Chinese displayName and kind; server auto-derives behaviorHabits, emotionActions, signatureActions if omitted), and up to 3 initial sceneLooks.',
    'Reserve scene bindings (boundSceneRefs: []) until outline scenes exist.',
  ].join(' '),
  outline: 'Append up to the assigned number of chronological scene cards. Use the existing act or episode ID as parentContainerRef when appropriate; create a container only for a new act or episode. Continue the scene numbers. For SHORT_DRAMA, plan each episode around ~180s screen capacity (150-210s, 1-3 dense scenes per episode); for MOVIE, pace each Scene independently. Include time, place, purpose, three to five beats, four directional anchors and sceneCast with names and day index for each temporary key.',
  scene: 'Write exactly the selected scene. Carry forward the stated knowledge, wardrobe damage and prop holders, and end in a state that can lead into the next scene. Submit its text, continuity ledger and only its new scene or prop designs. Use characterName:stateId in wardrobeBindings when a look is supplied. Keep identifiers out of the screenplay text.',
  audit: 'Check story time, character knowledge and prop handoffs in this act or episode. Report concrete issues against affected scene IDs and leave issues empty when they pass.',
};
function summarizeLedger(ledger: Ledger | undefined, limit: number) {
  if (!ledger) return null;
  const summarize = (map: Record<string, string>) => Object.entries(map)
    .map(([key, value]) => key + '：' + value).join('；').slice(0, limit);
  return { storyTimeLabel: ledger.storyTimeLabel, epistemicState: summarize(ledger.epistemicState),
    propHolders: summarize(ledger.propHolders), wardrobeAndInjury: summarize(ledger.wardrobeAndInjury) };
}
function contextFor(run: Run, step: Step, snapshot: ExchangeSnapshot | null, library?: ReferenceLibrary | null) {
  const foundation = { requirements: run.requirements, platform: run.platform, writingRules: writingTrackGuidance(run.platform),
    plannedCharacters: run.characterCount, plannedScenes: run.sceneCount, deliverable: deliverables[step.phase] };
  if (!snapshot) return foundation;
  const { scenes, authored } = scriptScenes(snapshot);
  const brief = { title: snapshot.brief.title, synopsis: excerpt(snapshot.brief.synopsis, 600), logline: excerpt(snapshot.brief.logline, 180) };
  const world = snapshot.worldBible.sections.map(({ title, fields }) => ({
    title, rules: excerpt(Object.values(fields).join('；'), 200),
  }));
  const cast = snapshot.characters.formal;
  const acts = snapshot.outline.acts.map((act) => ({
    id: act.actId, title: act.title, summary: excerpt(act.summary, 120),
  }));
  if (step.phase === 'audit') return {
    platform: run.platform, writingRules: foundation.writingRules, brief, world, deliverable: deliverables.audit,
    act: acts.find(({ id }) => id === step.actId),
    scenes: run.scenes.filter((scene) => scene.actId === step.actId).map((scene) => ({
      id: scene.id, title: scene.title, ending: tail(authored.get(scene.id)?.narrative, 320),
      ledger: summarizeLedger(run.ledger[scene.id], 140),
    })),
    previousAudit: run.auditNote,
  };
  if (step.phase === 'character_deepen') {
    const target = cast.find(({ characterId }) => characterId === step.characterId);
    return {
      ...foundation,
      brief,
      world,
      targetCharacter: target
        ? {
            characterId: target.characterId,
            name: target.name,
            defaultStateId: target.defaultStateId,
            role: target.role,
            profileTier: target.profileTier,
            identity: target.identity,
            group: target.group,
            traits: target.traits,
            positioning: target.positioning,
            goal: target.goal,
            existingLookSummaries: target.sceneLooks.map((look) => ({
              stateId: look.stateId,
              ...(look.wardrobe?.lookKey ? { lookKey: look.wardrobe.lookKey } : {}),
              name: look.label,
            })),
          }
        : {
            characterId: step.characterId,
            name: step.characterName,
            defaultStateId: step.defaultStateId,
          },
      existingCast: cast.map(({ characterId, name, role, identity, profileTier }) => ({
        characterId,
        name,
        role,
        identity,
        profileTier,
      })),
    };
  }
  if (step.phase !== 'scene') return {
    ...foundation, brief, world, acts,
    existingCast: cast.map(({ characterId, name, role, profileTier }) => ({ characterId, name, role, profileTier })),
    outlinedSceneCount: scenes.length,
    plannedOutlineTail: scenes.slice(-6).map(({ sceneId, actIndex, sceneOrder, title, summary }) => ({
      sceneId, actIndex, sceneOrder, title, summary: excerpt(summary, 200),
    })),
  };
  const index = scenes.findIndex(({ sceneId }) => sceneId === step.sceneId);
  const current = scenes[index]!;
  const previous = scenes[index - 1];
  const next = scenes[index + 1];
  const target = run.scenes.find(({ id }) => id === step.sceneId)!;
  const castLimit = Math.min(170, Math.max(35, Math.floor(1_500 / Math.max(1, (target.names?.length ?? 0) * 4))));
  const focus = cast.filter(({ name }) => target.names?.includes(name)).map((person) => {
    const look = person.sceneLooks.find(({ wardrobe }) => wardrobe?.boundSceneRefs.includes(target.id)) ??
      person.sceneLooks.find(({ wardrobe }) => wardrobe?.continuityState?.dayIndex === target.dayIndex) ??
      person.sceneLooks.find(({ stateId }) => stateId === person.defaultStateId);
    const behaviors = look && person.defaultStateId ? resolveEffectiveBehaviorsForState(person.characterBehaviors, {
      defaultStateId: person.defaultStateId,
      states: person.sceneLooks.map((state) => ({ id: state.stateId, name: state.label, ageLabel: state.age,
        metadata: JSON.stringify({ sceneLooks: state.boundScriptScenes }) })),
    }, { stateId: look.stateId }) : [];
    return {
      name: person.name, goal: excerpt(person.goal, castLimit), personality: excerpt(person.personality, castLimit),
      speech: excerpt(person.speechStyle, castLimit), habits: excerpt(person.behaviorHabits, castLimit),
      behaviors: behaviors.slice(0, 3).map(({ name, triggerContext, videoPrompt }) => ({
        name, trigger: excerpt(triggerContext, castLimit), action: excerpt(videoPrompt, castLimit),
      })),
      look: look ? { stateId: look.stateId, label: look.label, state: look.wardrobe?.continuityState,
        design: excerpt(look.wardrobe?.visualPromptZh, castLimit) } : null,
    };
  });
  const track = run.platform === 'MOVIE' ? 'cinema' : 'short_drama';
  const reference = library?.search({ query: current.title ?? '', keywords: [current.location ?? ''], track, pageSize: 4 }).hits
    .map(({ table, id, title }) => ({ table, id, title })) ?? [];
  return {
    platform: run.platform, writingRules: foundation.writingRules, brief, world, acts, cast: focus,
    deliverable: step.preserveScreenplay ? 'Summarize continuity from the saved screenplay in the ledger.' : deliverables.scene,
    ...(target.names === null ? { availableCast: cast.map(({ name, role }) => ({ name, role })) } : {}),
    ...(step.preserveScreenplay ? { savedScreenplay: authored.get(current.sceneId)?.narrative.join('\n').slice(0, 10_000) ?? '' } : {}),
    scene: { id: current.sceneId, actIndex: current.actIndex, sceneOrder: current.sceneOrder,
      title: current.title, location: current.location, timeOfDay: current.timeOfDay,
      purpose: excerpt(current.purpose, 250), summary: excerpt(current.summary, 650),
      beats: current.beats.map(({ content }) => excerpt(content, 240)),
      anchors: snapshot.sopContext.scenes.find(({ sceneId }) => sceneId === target.id)?.spatialAnchor, day: target.dayIndex },
    nextScene: next ? { id: next.sceneId, title: next.title, summary: excerpt(next.summary, 330) } : null,
    previousEnding: tail(previous ? authored.get(previous.sceneId)?.narrative : undefined, 800),
    carryoverLedger: previous ? summarizeLedger(run.ledger[previous.sceneId], 260) : null,
    creativeKnowledge: creativeKnowledge(['C11', 'C12', 'C13'], current.title ?? '').slice(0, 5)
      .map(({ id, title }) => ({ id, title })),
    reference,
    retakeNote: run.retakes.find(({ sceneId }) => sceneId === target.id)?.note,
  };
}
const PROFILE_LABEL_BY_KEY = new Map<string, string>(
  CHARACTER_PROFILE_FIELDS.map(({ key, label }) => [key, label]),
);
function hasMeaningfulText(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && !/^(?:待定|待填写|待确认|未知|未确定|TBD|N\/A)$/iu.test(trimmed);
}
function assertCoreCharacterAppearanceAndPersonality(
  member: NonNullable<CreativeReplyPatches['characterPatches']>[number],
  existingProfileFields?: Readonly<Record<string, string | undefined>> | null,
  existingPersonality?: string | null,
): void {
  const normalizedIncoming = normalizeCharacterProfileFields(member.profileFields, {
    isDefaultState: true,
    existingFields: existingProfileFields,
  });
  const effectiveFields: Record<string, string | undefined> = {
    ...(existingProfileFields ?? {}),
    ...normalizedIncoming,
  };
  const missing: string[] = [];
  if (!hasMeaningfulText(member.personality) && !hasMeaningfulText(existingPersonality)) {
    missing.push('顶层 personality（核心性格）');
  }
  const missingAppearance = CORE_APPEARANCE_8_KEYS.filter((k) => !hasMeaningfulText(effectiveFields[k]));
  if (missingAppearance.length > 0) {
    missing.push(
      '外貌8项缺项：' +
        missingAppearance.map((k) => `${PROFILE_LABEL_BY_KEY.get(k) ?? k}(profileFields.${k})`).join('、'),
    );
  }
  const missingPersonality = CORE_PERSONALITY_5_KEYS.filter((k) => !hasMeaningfulText(effectiveFields[k]));
  if (missingPersonality.length > 0) {
    missing.push(
      '性格5子项缺项：' +
        missingPersonality.map((k) => `${PROFILE_LABEL_BY_KEY.get(k) ?? k}(profileFields.${k})`).join('、'),
    );
  }
  if (missing.length > 0) {
    stop(
      `核心角色「${member.name}」基础资料不完整，请本步一次性补齐后再提交：${missing.join('；')}。`,
    );
  }
}
function validatePatch(run: Run, step: Step, input: Input, snapshot: ExchangeSnapshot | null): CreativeReplyPatches {
  const patches = input.patches ?? stop('请提交本步骤的结构化内容。');
  const sections = creativePatchIds(patches);
  const allowed: Record<Step['phase'], readonly string[]> = {
    foundation: ['brief', 'world'],
    cast: ['characters'],
    cast_skeleton: ['characters'],
    character_deepen: ['characters'],
    outline: ['outline'],
    scene: ['screenplay', 'assets'],
    audit: [],
  };
  if (!sections.length || sections.some((section) => !allowed[step.phase].includes(section)) ||
      (step.phase !== 'scene' && patches.referenceCitations?.length)) stop('回传内容超出当前阶段。');
  if (step.phase === 'foundation') {
    const world = patches.worldBiblePatch;
    if (!patches.briefPatch?.synopsis?.trim() || !world ||
        new Set(worldPatchFields(world).filter(({ value }) => value?.trim()).map(({ id }) => id)).size < 7)
      stop('需提交作品简介和七个世界观分区。');
  }
  if (step.phase === 'cast' || step.phase === 'cast_skeleton') {
    const members = patches.characterPatches ?? [];
    if (!members.length || members.length > step.limit! || members.some((member) => member.characterId || member.stage !== 'formal_archive'))
      stop('每批只能在本稿新建角色，数量须在该步配额内。');
    if (step.phase === 'cast') {
      for (const member of members) {
        const tier = inferCharacterProfileTier({
          profileTier: member.profileTier,
          roleLabel: member.roleLabel,
          subtitleTag: member.subtitleTag,
        });
        if (tier === 'CORE') {
          assertCoreCharacterAppearanceAndPersonality(member);
        }
      }
    }
  }
  if (step.phase === 'character_deepen') {
    const members = patches.characterPatches ?? [];
    if (members.length !== 1 || members[0]!.characterId !== step.characterId || members[0]!.stage !== 'formal_archive') {
      stop('核心角色深化每步只能更新指定的 1 名正式角色。');
    }
    if ((members[0]!.characterBehaviors?.length ?? 0) > (step.maxBehaviors ?? 6)) {
      stop(`核心角色深化单步最多提交 ${step.maxBehaviors ?? 6} 条特征行为。`);
    }
    if ((members[0]!.sceneLooks?.length ?? 0) > (step.maxLooks ?? 3)) {
      stop(`核心角色深化单步最多提交 ${step.maxLooks ?? 3} 套造型。`);
    }
    const target = snapshot?.characters.formal.find((item) => item.characterId === step.characterId);
    assertCoreCharacterAppearanceAndPersonality(
      members[0]!,
      target?.profileFields,
      target?.personality,
    );
  }
  if (step.phase === 'outline') {
    const scenes = patches.outlinePatch?.scenes ?? [];
    const declared = new Map(input.sceneCast?.map((entry) => [entry.sceneRef, entry]));
    if (!scenes.length || scenes.length > step.limit! || declared.size !== scenes.length || scenes.some((scene) =>
      scene.sceneId || !scene.tempSceneKey || !declared.has(scene.tempSceneKey) || !scene.purpose.trim() ||
      scene.beats.length < 3 || scene.beats.length > 5 || scene.beats.some((beat) => !beat.trim()) ||
      !scene.spatialAnchor || [scene.spatialAnchor.north, scene.spatialAnchor.south, scene.spatialAnchor.east, scene.spatialAnchor.west]
        .some((anchor) => !anchor.trim())))
      stop('每场大纲需提供目标、三到五个节拍、四向空间锚点和当天角色表。');
  }
  if (step.phase === 'scene') {
    const scene = patches.screenplayPatches?.[0];
    const planned = run.scenes.find(({ id }) => id === step.sceneId)!;
    const proposedAssets = [...(patches.assetPlanPatches?.scenes ?? []), ...(patches.assetPlanPatches?.props ?? [])];
    if (patches.screenplayPatches?.length !== 1 || !scene || scene.sceneId !== step.sceneId ||
        !scene.continuityCheck || Object.values(scene.continuityCheck).some((value) => !value.trim()) ||
        !input.ledger || scene.castList.some((name) => !planned.names?.includes(name)) ||
        proposedAssets.some((asset) => asset.boundSceneRefs.some((ref) => ref !== step.sceneId)))
      stop('只提交当前场正文、已计划角色、连续性账本与当场资产设计。');
  }
  return patches;
}
function fillRecoveredCast(run: Run, step: Step, input: Input, snapshot: ExchangeSnapshot): void {
  const scene = run.scenes.find(({ id }) => id === step.sceneId)!;
  const supplied = input.sceneCast?.[0];
  const archive = new Set(snapshot.characters.formal.map(({ name }) => name));
  if (input.sceneCast?.length !== 1 || !supplied || supplied.sceneRef !== scene.id ||
      (scene.dayIndex !== null && supplied.dayIndex !== scene.dayIndex) ||
      (scene.names && (scene.names.length !== supplied.names.length || scene.names.some((name) => !supplied.names.includes(name)))) ||
      new Set(supplied.names).size !== supplied.names.length || supplied.names.some((name) => !archive.has(name)))
    stop('请为本场提交剧情日和正式建档角色，沿用已保存的绑定。');
  scene.names = supplied.names;
  scene.dayIndex = supplied.dayIndex;
}
export async function invokeCreativeRun(
  db: Database.Database, projectId: string, ownerId: string, readOnly: boolean, raw: Record<string, unknown>,
  library?: ReferenceLibrary | null, localDriver?: CreativeAutoDriver,
): Promise<CreativeRunResult> {
  return runCreativeWorker(db, projectId, ownerId, readOnly, { raw, localDriver }, library);
}

export function invokeCreativeWorkInWorker(
  db: Database.Database, projectId: string, ownerId: string, readOnly: boolean,
  tool: string, raw: Record<string, unknown>, library: ReferenceLibrary | null, check: () => void,
): Promise<unknown> {
  return runCreativeWorker(db, projectId, ownerId, readOnly, { tool, raw }, library, check);
}

function runCreativeWorker<T>(
  db: Database.Database, projectId: string, ownerId: string, readOnly: boolean,
  job: { tool?: string; raw: Record<string, unknown>; localDriver?: CreativeAutoDriver | undefined },
  library?: ReferenceLibrary | null, check?: () => void,
): Promise<T> {
  return queueProjectMutation(projectId, () => new Promise<T>((resolve, reject) => {
    check?.();
    if (!db.open || db.memory || db.inTransaction)
      throw new AgentError('GEMINI_RUN_INVALID', '创作任务需要已打开的独立项目数据库。');
    const worker = new Worker(join(__dirname, 'gemini-creative-worker.cjs'), { workerData: {
      ...job, filename: db.name, projectId, ownerId, readOnly: readOnly || db.readonly,
      libraryDirectory: library?.directory,
    } });
    let response: { result?: T; error?: { code?: string; message: string; issues?: z.ZodIssue[] } } | undefined;
    let failure: unknown;
    worker.once('message', (message: typeof response) => { response = message; });
    worker.once('error', (error) => { failure = error; });
    worker.once('exit', (status) => {
      const message = response;
      if (failure || !message || status !== 0) {
        reject(failure ?? new Error(`创作工作线程退出（${status}）。`));
        return;
      }
      if (message.error) {
        const { code, message: detail, issues } = message.error;
        reject(issues ? new z.ZodError(issues) : code ? new AgentError(code, detail) : new Error(detail));
      } else resolve(message.result!);
    });
  }));
}
// The synchronous core is shared with the worker; production submissions use invokeCreativeRun.
export function executeCreativeRun(
  db: Database.Database, projectId: string, ownerId: string, readOnly: boolean, raw: Record<string, unknown>,
  library?: ReferenceLibrary | null, localDriver?: CreativeAutoDriver,
): CreativeRunResult {
  const input = geminiRunDefinition.schema.parse(raw);
  if (input.action === 'list') return { jobs: listCreativeRuns(db, projectId, false, !localDriver) };
  if (readOnly) stop('当前项目是只读的。');
  const id = input.jobId ?? stop('请提供创作任务 ID。');
  return db.transaction(() => {
    if (input.action === 'start') {
      const spec = begin.parse({ title: input.title, platform: input.platform, requirements: input.requirements,
        characterCount: input.characterCount, sceneCount: input.sceneCount });
      const existing = db.prepare('SELECT project_id, state_json FROM t_gemini_creative_run WHERE id = ?')
        .get(id) as { project_id: string; state_json: string } | undefined;
      if (existing) {
        if (existing.project_id !== projectId) stop('创作任务不在当前项目中。');
        const run = parseStoredJson<Run>(existing.state_json, 'state_json', id) ?? stop('创作任务记录已损坏。');
        checkDriver(run, localDriver);
        if (Object.keys(spec).some((key) => spec[key as keyof typeof spec] !== run[key as keyof typeof spec]))
          stop('任务编号已用于另一份创作需求。');
        const snapshot = run.status === 'active' ? currentSnapshot(db, projectId, run) : null;
        if (run.status === 'active' && !run.checkpointId && !run.step) {
          prepareStep(run, snapshot);
          writeRun(db, projectId, run);
        }
        return { ...presentRun(run, snapshot, library), reused: true };
      }
      const run: Run = { ...spec, id, ownerId, driver: localDriver ?? 'gemini_mcp', batchStartedAt: Date.now(),
        storyId: null, revision: null, status: 'active', step: null,
        completedCharacters: 0,
        castMode: spec.characterCount > 2 ? 'tiered' : 'legacy',
        deepenQueue: [],
        deepenedCharacters: [],
        scenes: [], completed: [], ledger: {}, audits: {}, auditRound: {}, retakes: [], notes: [] };
      prepareStep(run, null);
      writeRun(db, projectId, run);
      return presentRun(run, null, library);
    }
    const run = readRun(db, projectId, id);
    checkDriver(run, localDriver);
    const fingerprint = creativeSha(JSON.stringify(input));
    if (input.action === 'submit' && run.last && run.last.operationId === input.operationId) {
      if (run.last.fingerprint !== fingerprint) stop('这一步已提交，请使用原参数重试。');
      const snapshot = run.status === 'active' && run.step ? currentSnapshot(db, projectId, run) : null;
      return { ...presentRun(run, snapshot, library), reused: true };
    }
    if (run.status === 'paused' && input.action === 'submit') stop('任务已暂停，继续后可重试该步骤。');
    if (run.status !== 'active') return presentRun(run, null, library);
    const snapshot = currentSnapshot(db, projectId, run);
    if (input.action === 'continue') {
      if (run.checkpointId && input.operationId === run.checkpointId) {
        run.lastContinuationId = run.checkpointId;
        run.checkpointId = undefined;
        run.batchCommitted = 0;
        run.batchStartedAt = Date.now();
      } else if (input.operationId && input.operationId === run.lastContinuationId) {
        return { ...presentRun(run, snapshot, library), reused: true };
      } else stop('请使用当前批次检查点返回的续跑参数。');
    }
    if (input.action === 'next' || input.action === 'continue') {
      if (input.action === 'next' && (run.checkpointId || (localDriver && run.step))) return presentRun(run, snapshot, library);
      if (input.action === 'next' && run.step) run.stepIssuedAt = Date.now();
      prepareStep(run, snapshot);
      writeRun(db, projectId, run);
      return presentRun(run, snapshot, library);
    }
    if (run.checkpointId) stop('本批已保存。请先报告进度，并在作者确认继续后使用检查点续跑。');
    const step = run.step;
    if (!step || input.operationId !== step.operationId) stop('步骤已变化，请重新领取任务。');
    run.batchStartedAt ??= Date.now();
    if (step.needsSceneCast && snapshot) fillRecoveredCast(run, step, input, snapshot);
    let updated = snapshot;
    if (step.phase === 'audit') {
      const audit = input.audit ?? stop('请提交本幕或本集的审校结果。');
      if (input.patches || audit.issues.some((issue) => !run.scenes.some((scene) => scene.id === issue.sceneId && scene.actId === step.actId)))
        stop('审校只能标记本幕或本集的场次。');
      const act = step.actId!;
      run.auditNote = audit.summary;
      run.auditRound[act] = (run.auditRound[act] ?? 0) + 1;
      if (audit.issues.length) {
        const protectedIssue = audit.issues.find(({ sceneId }) => run.protectedScenes?.includes(sceneId));
        const pending = audit.issues.filter(({ sceneId }) => !run.protectedScenes?.includes(sceneId));
        run.retakes = [...new Map(pending.map((issue) => [issue.sceneId, issue])).values()];
        if (protectedIssue) run.auditNote = audit.summary + ' · 已保存正文需经作者选择重写：' + protectedIssue.note;
        if (protectedIssue || run.auditRound[act] >= 2) run.status = 'paused';
      } else run.audits[act] = audit.summary;
    } else if (step.preserveScreenplay) {
      if (input.patches || !input.ledger || input.audit) stop('请补记本场连戏账本，沿用已保存的正文。');
      run.ledger[step.sceneId!] = input.ledger;
    } else {
      const patches = validatePatch(run, step, input, snapshot);
      const beforeCharacterIds = new Set(snapshot?.characters.formal.map((item) => item.characterId) ?? []);
      const target = run.storyId
        ? { kind: 'existing', storyId: run.storyId, expectedRevision: run.revision }
        : { kind: 'new', title: run.title, platform: run.platform };
      const result = invokeCreativeWork(db, projectId, run.ownerId, false, 'save_creative_work',
        { operationId: step.operationId, target, patches }, library, {
          rewriteRunScene: step.retake,
          scheduledRun: true,
          ...(step.phase === 'character_deepen' && step.characterId
            ? { deepenRunCharacterId: step.characterId }
            : {}),
        }) as {
          saved: boolean; pendingReview?: boolean; storyId: string; revision: number; scenes: Record<string, string>;
        };
      if (!result.saved || result.pendingReview) stop('工作站没有确认保存全部本步骤内容。');
      run.storyId = result.storyId;
      run.revision = result.revision;
      updated = readExchangeSnapshot(db, projectId, run.storyId).snapshot;
      if (step.phase === 'cast') run.completedCharacters += patches.characterPatches!.length;
      if (step.phase === 'cast_skeleton') {
        const submitted = patches.characterPatches!;
        run.completedCharacters += submitted.length;
        const newlyAdded = updated.characters.formal.filter((item) => !beforeCharacterIds.has(item.characterId));
        const byName = new Map(newlyAdded.map((item) => [item.name, item]));
        const queue = (run.deepenQueue ??= []);
        const queuedIds = new Set(queue.map((item) => item.characterId));
        for (const patch of submitted) {
          const matched = byName.get(patch.name);
          if (!matched || matched.profileTier !== 'CORE' || queuedIds.has(matched.characterId)) continue;
          queue.push({
            characterId: matched.characterId,
            name: matched.name,
            defaultStateId: matched.defaultStateId,
          });
          queuedIds.add(matched.characterId);
        }
      }
      if (step.phase === 'character_deepen' && step.characterId) {
        const deepened = (run.deepenedCharacters ??= []);
        if (!deepened.includes(step.characterId)) deepened.push(step.characterId);
      }
      if (step.phase === 'outline') {
        const planned = new Map(input.sceneCast!.map(({ sceneRef, ...cast }) => [result.scenes[sceneRef], cast]));
        const outline = updated;
        const names = new Set(outline.characters.formal.map(({ name }) => name));
        for (const act of outline.outline.acts) for (const scene of act.sequences.flatMap(({ scenes }) => scenes)) {
          const cast = planned.get(scene.sceneId);
          if (cast) {
            if (cast.names.some((name) => !names.has(name))) stop('大纲引用了未建档的角色。');
            run.scenes.push({ id: scene.sceneId, title: scene.title ?? '未命名场次', actId: act.actId, ...cast });
            planned.delete(scene.sceneId);
          }
        }
        if (planned.size) stop('大纲保存后没有匹配到全部真实场次。');
        const order = new Map(scriptScenes(outline).scenes.map(({ sceneId }, index) => [sceneId, index]));
        run.scenes.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
      }
      if (step.phase === 'scene') {
        const scene = step.sceneId!;
        if (!run.completed.includes(scene)) run.completed.push(scene);
        run.ledger[scene] = input.ledger!;
        run.retakes = run.retakes.filter(({ sceneId }) => sceneId !== scene);
      }
    }
    run.last = { operationId: step.operationId, fingerprint };
    run.step = null;
    run.stepIssuedAt = undefined;
    run.batchCommitted = (run.batchCommitted ?? 0) + 1;
    if (nextPhase(run) === 'complete') run.status = 'done';
    else if (run.status === 'active' && (
      run.batchCommitted >= (step.phase === 'scene' || step.phase === 'audit' ? 3 : 5) ||
      Date.now() - run.batchStartedAt >= batchTimeLimit
    )) run.checkpointId = step.operationId;
    prepareStep(run, updated);
    writeRun(db, projectId, run);
    return presentRun(run, updated, library);
  }).immediate();
}
function checkDriver(run: Run, driver: CreativeAutoDriver | undefined): void {
  if ((run.driver ?? 'gemini_mcp') !== (driver ?? 'gemini_mcp'))
    stop('此任务已由另一创作途径接管，请在任务中心查看。');
}
export function resumeLocalCreativeRun(
  db: Database.Database, projectId: string, id: string, driver?: CreativeAutoDriver,
): GeminiRunStatus {
  return db.transaction(() => {
    const run = readRun(db, projectId, id);
    const prior = run.driver === 'gemini_mcp' ? undefined : run.driver;
    if (run.status !== 'paused' && !(run.status === 'active' && prior))
      stop('请先暂停任务，再改由工作站继续。');
    const selected = driver ?? prior ?? stop('请选择工作站创作引擎。');
    currentSnapshot(db, projectId, run);
    run.driver = selected;
    run.status = 'active';
    run.lastError = undefined;
    writeRun(db, projectId, run);
    return status(run);
  }).immediate();
}
export function pauseLocalCreativeRun(db: Database.Database, projectId: string, id: string, lastError?: string): void {
  db.transaction(() => {
    const run = readRun(db, projectId, id);
    if (run.status !== 'active' || !run.driver || run.driver === 'gemini_mcp') return;
    run.status = 'paused';
    run.lastError = lastError;
    writeRun(db, projectId, run);
  }).immediate();
}
export function creativeRunResponseSchema(step: CreativeRunStep): z.ZodTypeAny {
  if (step.phase === 'foundation') return z.object({
    patches: creativeMcpPatchesSchema.pick({ briefPatch: true, worldBiblePatch: true }).required(),
  }).strict();
  if (step.phase === 'cast' || step.phase === 'cast_skeleton' || step.phase === 'character_deepen') return z.object({
    patches: creativeMcpPatchesSchema.pick({ characterPatches: true }).required(),
  }).strict();
  if (step.phase === 'outline') return z.object({
    patches: creativeMcpPatchesSchema.pick({ outlinePatch: true }).required(),
    sceneCast: z.array(sceneCastSchema).min(1).max(step.limit ?? 6),
  }).strict();
  if (step.phase === 'audit') return z.object({ audit: auditSchema }).strict();
  const bindings: z.ZodRawShape = step.needsSceneCast ? { sceneCast: z.array(sceneCastSchema).length(1) } : {};
  if (step.preserveScreenplay) return z.object({ ledger: ledgerSchema, ...bindings }).strict();
  return z.object({
    patches: creativeMcpPatchesSchema.pick({ screenplayPatches: true, assetPlanPatches: true, referenceCitations: true })
      .required({ screenplayPatches: true }),
    ledger: ledgerSchema, ...bindings,
  }).strict();
}
export function controlCreativeRun(db: Database.Database, projectId: string, command: GeminiRunControl): GeminiRunStatus {
  return db.transaction(() => {
    const run = readRun(db, projectId, command.jobId);
    if (run.status === 'discarded') return status(run);
    if (command.action === 'dismiss') {
      run.status = 'discarded';
      run.step = null;
      run.checkpointId = undefined;
      writeRun(db, projectId, run);
      return status(run);
    }
    if (command.action === 'reconcile') {
      if (!run.storyId || (run.status !== 'active' && run.status !== 'paused')) stop('当前任务无法同步草稿进度。');
      const { snapshot } = readExchangeSnapshot(db, projectId, run.storyId);
      if (exchangeRevision(snapshot) !== command.expectedRevision) stop('待确认的草稿版本已变化，请重新查看。');
      const recovery = recoveryFor(db, run, snapshot);
      if (!recovery?.planned || !recovery.written) stop('缺少与该任务匹配的保存回执，无法安全同步草稿进度。');
      if (run.step) run.notes.unshift(...run.step.directorNotes);
      run.step = null;
      run.revision = command.expectedRevision;
      run.scenes = recovery.planned;
      run.completed = recovery.written;
      run.protectedScenes = [...recovery.written];
      run.status = 'paused';
    }
    if (command.action === 'pause' && run.status === 'active') run.status = 'paused';
    if (command.action === 'resume' && run.status === 'paused') {
      if (run.driver && run.driver !== 'gemini_mcp') stop('请从任务中心继续全自动创作。');
      run.status = 'active';
    }
    if (command.action === 'note') {
      if (run.status === 'done' || run.notes.length >= 12) stop('当前任务不能再接收批注。');
      run.notes.push(text(500).parse(command.text));
    }
    if (command.action === 'redo') {
      const scene = run.scenes.find(({ id }) => id === command.sceneId);
      if ((run.status !== 'paused' && run.status !== 'done') || !scene || !run.completed.includes(scene.id))
        stop('请先暂停任务，再选择已经写入的场次。');
      currentSnapshot(db, projectId, run);
      if (run.step) run.notes.unshift(...run.step.directorNotes);
      run.step = null;
      delete run.audits[scene.actId];
      delete run.auditRound[scene.actId];
      run.protectedScenes = run.protectedScenes?.filter((id) => id !== scene.id);
      run.retakes.unshift({ sceneId: scene.id, note: '作者要求重写此场，按下一场批注处理。' });
      if (run.status === 'done') run.batchCommitted = 0;
      run.status = 'paused';
    }
    if (command.action === 'discard') {
      if (run.status === 'active') stop('请先暂停创作任务。');
      currentSnapshot(db, projectId, run);
      if (run.storyId) new WorkLinkService(db).deleteWork(projectId, run.storyId);
      run.status = 'discarded';
      run.step = null;
      run.checkpointId = undefined;
    }
    writeRun(db, projectId, run);
    return status(run);
  }).immediate();
}
