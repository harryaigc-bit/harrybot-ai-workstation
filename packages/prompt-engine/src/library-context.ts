/**
 * Reference library facts in the Core context. Main retrieves the entries of the delivered database package that the
 * brief names (and the ones the author referenced with `@`); this module only places them where the Director Core
 * expects host-retrieved data:
 *
 *   - `databaseContext` — the Core's channel for what the host retrieved (its planning stages see it as `databaseHits`;
 *     the semantic parse of the author's request does not, so the request stays the author's words): expressions as
 *     FACS references (AU recipe + visible effects), dialogue lines and film cases as dialogue cases, slang as idioms,
 *     and actions, scenes, shots, props, visual styles, sounds and costumes as actions (the array the storyboard stage
 *     also receives), each labelled with its library, marked `selected` and told to be used; when the brief asks for a
 *     line without quoting it ("台词：引用《教父》里…的第一句话"), the retrieved dialogue entry carries that line as
 *     `requiredLine`, with the instruction to write it verbatim;
 *   - `userConstraints.required` — a line the brief itself quotes (the author's own words), so the Core's validator
 *     holds the plan to it.
 *
 * Retrieved data is deliberately kept out of `creationText` and `userConstraints`, the two fields the Core's semantic
 * parse reads: there the parser takes a film's line or an entry's details for content attributed to a named source,
 * or for the author's premises and observable evidence, and the Core's safety audit refuses the request
 * (SOURCE_ATTRIBUTED_CONTEXT_ONLY / PARSE_REQUIRED).
 * No retrieval happens here and nothing is invented: an entry contributes only the values the package holds.
 */
import type { GenerateDirectorPlanRequest } from '@prompt-skills/h3-prompt-director';
import type {
  PromptCharacterArchetypeAnchor,
  PromptGoldExemplarAnchor,
  PromptSensoryRecipeAnchor,
  PromptStoryBeatAnchor,
  PromptTransitionGrammarAnchor,
} from '@hairuibo/prompt-domain';

export interface PromptReferenceProductionRules {
  promptZh?: string;
  negative?: string;
  combination?: string;
}

export interface PromptScenePack {
  id: number;
  code: string;
  title: string;
  world: string;
  genre: string;
  specs: Record<string, string>;
  negative: string;
}

/** One retrieved entry, as Main read it from the package. */
export interface PromptLibraryFact {
  /** `reflib:<table>:<id>` — stable within one package version. */
  sourceId: string;
  /** The library key (ACTION, EXPRESSION, SCENE, SHOT, LIGHTING, COSTUME, PROP, SOUND, IDIOM, DIALOGUE). */
  library: string;
  /** The library's name (动作库 …). */
  libraryLabel: string;
  table: string;
  id: number;
  title: string;
  subtitle?: string;
  /** How it was found: its name is in the brief, the full-text index matched a phrase, or `@`. */
  via: 'name' | 'full-text' | 'reference';
  /** The brief's words that led to it. */
  matched: string;
  /** The entry's own fields (label → value), already bounded. */
  facts: { label: string; value: string }[];
  /** FACS recipe of an expression entry (AU code + intensity letter A–E). */
  auRecipe?: { au: string; intensity: string }[];
  /** Spoken lines of a dialogue entry, in order (translated line first when the package has one). */
  dialogueLines?: string[];
  /** v2.0.0 distilled atomic prompt pair (zh / en), prioritized over legacy bloated prompt fields. */
  distilledPrompt?: { zh?: string; en?: string };
  /** v2.0.0 structured FACS payload (from director_facs_json or director_facs_catalog.payload_json). */
  directorFacs?: Record<string, unknown>;
  /** v2.1.0 de-templated acting guide for dialogues. */
  actingGuide?: string;
  /** v2.1.0 disambiguated name (props.distinct_name_zh / scenes.distinct_location_zh). */
  distinctName?: string;
  /** v2.1.0 incremental costume state change prompt (for r2v / continuity). */
  incrementalStatePromptEn?: string;
  productionRules?: PromptReferenceProductionRules;
  etiquetteScope?: string;
}

export interface PromptLibraryContext {
  /** Package version the entries come from (null: unknown). */
  packageVersion: string | null;
  entries: PromptLibraryFact[];
  scenePacks?: PromptScenePack[];
  /** Matched structured FACS catalog entries from v2.0.0 `director_facs_catalog` (zero-conversion for FACSExpressionResolver). */
  facsCatalog?: Record<string, unknown>[];
  /** v2.1.0 matched target-model gold exemplars. */
  goldExemplars?: PromptGoldExemplarAnchor[];
  /** v2.1.0 matched curated lighting + soundscape audiovisual recipes. */
  sensoryRecipes?: PromptSensoryRecipeAnchor[];
  /** v3.0.0 matched screenwriting story beats & dramatic reversals. */
  storyBeats?: PromptStoryBeatAnchor[];
  /** v3.0.0 matched character archetypes & FACS restraint anchors. */
  characterArchetypes?: PromptCharacterArchetypeAnchor[];
  /** v3.0.0 matched montage & continuity transition grammars. */
  transitionGrammars?: PromptTransitionGrammarAnchor[];
  /** v3.0.0 dynasty / worldview anti-anachronism wardrobe & prop anchors. */
  wardrobeAndPropAnchors?: string[];
  /** v3.0.0 spatial scene framing & environmental anchors. */
  spatialSceneAnchors?: string[];
}

/** Told to the planning model with every retrieved entry. */
const USE =
  '宿主从用户资料库（数据库）检索到的条目：规划与生成时采用其中的具体内容，落实到对应的主体动作、表情、环境、镜头、光影或声音，不要用泛泛的常识替代，也不要编造条目里没有的细节。';
const USE_PRODUCTION_RULES =
  '仅在参考资料与本场已确认的时代、题材和素材相符时落实其防穿帮禁令。已确认的剧本和绑定素材优先，保留人物、地点、对白和剧情，仅取适用的制作细节。';

const LETTER: Record<string, number> = { A: 1, B: 2, C: 3, D: 4, E: 5 };

function stripBareAuCodes(raw: string): string {
  const cleaned = raw
    .replace(/[（(]\s*(?:AU|M)\s*0*\d{1,2}(?:\s*[+＋,，/／&]\s*(?:AU|M)\s*0*\d{1,2})*\s*[）)]/giu, '')
    .replace(/\b(?:AU|M)\s*0*\d{1,2}\b(?:\s*[:：]\s*)?/giu, '')
    .replace(/\s{2,}/gu, ' ')
    .replace(/^[\s，,；;：:、+＋]+|[\s，,；;：:、+＋]+$/gu, '')
    .trim();
  return cleaned || raw.trim();
}

function stringList(value: unknown, stripAu = false): string[] {
  const rawList: string[] = Array.isArray(value)
    ? value.flatMap((item) => (typeof item === 'string' ? [item] : []))
    : typeof value === 'string'
      ? value.split(/[，,；;、|/]+/u)
      : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const normalized = stripAu ? stripBareAuCodes(trimmed) : trimmed;
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

function normalizeUnitList(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  const units: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item === 'string') {
      const m = /\b(AU|M)\s*0*(\d{1,2})\b/iu.exec(item);
      if (!m) continue;
      const code = `${m[1]?.toUpperCase()}${Number(m[2])}`;
      if (seen.has(code)) continue;
      seen.add(code);
      units.push({ code });
      continue;
    }
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const src = item as Record<string, unknown>;
    const rawCode = String(src['code'] ?? src['au'] ?? src['id'] ?? src['actionUnit'] ?? '');
    const m = /\b(AU|M)\s*0*(\d{1,2})\b/iu.exec(rawCode);
    if (!m) continue;
    const code = `${m[1]?.toUpperCase()}${Number(m[2])}`;
    const laterality = typeof src['laterality'] === 'string' ? src['laterality'].trim() : '';
    const key = `${code}:${laterality}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let intensity: number | undefined;
    if (typeof src['intensity'] === 'number' && Number.isFinite(src['intensity'])) {
      if (src['intensity'] >= 1 && src['intensity'] <= 5) intensity = src['intensity'];
    } else if (typeof src['intensity'] === 'string') {
      const upper = src['intensity'].trim().toUpperCase();
      if (LETTER[upper]) intensity = LETTER[upper];
      else {
        const num = Number(upper);
        if (Number.isFinite(num) && num >= 1 && num <= 5) intensity = num;
      }
    }
    const name = typeof src['name'] === 'string' ? src['name'].trim() : '';
    const visibleEffect =
      typeof src['visibleEffect'] === 'string' ? stripBareAuCodes(src['visibleEffect']) : '';
    units.push({
      code,
      ...(name ? { name } : {}),
      ...(intensity !== undefined ? { intensity } : {}),
      ...(laterality ? { laterality } : {}),
      ...(visibleEffect ? { visibleEffect } : {}),
    });
  }
  return units;
}

function normalizeDirectorFacs(
  raw: Record<string, unknown>,
  fallback?: { sourceId: string; label: string; matched?: string; subtitle?: string },
): (Record<string, unknown> & { sourceId: string }) | null {
  const sourceIdRaw = raw['sourceId'] ?? raw['expressionId'] ?? raw['id'] ?? fallback?.sourceId;
  const sourceId = typeof sourceIdRaw === 'string' ? sourceIdRaw.trim() : '';
  const labelRaw = raw['label'] ?? raw['name'] ?? raw['emotion'] ?? fallback?.label;
  const label = typeof labelRaw === 'string' ? labelRaw.trim() : '';
  const units = normalizeUnitList(raw['actionUnits'] ?? raw['aus'] ?? raw['AUs']);
  const visibleEffects = stringList(
    raw['visibleEffects'] ?? raw['effects'] ?? raw['visualCues'],
    true,
  );
  if (!sourceId || !label || units.length === 0 || visibleEffects.length === 0) return null;
  const observableActions = stringList(
    raw['observableActions'] ?? raw['facialActions'] ?? raw['actionDescriptions'],
    true,
  );
  const keywords = [
    ...new Set([
      label,
      ...stringList(raw['keywords'] ?? raw['tags'] ?? raw['emotions']),
      ...(fallback?.matched ? [fallback.matched] : []),
      ...(fallback?.subtitle ? [fallback.subtitle] : []),
    ].filter(Boolean)),
  ];
  const gaze = stringList(raw['gaze'] ?? raw['gazeActions'] ?? raw['gazeCues']);
  const release = stringList(raw['release'] ?? raw['releaseActions'] ?? raw['recovery']);
  const conflicts = stringList(raw['conflicts']);
  const expressionStyles = stringList(
    raw['expressionStyles'] ?? raw['styles'] ?? raw['style'],
  );
  const rawRec = Number(raw['recommendedIntensity'] ?? raw['intensity']);
  const recommendedIntensity = Number.isFinite(rawRec) && rawRec >= 0 ? rawRec : undefined;
  return {
    sourceId,
    label,
    keywords,
    actionUnits: units,
    visibleEffects,
    observableActions: observableActions.length > 0 ? observableActions : visibleEffects,
    ...(gaze.length ? { gaze } : {}),
    ...(release.length ? { release } : {}),
    ...(conflicts.length ? { conflicts } : {}),
    ...(expressionStyles.length ? { expressionStyles } : {}),
    ...(recommendedIntensity !== undefined ? { recommendedIntensity } : {}),
    selected: true,
  };
}

function pickDistilledPrompt(
  fact: PromptLibraryFact,
  outputLanguage?: 'zh' | 'en',
): string | undefined {
  const zh = fact.distilledPrompt?.zh?.trim();
  const en = fact.distilledPrompt?.en?.trim();
  if (outputLanguage === 'en') return en || zh || undefined;
  return zh || en || undefined;
}

function value(fact: PromptLibraryFact, ...labels: string[]): string | undefined {
  for (const label of labels) {
    const hit = fact.facts.find((item) => item.label === label || item.label.includes(label));
    if (hit?.value) return hit.value;
  }
  return undefined;
}

/** The AU codes of an entry: its recipe, else an `AU<n>` in its title (the FACS action-unit table). */
function actionUnits(
  fact: PromptLibraryFact,
): { code: string; intensity?: number; name?: string }[] {
  if (fact.auRecipe?.length)
    return fact.auRecipe.map((item) => ({
      code: item.au.toUpperCase().replace(/\s+/g, ''),
      ...(LETTER[item.intensity.trim().toUpperCase()]
        ? { intensity: LETTER[item.intensity.trim().toUpperCase()] }
        : {}),
    }));
  const code = /\bAU\s*0*(\d{1,2})\b/i.exec(fact.title);
  return code ? [{ code: `AU${Number(code[1])}`, name: fact.subtitle ?? fact.title }] : [];
}

function plainEntry(
  fact: PromptLibraryFact,
  outputLanguage?: 'zh' | 'en',
): Record<string, unknown> {
  const distilled = pickDistilledPrompt(fact, outputLanguage);
  const rawFacts: Record<string, string> = {};
  const rules = fact.productionRules;
  if (fact.etiquetteScope) {
    rawFacts['礼仪资料分类'] = fact.etiquetteScope;
    rawFacts['本场检索依据'] = fact.matched;
  }
  if (rules?.negative) rawFacts['防穿帮禁令'] = rules.negative;
  if (rules?.promptZh) rawFacts['可执行画面提示'] = rules.promptZh;
  if (rules?.combination) rawFacts['部门搭配建议'] = rules.combination;
  if (distilled) {
    rawFacts[outputLanguage === 'en' ? 'Distilled Video Prompt' : '精炼视频提示词'] = distilled;
  }
  if (fact.actingGuide) {
    rawFacts['去模板化表演指导'] = fact.actingGuide;
  }
  if (fact.incrementalStatePromptEn) {
    rawFacts['增量连戏服装状态'] = fact.incrementalStatePromptEn;
  }
  for (const item of fact.facts) {
    let val = item.value;
    if (!distilled && fact.table === 'shot_techniques' && item.label === '提示词') {
      val = val.replace(/^Cinematic film still(?:\s+using(?:\s+the)?)?\s*/iu, '').trim() || val;
    }
    rawFacts[item.label] = val;
  }
  const displayName = fact.distinctName?.trim() || fact.title;
  return {
    sourceId: fact.sourceId,
    name: displayName,
    ...(displayName !== fact.title ? { originalTitle: fact.title } : {}),
    ...(fact.subtitle ? { subtitle: fact.subtitle } : {}),
    library: fact.libraryLabel,
    use: fact.etiquetteScope
      ? USE_PRODUCTION_RULES + '只取与本场时地、人物身份及礼仪动作相符的分支。'
      : rules
        ? USE + USE_PRODUCTION_RULES
        : USE,
    ...(distilled ? { distilledPrompt: distilled } : {}),
    ...(fact.actingGuide ? { actingGuide: fact.actingGuide } : {}),
    ...(fact.incrementalStatePromptEn
      ? { incrementalStatePromptEn: fact.incrementalStatePromptEn }
      : {}),
    facts: rawFacts,
    ...(fact.auRecipe?.length
      ? { auRecipe: fact.auRecipe.map((item) => `${item.au} ${item.intensity}`).join(' + ') }
      : {}),
    ...(fact.dialogueLines?.length ? { lines: fact.dialogueLines } : {}),
    selected: true,
    retrieved: true,
  };
}

/**
 * The Core's `databaseContext` arrays filled with every retrieved entry: expressions (FACS references), dialogue
 * cases (dialogue lines and film cases), idioms (slang) and actions (actions and the staging libraries — scenes, shots,
 * props, visual styles, sounds, costumes — which have no array of their own).
 */
export function libraryDatabaseContext(
  library: PromptLibraryContext,
  brief = '',
  outputLanguage?: 'zh' | 'en',
): GenerateDirectorPlanRequest['context']['databaseContext'] {
  const expressions: unknown[] = [];
  const actions: unknown[] = (library.scenePacks ?? []).map((pack) => ({
    sourceId: `reflib:foolproof_scene_packs:${pack.id}`,
    name: pack.title,
    library: '十库场景母版',
    use: USE_PRODUCTION_RULES,
    facts: {
      防穿帮禁令: pack.negative,
      母版编号: pack.code,
      适用世界观: pack.world,
      适用题材: pack.genre,
      ...pack.specs,
    },
    selected: true,
    retrieved: true,
  }));
  const dialogueCases: unknown[] = [];
  const idioms: unknown[] = [];
  const seenExpressionIds = new Set<string>();
  const required = retrievedDialogue(brief, library);
  for (const fact of library.entries) {
    if (fact.sourceId === required?.sourceId) {
      dialogueCases.push({
        ...plainEntry(fact, outputLanguage),
        requiredLine: required.line,
        use: `${requiredLineNote(required.line)}${USE}`,
      });
      continue;
    }
    if (fact.library === 'EXPRESSION') {
      const normalized = fact.directorFacs
        ? normalizeDirectorFacs(fact.directorFacs, {
            sourceId: fact.sourceId,
            label: fact.title.replace(/^\d+\s*·\s*/, ''),
            matched: fact.matched,
            subtitle: fact.subtitle,
          })
        : null;
      if (normalized) {
        if (fact.productionRules) actions.push(plainEntry({ ...fact, facts: [] }, outputLanguage));
        expressions.push(normalized);
        seenExpressionIds.add(normalized.sourceId);
        continue;
      }
      const units = actionUnits(fact);
      const effect =
        value(fact, '描述', '可见', '外观', '面部动作', '说明') ?? fact.subtitle ?? fact.title;
      if (units.length) {
        if (fact.productionRules) actions.push(plainEntry({ ...fact, facts: [] }, outputLanguage));
        expressions.push({
          sourceId: fact.sourceId,
          label: fact.title.replace(/^\d+\s*·\s*/, ''),
          keywords: [fact.matched, ...(fact.subtitle ? [fact.subtitle] : [])],
          actionUnits: units,
          visibleEffects: [effect],
          observableActions: [effect],
          ...(value(fact, '用法', '适用')
            ? { expressionStyles: [value(fact, '用法', '适用')] }
            : {}),
          selected: true,
        });
        seenExpressionIds.add(fact.sourceId);
      } else {
        actions.push(plainEntry(fact, outputLanguage));
      }
    } else if (fact.library === 'DIALOGUE') dialogueCases.push(plainEntry(fact, outputLanguage));
    else if (fact.library === 'IDIOM') idioms.push(plainEntry(fact, outputLanguage));
    else actions.push(plainEntry(fact, outputLanguage));
  }
  for (const catalogEntry of library.facsCatalog ?? []) {
    const normalized = normalizeDirectorFacs(catalogEntry);
    if (!normalized || seenExpressionIds.has(normalized.sourceId)) continue;
    expressions.push(normalized);
    seenExpressionIds.add(normalized.sourceId);
  }
  for (const recipe of library.sensoryRecipes ?? []) {
    const lighting = outputLanguage === 'en' ? recipe.lightingPromptEn : recipe.lightingPromptZh;
    const soundscape =
      outputLanguage === 'en' ? recipe.soundscapePromptEn : recipe.soundscapePromptZh;
    actions.push({
      sourceId: `reflib:sensory:${recipe.recipeCode}`,
      name: recipe.nameZh,
      library: '光影与声景配方',
      use: USE,
      facts: {
        适用题材: recipe.applicableGenre,
        [outputLanguage === 'en' ? 'Lighting Spec' : '光影色温配置']: lighting,
        [outputLanguage === 'en' ? 'Soundscape Spec' : '环境声景配置']: soundscape,
      },
      selected: true,
      retrieved: true,
    });
  }
  return { expressions, actions, dialogueCases, idioms };
}

/** Lines the brief itself quotes after 台词 / 对白 / 说 — the author's own words. */
export function quotedDialogue(brief: string): string[] {
  const lines: string[] = [];
  const quoted =
    /(?:台词|对白|对话|说道|说|喊道|喊|念白)\s*[:：]?\s*[“"「『]([^”"」』]{1,300})[”"」』]/gu;
  for (const match of brief.matchAll(quoted)) {
    const line = match[1]?.trim();
    if (line) lines.push(line);
  }
  return [...new Set(lines)];
}

/**
 * The dialogue entry whose line the brief asks for without quoting it ("台词：引用《教父》里…的第一句话"): the first
 * retrieved dialogue entry with lines, and its first line.
 */
export function retrievedDialogue(
  brief: string,
  library: PromptLibraryContext | undefined,
): { sourceId: string; line: string } | null {
  if (!/台词|对白|原话|那句话|说的|这句话|一句话/u.test(brief) || quotedDialogue(brief).length)
    return null;
  const dialogue = library?.entries.find(
    (fact) => fact.table === 'dialogues' && (fact.dialogueLines?.length ?? 0) > 0,
  );
  const line = dialogue?.dialogueLines?.[0]?.trim();
  return dialogue && line ? { sourceId: dialogue.sourceId, line } : null;
}

/** The required-constraint text of a line the brief quotes. */
export function dialogueConstraint(line: string): string {
  return `本片对白（写入提示词，一字不改）：${line}`;
}

/** Told to the planning model with the retrieved line the brief asks for. */
export function requiredLineNote(line: string): string {
  return `用户要求的台词就是这一句：成片对白中必须一字不改地写出「${line}」。`;
}

export type SupportedTargetModelId =
  | 'minimax_h3'
  | 'seedance_2_0'
  | 'seedance_2_5'
  | 'kling_3_0'
  | 'veo_3_1'
  | 'google_omni_flash_1_2';

export type SupportedGenerationMode = 't2v' | 'i2v' | 'fl2v' | 'r2v' | 'v2v' | 'rv2v';

/** v4.0.0 unified macro-dynasty & macro-genre taxonomy names (zero fragmented single-item nodes). */
export const V4_UNIFIED_TAXONOMY = {
  costumesTraditionalDynasties: [
    '唐代',
    '明代',
    '两宋',
    '先秦与秦汉三国',
    '清代与民族古风',
    '近代民国',
    '魏晋南北朝',
    '仙侠·武侠与中式奇幻',
  ] as const,
  costumesModernAndWorld: [
    '西方奇幻·哥特古典与西片',
    '现代豪门商战与都市人设',
    '年代怀旧（70s–90s）',
    '现代警律·医护·军旅与学府制服',
    '科幻太空·赛博与废土',
    '连戏战损·雨淋与状态变体',
  ] as const,
  scenesWorldviews: [
    '中国历史·唐代',
    '中国历史·两宋与明清',
    '中国历史·先秦秦汉三国',
    '近代民国与年代怀旧',
    '仙侠武侠与中式民俗',
    '现代豪门商战与都市情感',
    '现代悬疑·律政与医疗',
    '近未来科幻与赛博废土',
    '世界奇幻·古典西片与军旅竞技',
  ] as const,
  propsCategories: [
    '历代兵甲与近现代军械',
    '现代豪门商战与情感信物',
    '科幻奇幻秘宝与古典民俗器物',
    '历代官制印信与朝堂文书',
    '历代礼器酒器与茶食器物',
    '刑侦法医·律政与医疗证物',
    '民国谍战与年代怀旧器物',
  ] as const,
  slangEras: [
    '唐代朝堂与市井语汇',
    '明代官制与厂卫语汇',
    '先秦秦汉与魏晋语汇',
    '两宋朝堂与市井语汇',
    '近代民国与年代怀旧语汇',
    '现代刑侦·律政·医疗与军事语汇',
    '清代专属宫廷语汇',
    '现代商战短剧·仙侠与科幻语汇',
  ] as const,
} as const;

export const V6_SCENE_WORLDS = [
  '中国历史·唐代',
  '中国历史·明代',
  '中国历史·清代',
  '中国历史·两宋',
  '中国历史·先秦秦汉三国',
  '中国历史·魏晋南北朝',
  ...V4_UNIFIED_TAXONOMY.scenesWorldviews.slice(3).filter((group) => group !== '仙侠武侠与中式民俗'),
  '东方仙侠与神话秘境',
  '传统武侠与江湖胜景',
  '中式民俗与志怪诡境',
] as const;

export interface BetterSqliteLike {
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    get(...params: unknown[]): Record<string, unknown> | undefined;
  };
}

export interface LibraryV3QueryInput {
  genre?: string;
  dynastyOrWorldview?: string;
  keywords?: string[];
  targetModel: SupportedTargetModelId;
  generationMode: SupportedGenerationMode;
  maxExemplars?: number;
}

export interface LibraryV3PromptAugmentation {
  databaseContext: {
    idioms: Array<{ term: string; meaning: string; context?: string; era?: string }>;
    actions: Array<{ name: string; category: string; atomicPromptZh: string; atomicPromptEn: string }>;
    expressions: unknown[];
    dialogueCases: Array<{
      title: string;
      genre: string;
      dialogueZh: string;
      distilledPromptZh: string;
      actingGuide: string;
    }>;
  };
  goldExemplars: Array<{
    code: string;
    titleZh: string;
    genre: string;
    dramaticBeat: string;
    generationMode: string;
    targetPrompt: string;
  }>;
  filmmakerGuidance: {
    storyBeats: string[];
    characterArchetypes: Array<{
      nameZh: string;
      restraintIndex: number;
      behaviorHabit: string;
      actingAnchorZh: string;
    }>;
    sensoryRecipes: Array<{
      nameZh: string;
      lightingZh: string;
      lightingEn: string;
      soundZh: string;
      soundEn: string;
    }>;
    transitionGrammars: Array<{
      nameZh: string;
      visualRule: string;
      soundRule: string;
      promptEn: string;
    }>;
    wardrobeAndPropAnchors: string[];
    spatialSceneAnchors: string[];
  };
}

function resolveGoldModelColumn(targetModel: SupportedTargetModelId): string {
  switch (targetModel) {
    case 'minimax_h3':
      return 'prompt_minimax_h3';
    case 'seedance_2_0':
    case 'seedance_2_5':
      return 'prompt_seedance_2';
    case 'kling_3_0':
      return 'prompt_kling_3';
    case 'veo_3_1':
      return 'prompt_veo_3_1';
    case 'google_omni_flash_1_2':
      return 'prompt_google_omni_1_2';
  }
}

/**
 * Searches `search_index` using FTS5 `MATCH` for queries >= 3 chars,
 * and automatically falls back to `LIKE` for < 3 char Chinese terms (e.g. `唐代`, `鱼符`, `旗袍`, `法槌`).
 */
export function searchReferenceIndex(
  db: BetterSqliteLike,
  rawTerm: string,
  refTable?: string,
  limit = 8,
): Array<{ ref_table: string; ref_id: number; title: string }> {
  const term = rawTerm.trim();
  if (!term) return [];

  const chars = Array.from(term);
  if (chars.length >= 3) {
    const safeFts = `"${term.replace(/"/g, '""')}"`;
    const sql = refTable
      ? `SELECT ref_table, ref_id, title FROM search_index WHERE search_index MATCH ? AND ref_table = ? ORDER BY bm25(search_index) LIMIT ?`
      : `SELECT ref_table, ref_id, title FROM search_index WHERE search_index MATCH ? ORDER BY bm25(search_index) LIMIT ?`;
    const rows = refTable
      ? db.prepare(sql).all(safeFts, refTable, limit)
      : db.prepare(sql).all(safeFts, limit);
    return rows as Array<{ ref_table: string; ref_id: number; title: string }>;
  }

  const escaped = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const sql = refTable
    ? `SELECT ref_table, ref_id, title FROM search_index WHERE ref_table = ? AND (title LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\') LIMIT ?`
    : `SELECT ref_table, ref_id, title FROM search_index WHERE (title LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\') LIMIT ?`;
  const rows = refTable
    ? db.prepare(sql).all(refTable, escaped, escaped, escaped, limit)
    : db.prepare(sql).all(escaped, escaped, escaped, limit);
  return rows as Array<{ ref_table: string; ref_id: number; title: string }>;
}

/**
 * Builds complete v3.0.0 multi-department film-crew prompt augmentation from sqlite `database.db`.
 */
export function buildLibraryV3PromptAugmentation(
  db: BetterSqliteLike,
  input: LibraryV3QueryInput,
): LibraryV3PromptAugmentation {
  const goldCol = resolveGoldModelColumn(input.targetModel);
  const genreLike = input.genre ? `%${input.genre}%` : '%%';
  const eraLike = input.dynastyOrWorldview ? `%${input.dynastyOrWorldview}%` : '%%';
  const exemplarLimit = Math.max(1, input.maxExemplars ?? 2);

  const exemplarRows = db
    .prepare(
      `SELECT exemplar_code, title_zh, genre, dramatic_beat, generation_mode, ${goldCol} AS target_prompt
       FROM gold_prompt_exemplars
       WHERE (? = '%%' OR genre LIKE ? OR title_zh LIKE ? OR scene_brief_zh LIKE ?)
       ORDER BY (CASE WHEN generation_mode = ? THEN 0 ELSE 1 END), id DESC
       LIMIT ?`,
    )
    .all(genreLike, genreLike, eraLike, eraLike, input.generationMode, exemplarLimit);

  const kwSet = (input.keywords ?? []).filter(Boolean);
  const facsRows = db
    .prepare(
      `SELECT payload_json FROM director_facs_catalog ORDER BY id LIMIT 10`,
    )
    .all()
    .map((r) => {
      try {
        return JSON.parse(String(r['payload_json'] ?? '{}')) as unknown;
      } catch {
        return null;
      }
    })
    .filter((item): item is Record<string, unknown> => Boolean(item))
    .filter((obj) => {
      if (kwSet.length === 0) return true;
      const text = `${String(obj['label'] ?? '')} ${JSON.stringify(obj['keywords'] ?? [])}`;
      return kwSet.some((k) => text.includes(k));
    })
    .slice(0, 6);

  const beatRows = db
    .prepare(
      `SELECT director_prompt_seed_zh FROM director_story_beats
       WHERE (? = '%%' OR genre LIKE ? OR cat_secondary LIKE ? OR director_prompt_seed_zh LIKE ?)
       LIMIT 3`,
    )
    .all(genreLike, genreLike, genreLike, eraLike)
    .map((r) => String(r['director_prompt_seed_zh'] ?? ''))
    .filter(Boolean);

  const archetypeRows = db
    .prepare(
      `SELECT archetype_name_zh, restraint_index, signature_behavior_habit, acting_anchor_zh
       FROM director_character_archetypes
       WHERE (? = '%%' OR genre LIKE ? OR default_costume_hint LIKE ? OR acting_anchor_zh LIKE ?)
       LIMIT 3`,
    )
    .all(genreLike, genreLike, eraLike, eraLike)
    .map((r) => ({
      nameZh: String(r['archetype_name_zh'] ?? ''),
      restraintIndex: Number(r['restraint_index'] ?? 0.5),
      behaviorHabit: String(r['signature_behavior_habit'] ?? ''),
      actingAnchorZh: String(r['acting_anchor_zh'] ?? ''),
    }));

  const sensoryRows = db
    .prepare(
      `SELECT name_zh, lighting_prompt_zh, lighting_prompt_en, soundscape_prompt_zh, soundscape_prompt_en
       FROM director_sensory_recipes
       WHERE (? = '%%' OR applicable_genre LIKE ? OR name_zh LIKE ?)
       LIMIT 2`,
    )
    .all(genreLike, genreLike, eraLike)
    .map((r) => ({
      nameZh: String(r['name_zh'] ?? ''),
      lightingZh: String(r['lighting_prompt_zh'] ?? ''),
      lightingEn: String(r['lighting_prompt_en'] ?? ''),
      soundZh: String(r['soundscape_prompt_zh'] ?? ''),
      soundEn: String(r['soundscape_prompt_en'] ?? ''),
    }));

  const transitionRows = db
    .prepare(
      `SELECT name_zh, visual_bridge_rule, sound_bridge_rule, prompt_instruction_en
       FROM director_transition_grammars LIMIT 4`,
    )
    .all()
    .map((r) => ({
      nameZh: String(r['name_zh'] ?? ''),
      visualRule: String(r['visual_bridge_rule'] ?? ''),
      soundRule: String(r['sound_bridge_rule'] ?? ''),
      promptEn: String(r['prompt_instruction_en'] ?? ''),
    }));

  const wardrobeAnchors = db
    .prepare(
      `SELECT name_zh, description, incremental_state_prompt_en
       FROM costumes
       WHERE (? != '%%' AND (cat_tertiary LIKE ? OR subcategory LIKE ? OR style_tags LIKE ? OR name_zh LIKE ? OR cat_secondary LIKE ?))
       ORDER BY id DESC LIMIT 6`,
    )
    .all(eraLike, eraLike, eraLike, eraLike, eraLike, eraLike)
    .map(
      (r) =>
        `【服饰考据·${String(r['name_zh'] ?? '')}】${String(r['description'] ?? '')}${r['incremental_state_prompt_en'] ? ` (${String(r['incremental_state_prompt_en'])})` : ''}`,
    );

  const propAnchors = db
    .prepare(
      `SELECT COALESCE(distinct_name_zh, name) AS pname, COALESCE(prompt_zh, applicable_scene) AS pdesc
       FROM props
       WHERE (? != '%%' AND (cat_secondary LIKE ? OR applicable_scene LIKE ? OR name LIKE ? OR category LIKE ? OR COALESCE(distinct_name_zh, '') LIKE ?))
       ORDER BY id DESC LIMIT 6`,
    )
    .all(eraLike, eraLike, eraLike, eraLike, eraLike, eraLike)
    .map((r) => `【道具考据·${String(r['pname'] ?? '')}】${String(r['pdesc'] ?? '')}`);

  const sceneAnchors = db
    .prepare(
      `SELECT COALESCE(distinct_location_zh, location_tag) AS sname, COALESCE(spatial_anchor_prompt_zh, environment) AS sanchor
       FROM scenes
       WHERE (? != '%%' AND (cat_secondary LIKE ? OR worldview LIKE ? OR location_tag LIKE ? OR style LIKE ? OR COALESCE(spatial_anchor_prompt_zh, '') LIKE ?))
       ORDER BY id DESC LIMIT 4`,
    )
    .all(eraLike, eraLike, eraLike, eraLike, eraLike, eraLike)
    .map((r) => `【场景空间·${String(r['sname'] ?? '')}】${String(r['sanchor'] ?? '')}`);

  const idiomRows = db
    .prepare(
      `SELECT term, meaning, context, era FROM slang
       WHERE (? != '%%' AND (cat_secondary LIKE ? OR era LIKE ? OR context LIKE ? OR term LIKE ?))
       ORDER BY id DESC LIMIT 8`,
    )
    .all(eraLike, eraLike, eraLike, genreLike, eraLike)
    .map((r) => ({
      term: String(r['term'] ?? ''),
      meaning: String(r['meaning'] ?? ''),
      ...(r['context'] ? { context: String(r['context']) } : {}),
      ...(r['era'] ? { era: String(r['era']) } : {}),
    }));

  const actionRows = db
    .prepare(
      `SELECT action_name, category, COALESCE(video_atomic_prompt_zh, prompt) AS p_zh, COALESCE(video_atomic_prompt_en, '') AS p_en
       FROM actions
       WHERE id > 585
       ORDER BY id DESC LIMIT 12`,
    )
    .all()
    .map((r) => ({
      name: String(r['action_name'] ?? ''),
      category: String(r['category'] ?? ''),
      atomicPromptZh: String(r['p_zh'] ?? ''),
      atomicPromptEn: String(r['p_en'] ?? ''),
    }));

  const dialogueRows = db
    .prepare(
      `SELECT movie_title_zh, genre, dialogue_zh, COALESCE(distilled_prompt_zh, prompt) AS d_zh, COALESCE(corrected_acting_guide, micro_expression) AS act_g
       FROM dialogues
       WHERE id > 500 AND (? = '%%' OR genre LIKE ?)
       ORDER BY id DESC LIMIT 4`,
    )
    .all(genreLike, genreLike)
    .map((r) => ({
      title: String(r['movie_title_zh'] ?? ''),
      genre: String(r['genre'] ?? ''),
      dialogueZh: String(r['dialogue_zh'] ?? ''),
      distilledPromptZh: String(r['d_zh'] ?? ''),
      actingGuide: String(r['act_g'] ?? ''),
    }));

  return {
    databaseContext: {
      idioms: idiomRows,
      actions: actionRows,
      expressions: facsRows,
      dialogueCases: dialogueRows,
    },
    goldExemplars: exemplarRows.map((r) => ({
      code: String(r['exemplar_code'] ?? ''),
      titleZh: String(r['title_zh'] ?? ''),
      genre: String(r['genre'] ?? ''),
      dramaticBeat: String(r['dramatic_beat'] ?? ''),
      generationMode: String(r['generation_mode'] ?? 't2v'),
      targetPrompt: String(r['target_prompt'] ?? ''),
    })),
    filmmakerGuidance: {
      storyBeats: beatRows,
      characterArchetypes: archetypeRows,
      sensoryRecipes: sensoryRows,
      transitionGrammars: transitionRows,
      wardrobeAndPropAnchors: [...wardrobeAnchors, ...propAnchors],
      spatialSceneAnchors: sceneAnchors,
    },
  };
}
