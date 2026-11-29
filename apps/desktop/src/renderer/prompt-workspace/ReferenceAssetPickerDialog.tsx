import { useMemo, useState } from 'react';
import type { PromptSourceOptions } from '@hairuibo/ipc-contracts';
import { AssetMedia } from '../characters/AssetMedia';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { kindOfMime } from './materials';
import type { MaterialKind } from './prompt-model';

type PickerAsset = PromptSourceOptions['assets'][number];
type PickerCategoryTab = 'ALL' | NonNullable<PickerAsset['category']>;

const CATEGORY_TABS: readonly { readonly id: PickerCategoryTab; readonly label: string }[] = [
  { id: 'ALL', label: '全部' },
  { id: 'CHARACTER', label: '角色' },
  { id: 'SCENE', label: '场景' },
  { id: 'PROP', label: '道具' },
  { id: 'COSTUME', label: '服装' },
  { id: 'PROJECT', label: '项目素材' },
];

export interface ReferenceAssetPickerDialogProps {
  readonly kind: MaterialKind;
  readonly projectId: string | null | undefined;
  readonly assets: readonly PickerAsset[];
  readonly alreadyAddedIds: ReadonlySet<string>;
  readonly remainingCap: number;
  readonly totalCap: number;
  readonly onConfirmAdd: (assetIds: readonly string[]) => void;
  readonly onImportLocal: () => void;
  readonly onClose: () => void;
}

export function ReferenceAssetPickerDialog({
  kind,
  projectId,
  assets,
  alreadyAddedIds,
  remainingCap,
  totalCap,
  onConfirmAdd,
  onImportLocal,
  onClose,
}: ReferenceAssetPickerDialogProps): React.ReactElement {
  const [tab, setTab] = useState<PickerCategoryTab>('ALL');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const scopedAssets = useMemo(
    () => assets.filter((item) => kindOfMime(item.mimeType) === kind),
    [assets, kind],
  );

  const counts = useMemo(() => {
    const map: Record<PickerCategoryTab, number> = {
      ALL: scopedAssets.length,
      CHARACTER: 0,
      SCENE: 0,
      PROP: 0,
      COSTUME: 0,
      PROJECT: 0,
    };
    for (const item of scopedAssets) {
      const cat = item.category ?? 'PROJECT';
      map[cat] += 1;
    }
    return map;
  }, [scopedAssets]);

  const visibleTabs = useMemo(
    () => CATEGORY_TABS.filter((item) => item.id === 'ALL' || counts[item.id] > 0),
    [counts],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedAssets.filter((item) => {
      const cat = item.category ?? 'PROJECT';
      if (kind === 'image' && tab !== 'ALL' && cat !== tab) return false;
      if (q && !item.label.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [scopedAssets, kind, tab, search]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const noun = kind === 'image' ? '图片' : '视频';
  const canPreviewMedia = Boolean(
    kind === 'image' &&
      projectId &&
      typeof window !== 'undefined' &&
      typeof window.hairuiboAPI?.readAssetVersionBytes === 'function',
  );

  const toggleAsset = (assetId: string): void => {
    if (alreadyAddedIds.has(assetId)) return;
    setSelectedIds((prev) => {
      if (prev.includes(assetId)) {
        return prev.filter((id) => id !== assetId);
      }
      if (prev.length >= remainingCap) return prev;
      return [...prev, assetId];
    });
  };

  return (
    <Dialog
      title={kind === 'image' ? '选择参考图片' : '选择参考视频'}
      lead="优先从当前项目素材库中选择，也可以直接导入本机文件。"
      wide
      dismissible
      dataOdId="ref-asset-picker"
      boxClass="ref-asset-picker-dialog"
      onClose={onClose}
      footer={
        <div className="ref-picker-foot">
          <span className="ref-picker-summary">
            <b>已选 {selectedIds.length} 项</b>
            <span>
              还可添加 {Math.max(0, remainingCap - selectedIds.length)} 个（上限 {totalCap}）
            </span>
          </span>
          <div className="ref-picker-foot-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-od-id="ref-picker-confirm"
              disabled={selectedIds.length === 0}
              onClick={() => {
                onConfirmAdd(selectedIds);
                onClose();
              }}
            >
              确认添加{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}
            </button>
          </div>
        </div>
      }
    >
      <div className="ref-picker-toolbar">
        {kind === 'image' && visibleTabs.length > 1 && (
          <div className="ref-picker-tabs" role="tablist" aria-label="素材类别">
            {visibleTabs.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={`ref-picker-tab${tab === item.id ? ' active' : ''}`}
                data-od-id={`ref-picker-tab-${item.id.toLowerCase()}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
                <span>{counts[item.id]}</span>
              </button>
            ))}
          </div>
        )}
        <div className="ref-picker-search-row">
          <div className="ref-picker-search-wrap">
            <span className="ref-picker-search-ico" aria-hidden="true">
              <Icon name="search" size={14} />
            </span>
            <input
              type="search"
              className="input"
              aria-label="搜索项目素材"
              placeholder={kind === 'image' ? '搜索项目内图片名称…' : '搜索项目内视频名称…'}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            data-od-id="ref-picker-import-local"
            onClick={onImportLocal}
          >
            <Icon name="plus" size={14} />
            上传本机{noun}…
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="ref-picker-empty">
          <Icon name={kind} size={26} />
          <p>
            {scopedAssets.length === 0
              ? `当前项目里还没有可用的${noun}素材，可直接从本机导入。`
              : `没有匹配筛选条件的${noun}素材，请调整关键词或切换分类。`}
          </p>
          <button
            type="button"
            className="btn btn-primary sm"
            onClick={onImportLocal}
          >
            <Icon name="plus" size={13} />
            上传本机{noun}…
          </button>
        </div>
      ) : (
        <div className="ref-picker-grid">
          {filtered.map((asset) => {
            const added = alreadyAddedIds.has(asset.id);
            const selected = selectedSet.has(asset.id);
            const reachedLimit = !selected && selectedIds.length >= remainingCap;
            const catLabel = asset.categoryLabel ?? '项目素材';
            return (
              <button
                key={asset.id}
                type="button"
                role="checkbox"
                aria-checked={selected || added}
                disabled={added || reachedLimit}
                className={`ref-picker-card${selected ? ' is-selected' : ''}${added ? ' is-added' : ''}`}
                data-od-id={`ref-picker-asset-${asset.id}`}
                title={
                  added
                    ? `${asset.label}（已在当前参考素材中）`
                    : `${asset.label} · 单击多选，双击直接添加`
                }
                onClick={() => toggleAsset(asset.id)}
                onDoubleClick={() => {
                  if (added || remainingCap <= 0) return;
                  onConfirmAdd([asset.id]);
                  onClose();
                }}
              >
                <div className="ref-picker-thumb">
                  {canPreviewMedia && asset.versionId && projectId ? (
                    <AssetMedia
                      projectId={projectId}
                      asset={{
                        assetId: asset.id,
                        versionId: asset.versionId,
                        mimeType: asset.mimeType,
                      }}
                      label={asset.label}
                    />
                  ) : (
                    <div className="ref-picker-thumb-placeholder" aria-hidden="true">
                      <Icon name={kind} size={24} />
                    </div>
                  )}
                  <span className="ref-picker-cat-badge">{catLabel}</span>
                  <span
                    className={`ref-picker-check${selected || added ? ' checked' : ''}`}
                    aria-hidden="true"
                  >
                    {(selected || added) && <Icon name="check" size={12} />}
                  </span>
                </div>
                <div className="ref-picker-meta">
                  <strong title={asset.label}>{asset.label}</strong>
                  {added ? (
                    <span className="tag ok">已添加</span>
                  ) : (
                    <span className="muted">{catLabel}</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </Dialog>
  );
}
