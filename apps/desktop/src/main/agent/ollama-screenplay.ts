import type Database from 'better-sqlite3';
import { ScriptService, type ScriptBlock } from '@hairuibo/screenplay-engine';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { StoryProfileService, StoryService, type StorySnapshot } from '@hairuibo/story-engine';
import { z } from 'zod';
import type { CodexPageContext } from '../../shared/codex';
import { chineseNumber, episodeNumber, sceneHeadingFormat } from '../ipc/douyin-screenplay-export';
import { AgentError } from './contracts';
import type { OllamaClient, OllamaMessage } from './ollama-client';
import { introducedNames, parseSceneBody, type DraftBlock } from './ollama-screenplay-format';
import { invokeWriting, writingRevision } from './writing-tools';
import {
  assertFreshShortDramaActions, assertFreshShortDramaDialogue, lastShortDramaActions, planShortDramaSceneBriefs,
  repeatedActionCode, repeatedDialogueCode, savedShortDramaState, shortDramaEndState, shortDramaSceneMetadata,
} from './ollama-short-drama-continuity';

type Scene = StorySnapshot['acts'][number]['sequences'][number]['scenes'][number]['scene'];
type Target = { scene: Scene; actId: string; unit: number; number: number; position: number; lastInUnit: boolean };
type ScopedBlock = DraftBlock & { sceneId: string };
type DraftScope = { check(): void; db: Database.Database; readOnly: boolean };

const numberToken = '[零一二三四五六七八九十百千两\\d]+';
const lineKinds = ['action', 'dialogue', 'os', 'vo', 'sound', 'subtitle'] as const;
const draftSchema = z.object({
  body: z.array(z.object({
    kind: z.enum(lineKinds), text: z.string().trim().min(1), speaker: z.string().optional(), cue: z.string().optional(),
  }).strict()).min(2).max(65),
  cast: z.array(z.string()).optional(),
  time: z.string().max(24).optional(),
  location: z.string().max(100).optional(),
  endState: z.string().trim().min(1).max(320).optional(),
}).strict();
const draftFormat = {
  type: 'object', additionalProperties: false, required: ['body', 'cast'],
  properties: {
    body: { type: 'array', minItems: 2, maxItems: 65, items: {
      type: 'object', additionalProperties: false, required: ['kind', 'text', 'speaker', 'cue'],
      properties: {
        kind: { type: 'string', enum: lineKinds }, text: { type: 'string' }, speaker: { type: 'string' }, cue: { type: 'string' },
      },
    } },
    cast: { type: 'array', items: { type: 'string' } },
    time: { type: 'string' }, location: { type: 'string' },
  },
};

const shortDramaDraftFormat = {
  ...draftFormat,
  required: [...draftFormat.required, 'endState'],
  properties: { ...draftFormat.properties, endState: { type: 'string' } },
};

export function screenplayRequest(text: string): boolean {
  return !/^\s*(?:不(?:要|用|必)|别|先别|先不要)\s*(?:动|写|创作|生成).{0,12}(?:剧本|正文|这场)(?:[。！!]?$)|^\s*(?:怎么|如何|为什么|能否介绍|请?检查|请?分析|请?导出|请?总结)|改编成(?:提示词|分镜)|(?:剧本|送审稿)(?:格式|模板|范例|教程)/u.test(text) &&
    /(?:写|创作|生成|展开|补写|补齐|改成).{0,32}(?:剧本|正文|场戏|这场|本场|这一场|那场|[一二三四五六七八九十\d]+[场集幕])|(?:剧本|正文|这场|本场|这一场|第[一二三四五六七八九十\d]+场).{0,16}(?:写|创作|生成|补写|补齐|展开)/u.test(text);
}

export function standaloneScreenplayRequest(text: string): boolean {
  return screenplayRequest(text) && !text.includes('【请按以下依赖顺序执行并逐阶段落盘】') &&
    !/(?:不(?:要|用|必)|别|无需|暂不)(?:真的|实际|立即|先|直接)?(?:写入|保存|入库)|仅?(?:在对话里|在聊天里)展示|先(?:看|预览)(?:草稿|提纲)/u.test(text) &&
    !/(?:先|再|然后|同时|接着).{0,14}(?:写.{0,4}(?:大纲|简介)|创作需求|角色设定|人物档案|做.{0,4}(?:海报|图片)|生成.{0,4}(?:角色|提示词|分镜|图|视频))|(?:建|新建|创建|开发).{0,4}(?:一个|一部|新)作品/u.test(text);
}

function fail(message: string): never {
  throw new AgentError('OLLAMA_SCRIPT_NOT_SAVED', message);
}

function listTargets(snapshot: StorySnapshot): Target[] {
  let position = 0;
  return snapshot.acts.flatMap(({ act, sequences }, unitIndex) => {
    const scenes = sequences.flatMap((sequence) => sequence.scenes);
    return scenes.map(({ scene }, sceneIndex) => ({
      scene, actId: act.id, unit: unitIndex + 1, number: sceneIndex + 1,
      position: position++, lastInUnit: sceneIndex === scenes.length - 1,
    }));
  });
}

export function screenplayTargets(
  targets: readonly Target[], request: string, page: CodexPageContext | undefined,
): readonly Target[] {
  if (targets.length === 0) fail('当前作品还没有大纲场次，请先建立需要写作的场次。');
  const unitPattern = new RegExp('第\\s*(' + numberToken + ')\\s*[集幕]', 'gu');
  const scenePattern = new RegExp('第\\s*(' + numberToken + ')\\s*场', 'gu');
  const scope = request.split(/[。！？!?；\n]/u).find(screenplayRequest) ?? request;
  const units = [...scope.matchAll(unitPattern)].map((hit) => episodeNumber(hit[1]!));
  const numbers = [...scope.matchAll(scenePattern)].map((hit) => episodeNumber(hit[1]!));
  const compound = [...scope.matchAll(/(?:^|[^\d])(\d+)-(\d+)(?=$|[^\d年])/gu)];
  if (units.length > 1 && numbers.length > 0 && !compound.length)
    fail('请用“集号-场号”指明跨集场次，例如 1-2 和 2-1。');
  if (compound.length) {
    const matches = targets.filter((target) => compound.some((hit) =>
      target.unit === Number(hit[1]) && target.number === Number(hit[2])));
    if (matches.length !== new Set(compound.map((hit) => Number(hit[1]) + '-' + Number(hit[2]))).size)
      fail('大纲里缺少指定的场次，请核对场号。');
    return matches;
  }
  const inUnits = units.length ? targets.filter((target) => units.includes(target.unit)) : targets;
  if (units.length && new Set(inUnits.map((target) => target.unit)).size !== new Set(units).size)
    fail('大纲里没有指定的幕或集，请核对大纲。');
  if (numbers.length) {
    const currentAct = targets.find((target) => target.scene.id === page?.nodeId)?.actId ?? page?.actOrEpisodeId;
    const scoped = !units.length && currentAct
      ? inUnits.filter((target) => target.actId === currentAct) : inUnits;
    const hits = scoped.filter((target) => numbers.includes(target.number));
    if (hits.length !== new Set(numbers).size) fail('请核对场号。若多集都有这场，请一起说明集号。');
    return hits;
  }
  const named = inUnits.filter(({ scene }) => { const title = scene.title?.trim(); return title && scope.includes(title); });
  if (named.length === 1) return named;
  if (named.length > 1) fail('大纲里有多个匹配的场景，请指明集号和场号。');
  if (units.length || /全剧|所有场次|全部场次|完整剧本|整部|整集|整幕/u.test(scope)) return inUnits;
  const selected = inUnits.find((target) => target.scene.id === page?.nodeId);
  if (selected) return [selected];
  if (inUnits.length === 1) return inUnits;
  fail('请选择大纲里的场次，或告诉我场景名和集场号。');
}

export function renderDraftBody(
  draft: z.infer<typeof draftSchema>, category: 'MOVIE' | 'SHORT_DRAMA',
  introduced: ReadonlySet<string>,
  punctuationContext: readonly string[] = [],
): DraftBlock[] {
  const film = category === 'MOVIE';
  const sounded = new Set<string>();
  const pictured = new Set<string>();
  const captioned = new Set(introduced);
  const lines = draft.body.map(({ kind, text, speaker, cue }) => {
    const voiceTag = /^(?:△\s*)?(?:〖VO〗|【VO】)\s*/u;
    const packedSpeech = /^(?:〖VO〗|【VO】)?([^：:（）()\n]{1,32}?)\s*(?:[（(]([^（）()\n]+)[）)])?\s*[：:]\s*(.+)$/u.exec(text);
    const packedDialogue = packedSpeech && (packedSpeech[2] || draft.cast?.includes(packedSpeech[1]!.trim()));
    if (kind === 'subtitle') {
      const caption = text.replace(/^[〖【]字幕[：:]|[〗】]$/gu, '');
      return film ? '字幕：' + caption : '〖字幕：' + caption + '〗';
    }
    if (!film && (kind === 'sound' || (kind === 'vo' && !speaker?.trim() && !packedDialogue) ||
      (kind === 'action' && voiceTag.test(text) && !packedDialogue))) {
      const sound = text.replace(voiceTag, '').replace(/^[△\s]+/u, '')
        .replace(/[：:]/gu, '，').replace(/[（(]/gu, '，').replace(/[）)]/gu, '').trim();
      return '〖VO〗' + sound;
    }
    if (kind === 'action' && !packedDialogue) {
      const content = text.replace(/^△\s*/u, '').replace(/[〖【]字幕[：:]([^/〗】]+)(\/[^〗】]+)?[〗】]/gu,
        (_token, name: string, identity: string | undefined) => {
          const speaker = name.trim();
          pictured.add(speaker);
          if (!speaker || captioned.has(speaker)) return '';
          captioned.add(speaker);
          return '〖字幕：' + speaker + (identity ?? '') + '〗';
        });
      return (film ? '' : '△') + content;
    }
    const name = speaker?.trim() || packedSpeech?.[1]?.trim();
    if (kind === 'sound' || (kind === 'vo' && !name))
      return (film ? '' : '〖VO〗') + text.replace(/^(?:〖VO〗|【VO】)/u, '');
    if (!name) fail('对白需要明确的发声者，请把角色名填在 speaker，只把台词填在 text。');
    sounded.add(name);
    const state = (cue?.trim() || packedSpeech?.[2] || (kind === 'os' ? 'OS' : '开口'))
      .replace(/^[（(]|[）)]$/gu, '');
    const acting = kind === 'os' && !/OS/iu.test(state) ? state + 'OS' : state;
    const speech = packedSpeech?.[1]?.trim() === name ? packedSpeech[3]! : text;
    return (!film && (kind === 'vo' || voiceTag.test(text)) ? '〖VO〗' : '') + name + '（' + acting + '）：' + speech;
  });
  if (!film) {
    const onScreen = lines.filter((line) => line.startsWith('△'));
    const visibleCast = (draft.cast ?? []).map((name) => name.trim())
      .filter((name) => name && name !== '无' && onScreen.some((line) => line.includes(name)));
    const cast = [...new Set([...visibleCast, ...sounded, ...pictured])];
    for (const name of cast) {
      if (captioned.has(name)) continue;
      const caption = '〖字幕：' + name + '〗';
      const firstAction = lines.findIndex((line) => line.startsWith('△') && line.includes(name));
      if (firstAction >= 0) {
        lines[firstAction] += caption;
        continue;
      }
      const firstSpoken = lines.findIndex((line) => line.startsWith(name + '（') && !/^[^）]*OS[）]/iu.test(line));
      if (firstSpoken >= 0) lines.splice(firstSpoken, 0, '△' + name + '开口。' + caption);
    }
    lines.unshift('出场人物：' + (cast.join('，') || '无'));
  }
  return parseSceneBody(lines, category, introduced, punctuationContext);
}

function heading(target: Target, film: boolean, draft: z.infer<typeof draftSchema>): string {
  const { scene } = target;
  const location = (scene.location || draft.location || scene.title || '').trim().replace(/[\s\r\n]/gu, '');
  const raw = (scene.timeOfDay || '').trim().replace(/[\s·/，]/gu, '').replace(/室(?=[内外])/gu, '');
  const proposed = (draft.time || '').trim().replace(/[\s·/，]/gu, '');
  const parseSide = (value: string) => /([内外])景?$/u.exec(value)?.[1] ?? /^([内外])景?/u.exec(value)?.[1];
  const side = parseSide(raw) ?? parseSide(proposed);
  const clock = (raw || proposed).replace(/^(?:内|外)景?/u, '').replace(/(?:内|外)景?$/u, '')
    .replace(/^白天$/u, '日').replace(/^(?:午夜|半夜|晚上|夜晚|深夜)$/u, '夜').replace(/^早上$/u, '清晨');
  if (film) return [side && (side + '景'), location, clock].filter(Boolean).join(' ');
  const title = target.unit + '-' + target.number + location + clock + (side ?? '');
  if (!sceneHeadingFormat.test(title)) fail('“' + scene.title + '”的场标题需要有效的地点、时间和内外景。可在大纲补充，例如“夜内”。');
  return title;
}

function assertSaved(
  saved: readonly ScriptBlock[], existing: ReadonlySet<string>, drafts: readonly ScopedBlock[],
): ScriptBlock[] {
  const added = saved.filter((block) => !existing.has(block.id));
  if (added.length !== drafts.length || added.some((block, index) =>
    block.sceneId !== drafts[index]?.sceneId || block.type !== drafts[index]?.type || block.text !== drafts[index]?.text))
    fail('保存后的正文与场次绑定不完整，本次写入已撤回。');
  return added;
}

function insertInOutlineOrder(
  scripts: ScriptService, projectId: string, existing: readonly ScriptBlock[], added: readonly ScriptBlock[],
  targets: readonly Target[], selected: readonly Target[],
): void {
  if (existing.length === 0) return;
  const positions = new Map(targets.map((target) => [target.scene.id, target.position]));
  const ordered = [...existing];
  for (const target of selected) {
    const before = ordered.findIndex((block) => block.sceneId &&
      (positions.get(block.sceneId) ?? -1) > target.position);
    ordered.splice(before < 0 ? ordered.length : before, 0, ...added.filter((block) => block.sceneId === target.scene.id));
  }
  ordered.forEach((block, index) => {
    if (block.index !== index) scripts.updateBlock(block.id, projectId, { index });
  });
}

export async function writeOllamaScreenplay(
  scope: DraftScope, client: OllamaClient, model: string, projectId: string, request: string,
  page: CodexPageContext | undefined, signal: AbortSignal, progress: (message: string) => void,
  workId?: string,
) {
  scope.check();
  if (scope.readOnly) fail('当前项目只读。');
  const { db } = scope;
  const works = new WorkLinkService(db);
  const available = works.list(projectId);
  const named = [...request.matchAll(/《([^》]+)》/gu)].map((match) => match[1]!.trim());
  const mentioned = available.filter((work) => named.includes(work.title));
  if (mentioned.length > 1) fail('请先选定要写入的作品。');
  if (named.length && mentioned.length === 0 && !workId) fail('当前项目中找不到请求指定的作品。');
  const work = mentioned[0] ?? available.find((candidate) => candidate.storyId === (workId ?? page?.storyId)) ??
    (!workId && !page?.storyId && available.length === 1 ? available[0] : undefined);
  if (!work?.category) fail('请在写作台选择作品，并确认它属于电影台或短剧台。');
  const category = work.category;
  const stories = new StoryService(db);
  const profiles = new StoryProfileService(db);
  const scripts = new ScriptService(db);
  const snapshot = stories.getStorySnapshot(work.storyId, projectId);
  const allTargets = listTargets(snapshot);
  const selected = screenplayTargets(allTargets, request, page?.storyId === work.storyId ? page : undefined);
  const getDocument = () => {
    const main = scripts.listDocumentsByStory(projectId, work.storyId)
      .find((doc) => doc.documentType === 'MAIN' && doc.status === 'ACTIVE');
    return main ? scripts.getDocumentFull(main.id, projectId) : null;
  };
  const existing = getDocument();
  const existingBlocks = existing?.blocks ?? [];
  const affected = new Set(selected.map((target) => target.scene.id));
  if (existingBlocks.some((block) => block.sceneId && affected.has(block.sceneId)))
    fail('所选场次已有正文。请指定尚未写的场次，现有正文已保留。');
  if (existingBlocks.some((block) => block.type === 'SCENE_HEADING' && !block.sceneId))
    fail('已有剧本含未绑定的场标题。请先在写作台确认这些标题对应的场次。');
  const outlineRevision = writingRevision(allTargets);
  const documentRevision = writingRevision(existing);
  const profile = profiles.getStoryProfile(projectId, work.storyId);
  const film = category === 'MOVIE';
  const sceneNumber = (target: Target) => target.unit + '-' + target.number;
  const scenePurpose = (target: Target) => profiles.getScenePurpose(projectId, target.scene.id).purpose;
  const briefs = !film && selected.length > 1
    ? await planShortDramaSceneBriefs(client, model, request, selected.map((target) => ({
      number: sceneNumber(target), title: target.scene.title, summary: target.scene.summary, purpose: scenePurpose(target),
    })), signal)
    : undefined;
  const drafts: ScopedBlock[] = [];
  const sceneStates = new Map<string, string>();
  for (const target of selected) {
    signal.throwIfAborted();
    scope.check();
    progress('正在起草「' + target.scene.title + '」');
    const earlierTargets = allTargets.slice(0, target.position);
    const previous = new Set(earlierTargets.map((entry) => entry.scene.id));
    const knownBlocks = [...existingBlocks, ...drafts];
    const earlier = knownBlocks.filter((block) => block.sceneId && previous.has(block.sceneId));
    const introduced = introducedNames(earlier);
    const sceneData = snapshot.acts.flatMap((entry) => entry.sequences.flatMap((sequence) => sequence.scenes))
      .find((entry) => entry.scene.id === target.scene.id);
    const previousTarget = film ? undefined : earlierTargets.reverse()
      .find((entry) => earlier.some((block) => block.sceneId === entry.scene.id));
    const priorId = previousTarget?.scene.id;
    const priorBlocks = priorId ? earlier.filter((block) => block.sceneId === priorId) : [];
    const priorState = priorId ? sceneStates.get(priorId) ??
      savedShortDramaState(existingBlocks.filter((block) => block.sceneId === priorId)) : undefined;
    const relevantScenes = film ? [] : allTargets.filter((entry) =>
      entry.scene.id !== target.scene.id && (entry.unit === target.unit || entry.scene.id === priorId));
    const relevantIds = new Set(relevantScenes.map((entry) => entry.scene.id));
    const neighboringScenes = knownBlocks.filter((block) => block.sceneId && relevantIds.has(block.sceneId));
    const continuity = film ? earlier.slice(-12).map((block) => block.text).join('\n').slice(-1600) : {
      completed: previousTarget ? {
        scene: sceneNumber(previousTarget) + ' ' + previousTarget.scene.title,
        observedEnding: lastShortDramaActions(priorBlocks),
        ...(priorState ? { state: priorState } : { outline: previousTarget.scene.summary?.slice(0, 700) }),
      } : undefined,
    };
    const requirement = briefs ? (briefs.directions.get(sceneNumber(target)) ?? '') : request;
    const dialogueRequirement = [briefs?.style, requirement].filter(Boolean).join(' ');
    const prompt: OllamaMessage[] = [{
      role: 'system',
      content: [
        '只写当前这一场。返回 JSON 对象，cast 是实到或发声角色名数组，body 是正文数组。每项必须有 kind、text、speaker、cue。动作例 {"kind":"action","text":"阿宁指尖按住车票。","speaker":"","cue":""}；对白例 {"kind":"dialogue","text":"谁改了日期？","speaker":"阿宁","cue":"低声"}。speaker 必须写人名，cue 写短表演提示。text 只填该动作或台词的内容。工作站自动写标题、出场人物行、集尾。不要在 body 加这些标题、转场、markdown 或解释。',
        '不要扩写到别的地点或时间。优先使用请求和大纲给出的角色、情节和道具。摄影能拍到、演员能演出的细节优先。若大纲没给地点，把地点填 location。若大纲没给时间或没写内外景，把时间与内外景一起填 time（例如夜内、日外）。',
        film
          ? '电影：以 action 和 dialogue 为主，用动作、停顿、物件和对白的落差写潜台词。不要编号、短剧标签或出场人物名单。对白示例 {"kind":"dialogue","speaker":"阿宁","cue":"低声","text":"谁改了日期？"}。'
          : '抖音短剧：尽快建立危机，每个 action 只写能拍到的一个连续动作，禁止“心里”“想起”“不知道”“以为”等心理叙述。新人物首次出现时，在同一 action 填可见特征及〖字幕：姓名/身份〗。普通对白用 dialogue，内心声用 os，画外人声用 vo，拟音用 sound。',
        film ? '' : [
          '中文正文使用中文标点，词语写完整，词内不要插入逗号。当前场的 summary、purpose 和 requirement 规定本场的动作范围。让本场大纲中实际执行行动的角色露面或发声。各条目只完成一次，完成本场的结果即停，禁止跑到其他地点或继续写离场后的事。',
          'completed 是已写剧情，以 observedEnding 中实际动作和已有场次事实为准。开场先让人物在本场地点，手里仍有带过来的道具。如果上一场已经离开旧地点，禁止返回原地重演；把道具用于新的动作或选择。写本场新行动、选择或发现，禁止重新讲述前一场的对白和动作。',
          '声音用 kind=sound，speaker 和 cue 留空，text 写声音来自哪里和实际听到什么。不要在 text 写任何音效标记。额外返回 endState（不超过 320 字）。用一两句转述本场结束时实际可见的人物位置、道具去向、已经确认的新信息和未解决的行动。只记录 body 已发生的事实，勿写原句对白或提前讲后续情节。',
          target.lastInUnit ? '本场是集尾，停在一个清楚的危险、误会、信息揭示或即将发生的动作。' : '',
        ].join('\n'),
      ].join('\n'),
    }, {
      role: 'user',
      content: JSON.stringify({
        ...(!film ? { sceneNumber: sceneNumber(target), continuity,
          summary: target.scene.summary?.slice(0, 1000), purpose: scenePurpose(target) } : {}),
        requirement,
        ...(briefs ? { style: briefs.style } : {}),
        work: work.title, premise: snapshot.story.logline,
        ...(film ? { synopsis: snapshot.story.synopsis } : {}),
        theme: profile?.theme, scene: target.scene.title, location: target.scene.location, time: target.scene.timeOfDay,
        ...(film ? { summary: target.scene.summary, purpose: scenePurpose(target), continuity } : {}),
        beats: sceneData?.beats.slice(0, 12), introduced: [...introduced],
      }).slice(0, 14_000),
    }];
    let accepted: DraftBlock[] | undefined;
    let reason = '正文格式无效。';
    for (let attempt = 0; attempt < (film ? 3 : 4) && !accepted; attempt++) {
      const reply = await client.chat(model, prompt, [], signal, film ? draftFormat : shortDramaDraftFormat);
      try {
        const draft = draftSchema.parse(JSON.parse(reply.content));
        const punctuationContext = film ? [] : [
          target.scene.title ?? '', target.scene.location ?? '', target.scene.summary ?? '',
          requirement, ...priorBlocks.map(({ text }) => text),
        ];
        const body = renderDraftBody(draft, category, introduced, punctuationContext);
        const endState = !film && draft.endState ? shortDramaEndState(draft.endState, body, introduced) : undefined;
        if (!film) {
          assertFreshShortDramaDialogue(body, neighboringScenes);
          assertFreshShortDramaActions(body, neighboringScenes);
          if (!endState) fail('短剧须返回 endState，记录本场实际发生的剧情变化。');
          if (endState === priorState) fail('本场结束时剧情状态仍与前场一致，请推进一个新的行动或发现。');
        }
        if (/对白|对话|台词/u.test(dialogueRequirement) && !/(?:没有|不要|不用|无|不写)(?:任何)?(?:对白|对话|台词)/u.test(dialogueRequirement) &&
            !body.some((block) => block.type === 'DIALOGUE'))
          fail('用户要求对白，请至少写一句可表演的对白，填写 speaker、cue 和 text。');
        const opening = heading(target, film, draft);
        accepted = [
          ...(!film && target.number === 1 ? [{ type: 'NOTE' as const, text: '第' + chineseNumber(target.unit) + '集' }] : []),
          { type: 'SCENE_HEADING', text: opening },
          ...body,
          ...(!film && target.lastInUnit ? [{ type: 'NOTE' as const, text: '（本集完）' }] : []),
        ];
        if (endState) sceneStates.set(target.scene.id, endState);
      } catch (error) {
        reason = error instanceof AgentError ? error.message : '请返回含 body 的完整 JSON 对象，每项含 kind 和 text。';
        const retry: OllamaMessage = { role: 'user', content: '本场校验未通过。' + reason + '请重交这一场的完整 JSON。' };
        const repeated = error instanceof AgentError &&
          (error.code === repeatedDialogueCode || error.code === repeatedActionCode);
        prompt.splice(2, prompt.length, ...(repeated ? [] :
          [{ role: 'assistant' as const, content: reply.content.slice(0, 9000) }]), retry);
      }
    }
    if (!accepted) fail('「' + target.scene.title + '」校验未通过。' + reason);
    drafts.push(...accepted.map((block) => ({ ...block, sceneId: target.scene.id })));
  }
  signal.throwIfAborted();
  scope.check();

  return db.transaction(() => {
    if (writingRevision(listTargets(stories.getStorySnapshot(work.storyId, projectId))) !== outlineRevision ||
        writingRevision(getDocument()) !== documentRevision)
      fail('起草期间大纲或正文有改动，请重新发送需求。');
    let documentId = existing?.document.id;
    let revision = existing ? documentRevision : undefined;
    const written: ScriptBlock[] = [];
    for (const target of selected) {
      const blocks = drafts.filter((block) => block.sceneId === target.scene.id);
      const knownIds = new Set([...existingBlocks, ...written].map((block) => block.id));
      const result = invokeWriting(db, projectId, 'write_screenplay', {
        projectId, storyId: work.storyId, ...(documentId ? { documentId, expectedRevision: revision } : {}), blocks,
      }, scope.readOnly) as { documentId: string; revision: string };
      documentId = result.documentId;
      revision = result.revision;
      written.push(...assertSaved(scripts.listBlocks(documentId), knownIds, blocks));
    }
    if (!documentId || written.length === 0) fail('没有可保存的场次正文。');
    insertInOutlineOrder(scripts, projectId, existingBlocks, written, allTargets, selected);
    for (const [sceneId, state] of sceneStates) {
      const blocks = written.filter((block) => block.sceneId === sceneId);
      const title = blocks.find((block) => block.type === 'SCENE_HEADING');
      if (!title) fail('无法保存短剧续场状态，本次写入已撤回。');
      scripts.updateBlock(title.id, projectId, { metadataJson: shortDramaSceneMetadata(state, blocks) });
    }
    return { saved: true as const, documentId, storyId: work.storyId, boundBlocks: written.length,
      scenes: selected.map(({ scene }) => scene.title) };
  })();
}
