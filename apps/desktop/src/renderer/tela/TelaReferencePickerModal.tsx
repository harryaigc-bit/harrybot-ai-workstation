import { useEffect, useMemo, useState } from 'react';
import type { PortfolioAssetCategoryKind } from '@hairuibo/ipc-contracts';
import { AssetMedia } from '../characters/AssetMedia';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import type { TelaImage } from './TelaReferenceInputs';

export type TelaRefCategory = 'ALL' | PortfolioAssetCategoryKind;

const CATEGORY_TABS: readonly { readonly id: TelaRefCategory; readonly label: string }[] = [
  { id: 'ALL', label: '全部' },
  { id: 'CHARACTER', label: '角色库' },
  { id: 'SCENE', label: '场景库' },
  { id: 'PROP', label: '道具库' },
  { id: 'COSTUME', label: '服装库' },
  { id: 'OTHER', label: '项目素材' },
];

const KIND_LABELS: Readonly<Record<PortfolioAssetCategoryKind, string>> = {
  CHARACTER: '角色',
  SCENE: '场景',
  PROP: '道具',
  COSTUME: '服装',
  OTHER: '素材',
};

interface GroupedEntity {
  readonly groupKey: string;
  readonly kind: PortfolioAssetCategoryKind;
  readonly title: string;
  readonly variants: readonly TelaImage[];
}

function imageCategory(img: TelaImage): PortfolioAssetCategoryKind {
  return img.kind ?? 'OTHER';
}

function groupKeyForImage(img: TelaImage): string {
  const kind = imageCategory(img);
  if (img.entryId) return `entry:${kind}:${img.entryId}`;
  if (img.ownerName && kind !== 'OTHER') return `owner:${kind}:${img.ownerName}`;
  return `asset:${img.assetId}`;
}

function formatStateLabel(img: TelaImage): string {
  return img.stateName?.trim() || img.roleLabel?.trim() || img.label;
}

export function TelaReferencePickerModal({
  open,
  projectId,
  readOnly,
  title,
  choices,
  alreadySelectedIds = [],
  initialSelectedAssetId = null,
  onConfirm,
  onImportExternal,
  onClose,
}: {
  readonly open: boolean;
  readonly projectId: string;
  readonly readOnly: boolean;
  readonly title: string;
  readonly choices: readonly TelaImage[];
  readonly alreadySelectedIds?: readonly string[];
  readonly initialSelectedAssetId?: string | null;
  readonly onConfirm: (image: TelaImage) => void;
  readonly onImportExternal: () => Promise<TelaImage | null>;
  readonly onClose: () => void;
}): React.ReactElement | null {
  const [category, setCategory] = useState<TelaRefCategory>('ALL');
  const [search, setSearch] = useState('');
  const [selectedGroupKey, setSelectedGroupKey] = useState<string | null>(null);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const groups = useMemo<readonly GroupedEntity[]>(() => {
    const map = new Map<string, TelaImage[]>();
    for (const img of choices) {
      const key = groupKeyForImage(img);
      const list = map.get(key) ?? [];
      if (!list.some((item) => item.assetId === img.assetId)) {
        list.push(img);
      }
      map.set(key, list);
    }
    const result: GroupedEntity[] = [];
    for (const [groupKey, variants] of map.entries()) {
      const first = variants[0]!;
      const kind = imageCategory(first);
      result.push({
        groupKey,
        kind,
        title: first.ownerName?.trim() || first.label,
        variants,
      });
    }
    return result;
  }, [choices]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSearch('');
    const initImg = initialSelectedAssetId
      ? choices.find((c) => c.assetId === initialSelectedAssetId) ?? null
      : null;
    if (initImg) {
      const key = groupKeyForImage(initImg);
      setCategory(imageCategory(initImg));
      setSelectedGroupKey(key);
      setSelectedAssetId(initImg.assetId);
    } else {
      setCategory('ALL');
      setSelectedGroupKey(groups[0]?.groupKey ?? null);
      setSelectedAssetId(groups[0]?.variants[0]?.assetId ?? null);
    }
  }, [open, initialSelectedAssetId, choices, groups]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !importing) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, importing, onClose]);

  const countsByCategory = useMemo(() => {
    const counts: Record<TelaRefCategory, number> = {
      ALL: groups.length,
      CHARACTER: 0,
      SCENE: 0,
      PROP: 0,
      COSTUME: 0,
      OTHER: 0,
    };
    for (const g of groups) {
      counts[g.kind] += 1;
    }
    return counts;
  }, [groups]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups.filter((group) => {
      if (category !== 'ALL' && group.kind !== category) return false;
      if (!q) return true;
      if (group.title.toLowerCase().includes(q)) return true;
      return group.variants.some((v) =>
        [v.label, v.ownerName, v.stateName, v.roleLabel, v.stateNote]
          .filter(Boolean)
          .some((text) => text!.toLowerCase().includes(q)),
      );
    });
  }, [groups, category, search]);

  const activeGroup = useMemo(
    () =>
      filteredGroups.find((g) => g.groupKey === selectedGroupKey) ??
      groups.find((g) => g.groupKey === selectedGroupKey) ??
      filteredGroups[0] ??
      null,
    [filteredGroups, groups, selectedGroupKey],
  );

  const activeImage = useMemo(() => {
    if (!activeGroup) return null;
    return (
      activeGroup.variants.find((v) => v.assetId === selectedAssetId) ??
      activeGroup.variants[0] ??
      null
    );
  }, [activeGroup, selectedAssetId]);

  if (!open) return null;

  const selectedIdSet = new Set(alreadySelectedIds);

  const handleImportClick = async (): Promise<void> => {
    if (readOnly || importing) return;
    setImporting(true);
    setError(null);
    try {
      const imported = await onImportExternal();
      if (imported) {
        onConfirm(imported);
        onClose();
      }
    } catch (reason) {
      setError(describeIpcError(reason));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="tela-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !importing) {
          onClose();
        }
      }}
    >
      <div
        className="tela-modal-card tela-ref-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="tela-ref-picker-modal"
      >
        <div className="tela-drawer-head">
          <div className="tela-drawer-head-info">
            <h3>{title}</h3>
            <span className="tela-muted">
              按分类挑选项目图片并绑定造型 / 道具状态，或直接导入外部文件
            </span>
          </div>
          <button
            type="button"
            className="tela-icon-btn"
            aria-label="关闭参考图选择弹窗"
            disabled={importing}
            onClick={onClose}
          >
            <Icon name="close" size={14} />
          </button>
        </div>

        <div className="tela-ref-modal-body">
          <div className="tela-ref-modal-toolbar">
            <div className="tela-ref-modal-tabs" role="tablist" aria-label="参考图片分类">
              {CATEGORY_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={category === tab.id}
                  className={`tela-ref-modal-tab${category === tab.id ? ' is-active' : ''}`}
                  data-testid={`tela-ref-cat-${tab.id}`}
                  onClick={() => {
                    setCategory(tab.id);
                    const nextFirst = groups.find(
                      (g) => tab.id === 'ALL' || g.kind === tab.id,
                    );
                    if (nextFirst) {
                      setSelectedGroupKey(nextFirst.groupKey);
                      setSelectedAssetId(nextFirst.variants[0]?.assetId ?? null);
                    }
                  }}
                >
                  <span>{tab.label}</span>
                  <span className="tela-ref-tab-count">{countsByCategory[tab.id]}</span>
                </button>
              ))}
            </div>
            <div className="tela-ref-modal-search-row">
              <input
                type="search"
                className="tela-ref-modal-search"
                aria-label="搜索参考图片"
                placeholder="搜索名称、角色、道具或状态…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <button
                type="button"
                className="btn btn-secondary sm"
                data-testid="tela-ref-picker-import-btn"
                disabled={readOnly || importing}
                onClick={() => void handleImportClick()}
              >
                <span className="tela-inline-icon">
                  <Icon name="upload" size={13} />
                  <span>{importing ? '导入中…' : '导入外部文件'}</span>
                </span>
              </button>
            </div>
          </div>

          {error && (
            <p className="tela-error" role="alert">
              {error}
            </p>
          )}

          <div className="tela-ref-modal-grid-wrap">
            {filteredGroups.length === 0 ? (
              <div className="tela-ref-modal-empty">
                <Icon name="image" size={28} />
                <p>当前分类下暂无匹配图片，可切换分类或点击上方「导入外部文件」。</p>
              </div>
            ) : (
              <div className="tela-ref-modal-grid">
                {filteredGroups.map((group) => {
                  const isActive = activeGroup?.groupKey === group.groupKey;
                  const cover =
                    (isActive
                      ? group.variants.find((v) => v.assetId === activeImage?.assetId)
                      : undefined) ?? group.variants[0]!;
                  const isAlreadyUsed = group.variants.some((v) => selectedIdSet.has(v.assetId));
                  return (
                    <button
                      key={group.groupKey}
                      type="button"
                      className={`tela-ref-modal-item${isActive ? ' is-active' : ''}`}
                      data-testid={`tela-ref-option-${cover.assetId}`}
                      onClick={() => {
                        setSelectedGroupKey(group.groupKey);
                        setSelectedAssetId(cover.assetId);
                      }}
                      onDoubleClick={() => {
                        if (group.variants.length <= 1) {
                          onConfirm(cover);
                          onClose();
                        }
                      }}
                    >
                      <div className="tela-ref-modal-thumb">
                        <AssetMedia
                          projectId={projectId}
                          asset={{
                            assetId: cover.assetId,
                            versionId: cover.assetVersionId,
                            mimeType: cover.mimeType,
                          }}
                          label={group.title}
                        />
                        <span className={`tela-ref-kind-chip is-${group.kind.toLowerCase()}`}>
                          {KIND_LABELS[group.kind]}
                        </span>
                        {group.variants.length > 1 && (
                          <span className="tela-ref-variant-badge">
                            {group.variants.length} 状态
                          </span>
                        )}
                      </div>
                      <span className="tela-ref-modal-name" title={group.title}>
                        {group.title}
                      </span>
                      <span className="tela-ref-modal-sub">
                        {cover.stateName || (isAlreadyUsed ? '已添加' : cover.label)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {activeGroup && activeImage && (
            <div className="tela-ref-state-bar" data-testid="tela-ref-state-bar">
              <div className="tela-ref-state-preview">
                <div className="tela-ref-state-mini">
                  <AssetMedia
                    projectId={projectId}
                    asset={{
                      assetId: activeImage.assetId,
                      versionId: activeImage.assetVersionId,
                      mimeType: activeImage.mimeType,
                    }}
                    label={activeImage.label}
                  />
                </div>
                <div className="tela-ref-state-info">
                  <strong>{activeGroup.title}</strong>
                  <span className="tela-muted">
                    {KIND_LABELS[activeGroup.kind]} · 绑定状态：{formatStateLabel(activeImage)}
                  </span>
                </div>
              </div>
              <div className="tela-ref-state-pills" role="group" aria-label="绑定状态列表">
                {activeGroup.variants.map((variant) => {
                  const picked = activeImage.assetId === variant.assetId;
                  const stateLabel = formatStateLabel(variant);
                  const sceneSuffix =
                    variant.sceneNumbers && variant.sceneNumbers.length > 0
                      ? ` · 第${variant.sceneNumbers.join('、')}场`
                      : '';
                  return (
                    <button
                      key={variant.assetId}
                      type="button"
                      className={`tela-ref-state-pill${picked ? ' is-active' : ''}`}
                      data-testid={`tela-ref-state-${variant.assetId}`}
                      aria-pressed={picked}
                      title={variant.stateNote || variant.label}
                      onClick={() => setSelectedAssetId(variant.assetId)}
                    >
                      {`${stateLabel}${sceneSuffix}`}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="tela-drawer-foot">
          <button
            type="button"
            className="btn btn-secondary sm"
            disabled={importing}
            onClick={onClose}
          >
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary sm"
            data-testid="tela-ref-picker-confirm-btn"
            disabled={!activeImage || importing}
            onClick={() => {
              if (!activeImage) return;
              onConfirm(activeImage);
              onClose();
            }}
          >
            确认选用
          </button>
        </div>
      </div>
    </div>
  );
}
