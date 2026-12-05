import type Database from 'better-sqlite3';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import type { CreativeReplyPatches, ExchangeTask } from '@hairuibo/shared-types';
import type { ExchangeResumeContext, ExchangeResumeRequest, ExchangeResumeResult } from '../../shared/gemini-exchange';
import { chineseNumber, episodeNumber } from '../ipc/douyin-screenplay-export';
import { readExchangeSnapshot, type ExchangeSnapshot } from './export-creative-pack';
import { scriptScenes } from './sop-evidence';

const numberToken = '[0-9零一二三四五六七八九十百千两]+';
const ordinalPattern = new RegExp(`第\\s*(${numberToken})\\s*([集幕场])`, 'gu');
const positionPattern = new RegExp(`^(?:第\\s*(${numberToken})\\s*([集幕])\\s*(?:的\\s*)?)?(?:第\\s*(${numberToken})\\s*场)`, 'u');
const explicitCheckpoint = new RegExp(
  `(?:从|接着|接续|已完成|已写完)\\s*(第\\s*${numberToken}\\s*[集幕场](?:\\s*(?:的\\s*)?第\\s*${numberToken}\\s*场)?)(?:\\s*(末尾|结束后|之后|以后|后面|后|写完))?`,
  'gu',
);
const targetPhrase = /(?:继续(?:写|创作)|接(?:下来|着)(?:写|创作)|续写|补写|补齐|写到|写至|改写|重写)\s*[：:]?\s*(第[^，。；？！\n]{1,40})/gu;
const episodeRange = new RegExp(`^第\\s*(${numberToken})\\s*集?\\s*[-–—~至到]\\s*第?\\s*(${numberToken})\\s*集`, 'u');
const positionReference = new RegExp(`第\\s*${numberToken}\\s*[集幕场](?:\\s*(?:的\\s*)?第\\s*${numberToken}\\s*场)?`, 'gu');
const normalize = (value: string): string => value.normalize('NFKC').replace(/\s+/gu, '').toLowerCase();

interface LocatedScene {
  readonly id: string;
  readonly title: string;
  readonly actId: string;
  readonly unit: number;
  readonly order: number;
  readonly overall: number;
}

function outlineScenes(snapshot: ExchangeSnapshot): LocatedScene[] {
  const all: LocatedScene[] = [];
  for (const [index, act] of snapshot.outline.acts.entries()) {
    for (const [sceneIndex, scene] of act.sequences.flatMap((sequence) => sequence.scenes).entries()) {
      all.push({
        id: scene.sceneId, title: scene.title ?? '',
        actId: act.actId, unit: index + 1, order: sceneIndex + 1, overall: all.length + 1,
      });
    }
  }
  return all;
}

function workFor(db: Database.Database, input: ExchangeResumeRequest) {
  const works = new WorkLinkService(db).list(input.projectId);
  const named = Array.from(input.request.matchAll(/《([^》]+)》/gu), (match) => normalize(match[1]!));
  const text = normalize(input.request);
  const matching = named.length
    ? works.filter((work) => named.includes(normalize(work.title)))
    : works.filter((work) => {
        const title = normalize(work.title);
        return title.length >= 2 && text.includes(title);
      });
  const requestedWorks = named.length
    ? matching
    : matching.filter((work) => !matching.some((candidate) =>
        candidate !== work && normalize(candidate.title) !== normalize(work.title) &&
        normalize(candidate.title).includes(normalize(work.title)),
      ));
  if (requestedWorks.length > 1) throw new Error('这条消息匹配多个作品，请用《作品全名》指定其中一部。');
  if (requestedWorks[0] && (!named.length || named.every((title) => title === normalize(requestedWorks[0]!.title))))
    return requestedWorks[0];
  if (named.length) throw new Error('当前项目找不到指定作品，请检查《作品全名》。');
  const current = works.find((work) => work.storyId === input.currentStoryId);
  if (current) return current;
  if (works.length === 1) return works[0]!;
  throw new Error('请用《作品全名》指定要导出的作品，或在作品页说“给当前作品导出续写包”。');
}

function labelOf(scene: LocatedScene, shortDrama: boolean): string {
  const unit = shortDrama ? '集' : '幕';
  return `第${chineseNumber(scene.unit)}${unit} · 第${chineseNumber(scene.order)}场${scene.title ? ` · ${scene.title}` : ''}`;
}

function sceneAt(position: string, scenes: readonly LocatedScene[], shortDrama: boolean) {
  const match = positionPattern.exec(position);
  if (!match) return undefined;
  const scene = episodeNumber(match[3]!);
  if (match[1]) {
    const unit = episodeNumber(match[1]);
    if (match[2] !== (shortDrama ? '集' : '幕')) return undefined;
    return scenes.find((item) => item.unit === unit && item.order === scene);
  }
  return scenes.find((item) => item.overall === scene);
}

export function resolveExchangeResume(db: Database.Database, input: ExchangeResumeRequest): ExchangeResumeResult {
  const work = workFor(db, input);
  const { formatTrack, snapshot } = readExchangeSnapshot(db, input.projectId, work.storyId);
  const shortDrama = formatTrack === 'SHORT_DRAMA';
  const unit = shortDrama ? '集' : '幕';
  const scenes = outlineScenes(snapshot);
  const { authored } = scriptScenes(snapshot);
  const hasBody = (scene: LocatedScene) => Boolean(authored.get(scene.id)?.narrative.length);
  const saved = scenes.filter(hasBody);
  const request = input.request.trim().normalize('NFKC');
  const hints = request.replace(/《[^》]+》/gu, '');
  const checkpointMatch = Array.from(hints.matchAll(explicitCheckpoint)).find((match) =>
    Boolean(match[2]) || /^(?:已完成|已写完)/u.test(match[0]),
  );
  let checkpoint: LocatedScene | undefined;
  if (checkpointMatch) {
    const reference = checkpointMatch[1]!;
    const keys = Array.from(reference.matchAll(ordinalPattern));
    const pickedScene = sceneAt(reference, scenes, shortDrama);
    const checkpointIndex = keys[0] && episodeNumber(keys[0][1]!);
    checkpoint = keys.at(-1)?.[2] === '场'
      ? saved.find((scene) => scene.id === pickedScene?.id)
      : keys[0]?.[2] === unit ? scenes.filter((scene) => scene.unit === checkpointIndex).at(-1) : undefined;
    if (checkpoint && !hasBody(checkpoint)) checkpoint = undefined;
    if (!checkpoint) throw new Error(`指定的续写断点「${reference}」还没有已绑定正文，请检查大纲和剧本。`);
  }

  const targetScope: ExchangeTask['targetScope'] = { actIds: [], episodeNumbers: [], sceneIds: [], characterIds: [] };
  const target = Array.from(hints.matchAll(targetPhrase)).at(-1)?.[1];
  const explicitTarget = target ?? (checkpointMatch ? undefined : Array.from(hints.matchAll(positionReference)).at(-1)?.[0]);
  let targetUnit: number | undefined;
  let targetScene: LocatedScene | undefined;
  let targetLabel: string | undefined;
  if (explicitTarget) {
    const range = shortDrama ? episodeRange.exec(explicitTarget) : null;
    const scene = sceneAt(explicitTarget, scenes, shortDrama);
    if (range) {
      const first = episodeNumber(range[1]!);
      const last = episodeNumber(range[2]!);
      if (!first || !last || last < first || last > 100_000 || last - first >= 1_000)
        throw new Error('续写集数范围无效，请检查起止集数。');
      for (let index = first; index <= last; index++) targetScope.episodeNumbers.push(index);
      targetUnit = first;
      targetLabel = `第${chineseNumber(first)}至第${chineseNumber(last)}集`;
    } else if (scene) {
      if (hasBody(scene) && !allowsResumeOverwrite(request))
        throw new Error('目标场已有正文。如需改动，请明确说“改写”或“重写”，并指定场次。');
      targetScope.sceneIds.push(scene.id);
      targetScene = scene;
      targetLabel = labelOf(scene, shortDrama);
    } else {
      const indices = Array.from(explicitTarget.matchAll(ordinalPattern));
      const hasSceneOrdinal = indices.some((match) => match[2] === '场');
      const ordinal = indices.find((match) => match[2] === unit);
      const index = ordinal && episodeNumber(ordinal[1]!);
      if (index && index <= 100_000) {
        targetUnit = index;
        targetLabel = hasSceneOrdinal ? indices.map((match) => match[0]).join(' · ') : `第${chineseNumber(index)}${unit}`;
        if (shortDrama) targetScope.episodeNumbers.push(index);
        else {
          const act = snapshot.outline.acts[index - 1];
          if (!act) throw new Error('请先在大纲中新建目标幕，再导出续写包。');
          targetScope.actIds.push(act.actId);
        }
      } else if (indices.length && !hasSceneOrdinal) {
        throw new Error(`这部作品按「${unit}」组织，请用正确的幕或集编号。`);
      } else if (indices.length) {
        throw new Error(`找不到该场。新增场次时请同时指定所属的${unit}。`);
      }
    }
  }
  if (!targetLabel) {
    const next = scenes.find((scene) => scene.overall > (checkpoint?.overall ?? 0) && !hasBody(scene));
    if (next) {
      targetScope.sceneIds.push(next.id);
      targetScene = next;
      targetLabel = labelOf(next, shortDrama);
    } else if (shortDrama) {
      const index = snapshot.outline.acts.length + 1;
      targetScope.episodeNumbers.push(index);
      targetUnit = index;
      targetLabel = `第${chineseNumber(index)}集`;
    } else if (snapshot.outline.acts.length) {
      const act = snapshot.outline.acts.at(-1)!;
      targetScope.actIds.push(act.actId);
      targetLabel = '最后一幕 · 新增分场';
      targetUnit = snapshot.outline.acts.length + 1;
    } else {
      throw new Error('请先在电影大纲里创建第一幕，再导出续写包。');
    }
  }
  if (checkpoint && (targetScene ? targetScene.overall <= checkpoint.overall : targetUnit! < checkpoint.unit))
    throw new Error('续写目标在指定断点之前。请调整断点或目标。');
  checkpoint ??= saved.filter((scene) => targetScene ? scene.overall < targetScene.overall : scene.unit < targetUnit!).at(-1);
  const resumeContext: ExchangeResumeContext = {
    checkpointLabel: checkpoint ? labelOf(checkpoint, shortDrama) : '目标之前尚无已绑定正文',
    ...(checkpoint ? { checkpointSceneId: checkpoint.id } : {}),
    targetLabel,
  };
  return {
    storyId: work.storyId,
    title: work.title,
    resumeContext: { ...resumeContext, ...(targetLabel ? { targetLabel } : {}) },
    task: {
      taskType: 'screenplay_scenes',
      mode: 'continuation',
      targetScope,
      strictBeatCheck: true,
      targetVideoModel: 'veo_3_1',
      generationMode: 'r2v',
      directorDepth: 'director',
      userPrompt: [
        request,
        `已保存断点：${resumeContext.checkpointLabel}。`,
        ...(targetLabel ? [`本次创作目标：${targetLabel}。`] : []),
        '以随包已保存稿为准。保留人物关系、已经发生的行动和未兑现线索；只在本次明确的续写范围创建或更新内容。',
      ].join('\n'),
    },
  };
}

export function allowsNewResumeCharacters(prompt: string): boolean {
  return /(?:新增|新建|加入|添加|引入|补充|加(?:上|入|个|一个|一位))[^，。；\n]{0,20}(?:角色|人物|反派|主角|配角)/u
    .test(prompt.split('\n')[0] ?? '');
}

export function allowsResumeOverwrite(prompt: string): boolean {
  const request = prompt.split('\n')[0] ?? '';
  return !/(?:不要|不必|不用|别|禁止|不能|无需)\s*(?:改写|重写)/u.test(request) &&
    /(?:改写|重写)\s*(?:原有|已有)?\s*第/u.test(request);
}

/** A continuation can add requested characters and design cards for the target scenes. */
export function assertResumePatchScope(
  snapshot: ExchangeSnapshot,
  patches: CreativeReplyPatches,
  scope: ExchangeTask['targetScope'] | undefined,
  allowNewCharacters = false,
  allowDirectorPlans = false,
  protectSavedScenes = false,
): void {
  if (!scope) return;
  const outside = (): never => { throw new Error('回执修改了本次续写范围之外的作品资料、幕、集或分场，请让 Gemini 按原请求修正。'); };
  if (patches.briefPatch || patches.worldBiblePatch || patches.mapPatch ||
    (!allowDirectorPlans && patches.segmentAndPromptPatches?.length) ||
    patches.outlinePatch?.phaseSummaries?.length) outside();
  const characterPatches = patches.characterPatches ?? [];
  const existingCharacterNames = new Set([
    ...snapshot.characters.formal.map((character) => normalize(character.name)),
    ...snapshot.characters.drafts.map((note) => normalize(note.title?.replace(/^人物设定[：:]/u, '') ?? '')),
  ]);
  if (characterPatches.some((character) => character.characterId
    ? !scope.characterIds.includes(character.characterId)
    : !allowNewCharacters || existingCharacterNames.has(normalize(character.name)))) outside();

  const targetActs = new Set(scope.actIds);
  const episodes = new Set(scope.episodeNumbers);
  const targetScenes = new Set(scope.sceneIds);
  if (!targetActs.size && !episodes.size && !targetScenes.size) {
    if (allowDirectorPlans && (patches.outlinePatch?.containers?.length || patches.outlinePatch?.scenes?.length ||
        patches.screenplayPatches?.length || patches.segmentAndPromptPatches?.length ||
        patches.assetPlanPatches?.scenes?.length || patches.assetPlanPatches?.props?.length)) outside();
    return;
  }

  const units = snapshot.outline.acts;
  const unitNumbers = new Map(units.map((act, index) => [act.actId, index + 1]));
  const unitAllowed = (id: string): boolean =>
    targetActs.has(id) || episodes.has(unitNumbers.get(id) ?? -1);
  if (!targetScenes.size) {
    for (const scene of outlineScenes(snapshot)) if (unitAllowed(scene.actId)) targetScenes.add(scene.id);
  }
  const restrictedToScenes = scope.sceneIds.length > 0;
  const tempUnits = new Set<string>();
  const { authored } = scriptScenes(snapshot);
  const assertSceneWritable = (id: string): void => {
    if (protectSavedScenes && authored.get(id)?.narrative.length)
      throw new Error('续写回执试图覆盖已有分场或正文。请保留原场，或由作者明确发起改写。');
  };
  for (const unit of patches.outlinePatch?.containers ?? []) {
    if (restrictedToScenes) outside();
    if (unit.containerId) {
      if (!unitAllowed(unit.containerId) || unitNumbers.get(unit.containerId) !== unit.index) outside();
      if (unit.tempContainerKey) tempUnits.add(unit.tempContainerKey);
    } else {
      if (snapshot.formatTrack !== 'SHORT_DRAMA' || !episodes.has(unit.index) || units[unit.index - 1]) outside();
      if (unit.tempContainerKey) tempUnits.add(unit.tempContainerKey);
    }
  }
  const tempScenes = new Set<string>();
  for (const scene of patches.outlinePatch?.scenes ?? []) {
    if (scene.sceneId) {
      if (!targetScenes.has(scene.sceneId)) outside();
      assertSceneWritable(scene.sceneId);
    } else if (restrictedToScenes || (!unitAllowed(scene.parentContainerRef) && !tempUnits.has(scene.parentContainerRef))) {
      outside();
    }
    if (scene.tempSceneKey) tempScenes.add(scene.tempSceneKey);
  }
  for (const scene of patches.screenplayPatches ?? []) {
    if (scene.sceneId ? !targetScenes.has(scene.sceneId) : !tempScenes.has(scene.tempSceneKey ?? ''))
      outside();
    if (scene.sceneId) assertSceneWritable(scene.sceneId);
  }
  const sceneAllowed = (ref: string) => targetScenes.has(ref) || tempScenes.has(ref);
  if (patches.segmentAndPromptPatches?.some((item) => !sceneAllowed(item.sceneRef))) outside();
  const assetPlans = [...(patches.assetPlanPatches?.scenes ?? []), ...(patches.assetPlanPatches?.props ?? [])];
  for (const asset of assetPlans)
    if (!asset.boundSceneRefs.length || asset.boundSceneRefs.some((ref) => !sceneAllowed(ref))) outside();
  for (const character of characterPatches) {
    if (character.sceneLooks?.some((look) => look.boundSceneRefs.some((ref) => !sceneAllowed(ref))) ||
      character.timelineEvents?.some((event) => event.sceneRef && !sceneAllowed(event.sceneRef))) outside();
  }
}
