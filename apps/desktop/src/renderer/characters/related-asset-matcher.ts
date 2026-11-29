import { useEffect, useMemo, useState } from 'react';
import type { WorkEntryDto, WorkEntryLibraryDto } from '@hairuibo/ipc-contracts';
import type { SlotAsset } from './use-state-assets';

export interface RelatedCardMetaLike {
  readonly id: string;
  readonly role: string;
  readonly referenceId: string | null;
  readonly label?: string;
  readonly notes?: string;
  readonly workEntryId?: string;
  readonly libraryKey?: WorkEntryLibraryDto;
}

export interface WorkLibrarySelectableEntry {
  readonly entryId: string;
  readonly libraryKey: WorkEntryLibraryDto;
  readonly name: string;
  readonly description: string | null;
  readonly ownerOrLocation?: string | null;
  readonly appearance?: string | null;
  readonly categoryPath: readonly string[];
  readonly coverAsset: SlotAsset | null;
  readonly audioAsset: SlotAsset | null;
}

export interface WorkEntryMediaCandidate {
  readonly entryId: string;
  readonly libraryKey: WorkEntryLibraryDto;
  readonly name: string;
  readonly description: string | null;
  readonly ownerOrLocation?: string | null;
  readonly appearance?: string | null;
  readonly coverAsset: SlotAsset;
  readonly audioAsset?: SlotAsset;
}

export interface RelatedMatchCharacterContext {
  readonly ownNames: readonly string[];
  readonly otherNames?: readonly string[];
}

export interface MatchedRelatedAsset {
  readonly source: 'work-entry' | 'look-sheet';
  readonly sourceLabel: string;
  readonly entryId?: string;
  readonly libraryKey?: WorkEntryLibraryDto;
  readonly entryName?: string;
  readonly entryDescription?: string | null;
  readonly asset: SlotAsset;
  readonly audioAsset?: SlotAsset;
}

const ROLE_TO_LIBRARIES: Readonly<Record<string, readonly WorkEntryLibraryDto[]>> = {
  PROP: ['PROP'],
  BACKGROUND: ['SCENE'],
  OUTFIT_DETAIL: ['COSTUME'],
  ACCESSORY: ['COSTUME'],
  VOICEPRINT: ['SOUND'],
  VOICE_SAMPLE: ['SOUND'],
  OTHER: ['PROP', 'COSTUME', 'SOUND', 'SCENE'],
};

const LIBRARY_SOURCE_LABELS: Readonly<Record<string, string>> = {
  PROP: '道具库关联',
  COSTUME: '服装库关联',
  SOUND: '声音库关联',
  SCENE: '场景库关联',
};

const STOP_SEGMENTS = new Set([
  '道具',
  '服装',
  '服饰',
  '场景',
  '物品',
  '饰品',
  '配件',
  '声纹',
  '语音',
  '声音',
  '样本',
  '角色',
  '核心',
  '重要',
  '日常',
  '普通',
  '老式',
  '旧式',
  '全套',
  '配套',
  '以及',
  '还有',
  // Colors
  '黑色',
  '白色',
  '红色',
  '蓝色',
  '绿色',
  '黄色',
  '灰色',
  '棕色',
  '深蓝',
  '浅蓝',
  '米白',
  '藏青',
  '深灰',
  '浅灰',
  '炭灰',
  '军绿',
  '墨绿',
  '卡其',
  '鲜红',
  '纯白',
  '雪白',
  '泛黄',
  '银色',
  '金色',
  '暗红',
  '深褐',
  '浅褐',
  '米灰',
  '明黄',
  '深色',
  '浅色',
  '素色',
  '暖杏',
  // Generic clothing
  '衬衫',
  '白衬衫',
  '长袖',
  '短袖',
  '长裤',
  '短裤',
  '外套',
  '夹克',
  '西装',
  '大衣',
  '毛衣',
  '开衫',
  '卫衣',
  '风衣',
  '长裙',
  '短靴',
  '布鞋',
  '凉拖',
  '汗衫',
  '背心',
  '围裙',
  '马甲',
  '冲锋衣',
  '病号服',
  '工作服',
  '制服',
  '工装',
  '棉裤',
  '睡裤',
  '牛仔',
  '裙装',
  '正装',
  // Generic modifiers / materials
  '防风',
  '防水',
  '防雨',
  '防爆',
  '便携',
  '折叠',
  '加厚',
  '手提',
  '手绘',
  '手工',
  '定制',
  '随身',
  '贴身',
  '贴满',
  '经典',
  '复古',
  '百年',
  '十年',
  '三年',
  '传统',
  '现代',
  '塑料',
  '金属',
  '木质',
  '铁皮',
  '不锈钢',
  '黄铜',
  '纯棉',
  '帆布',
  '真丝',
  '羊毛',
  '羊绒',
  '玻璃',
  '纸质',
  '旧款',
  '大号',
  '小号',
  '小型',
  '大型',
  '老旧',
  '破旧',
  '廉价',
  '精致',
  '厚重',
  // Generic colliding nouns / times / places / family terms
  '通知',
  '通知书',
  '通知单',
  '知书',
  '协议',
  '文件',
  '文书',
  '记录',
  '证明',
  '档案',
  '材料',
  '装备',
  '工具',
  '物件',
  '器物',
  '信物',
  '用品',
  '设备',
  '组合',
  '系列',
  '套装',
  '医院',
  '银行',
  '储蓄',
  '工作',
  '街头',
  '夜市',
  '厨房',
  '房间',
  '客厅',
  '院门',
  '外墙',
  '三层',
  '深夜',
  '初冬',
  '盛夏',
  '初秋',
  '中秋',
  '台风',
  '梅雨',
  '破晓',
  '黎明',
  '纸板',
  '塑料袋',
  '拉链袋',
  '牛皮纸',
  '工作证',
  '识别带',
  '老城',
  '省立',
  '急诊',
  '住院',
  '父亲',
  '母亲',
  '妹妹',
  '儿子',
  '女儿',
  '老板',
  '师傅',
  '老师',
  '大家',
  '全院',
  '众人',
  '专用',
  '标配',
  '标志',
  '象征',
  '见证',
  '铁证',
  '物证',
  '线索',
  '信件',
  '遗物',
  '旧照',
  '照片',
  '合影',
  '手写',
  '印刷',
  '装订',
  '贴纸',
  '便签',
  '笔记',
]);

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').normalize('NFKC').trim().toLowerCase();
}

export function parseCharacterNames(
  name?: string | null,
  aliases?: string | null,
): string[] {
  const result: string[] = [];
  const add = (raw: string): void => {
    const clean = normalizeText(raw);
    if (clean.length >= 2 && !result.includes(clean)) {
      result.push(clean);
    }
  };
  if (name) add(name);
  if (aliases) {
    for (const part of aliases.split(/[,，、;；/|]+/u)) {
      add(part);
    }
  }
  return result;
}

function extractTokens(text: string): string[] {
  const clean = normalizeText(text);
  if (!clean) return [];
  const tokens = new Set<string>();

  // Preserve time-like codes such as "03:17"
  for (const m of clean.matchAll(/\b\d{1,2}:\d{2}\b/g)) {
    tokens.add(m[0]);
  }
  // Preserve distinctive mixed alphanumeric/Han codes such as "2b", "m6", "u型", "a弦"
  for (const m of clean.matchAll(/(?:[a-z]\d+|\d+[a-z]|[a-z][\p{Script=Han}])/gu)) {
    if (m[0].length >= 2) tokens.add(m[0]);
  }

  const parts = clean.split(/[\s、，,。；;：:·•\-_/\\|()（）【】[\]「」『』《》“”"']+/u);
  for (const part of parts) {
    if (!part) continue;
    for (const hanMatch of part.matchAll(/[\p{Script=Han}]+/gu)) {
      const han = hanMatch[0];
      const subParts = han.split(/[与和及配的之含带]/u);
      for (const sub of subParts) {
        if (sub.length < 2) continue;
        if (sub.length <= 6 && !STOP_SEGMENTS.has(sub)) tokens.add(sub);
        if (sub.length >= 3) {
          for (let len = Math.min(4, sub.length); len >= 2; len--) {
            for (let i = 0; i <= sub.length - len; i++) {
              const gram = sub.slice(i, i + len);
              if (!STOP_SEGMENTS.has(gram)) tokens.add(gram);
            }
          }
        }
      }
    }
    for (const alnum of part.matchAll(/[a-z][a-z0-9]+/gu)) {
      if (alnum[0].length >= 2) tokens.add(alnum[0]);
    }
  }
  return [...tokens];
}

function pruneSubsumedTokens(tokens: readonly string[]): string[] {
  const sorted = [...tokens].sort((a, b) => b.length - a.length);
  const kept: string[] = [];
  for (const tok of sorted) {
    if (!kept.some((existing) => existing.includes(tok))) {
      kept.push(tok);
    }
  }
  return kept;
}

function scoreTokensAgainst(
  tokens: readonly string[],
  target: string,
  weightPerChar: number,
  cap: number,
): { readonly score: number; readonly distinct: readonly string[] } {
  const matched = tokens.filter((tok) => target.includes(tok));
  const distinct = pruneSubsumedTokens(matched);
  let score = 0;
  for (const tok of distinct) {
    score += Math.min(cap, tok.length * weightPerChar);
  }
  return { score, distinct };
}

function isBlockedByOtherOwner(
  candidate: WorkEntryMediaCandidate,
  cardLabel: string,
  characterContext?: RelatedMatchCharacterContext,
): boolean {
  if (!characterContext || characterContext.ownNames.length === 0) return false;
  const entryName = normalizeText(candidate.name);
  const ownerHead = normalizeText(candidate.ownerOrLocation).split('/')[0] ?? '';
  const ownerHaystack = `${entryName} ${ownerHead}`;

  const ownNames = characterContext.ownNames.map(normalizeText).filter((n) => n.length >= 2);
  if (ownNames.some((n) => ownerHaystack.includes(n))) return false;
  if (/全院|共用|众人|集体|大家/.test(ownerHead)) return false;

  const otherNames = (characterContext.otherNames ?? [])
    .map(normalizeText)
    .filter((n) => n.length >= 2 && !ownNames.includes(n));
  const mentionedOthers = otherNames.filter((n) => ownerHaystack.includes(n));
  if (mentionedOthers.length === 0) return false;

  // Allow cross-reference only when the card label itself explicitly names that owner
  // (e.g. "周远航遗物徕卡M6胶片相机" or "父亲宋大海的旧速写本残页与消防勋章").
  const normLabel = normalizeText(cardLabel);
  if (normLabel && mentionedOthers.some((n) => normLabel.includes(n))) return false;

  return true;
}

const WORK_ENTRY_PAGE_LIMIT = 100;
const WORK_ENTRY_MAX_PAGES = 10;

/**
 * Loads all entries in the requested work libraries along with their primary image & audio assets
 * (keeps unillustrated entries so users can pick any prop/sound/scene from the modal).
 */
export async function loadWorkLibraryAssetEntries(
  projectId: string,
  workId: string,
  libraries: readonly WorkEntryLibraryDto[],
  options?: { readonly swallowErrors?: boolean },
): Promise<WorkLibrarySelectableEntry[]> {
  const api = window.hairuiboAPI;
  if (
    !workId ||
    libraries.length === 0 ||
    typeof api?.listWorkEntries !== 'function' ||
    typeof api?.listAssetReferences !== 'function' ||
    typeof api?.getAsset !== 'function'
  ) {
    return [];
  }

  const swallowErrors = options?.swallowErrors ?? true;

  const lists = await Promise.all(
    libraries.map(async (libraryKey) => {
      const collected: WorkEntryDto[] = [];
      let offset = 0;
      for (let page = 0; page < WORK_ENTRY_MAX_PAGES; page += 1) {
        try {
          const res = await api.listWorkEntries({
            projectId,
            workId,
            libraryKey,
            limit: WORK_ENTRY_PAGE_LIMIT,
            offset,
          });
          if (res.entries.length === 0) break;
          collected.push(...res.entries);
          offset += res.entries.length;
          if (collected.length >= res.total || res.entries.length < WORK_ENTRY_PAGE_LIMIT) break;
        } catch (error) {
          if (!swallowErrors) throw error;
          break;
        }
      }
      return collected;
    }),
  );
  const allEntries = lists.flat();
  return Promise.all(
    allEntries.map(async (entry): Promise<WorkLibrarySelectableEntry> => {
      let coverAsset: SlotAsset | null = null;
      let audioAsset: SlotAsset | null = null;
      try {
        const refRes = await api.listAssetReferences({
          projectId,
          targetType: 'WORK_ENTRY',
          targetId: entry.id,
        });
        const sortedRefs = [...refRes.references].sort((a, b) => {
          if (a.role === 'COVER' && b.role !== 'COVER') return -1;
          if (b.role === 'COVER' && a.role !== 'COVER') return 1;
          return 0;
        });
        for (const ref of sortedRefs) {
          const rawAssetId = (ref as { assetId?: unknown }).assetId;
          if (typeof rawAssetId !== 'string' || !rawAssetId) continue;
          try {
            const full = await api.getAsset({ projectId, assetId: rawAssetId });
            if (full.deletedAt !== null || full.lifecycleState !== 'ACTIVE') continue;
            const slotAsset: SlotAsset = {
              referenceId: ref.referenceId,
              assetId: full.assetId,
              name: full.name,
              role: ref.role,
              versionId: full.currentVersionId,
              mimeType: full.mimeType,
            };
            if (!coverAsset && full.type === 'IMAGE') coverAsset = slotAsset;
            if (!audioAsset && full.type === 'AUDIO') audioAsset = slotAsset;
          } catch {
            /* Ignore missing asset rows */
          }
        }
      } catch {
        /* Keep entry selectable even if references cannot be listed */
      }
      const ownerOrLocation =
        entry.fields?.['ownerOrLocation']?.trim() || entry.fields?.['owner']?.trim() || null;
      const appearance = entry.fields?.['appearance']?.trim() || null;
      return {
        entryId: entry.id,
        libraryKey: entry.libraryKey,
        name: entry.name,
        description: entry.description ?? null,
        ownerOrLocation,
        appearance,
        categoryPath: entry.categoryPath,
        coverAsset,
        audioAsset,
      };
    }),
  );
}

/**
 * Matches an unbound character related-asset card (exact `workEntryId` first, then AI `label` / `notes`)
 * against work-library entries (`PROP` / `COSTUME` / `SOUND` / `SCENE`) that already carry an image.
 */
export function matchWorkEntryForRelatedCard(
  card: Pick<RelatedCardMetaLike, 'role' | 'label' | 'notes' | 'workEntryId'>,
  candidates: readonly WorkEntryMediaCandidate[],
  characterContext?: RelatedMatchCharacterContext,
): WorkEntryMediaCandidate | null {
  if (card.workEntryId) {
    const exact = candidates.find((item) => item.entryId === card.workEntryId);
    if (exact) return exact;
  }

  const label = normalizeText(card.label);
  const notes = normalizeText(card.notes);
  if (!label && !notes) return null;

  const preferredLibraries = ROLE_TO_LIBRARIES[card.role] ?? ['PROP', 'COSTUME', 'SOUND', 'SCENE'];
  const scoped = candidates.filter((item) => preferredLibraries.includes(item.libraryKey));
  if (scoped.length === 0) return null;

  const charNameSet = new Set([
    ...(characterContext?.ownNames ?? []).map(normalizeText),
    ...(characterContext?.otherNames ?? []).map(normalizeText),
  ]);
  const filterCharNames = (toks: readonly string[]): string[] =>
    toks.filter((tok) => !charNameSet.has(tok));

  const labelTokens = filterCharNames(extractTokens(label));
  const notesTokens = filterCharNames(extractTokens(notes));
  const ownNamesNormalized = (characterContext?.ownNames ?? [])
    .map(normalizeText)
    .filter((n) => n.length >= 2);

  let best: { item: WorkEntryMediaCandidate; score: number } | null = null;
  for (const candidate of scoped) {
    if (isBlockedByOtherOwner(candidate, label, characterContext)) continue;

    const entryName = normalizeText(candidate.name);
    const entryDetail = normalizeText(
      [candidate.description, candidate.appearance].filter(Boolean).join(' '),
    );
    if (!entryName && !entryDetail) continue;

    let labelScore = 0;
    if (label && entryName) {
      if (entryName === label) labelScore += 200;
      else if (label.length >= 4 && (entryName.includes(label) || label.includes(entryName))) {
        labelScore += 90;
      }
    }
    const ln = scoreTokensAgainst(labelTokens, entryName, 5, 24);
    const ld = scoreTokensAgainst(
      labelTokens.filter((tok) => !ln.distinct.some((kept) => kept.includes(tok))),
      entryDetail,
      3,
      14,
    );
    labelScore += ln.score + ld.score;

    // Never let notes-only hints match when the card's own label has zero overlap.
    if (label && labelScore === 0) continue;

    const nn = scoreTokensAgainst(notesTokens, entryName, 3, 12);
    const nd = scoreTokensAgainst(
      notesTokens.filter((tok) => !nn.distinct.some((kept) => kept.includes(tok))),
      entryDetail,
      1.5,
      6,
    );
    const notesScore = nn.score + nd.score;

    const ownerHaystack = `${entryName} ${normalizeText(candidate.ownerOrLocation)}`;
    const ownerBonus = ownNamesNormalized.some((n) => ownerHaystack.includes(n)) ? 4 : 0;
    const totalScore = labelScore + notesScore + ownerBonus;

    const qualified = label
      ? labelScore >= 14 ||
        (labelScore >= 10 && notesScore >= 6) ||
        (labelScore >= 10 && ownerBonus > 0 && ln.distinct.length > 0)
      : notesScore >= 14;

    if (qualified && (!best || totalScore > best.score)) {
      best = { item: candidate, score: totalScore };
    }
  }
  return best?.item ?? null;
}

export function useWorkRelatedAssetMatches({
  projectId,
  workId,
  cards,
  boundItems,
  sheetAsset,
  viewAssets,
  characterContext,
}: {
  readonly projectId: string;
  readonly workId: string | null | undefined;
  readonly cards: readonly RelatedCardMetaLike[];
  readonly boundItems: readonly SlotAsset[];
  readonly sheetAsset: SlotAsset | null;
  readonly viewAssets?: {
    readonly portrait?: SlotAsset | null;
    readonly fullBody?: SlotAsset | null;
  };
  readonly characterContext?: RelatedMatchCharacterContext;
}): Readonly<Record<string, MatchedRelatedAsset>> {
  const [candidates, setCandidates] = useState<readonly WorkEntryMediaCandidate[]>([]);
  const [reloadTick, setReloadTick] = useState(0);

  const unboundMetaCards = useMemo(
    () =>
      cards.filter((card) => {
        const held =
          card.referenceId && boundItems.some((item) => item.referenceId === card.referenceId);
        return !held && Boolean(card.workEntryId || card.label?.trim() || card.notes?.trim());
      }),
    [cards, boundItems],
  );

  const librariesNeeded = useMemo(() => {
    const libs = new Set<WorkEntryLibraryDto>();
    for (const card of unboundMetaCards) {
      if (card.libraryKey) libs.add(card.libraryKey);
      for (const lib of ROLE_TO_LIBRARIES[card.role] ?? []) libs.add(lib);
    }
    return [...libs];
  }, [unboundMetaCards]);

  const libsKey = librariesNeeded.join(',');

  useEffect(() => {
    const refresh = (): void => setReloadTick((v) => v + 1);
    const unsubAgent = window.hairuiboAgent?.onAssetsChanged?.(refresh);
    window.addEventListener('hairuibo:work-entry-assets-changed', refresh);
    return () => {
      unsubAgent?.();
      window.removeEventListener('hairuibo:work-entry-assets-changed', refresh);
    };
  }, []);

  useEffect(() => {
    if (!workId || !libsKey) {
      setCandidates([]);
      return;
    }
    let alive = true;
    const libs = libsKey.split(',').filter(Boolean) as WorkEntryLibraryDto[];
    void loadWorkLibraryAssetEntries(projectId, workId, libs)
      .then((entries) => {
        if (!alive) return;
        setCandidates(
          entries.flatMap((entry): WorkEntryMediaCandidate[] =>
            entry.coverAsset
              ? [
                  {
                    entryId: entry.entryId,
                    libraryKey: entry.libraryKey,
                    name: entry.name,
                    description: entry.description,
                    ...(entry.ownerOrLocation ? { ownerOrLocation: entry.ownerOrLocation } : {}),
                    ...(entry.appearance ? { appearance: entry.appearance } : {}),
                    coverAsset: entry.coverAsset,
                    ...(entry.audioAsset ? { audioAsset: entry.audioAsset } : {}),
                  },
                ]
              : [],
          ),
        );
      })
      .catch(() => {
        if (alive) setCandidates([]);
      });
    return () => {
      alive = false;
    };
  }, [projectId, workId, libsKey, reloadTick]);

  return useMemo(() => {
    const map: Record<string, MatchedRelatedAsset> = {};
    const lookFallback = sheetAsset ?? viewAssets?.fullBody ?? viewAssets?.portrait ?? null;

    for (const card of unboundMetaCards) {
      const hit = matchWorkEntryForRelatedCard(card, candidates, characterContext);
      if (hit) {
        map[card.id] = {
          source: 'work-entry',
          sourceLabel: LIBRARY_SOURCE_LABELS[hit.libraryKey] ?? '作品资料库关联',
          entryId: hit.entryId,
          libraryKey: hit.libraryKey,
          entryName: hit.name,
          entryDescription: hit.description,
          asset: hit.coverAsset,
          ...(hit.audioAsset ? { audioAsset: hit.audioAsset } : {}),
        };
        continue;
      }
      if (lookFallback && (card.role === 'OUTFIT_DETAIL' || card.role === 'ACCESSORY')) {
        map[card.id] = {
          source: 'look-sheet',
          sourceLabel: sheetAsset
            ? '来自当前造型四视图（可替换独立服装图）'
            : '来自当前造型参考图',
          asset: lookFallback,
        };
      }
    }
    return map;
  }, [
    unboundMetaCards,
    candidates,
    sheetAsset,
    viewAssets?.fullBody,
    viewAssets?.portrait,
    characterContext,
  ]);
}
