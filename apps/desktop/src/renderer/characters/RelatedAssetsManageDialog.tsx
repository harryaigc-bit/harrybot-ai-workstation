import { useEffect, useMemo, useRef, useState } from 'react';
import type { WorkDto, WorkEntryLibraryDto } from '@hairuibo/ipc-contracts';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import type { IconName } from '../shell/icons.data';
import { describeIpcError } from '../shell/ipc-error';
import { AssetMedia } from './AssetMedia';
import {
  loadWorkLibraryAssetEntries,
  type RelatedCardMetaLike,
  type WorkLibrarySelectableEntry,
} from './related-asset-matcher';
import type { SlotAsset } from './use-state-assets';

type LibraryTab = 'ALL' | 'PROP' | 'SOUND' | 'SCENE' | 'COSTUME';

const TAB_ITEMS: readonly { readonly id: LibraryTab; readonly label: string }[] = [
  { id: 'ALL', label: '全部' },
  { id: 'PROP', label: '道具' },
  { id: 'SOUND', label: '声音' },
  { id: 'SCENE', label: '场景' },
  { id: 'COSTUME', label: '服装' },
];

const MANAGED_LIBRARIES: readonly WorkEntryLibraryDto[] = ['PROP', 'SOUND', 'SCENE', 'COSTUME'];

function libraryLabel(libraryKey: WorkEntryLibraryDto): string {
  switch (libraryKey) {
    case 'PROP':
      return '道具';
    case 'SOUND':
      return '声音';
    case 'SCENE':
      return '场景';
    case 'COSTUME':
      return '服装';
    default:
      return libraryKey;
  }
}

function libraryIcon(libraryKey: WorkEntryLibraryDto): IconName {
  switch (libraryKey) {
    case 'PROP':
      return 'cube';
    case 'SOUND':
      return 'audio';
    case 'SCENE':
      return 'scene';
    default:
      return 'image';
  }
}

export interface RelatedAssetsManageDialogProps {
  readonly projectId: string;
  readonly workId: string | null | undefined;
  readonly cards: readonly RelatedCardMetaLike[];
  readonly boundItems: readonly SlotAsset[];
  readonly onApply: (changes: {
    readonly selectedEntries: readonly WorkLibrarySelectableEntry[];
    readonly removedEntryIds: readonly string[];
    readonly allEntries: readonly WorkLibrarySelectableEntry[];
  }) => Promise<void>;
  readonly onClose: () => void;
}

export function RelatedAssetsManageDialog({
  projectId,
  workId,
  cards,
  boundItems,
  onApply,
  onClose,
}: RelatedAssetsManageDialogProps): React.ReactElement {
  const [entries, setEntries] = useState<readonly WorkLibrarySelectableEntry[]>([]);
  const [fallbackWorks, setFallbackWorks] = useState<readonly WorkDto[]>([]);
  const [pickedWorkId, setPickedWorkId] = useState<string>(workId ?? '');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<LibraryTab>('ALL');
  const [search, setSearch] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [initialIds, setInitialIds] = useState<ReadonlySet<string>>(() => new Set());
  const snapshotRef = useRef({ cards, boundItems });
  snapshotRef.current = { cards, boundItems };

  const activeWorkId = (workId ?? pickedWorkId) || '';

  useEffect(() => {
    if (workId) {
      setPickedWorkId(workId);
      setFallbackWorks([]);
      return;
    }
    const api = window.hairuiboAPI;
    if (typeof api?.listWorks !== 'function') {
      setFallbackWorks([]);
      setLoading(false);
      return;
    }
    let alive = true;
    void api
      .listWorks({ projectId })
      .then((res) => {
        if (!alive) return;
        setFallbackWorks(res.records);
        setPickedWorkId((prev) => prev || res.records[0]?.storyId || '');
        if (res.records.length === 0) setLoading(false);
      })
      .catch(() => {
        if (alive) {
          setFallbackWorks([]);
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [projectId, workId]);

  useEffect(() => {
    if (!activeWorkId) {
      setEntries([]);
      setSelectedIds(new Set());
      setInitialIds(new Set());
      if (workId) setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setErr(null);
    void loadWorkLibraryAssetEntries(projectId, activeWorkId, MANAGED_LIBRARIES, {
      swallowErrors: false,
    })
      .then((loaded) => {
        if (!alive) return;
        const {
          cards: curCards,
          boundItems: curBound,
        } = snapshotRef.current;
        const boundAssetIds = new Set(curBound.map((item) => item.assetId));
        const preselected = new Set<string>();
        for (const entry of loaded) {
          const matchedCard = curCards.some((card) => {
            if (card.workEntryId === entry.entryId) return true;
            if (!card.referenceId) return false;
            const held = curBound.find((item) => item.referenceId === card.referenceId);
            if (!held || !boundAssetIds.has(held.assetId)) return false;
            return (
              held.assetId === entry.coverAsset?.assetId ||
              held.assetId === entry.audioAsset?.assetId
            );
          });
          if (matchedCard) preselected.add(entry.entryId);
        }
        setEntries(loaded);
        setInitialIds(preselected);
        setSelectedIds(new Set(preselected));
      })
      .catch((reason: unknown) => {
        if (alive) setErr(describeIpcError(reason));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [projectId, activeWorkId, workId]);

  const countsByTab = useMemo(() => {
    const counts: Record<LibraryTab, number> = {
      ALL: entries.length,
      PROP: 0,
      SOUND: 0,
      SCENE: 0,
      COSTUME: 0,
    };
    for (const entry of entries) {
      if (entry.libraryKey === 'PROP') counts.PROP += 1;
      else if (entry.libraryKey === 'SOUND') counts.SOUND += 1;
      else if (entry.libraryKey === 'SCENE') counts.SCENE += 1;
      else if (entry.libraryKey === 'COSTUME') counts.COSTUME += 1;
    }
    return counts;
  }, [entries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (tab !== 'ALL' && entry.libraryKey !== tab) return false;
      if (onlySelected && !selectedIds.has(entry.entryId)) return false;
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        (entry.description ?? '').toLowerCase().includes(q) ||
        entry.categoryPath.some((part) => part.toLowerCase().includes(q))
      );
    });
  }, [entries, tab, onlySelected, selectedIds, search]);

  const selectedBreakdown = useMemo(() => {
    const summary = { PROP: 0, SOUND: 0, SCENE: 0, COSTUME: 0 };
    for (const entry of entries) {
      if (!selectedIds.has(entry.entryId)) continue;
      if (entry.libraryKey in summary) {
        summary[entry.libraryKey as keyof typeof summary] += 1;
      }
    }
    return summary;
  }, [entries, selectedIds]);

  const addedEntries = useMemo(
    () => entries.filter((entry) => selectedIds.has(entry.entryId) && !initialIds.has(entry.entryId)),
    [entries, selectedIds, initialIds],
  );
  const removedEntryIds = useMemo(
    () => [...initialIds].filter((id) => !selectedIds.has(id)),
    [initialIds, selectedIds],
  );
  const hasChanges = addedEntries.length > 0 || removedEntryIds.length > 0;

  const toggleEntry = (entryId: string): void => {
    if (saving) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      return next;
    });
  };

  const handleSave = (): void => {
    if (saving || !hasChanges || !activeWorkId) return;
    setSaving(true);
    setErr(null);
    void onApply({
      selectedEntries: addedEntries,
      removedEntryIds,
      allEntries: entries,
    })
      .then(() => onClose())
      .catch((reason: unknown) => {
        setErr(reason instanceof Error ? reason.message : describeIpcError(reason));
      })
      .finally(() => setSaving(false));
  };

  return (
    <Dialog
      title="管理关联资产"
      lead="从当前作品的道具、声音、场景与服装库中选择并管理此角色造型的关联资产。"
      wide
      dismissible
      busy={saving}
      dataOdId="character-manage-related-dialog"
      boxClass="character-manage-related-dialog"
      onClose={onClose}
      footer={
        <div className="cmr-foot">
          <div className="cmr-summary">
            <b>已选 {selectedIds.size} 项</b>
            <span>
              道具 {selectedBreakdown.PROP} · 声音 {selectedBreakdown.SOUND} · 场景{' '}
              {selectedBreakdown.SCENE}
              {selectedBreakdown.COSTUME > 0 ? ` · 服装 ${selectedBreakdown.COSTUME}` : ''}
            </span>
          </div>
          <div className="cmr-foot-actions">
            <button type="button" className="btn btn-secondary" disabled={saving} onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-od-id="cmr-save"
              disabled={saving || loading || !activeWorkId || !hasChanges}
              onClick={handleSave}
            >
              {saving ? '保存中…' : '保存关联'}
            </button>
          </div>
        </div>
      }
    >
      {!activeWorkId && !loading ? (
        <div className="cmr-empty">
          <Icon name="info" size={24} />
          <p>
            当前项目暂无关联作品，无法读取作品的道具库、声音库与场景库；可在卡片内直接上传本地文件或从项目素材库选取。
          </p>
        </div>
      ) : (
        <>
          <div className="cmr-toolbar">
            {!workId && fallbackWorks.length > 1 && (
              <div className="cmr-search-row">
                <select
                  className="select"
                  aria-label="选择作品"
                  value={activeWorkId}
                  onChange={(event) => setPickedWorkId(event.target.value)}
                >
                  {fallbackWorks.map((item) => (
                    <option key={item.storyId} value={item.storyId}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="cmr-tabs" role="tablist" aria-label="资产类别">
              {TAB_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  className={`cmr-tab${tab === item.id ? ' active' : ''}`}
                  data-od-id={`cmr-tab-${item.id.toLowerCase()}`}
                  onClick={() => setTab(item.id)}
                >
                  {item.label}
                  <span>{countsByTab[item.id]}</span>
                </button>
              ))}
            </div>
            <div className="cmr-search-row">
              <input
                type="search"
                className="input"
                aria-label="搜索作品资产"
                placeholder="搜索道具、声音、场景名称或说明…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <button
                type="button"
                className={`btn btn-secondary sm cmr-selected-toggle${onlySelected ? ' active' : ''}`}
                aria-pressed={onlySelected}
                onClick={() => setOnlySelected((prev) => !prev)}
              >
                仅看已选 ({selectedIds.size})
              </button>
            </div>
          </div>

          {err && (
            <div className="pstate bad" role="alert">
              {err}
            </div>
          )}

          {loading ? (
            <div className="cmr-empty">
              <p>正在读取作品的道具、声音与场景资产…</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="cmr-empty">
              <Icon name={tab === 'ALL' ? 'folder' : libraryIcon(tab)} size={24} />
              <p>
                {entries.length === 0
                  ? '当前作品的道具、声音、场景库暂无条目，可先在数据库模块创建后再来勾选关联。'
                  : onlySelected
                    ? '当前没有已选条目符合筛选条件。'
                    : '没有匹配的资产条目，请调整关键词或切换分类。'}
              </p>
            </div>
          ) : (
            <div className="cmr-grid">
              {filtered.map((entry) => {
                const checked = selectedIds.has(entry.entryId);
                const wasBound = initialIds.has(entry.entryId);
                const badgeText = libraryLabel(entry.libraryKey);
                return (
                  <button
                    key={entry.entryId}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    className={`cmr-card${checked ? ' is-selected' : ''}`}
                    data-od-id={`cmr-entry-${entry.entryId}`}
                    disabled={saving}
                    onClick={() => toggleEntry(entry.entryId)}
                  >
                    <div className="cmr-thumb">
                      {entry.coverAsset ? (
                        <AssetMedia
                          projectId={projectId}
                          asset={entry.coverAsset}
                          label={entry.name}
                        />
                      ) : (
                        <div className="cmr-thumb-placeholder">
                          <Icon name={libraryIcon(entry.libraryKey)} size={24} />
                          <span>{entry.audioAsset ? '含试听音频' : '暂无配图'}</span>
                        </div>
                      )}
                      <span className="cmr-lib-badge">{badgeText}</span>
                      <span className={`cmr-check${checked ? ' checked' : ''}`} aria-hidden="true">
                        {checked && <Icon name="check" size={12} />}
                      </span>
                    </div>
                    <div className="cmr-meta">
                      <strong title={entry.name}>{entry.name}</strong>
                      <p title={entry.description ?? undefined}>
                        {entry.description?.trim() ||
                          (entry.categoryPath.length > 0
                            ? entry.categoryPath.join(' / ')
                            : `来自作品${badgeText}库`)}
                      </p>
                      <div className="cmr-pills">
                        {entry.coverAsset && <span className="tag">已配图</span>}
                        {entry.audioAsset && <span className="tag">含音频</span>}
                        {wasBound && <span className="tag ok">当前已关联</span>}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
