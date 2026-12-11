import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import { SceneDpLockRepository } from '@hairuibo/database';
import { CharacterService } from '@hairuibo/character-core';
import { normalizeWorkName, WorkLinkService } from '@hairuibo/portfolio-production';
import type { DirectorCorePublicApi } from '@hairuibo/prompt-engine';
import {
  applyDirectPortfolioSegmentsAndPrompts,
  type PortfolioSegmentsApplySummary,
  type ResolvedSegmentPromptPatch,
} from './apply-portfolio-segments';
import {
  ScriptService,
  ScriptVersionService,
  screenplayDocumentCodec,
  type ScriptBlock,
  type ScriptBlockType,
} from '@hairuibo/screenplay-engine';
import {
  CHARACTER_LOOK_PROFILE_KEYS,
  CHARACTER_TAG_PRESETS,
  characterBehaviorDisplayName,
  characterBehaviors,
  characterLookNotes,
  characterLookScenes,
  characterProfileTierFromMetadata,
  inferCharacterProfileTier,
  readableCharacterBehavior,
  splitLegacyRoleLabel,
  withCharacterBehaviors,
  withCharacterLookNotes,
  withCharacterLookScenes,
  withCharacterProfileTier,
  withCharacterTagMeta,
  type CharacterBehavior,
  type CharacterLookScene,
  type CharacterProfileTier,
  type CreativeReplyPatches,
} from '@hairuibo/shared-types';
import {
  StoryCastService,
  StoryProfileService,
  StoryService,
  WritingNoteService,
  WritingWorldService,
} from '@hairuibo/story-engine';
import { decodeWorldSection, encodeWorldSection, WORLD_BIBLE_PREFIX, WORLD_SECTIONS } from '../../shared/world-bible';
import { EXCHANGE_SEGMENT_NOTE_PREFIX, readExchangeWardrobeBinding } from '../../shared/gemini-exchange';
import { isChineseScreenplayHeading, parseChineseScreenplay } from '../../renderer/writing-desk/creative-pack/creative-pack-format';
import type { ReferenceLibrary } from '../reference-library/reference-library';
import { applyExchangeAssetPlan } from './apply-asset-plan';
import { normalizeAndDeriveCharacterBehaviors } from './character-behavior-derive';
import {
  applyExchangeCastRelations, applyExchangeCharacterTimeline, bindDeferredWardrobe, bindExchangeSceneCast,
  bindExchangeWardrobe, exchangeCharacterNames, savedExchangeWardrobe,
} from './apply-character-details';
import { episodeNumber } from '../ipc/douyin-screenplay-export';
import { backfillCharacterBaseFields } from '../ipc/character-base-backfill';
import { normalizeCharacterProfileFields } from './character-profile-normalize';
type CharacterPatch = NonNullable<CreativeReplyPatches['characterPatches']>[number];
type ScreenplayPatch = NonNullable<CreativeReplyPatches['screenplayPatches']>[number];
type OutlinePatch = NonNullable<CreativeReplyPatches['outlinePatch']>;
type ScriptLine = { readonly type: ScriptBlockType; readonly text: string };
export class UnboundScreenplayCastError extends Error {
  constructor(scene: string, names: readonly string[]) {
    super(`「${scene}」的出场人物「${names.join('、')}」缺少唯一对应的正式角色。请先建档或在同次提交中附正式角色补丁，再保存本场。`);
  }
}
function invalid(message: string): never {
  throw new Error(message);
}
function metadata(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === 'object' && !Array.isArray(value))
      return value as Record<string, unknown>;
  } catch {
    // Reject malformed legacy data to avoid replacing it with a new JSON object.
  }
  return invalid('原有元数据无法合并，请先检查对应条目。');
}
function putNote(
  notes: WritingNoteService,
  projectId: string,
  storyId: string,
  title: string,
  body: string,
  sceneId?: string,
): void {
  const anchor = sceneId ? { sceneId } : undefined;
  const prior = notes.list(projectId, storyId, anchor ? { anchor } : {}).find(
    (item) => item.title === title && item.origin === 'IMPORTED'
      && (sceneId ? item.anchorId === sceneId : item.anchorType === 'STORY'),
  );
  if (prior) {
    notes.update(projectId, prior.id, { body });
  } else {
    notes.create(projectId, storyId, {
      kind: 'NOTE', title, body, origin: 'IMPORTED', ...(anchor ? { anchor } : {}),
    });
  }
}
export function worldPatchFields(patch: NonNullable<CreativeReplyPatches['worldBiblePatch']>) {
  return [
    { id: 'time-place', key: 'era', value: patch.spacetimeBackground },
    { id: 'society', key: 'life', value: patch.socialDailyLife },
    { id: 'order', key: 'power', value: patch.powerOrder },
    { id: 'mechanisms', key: 'capability', value: patch.specialMechanics },
    { id: 'pressure', key: 'pressure', value: patch.conflictPressure },
    { id: 'tone', key: 'visual', value: patch.audiovisualTone },
    { id: 'continuity', key: 'invariants', value: patch.continuityHardRules?.join('\n') },
    { id: 'continuity', key: 'questions', value: patch.pendingItems?.join('\n') },
  ];
}
function applyWorld(
  world: WritingWorldService,
  projectId: string,
  storyId: string,
  patch: NonNullable<CreativeReplyPatches['worldBiblePatch']>,
): void {
  const sections = worldPatchFields(patch);
  const existing = world.list(projectId, storyId);
  for (const section of WORLD_SECTIONS) {
    const changes = sections.filter((row) => row.id === section.id && row.value !== undefined);
    if (!changes.length) continue;
    const subtype = WORLD_BIBLE_PREFIX + section.id;
    const prior = existing.find((row) => row.subtype === subtype);
    if (prior && existing.some((row) => row.id !== prior.id && row.subtype === subtype))
      invalid('同一世界观分区存在多个条目，请先合并。');
    const fields = prior ? decodeWorldSection(prior.body, section).fields : {};
    const body = encodeWorldSection(section, {
      ...fields,
      ...Object.fromEntries(changes.map((change) => [change.key, change.value!])),
    });
    decodeWorldSection(body, section);
    if (prior) world.update(projectId, prior.id, { body });
    else world.create(projectId, storyId, {
      kind: 'SETTING', title: section.title, subtype, body, origin: 'IMPORTED',
    });
  }
}
function applyOutline(
  stories: StoryService,
  profiles: StoryProfileService,
  projectId: string,
  storyId: string,
  patch: OutlinePatch,
  category: 'MOVIE' | 'SHORT_DRAMA',
): Map<string, string> {
  const snapshot = stories.getStorySnapshot(storyId, projectId);
  const acts = new Set(snapshot.acts.map(({ act }) => act.id));
  const owners = new Map(
    snapshot.acts.flatMap(({ act, sequences }) =>
      sequences.flatMap(({ scenes }) => scenes.map(({ scene }) => [scene.id, act.id] as const)),
    ),
  );
  const tempActs = new Map<string, string>();
  const updatedActs = new Set<string>();
  const indexOffset = patch.containers?.some((container) => container.index === 0) ? 0 : 1;
  for (const input of patch.containers ?? []) {
    if (input.containerType !== (category === 'SHORT_DRAMA' ? 'EPISODE' : 'ACT'))
      invalid('大纲幕、集类型与作品赛道不一致。');
    if (input.containerId && !acts.has(input.containerId)) invalid('大纲幕或集不属于当前作品。');
    if (input.containerId && updatedActs.has(input.containerId)) invalid('同一幕或集被重复修改。');
    const fields = {
      title: input.title,
      sortOrder: input.index - indexOffset,
      ...(input.summary === undefined ? {} : { summary: input.summary }),
    };
    const act = input.containerId
      ? stories.updateAct(input.containerId, projectId, fields)
      : stories.createAct({ projectId, storyId, ...fields });
    updatedActs.add(act.id);
    acts.add(act.id);
    if (input.tempContainerKey) {
      if (tempActs.has(input.tempContainerKey)) invalid('同包幕或集标识重复。');
      tempActs.set(input.tempContainerKey, act.id);
    }
  }
  const tempScenes = new Map<string, string>();
  const updatedScenes = new Set<string>();
  for (const input of patch.scenes ?? []) {
    const parentId = tempActs.get(input.parentContainerRef) ?? input.parentContainerRef;
    if (!acts.has(parentId)) invalid('分场引用的幕或集不存在，请一并导入对应大纲。');
    if (input.sceneId && owners.get(input.sceneId) !== parentId)
      invalid('分场与所属幕或集不匹配。');
    if (input.sceneId && updatedScenes.has(input.sceneId)) invalid('同一分场被重复修改。');
    const prior = input.sceneId ? stories.getScene(input.sceneId, projectId) : undefined;
    const fields = {
      title: input.title,
      location: input.location,
      timeOfDay: input.timeOfDay,
      summary: input.summary,
      metadata: JSON.stringify({
        ...metadata(prior?.metadata ?? null),
        geminiSceneCode: input.sceneCode,
        intExt: input.intExt,
        ...(input.spatialAnchor ? { spatialAnchor: input.spatialAnchor } : {}),
      }),
    };
    const scene = prior
      ? stories.updateScene(prior.id, projectId, fields)
      : (() => {
        const sequence = stories.listSequences(parentId).records[0] ?? stories.createSequence({
          projectId, actId: parentId, title: '序列 1',
        });
        const sortOrder = Math.max(-1, ...stories.listScenes(sequence.id).records.map((row) => row.sortOrder)) + 1;
        return stories.createScene({ projectId, sequenceId: sequence.id, ...fields, sortOrder });
      })();
    updatedScenes.add(scene.id);
    if (input.tempSceneKey) {
      if (tempScenes.has(input.tempSceneKey)) invalid('同包分场标识重复。');
      tempScenes.set(input.tempSceneKey, scene.id);
    }
    profiles.setScenePurpose(projectId, scene.id, input.purpose);
    const existing = stories.listBeats(scene.id).records;
    for (const [sortOrder, content] of input.beats.entries()) {
      const old = existing[sortOrder];
      const beat = old
        ? stories.updateBeat(old.id, projectId, { content })
        : stories.createBeat({ projectId, sceneId: scene.id, beatType: 'ACTION', content, sortOrder });
      profiles.setBeatTitle(projectId, beat.id, Array.from(content).slice(0, 200).join(''));
    }
    for (const trailing of existing.slice(input.beats.length)) {
      stories.deleteBeat(trailing.id, projectId);
    }
  }
  return tempScenes;
}
function sceneReference(ref: string, scenes: Map<string, string>, valid: Set<string>): string {
  const id = scenes.get(ref) ?? ref;
  if (!valid.has(id)) invalid('回执引用的分场不存在或不属于当前作品。请检查所选大纲和正文。');
  return id;
}
export function parseExchangeScene(input: ScreenplayPatch): ScriptLine[] {
  const title = input.slugline.trim();
  const source = input.workstationFormattedText ?? input.rawFormattedText;
  const numberedScene = /^(\d+)\s*[-—－–]\s*(\d+)(?:$|[^\d])/u;
  const filmScene = /^(?:第\s*([\d零一二三四五六七八九十百千两]+)\s*场|(?:场景|分场)\s*([\d零一二三四五六七八九十百千两]+))(?:[\s：:·\-—]|$)/u;
  const numberedEpisode = /^第\s*([\d零一二三四五六七八九十百千两]+)\s*集$/u;
  const headingKey = (line: string): string | undefined => {
    const short = numberedScene.exec(line);
    if (short) return Number(short[1]) + '-' + Number(short[2]);
    const film = filmScene.exec(line);
    const number = film?.[1] ?? film?.[2];
    return number ? String(episodeNumber(number)) : undefined;
  };
  const normalizedTitle = cleanWorkstationLine(title).normalize('NFKC');
  const titleKey = headingKey(normalizedTitle);
  const declaredEpisode = numberedScene.exec(normalizedTitle)?.[1];
  const canonical = (value: string) => value.replace(/[\s·•:：—–]+/gu, '').toLowerCase();
  const narrative = (text: string) => {
    let started = false;
    return text.split(/\r?\n/u).filter((raw, index) => {
      const line = cleanWorkstationLine(raw).normalize('NFKC');
      const episode = numberedEpisode.exec(line)?.[1];
      if (episode && declaredEpisode) {
        if (episodeNumber(episode) !== Number(declaredEpisode))
          invalid(`「${title}」正文第 ${index + 1} 行的集标题与所属集不一致。`);
        return false;
      }
      if (line === input.episodeHeader?.trim().normalize('NFKC') || automaticSceneNote.test(line) ||
          (!started && estimatedDurationNoteLine.test(line)) ||
          productionRequirement.test(line) || /^\((本集完|本集结束)\)$/u.test(line)) return false;
      const key = headingKey(line);
      if (canonical(line) === canonical(normalizedTitle) || (!started && key && key === titleKey)) return false;
      if (key || isChineseScreenplayHeading(line))
        invalid(`「${title.slice(0, 100)}」正文第 ${index + 1} 行含有另一个分场标题「${line.slice(0, 100)}」。每次只提交目标场正文。`);
      if (line && !/^(?:```\w*|[-=*]{3,})$/u.test(line)) started = true;
      return true;
    }).join('\n').trim();
  };
  const extractLeadingDurationNote = (text: string): string | undefined => {
    for (const raw of text.split(/\r?\n/u)) {
      const line = cleanWorkstationLine(raw).normalize('NFKC');
      if (!line || /^(?:```\w*|[-=*]{3,})$/u.test(line)) continue;
      if (line === input.episodeHeader?.trim().normalize('NFKC') || numberedEpisode.test(line)) continue;
      const key = headingKey(line);
      if (canonical(line) === canonical(normalizedTitle) || (key && key === titleKey)) continue;
      if (/^出场人物[：:]/u.test(line) || productionRequirement.test(line)) continue;
      const durationMatch = estimatedDurationNoteLine.exec(line);
      if (durationMatch?.[1] && durationMatch?.[2]) {
        return `${durationMatch[1]}：${durationMatch[2].trim()}`;
      }
      break;
    }
    return undefined;
  };
  const sceneDurationNote =
    extractLeadingDurationNote(source) ??
    (source === input.rawFormattedText ? undefined : extractLeadingDurationNote(input.rawFormattedText));
  const body = narrative(source);
  const meaningfulLines = (text: string) => text.split('\n').map(cleanWorkstationLine).filter(Boolean).join('\n');
  if (input.workstationFormattedText && meaningfulLines(body) !== meaningfulLines(narrative(input.rawFormattedText)))
    invalid('同一分场的工作台本与纯净正文不一致，请统一正文后重新导出。');
  const lines: ScriptLine[] = [{ type: 'SCENE_HEADING', text: title }];
  if (input.castList.length) lines.push({ type: 'NOTE', text: '出场人物：' + input.castList.join('，') });
  if (sceneDurationNote) lines.push({ type: 'NOTE', text: sceneDurationNote });
  const originalRequirements = source.split(/\r?\n/u).map(cleanWorkstationLine)
    .filter((line) => productionRequirement.test(line));
  for (const [label, values] of screenplayRequirements(input)) {
    const originals = originalRequirements.filter((line) => productionRequirement.exec(line)?.[1] === label);
    const hasBindingIds = label === '服装绑定' && [...values, ...originals.flatMap((line) =>
      (productionRequirement.exec(line)?.[2] ?? '').split(/[；;]/u))].some((value) => readExchangeWardrobeBinding(value));
    const plain = hasBindingIds ? values.filter((value) => !readExchangeWardrobeBinding(value)) : values;
    const notes = originals.length && !hasBindingIds ? originals : plain.length ? [label + '：' + plain.join('；')] : [];
    for (const text of notes) lines.push({ type: 'NOTE', text });
  }
  const parsed = parseChineseScreenplay(body).blocks;
  if (parsed.some((block) => block.type === 'SCENE_HEADING' || numberedScene.test(block.text)))
    invalid('一条正文补丁只能包含一个分场。');
  if (!parsed.length) invalid('回执分场没有正文。');
  for (const row of parsed) {
    const type = /^[【〖]VO[】〗]/iu.test(row.text)
      ? 'ACTION'
      : row.type;
    lines.push({ type, text: row.text });
  }
  return lines;
}
const productionRequirement = /^(场景需求|道具需求|服装绑定)[：:]\s*(.*)$/u;
const estimatedDurationNotePrefix = /^(?:预计(?:视频)?时长|本场(?:预计)?时长|目标时长|视频时长)[：:]/u;
const estimatedDurationNoteLine =
  /^(?:(?:【备注】|注[：:])\s*)?(预计(?:视频)?时长|本场(?:预计)?时长|目标时长|视频时长)\s*[：:]\s*(.+)$/u;
const automaticSceneNote =
  /^(?:出场人物|服装绑定|预计(?:视频)?时长|本场(?:预计)?时长|目标时长|视频时长)[：:]/u;
function cleanWorkstationLine(line: string): string {
  return line.trim().replace(/^#{1,6}\s+/u, '').replace(/^\*\*(.+)\*\*$/u, '$1');
}
function screenplayRequirements(input: ScreenplayPatch): [string, string[]][] {
  const values = [
    ['场景需求', [...(input.sceneRequirements ?? [])]],
    ['道具需求', [...(input.propRequirements ?? [])]],
    ['服装绑定', [...(input.wardrobeBindings ?? [])]],
  ] as [string, string[]][];
  for (const raw of (input.workstationFormattedText ?? input.rawFormattedText).split(/\r?\n/u)) {
    const match = productionRequirement.exec(cleanWorkstationLine(raw));
    if (!match?.[2]) continue;
    const group = values.find(([label]) => label === match[1]);
    if (!group) continue;
    const isEmpty = /^(?:无|暂无|待定|无要求|无新增)[。；;]?$/.test(match[2].trim());
    if (!isEmpty && !group[1].length)
      group[1].push(...match[2].split(/[；;]/u).map((value) => value.trim()).filter(Boolean));
  }
  return values.map(([label, items]) => [label, [...new Set(items.map((item) => item.trim()).filter(Boolean))]]);
}
const exchangeScreenplayVersion = 'Gemini 创作回执';
function generatedSceneNotes(scripts: ScriptService, documentId: string, blocks: readonly ScriptBlock[]): Set<string> {
  const generated = new Set<string>();
  const legacy = new Map<string, string>();
  for (const block of blocks) {
    if (block.type !== 'NOTE' || !automaticSceneNote.test(block.text)) continue;
    try {
      const marker = metadata(block.metadataJson)['geminiGeneratedSceneNote'];
      if (marker === block.text) generated.add(block.id);
      else if (marker === undefined) legacy.set(block.id, block.text);
    } catch {
      // An unreadable note has no trustworthy marker.
    }
  }
  if (!legacy.size) return generated;
  const repository = scripts.getVersionRepository();
  const versions = repository.listRecentByLabel(documentId, exchangeScreenplayVersion, 2);
  for (const version of versions) {
    if (!legacy.size) break;
    const previous = version.versionNumber > 1
      ? repository.findByDocumentAndVersion(documentId, version.versionNumber - 1)
      : null;
    if (version.versionNumber !== 1 && previous?.reason !== 'BEFORE_AI_EDIT') continue;
    try {
      const written = screenplayDocumentCodec.deserializeBlocks(version.snapshot);
      const before = new Set(previous ? screenplayDocumentCodec.deserializeBlocks(previous.snapshot).map(({ id }) => id) : []);
      for (const block of written) {
        if (before.has(block.id) || legacy.get(block.id) !== block.text) continue;
        generated.add(block.id);
        legacy.delete(block.id);
      }
    } catch {
      // Keep notes whose legacy version cannot establish where they came from.
    }
  }
  return generated;
}
function applyScreenplays(
  scripts: ScriptService,
  projectId: string,
  storyId: string,
  title: string,
  inputs: readonly ScreenplayPatch[],
  sceneIds: Map<string, string>,
  orderedScenes: readonly string[],
  preserveExistingNotes: boolean,
): ReadonlyMap<string, CharacterLookScene> {
  const valid = new Set(orderedScenes);
  const desired = new Map<string, ScriptLine[]>();
  for (const input of inputs) {
    const ref = input.sceneId ?? input.tempSceneKey;
    if (!ref) invalid('每一条正文补丁都必须提供真实或临时分场标识。');
    const id = sceneReference(ref, sceneIds, valid);
    if (input.sceneId && input.tempSceneKey
        && sceneReference(input.tempSceneKey, sceneIds, valid) !== id)
      invalid('正文的真实与临时分场标识不一致。');
    if (desired.has(id)) invalid('同一分场不能收到两条正文补丁。');
    desired.set(id, parseExchangeScene(input));
  }
  const active = scripts.listDocumentsByStory(projectId, storyId)
    .filter((document) => document.documentType === 'MAIN' && document.status === 'ACTIVE');
  if (active.length > 1) invalid('此作品有多份主剧本，请先确认唯一的主剧本。');
  const document = active[0] ?? scripts.createDocument({ projectId, storyId, title, documentType: 'MAIN' });
  const old = scripts.listBlocks(document.id);
  const generatedNotes = preserveExistingNotes ? generatedSceneNotes(scripts, document.id, old) : new Set<string>();
  const versions = new ScriptVersionService(
    scripts.getVersionRepository(), scripts.getDocumentRepository(),
    scripts.getBlockRepository(), scripts.getReferenceRepository(), {
      serializeBlocks: (data) => screenplayDocumentCodec.serializeBlocks(data),
      computeChecksum: (data) => createHash('sha256').update(data).digest('hex'),
    },
  );
  if (old.length) versions.createBeforeAiEditCheckpoint(document.id, projectId);
  type BlockPlan = { readonly block?: ScriptBlock; readonly input?: ScriptLine; readonly sceneId?: string };
  const plan: BlockPlan[] = [];
  const order = new Map(orderedScenes.map((id, index) => [id, index]));
  const unplaced = new Set(desired.keys());
  const placed = new Set<string>();
  const kept = new Set<string>();
  const appendScene = (sceneId: string, heading?: ScriptBlock, priorNotes: readonly ScriptBlock[] = []): void => {
    const [first, ...body] = desired.get(sceneId)!;
    const hasIncomingDurationNote = body.some(
      (line) => line.type === 'NOTE' && estimatedDurationNotePrefix.test(line.text),
    );
    const filteredPrior = hasIncomingDurationNote
      ? priorNotes.filter((note) => !estimatedDurationNotePrefix.test(note.text))
      : priorNotes;
    plan.push({ ...(heading ? { block: heading } : {}), input: first!, sceneId });
    for (const block of filteredPrior) {
      kept.add(block.id);
      plan.push({ block });
    }
    plan.push(...body.filter((line) => line.type !== 'NOTE' || !filteredPrior.some((note) => note.text === line.text))
      .map((input) => ({ input, sceneId })));
    unplaced.delete(sceneId);
    placed.add(sceneId);
  };
  const existing = new Set(old.filter((row) => row.type === 'SCENE_HEADING').map((row) => row.sceneId));
  const insertBefore = (rank: number): void => {
    for (const id of orderedScenes) {
      if ((order.get(id) ?? Infinity) >= rank) return;
      if (unplaced.has(id) && !existing.has(id)) appendScene(id);
    }
  };
  let replacing: string | null = null;
  for (const [index, block] of old.entries()) {
    if (block.type === 'SCENE_HEADING') {
      replacing = null;
      const id = block.sceneId;
      if (id) insertBefore(order.get(id) ?? -1);
      if (id && desired.has(id)) {
        if (placed.has(id)) invalid('原剧本有重复绑定到同一场的标题，请先整理该场。');
        replacing = id;
        const notes: ScriptBlock[] = [];
        if (preserveExistingNotes) {
          for (let next = index + 1; next < old.length && old[next]!.type !== 'SCENE_HEADING'; next += 1) {
            const following = old[next]!;
            if (following.type === 'NOTE' && !generatedNotes.has(following.id)) notes.push(following);
          }
        }
        appendScene(id, block, notes);
        continue;
      }
    } else if (replacing) {
      if (block.sceneId && block.sceneId !== replacing)
        invalid('原剧本场内正文的绑定不一致，请先整理该场。');
      if (!kept.has(block.id)) scripts.removeBlock(block.id, projectId);
      continue;
    } else if (block.sceneId && desired.has(block.sceneId)) {
      invalid('待修改分场的旧正文缺少正确绑定的标题。');
    }
    plan.push({ block });
  }
  insertBefore(Infinity);
  for (const [index, row] of plan.entries()) {
    if (row.block) {
      const updates = {
        ...(row.block.index === index ? {} : { index }),
        ...(row.input && row.block.text !== row.input.text ? { text: row.input.text } : {}),
      };
      if (Object.keys(updates).length) scripts.updateBlock(row.block.id, projectId, updates);
    } else {
      const input = row.input!;
      scripts.addBlock(projectId, {
        documentId: document.id, index, type: input.type, text: input.text,
        ...(row.sceneId ? { sceneId: row.sceneId } : {}),
        ...(input.type === 'NOTE' && automaticSceneNote.test(input.text) ?
          { metadataJson: JSON.stringify({ geminiGeneratedSceneNote: input.text }) } : {}),
      });
    }
  }
  scripts.updateDocument(document.id, projectId, { contentVersion: document.contentVersion + 1 });
  versions.createManualCheckpoint(document.id, projectId, exchangeScreenplayVersion);
  return new Map(scripts.listBlocks(document.id).flatMap((block) => block.type === 'SCENE_HEADING' && block.sceneId
    ? [[block.sceneId, { scriptId: document.id, headingBlockId: block.id }] as const] : []));
}
const GENDER_ZH_MAP: Readonly<Record<string, string>> = {
  male: '男', m: '男', man: '男', boy: '男', 男性: '男', 男: '男',
  female: '女', f: '女', woman: '女', girl: '女', 女性: '女', 女: '女',
  other: '其他', 'non-binary': '其他', nonbinary: '其他', nb: '其他', neutral: '其他', 中性: '其他', 无性别: '其他', 其他: '其他', 其它: '其他',
  unknown: '未知', unspecified: '未知', none: '未知', 'n/a': '未知', na: '未知', 未定: '未知', 未知: '未知', 保密: '未知',
};
function normalizeGenderZh(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return GENDER_ZH_MAP[trimmed.toLowerCase()] ?? trimmed;
}
function stageCharacter(
  notes: WritingNoteService,
  projectId: string,
  storyId: string,
  input: CharacterPatch,
): void {
  const fields = [
    ['身份', input.identity],
    ['性别', normalizeGenderZh(input.gender)],
    ['年龄', input.age],
    ['背景', input.background],
    ['简介', input.biography],
    ['核心目标', input.coreGoal],
    ['性格', input.personality],
    ['语言风格', input.speechStyle],
    ['配音参考覆盖', input.baseVoiceReferenceOverride],
    ['动作习惯', input.baseBehaviorHabitsOverride ?? input.behaviorHabits],
    ['人物关系', input.relationships?.map((item) => item.targetName + '：' + item.relation).join('；')],
    ['声音', input.voiceProfile && Object.values(input.voiceProfile).join('；')],
    ['特征行为', input.characterBehaviors?.map((item) => item.triggerContext + '：' + item.visualAction).join('；')],
    ['造型', input.sceneLooks?.map((item) => item.label + '：' + item.visualPromptZh).join('；')],
    ['时间线', input.timelineEvents?.map((item) => [item.storyTimeLabel, item.title].filter(Boolean).join('：')).join('；')],
  ];
  const lines = fields.flatMap(([label, value]) => value ? [label + '：' + value] : []);
  const body = [input.name, ...lines, '', JSON.stringify(input, null, 2)].join('\n');
  putNote(notes, projectId, storyId, '人物设定：' + input.name, body);
}
function stripUndefinedFields(
  record: Readonly<Record<string, unknown>> | undefined,
): Record<string, string> {
  if (!record) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(record)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}
function wrapCharacterPatchError(
  index: number,
  input: CharacterPatch,
  error: unknown,
): never {
  const message = error instanceof Error ? error.message : String(error);
  const prefix = `characterPatches[${index}]`;
  if (message.startsWith(prefix)) throw error instanceof Error ? error : new Error(message);
  const idLabel = input.characterId ?? input.tempCharacterKey ?? '未指定ID';
  throw new Error(`${prefix}（${input.name} / ${idLabel}）：${message}`);
}
function applyCharacter(
  characters: CharacterService,
  cast: StoryCastService,
  projectId: string,
  storyId: string,
  collectionId: string,
  input: CharacterPatch,
  field: string,
): string {
  const matches = input.characterId ? [] :
    characters.listCharacters(projectId, { collectionId }).filter((row) => row.name === input.name);
  if (matches.length > 1) invalid(field + '.characterId：当前作品中有重名角色，请填写要修改的真实角色标识。');
  const existing = input.characterId
    ? characters.getCharacter(projectId, input.characterId)
    : matches[0];
  if (existing && existing.collectionId !== collectionId)
    invalid(field + '.characterId（' + existing.name + '）：这是前作角色 ID。请用 characterLinks 导入本部，读回本部角色 ID 后再修改。');
  if (!existing && cast.list(projectId, storyId).some(({ name }) => normalizeWorkName(name) === normalizeWorkName(input.name)))
    invalid(field + '.tempCharacterKey（' + input.name + '）：本部已有同名关联角色，请沿用原角色档案。');
  const subtitle = input.subtitleTag?.trim();
  const legacy = splitLegacyRoleLabel(subtitle);
  const role = Object.values(CHARACTER_TAG_PRESETS).flat().find(({ label }) =>
    label === (input.roleLabel ?? legacy?.roleText ?? subtitle));
  const identity = input.identity ?? input.profileFields?.identity ?? legacy?.identity ?? (role?.label === subtitle ? undefined : subtitle);
  const positioning = input.positioning ?? identity;
  const goal = input.coreGoal ?? input.goal;
  const character = existing
    ? characters.updateCharacter(projectId, existing.id, {
      name: input.name,
      ...(role ? { roleLabel: role.label } : {}),
    })
    : characters.createCharacter({
      projectId, collectionId, name: input.name,
      ...(role ? { roleLabel: role.label } : {}),
    }).character;
  const stateId = character.defaultStateId;
  const state = characters.getState(projectId, stateId);
  const rawProfileFields = stripUndefinedFields(input.profileFields);
  if (rawProfileFields['gender']) {
    rawProfileFields['gender'] = normalizeGenderZh(rawProfileFields['gender']) ?? rawProfileFields['gender'];
  }
  const normalizedInputGender = normalizeGenderZh(input.gender);
  const rawFields: Record<string, string> = {
    ...rawProfileFields,
    ...(normalizedInputGender === undefined ? {} : { gender: normalizedInputGender }),
    ...(identity === undefined ? {} : { identity }),
    ...(input.voiceProfile ? {
      voiceTimbre: input.voiceProfile.timbre,
      speechPace: input.voiceProfile.pace,
      ...(input.voiceProfile.catchphrase === undefined ? {} : { catchphrase: input.voiceProfile.catchphrase }),
    } : {}),
  };
  const fields = normalizeCharacterProfileFields(rawFields, {
    isDefaultState: true,
    existingFields: state.profileFields,
  });
  const withVoice = input.voiceProfile
    ? JSON.stringify({ ...metadata(state.metadata), geminiVoiceProfile: input.voiceProfile }) : state.metadata;
  const tagged = role || input.group !== undefined || input.traits !== undefined;
  const tagMetadata = tagged ? withCharacterTagMeta(withVoice, {
    tier: role?.tier ?? existing?.tagMeta?.tier ?? null,
    group: input.group ?? existing?.tagMeta?.group ?? null,
    traits: input.traits ?? existing?.tagMeta?.traits ?? [],
  }) : withVoice;
  const existingTier = characterProfileTierFromMetadata(state.metadata);
  const shouldSetTier =
    input.profileTier !== undefined ||
    !existing ||
    input.roleLabel !== undefined ||
    input.subtitleTag !== undefined ||
    existingTier === null;
  const resolvedTier: CharacterProfileTier | null = shouldSetTier
    ? inferCharacterProfileTier({
        profileTier: input.profileTier,
        roleLabel: role?.label ?? existing?.roleLabel ?? input.roleLabel,
        subtitleTag: input.subtitleTag,
      })
    : existingTier;
  const finalMetadata =
    resolvedTier !== existingTier || tagMetadata !== state.metadata
      ? withCharacterProfileTier(tagMetadata, resolvedTier)
      : tagMetadata;
  characters.updateState(projectId, stateId, {
    baseBehaviorHabitsOverride: input.baseBehaviorHabitsOverride ?? input.behaviorHabits,
    ...(input.age === undefined ? {} : { ageLabel: input.age }),
    ...(input.background === undefined ? {} : { backgroundStoryOverride: input.background }),
    coreBiographyOverride: input.biography ?? (state.coreBiographyOverride?.trim() ? undefined : input.background),
    ...(input.personality === undefined ? {} : { corePersonalityOverride: input.personality }),
    ...(input.speechStyle === undefined ? {} : { baseSpeechStyleOverride: input.speechStyle }),
    ...(input.relationships === undefined ? {} : {
      baseRelationshipNotesOverride: input.relationships.map((item) => item.targetName + '：' + item.relation).join('\n'),
    }),
    ...(input.baseVoiceReferenceOverride !== undefined
      ? { baseVoiceReferenceOverride: input.baseVoiceReferenceOverride }
      : input.voiceProfile
        ? { baseVoiceReferenceOverride: input.voiceProfile.habitualTone }
        : {}),
    ...(Object.keys(fields).length === 0 ? {} : { profileFields: fields }),
    ...(finalMetadata === state.metadata ? {} : { metadata: finalMetadata }),
  });
  const member = cast.list(projectId, storyId).find((row) => row.characterId === character.id);
  const castFields = {
    ...(positioning === undefined ? {} : { positioning }),
    ...(goal === undefined ? {} : { goal }),
  };
  if (!member) cast.add(projectId, storyId, character.id, castFields);
  else if (Object.keys(castFields).length) cast.update(projectId, member.id, castFields);
  return character.id;
}
function applyLooksAndBehaviors(
  characters: CharacterService,
  scripts: ScriptService,
  projectId: string,
  storyId: string,
  characterId: string,
  input: CharacterPatch,
  sceneIds: Map<string, string>,
  validScenes: Set<string>,
  library?: ReferenceLibrary | null,
): ReadonlyMap<string, string> {
  const character = characters.getCharacter(projectId, characterId);
  const stateId = character.defaultStateId;
  const states = characters.listStates(projectId, characterId);
  const active = scripts.listDocumentsByStory(projectId, storyId)
    .find((document) => document.documentType === 'MAIN' && document.status === 'ACTIVE');
  const headings = new Map<string, CharacterLookScene>();
  if (active) {
    for (const block of scripts.listBlocks(active.id)) {
      if (block.type !== 'SCENE_HEADING' || !block.sceneId) continue;
      if (headings.has(block.sceneId)) {
        invalid('角色造型的主剧本包含重复绑定的分场标题。');
      }
      headings.set(block.sceneId, { scriptId: active.id, headingBlockId: block.id });
    }
  }
  const lookStates = new Map<string, string>();
  const statesById = new Map(states.map((state) => [state.id, state]));
  const statesByName = new Map<string, { id: string; lookKey?: string }>();
  for (const state of states) {
    const custom = metadata(state.metadata)['geminiExchangeLook'];
    const lookKey =
      custom && typeof custom === 'object' && 'lookKey' in custom && typeof custom.lookKey === 'string'
        ? custom.lookKey
        : undefined;
    if (lookKey) lookStates.set(lookKey, state.id);
    statesByName.set(state.name, { id: state.id, lookKey });
  }
  const lookKeys = new Set<string>();
  const lookLabels = new Set<string>();
  const updatedStates = new Set<string>();
  const assignedScenes = new Set<string>();
  for (const [lookIndex, look] of (input.sceneLooks ?? []).entries()) {
    if (lookKeys.has(look.lookKey)) invalid(`sceneLooks[${lookIndex}].lookKey：同一角色的造型标识重复。`);
    if (lookLabels.has(look.label)) invalid(`sceneLooks[${lookIndex}].label：同一角色的造型名称重复。`);
    lookKeys.add(look.lookKey);
    lookLabels.add(look.label);
    const byKey = lookStates.get(look.lookKey);
    const byName = statesByName.get(look.label);
    if (look.stateId && !statesById.has(look.stateId)) {
      invalid(`sceneLooks[${lookIndex}].stateId：所选造型不属于该角色。`);
    }
    if (look.stateId && byKey && byKey !== look.stateId) {
      invalid(`sceneLooks[${lookIndex}]：角色造型「${look.label}」的 stateId 与 lookKey 指向两个已有造型。`);
    }
    if (!look.stateId && byKey && byName && byKey !== byName.id)
      invalid('角色造型「' + look.label + '」的名称和标识指向两个已有造型。');
    const stateIdForLook = look.stateId ?? byKey ?? byName?.id;
    const state = stateIdForLook
      ? characters.getState(projectId, stateIdForLook)
      : characters.createState({ projectId, characterId, name: look.label });
    if (updatedStates.has(state.id)) invalid('同一角色造型被重复修改：' + look.label);
    updatedStates.add(state.id);
    const mappedSceneIds = look.boundSceneRefs.map((ref) => sceneReference(ref, sceneIds, validScenes));
    const mappedSceneSet = new Set(mappedSceneIds);
    const pendingSceneRefs: string[] = [];
    const sceneLooks = mappedSceneIds.flatMap((sceneId) => {
      if (assignedScenes.has(sceneId)) invalid('同一角色在同一场指定了多个造型。');
      assignedScenes.add(sceneId);
      const heading = headings.get(sceneId);
      if (heading) return [heading];
      pendingSceneRefs.push(sceneId);
      return [];
    });
    const mappedHeadings = new Set(sceneLooks.map((row) => row.headingBlockId));
    for (const other of characters.listStates(projectId, characterId)) {
      if (other.id === state.id || mappedSceneSet.size === 0) continue;
      const existing = characterLookScenes(other.metadata);
      const remaining = existing.filter((row) => !mappedHeadings.has(row.headingBlockId));
      const otherMeta = metadata(other.metadata);
      const otherCustom = otherMeta['geminiExchangeLook'];
      const otherBound =
        otherCustom && typeof otherCustom === 'object' && 'boundSceneRefs' in otherCustom && Array.isArray(otherCustom.boundSceneRefs)
          ? otherCustom.boundSceneRefs.filter((ref): ref is string => typeof ref === 'string' && !mappedSceneSet.has(ref))
          : null;
      const customChanged =
        otherBound !== null &&
        Array.isArray((otherCustom as { boundSceneRefs?: unknown }).boundSceneRefs) &&
        otherBound.length !== (otherCustom as { boundSceneRefs: unknown[] }).boundSceneRefs.length;
      if (remaining.length !== existing.length || customChanged) {
        const updatedMeta = withCharacterLookScenes(other.metadata, remaining);
        const parsedMeta = metadata(updatedMeta);
        if (customChanged && otherCustom && typeof otherCustom === 'object') {
          const pending = 'pendingSceneRefs' in otherCustom && Array.isArray(otherCustom.pendingSceneRefs)
            ? otherCustom.pendingSceneRefs.filter((ref) => !mappedSceneSet.has(ref)) : [];
          parsedMeta['geminiExchangeLook'] = { ...otherCustom, boundSceneRefs: otherBound, pendingSceneRefs: pending };
        }
        characters.updateState(projectId, other.id, { metadata: JSON.stringify(parsedMeta) });
      }
    }
    const priorMeta = metadata(state.metadata);
    const priorCustom =
      priorMeta['geminiExchangeLook'] &&
      typeof priorMeta['geminiExchangeLook'] === 'object' &&
      !Array.isArray(priorMeta['geminiExchangeLook'])
        ? (priorMeta['geminiExchangeLook'] as Record<string, unknown>)
        : null;
    const priorContinuity =
      priorCustom?.['continuityState'] &&
      typeof priorCustom['continuityState'] === 'object' &&
      !Array.isArray(priorCustom['continuityState'])
        ? (priorCustom['continuityState'] as Record<string, unknown>)
        : {};
    const mergedContinuity: {
      dayIndex?: number;
      weatherState?: string;
      generalState?: string;
      damageState?: string;
      injuryState?: string;
    } = {
      dayIndex: 0,
      weatherState: '',
      damageState: '',
      injuryState: '',
      ...priorContinuity,
      ...Object.fromEntries(
        Object.entries((look.continuityState ?? {}) as Record<string, unknown>).filter(([, value]) => value !== undefined),
      ),
    };
    const mergedVisualPromptZh =
      look.visualPromptZh ??
      (typeof priorCustom?.['visualPromptZh'] === 'string' ? priorCustom['visualPromptZh'] : '');
    const priorLookProfileFields =
      priorCustom?.['profileFields'] &&
      typeof priorCustom['profileFields'] === 'object' &&
      !Array.isArray(priorCustom['profileFields'])
        ? stripUndefinedFields(priorCustom['profileFields'] as Record<string, unknown>)
        : {};
    const lookFields = look.profileFields;
    const incomingLookFields = lookFields
      ? stripUndefinedFields({
          ...lookFields,
          ...(lookFields.bodyType !== undefined || lookFields.body !== undefined
            ? { bodyType: lookFields.bodyType ?? lookFields.body }
            : {}),
          ...(lookFields.hairStyle !== undefined || lookFields.hairstyle !== undefined
            ? { hairStyle: lookFields.hairStyle ?? lookFields.hairstyle }
            : {}),
          ...(lookFields.props !== undefined || lookFields.carriedItems !== undefined
            ? { props: lookFields.props ?? lookFields.carriedItems }
            : {}),
        })
      : undefined;
    const mergedLookFields =
      incomingLookFields !== undefined || Object.keys(priorLookProfileFields).length > 0
        ? { ...priorLookProfileFields, ...(incomingLookFields ?? {}) }
        : undefined;
    const costume =
      look.costumeDbId === null || look.costumeDbId === undefined
        ? null
        : library?.get('costumes', look.costumeDbId);
    const existing = {
      ...priorMeta,
      geminiExchangeLook: {
        ...(priorCustom ?? {}),
        ...look,
        lookKey: (typeof priorCustom?.['lookKey'] === 'string' ? priorCustom['lookKey'] : undefined) ?? byName?.lookKey ?? look.lookKey,
        visualPromptZh: mergedVisualPromptZh,
        continuityState: mergedContinuity,
        ...(mergedLookFields ? { profileFields: mergedLookFields } : {}),
        boundSceneRefs: mappedSceneIds,
        pendingSceneRefs,
        costume: costume
          ? { table: costume.table, id: costume.id, title: costume.title, images: costume.images }
          : (look.costumeDbId === null ? null : (priorCustom?.['costume'] ?? null)),
      },
    };
    let existingNote: string;
    try {
      existingNote = characterLookNotes(state.metadata) ?? '';
    } catch {
      existingNote = '';
    }
    const shouldKeepExistingNote =
      Boolean(stateIdForLook) &&
      Boolean(existingNote) &&
      look.profileFields?.appearanceNotes === undefined &&
      look.visualPromptZh === undefined &&
      look.continuityState === undefined;
    const appearanceNotes = shouldKeepExistingNote
      ? existingNote
      : [
          mergedLookFields?.['appearanceNotes'] ?? mergedVisualPromptZh,
          ['时间', mergedContinuity.dayIndex === undefined ? '' : '第' + String(mergedContinuity.dayIndex) + '天'],
          ['天气', mergedContinuity.weatherState],
          ['整体状态', mergedContinuity.generalState],
          ['污损', mergedContinuity.damageState],
          ['伤病', mergedContinuity.injuryState],
        ]
          .map((entry) => (typeof entry === 'string' ? entry : entry[1] ? entry.join('：') : ''))
          .filter(Boolean)
          .join('；');
    const appearance = withCharacterLookNotes(
      JSON.stringify(existing),
      Array.from(appearanceNotes).slice(0, 4000).join(''),
    );
    const rawLookProfileFields = incomingLookFields
      ? Object.fromEntries(
          CHARACTER_LOOK_PROFILE_KEYS.flatMap((key) => {
            const value = incomingLookFields[key];
            return value === undefined ? [] : [[key, value] as const];
          }),
        )
      : undefined;
    const profileFields = rawLookProfileFields
      ? normalizeCharacterProfileFields(rawLookProfileFields, {
          isDefaultState: false,
          existingFields: state.profileFields,
        })
      : undefined;
    const mergedSceneLooks =
      stateIdForLook && look.boundSceneRefs.length === 0 && characterLookScenes(state.metadata).length > 0
        ? characterLookScenes(state.metadata)
        : sceneLooks;
    characters.updateState(projectId, state.id, {
      name: look.label,
      metadata: withCharacterLookScenes(appearance, mergedSceneLooks),
      ...(profileFields && Object.keys(profileFields).length > 0 ? { profileFields } : {}),
    });
    lookStates.set(look.lookKey, state.id);
  }
  if (!input.characterBehaviors?.length) return lookStates;
  const state = characters.getState(projectId, stateId);
  const behaviors = new Map(characterBehaviors(state.metadata).map((entry) => [entry.id, entry]));
  const updated = new Set<string>();
  for (const item of input.characterBehaviors) {
    if (updated.has(item.behaviorKey)) invalid('同一角色的特征行为标识重复。');
    updated.add(item.behaviorKey);
    const stateIds = [...new Set(item.applicableLookKeys.map((key) => {
      const found = lookStates.get(key);
      if (!found) invalid('特征行为所引用的角色造型不存在。');
      return found;
    }))];
    const existing = behaviors.get(item.behaviorKey);
    const behavior: CharacterBehavior = {
      ...existing,
      id: item.behaviorKey,
      name: item.displayName ?? (existing ? readableCharacterBehavior(existing).name : characterBehaviorDisplayName(item.visualAction)),
      kind: item.kind ?? existing?.kind
        ?? (/(?:^|[-_])expr(?:[-_]|$)/iu.test(item.behaviorKey) ? 'MICRO_EXPRESSION' : 'HABIT_ACTION'),
      triggers: [Array.from(item.triggerContext).slice(0, 40).join('')].filter(Boolean),
      triggerContext: item.triggerContext,
      videoPrompt: item.visualAction,
      lookBinding: stateIds.length ? { mode: 'SPECIFIC', stateIds } : { mode: 'ALL' },
    };
    behaviors.set(item.behaviorKey, behavior);
  }
  characters.updateState(projectId, stateId, {
    metadata: withCharacterBehaviors(state.metadata, [...behaviors.values()]),
  });
  return lookStates;
}
export function exchangeBriefTargets(brief: NonNullable<CreativeReplyPatches['briefPatch']>, category: 'MOVIE' | 'SHORT_DRAMA') {
  const target = brief.targetLength?.trim();
  const legacy = /^(\d+)\s*(集|分钟)$/u.exec(target ?? '');
  const legacyCount = Number(legacy?.[1]);
  const episodes = category === 'SHORT_DRAMA' && legacy?.[2] === '集' &&
    legacyCount >= 1 && legacyCount <= 10_000 ? legacyCount : undefined;
  const minutes = category === 'MOVIE' && legacy?.[2] === '分钟' &&
    legacyCount >= 1 && legacyCount <= 100_000 ? legacyCount : undefined;
  return {
    targetEpisodeCount: brief.targetEpisodeCount ?? episodes,
    targetDurationMinutes: brief.targetDurationMinutes ?? minutes,
    pendingTarget: episodes === undefined && minutes === undefined ? target : undefined,
  };
}
export function applyExchangePatches(
  db: Database.Database,
  projectId: string,
  storyId: string,
  patches: CreativeReplyPatches,
  library?: ReferenceLibrary | null,
  priorScenes?: Readonly<Record<string, string>>,
  options: {
    preserveExistingAssetSceneLinks?: boolean;
    preserveExistingScreenplayNotes?: boolean;
    requireBoundCast?: boolean;
    directorCore?: DirectorCorePublicApi | null;
  } = {},
): {
  saved: true;
  scenes: Record<string, string>;
  pendingSegments: number;
  portfolioSegmentsApplied?: PortfolioSegmentsApplySummary;
  unboundCast?: { sceneId: string; names: string[] }[];
} {
  return db.transaction(() => {
    const stories = new StoryService(db);
    const profiles = new StoryProfileService(db);
    const notes = new WritingNoteService(db);
    const works = new WorkLinkService(db);
    const characters = new CharacterService(db);
    const cast = new StoryCastService(db);
    const scripts = new ScriptService(db);
    const current = works.get(projectId, storyId);
    if (!current.category) invalid('先在写作台确认作品赛道，再导入创作回执。');
    const brief = patches.briefPatch;
    if (brief) {
      if (brief.title && brief.title !== current.title) works.rename(projectId, storyId, brief.title);
      const storyFields = {
        ...(brief.genre === undefined ? {} : { genre: brief.genre }),
        ...(brief.tone === undefined ? {} : { tone: brief.tone }),
        ...(brief.synopsis === undefined ? {} : { synopsis: brief.synopsis }),
        ...(brief.logline === undefined ? {} : { logline: brief.logline }),
      };
      if (Object.keys(storyFields).length) stories.updateStory(storyId, projectId, storyFields);
      const { targetEpisodeCount, targetDurationMinutes, pendingTarget } = exchangeBriefTargets(brief, current.category);
      const theme = brief.theme ?? brief.coreTheme;
      const profileFields = {
        ...(theme === undefined ? {} : { theme }),
        ...(brief.coreConflict === undefined ? {} : { coreConflict: brief.coreConflict }),
        ...(targetEpisodeCount === undefined ? {} : { targetEpisodeCount }),
        ...(targetDurationMinutes === undefined ? {} : { targetDurationMinutes }),
        ...(brief.targetAudience === undefined ? {} : { targetAudience: brief.targetAudience }),
      };
      if (Object.keys(profileFields).length) profiles.setStoryProfile(projectId, storyId, profileFields);
      if (pendingTarget || brief.pendingFields?.length)
        putNote(notes, projectId, storyId, '立项待定事项：Gemini', [
          ...(pendingTarget ? ['目标篇幅：' + pendingTarget] : []), ...(brief.pendingFields ?? []),
        ].join('\n'));
    }
    if (patches.worldBiblePatch)
      applyWorld(new WritingWorldService(db), projectId, storyId, patches.worldBiblePatch);
    if (patches.mapPatch) {
      const nodeKeys = new Set(patches.mapPatch.nodes.map((node) => node.nodeKey));
      if (nodeKeys.size !== patches.mapPatch.nodes.length ||
          patches.mapPatch.nodes.some((node) => node.connectedTo.some((key) => !nodeKeys.has(key))))
        invalid('地图草案包含缺失或重复的空间节点。');
      putNote(notes, projectId, storyId, '空间地图草案：Gemini', JSON.stringify(patches.mapPatch, null, 2));
    }
    const formal = new Map<string, { index: number; input: CharacterPatch }>();
    for (const [index, input] of (patches.characterPatches ?? []).entries()) {
      if (input.stage === 'draft') {
        stageCharacter(notes, projectId, storyId, normalizeAndDeriveCharacterBehaviors(input));
      } else {
        if (!current.collectionId) invalid('当前作品尚未绑定角色合集，不能导入正式角色。');
        try {
          const id = applyCharacter(characters, cast, projectId, storyId, current.collectionId, input, `characterPatches[${index}]`);
          if (formal.has(id)) invalid(`characterPatches[${index}]（${input.name} / ${id}）：同一正式角色被重复修改。`);
          formal.set(id, { index, input });
        } catch (error) {
          wrapCharacterPatchError(index, input, error);
        }
      }
    }
    const tempScenes = new Map(Object.entries(priorScenes ?? {}));
    if (patches.outlinePatch) {
      for (const [key, id] of applyOutline(stories, profiles, projectId, storyId, patches.outlinePatch, current.category)) {
        if (tempScenes.has(key) && tempScenes.get(key) !== id)
          invalid('临时分场标识与本回执已经导入的分场不一致。');
        tempScenes.set(key, id);
      }
    }
    for (const phase of patches.outlinePatch?.phaseSummaries ?? []) {
      putNote(notes, projectId, storyId, '阶段大纲：' + phase.rangeLabel, [
        phase.summary,
        ...(phase.paywallHookEpisode == null ? [] : ['付费钩子：第' + phase.paywallHookEpisode + '集']),
        ...(phase.paywallHookReason ? [phase.paywallHookReason] : []),
      ].join('\n'));
    }
    const orderedScenes = stories.getStorySnapshot(storyId, projectId).acts.flatMap(
      ({ sequences }) => sequences.flatMap(({ scenes }) => scenes.map(({ scene }) => scene.id)),
    );
    const validScenes = new Set(orderedScenes);
    const resolveScene = (ref: string) => sceneReference(ref, tempScenes, validScenes);
    const names = exchangeCharacterNames(characters, cast, projectId, storyId, current.collectionId);
    if (formal.size) {
      applyExchangeCastRelations(
        db,
        projectId,
        names,
        new Map([...formal.entries()].map(([id, entry]) => [id, entry.input])),
      );
    }
    const screenplay = patches.screenplayPatches ?? [];
    const headings = screenplay.length ? applyScreenplays(
      scripts, projectId, storyId, works.get(projectId, storyId).title,
      screenplay, tempScenes, orderedScenes, options.preserveExistingScreenplayNotes ?? false,
    ) : new Map<string, CharacterLookScene>();
    const unboundCast: { sceneId: string; names: string[] }[] = [];
    for (const item of screenplay) {
      const sceneId = resolveScene((item.sceneId ?? item.tempSceneKey)!);
      const missing = bindExchangeSceneCast(stories, characters, projectId, sceneId, names, item);
      if (options.requireBoundCast && missing.length) throw new UnboundScreenplayCastError(item.slugline, missing);
      if (missing.length) unboundCast.push({ sceneId, names: missing });
      if (item.continuityCheck || item.episodeHeader !== undefined || item.isEpisodeEnd !== undefined || item.cliffhangerType !== undefined)
        putNote(notes, projectId, storyId, '剧本连续性检查：Gemini', JSON.stringify({
          episodeHeader: item.episodeHeader, continuityCheck: item.continuityCheck,
          isEpisodeEnd: item.isEpisodeEnd, cliffhangerType: item.cliffhangerType,
        }, null, 2), sceneId);
    }
    for (const [id, { index, input }] of formal) {
      if (!(input.sceneLooks?.length || input.characterBehaviors?.length || input.timelineEvents?.length)) continue;
      try {
        const lookStates = applyLooksAndBehaviors(characters, scripts, projectId, storyId, id, input, tempScenes, validScenes, library);
        const explicit = new Set<string>(Object.keys(input.profileFields ?? {}));
        if (input.baseBehaviorHabitsOverride !== undefined || input.behaviorHabits !== undefined) explicit.add('habits');
        backfillCharacterBaseFields(db, projectId, id, explicit);
        if (input.timelineEvents?.length)
          applyExchangeCharacterTimeline(db, characters, projectId, id, input.timelineEvents, lookStates, resolveScene);
      } catch (error) {
        wrapCharacterPatchError(index, input, error);
      }
    }
    for (const item of screenplay) {
      const sceneId = resolveScene((item.sceneId ?? item.tempSceneKey)!);
      const heading = headings.get(sceneId);
      for (const [kind, values] of screenplayRequirements(item)) {
        const wardrobe = kind === '服装绑定';
        const requested = wardrobe && !values.length && item.wardrobeBindings === undefined && options.preserveExistingScreenplayNotes
          ? savedExchangeWardrobe(characters, projectId, names, item.castList, heading) : values;
        const readable = wardrobe
          ? bindExchangeWardrobe(characters, projectId, names, item.castList, heading, requested,
            options.preserveExistingScreenplayNotes ? sceneId : undefined) : values;
        if (wardrobe && options.preserveExistingScreenplayNotes && requested.length) {
          const current = new Set(readable);
          for (const note of notes.list(projectId, storyId, { anchor: { sceneId } })) {
            if (note.origin === 'IMPORTED' && note.kind === 'NOTE' && !note.attachments.length &&
                note.title === '服装绑定：' + Array.from(note.body).slice(0, 96).join('') && !current.has(note.body)) {
              notes.delete(projectId, note.id);
            }
          }
        }
        for (const value of readable)
          putNote(notes, projectId, storyId, kind + '：' + Array.from(value).slice(0, 96).join(''), value, sceneId);
      }
      bindDeferredWardrobe(characters, projectId, names, item.castList, sceneId, heading);
    }
    if (patches.assetPlanPatches)
      applyExchangeAssetPlan(db, projectId, storyId, patches.assetPlanPatches, resolveScene, library, options.preserveExistingAssetSceneLinks);
    const segments = new Set<string>();
    const resolvedSegmentEntries: ResolvedSegmentPromptPatch[] = [];
    for (const item of patches.segmentAndPromptPatches ?? []) {
      const sceneId = sceneReference(item.sceneRef, tempScenes, validScenes);
      const key = sceneId + ':' + item.segmentIndex;
      if (segments.has(key)) invalid('同一分场的导演提示词草稿编号重复。');
      segments.add(key);
      putNote(notes, projectId, storyId, EXCHANGE_SEGMENT_NOTE_PREFIX + item.segmentIndex,
        JSON.stringify({ ...item, sceneRef: sceneId }, null, 2), sceneId);
      resolvedSegmentEntries.push({ sceneId, patch: item });
    }
    let portfolioSegmentsApplied: PortfolioSegmentsApplySummary | undefined;
    if (resolvedSegmentEntries.length > 0 && options.directorCore) {
      portfolioSegmentsApplied = applyDirectPortfolioSegmentsAndPrompts(
        db,
        projectId,
        storyId,
        resolvedSegmentEntries,
        options.directorCore,
        current.category,
      );
    }
    if (patches.referenceCitations?.length)
      putNote(notes, projectId, storyId, '资料引用：Gemini', JSON.stringify(patches.referenceCitations, null, 2));
    if (patches.sceneDpLockPatches?.length) {
      if (current.category === 'SHORT_DRAMA') {
        invalid('短剧台作品不支持分场摄影锁（sceneDpLockPatches），请仅在电影台作品中配置。');
      }
      const dpLocks = new SceneDpLockRepository(db);
      for (const item of patches.sceneDpLockPatches) {
        const sceneId = sceneReference(item.sceneId, tempScenes, validScenes);
        dpLocks.upsert({
          projectId,
          sceneId,
          ...(item.enabled !== undefined ? { enabled: item.enabled } : {}),
          ...(item.keyLightDirection !== undefined
            ? { keyLightDirection: item.keyLightDirection }
            : {}),
          ...(item.contrastRatio !== undefined ? { contrastRatio: item.contrastRatio } : {}),
          ...(item.colorTempKelvin !== undefined ? { colorTempKelvin: item.colorTempKelvin } : {}),
          ...(item.lutPresetId !== undefined ? { lutPresetId: item.lutPresetId } : {}),
          ...(item.colorPaletteNotes !== undefined
            ? { colorPaletteNotes: item.colorPaletteNotes }
            : {}),
          ...(item.defaultFocalMm !== undefined ? { defaultFocalMm: item.defaultFocalMm } : {}),
          ...(item.dofStyle !== undefined ? { dofStyle: item.dofStyle } : {}),
          ...(item.aspectRatio !== undefined ? { aspectRatio: item.aspectRatio } : {}),
          ...(item.axisRuleNote !== undefined ? { axisRuleNote: item.axisRuleNote } : {}),
        });
      }
    }
    return {
      saved: true as const,
      scenes: Object.fromEntries(tempScenes),
      pendingSegments: segments.size,
      ...(portfolioSegmentsApplied ? { portfolioSegmentsApplied } : {}),
      ...(unboundCast.length ? { unboundCast } : {}),
    };
  })();
}
