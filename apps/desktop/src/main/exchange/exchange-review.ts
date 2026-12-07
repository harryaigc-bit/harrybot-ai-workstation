import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type Database from 'better-sqlite3';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { EXCHANGE_SOP_VERSION, creativeReplyPatchesSchema, exchangeTaskSchema, type CreativeReplyPatches, type ExchangeFormatTrack, type ExchangeTask } from '@hairuibo/shared-types';
import type { ExchangeApplyRequest, ExchangeApplyResult, ExchangePreview } from '../../shared/gemini-exchange';
import { applyExchangePatches } from './apply-patches';
import { validateExchangeAssetImages } from './apply-asset-plan';
import { assertResumePatchScope } from './exchange-resume';
import { readExchangeSnapshot, type ExchangeSnapshot } from './export-creative-pack';
import type { ExchangeReply } from './reply-archive';
import type { ReferenceLibrary } from '../reference-library/reference-library';
import { readSopEvidence } from './sop-evidence';
import { findCreativeCandidate, saveCreativeCandidate, validateCreativeBindings } from './creative-candidates';
import { creativeEntityRevisions, creativeMissingSchema } from './creative-pack-contract';

const sections = ['brief', 'worldBible', 'map', 'characters', 'outline', 'screenplay', 'stagedPrompts', 'assetPlans', 'sopContext'] as const;
type Section = typeof sections[number];
type Digests = Record<Section, string>;

function digest(value: unknown): string {
  const canonical = JSON.stringify(value ?? null, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : item,
  );
  return createHash('sha256').update(canonical).digest('hex');
}

function sectionDigests(snapshot: ExchangeSnapshot): Digests {
  return Object.fromEntries(sections.map((section) => [section, digest(snapshot[section])])) as Digests;
}

export function exchangeRevision(snapshot: ExchangeSnapshot): number {
  return Buffer.from(digest(sectionDigests(snapshot)), 'hex').readUIntBE(0, 6);
}

const requestIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/u);
const baselineSchema = z.object({
  requestId: requestIdSchema,
  projectId: z.string().min(1).max(200),
  storyId: z.string().min(1).max(200),
  formatTrack: z.enum(['MOVIE', 'SHORT_DRAMA']),
  baseRevision: z.number().int().safe().nonnegative(),
  sections: z.record(z.string().regex(/^[a-f0-9]{64}$/u)),
  resumeScope: exchangeTaskSchema.shape.targetScope.optional(),
  creativeScope: exchangeTaskSchema.shape.targetScope.optional(),
  allowNewCharacters: z.boolean().optional(),
  protectSavedScenes: z.boolean().optional(),
  creativeRevisions: z.record(z.string().regex(/^[a-f0-9]{64}$/u)).optional(),
});

export interface ExchangeBaseline {
  readonly requestId: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly formatTrack: ExchangeFormatTrack;
  readonly baseRevision: number;
  readonly sections: Readonly<Record<string, string>>;
  readonly resumeScope?: ExchangeTask['targetScope'];
  readonly creativeScope?: ExchangeTask['targetScope'];
  readonly allowNewCharacters?: boolean;
  readonly protectSavedScenes?: boolean;
  readonly creativeRevisions?: Readonly<Record<string, string>>;
}

function directory(userData: string): string {
  return join(userData, 'gemini-exchange');
}

function baselinePath(userData: string, requestId: string): string {
  if (!requestIdSchema.safeParse(requestId).success) throw new Error('回执的请求编号无效。');
  return join(directory(userData), `${requestId}.json`);
}

export function saveExchangeBaseline(
  userData: string,
  request: Omit<ExchangeBaseline, 'sections'>,
  snapshot: ExchangeSnapshot,
): void {
  mkdirSync(directory(userData), { recursive: true });
  writeFileSync(
    baselinePath(userData, request.requestId),
    JSON.stringify({ ...request, sections: sectionDigests(snapshot) }),
    { flag: 'wx', encoding: 'utf8', mode: 0o600 },
  );
}

export function loadExchangeBaseline(userData: string, requestId: string): ExchangeBaseline {
  try {
    return baselineSchema.parse(JSON.parse(readFileSync(baselinePath(userData, requestId), 'utf8')));
  } catch {
    throw new Error('找不到该回执对应的导出记录，请在导出请求的工作站和作品中导入。');
  }
}

interface ReviewPart {
  readonly id: string;
  readonly label: string;
  readonly section: Section;
  readonly dependencies?: readonly Section[];
  readonly value: unknown;
  readonly patch: Partial<CreativeReplyPatches>;
}

export const CREATIVE_PATCH_LABELS = {
  brief: '作品简介', world: '世界观', map: '地图与路线', outline: '大纲与分场',
  characters: '人物草稿与角色建档', screenplay: '分场剧本', assets: '场景与道具设计卡', dpLock: '分场摄影锁',
  prompts: '待确认分段与导演提示词', citations: '资料引用',
} as const;

const partsFor = (patches: CreativeReplyPatches): ReviewPart[] => {
  const parts: ReviewPart[] = [];
  const labels = CREATIVE_PATCH_LABELS;
  if (patches.briefPatch) parts.push({ id: 'brief', label: labels.brief, section: 'brief', value: patches.briefPatch, patch: { briefPatch: patches.briefPatch } });
  if (patches.worldBiblePatch) parts.push({ id: 'world', label: labels.world, section: 'worldBible', value: patches.worldBiblePatch, patch: { worldBiblePatch: patches.worldBiblePatch } });
  if (patches.mapPatch) parts.push({ id: 'map', label: labels.map, section: 'map', dependencies: ['outline', 'characters'], value: patches.mapPatch, patch: { mapPatch: patches.mapPatch } });
  if (patches.outlinePatch) parts.push({ id: 'outline', label: labels.outline, section: 'outline', value: patches.outlinePatch, patch: { outlinePatch: patches.outlinePatch } });
  if (patches.characterPatches?.length) parts.push({ id: 'characters', label: labels.characters, section: 'characters', dependencies: ['outline'], value: patches.characterPatches, patch: { characterPatches: patches.characterPatches } });
  if (patches.screenplayPatches?.length) parts.push({ id: 'screenplay', label: labels.screenplay, section: 'screenplay', dependencies: ['outline'], value: patches.screenplayPatches, patch: { screenplayPatches: patches.screenplayPatches } });
  if (patches.assetPlanPatches?.scenes?.length || patches.assetPlanPatches?.props?.length) parts.push({
    id: 'assets', label: labels.assets, section: 'assetPlans', dependencies: ['outline', 'characters'],
    value: patches.assetPlanPatches, patch: { assetPlanPatches: patches.assetPlanPatches },
  });
  if (patches.sceneDpLockPatches?.length) parts.push({
    id: 'dpLock', label: labels.dpLock, section: 'outline', dependencies: ['outline'],
    value: patches.sceneDpLockPatches, patch: { sceneDpLockPatches: patches.sceneDpLockPatches },
  });
  if (patches.segmentAndPromptPatches?.length) parts.push({
    id: 'prompts', label: labels.prompts, section: 'stagedPrompts', dependencies: ['outline', 'characters'],
    value: patches.segmentAndPromptPatches, patch: { segmentAndPromptPatches: patches.segmentAndPromptPatches },
  });
  if (patches.referenceCitations?.length) parts.push({
    id: 'citations', label: labels.citations, section: 'sopContext',
    value: patches.referenceCitations, patch: { referenceCitations: patches.referenceCitations },
  });
  return parts;
};

function detail(value: unknown): string {
  if (value === null || value === undefined) return '';
  const json = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return json.length > 160_000 ? json.slice(0, 160_000) + '\n…（显示已截取）' : json;
}

export function creativeRevisionItems(
  before: ExchangeSnapshot, after: ExchangeSnapshot, patches: CreativeReplyPatches,
  sceneMapping: Readonly<Record<string, string>>, linkedCharacterIds: readonly string[] = [],
): ExchangePreview['items'] {
  const sceneIds = new Set((patches.screenplayPatches ?? []).map(({ sceneId, tempSceneKey }) =>
    sceneId ?? sceneMapping[tempSceneKey ?? '']));
  const characters = patches.characterPatches ?? [];
  const revisionSection = (snapshot: ExchangeSnapshot, section: Section): unknown => {
    if (section === 'characters') return {
      formal: snapshot.characters.formal.filter(({ characterId, name }) => linkedCharacterIds.includes(characterId) ||
        characters.some((item) =>
          item.stage !== 'draft' && (item.characterId ? item.characterId === characterId : item.name === name))),
      drafts: snapshot.characters.drafts.filter(({ title }) => characters.some((item) =>
        item.stage === 'draft' && title === '人物设定：' + item.name)),
    };
    if (section === 'screenplay') return {
      blocks: snapshot.screenplay.documents.filter(({ type }) => type === 'MAIN').flatMap(({ blocks }) => {
        let sceneId: string | null = null;
        return blocks.flatMap((block) => {
          if (block.type === 'SCENE_HEADING') sceneId = block.sceneId;
          return sceneIds.has(block.sceneId ?? sceneId ?? '') ? [{ type: block.type, text: block.text }] : [];
        });
      }),
      wardrobe: snapshot.sopContext.wardrobeRequirements.filter(({ anchorId }) => sceneIds.has(anchorId ?? ''))
        .map(({ body }) => body),
    };
    return snapshot[section];
  };
  const parts = partsFor(patches);
  const sectionsToArchive = linkedCharacterIds.length && !characters.length
    ? [...parts, { id: 'characters', label: CREATIVE_PATCH_LABELS.characters, section: 'characters' as const }]
    : parts;
  return sectionsToArchive.flatMap(({ id, label, section }) => {
    const prior = revisionSection(before, section);
    const saved = revisionSection(after, section);
    return digest(prior) === digest(saved) ? [] : [
      { id, label, before: detail(prior), after: detail(saved), conflict: false },
    ];
  });
}

const archivedRevisionSchema = z.object({
  title: z.string(),
  summary: z.string(),
  items: z.array(z.object({
    id: z.string(), label: z.string(), before: z.string(), after: z.string(), conflict: z.literal(false),
  })),
});

interface Receipt {
  readonly story_id: string;
  readonly fingerprint: string;
  readonly applied_items_json: string;
  readonly applied_sections_json: string;
  readonly scene_mapping_json: string;
}

function existingReceipt(db: Database.Database, storyId: string, reply: ExchangeReply): Receipt | undefined {
  return db.prepare(`
    SELECT story_id, fingerprint, applied_items_json, applied_sections_json, scene_mapping_json
    FROM t_gemini_exchange_reply
    WHERE story_id = ? AND request_id = ? AND reply_id = ?
  `).get(storyId, reply.manifest.inReplyTo, reply.manifest.replyId) as Receipt | undefined;
}

function freshReceipt(db: Database.Database, projectId: string, reply: ExchangeReply): Receipt | undefined {
  const receipts = db.prepare(`
    SELECT r.story_id, r.fingerprint, r.applied_items_json, r.applied_sections_json, r.scene_mapping_json
    FROM t_gemini_exchange_reply AS r
    JOIN t_story AS s ON s.id = r.story_id
    WHERE s.project_id = ? AND r.request_id = ? AND r.reply_id = ?
  `).all(projectId, reply.manifest.inReplyTo, reply.manifest.replyId) as Receipt[];
  if (receipts.length > 1) throw new Error('该回执已有多条导入记录，请先核对作品。');
  return receipts[0];
}

function appliedItems(receipt: Receipt | undefined, fingerprint: string): string[] {
  if (!receipt) return [];
  if (receipt.fingerprint !== fingerprint) throw new Error('已有同编号但内容不同的回执，请为新版回执生成新编号。');
  return z.array(z.string()).parse(JSON.parse(receipt.applied_items_json));
}

function readReceiptMap(raw: string | undefined): Record<string, string> {
  return raw === undefined ? {} : z.record(z.string()).parse(JSON.parse(raw));
}

function readReceiptList(raw: string | undefined): string[] {
  return raw === undefined ? [] : z.array(z.string()).parse(JSON.parse(raw));
}

export interface ExchangeReview {
  readonly projectId: string;
  readonly storyId: string | null;
  readonly reply: ExchangeReply;
  readonly parts: readonly ReviewPart[];
  readonly preview: ExchangePreview;
  readonly currentFingerprint: string;
  readonly replyFingerprint: string;
  readonly preserveExistingAssetSceneLinks: boolean;
}

function missingNewWorkFields(patches: CreativeReplyPatches, format: ExchangeFormatTrack): string[] {
  const brief = patches.briefPatch;
  const basics = [
    ['一句话简介', brief?.logline], ['故事梗概', brief?.synopsis], ['题材', brief?.genre],
    ['基调', brief?.tone], ['目标观众', brief?.targetAudience], ['主题', brief?.theme || brief?.coreTheme],
    ['核心冲突', brief?.coreConflict], ['总时长', brief?.targetDurationMinutes],
    ...(format === 'SHORT_DRAMA' ? [['目标集数', brief?.targetEpisodeCount]] : []),
  ] as const;
  const missing = basics.filter(([, value]) => typeof value === 'string' ? !value.trim() : !value)
    .map(([label]) => String(label));
  const units = patches.outlinePatch?.containers ?? [];
  const scenes = patches.outlinePatch?.scenes ?? [];
  if (!units.length || !scenes.length) missing.push('幕／集和分场大纲');
  const writtenScenes = new Set((patches.screenplayPatches ?? []).map((item) => item.tempSceneKey));
  const unfilledScenes = scenes.filter((scene) => !scene.tempSceneKey || !writtenScenes.has(scene.tempSceneKey));
  if (!writtenScenes.size) missing.push('分场剧本正文');
  else if (unfilledScenes.length) missing.push(`${unfilledScenes.length} 场待补正文`);
  if (format === 'SHORT_DRAMA' && brief?.targetEpisodeCount && units.length < brief.targetEpisodeCount)
    missing.push(`本包含 ${units.length} / ${brief.targetEpisodeCount} 集`);
  if (!patches.characterPatches?.length) missing.push('人物设定与角色档案');
  const world = patches.worldBiblePatch;
  const worldSections = [
    ['时空背景', world?.spacetimeBackground], ['社会与日常', world?.socialDailyLife],
    ['权力与秩序', world?.powerOrder], ['科技与特殊机制', world?.specialMechanics],
    ['冲突与压力', world?.conflictPressure], ['视听基调', world?.audiovisualTone],
    ['连续性约束', world?.continuityHardRules?.join('')],
  ] as const;
  for (const [label, value] of worldSections) if (!value?.trim()) missing.push(`世界观 · ${label}`);
  return missing;
}

export function reviewExchangeReply(
  db: Database.Database,
  projectId: string,
  storyId: string | undefined,
  reply: ExchangeReply,
  baseline: ExchangeBaseline | null,
): ExchangeReview {
  const { manifest, patches } = reply;
  const replyFingerprint = digest(reply);
  const fresh = manifest.project.id === 'new_project';
  const project = db.prepare('SELECT name FROM t_project WHERE id = ?').get(projectId) as { name: string } | undefined;
  if (!project) throw new Error('目标项目已关闭，请重新打开。');
  if (fresh) {
    if ((manifest.project.expectedRevision !== 0 && manifest.project.expectedRevision !== null) ||
      manifest.projectTarget?.createIfNew === false)
      throw new Error('新作品回执的基线版本或立项设置无效，请使用新建作品创作包。');
  } else {
    if (manifest.project.id !== projectId || !baseline || baseline.projectId !== projectId ||
        (storyId !== undefined && baseline.storyId !== storyId) || baseline.requestId !== manifest.inReplyTo)
      throw new Error('该回执属于其他项目或作品，请切换到原作品。');
    if (manifest.project.expectedRevision !== baseline.baseRevision)
      throw new Error('回执的基线版本与导出请求不一致，请按原请求重新生成回执。');
  }
  const receipt = fresh
    ? freshReceipt(db, projectId, reply)
    : existingReceipt(db, baseline!.storyId, reply);
  const already = appliedItems(receipt, replyFingerprint);
  const targetStoryId = fresh ? (receipt?.story_id ?? null) : baseline!.storyId;
  const current = targetStoryId ? readExchangeSnapshot(db, projectId, targetStoryId) : null;
  if (current && (manifest.project.formatTrack !== current.formatTrack ||
      (baseline && baseline.formatTrack !== current.formatTrack)))
    throw new Error('回执的电影／短剧赛道与当前作品不一致。');
  const creative = reply.creative;
  if (Boolean(creative) !== Boolean(baseline?.creativeRevisions))
    throw new Error('回执协议与导出请求不一致，请使用原包随附的协议。');
  let candidateId: string | undefined;
  let candidatePatchIds: string[] | undefined;
  let staleCandidate = false;
  if (creative) {
    if (!current || !targetStoryId || !baseline?.creativeRevisions ||
        creative.request_id !== baseline.requestId || creative.work_id !== targetStoryId ||
        creative.platform !== current.formatTrack || creative.base_revision !== baseline.baseRevision)
      throw new Error('创作回执的作品、赛道或基线和原包不一致。');
    const candidate = findCreativeCandidate(db, targetStoryId, manifest.inReplyTo, manifest.replyId);
    if (candidate && candidate.fingerprint !== replyFingerprint)
      throw new Error('已有同编号但内容不同的候选回执。');
    candidateId = candidate?.id;
    if (candidate) candidatePatchIds = JSON.parse(candidate.patchIds) as string[];
    staleCandidate = exchangeRevision(current.snapshot) !== creative.base_revision;
    if (!staleCandidate && !candidateId) {
      validateCreativeBindings(current.snapshot, patches, baseline.creativeRevisions, creative.base_rev);
      if (baseline.creativeScope && !baseline.resumeScope) {
        assertResumePatchScope(current.snapshot, patches, baseline.creativeScope, baseline.allowNewCharacters, true);
      }
    }
  }
  if (current && baseline?.resumeScope && !receipt && !candidateId && !staleCandidate)
    assertResumePatchScope(current.snapshot, patches, baseline.resumeScope, baseline.allowNewCharacters, false, baseline.protectSavedScenes);
  const currentDigests = current ? sectionDigests(current.snapshot) : null;
  const currentFingerprint = digest(currentDigests);
  const expected = { ...baseline?.sections, ...readReceiptMap(receipt?.applied_sections_json) };
  const changed = (section: Section): boolean => currentDigests !== null &&
    Object.hasOwn(expected, section) && expected[section] !== currentDigests[section];
  const parts = partsFor(patches).filter((part) => candidatePatchIds
    ? candidatePatchIds.includes(part.id) : !already.includes(part.id));
  const items = parts.map((part) => ({
    id: part.id,
    label: part.label,
    before: detail(current?.snapshot[part.section]),
    after: detail(part.value),
    conflict: staleCandidate || [part.section, ...(part.dependencies ?? [])].some(changed),
  }));
  const missingFields = targetStoryId ? [] : missingNewWorkFields(patches, manifest.project.formatTrack);
  if (!targetStoryId && manifest.sopVersion === EXCHANGE_SOP_VERSION) {
    if (!patches.characterPatches?.some((character) => character.stage === 'draft')) missingFields.push('人物草稿');
    if (!patches.characterPatches?.some((character) => character.stage === 'formal_archive')) missingFields.push('正式角色档案');
  }
  if (reply.missing) {
    missingFields.push(...reply.missing.missing, ...reply.missing.media.map((item) => item.label + ' · 缺实物'));
  }
  return {
    projectId, storyId: targetStoryId, reply, parts, currentFingerprint, replyFingerprint,
    preserveExistingAssetSceneLinks: baseline?.resumeScope !== undefined,
    preview: {
      previewId: randomUUID(), title: current?.title ?? patches.briefPatch?.title ?? manifest.project.title,
      targetKind: targetStoryId ? 'existing-work' : 'new-work',
      targetProjectId: projectId, targetProjectTitle: project.name,
      ...(targetStoryId ? { targetStoryId } : {}),
      ...(missingFields.length ? { missingFields } : {}),
      ...(creative ? { candidateOnly: true, candidateId } : {}),
      summary: manifest.summary, downstreamImpacts: manifest.downstreamImpacts, previewMarkdown: reply.previewMarkdown,
      submissionMarkdown: reply.submissionMarkdown, citations: patches.referenceCitations ?? [],
      items, status: staleCandidate || sections.some(changed) ? 'conflict' : 'ready',
    },
  };
}

export function applyReviewedExchange(
  db: Database.Database,
  review: ExchangeReview,
  request: ExchangeApplyRequest,
  library?: ReferenceLibrary | null,
): ExchangeApplyResult {
  return db.transaction(() => {
    if (request.previewId !== review.preview.previewId)
      throw new Error('请在目标作品中预览回执后再导入。');
    const allowed = new Map(review.preview.items.map((item) => [item.id, item]));
    const selected = new Set(request.selectedPatchIds);
    if ([...selected].some((id) => !allowed.has(id))) throw new Error('选择的补丁不属于此次预览。');
    let targetStoryId = review.storyId;
    const fresh = review.reply.manifest.project.id === 'new_project';
    const receipt = fresh
      ? freshReceipt(db, review.projectId, review.reply)
      : existingReceipt(db, targetStoryId!, review.reply);
    if (fresh && (receipt?.story_id ?? null) !== targetStoryId)
      throw new Error('目标作品已由另一操作创建或变更，请重新预览回执。');
    const before = targetStoryId
      ? sectionDigests(readExchangeSnapshot(db, review.projectId, targetStoryId).snapshot)
      : null;
    if (digest(before) !== review.currentFingerprint)
      throw new Error('作品在预览后发生了修改，请重新预览回执。');

    if (request.conflictStrategy === 'keep-local') return { saved: false, appliedPatchIds: [] };
    if (review.reply.creative && (review.preview.status === 'conflict' || request.conflictStrategy === 'overwrite'))
      throw new Error('创作候选要求使用原基线，作品已更新时请重新导出。');
    const already = appliedItems(receipt, review.replyFingerprint);
    const parts = review.parts.filter((part) =>
      selected.has(part.id) && !already.includes(part.id) &&
      (request.conflictStrategy === 'overwrite' || !allowed.get(part.id)?.conflict),
    );
    if (!parts.length) return { saved: false, appliedPatchIds: [] };
    const patches: CreativeReplyPatches = Object.assign(
      { referenceCitations: review.reply.patches.referenceCitations },
      ...parts.map((part) => part.patch),
    );
    if (review.reply.creative) {
      if (!targetStoryId || !before) throw new Error('候选回执缺少目标作品。');
      const current = readExchangeSnapshot(db, review.projectId, targetStoryId).snapshot;
      if (exchangeRevision(current) !== review.reply.creative.base_revision)
        throw new Error('作品已更新，请重新导出创作包。');
      const candidate = findCreativeCandidate(db, targetStoryId, review.reply.manifest.inReplyTo, review.reply.manifest.replyId);
      if (candidate) {
        if (candidate.fingerprint !== review.replyFingerprint) throw new Error('同编号候选内容不一致。');
        return { saved: false, appliedPatchIds: [], candidateId: candidate.id };
      }
      validateCreativeBindings(current, patches, creativeEntityRevisions(current), review.reply.creative.base_rev);
      const ids = parts.map((part) => part.id);
      const candidateId = saveCreativeCandidate(db, targetStoryId, {
        requestId: review.reply.manifest.inReplyTo, replyId: review.reply.manifest.replyId,
        fingerprint: review.replyFingerprint, baseRevision: review.reply.creative.base_revision,
        patches, patchIds: ids, entityRevisions: review.reply.creative.base_rev,
        summary: review.reply.manifest.summary, previewMarkdown: review.reply.previewMarkdown,
        submissionMarkdown: review.reply.submissionMarkdown, missing: review.reply.missing,
      });
      if (request.applyCreativeResult) return applySavedCreativeCandidate(db, review.projectId, targetStoryId, candidateId, library);
      return { saved: true, candidateId, appliedPatchIds: ids, storyId: targetStoryId };
    }
    if (!targetStoryId) {
      const title = patches.briefPatch?.title ?? review.reply.manifest.project.title;
      const works = new WorkLinkService(db);
      if (works.list(review.projectId).some((work) => work.title === title))
        throw new Error('当前项目已有同名作品。新作品回执不会覆盖它，请为回执使用其他作品名。');
      targetStoryId = works.createWithCategory(review.projectId, title, review.reply.manifest.project.formatTrack).storyId;
    }
    const priorScenes = readReceiptMap(receipt?.scene_mapping_json);
    const result = applyExchangePatches(db, review.projectId, targetStoryId, patches, library, priorScenes, {
      preserveExistingAssetSceneLinks: review.preserveExistingAssetSceneLinks,
    });
    const after = sectionDigests(readExchangeSnapshot(db, review.projectId, targetStoryId).snapshot);
    const lastApplied = {
      ...readReceiptMap(receipt?.applied_sections_json),
      ...Object.fromEntries(sections.filter((name) => before?.[name] !== after[name]).map((name) => [name, after[name]])),
    };
    const ids = parts.map((part) => part.id);
    db.prepare(`
      INSERT INTO t_gemini_exchange_reply
        (story_id, request_id, reply_id, fingerprint, applied_items_json, applied_sections_json,
         scene_mapping_json, submission_markdown, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(story_id, request_id, reply_id) DO UPDATE SET
        applied_items_json = excluded.applied_items_json,
        applied_sections_json = excluded.applied_sections_json,
        scene_mapping_json = excluded.scene_mapping_json,
        submission_markdown = coalesce(excluded.submission_markdown, t_gemini_exchange_reply.submission_markdown),
        updated_at = excluded.updated_at
    `).run(
      targetStoryId, review.reply.manifest.inReplyTo, review.reply.manifest.replyId, review.replyFingerprint,
      JSON.stringify([...already, ...ids]),
      JSON.stringify(lastApplied),
      JSON.stringify({ ...priorScenes, ...result.scenes }),
      ids.includes('screenplay') ? review.reply.submissionMarkdown ?? null : null,
      new Date().toISOString(),
    );
    return {
      ...result, storyId: targetStoryId, appliedPatchIds: ids,
      sopEvidence: readSopEvidence(db, review.projectId, targetStoryId),
      downstreamImpacts: review.reply.manifest.downstreamImpacts,
    };
  }).immediate();
}

const savedCandidateSchema = z.object({
  patches: creativeReplyPatchesSchema,
  patchIds: z.array(z.string()).min(1),
  entityRevisions: z.record(z.string()),
  submissionMarkdown: z.string().optional(),
  summary: z.string(),
  previewMarkdown: z.string(),
  missing: creativeMissingSchema.optional(),
});

function readSavedCandidate(db: Database.Database, storyId: string, candidateId: string) {
  const row = db.prepare(`SELECT request_id, reply_id, fingerprint, base_revision, payload_json
    FROM t_creative_exchange_candidate WHERE story_id = ? AND id = ?`).get(storyId, candidateId) as {
      request_id: string; reply_id: string; fingerprint: string; base_revision: number; payload_json: string;
    } | undefined;
  if (!row) throw new Error('候选稿已写入或撤销，请刷新。');
  return { row, payload: savedCandidateSchema.parse(JSON.parse(row.payload_json)) };
}

export function previewSavedCreativeCandidate(
  db: Database.Database, projectId: string, storyId: string, candidateId: string,
): ExchangePreview {
  const archived = db.prepare(`
    SELECT json_extract(r.applied_sections_json, '$.mcpRevision') AS revision, p.name AS projectTitle
    FROM t_gemini_exchange_reply r JOIN t_story s ON s.id = r.story_id
    JOIN t_project p ON p.id = s.project_id
    WHERE s.project_id = ? AND s.id = ? AND s.deleted_at IS NULL AND r.request_id LIKE 'mcp:%'
      AND json_extract(r.applied_sections_json, '$.mcpRevisionId') = ?`)
    .get(projectId, storyId, candidateId) as { revision: string; projectTitle: string } | undefined;
  if (archived) {
    const record = archivedRevisionSchema.parse(JSON.parse(archived.revision));
    return {
      ...record, previewId: candidateId, targetProjectId: projectId, targetProjectTitle: archived.projectTitle,
      targetStoryId: storyId, targetKind: 'existing-work', archivedRevision: true, status: 'ready',
      previewMarkdown: '', downstreamImpacts: [], citations: [],
    };
  }
  const { snapshot, title } = readExchangeSnapshot(db, projectId, storyId);
  const { row, payload } = readSavedCandidate(db, storyId, candidateId);
  const project = db.prepare('SELECT name FROM t_project WHERE id = ?').get(projectId) as { name: string };
  const conflict = exchangeRevision(snapshot) !== row.base_revision;
  let candidateBlockingReason: string | undefined;
  if (!conflict && payload.patches.assetPlanPatches) {
    try {
      validateExchangeAssetImages(db, projectId, payload.patches.assetPlanPatches);
    } catch (error) {
      candidateBlockingReason = error instanceof Error ? error.message : '无法验证候选稿引用的素材。';
    }
  }
  return {
    previewId: randomUUID(), targetProjectId: projectId, targetProjectTitle: project.name,
    targetStoryId: storyId, title, targetKind: 'existing-work', candidateOnly: true, candidateId,
    summary: payload.summary, previewMarkdown: payload.previewMarkdown, downstreamImpacts: [],
    submissionMarkdown: payload.submissionMarkdown, citations: payload.patches.referenceCitations ?? [],
    missingFields: payload.missing ? [...payload.missing.missing, ...payload.missing.media.map(({ label }) => label + ' · 缺实物')] : [],
    items: partsFor(payload.patches).filter(({ id }) => payload.patchIds.includes(id)).map((part) => ({
      id: part.id, label: part.label, before: detail(snapshot[part.section]), after: detail(part.value),
      conflict: conflict || Boolean(part.id === 'assets' && candidateBlockingReason),
    })),
    candidateBlockingReason,
    status: conflict || candidateBlockingReason ? 'conflict' : 'ready',
  };
}

export function creativePatchIds(patches: CreativeReplyPatches): string[] {
  return partsFor(patches).map(({ id }) => id);
}

export function applySavedCreativeCandidate(
  db: Database.Database, projectId: string, storyId: string, candidateId: string,
  library?: ReferenceLibrary | null,
): ExchangeApplyResult {
  return db.transaction(() => {
    const { snapshot } = readExchangeSnapshot(db, projectId, storyId);
    const { row, payload } = readSavedCandidate(db, storyId, candidateId);
    if (exchangeRevision(snapshot) !== row.base_revision)
      throw new Error('作品在候选稿保存后发生了修改，请重新导出创作包。');
    validateCreativeBindings(snapshot, payload.patches, creativeEntityRevisions(snapshot), payload.entityRevisions);
    const existingReceipt = db.prepare(`SELECT fingerprint, applied_items_json, applied_sections_json,
        scene_mapping_json, submission_markdown
      FROM t_gemini_exchange_reply WHERE story_id = ? AND request_id = ? AND reply_id = ?`)
      .get(storyId, row.request_id, row.reply_id) as {
        fingerprint: string; applied_items_json: string; applied_sections_json: string;
        scene_mapping_json: string; submission_markdown: string | null;
      } | undefined;
    if (existingReceipt && existingReceipt.fingerprint !== row.fingerprint)
      throw new Error('同编号回执内容已变更，请重新导出创作包。');
    const priorScenes = readReceiptMap(existingReceipt?.scene_mapping_json);
    const result = applyExchangePatches(db, projectId, storyId, payload.patches, library, priorScenes, {
      preserveExistingAssetSceneLinks: true,
      requireBoundCast: row.request_id.startsWith('mcp:'),
    });
    const after = sectionDigests(readExchangeSnapshot(db, projectId, storyId).snapshot);
    const mergedItems = [
      ...new Set([...readReceiptList(existingReceipt?.applied_items_json), ...payload.patchIds]),
    ];
    const metadata = readReceiptMap(existingReceipt?.applied_sections_json);
    const mergedSections: Record<string, string> = { ...metadata, ...after };
    if (metadata['mcpReview'] === 'pending') mergedSections['mcpReview'] = 'accepted';
    if (row.request_id.startsWith('mcp:') && result.unboundCast?.length) {
      const prior = metadata['mcpUnboundCast'] ? JSON.parse(metadata['mcpUnboundCast']) as typeof result.unboundCast : [];
      mergedSections['mcpUnboundCast'] = JSON.stringify([...prior, ...result.unboundCast]);
    }
    const mergedScenes = { ...priorScenes, ...result.scenes };
    const submission = payload.patchIds.includes('screenplay')
      ? payload.submissionMarkdown ?? existingReceipt?.submission_markdown ?? null
      : existingReceipt?.submission_markdown ?? null;
    db.prepare(`INSERT INTO t_gemini_exchange_reply
      (story_id, request_id, reply_id, fingerprint, applied_items_json, applied_sections_json,
        scene_mapping_json, submission_markdown, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(story_id, request_id, reply_id) DO UPDATE SET
        applied_items_json = excluded.applied_items_json,
        applied_sections_json = excluded.applied_sections_json,
        scene_mapping_json = excluded.scene_mapping_json,
        submission_markdown = coalesce(excluded.submission_markdown, t_gemini_exchange_reply.submission_markdown),
        updated_at = excluded.updated_at`)
      .run(storyId, row.request_id, row.reply_id, row.fingerprint, JSON.stringify(mergedItems),
        JSON.stringify(mergedSections), JSON.stringify(mergedScenes), submission, new Date().toISOString());
    db.prepare('DELETE FROM t_creative_exchange_candidate WHERE story_id = ? AND id = ?').run(storyId, candidateId);
    return { ...result, storyId, appliedPatchIds: payload.patchIds, sopEvidence: readSopEvidence(db, projectId, storyId) };
  }).immediate();
}
