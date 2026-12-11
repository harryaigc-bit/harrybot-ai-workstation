import { useEffect, useMemo, useState } from 'react';
import { portfolioSegmentAssetIds } from '@hairuibo/portfolio-domain';
import { readWorkPackPart } from '../../shared/work-pack';
import type {
  PortfolioAssetCategoryKind,
  PortfolioAssetMeta,
  PortfolioMatchedMaterialEntry,
  PortfolioMaterialVariantOption,
} from '@hairuibo/ipc-contracts';
import type { DuplicateChoice, DuplicateQuestion } from '../characters/use-state-assets';
import { dispatchAssistantPrompt } from '../characters/wardrobe-prompts';
import { composeWorkEntryImagePrompt, importAndAttachWorkEntryImage } from '../database/work-entry-images';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { DuplicateDialog } from '../writing-desk/tabs/AssetsTab';
import { usePortfolioMedia } from './portfolio-media';
import { PortfolioModal } from './portfolio-modal';
import { selectedPortfolioScope } from './portfolio-ui-state';
import type { PortfolioViewProps } from './portfolio-view-props';
import { portfolioDisabled } from './portfolio-view-props';
type PickerTab = 'ALL' | 'RECOMMENDED' | 'TURNAROUND' | 'SCENE' | 'PROP_COSTUME' | 'OTHER' | 'SELECTED';
const KIND_LABELS: Readonly<Record<PortfolioAssetCategoryKind, string>> = {
  CHARACTER: '四视图',
  SCENE: '场景',
  PROP: '道具',
  COSTUME: '服装',
  OTHER: '素材',
};
const MATCHED_KIND_LABELS: Readonly<Record<PortfolioMatchedMaterialEntry['kind'], string>> = {
  SCENE: '场景',
  PROP: '道具',
  COSTUME: '服装',
};
function isTurnaroundMeta(meta: PortfolioAssetMeta | undefined): boolean {
  return Boolean(meta?.isTurnaround || meta?.roleLabel === '四视图' || meta?.roleLabel === '三视图');
}
function isHiddenNonTurnaroundChar(meta: PortfolioAssetMeta | undefined): boolean {
  return meta?.kind === 'CHARACTER' && !isTurnaroundMeta(meta);
}
function materialKindBadge(meta: PortfolioAssetMeta | undefined): string {
  if (!meta) return KIND_LABELS.OTHER;
  if (isTurnaroundMeta(meta)) return '四视图';
  if (meta.kind === 'CHARACTER') return meta.roleLabel || '四视图';
  return KIND_LABELS[meta.kind];
}
function formatSceneNumbers(scenes: readonly number[] | undefined): string | null {
  if (!scenes || scenes.length === 0) return null;
  return `第${scenes.join('、')}场`;
}
function assetMetaSubtitle(meta: PortfolioAssetMeta | undefined): string | null {
  if (!meta) return null;
  const skipRole =
    meta.kind === 'CHARACTER' &&
    (isTurnaroundMeta(meta) || meta.roleLabel === '四视图' || meta.roleLabel === '三视图');
  const sceneText = formatSceneNumbers(meta.sceneNumbers);
  const parts = [
    meta.ownerName,
    meta.stateName,
    sceneText,
    skipRole ? null : meta.roleLabel,
  ].filter((item): item is string => typeof item === 'string' && item.trim() !== '');
  return parts.length > 0 ? parts.join(' · ') : null;
}
function PickerThumb({
  store,
  id,
  label,
  type,
}: Pick<PortfolioViewProps, 'store'> & { id: string; label: string; type: string }): React.ReactElement {
  const media = usePortfolioMedia(store, type === 'IMAGE' ? id : undefined);
  return (
    <div className="pf-picker-thumb">
      {media.value?.mimeType.startsWith('image/') ? (
        <img src={media.value.url} alt={label} />
      ) : (
        <span>{type === 'VIDEO' ? '视频' : type === 'AUDIO' ? '音频' : '图片'}</span>
      )}
    </div>
  );
}
interface SiblingStateOption {
  readonly assetId: string;
  readonly label: string;
  readonly role?: string;
  readonly scenes?: readonly number[];
  readonly note?: string;
  readonly recommended?: boolean;
}
function PortfolioAssetPreviewModal({
  state,
  store,
  assetId,
  ids,
  siblings,
  onSelectPreview,
  onSelectStateAsset,
  onToggleSegmentAsset,
  onClose,
}: PortfolioViewProps & {
  assetId: string;
  ids: readonly string[];
  siblings: readonly SiblingStateOption[];
  onSelectPreview(nextId: string): void;
  onSelectStateAsset(siblingIds: readonly string[], nextId: string): void;
  onToggleSegmentAsset(targetId: string): void;
  onClose(): void;
}): React.ReactElement {
  const asset = state.sources?.assets.find((item) => item.id === assetId);
  const meta = state.sources?.assetMeta?.[assetId];
  const media = usePortfolioMedia(store, asset?.type === 'IMAGE' ? assetId : undefined);
  const inSegment = ids.includes(assetId);
  const sceneTag = formatSceneNumbers(meta?.sceneNumbers);
  const siblingIds = siblings.map((s) => s.assetId);
  return (
    <PortfolioModal wide title={asset?.label ?? '素材详情预览'} onClose={onClose}>
      <div className="pf-asset-preview-dialog" data-od-id="pf-asset-preview-modal">
        <div className="pf-asset-preview-stage">
          {media.value?.mimeType.startsWith('image/') ? (
            <img src={media.value.url} alt={asset?.label ?? '素材预览'} />
          ) : (
            <span className="muted">
              {asset?.type === 'VIDEO' ? '视频素材' : asset?.type === 'AUDIO' ? '音频素材' : '正在加载或暂无图片预览'}
            </span>
          )}
        </div>
        <div className="pf-asset-preview-info">
          <div className="pf-asset-preview-badges">
            <span className={`tag pf-material-kind is-${(meta?.kind ?? 'OTHER').toLowerCase()}`}>
              {materialKindBadge(meta)}
            </span>
            {meta?.stateName && <span className="tag ok">{meta.stateName}</span>}
            {sceneTag && <span className="tag">{sceneTag}</span>}
          </div>
          <strong className="pf-asset-preview-title">{asset?.label ?? assetId}</strong>
          {meta?.ownerName && (
            <span className="muted" style={{ fontSize: 12 }}>
              所属：{meta.ownerName}
              {meta.roleLabel ? ` · ${meta.roleLabel}` : ''}
            </span>
          )}
          {meta?.stateNote && <p className="pf-asset-preview-note">{meta.stateNote}</p>}
          {siblings.length > 1 && (
            <div className="pf-preview-variants">
              <span className="pf-preview-variants-title">全部状态版本（点击切换本段使用状态）</span>
              <div className="pf-preview-variants-list">
                {siblings.map((item) => {
                  const viewing = item.assetId === assetId;
                  const activeInSeg = ids.includes(item.assetId);
                  const sTag = formatSceneNumbers(item.scenes);
                  return (
                    <div
                      key={item.assetId}
                      className={`pf-preview-variant-row${viewing ? ' is-viewing' : ''}${activeInSeg ? ' is-selected' : ''}`}
                    >
                      <button
                        type="button"
                        className="pf-preview-variant-pick"
                        onClick={() => onSelectPreview(item.assetId)}
                      >
                        <span>{item.label}</span>
                        {sTag && <small>{sTag}</small>}
                      </button>
                      <button
                        type="button"
                        className={`btn sm ${activeInSeg ? 'btn-secondary' : 'btn-primary'}`}
                        data-od-id={`pf-preview-use-${item.assetId}`}
                        disabled={portfolioDisabled(state) || activeInSeg}
                        onClick={() => onSelectStateAsset(siblingIds, item.assetId)}
                      >
                        {activeInSeg ? '当前已用' : '使用此状态'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <div className="pf-asset-preview-actions">
            {siblings.length <= 1 && (
              <button
                type="button"
                className={`btn sm ${inSegment ? 'btn-secondary' : 'btn-primary'}`}
                disabled={portfolioDisabled(state)}
                onClick={() => onToggleSegmentAsset(assetId)}
              >
                {inSegment ? '从本段移除' : '加入本段'}
              </button>
            )}
            <button type="button" className="btn btn-secondary sm" onClick={onClose}>
              关闭
            </button>
          </div>
        </div>
      </div>
    </PortfolioModal>
  );
}
function MaterialCard({
  state,
  store,
  id,
  hasSiblingStates,
  onPreview,
  onRemove,
}: PortfolioViewProps & {
  id: string;
  hasSiblingStates: boolean;
  onPreview(): void;
  onRemove(): void;
}): React.ReactElement {
  const asset = state.sources?.assets.find((item) => item.id === id);
  const meta = state.sources?.assetMeta?.[id];
  const subtitle = assetMetaSubtitle(meta);
  const media = usePortfolioMedia(store, asset?.type === 'IMAGE' ? id : undefined);
  return (
    <article className="pf-material-card">
      <button
        type="button"
        className="pf-material-preview"
        data-od-id={`pf-material-preview-${id}`}
        aria-label={`查看素材 ${asset?.label ?? id}`}
        onClick={onPreview}
      >
        {media.value?.mimeType.startsWith('image/') ? (
          <img src={media.value.url} alt={asset?.label ?? '素材'} />
        ) : (
          <span>
            {asset?.type === 'VIDEO' ? '视频' : asset?.type === 'AUDIO' ? '音频' : '素材'}
          </span>
        )}
      </button>
      <div className="pf-material-card-meta">
        {meta && (
          <span className={`tag pf-material-kind is-${meta.kind.toLowerCase()}`}>
            {materialKindBadge(meta)}
          </span>
        )}
        <strong title={asset?.label ?? '素材已移除'}>{asset?.label ?? '素材已移除'}</strong>
        {subtitle && (
          <small className="pf-material-sub" title={subtitle}>
            {subtitle}
          </small>
        )}
      </div>
      <div className="pf-material-card-actions">
        {hasSiblingStates && (
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id={`pf-switch-state-${id}`}
            disabled={portfolioDisabled(state)}
            onClick={onPreview}
          >
            切换状态
          </button>
        )}
        <button
          type="button"
          disabled={portfolioDisabled(state)}
          aria-label={`移除素材 ${asset?.label ?? id}`}
          onClick={onRemove}
        >
          移除
        </button>
      </div>
    </article>
  );
}
export function PortfolioSegmentAssets({ state, store }: PortfolioViewProps): React.ReactElement {
  const feedback = useOptionalFeedback();
  const toast = (message: string): void => {
    feedback?.toast(message);
  };
  const scope = selectedPortfolioScope(state),
    business = state.production?.state;
  const projectId = state.project?.projectId ?? null;
  const ids = business && scope ? portfolioSegmentAssetIds(business, scope.segmentId) : [];
  const [editing, setEditing] = useState<string[] | null>(null);
  const [previewAssetId, setPreviewAssetId] = useState<string | null>(null);
  const [pickerTab, setPickerTab] = useState<PickerTab>('ALL');
  const [pickerQuery, setPickerQuery] = useState('');
  const [duplicate, setDuplicate] = useState<{
    readonly question: DuplicateQuestion;
    readonly answer: (choice: DuplicateChoice | null) => void;
  } | null>(null);
  const save = async (assetIds: string[]): Promise<void> => {
    if (scope && (await store.mutate({ action: 'set-segment-assets', ...scope, assetIds })))
      setEditing(null);
  };
  const matched = state.segmentView?.matchedMaterials;
  const matchedEntries = useMemo<readonly PortfolioMatchedMaterialEntry[]>(() => {
    if (!matched) return [];
    return [...matched.scenes, ...matched.props, ...matched.costumes];
  }, [matched]);
  const assetsList = state.sources?.assets ?? [];
  const assetMetaMap = state.sources?.assetMeta ?? {};
  const [seriesSharedAssetIds, setSeriesSharedAssetIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const currentWork = business?.works.find((w) => w.id === scope?.workId);
  const currentWorkTitle = state.sources?.works.find((w) => w.id === scope?.workId)?.title ?? '';
  useEffect(() => {
    const api = window.hairuiboAPI?.seriesBible;
    const part = currentWorkTitle ? readWorkPackPart(currentWorkTitle) : null;
    if (!projectId || !part || !currentWork || !api?.GET) {
      setSeriesSharedAssetIds(new Set());
      return;
    }
    let cancelled = false;
    void api
      .GET({ projectId, platform: currentWork.kind, seriesName: part.name })
      .then((res) => {
        if (!cancelled) setSeriesSharedAssetIds(new Set(res.record.sharedAssetIds));
      })
      .catch(() => {
        if (!cancelled) setSeriesSharedAssetIds(new Set());
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, currentWorkTitle, currentWork]);
  const siblingsByEntryId = useMemo(() => {
    const map = new Map<string, SiblingStateOption[]>();
    for (const entry of matchedEntries) {
      if (entry.source === 'WORK_ENTRY' && entry.variants && entry.variants.length > 0) {
        map.set(
          entry.id,
          entry.variants.map((v) => ({
            assetId: v.assetId,
            label: v.label,
            role: v.role,
            ...(v.scenes ? { scenes: v.scenes } : {}),
            ...(v.note ? { note: v.note } : {}),
            ...(v.recommended ? { recommended: v.recommended } : {}),
          })),
        );
      }
    }
    for (const asset of assetsList) {
      const meta = assetMetaMap[asset.id];
      if (!meta?.entryId) continue;
      const existing = map.get(meta.entryId) ?? [];
      if (existing.some((item) => item.assetId === asset.id)) continue;
      existing.push({
        assetId: asset.id,
        label: meta.stateName || asset.label,
        ...(meta.sceneNumbers ? { scenes: meta.sceneNumbers } : {}),
        ...(meta.stateNote ? { note: meta.stateNote } : {}),
      });
      map.set(meta.entryId, existing);
    }
    return map;
  }, [assetsList, assetMetaMap, matchedEntries]);
  const legacyCropCount = ids.filter((id) => isHiddenNonTurnaroundChar(assetMetaMap[id])).length;
  const categoryOfAsset = (assetId: string): PortfolioAssetCategoryKind =>
    assetMetaMap[assetId]?.kind ?? 'OTHER';
  const recommendedAssetIds = useMemo(() => {
    const out = new Set<string>();
    for (const c of state.segmentView?.characters ?? []) {
      for (const id of c.binding.selectedAssetIds) {
        if (!isHiddenNonTurnaroundChar(assetMetaMap[id])) out.add(id);
      }
    }
    for (const entry of matchedEntries) {
      for (const id of entry.assetIds) out.add(id);
    }
    for (const id of seriesSharedAssetIds) out.add(id);
    return out;
  }, [state.segmentView?.characters, matchedEntries, assetMetaMap, seriesSharedAssetIds]);
  const tabCounts = useMemo(() => {
    let allCount = 0;
    let rec = 0;
    let turnaroundCount = 0;
    let sceneCount = 0;
    let propCostumeCount = 0;
    let otherCount = 0;
    for (const asset of assetsList) {
      const meta = assetMetaMap[asset.id];
      if (isHiddenNonTurnaroundChar(meta)) continue;
      allCount += 1;
      if (recommendedAssetIds.has(asset.id)) rec += 1;
      const k = categoryOfAsset(asset.id);
      if (k === 'CHARACTER' || isTurnaroundMeta(meta)) turnaroundCount += 1;
      else if (k === 'SCENE') sceneCount += 1;
      else if (k === 'PROP' || k === 'COSTUME') propCostumeCount += 1;
      else otherCount += 1;
    }
    return {
      ALL: allCount,
      RECOMMENDED: rec,
      TURNAROUND: turnaroundCount,
      SCENE: sceneCount,
      PROP_COSTUME: propCostumeCount,
      OTHER: otherCount,
      SELECTED: editing?.length ?? 0,
    };
  }, [assetsList, assetMetaMap, recommendedAssetIds, editing]);
  const filteredPickerAssets = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return assetsList.filter((asset) => {
      const meta = assetMetaMap[asset.id];
      if (pickerTab !== 'SELECTED' && isHiddenNonTurnaroundChar(meta)) return false;
      const k = categoryOfAsset(asset.id);
      if (pickerTab === 'RECOMMENDED' && !recommendedAssetIds.has(asset.id)) return false;
      if (pickerTab === 'TURNAROUND' && k !== 'CHARACTER' && !isTurnaroundMeta(meta)) return false;
      if (pickerTab === 'SCENE' && k !== 'SCENE') return false;
      if (pickerTab === 'PROP_COSTUME' && k !== 'PROP' && k !== 'COSTUME') return false;
      if (pickerTab === 'OTHER' && (k !== 'OTHER' || isTurnaroundMeta(meta))) return false;
      if (pickerTab === 'SELECTED' && !(editing ?? []).includes(asset.id)) return false;
      if (!q) return true;
      const hay = [
        asset.label,
        meta?.ownerName,
        meta?.stateName,
        meta?.roleLabel,
        meta?.stateNote,
        formatSceneNumbers(meta?.sceneNumbers),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [assetsList, assetMetaMap, pickerTab, pickerQuery, recommendedAssetIds, editing]);
  const openPicker = (): void => {
    setPickerTab('ALL');
    setPickerQuery('');
    setEditing([...ids]);
  };
  const askDuplicate = (question: DuplicateQuestion): Promise<DuplicateChoice | null> =>
    new Promise((resolve) => setDuplicate({ question, answer: resolve }));
  const refreshPortfolioSources = async (): Promise<void> => {
    try {
      const fresh = await store.api.portfolio.LOAD(store.scope());
      store.update({ sources: fresh.sources });
    } catch {
      /* Sources refresh is best-effort. */
    }
  };
  const handleUploadInPicker = async (): Promise<void> => {
    if (!projectId || typeof window.hairuiboAPI?.importAsset !== 'function') return;
    try {
      let result = await window.hairuiboAPI.importAsset({ projectId, accept: 'IMAGE' });
      if (result.status === 'DUPLICATE_DECISION_REQUIRED') {
        const choice = await askDuplicate({
          originalName: result.originalName,
          existingAssetName: result.duplicateInfo.existingAssetName,
        });
        if (!choice) return;
        result = await window.hairuiboAPI.importAsset({
          projectId,
          stagingId: result.stagingId,
          duplicateDecision: choice,
        });
      }
      if (result.status !== 'IMPORTED' && result.status !== 'SKIPPED_DUPLICATE') return;
      await refreshPortfolioSources();
      setEditing((cur) => {
        const list = cur ?? [];
        return list.includes(result.assetId) ? list : [...list, result.assetId];
      });
      toast('图片已上传并勾选');
    } catch (error) {
      toast(describeIpcError(error));
    }
  };
  const handleUploadForMatchedEntry = async (
    entry: PortfolioMatchedMaterialEntry,
  ): Promise<void> => {
    if (!projectId || !scope) return;
    try {
      let importedAssetId: string | undefined;
      if (entry.source === 'WORK_ENTRY') {
        const res = await importAndAttachWorkEntryImage(projectId, entry.id, askDuplicate, 'COVER');
        if (!res.imported) return;
        importedAssetId = res.assetId;
      } else if (typeof window.hairuiboAPI?.importAsset === 'function') {
        let result = await window.hairuiboAPI.importAsset({ projectId, accept: 'IMAGE' });
        if (result.status === 'DUPLICATE_DECISION_REQUIRED') {
          const choice = await askDuplicate({
            originalName: result.originalName,
            existingAssetName: result.duplicateInfo.existingAssetName,
          });
          if (!choice) return;
          result = await window.hairuiboAPI.importAsset({
            projectId,
            stagingId: result.stagingId,
            duplicateDecision: choice,
          });
        }
        if (result.status !== 'IMPORTED' && result.status !== 'SKIPPED_DUPLICATE') return;
        importedAssetId = result.assetId;
        if (typeof window.hairuiboAPI?.attachAssetReference === 'function') {
          await window.hairuiboAPI.attachAssetReference({
            projectId,
            assetId: importedAssetId,
            domainType: 'STORY',
            targetType: 'LOCATION',
            targetId: entry.id,
            role: 'REFERENCE',
          });
        }
      }
      if (!importedAssetId) return;
      const nextIds = ids.includes(importedAssetId) ? ids : [...ids, importedAssetId];
      await store.mutate({ action: 'set-segment-assets', ...scope, assetIds: nextIds });
      toast(`已为「${entry.name}」绑定图片并加入本段`);
    } catch (error) {
      toast(describeIpcError(error));
    }
  };
  const handleCodexForMatchedEntry = (entry: PortfolioMatchedMaterialEntry): void => {
    if (!projectId) return;
    const workTitle =
      state.sources?.works.find((w) => w.id === scope?.workId)?.title ?? '当前作品';
    if (entry.source === 'WORK_ENTRY') {
      const prompt = composeWorkEntryImagePrompt(
        {
          id: entry.id,
          projectId,
          workId: scope?.workId ?? '',
          libraryKey: entry.kind,
          categoryPath: [],
          name: entry.name,
          description: entry.description ?? null,
          fields: {},
          tags: [],
          createdAt: '',
          updatedAt: '',
        },
        workTitle,
      );
      dispatchAssistantPrompt(projectId, prompt, 'codex');
    } else {
      const prompt =
        `请为作品《${workTitle}》的场景地点「${entry.name}」（locationId=${entry.id}）生成 16:9 环境设定参考图，` +
        `生成后调用 save_generated_image 入库并通过 bindLocationAsset(locationId="${entry.id}") 关联到该地点。`;
      dispatchAssistantPrompt(projectId, prompt, 'codex');
    }
    toast(`已将「${entry.name}」参考图生成任务发送给 Codex 助手`);
  };
  const appendAssetIds = (addIds: readonly string[]): void => {
    if (!scope) return;
    const next = [...ids];
    for (const id of addIds) {
      if (!next.includes(id)) next.push(id);
    }
    if (next.length === ids.length) return;
    void store.mutate({ action: 'set-segment-assets', ...scope, assetIds: next });
  };
  const swapSiblingVariant = (siblingAssetIds: readonly string[], nextAssetId: string): void => {
    if (!scope) return;
    const siblingSet = new Set(siblingAssetIds);
    const next = ids.filter((id) => !siblingSet.has(id));
    next.push(nextAssetId);
    if (JSON.stringify(next) === JSON.stringify(ids)) return;
    void store.mutate({ action: 'set-segment-assets', ...scope, assetIds: next });
  };
  return (
    <section className="pf-panel" data-panel="MATERIAL">
      <div className="pf-panel-head">
        <h4>本段素材</h4>
        {ids.length > 0 && <span className="pf-panel-count">{ids.length}</span>}
      </div>
      <div className="pf-panel-actions">
        <button
          type="button"
          className="pf-primary-btn"
          disabled={portfolioDisabled(state) || !scope}
          onClick={openPicker}
        >
          关联素材
        </button>
        {scope && (
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id="pf-sync-segment-assets"
            disabled={portfolioDisabled(state)}
            title="自动识别本段需要的角色四视图、场景与关键道具参考图（自动清理非四视图冗余图）"
            onClick={() =>
              void store.mutate({
                action: 'sync-scene-assets',
                workId: scope.workId,
                actOrEpisodeId: scope.actOrEpisodeId,
              })
            }
          >
            自动补齐本场素材
          </button>
        )}
      </div>
      {matchedEntries.length > 0 && (
        <div className="pf-matched-entities" data-od-id="pf-matched-entities">
          <div className="pf-matched-head">
            <span>本段识别的场景与道具</span>
            <small>自动匹配自提示词与作品数据库（生图后可一键补齐）</small>
          </div>
          <div className="pf-matched-list">
            {matchedEntries.map((entry) => {
              const variants = entry.variants ?? [];
              const hasVariants = variants.length > 1;
              const readyCount = entry.assetIds.length;
              const allLinked = readyCount > 0 && entry.assetIds.every((id) => ids.includes(id));
              const variantSiblingIds = variants.map((v) => v.assetId);
              return (
                <article
                  key={`${entry.source}:${entry.kind}:${entry.id}`}
                  className="pf-matched-item"
                  data-od-id={`pf-matched-entry-${entry.id}`}
                >
                  <div className="pf-matched-item-head">
                    <div className="pf-matched-info">
                      <div className="pf-matched-title-row">
                        <span className={`tag pf-material-kind is-${entry.kind.toLowerCase()}`}>
                          {MATCHED_KIND_LABELS[entry.kind]}
                        </span>
                        <strong>{entry.name}</strong>
                        {hasVariants && (
                          <span className="tag">{variants.length} 个状态</span>
                        )}
                      </div>
                      {entry.description && (
                        <small className="pf-matched-desc">{entry.description}</small>
                      )}
                    </div>
                    {!hasVariants && (
                      <div className="pf-matched-actions">
                        {readyCount > 0 ? (
                          allLinked ? (
                            <span className="tag ok">已关联 ({readyCount})</span>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-primary sm"
                              disabled={portfolioDisabled(state)}
                              onClick={() => appendAssetIds(entry.assetIds)}
                            >
                              加入本段 ({readyCount})
                            </button>
                          )
                        ) : (
                          <>
                            <span className="tag">待生图</span>
                            <button
                              type="button"
                              className="btn btn-secondary sm"
                              disabled={portfolioDisabled(state)}
                              onClick={() => void handleUploadForMatchedEntry(entry)}
                            >
                              上传图片
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary sm"
                              data-od-id={`pf-matched-codex-${entry.id}`}
                              disabled={portfolioDisabled(state)}
                              onClick={() => handleCodexForMatchedEntry(entry)}
                            >
                              Codex 生图
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  {hasVariants && (
                    <div className="pf-matched-variants">
                      {variants.map((variant: PortfolioMaterialVariantOption) => {
                        const selectedInSeg = ids.includes(variant.assetId);
                        const sceneTag = formatSceneNumbers(variant.scenes);
                        return (
                          <div
                            key={variant.assetId}
                            className={`pf-matched-variant-row${selectedInSeg ? ' is-selected' : ''}`}
                          >
                            <button
                              type="button"
                              className="pf-matched-variant-thumb"
                              aria-label={`预览状态：${variant.label}`}
                              onClick={() => setPreviewAssetId(variant.assetId)}
                            >
                              <PickerThumb
                                store={store}
                                id={variant.assetId}
                                label={variant.label}
                                type="IMAGE"
                              />
                            </button>
                            <div className="pf-matched-variant-meta">
                              <div className="pf-matched-variant-title">
                                <strong>{variant.label}</strong>
                                {variant.role === 'COVER' && <span className="tag">主图</span>}
                                {variant.recommended && <span className="tag ok">本段推荐</span>}
                                {sceneTag && <span className="tag">{sceneTag}</span>}
                              </div>
                              {variant.note && (
                                <small className="pf-matched-desc" title={variant.note}>
                                  {variant.note}
                                </small>
                              )}
                            </div>
                            <button
                              type="button"
                              className={`btn sm ${selectedInSeg ? 'btn-secondary' : 'btn-primary'}`}
                              data-od-id={`pf-matched-variant-${variant.assetId}`}
                              disabled={portfolioDisabled(state) || selectedInSeg}
                              onClick={() => swapSiblingVariant(variantSiblingIds, variant.assetId)}
                            >
                              {selectedInSeg ? '当前已选' : '使用此状态'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}
      {legacyCropCount > 0 && scope && (
        <div className="pf-legacy-cleanup-hint" data-od-id="pf-legacy-crop-notice">
          <span>检测到 {legacyCropCount} 张角色单视图/旧版裁切图，仅需保留角色四视图</span>
          <button
            type="button"
            className="btn btn-primary sm"
            data-od-id="pf-legacy-crop-clean"
            disabled={portfolioDisabled(state)}
            onClick={() =>
              void store.mutate({
                action: 'sync-scene-assets',
                workId: scope.workId,
                actOrEpisodeId: scope.actOrEpisodeId,
              })
            }
          >
            一键清理并同步本场
          </button>
        </div>
      )}
      {ids.length === 0 ? (
        <div className="pf-material-empty">
          <span aria-hidden="true">▦</span>
          <p>本段尚未关联素材</p>
        </div>
      ) : (
        <div className="pf-material-grid">
          {ids.map((id) => {
            const entryId = assetMetaMap[id]?.entryId;
            const siblingCount = entryId ? (siblingsByEntryId.get(entryId)?.length ?? 0) : 0;
            return (
              <MaterialCard
                key={id}
                state={state}
                store={store}
                id={id}
                hasSiblingStates={siblingCount > 1}
                onPreview={() => setPreviewAssetId(id)}
                onRemove={() => void save(ids.filter((item) => item !== id))}
              />
            );
          })}
        </div>
      )}
      {editing && (
        <PortfolioModal title="关联素材" onClose={() => setEditing(null)}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void save(editing);
            }}
          >
            <div className="pf-picker-controls">
              <div className="pf-picker-tabs" role="tablist" data-od-id="pf-material-tabs">
                {(
                  [
                    ['ALL', `全部 ${tabCounts.ALL}`],
                    ['RECOMMENDED', `推荐本段 ${tabCounts.RECOMMENDED}`],
                    ['TURNAROUND', `角色四视图 ${tabCounts.TURNAROUND}`],
                    ['SCENE', `场景 ${tabCounts.SCENE}`],
                    ['PROP_COSTUME', `道具/服装 ${tabCounts.PROP_COSTUME}`],
                    ['OTHER', `其他 ${tabCounts.OTHER}`],
                    ['SELECTED', `已选 ${tabCounts.SELECTED}`],
                  ] as const
                ).map(([tabKey, label]) => (
                  <button
                    key={tabKey}
                    type="button"
                    role="tab"
                    className={`chip${pickerTab === tabKey ? ' is-active' : ''}`}
                    aria-selected={pickerTab === tabKey}
                    data-od-id={`pf-picker-tab-${tabKey}`}
                    onClick={() => setPickerTab(tabKey)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="pf-picker-toolbar" data-od-id="pf-material-quick-bar">
                <input
                  type="search"
                  className="input"
                  data-od-id="pf-material-search"
                  placeholder="搜索素材名称、角色、状态或场景/道具…"
                  aria-label="搜索素材"
                  value={pickerQuery}
                  onChange={(event) => setPickerQuery(event.target.value)}
                />
                {typeof window.hairuiboAPI?.importAsset === 'function' && (
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    disabled={portfolioDisabled(state)}
                    onClick={() => void handleUploadInPicker()}
                  >
                    上传本地图片
                  </button>
                )}
                {recommendedAssetIds.size > 0 && (
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    data-od-id="pf-picker-select-recommended"
                    onClick={() => {
                      const next = new Set(editing);
                      for (const id of recommendedAssetIds) next.add(id);
                      setEditing([...next]);
                    }}
                  >
                    一键勾选推荐
                  </button>
                )}
                {editing.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost sm"
                    onClick={() => setEditing([])}
                  >
                    清空
                  </button>
                )}
              </div>
            </div>
            <div className="pf-material-picker">
              {filteredPickerAssets.length === 0 ? (
                <p className="pf-picker-empty">
                  {assetsList.length === 0
                    ? '当前项目还没有素材，可先点击上方「上传本地图片」或前往数据库让 Codex 生图。'
                    : '当前筛选下没有匹配的素材。'}
                </p>
              ) : (
                filteredPickerAssets.map((asset) => {
                  const checked = editing.includes(asset.id);
                  const meta = assetMetaMap[asset.id];
                  const sub = assetMetaSubtitle(meta);
                  const kind = categoryOfAsset(asset.id);
                  return (
                    <label
                      key={asset.id}
                      className={`pf-picker-card${checked ? ' is-checked' : ''}`}
                    >
                      <PickerThumb
                        store={store}
                        id={asset.id}
                        label={asset.label}
                        type={asset.type}
                      />
                      <div className="pf-picker-info">
                        <div className="pf-picker-top">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(event) =>
                              setEditing(
                                event.target.checked
                                  ? [...editing, asset.id]
                                  : editing.filter((id) => id !== asset.id),
                              )
                            }
                          />
                          <div className="row-flex" style={{ gap: 4 }}>
                            <button
                              type="button"
                              className="pf-picker-zoom-btn"
                              aria-label={`查看大图 ${asset.label}`}
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                setPreviewAssetId(asset.id);
                              }}
                            >
                              大图
                            </button>
                            <span className={`tag pf-material-kind is-${kind.toLowerCase()}`}>
                              {materialKindBadge(meta)}
                            </span>
                            {seriesSharedAssetIds.has(asset.id) && (
                              <span className="tag ok">系列共享</span>
                            )}
                          </div>
                        </div>
                        <span className="pf-picker-name" title={asset.label}>
                          {asset.label}
                        </span>
                        {sub && (
                          <small className="pf-picker-sub" title={sub}>
                            {sub}
                          </small>
                        )}
                      </div>
                    </label>
                  );
                })
              )}
            </div>
            <div className="foot">
              <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>
                取消
              </button>
              <button type="submit" className="btn btn-primary" disabled={portfolioDisabled(state)}>
                保存 ({editing.length})
              </button>
            </div>
          </form>
        </PortfolioModal>
      )}
      {previewAssetId !== null && (
        <PortfolioAssetPreviewModal
          state={state}
          store={store}
          assetId={previewAssetId}
          ids={editing ?? ids}
          siblings={
            assetMetaMap[previewAssetId]?.entryId
              ? (siblingsByEntryId.get(assetMetaMap[previewAssetId]!.entryId!) ?? [])
              : []
          }
          onSelectPreview={setPreviewAssetId}
          onSelectStateAsset={(siblingIds, nextId) => {
            if (editing !== null) {
              const siblingSet = new Set(siblingIds);
              setEditing((prev) => {
                const base = (prev ?? ids).filter((item) => !siblingSet.has(item));
                return base.includes(nextId) ? base : [...base, nextId];
              });
            } else {
              swapSiblingVariant(siblingIds, nextId);
            }
            setPreviewAssetId(nextId);
          }}
          onToggleSegmentAsset={(targetId) => {
            if (editing !== null) {
              setEditing((prev) => {
                const base = prev ?? ids;
                return base.includes(targetId)
                  ? base.filter((item) => item !== targetId)
                  : [...base, targetId];
              });
              return;
            }
            if (ids.includes(targetId)) {
              void save(ids.filter((item) => item !== targetId));
            } else {
              appendAssetIds([targetId]);
            }
          }}
          onClose={() => setPreviewAssetId(null)}
        />
      )}
      {duplicate && (
        <DuplicateDialog
          question={duplicate.question}
          onAnswer={(choice) => {
            duplicate.answer(choice);
            setDuplicate(null);
          }}
        />
      )}
    </section>
  );
}
