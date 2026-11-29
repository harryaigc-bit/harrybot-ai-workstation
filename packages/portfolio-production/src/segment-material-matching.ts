export interface SegmentStateCandidate {
  readonly id: string;
  readonly name: string;
  readonly appearanceNotes?: string | null;
  readonly linkedScenes: readonly {
    readonly scriptId: string;
    readonly headingBlockId: string;
  }[];
}

export interface SegmentBehaviorCueInput {
  readonly name: string;
  readonly matched?: string;
  readonly triggers?: readonly string[];
  readonly targetStateId?: string;
}

export interface ResolvedCharacterStateSelection {
  readonly stateId?: string;
  readonly extraStateIds: readonly string[];
}

export interface StateReferenceItem {
  readonly assetId: string;
  readonly role: string;
}

export interface CharacterStateMaterialBuckets {
  readonly turnaroundAssetIds: readonly string[];
  readonly primaryAssetIds: readonly string[];
  readonly costumeAssetIds: readonly string[];
  readonly propAssetIds: readonly string[];
  readonly allAssetIds: readonly string[];
}

export interface SceneMaterialLocationItem {
  readonly id: string;
  readonly name: string;
  readonly assetIds: readonly string[];
}

export interface WorkEntryReferenceStateContext {
  readonly stage?: string;
  readonly scenes?: readonly number[];
  readonly note?: string;
}

export interface SceneMaterialAssetVariant {
  readonly assetId: string;
  readonly role: string;
  readonly assetName: string;
  readonly stage?: string;
  readonly scenes?: readonly number[];
  readonly note?: string;
}

export interface SceneMaterialWorkEntryItem {
  readonly id?: string;
  readonly libraryKey: string;
  readonly name: string;
  readonly description?: string | null;
  readonly tags: readonly string[];
  readonly assetIds?: readonly string[];
  readonly variants?: readonly SceneMaterialAssetVariant[];
}

export interface MatchedMaterialVariant {
  readonly assetId: string;
  readonly label: string;
  readonly role: string;
  readonly scenes?: readonly number[];
  readonly note?: string;
  readonly recommended?: boolean;
}

export interface MatchedMaterialEntry {
  readonly id: string;
  readonly source: 'WORK_ENTRY' | 'LOCATION';
  readonly kind: 'SCENE' | 'PROP' | 'COSTUME';
  readonly name: string;
  readonly description?: string | null;
  readonly assetIds: readonly string[];
  readonly variants?: readonly MatchedMaterialVariant[];
}

export interface SceneMaterialResearchNoteItem {
  readonly title: string;
  readonly assetIds: readonly string[];
}

export interface SceneMaterialAssetTagItem {
  readonly namespace: string;
  readonly name: string;
}

export interface SceneMaterialProjectAssetItem {
  readonly id: string;
  readonly name: string;
  readonly description?: string | null;
  readonly tags: readonly SceneMaterialAssetTagItem[];
}

export interface MatchSegmentSceneAndPropAssetsInput {
  readonly segmentText: string;
  readonly sceneContextText?: string;
  readonly sceneNumber?: number | null;
  readonly directSceneAssetIds: readonly string[];
  readonly sceneLocationId?: string;
  readonly locations: readonly SceneMaterialLocationItem[];
  readonly workEntries: readonly SceneMaterialWorkEntryItem[];
  readonly researchNotes: readonly SceneMaterialResearchNoteItem[];
  readonly projectAssets: readonly SceneMaterialProjectAssetItem[];
  readonly storyFallbackAssetIds: readonly string[];
  readonly plannedScenes?: readonly string[];
  readonly plannedProps?: readonly string[];
}

export interface SegmentSceneAndPropAssetMatch {
  readonly sceneAssetIds: readonly string[];
  readonly propAssetIds: readonly string[];
  readonly allAssetIds: readonly string[];
  readonly matchedScenes: readonly MatchedMaterialEntry[];
  readonly matchedProps: readonly MatchedMaterialEntry[];
  readonly matchedCostumes: readonly MatchedMaterialEntry[];
}

const GENERIC_STATE_NAMES = new Set([
  '默认',
  '默认状态',
  '默认形象',
  '常规',
  '日常',
  '初始',
  'default',
  'base',
  'normal',
]);

const VISUAL_FALLBACK_ORDER = [
  'FACE_CLOSEUP',
  'FULL_BODY',
  'PORTRAIT',
  'HALF_BODY',
  'SIDE_VIEW',
  'BACK_VIEW',
  'AVATAR',
] as const;

const COSTUME_ROLES = new Set(['OUTFIT_DETAIL', 'ACCESSORY']);
const PROP_ROLES = new Set(['PROP']);

const GENERIC_ASSET_STOPWORDS = new Set([
  'image',
  'img',
  'photo',
  'pic',
  'picture',
  'screenshot',
  'untitled',
  'test',
  'asset',
  'ref',
  'reference',
  'cover',
  'poster',
  'default',
  'thumbnail',
  'thumb',
  'frame',
  'keyframe',
  'scene',
  'prop',
  'costume',
  'character',
  'turnaround',
  'portrait',
  'file',
  'upload',
  '图片',
  '图像',
  '照片',
  '截图',
  '参考',
  '参考图',
  '素材',
  '未命名',
  '封面',
  '海报',
  '默认',
  '背景',
  '道具',
  '场景',
  '服装',
  '角色',
  '三视图',
  '人物',
  '立绘',
  '全身',
  '半身',
  '测试',
  '正视图',
  '侧视图',
  '背视图',
  '特写',
  '远景',
  '近景',
  '中景',
]);

function pushUnique(target: string[], candidate: string | undefined): void {
  if (!candidate || target.includes(candidate)) return;
  target.push(candidate);
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

const VARIANT_GENERIC_SUFFIX_RE =
  /(?:\s*·\s*(?:场景设定参考图|场景设定图|道具设定参考图|道具设定图|服装造型设计图|服装设定图|作品库参考图|设定参考图|参考图|主图))+$/gi;

const VARIANT_STOPWORDS = new Set([
  ...GENERIC_ASSET_STOPWORDS,
  '默认主图',
  '状态图',
  '主图',
  '状态',
  '对照',
  '设定图',
  '参考图',
  '设定参考图',
  '场景设定参考图',
  '道具设定参考图',
  '服装设定图',
]);

/** Parses JSON or plain-text `t_asset_reference.context` on a WORK_ENTRY visual reference. */
export function parseWorkEntryReferenceContext(
  raw: string | null | undefined,
): WorkEntryReferenceStateContext {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return {};
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        const stage =
          typeof record['stage'] === 'string' && record['stage'].trim()
            ? record['stage'].trim()
            : undefined;
        let note: string | undefined;
        for (const key of ['note', 'description', 'summary'] as const) {
          const val = record[key];
          if (typeof val === 'string' && val.trim()) {
            note = val.trim();
            break;
          }
        }
        let scenes: number[] | undefined;
        if (Array.isArray(record['scenes'])) {
          const nums = [
            ...new Set(
              record['scenes']
                .map((n) => (typeof n === 'number' ? n : Number(n)))
                .filter((n) => Number.isInteger(n) && n > 0),
            ),
          ].sort((a, b) => a - b);
          if (nums.length > 0) scenes = nums;
        }
        return {
          ...(stage ? { stage } : {}),
          ...(scenes ? { scenes } : {}),
          ...(note ? { note } : {}),
        };
      }
    } catch {
      /* Fall back to treating raw string as a readable stage label. */
    }
  }
  return { stage: trimmed };
}

function stripVariantGenericParts(
  entryName: string,
  assetName: string | null | undefined,
): string {
  const cleanAsset = (assetName ?? '')
    .trim()
    .replace(/\.(png|jpe?g|webp|gif|bmp|tiff?|svg|avif)$/i, '')
    .replace(VARIANT_GENERIC_SUFFIX_RE, '')
    .trim();
  if (!cleanAsset) return '';
  const cleanEntry = entryName.trim();
  if (cleanEntry) {
    if (cleanAsset.toLowerCase() === cleanEntry.toLowerCase()) return '';
    for (const sep of ['·', '-', '_', ':', '：', '/', ' ']) {
      const prefix = `${cleanEntry}${sep}`;
      if (cleanAsset.toLowerCase().startsWith(prefix.toLowerCase())) {
        const rest = cleanAsset.slice(prefix.length).replace(/^[\s·\-_:：/]+/, '').trim();
        if (rest) return rest;
      }
    }
  }
  return cleanAsset;
}

/** Derives a human-readable state name for a WORK_ENTRY image reference. */
export function deriveWorkEntryVariantLabel(
  entryName: string,
  assetName: string | null | undefined,
  role: string,
  ctx: WorkEntryReferenceStateContext,
): string {
  if (ctx.stage?.trim()) return ctx.stage.trim();
  const safeAssetName = (assetName ?? '').trim();
  const stripped = stripVariantGenericParts(entryName, safeAssetName);
  if (stripped && !VARIANT_STOPWORDS.has(stripped.toLowerCase())) {
    return stripped;
  }
  if (role === 'COVER') return '默认主图';
  return safeAssetName || '状态图';
}

function findDistinctiveMatchedNgrams(
  candidateText: string,
  targetTextLower: string,
  entryLower: string,
): string[] {
  if (!candidateText || !targetTextLower) return [];
  const clean = candidateText.toLowerCase();
  const parts = clean.split(/[\s_\-\/|·•,，、()（）【】[\]「」『』:：。；;]+/);
  const hits: string[] = [];
  for (const part of parts) {
    const p = part.trim();
    if (p.length < 2 || VARIANT_STOPWORDS.has(p) || entryLower.includes(p)) continue;
    if (targetTextLower.includes(p)) {
      pushUnique(hits, p);
      continue;
    }
    if (p.length >= 3) {
      let idx = 0;
      while (idx <= p.length - 2) {
        let bestLen = 0;
        const maxWin = Math.min(8, p.length - idx);
        for (let len = maxWin; len >= 2; len -= 1) {
          const sub = p.slice(idx, idx + len);
          if (VARIANT_STOPWORDS.has(sub) || entryLower.includes(sub)) continue;
          if (/^\d+$/.test(sub)) continue;
          if (targetTextLower.includes(sub)) {
            bestLen = len;
            pushUnique(hits, sub);
            break;
          }
        }
        idx += bestLen > 0 ? bestLen : 1;
      }
    }
  }
  return hits;
}

/** Selects the active state asset IDs and full state list for a multi-state WORK_ENTRY. */
export function selectWorkEntryStateAssets(
  entry: Pick<SceneMaterialWorkEntryItem, 'name' | 'assetIds' | 'variants'>,
  ctx: {
    readonly segmentText: string;
    readonly sceneContextText?: string;
    readonly sceneNumber?: number | null;
  },
): {
  readonly assetIds: readonly string[];
  readonly variants?: readonly MatchedMaterialVariant[];
} {
  const rawVariants = entry.variants ?? [];
  if (rawVariants.length === 0) {
    return { assetIds: entry.assetIds ?? [] };
  }

  const ordered = [...rawVariants].sort((a, b) => {
    if (a.role === 'COVER' && b.role !== 'COVER') return -1;
    if (b.role === 'COVER' && a.role !== 'COVER') return 1;
    return 0;
  });

  if (ordered.length === 1) {
    const only = ordered[0]!;
    const label = deriveWorkEntryVariantLabel(entry.name, only.assetName, only.role, {
      ...(only.stage ? { stage: only.stage } : {}),
      ...(only.scenes ? { scenes: only.scenes } : {}),
      ...(only.note ? { note: only.note } : {}),
    });
    return {
      assetIds: [only.assetId],
      variants: [
        {
          assetId: only.assetId,
          label,
          role: only.role,
          ...(only.scenes?.length ? { scenes: [...only.scenes] } : {}),
          ...(only.note ? { note: only.note } : {}),
          recommended: true,
        },
      ],
    };
  }

  const entryLower = normalizeText(entry.name);
  const segLower = normalizeText(ctx.segmentText);
  const sceneLower = normalizeText(ctx.sceneContextText);
  const sceneNumber = ctx.sceneNumber ?? null;

  const prepared = ordered.map((v) => {
    const label = deriveWorkEntryVariantLabel(entry.name, v.assetName, v.role, {
      ...(v.stage ? { stage: v.stage } : {}),
      ...(v.scenes ? { scenes: v.scenes } : {}),
      ...(v.note ? { note: v.note } : {}),
    });
    const strippedName = stripVariantGenericParts(entry.name, v.assetName);
    const distinctiveSource = [v.stage, v.note, strippedName].filter(Boolean).join(' · ');
    const segHits = findDistinctiveMatchedNgrams(distinctiveSource, segLower, entryLower);
    const sceneHits = findDistinctiveMatchedNgrams(distinctiveSource, sceneLower, entryLower);
    return {
      variant: v,
      label,
      distinctiveLower: distinctiveSource.toLowerCase(),
      segHits,
      sceneHits,
    };
  });

  const termFrequency = (term: string): number =>
    Math.max(1, prepared.filter((item) => item.distinctiveLower.includes(term)).length);

  const scored = prepared.map((item) => {
    const { variant, label, segHits, sceneHits } = item;
    let score = 0;

    const labelNorm = label.toLowerCase();
    const hasCustomLabel = labelNorm.length >= 2 && label !== '默认主图' && !entryLower.includes(labelNorm);
    if (hasCustomLabel && segLower.includes(labelNorm)) {
      score += 70;
    } else if (hasCustomLabel && sceneLower.includes(labelNorm)) {
      score += 35;
    }

    for (const hit of segHits) {
      score += Math.round(Math.max(12, Math.min(48, hit.length * 10)) / termFrequency(hit));
    }
    for (const hit of sceneHits) {
      if (!segHits.includes(hit)) {
        score += Math.round(Math.max(6, Math.min(24, hit.length * 5)) / termFrequency(hit));
      }
    }

    if (sceneNumber !== null && sceneNumber > 0) {
      if (variant.scenes?.includes(sceneNumber)) {
        score += 55;
      } else if (variant.scenes && variant.scenes.length > 0) {
        score -= 15;
      }
    }

    return { item, score };
  });

  const maxScore = Math.max(...scored.map((s) => s.score));
  let chosen: (typeof prepared)[number][];
  if (maxScore > 0) {
    const top = scored.filter((s) => s.score === maxScore).map((s) => s.item);
    const nonGeneric = top.filter((t) => t.label !== '默认主图');
    chosen = nonGeneric.length > 0 ? [nonGeneric[0]!] : [top[0]!];
  } else {
    const cover = prepared.find((item) => item.variant.role === 'COVER') ?? prepared[0]!;
    chosen = [cover];
  }

  const chosenIds = new Set(chosen.map((c) => c.variant.assetId));
  return {
    assetIds: chosen.map((c) => c.variant.assetId),
    variants: prepared.map((p) => ({
      assetId: p.variant.assetId,
      label: p.label,
      role: p.variant.role,
      ...(p.variant.scenes?.length ? { scenes: [...p.variant.scenes] } : {}),
      ...(p.variant.note ? { note: p.variant.note } : {}),
      ...(chosenIds.has(p.variant.assetId) ? { recommended: true } : {}),
    })),
  };
}

function includesTerm(haystackLower: string, term: string | null | undefined): boolean {
  const normalized = normalizeText(term);
  return normalized.length >= 2 && haystackLower.includes(normalized);
}

/**
 * Resolves a character's active look state and secondary transition states for a single portfolio segment.
 */
export function resolveCharacterStateForSegmentPure(input: {
  readonly defaultStateId?: string;
  readonly states: readonly SegmentStateCandidate[];
  readonly segmentText: string;
  readonly explicitStateId?: string;
  readonly scriptId?: string;
  readonly headingBlockId?: string;
  readonly arcPointStateId?: string;
  readonly behaviorCues?: readonly SegmentBehaviorCueInput[];
}): ResolvedCharacterStateSelection {
  const validIds = new Set(input.states.map((item) => item.id));
  const stateById = new Map(input.states.map((item) => [item.id, item]));
  const validId = (candidate: string | undefined): string | undefined =>
    candidate && validIds.has(candidate) ? candidate : undefined;
  const isStateAllowedInScene = (stateId: string): boolean => {
    const candidate = stateById.get(stateId);
    if (!candidate || candidate.linkedScenes.length === 0) return true;
    if (!input.scriptId || !input.headingBlockId) return true;
    return candidate.linkedScenes.some(
      (scene) =>
        scene.scriptId === input.scriptId && scene.headingBlockId === input.headingBlockId,
    );
  };

  const segLower = normalizeText(input.segmentText);

  // 1. Segment-specific behavior cue transition targets (never triggered merely by character name).
  const matchedCueStates: string[] = [];
  if (segLower.length > 0 && input.behaviorCues?.length) {
    for (const cue of input.behaviorCues) {
      const targetId = validId(cue.targetStateId);
      if (!targetId || !isStateAllowedInScene(targetId)) continue;
      const cueHit =
        includesTerm(segLower, cue.matched) ||
        includesTerm(segLower, cue.name) ||
        (cue.triggers ?? []).some((trigger) => includesTerm(segLower, trigger));
      if (cueHit) {
        pushUnique(matchedCueStates, targetId);
      }
    }
  }

  // 2. Non-default state names explicitly mentioned inside the segment text.
  const matchedStateNames: string[] = [];
  if (segLower.length > 0) {
    const candidates = input.states
      .filter((state) => state.id !== input.defaultStateId)
      .map((state) => ({ id: state.id, name: normalizeText(state.name) }))
      .filter((item) => item.name.length >= 2 && !GENERIC_STATE_NAMES.has(item.name))
      .sort((a, b) => b.name.length - a.name.length);

    const matchedTexts: string[] = [];
    for (const candidate of candidates) {
      if (!segLower.includes(candidate.name)) continue;
      // Avoid duplicate match on a shorter substring of a longer state name already matched.
      if (matchedTexts.some((longer) => longer.includes(candidate.name))) continue;
      matchedTexts.push(candidate.name);
      pushUnique(matchedStateNames, candidate.id);
    }
  }

  // 3. Writing Desk arc point state for this scene.
  const arcStateId = validId(input.arcPointStateId);

  // 4. Character state explicitly bound to the script scene heading.
  let sceneLinkedStateId: string | undefined;
  if (input.scriptId && input.headingBlockId) {
    const linked = input.states.filter((state) =>
      state.linkedScenes.some(
        (scene) =>
          scene.scriptId === input.scriptId && scene.headingBlockId === input.headingBlockId,
      ),
    );
    if (linked.length === 1 && linked[0]) {
      sceneLinkedStateId = linked[0].id;
    }
  }

  const explicitId = validId(input.explicitStateId);
  const defaultId = validId(input.defaultStateId) ?? input.states[0]?.id;

  const extraStateIds: string[] = [];
  let primaryStateId: string | undefined;

  if (matchedCueStates.length > 0) {
    primaryStateId = matchedCueStates[0];
    for (const extra of matchedCueStates.slice(1)) {
      pushUnique(extraStateIds, extra);
    }
    for (const namedId of matchedStateNames) {
      if (namedId !== primaryStateId) pushUnique(extraStateIds, namedId);
    }
  } else if (matchedStateNames.length === 1) {
    primaryStateId = matchedStateNames[0];
  } else if (matchedStateNames.length > 1) {
    primaryStateId = matchedStateNames[0];
    for (const extra of matchedStateNames.slice(1)) {
      pushUnique(extraStateIds, extra);
    }
  } else if (arcStateId) {
    primaryStateId = arcStateId;
  } else if (sceneLinkedStateId) {
    primaryStateId = sceneLinkedStateId;
  } else if (explicitId) {
    primaryStateId = explicitId;
  } else {
    primaryStateId = defaultId;
  }

  return {
    ...(primaryStateId ? { stateId: primaryStateId } : {}),
    extraStateIds,
  };
}

/**
 * Buckets active character-state image refs into turnaround/primary appearance refs, costume refs, and prop refs.
 * Prioritizes TURNAROUND without discarding OUTFIT_DETAIL / ACCESSORY / PROP items.
 */
export function bucketCharacterStateRefsPure(input: {
  readonly primaryStateId?: string;
  readonly defaultStateId?: string;
  readonly extraStateIds?: readonly string[];
  readonly refsByState: ReadonlyMap<string, readonly StateReferenceItem[]>;
}): CharacterStateMaterialBuckets {
  const turnaroundAssetIds: string[] = [];
  const primaryAssetIds: string[] = [];
  const costumeAssetIds: string[] = [];
  const propAssetIds: string[] = [];

  const collectTurnaroundOnly = (stateId: string): boolean => {
    const refs = input.refsByState.get(stateId) ?? [];
    const turnaround = refs.find((item) => item.role === 'TURNAROUND');
    if (turnaround) {
      pushUnique(turnaroundAssetIds, turnaround.assetId);
      return true;
    }
    return false;
  };

  const collectVisualPrimary = (stateId: string): boolean => {
    const refs = input.refsByState.get(stateId) ?? [];
    const turnaround = refs.find((item) => item.role === 'TURNAROUND');
    if (turnaround) {
      pushUnique(primaryAssetIds, turnaround.assetId);
      return true;
    }

    for (const role of VISUAL_FALLBACK_ORDER) {
      const fallback = refs.find((item) => item.role === role);
      if (fallback) {
        pushUnique(primaryAssetIds, fallback.assetId);
        return false;
      }
    }
    return false;
  };

  const collectAccessoriesAndProps = (stateId: string): void => {
    const refs = input.refsByState.get(stateId) ?? [];
    for (const ref of refs) {
      if (COSTUME_ROLES.has(ref.role)) {
        pushUnique(costumeAssetIds, ref.assetId);
      } else if (PROP_ROLES.has(ref.role)) {
        pushUnique(propAssetIds, ref.assetId);
      }
    }
  };

  if (input.primaryStateId) {
    collectTurnaroundOnly(input.primaryStateId);
    collectVisualPrimary(input.primaryStateId);
    collectAccessoriesAndProps(input.primaryStateId);
  }

  if (input.defaultStateId && input.primaryStateId !== input.defaultStateId) {
    if (turnaroundAssetIds.length === 0) {
      collectTurnaroundOnly(input.defaultStateId);
    }
    if (primaryAssetIds.length === 0) {
      collectVisualPrimary(input.defaultStateId);
    }
  }

  for (const extraId of input.extraStateIds ?? []) {
    if (!extraId || extraId === input.primaryStateId) continue;
    collectTurnaroundOnly(extraId);
    collectVisualPrimary(extraId);
    collectAccessoriesAndProps(extraId);
  }

  const allAssetIds: string[] = [];
  for (const id of [...primaryAssetIds, ...costumeAssetIds, ...propAssetIds]) {
    pushUnique(allAssetIds, id);
  }

  return {
    turnaroundAssetIds,
    primaryAssetIds,
    costumeAssetIds,
    propAssetIds,
    allAssetIds,
  };
}

/** Extracts normalized, non-stopword match tokens from an asset or entry name. */
export function extractAssetMatchTokens(rawName: string): string[] {
  const withoutExt = rawName
    .trim()
    .replace(/\.(png|jpe?g|webp|gif|bmp|tiff?|svg|avif|mp4|mov|mkv|webm)$/i, '');
  if (!withoutExt) return [];

  const isMeaningfulToken = (token: string): boolean => {
    if (token.length < 2) return false;
    if (/^\d+$/.test(token)) return false;
    if (/^[0-9a-f]{6,}$/i.test(token) || /^[0-9a-f-]{8,}$/i.test(token)) return false;
    if (GENERIC_ASSET_STOPWORDS.has(token)) return false;
    return true;
  };

  const splitParts = withoutExt.split(/[\s_\-\/|·•,，、()（）【】[\]「」『』:：]+/);
  const meaningfulParts: string[] = [];
  for (const rawPart of splitParts) {
    const token = rawPart.trim().toLowerCase();
    if (isMeaningfulToken(token)) {
      pushUnique(meaningfulParts, token);
    }
  }
  if (meaningfulParts.length === 0) return [];

  const tokens: string[] = [];
  const fullNormalized = withoutExt.trim().toLowerCase();
  if (isMeaningfulToken(fullNormalized)) {
    pushUnique(tokens, fullNormalized);
  }
  for (const token of meaningfulParts) {
    pushUnique(tokens, token);
  }
  return tokens;
}

function noteMatchesExactName(note: SceneMaterialResearchNoteItem, normalizedName: string): boolean {
  const titleLower = normalizeText(note.title);
  return Boolean(titleLower && normalizedName.length >= 2 && titleLower.includes(normalizedName));
}

function assetMatchesExactName(asset: SceneMaterialProjectAssetItem, normalizedName: string): boolean {
  if (normalizedName.length < 2) return false;
  const nameTokens = extractAssetMatchTokens(asset.name);
  return nameTokens.some((tok) => tok === normalizedName || tok.includes(normalizedName));
}

function exactEntryNameMatchesText(textLower: string, entryName: string): boolean {
  const normalized = normalizeText(entryName);
  return (
    normalized.length >= 2 &&
    !GENERIC_ASSET_STOPWORDS.has(normalized) &&
    textLower.includes(normalized)
  );
}

function rankPlannedNameMatch(candidateName: string, plannedName: string): number {
  const cand = normalizeText(candidateName);
  const target = normalizeText(plannedName);
  if (!cand || !target) return -1;
  if (cand === target) return 0;
  if (
    cand.length >= 2 &&
    target.length >= 2 &&
    !GENERIC_ASSET_STOPWORDS.has(cand) &&
    !GENERIC_ASSET_STOPWORDS.has(target) &&
    (cand.includes(target) || target.includes(cand))
  ) {
    return 1;
  }
  return -1;
}

/**
 * Matches scene/location and prop/costume visual assets for a segment cleanly:
 * - Honors planner-specified `plannedScenes` (max 2) and `plannedProps` (max 3) when present.
 * - Tightens legacy matching to exact entry names in the segment prompt (max 2 scenes, max 2 props),
 *   without pulling generic tags, scene summaries, or untyped project-wide image dumps.
 */
export function matchSegmentSceneAndPropAssetsPure(
  input: MatchSegmentSceneAndPropAssetsInput,
): SegmentSceneAndPropAssetMatch {
  const MAX_SCENES = 2;
  const MAX_PLANNED_PROPS = 3;
  const MAX_LEGACY_PROPS = 2;

  const segLower = normalizeText(input.segmentText);
  const sceneLower = normalizeText(input.sceneContextText);

  const sceneAssetIds: string[] = [];
  const propAssetIds: string[] = [];
  const matchedScenes: MatchedMaterialEntry[] = [];
  const matchedProps: MatchedMaterialEntry[] = [];
  const matchedCostumes: MatchedMaterialEntry[] = [];

  const recordMatched = (target: MatchedMaterialEntry[], entry: MatchedMaterialEntry): boolean => {
    if (target.some((item) => item.id === entry.id)) return false;
    target.push(entry);
    return true;
  };

  for (const id of input.directSceneAssetIds) {
    pushUnique(sceneAssetIds, id);
  }

  const findExactNameResources = (rawName: string): string[] => {
    const normalizedName = normalizeText(rawName);
    const found: string[] = [];
    if (normalizedName.length < 2 || GENERIC_ASSET_STOPWORDS.has(normalizedName)) return found;
    for (const note of input.researchNotes) {
      if (noteMatchesExactName(note, normalizedName)) {
        for (const id of note.assetIds) pushUnique(found, id);
      }
    }
    for (const asset of input.projectAssets) {
      if (assetMatchesExactName(asset, normalizedName)) {
        pushUnique(found, asset.id);
      }
    }
    return found;
  };

  const buildLocationEntry = (loc: SceneMaterialLocationItem): MatchedMaterialEntry => {
    const found: string[] = [...loc.assetIds];
    if (found.length === 0) {
      for (const id of findExactNameResources(loc.name)) {
        pushUnique(found, id);
      }
    }
    return {
      id: loc.id,
      source: 'LOCATION',
      kind: 'SCENE',
      name: loc.name,
      assetIds: found,
    };
  };

  const buildWorkEntry = (
    entry: SceneMaterialWorkEntryItem,
    kind: 'SCENE' | 'PROP' | 'COSTUME',
  ): MatchedMaterialEntry => {
    const selected = selectWorkEntryStateAssets(entry, {
      segmentText: input.segmentText,
      ...(input.sceneContextText ? { sceneContextText: input.sceneContextText } : {}),
      ...(input.sceneNumber !== undefined ? { sceneNumber: input.sceneNumber } : {}),
    });
    const found: string[] = [...selected.assetIds];
    if ((entry.variants?.length ?? 0) <= 1) {
      for (const id of findExactNameResources(entry.name)) {
        pushUnique(found, id);
      }
    }
    return {
      id: entry.id ?? `work:${entry.libraryKey}:${entry.name}`,
      source: 'WORK_ENTRY',
      kind,
      name: entry.name,
      ...(entry.description !== undefined ? { description: entry.description } : {}),
      assetIds: found,
      ...(selected.variants && selected.variants.length > 0
        ? { variants: selected.variants }
        : {}),
    };
  };

  const sceneWorkEntries = input.workEntries.filter((entry) => entry.libraryKey === 'SCENE');

  if (input.plannedScenes !== undefined) {
    for (const plannedName of input.plannedScenes) {
      if (matchedScenes.length >= MAX_SCENES) break;
      const candidates: { entry: MatchedMaterialEntry; rank: number }[] = [];
      for (const we of sceneWorkEntries) {
        const rank = rankPlannedNameMatch(we.name, plannedName);
        if (rank >= 0) candidates.push({ entry: buildWorkEntry(we, 'SCENE'), rank });
      }
      for (const loc of input.locations) {
        const rank = rankPlannedNameMatch(loc.name, plannedName);
        if (rank >= 0) candidates.push({ entry: buildLocationEntry(loc), rank });
      }
      candidates.sort((a, b) => a.rank - b.rank || (b.entry.assetIds.length > 0 ? 1 : 0) - (a.entry.assetIds.length > 0 ? 1 : 0));
      const best = candidates[0];
      if (best && recordMatched(matchedScenes, best.entry)) {
        for (const id of best.entry.assetIds) pushUnique(sceneAssetIds, id);
      }
    }
  } else {
    // Legacy fallback without planner entities: prioritize exact scene names in segment prompt (max 2).
    const segmentSceneCandidates: MatchedMaterialEntry[] = [];
    for (const loc of input.locations) {
      if (exactEntryNameMatchesText(segLower, loc.name)) {
        segmentSceneCandidates.push(buildLocationEntry(loc));
      }
    }
    for (const we of sceneWorkEntries) {
      if (exactEntryNameMatchesText(segLower, we.name)) {
        segmentSceneCandidates.push(buildWorkEntry(we, 'SCENE'));
      }
    }
    for (const candidate of segmentSceneCandidates) {
      if (matchedScenes.length >= MAX_SCENES) break;
      if (recordMatched(matchedScenes, candidate)) {
        for (const id of candidate.assetIds) pushUnique(sceneAssetIds, id);
      }
    }

    // Only if the segment prompt didn't name any scene, fall back to at most 1 scene-level location.
    if (matchedScenes.length === 0) {
      if (input.sceneLocationId) {
        const linkedLocation = input.locations.find((loc) => loc.id === input.sceneLocationId);
        if (linkedLocation) {
          const built = buildLocationEntry(linkedLocation);
          if (recordMatched(matchedScenes, built)) {
            for (const id of built.assetIds) pushUnique(sceneAssetIds, id);
          }
        }
      }
      if (matchedScenes.length === 0 && sceneLower.length > 0) {
        for (const loc of input.locations) {
          if (exactEntryNameMatchesText(sceneLower, loc.name)) {
            const built = buildLocationEntry(loc);
            if (recordMatched(matchedScenes, built)) {
              for (const id of built.assetIds) pushUnique(sceneAssetIds, id);
            }
            break;
          }
        }
      }
      if (matchedScenes.length === 0 && sceneLower.length > 0) {
        for (const we of sceneWorkEntries) {
          if (exactEntryNameMatchesText(sceneLower, we.name)) {
            const built = buildWorkEntry(we, 'SCENE');
            if (recordMatched(matchedScenes, built)) {
              for (const id of built.assetIds) pushUnique(sceneAssetIds, id);
            }
            break;
          }
        }
      }
    }
  }

  const pushProp = (id: string): void => {
    if (sceneAssetIds.includes(id)) return;
    pushUnique(propAssetIds, id);
  };

  const propWorkEntries = input.workEntries.filter(
    (entry) => entry.libraryKey === 'PROP' || entry.libraryKey === 'COSTUME',
  );
  const recordPropOrCostume = (built: MatchedMaterialEntry): boolean => {
    const bucket = built.kind === 'COSTUME' ? matchedCostumes : matchedProps;
    if (matchedProps.some((m) => m.id === built.id) || matchedCostumes.some((m) => m.id === built.id)) {
      return false;
    }
    if (!recordMatched(bucket, built)) return false;
    for (const id of built.assetIds) pushProp(id);
    return true;
  };

  if (input.plannedProps !== undefined) {
    for (const plannedName of input.plannedProps) {
      if (matchedProps.length + matchedCostumes.length >= MAX_PLANNED_PROPS) break;
      const candidates: { entry: MatchedMaterialEntry; rank: number }[] = [];
      for (const we of propWorkEntries) {
        const rank = rankPlannedNameMatch(we.name, plannedName);
        if (rank >= 0) {
          const kind = we.libraryKey === 'COSTUME' ? 'COSTUME' : 'PROP';
          candidates.push({ entry: buildWorkEntry(we, kind), rank });
        }
      }
      candidates.sort((a, b) => a.rank - b.rank || (b.entry.assetIds.length > 0 ? 1 : 0) - (a.entry.assetIds.length > 0 ? 1 : 0));
      const best = candidates[0];
      if (best) recordPropOrCostume(best.entry);
    }
  } else if (segLower.length > 0) {
    for (const we of propWorkEntries) {
      if (matchedProps.length + matchedCostumes.length >= MAX_LEGACY_PROPS) break;
      if (!exactEntryNameMatchesText(segLower, we.name)) continue;
      const kind = we.libraryKey === 'COSTUME' ? 'COSTUME' : 'PROP';
      recordPropOrCostume(buildWorkEntry(we, kind));
    }
  }

  const allAssetIds: string[] = [];
  for (const id of [...sceneAssetIds, ...propAssetIds]) {
    pushUnique(allAssetIds, id);
  }

  return {
    sceneAssetIds,
    propAssetIds,
    allAssetIds,
    matchedScenes,
    matchedProps,
    matchedCostumes,
  };
}

const CHARACTER_SHEET_ARTIFACT_NAME_RE =
  /\s·\s(?:sheet|closeup|front|side|back)(?:\s*\([^)]*\))?(?:\.[a-z0-9]{2,5})?$/i;

const STRUCTURAL_LABEL_RE =
  /^(详细描述|整体声景|非叙事配乐|环境声|画内音效|光影|构图|身体表演|可观察面部表演|视线|台词|镜头结束状态|呼吸|倒计时|参考关系)$/;

/**
 * Extracts explicit performing / speaking actor cues from a prompt while stripping global
 * `[reference generation] 参考关系：...` and multi-character `At 00:00.000, <cast> 处于 ...` headers
 * (including `；`-separated ensemble lists). When no explicit actor cue appears on a structured
 * scenery-only H3 shot, returns `''` so empty scenery shots are not falsely populated.
 */
export function extractActivePromptCharacterText(promptText: string): string {
  const trimmed = promptText.trim();
  if (!trimmed) return '';
  const withoutRefHeader = trimmed.replace(
    /^\[reference generation\][^\r\n]*(?:\r?\n|$)/gim,
    '',
  );
  const withoutRefRelation = withoutRefHeader.replace(/^参考关系[:：][^\r\n]*(?:\r?\n|$)/gm, '');
  const body = withoutRefRelation
    .replace(/\bAt\s+\d+:\d+(?:\.\d+)?\s*,\s*[^。\n]{1,240}?处于/gi, '处于')
    .trim();
  if (!body) return '';

  const actors: string[] = [];
  const pushActor = (raw: string | undefined): void => {
    const clean = (raw ?? '').trim();
    if (!clean || STRUCTURAL_LABEL_RE.test(clean) || /^Shot\s+\d+$/i.test(clean) || /^Subject\s+\d+$/i.test(clean)) {
      return;
    }
    if (!actors.includes(clean)) actors.push(clean);
  };

  for (const m of body.matchAll(/\[([^\]\n]{1,32})\]\s*[:：]/g)) {
    pushActor(m[1]);
  }
  const structuredActorRe =
    /(?:^|[；;。\n]|身体表演[:：]\s*呼吸|可观察面部表演[:：]|视线[:：]|台词[:：]|镜头结束状态)\s*(?:\[([^\]\n:：]{1,32})\]|([^\s；;。,:：\[\]（）()<>]{2,16}))\s*(?:[（(][^）)\n]{1,40}[）)])?\s*[:：]/g;
  for (const m of body.matchAll(structuredActorRe)) {
    pushActor(m[1] ?? m[2]);
  }

  if (actors.length > 0) {
    return actors.join('\n');
  }
  if (/\[Shot\s+\d+\]/i.test(promptText) && /(?:可观察面部表演|镜头结束状态|身体表演)[:：]/.test(body)) {
    return '';
  }
  return body;
}

/**
 * Returns `true` when an asset name matches a generated/cropped character turnaround artifact
 * (`· sheet`, `· closeup`, `· front`, `· side`, `· back`, with optional `(Nano精修)` suffix).
 */
export function isCharacterSheetArtifactName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length > 0 && CHARACTER_SHEET_ARTIFACT_NAME_RE.test(trimmed);
}

/**
 * Resolves the script scene matching a Portfolio scene division without letting a document title
 * block (`sceneNumber === null`) shadow the real numbered scene heading (`sceneNumber === N`).
 */
export function findMatchingScriptScene<
  T extends { readonly sceneId?: string | null; readonly sceneNumber?: number | null },
>(parsed: readonly T[], sceneId: string, targetOrdinal: number | null): T | undefined {
  return (
    parsed.find(
      (item) =>
        item.sceneId === sceneId &&
        (targetOrdinal === null || item.sceneNumber === targetOrdinal),
    ) ??
    (targetOrdinal !== null
      ? parsed.find((item) => item.sceneNumber === targetOrdinal)
      : undefined) ??
    parsed.find((item) => item.sceneId === sceneId)
  );
}
