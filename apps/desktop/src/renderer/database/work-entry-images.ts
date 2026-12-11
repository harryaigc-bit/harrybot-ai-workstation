import { useCallback, useEffect, useState } from 'react';
import type { WorkEntryDto } from '@hairuibo/ipc-contracts';
import type { DuplicateChoice, DuplicateQuestion } from '../characters/use-state-assets';
export interface WorkEntryImageItem {
  readonly referenceId: string;
  readonly assetId: string;
  readonly role: string;
  readonly name: string;
  readonly assetDescription: string | null;
  readonly versionId: string | null;
  readonly mimeType: string | null;
  readonly rawContext: string | null;
  readonly stage: string | null;
  readonly scenes: readonly number[];
  readonly note: string | null;
  readonly displayStateLabel: string;
}
const WORK_ENTRY_ASSETS_EVENT = 'hairuibo:work-entry-assets-changed';
const VISUAL_LIBRARIES = new Set(['SCENE', 'PROP', 'COSTUME', 'SOUND']);
const GENERIC_ASSET_SUFFIX_RE =
  /(?:\s*·\s*(?:场景设定参考图|场景设定图|道具设定参考图|道具设定图|服装造型设计图|服装设定图|作品库参考图|设定参考图|参考图|主图))+$/gi;
export function isVisualWorkLibrary(libraryKey: string): boolean {
  return VISUAL_LIBRARIES.has(libraryKey);
}
export function emitWorkEntryAssetsChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(WORK_ENTRY_ASSETS_EVENT));
  }
}
export function parseSceneNumberList(input: string): number[] {
  const matches = input.match(/\d+/g);
  if (!matches) return [];
  return [
    ...new Set(
      matches
        .map((token) => Number(token))
        .filter((num) => Number.isInteger(num) && num > 0),
    ),
  ].sort((a, b) => a - b);
}
export function formatWorkEntryScenes(scenes: readonly number[]): string {
  if (scenes.length === 0) return '';
  return `第 ${scenes.join('、')} 场`;
}
export function parseWorkEntryImageContext(raw: string | null | undefined): {
  readonly stage: string | null;
  readonly scenes: number[];
  readonly note: string | null;
} {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { stage: null, scenes: [], note: null };
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        const stage =
          typeof record['stage'] === 'string' && record['stage'].trim()
            ? record['stage'].trim()
            : null;
        let note: string | null = null;
        for (const key of ['note', 'description', 'summary'] as const) {
          const val = record[key];
          if (typeof val === 'string' && val.trim()) {
            note = val.trim();
            break;
          }
        }
        const scenes = Array.isArray(record['scenes'])
          ? [
              ...new Set(
                record['scenes']
                  .map((n) => (typeof n === 'number' ? n : Number(n)))
                  .filter((n) => Number.isInteger(n) && n > 0),
              ),
            ].sort((a, b) => a - b)
          : [];
        return { stage, scenes, note };
      }
    } catch {
      /* Fall back to raw label. */
    }
  }
  return { stage: trimmed, scenes: [], note: null };
}
function parseRawContextRecord(raw: string | null | undefined): Record<string, unknown> | undefined {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { ...(parsed as Record<string, unknown>) };
      }
    } catch {
      /* Ignore invalid JSON and treat as stage label. */
    }
  }
  return { stage: trimmed };
}
export function serializeWorkEntryImageContext(
  patch: {
    readonly stage: string;
    readonly scenes: readonly number[];
    readonly note: string;
  },
  rawContext?: string | null,
): Record<string, unknown> | undefined {
  const base = parseRawContextRecord(rawContext) ?? {};
  const next: Record<string, unknown> = { ...base };
  const stage = patch.stage.trim();
  const note = patch.note.trim();
  const scenes = [...new Set(patch.scenes.filter((n) => Number.isInteger(n) && n > 0))].sort(
    (a, b) => a - b,
  );
  if (stage) next['stage'] = stage;
  else delete next['stage'];
  if (scenes.length > 0) next['scenes'] = scenes;
  else delete next['scenes'];
  if (note) next['note'] = note;
  else delete next['note'];
  return Object.keys(next).length > 0 ? next : undefined;
}
export function deriveDisplayStateLabel(
  assetName: string,
  role: string,
  stage: string | null,
  entryName?: string,
): string {
  if (stage?.trim()) return stage.trim();
  let cleaned = assetName
    .trim()
    .replace(/\.(png|jpe?g|webp|gif|bmp|tiff?|svg|avif)$/i, '')
    .replace(GENERIC_ASSET_SUFFIX_RE, '')
    .trim();
  const base = (entryName ?? '').trim();
  if (cleaned && base) {
    if (cleaned.toLowerCase() === base.toLowerCase()) {
      cleaned = '';
    } else {
      for (const sep of ['·', '-', '_', ':', '：', '/', ' ']) {
        const prefix = `${base}${sep}`;
        if (cleaned.toLowerCase().startsWith(prefix.toLowerCase())) {
          cleaned = cleaned.slice(prefix.length).replace(/^[\s·\-_:：/]+/, '').trim();
          break;
        }
      }
    }
  }
  if (cleaned && !['默认', '主图', '默认主图', '状态图'].includes(cleaned)) {
    return cleaned;
  }
  if (role === 'COVER') return '默认主图';
  return assetName.trim() || '状态图';
}
const SKIP_FIELD_KEYS = new Set([
  'syncedGlobalEntryId',
  'syncedGlobalRecordId',
  'syncedGlobalAt',
]);
export function composeWorkEntryImagePrompt(entry: WorkEntryDto, workTitle: string): string {
  const details: string[] = [];
  if (entry.description?.trim()) details.push(`简介：${entry.description.trim()}`);
  for (const [key, value] of Object.entries(entry.fields)) {
    if (SKIP_FIELD_KEYS.has(key) || !value.trim()) continue;
    details.push(`${key}: ${value.trim()}`);
  }
  const detailText = details.length > 0 ? details.join('；') : '（请结合剧本上下文补全材质与视觉细节）';
  if (entry.libraryKey === 'SOUND') {
    return (
      `请整理作品《${workTitle}》的声音库条目「${entry.name}」（workEntryId=${entry.id}，类型=SOUND）：` +
      `1) 先用 agent_context 与 get_creative_work 查看本作品时代背景、视听基调及该声音出现的场次描写；` +
      `2) 结合当前设定（${detailText}）通过 save_creative_work 完善声音条目的音色特征、环境声学与情绪作用描述；` +
      `3) 如需为关联角色生成试音与声纹频谱图，请引导使用「角色库 → 角色资产 → 音色卡片」生成试音并自动同步到声音库。`
    );
  }
  if (entry.libraryKey === 'COSTUME') {
    return (
      `请为作品《${workTitle}》的服装条目「${entry.name}」（workEntryId=${entry.id}，类型=COSTUME）补全设计规格并同步对应角色造型：` +
      `1) 先用 agent_context 与 get_creative_work 查看本作品画风、时代背景与该服装出现的场次描写；` +
      `2) 结合当前条目设定（${detailText}）通过 save_creative_work 完善剪裁、面料材质、纹饰与配色说明；` +
      `3) 若该服装对应本作品具体角色形象状态，请更新对应角色状态并在该 stateId 上调用 generate_three_view 生成四视图造型资产。`
    );
  }
  const kindLabel = entry.libraryKey === 'SCENE' ? '场景设定参考图' : '道具多角度设定图';
  const styleRule =
    entry.libraryKey === 'SCENE'
      ? '请生成电影感宽幅环境概念设计图（建议 16:9，空间结构清晰、光影气氛准确、无人脸抢镜）。'
      : '请生成干净纯色/中性棚拍背景下该道具的高清多角度设定图（正面与细节特写，突出材质质感、比例结构与磨损细节，不加多余文字水印）。';
  return (
    `请为作品《${workTitle}》的数据库条目「${entry.name}」（workEntryId=${entry.id}，类型=${entry.libraryKey}）生成并入库「${kindLabel}」。` +
    `1) 先用 agent_context 与 get_creative_work 查看本作品画风、时代背景与该条目出现的场次描写；` +
    `2) 若条目文字设定尚不完整，可先用 save_creative_work 补全结构化视觉描述（${detailText}）；` +
    `3) 调用 generate_work_reference（传入 projectId、workId 与 workEntryId="${entry.id}"）按以下视觉要求生成并自动绑定为该条目的参考主图：${styleRule}`
  );
}
interface WorkEntryRefRecord {
  readonly referenceId: string;
  readonly assetId: string;
  readonly role: string;
  readonly context: string | null;
}
function readWorkEntryRefs(
  references: readonly {
    readonly referenceId: string;
    readonly role: string;
    readonly assetId?: unknown;
    readonly context?: unknown;
  }[],
): readonly WorkEntryRefRecord[] {
  return references.flatMap((ref) =>
    typeof ref.assetId === 'string' && ref.assetId.trim() !== ''
      ? [
          {
            referenceId: ref.referenceId,
            assetId: ref.assetId,
            role: ref.role,
            context: typeof ref.context === 'string' ? ref.context : null,
          },
        ]
      : [],
  );
}
export function useWorkEntryImages(
  projectId: string | null,
  entryIds: readonly string[],
  entryNamesById?: Readonly<Record<string, string>>,
): {
  readonly imagesByEntry: Readonly<Record<string, readonly WorkEntryImageItem[]>>;
  readonly reload: () => Promise<void>;
} {
  const [imagesByEntry, setImagesByEntry] = useState<Record<string, readonly WorkEntryImageItem[]>>({});
  const entryKey = entryIds.join('|');
  const namesKey = entryNamesById
    ? entryIds.map((id) => entryNamesById[id] ?? '').join('|')
    : '';
  const reload = useCallback(async (): Promise<void> => {
    const api = window.hairuiboAPI;
    if (
      !projectId ||
      entryIds.length === 0 ||
      typeof api?.listAssetReferences !== 'function' ||
      typeof api?.getAsset !== 'function'
    ) {
      setImagesByEntry({});
      return;
    }
    const refsByEntry = await Promise.all(
      entryIds.map(async (entryId) => {
        try {
          const result = await api.listAssetReferences({
            projectId,
            targetType: 'WORK_ENTRY',
            targetId: entryId,
          });
          return [entryId, readWorkEntryRefs(result.references)] as const;
        } catch {
          return [entryId, [] as readonly WorkEntryRefRecord[]] as const;
        }
      }),
    );
    const uniqueAssetIds = [
      ...new Set(refsByEntry.flatMap(([, refs]) => refs.map((ref) => ref.assetId))),
    ];
    const assetDetails = new Map<
      string,
      {
        name: string;
        description: string | null;
        versionId: string | null;
        mimeType: string | null;
      }
    >();
    await Promise.all(
      uniqueAssetIds.map(async (assetId) => {
        try {
          const asset = await api.getAsset({ projectId, assetId });
          if (asset.lifecycleState === 'ACTIVE' && asset.deletedAt === null && asset.type === 'IMAGE') {
            assetDetails.set(assetId, {
              name: asset.name,
              description: asset.description ?? null,
              versionId: asset.currentVersionId,
              mimeType: asset.mimeType,
            });
          }
        } catch {
          /* Ignore missing or inaccessible asset rows. */
        }
      }),
    );
    const nextMap: Record<string, readonly WorkEntryImageItem[]> = {};
    for (const [entryId, refs] of refsByEntry) {
      const sorted = refs
        .filter((ref) => assetDetails.has(ref.assetId))
        .slice()
        .sort((a, b) => {
          if (a.role === 'COVER' && b.role !== 'COVER') return -1;
          if (b.role === 'COVER' && a.role !== 'COVER') return 1;
          return 0;
        });
      const seenAssets = new Set<string>();
      const items: WorkEntryImageItem[] = [];
      for (const ref of sorted) {
        if (seenAssets.has(ref.assetId)) continue;
        seenAssets.add(ref.assetId);
        const detail = assetDetails.get(ref.assetId)!;
        const parsedCtx = parseWorkEntryImageContext(ref.context);
        const displayStateLabel = deriveDisplayStateLabel(
          detail.name,
          ref.role,
          parsedCtx.stage,
          entryNamesById?.[entryId],
        );
        items.push({
          referenceId: ref.referenceId,
          assetId: ref.assetId,
          role: ref.role,
          name: detail.name,
          assetDescription: detail.description,
          versionId: detail.versionId,
          mimeType: detail.mimeType,
          rawContext: ref.context,
          stage: parsedCtx.stage,
          scenes: parsedCtx.scenes,
          note: parsedCtx.note,
          displayStateLabel,
        });
      }
      nextMap[entryId] = items;
    }
    setImagesByEntry(nextMap);
  }, [projectId, entryKey, namesKey]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    const refresh = (): void => void reload();
    const unsubAgent = window.hairuiboAgent?.onAssetsChanged?.(refresh);
    window.addEventListener(WORK_ENTRY_ASSETS_EVENT, refresh);
    return () => {
      unsubAgent?.();
      window.removeEventListener(WORK_ENTRY_ASSETS_EVENT, refresh);
    };
  }, [reload]);
  return { imagesByEntry, reload };
}
export interface WorkEntryAudioItem {
  readonly referenceId: string;
  readonly assetId: string;
  readonly role: string;
  readonly name: string;
  readonly description: string | null;
  readonly versionId: string | null;
  readonly mimeType: string | null;
  readonly note: string | null;
}
export function useWorkEntryAudio(
  projectId: string | null,
  entryId: string | null,
): {
  readonly audioItems: readonly WorkEntryAudioItem[];
  readonly reload: () => Promise<void>;
} {
  const [audioItems, setAudioItems] = useState<readonly WorkEntryAudioItem[]>([]);
  const reload = useCallback(async (): Promise<void> => {
    const api = window.hairuiboAPI;
    if (
      !projectId ||
      !entryId ||
      typeof api?.listAssetReferences !== 'function' ||
      typeof api?.getAsset !== 'function'
    ) {
      setAudioItems([]);
      return;
    }
    try {
      const refs = readWorkEntryRefs(
        (await api.listAssetReferences({ projectId, targetType: 'WORK_ENTRY', targetId: entryId }))
          .references,
      );
      const uniqueIds = [...new Set(refs.map((ref) => ref.assetId))];
      const detailById = new Map<
        string,
        { name: string; description: string | null; versionId: string | null; mimeType: string | null }
      >();
      await Promise.all(
        uniqueIds.map(async (assetId) => {
          try {
            const asset = await api.getAsset({ projectId, assetId });
            if (asset.lifecycleState === 'ACTIVE' && asset.deletedAt === null && asset.type === 'AUDIO') {
              detailById.set(assetId, {
                name: asset.name,
                description: asset.description ?? null,
                versionId: asset.currentVersionId,
                mimeType: asset.mimeType,
              });
            }
          } catch {
            /* Ignore missing audio asset. */
          }
        }),
      );
      const next: WorkEntryAudioItem[] = [];
      for (const ref of refs) {
        const detail = detailById.get(ref.assetId);
        if (!detail) continue;
        const parsedCtx = parseWorkEntryImageContext(ref.context);
        next.push({
          referenceId: ref.referenceId,
          assetId: ref.assetId,
          role: ref.role,
          name: detail.name,
          description: detail.description,
          versionId: detail.versionId,
          mimeType: detail.mimeType,
          note: parsedCtx.note,
        });
      }
      setAudioItems(next);
    } catch {
      setAudioItems([]);
    }
  }, [projectId, entryId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    const refresh = (): void => void reload();
    const unsubAgent = window.hairuiboAgent?.onAssetsChanged?.(refresh);
    window.addEventListener(WORK_ENTRY_ASSETS_EVENT, refresh);
    return () => {
      unsubAgent?.();
      window.removeEventListener(WORK_ENTRY_ASSETS_EVENT, refresh);
    };
  }, [reload]);
  return { audioItems, reload };
}
export async function importAndAttachWorkEntryAudio(
  projectId: string,
  entryId: string,
  decide: (question: DuplicateQuestion) => Promise<DuplicateChoice | null>,
): Promise<{ imported: boolean; assetId?: string }> {
  const api = window.hairuiboAPI;
  let result = await api.importAsset({ projectId });
  if (result.status === 'DUPLICATE_DECISION_REQUIRED') {
    const choice = await decide({
      originalName: result.originalName,
      existingAssetName: result.duplicateInfo.existingAssetName,
    });
    if (choice === null) return { imported: false };
    result = await api.importAsset({
      projectId,
      stagingId: result.stagingId,
      duplicateDecision: choice,
    });
  }
  if (result.status !== 'IMPORTED' && result.status !== 'SKIPPED_DUPLICATE') {
    return { imported: false };
  }
  await attachExistingAssetToWorkEntry(projectId, entryId, result.assetId, 'REFERENCE');
  return { imported: true, assetId: result.assetId };
}
export async function attachExistingAssetToWorkEntry(
  projectId: string,
  entryId: string,
  assetId: string,
  role: 'COVER' | 'REFERENCE' = 'COVER',
  explicitContext?: Record<string, unknown>,
): Promise<void> {
  const api = window.hairuiboAPI;
  const existing = readWorkEntryRefs(
    (
      await api.listAssetReferences({
        projectId,
        targetType: 'WORK_ENTRY',
        targetId: entryId,
      })
    ).references,
  );
  let fallbackTargetCtx: Record<string, unknown> | undefined;
  for (const ref of existing) {
    if (ref.assetId === assetId && !fallbackTargetCtx) {
      fallbackTargetCtx = parseRawContextRecord(ref.context);
    }
  }
  if (role === 'COVER') {
    for (const ref of existing) {
      if (ref.role === 'COVER' && ref.assetId !== assetId) {
        const preservedCoverCtx = parseRawContextRecord(ref.context);
        await api.detachAssetReference({ projectId, referenceId: ref.referenceId });
        if (!existing.some((item) => item.assetId === ref.assetId && item.role === 'REFERENCE')) {
          await api.attachAssetReference({
            projectId,
            assetId: ref.assetId,
            domainType: 'DATABASE',
            targetType: 'WORK_ENTRY',
            targetId: entryId,
            role: 'REFERENCE',
            ...(preservedCoverCtx ? { context: preservedCoverCtx } : {}),
          });
        }
      }
    }
  }
  const alreadyHasRole = existing.some(
    (ref) => ref.assetId === assetId && ref.role === role,
  );
  if (!alreadyHasRole) {
    const targetCtx = explicitContext ?? fallbackTargetCtx;
    await api.attachAssetReference({
      projectId,
      assetId,
      domainType: 'DATABASE',
      targetType: 'WORK_ENTRY',
      targetId: entryId,
      role,
      ...(targetCtx ? { context: targetCtx } : {}),
    });
  }
  emitWorkEntryAssetsChanged();
}
export async function setWorkEntryCoverImage(
  projectId: string,
  entryId: string,
  assetId: string,
): Promise<void> {
  const api = window.hairuiboAPI;
  const existing = readWorkEntryRefs(
    (
      await api.listAssetReferences({
        projectId,
        targetType: 'WORK_ENTRY',
        targetId: entryId,
      })
    ).references,
  );
  let preservedContext: Record<string, unknown> | undefined;
  for (const ref of existing) {
    if (ref.assetId === assetId) {
      preservedContext ??= parseRawContextRecord(ref.context);
      if (ref.role !== 'COVER') {
        await api.detachAssetReference({ projectId, referenceId: ref.referenceId });
      }
    }
  }
  await attachExistingAssetToWorkEntry(projectId, entryId, assetId, 'COVER', preservedContext);
}
export async function updateWorkEntryImageState(
  projectId: string,
  entryId: string,
  image: Pick<
    WorkEntryImageItem,
    'referenceId' | 'assetId' | 'role' | 'rawContext' | 'assetDescription'
  >,
  patch: {
    readonly stage: string;
    readonly scenes: readonly number[];
    readonly note: string;
  },
): Promise<void> {
  const api = window.hairuiboAPI;
  const nextContext = serializeWorkEntryImageContext(patch, image.rawContext);
  await api.detachAssetReference({ projectId, referenceId: image.referenceId });
  await api.attachAssetReference({
    projectId,
    assetId: image.assetId,
    domainType: 'DATABASE',
    targetType: 'WORK_ENTRY',
    targetId: entryId,
    role: image.role || 'REFERENCE',
    ...(nextContext ? { context: nextContext } : {}),
  });
  const trimmedNote = patch.note.trim();
  if (
    typeof api.updateAsset === 'function' &&
    trimmedNote !== (image.assetDescription ?? '').trim()
  ) {
    try {
      await api.updateAsset({
        projectId,
        assetId: image.assetId,
        description: trimmedNote,
      });
    } catch {
      /* Best-effort sync of underlying asset description. */
    }
  }
  emitWorkEntryAssetsChanged();
}
export async function detachWorkEntryImage(projectId: string, referenceId: string): Promise<void> {
  await window.hairuiboAPI.detachAssetReference({ projectId, referenceId });
  emitWorkEntryAssetsChanged();
}
export async function importAndAttachWorkEntryImage(
  projectId: string,
  entryId: string,
  decide: (question: DuplicateQuestion) => Promise<DuplicateChoice | null>,
  role: 'COVER' | 'REFERENCE' = 'COVER',
): Promise<{ imported: boolean; assetId?: string }> {
  const api = window.hairuiboAPI;
  let result = await api.importAsset({ projectId, accept: 'IMAGE' });
  if (result.status === 'DUPLICATE_DECISION_REQUIRED') {
    const choice = await decide({
      originalName: result.originalName,
      existingAssetName: result.duplicateInfo.existingAssetName,
    });
    if (choice === null) return { imported: false };
    result = await api.importAsset({
      projectId,
      stagingId: result.stagingId,
      duplicateDecision: choice,
    });
  }
  if (result.status !== 'IMPORTED' && result.status !== 'SKIPPED_DUPLICATE') {
    return { imported: false };
  }
  await attachExistingAssetToWorkEntry(projectId, entryId, result.assetId, role);
  return { imported: true, assetId: result.assetId };
}
