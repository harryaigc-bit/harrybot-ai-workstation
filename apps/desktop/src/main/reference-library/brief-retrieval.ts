/**
 * Retrieval for the 提示词: which entries of the reference library package a creative brief asks for. Read-only.
 *
 *   1. names  — an entry whose name (a title column value, its part outside / inside brackets) occurs in the brief;
 *               a joined title (景别 · 运镜) needs all its parts, a name shared by many entries counts only as part of one;
 *   2. index  — every phrase of the brief is searched in the package's full-text index (search_index, trigram; the
 *               tables outside the index fall back to their own columns, the same search the 数据库 uses);
 *   3. `@`    — the entries the author referenced explicitly.
 *
 * The best hits (at most a few per library) are read in full (`get`) and handed to the prompt context
 * (prompt-engine/library-context.ts). Nothing is guessed: a hit carries the words of the brief that led to it.
 */
import type {
  ReferenceBriefHit,
  ReferenceBriefHits,
  ReferenceEntryRef,
  ReferenceFormatTrack,
  ReferenceLibraryId,
  ReferenceTable,
} from '@hairuibo/ipc-contracts';
import type {
  PromptLibraryContext,
  PromptLibraryFact,
  PromptScenePack,
} from '@hairuibo/prompt-engine';
import type { ReferenceLibrary, TitleParts } from './reference-library';
import {
  ETIQUETTE_ACTION_CATEGORY,
  ETIQUETTE_IDIOM_CATEGORY,
  selectEtiquetteEntries,
} from './etiquette-retrieval';

/** The content tables a brief can name (structure tables and portrait references are not prompt material). */
export const BRIEF_TABLES: ReadonlySet<ReferenceTable> = new Set<ReferenceTable>([
  'expressions',
  'expression_instances',
  'expression_dynamics',
  'actions',
  'dialogues',
  'scenes',
  'shots',
  'shot_techniques',
  'sounds',
  'visual_styles',
  'props',
  'cases',
  'slang',
  'costumes',
]);
const PER_LIBRARY = 3;
const TOTAL = 14;
/** A name used by more entries than this is too generic to count on its own (e.g. 中景 in 120 shots). */
const GENERIC = 20;
const FACT_CHARS = 240;
const MAX_FACTS = 12;

const cjkCount = (value: string): number => (value.match(/[㐀-鿿]/gu) ?? []).length;
const isLatinName = (value: string): boolean => /^[A-Za-z][A-Za-z0-9' -]{3,40}$/u.test(value);
const isCode = (value: string): boolean => /^(?:AU|M)\s?\d{1,2}$/iu.test(value);
const usable = (value: string): boolean =>
  isCode(value) || (cjkCount(value) >= 2 && value.length <= 24) || isLatinName(value);

/** The forms of one title value: as written, without bracketed notes, the bracketed notes, the CJK / Latin halves. */
function variants(value: string): string[] {
  const out = new Set<string>();
  const add = (v: string): void => {
    const trimmed = v.trim();
    if (trimmed) out.add(trimmed);
  };
  add(value);
  add(value.replace(/[（(][^）)]*[）)]/gu, ''));
  for (const match of value.matchAll(/[（(]([^）)]+)[）)]/gu)) add(match[1] ?? '');
  for (const form of [...out]) {
    const cjk = form.replace(/[^㐀-鿿·]/gu, ' ').trim();
    const latin = form.replace(/[㐀-鿿·（）()]/gu, ' ').trim();
    if (cjk && latin) {
      add(cjk.replace(/\s+/gu, ''));
      add(latin.replace(/\s+/gu, ' '));
    }
  }
  return [...out].filter(usable);
}

/** The ways an entry can be named: each alternative is a list of parts that must all be in the brief. */
function alternatives(entry: TitleParts): string[][] {
  const parts = entry.parts.filter((part) => !/^\d+$/u.test(part.trim()));
  if (!entry.joined || parts.length < 2)
    return parts.flatMap((part) => variants(part).map((v) => [v]));
  // a code + name title (AU12 · 唇角上扬): either one names the entry
  if (isCode(parts[0] ?? '')) return parts.flatMap((part) => variants(part).map((v) => [v]));
  const cores = parts.map((part) => part.replace(/[（(][^）)]*[）)]/gu, '').trim()).filter(Boolean);
  return cores.length === parts.length ? [cores] : [];
}

function occurs(brief: string, name: string): boolean {
  if (isCode(name) || isLatinName(name)) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&').replace(/\s/gu, '\\s?');
    return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, 'iu').test(brief);
  }
  return brief.includes(name);
}

/** The phrases of a brief for the full-text index: split at punctuation and at common function words. */
export function briefPhrases(brief: string): string[] {
  const chunks = brief
    .split(/[\s，。、：；！？,.;:!?“”"'‘’《》「」『』（）()【】\n]+/u)
    .flatMap((chunk) =>
      chunk.split(
        /然后|并且|一个|一件|一式|一位|一只|一把|一句|第一句|露出|打出|走到|撑着|收起|的|了|着|和|与|及|并|在|把|被|将|里|对|说|是/u,
      ),
    )
    .map((chunk) => chunk.trim())
    .filter((chunk) => (cjkCount(chunk) >= 3 && chunk.length <= 16) || isLatinName(chunk));
  return [...new Set(chunks)];
}

interface Candidate {
  table: ReferenceTable;
  id: number;
  title: string;
  library: ReferenceLibraryId | null;
  via: ReferenceBriefHit['via'];
  matched: string;
  score: number;
}

/** Which entries the brief asks for, best first, bounded per library. */
export function findBriefHits(
  library: ReferenceLibrary,
  brief: string,
  refs: readonly ReferenceEntryRef[] = [],
  track?: ReferenceFormatTrack,
  scenePacks = library.matchScenePacks(brief, scenePackIds(refs), track),
): ReferenceBriefHit[] {
  const found = new Map<string, Candidate>();
  const etiquette = library.etiquetteEntries();
  const scopedEtiquetteEntries = track === undefined
    ? etiquette
    : etiquette.filter((item) => library.isInTrack(item.table, item.id, track));
  const etiquetteKeys = new Set(etiquette.map((entry) => entry.table + ':' + entry.id));
  const offer = (candidate: Candidate, scopedEtiquette = false): void => {
    const key = `${candidate.table}:${candidate.id}`;
    if (!scopedEtiquette && candidate.via !== 'reference' && etiquetteKeys.has(key)) return;
    if (track !== undefined && !library.isInTrack(candidate.table, candidate.id, track)) return;
    const previous = found.get(key);
    if (!previous || previous.score < candidate.score) found.set(key, candidate);
  };
  for (const pack of scenePacks) {
    const explicit = refs.some(
      (ref) => ref.table === 'foolproof_scene_packs' && ref.id === pack.id,
    );
    offer({
      table: 'foolproof_scene_packs',
      id: pack.id,
      title: pack.title,
      library: 'DIALOGUE',
      via: explicit ? 'reference' : 'full-text',
      matched: explicit ? `@${pack.title}` : pack.world,
      score: explicit ? 1000 : 175,
    });
  }
  // 3. explicit references (always kept)
  for (const ref of refs) {
    if (!BRIEF_TABLES.has(ref.table) ||
        (track !== undefined && !library.isInTrack(ref.table, ref.id, track))) continue;
    const detail = library.get(ref.table, ref.id);
    if (detail)
      offer({
        table: ref.table,
        id: ref.id,
        title: detail.title,
        library: detail.library,
        via: 'reference',
        matched: `@${detail.title}`,
        score: 1000,
      });
  }
  const text = brief.trim();
  if (text) {
    for (const entry of selectEtiquetteEntries(text, scopedEtiquetteEntries)) {
      offer(
        {
          ...entry,
          library: entry.table === 'actions' ? 'ACTION' : 'IDIOM',
          via: 'full-text',
          score: 160,
        },
        true,
      );
    }
    // 1. names
    const titles = library.titleParts(BRIEF_TABLES);
    const entries = track === undefined ? titles : titles.filter((item) =>
      library.isInTrack(item.table, item.id, track),
    );
    const named = entries.map((entry) => ({ entry, ways: alternatives(entry) }));
    const frequency = new Map<string, number>();
    for (const { ways } of named)
      for (const [only, ...rest] of ways)
        if (only !== undefined && rest.length === 0)
          frequency.set(only, (frequency.get(only) ?? 0) + 1);
    for (const { entry, ways } of named)
      for (const way of ways) {
        const [only, ...rest] = way;
        if (only !== undefined && rest.length === 0 && (frequency.get(only) ?? 0) > GENERIC)
          continue;
        if (!way.every((part) => occurs(text, part))) continue;
        offer({
          table: entry.table,
          id: entry.id,
          title: entry.title,
          library: null,
          via: 'name',
          matched: way.join(' + '),
          score:
            100 + way.reduce((sum, part) => sum + Math.max(cjkCount(part), part.length / 2), 0),
        });
      }
    // 2. the full-text index, phrase by phrase
    for (const phrase of briefPhrases(text)) {
      const result = library.search({ query: phrase, pageSize: 3, ...(track ? { track } : {}) });
      result.hits.forEach((hit, rank) => {
        if (!BRIEF_TABLES.has(hit.table)) return;
        offer({
          table: hit.table,
          id: hit.id,
          title: hit.title,
          library: hit.library,
          via: 'full-text',
          matched: phrase,
          score: 50 + cjkCount(phrase) - rank * 5,
        });
      });
    }
    // 2b. 2-char historical/domain terms (e.g. 唐代, 明代, 两宋, 魏晋, 清代, 民国, 鱼符, 法槌) via LIKE search fallback
    const KNOWN_TWO_CHAR_DOMAIN_TERMS = [
      '唐代',
      '明代',
      '两宋',
      '宋代',
      '北宋',
      '南宋',
      '魏晋',
      '清代',
      '民国',
      '先秦',
      '战国',
      '汉代',
      '秦汉',
      '三国',
      '鱼符',
      '法槌',
      '旗袍',
      '点茶',
    ] as const;
    const twoCharTerms = [
      ...new Set([
        ...KNOWN_TWO_CHAR_DOMAIN_TERMS.filter((term) => text.includes(term)),
        ...text
          .split(/[\s，。、：；！？,.;:!?“”"'‘’《》「」『』（）()【】/\n]+/u)
          .map((chunk) => chunk.trim())
          .filter((chunk) => cjkCount(chunk) === 2 && chunk.length === 2),
      ]),
    ].slice(0, 8);
    for (const term of twoCharTerms) {
      const result = library.search({ query: term, pageSize: 2, ...(track ? { track } : {}) });
      result.hits.forEach((hit, rank) => {
        if (!BRIEF_TABLES.has(hit.table)) return;
        offer({
          table: hit.table,
          id: hit.id,
          title: hit.title,
          library: hit.library,
          via: 'full-text',
          matched: term,
          score: 42 - rank * 4,
        });
      });
    }
  }
  const ranked = [...found.values()]
    .sort((a, b) => b.score - a.score || a.id - b.id)
    .map((candidate) => ({
      ...candidate,
      libraryId: candidate.library ?? library.libraryOf(candidate.table),
    }));
  // every library the brief names gets its best entry first; then the next ones up to the caps (@ is always kept)
  const chosen = new Set<(typeof ranked)[number]>();
  const perLibrary = new Map<string, number>();
  const take = (candidate: (typeof ranked)[number]): void => {
    chosen.add(candidate);
    perLibrary.set(candidate.libraryId, (perLibrary.get(candidate.libraryId) ?? 0) + 1);
  };
  for (const candidate of ranked) if (candidate.via === 'reference') take(candidate);
  for (const candidate of ranked)
    if (!chosen.has(candidate) && !perLibrary.has(candidate.libraryId) && chosen.size < TOTAL)
      take(candidate);
  for (const candidate of ranked)
    if (
      !chosen.has(candidate) &&
      (perLibrary.get(candidate.libraryId) ?? 0) < PER_LIBRARY &&
      chosen.size < TOTAL
    )
      take(candidate);
  return ranked
    .filter((candidate) => chosen.has(candidate))
    .map((candidate) => ({
      table: candidate.table,
      id: candidate.id,
      library: candidate.libraryId,
      title: candidate.title,
      via: candidate.via,
      matched: candidate.matched,
    }));
}

function scenePackIds(refs: readonly ReferenceEntryRef[]): number[] {
  return refs.flatMap((ref) => (ref.table === 'foolproof_scene_packs' ? [ref.id] : []));
}

export function briefHits(
  library: ReferenceLibrary | null,
  brief: string,
  refs: readonly ReferenceEntryRef[] = [],
  track?: ReferenceFormatTrack,
): ReferenceBriefHits {
  if (!library) return { available: false, packageVersion: null, hits: [] };
  return {
    available: true,
    packageVersion: library.manifest?.version ?? null,
    hits: findBriefHits(library, brief, refs, track),
  };
}

const SKIPPED_LABELS = /来源|授权|出处|链接|图|拼音|系统案例|拆解深度|英文|原名|上映年份|URL|备注/u;
const DISTILLED_CHARS = 700;
const DISTILLED_REPLACED_LABELS = new Set<string>([
  '提示词',
  '完整复刻提示词',
  '整场戏拆解',
  '视频片段分析',
  '动态运镜提示词（中）',
  '动态运镜提示词（英）',
  '精炼动作提示词（中）',
  '精炼动作提示词（英）',
  '单镜精炼提示词（中）',
  '单镜精炼提示词（英）',
  '空间锚点提示词（中）',
  '空间锚点提示词（英）',
  '原生音频提示词（中）',
  '原生音频提示词（英）',
  '道具提示词（中）',
  '道具提示词（英）',
  '可观察微表情（中）',
  '可观察微表情（英）',
  '三阶段动态表演链',
]);
const clip = (value: string, max = FACT_CHARS): string =>
  value.length > max ? `${value.slice(0, max)}…` : value;

/** The entries of the brief as facts for the Director Core context. */
export function briefLibraryContext(
  library: ReferenceLibrary | null,
  brief: string,
  refs: readonly ReferenceEntryRef[] = [],
  options?: { generationMode?: string; targetModel?: string; track?: ReferenceFormatTrack },
): PromptLibraryContext | undefined {
  if (!library) return undefined;
  const track = options?.track;
  const scenePacks: PromptScenePack[] = library.matchScenePacks(brief, scenePackIds(refs), track);
  const hits = findBriefHits(library, brief, refs, track, scenePacks);
  const matchedFacs = library.matchFacsCatalog(brief, 6);
  const goldExemplars = library.matchGoldExemplars({
    brief,
    ...(options?.generationMode ? { generationMode: options.generationMode } : {}),
    ...(options?.targetModel ? { targetModel: options.targetModel } : {}),
    limit: 2,
  });
  const sensoryRecipes = library.matchSensoryRecipes(brief, 2);
  const storyBeats = library.matchStoryBeats(brief, 3, track);
  const characterArchetypes = library.matchCharacterArchetypes(brief, 3);
  const transitionGrammars = library.matchTransitionGrammars(brief, 2);
  const { wardrobeAndPropAnchors, spatialSceneAnchors } = library.matchEraAnchors(brief, track);
  if (
    hits.length === 0 &&
    scenePacks.length === 0 &&
    matchedFacs.length === 0 &&
    goldExemplars.length === 0 &&
    sensoryRecipes.length === 0 &&
    storyBeats.length === 0 &&
    characterArchetypes.length === 0 &&
    transitionGrammars.length === 0 &&
    wardrobeAndPropAnchors.length === 0 &&
    spatialSceneAnchors.length === 0
  )
    return undefined;
  const names = new Map(library.catalog().map((definition) => [definition.id, definition.name]));
  const entries: PromptLibraryFact[] = [];
  const coveredFacsIds = new Set<string>();
  for (const hit of hits) {
    if (hit.table === 'foolproof_scene_packs') continue;
    const detail = library.get(hit.table, hit.id);
    if (!detail) continue;
    const enhanced = library.promptEnhancements(hit.table, hit.id);
    const distilledZh = enhanced?.distilledPrompt?.zh
      ? clip(enhanced.distilledPrompt.zh, DISTILLED_CHARS)
      : undefined;
    const distilledEn = enhanced?.distilledPrompt?.en
      ? clip(enhanced.distilledPrompt.en, DISTILLED_CHARS)
      : undefined;
    const hasDistilled = Boolean(distilledZh || distilledEn);
    const actingGuide = enhanced?.actingGuide ? clip(enhanced.actingGuide, 450) : undefined;
    const incrementalStatePromptEn = enhanced?.incrementalStatePromptEn
      ? clip(enhanced.incrementalStatePromptEn, 320)
      : undefined;
    const facts: { label: string; value: string }[] = [];
    if (enhanced?.correctedNameZh) {
      facts.push({ label: '勘误后中文名', value: enhanced.correctedNameZh });
    }
    if (enhanced?.canonicalCode) {
      facts.push({ label: 'FACS 2002 规范码', value: enhanced.canonicalCode });
    }
    let auRecipe: { au: string; intensity: string }[] | undefined;
    let dialogueLines: string[] | undefined;
    for (const block of detail.blocks) {
      if (block.kind === 'fields') {
        for (const field of block.fields) {
          if (block.title === '参考制作规则') continue;
          if (field.kind === 'link' || SKIPPED_LABELS.test(field.label) || !field.value.trim())
            continue;
          if (hasDistilled && DISTILLED_REPLACED_LABELS.has(field.label)) continue;
          if (actingGuide && (field.label === '微表情' || field.label === '去模板化表演指导'))
            continue;
          if (incrementalStatePromptEn && field.label === '增量连戏状态提示词（英）') continue;
          if (
            hit.table === 'dialogues' &&
            (field.label === '中文译文' || field.label === '对话原文')
          ) {
            const lines = field.value
              .split(/\n+/u)
              .map((line) => line.trim())
              .filter(Boolean)
              .slice(0, 8)
              .map((line) => clip(line, 200));
            if (field.label === '中文译文' || !dialogueLines) dialogueLines = lines;
            continue;
          }
          facts.push({ label: field.label, value: clip(field.value.trim()) });
        }
      } else if (block.kind === 'recipe') {
        auRecipe = block.recipe;
      } else if (block.kind === 'table') {
        const rows = block.rows
          .slice(0, 6)
          .map((row) => row.filter(Boolean).join(' / '))
          .join('；');
        if (rows) facts.push({ label: block.title, value: clip(rows, 400) });
      } else {
        const frames = block.frames
          .map(
            (frame) =>
              `${frame.stage}：${frame.recipe.map((item) => `${item.au} ${item.intensity}`).join(' + ')}`,
          )
          .join('；');
        if (frames) facts.push({ label: block.title, value: clip(frames, 400) });
      }
    }
    const sourceId = `reflib:${hit.table}:${hit.id}`;
    coveredFacsIds.add(sourceId);
    const facsSourceId =
      enhanced?.directorFacs && typeof enhanced.directorFacs['sourceId'] === 'string'
        ? enhanced.directorFacs['sourceId'].trim()
        : '';
    if (facsSourceId) coveredFacsIds.add(facsSourceId);
    const scope = detail.categoryPath.includes(ETIQUETTE_ACTION_CATEGORY)
      ? detail.categoryPath[1] || ETIQUETTE_ACTION_CATEGORY
      : detail.categoryPath.includes(ETIQUETTE_IDIOM_CATEGORY)
        ? ETIQUETTE_IDIOM_CATEGORY
        : null;
    const fact: PromptLibraryFact = {
      sourceId,
      library: hit.library,
      libraryLabel: names.get(hit.library) ?? hit.library,
      table: hit.table,
      id: hit.id,
      title: detail.title,
      ...(detail.subtitle ? { subtitle: detail.subtitle } : {}),
      via: hit.via,
      matched: hit.matched,
      facts: facts.slice(0, MAX_FACTS),
      ...(scope ? { etiquetteScope: scope } : {}),
      ...(auRecipe?.length ? { auRecipe } : {}),
      ...(dialogueLines?.length ? { dialogueLines } : {}),
      ...(hasDistilled
        ? {
            distilledPrompt: {
              ...(distilledZh ? { zh: distilledZh } : {}),
              ...(distilledEn ? { en: distilledEn } : {}),
            },
          }
        : {}),
      ...(enhanced?.directorFacs ? { directorFacs: enhanced.directorFacs } : {}),
      ...(actingGuide ? { actingGuide } : {}),
      ...(enhanced?.distinctName ? { distinctName: enhanced.distinctName } : {}),
      ...(incrementalStatePromptEn ? { incrementalStatePromptEn } : {}),
      ...(enhanced?.productionRules ? { productionRules: enhanced.productionRules } : {}),
    };
    entries.push(fact);
  }
  const extraFacs = matchedFacs.filter((item) => {
    const id = typeof item['sourceId'] === 'string' ? item['sourceId'].trim() : '';
    return id !== '' && !coveredFacsIds.has(id);
  });
  return entries.length > 0 ||
    scenePacks.length > 0 ||
    extraFacs.length > 0 ||
    goldExemplars.length > 0 ||
    sensoryRecipes.length > 0 ||
    storyBeats.length > 0 ||
    characterArchetypes.length > 0 ||
    transitionGrammars.length > 0 ||
    wardrobeAndPropAnchors.length > 0 ||
    spatialSceneAnchors.length > 0
    ? {
        packageVersion: library.manifest?.version ?? null,
        entries,
        ...(scenePacks.length > 0 ? { scenePacks } : {}),
        ...(extraFacs.length > 0 ? { facsCatalog: extraFacs } : {}),
        ...(goldExemplars.length > 0 ? { goldExemplars } : {}),
        ...(sensoryRecipes.length > 0 ? { sensoryRecipes } : {}),
        ...(storyBeats.length > 0 ? { storyBeats } : {}),
        ...(characterArchetypes.length > 0 ? { characterArchetypes } : {}),
        ...(transitionGrammars.length > 0 ? { transitionGrammars } : {}),
        ...(wardrobeAndPropAnchors.length > 0 ? { wardrobeAndPropAnchors } : {}),
        ...(spatialSceneAnchors.length > 0 ? { spatialSceneAnchors } : {}),
      }
    : undefined;
}
