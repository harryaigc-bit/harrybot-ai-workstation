import type { PromptScenePack } from '@hairuibo/prompt-engine';
import { SCENE_PACK_SPEC_FIELDS } from './catalog';

type Row = Record<string, unknown>;
const words = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const compact = (value: string): string =>
  value.replace(/【[^】]*】/gu, '').replace(/[^\p{L}\p{N}]/gu, '');

const WORLDS: readonly [string, RegExp][] = [
  ['中国历史·先秦秦汉三国', /先秦|战国|秦代|秦朝|大秦|秦汉|汉代|西汉|东汉|楚汉|三国|咸阳宫/u],
  ['中国历史·魏晋南北朝', /魏晋|南北朝|兰亭|竹林七贤/u],
  ['中国历史·唐代', /唐代|盛唐|大唐|晚唐|长安|大明宫/u],
  ['中国历史·两宋', /两宋|北宋|南宋|宋代|大宋|汴京|开封府/u],
  ['中国历史·明代', /明代|明朝|大明(?!宫)|锦衣卫|飞鱼服/u],
  ['中国历史·清代', /清代|清朝|清宫|大清|八旗/u],
  ['近代民国与年代怀旧', /民国|上海滩|年代怀旧|[789]0年代|[789]0s|八十年代|九十年代/u],
  ['东方仙侠与神话秘境', /仙侠|修真|修仙|剑阵|渡劫|雷劫/u],
  ['传统武侠与江湖胜景', /武侠|江湖|侠客|侠女/u],
  ['中式民俗与志怪诡境', /民俗|志怪|画皮|聊斋/u],
  ['近未来科幻与赛博废土', /科幻|赛博|太空|空间站|气闸舱|废土/u],
  ['世界奇幻·古典西片与军旅竞技', /中世纪|维多利亚|哥特|西部|西方奇幻/u],
];
const V8_WORLDS: typeof WORLDS = [
  ['中国历史·辽金西夏与蒙元', /辽金|西夏|蒙元|元朝|元代|元廷/u],
  ['近现代抗战与峥嵘军旅', /抗战|抗日战争|抗日军旅|淞沪会战/u],
];
const MODERN = '现代';
const MODERN_GENRE = /现代|都市|商战|豪门|刑侦|警匪|律政|医疗|医院|青春校园|职场|咖啡馆|董事会/u;

function world(era: string): string {
  return era.startsWith(MODERN) ? MODERN : era;
}

function knownWorlds(value: string, worlds: typeof WORLDS): string[] {
  const exact = worlds.filter(([, pattern]) => pattern.test(value)).map(([era]) => era);
  return exact.length ? exact : MODERN_GENRE.test(value) ? [MODERN] : [];
}

const COMMON =
  /现代|古装|悬疑|仙侠|武侠|民俗|科幻|剧情|场景|一个|镜头|画面|故事|片段|男子|女子|少年/u;

function overlap(title: string, brief: string): { pairs: number; triples: number } {
  const source = Array.from(compact(title));
  const common = (length: number) =>
    new Set(
      source
        .slice(length - 1)
        .map((_, i) => source.slice(i, i + length).join(''))
        .filter((word) => !COMMON.test(word) && brief.includes(word)),
    ).size;
  return { pairs: common(2), triples: common(3) };
}

export function selectScenePacks(
  rows: readonly Row[],
  brief: string,
  explicitIds: readonly number[],
): PromptScenePack[] {
  const clean = compact(brief);
  const importedWorlds = new Set(rows.map((row) => words(row['era_or_world'])));
  const worlds = [...WORLDS, ...V8_WORLDS.filter(([era]) => importedWorlds.has(era))];
  const scopes = knownWorlds(brief, worlds);
  const candidates = rows
    .flatMap((row) => {
      const id = Number(row['id']);
      const title = words(row['scene_archetype_title']);
      const era = words(row['era_or_world']);
      const genre = words(row['genre_label']);
      const code = words(row['pack_code']);
      const negative = words(row['strict_negative_bans']);
      if (!title || !era || !code || !negative || !Number.isSafeInteger(id)) return [];
      const isExplicit = explicitIds.includes(id);
      const packWorld = world(era);
      const titleWorlds = knownWorlds(title + ' ' + genre, worlds);
      // Some imported exemplar titles and era metadata disagree. Let the author select them explicitly.
      if (
        !isExplicit &&
        ((scopes.length > 0 && !scopes.includes(packWorld)) ||
          (titleWorlds.length > 0 && !titleWorlds.includes(packWorld)))
      )
        return [];
      const { pairs, triples } = overlap(title, clean);
      const sameWorld = scopes.includes(packWorld);
      const named = clean.includes(compact(title));
      if (!isExplicit && !named && triples === 0 && (pairs < 2 || !sameWorld)) return [];
      const score = isExplicit
        ? 10_000 - explicitIds.indexOf(id)
        : (named ? 100 : 0) + (sameWorld ? 12 : 0) + triples * 6 + pairs * 2;
      const specs = Object.fromEntries(
        SCENE_PACK_SPEC_FIELDS.flatMap(({ column, label }) => {
          const value = words(row[column]);
          return value ? [[label, value]] : [];
        }),
      );
      return [
        {
          score,
          isExplicit,
          pack: { id, title, code, world: era, genre, specs, negative } as PromptScenePack,
        },
      ];
    })
    .sort((left, right) => right.score - left.score || left.pack.id - right.pack.id);
  const first = candidates[0];
  if (!first) return [];
  return candidates
    .filter(
      (candidate) =>
        candidate.isExplicit ||
        (world(candidate.pack.world) === world(first.pack.world) &&
          candidate.score >= first.score * 0.72),
    )
    .slice(0, 2)
    .map(({ pack }) => pack);
}
