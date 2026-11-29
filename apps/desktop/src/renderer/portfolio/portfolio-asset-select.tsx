import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { usePortfolioMedia } from './portfolio-media';
import type { PortfolioStore } from './portfolio-store';
import type { PortfolioUiState } from './portfolio-ui-state';

export interface PortfolioAssetSelectItem {
  readonly id: string;
  readonly label: string;
  readonly badge?: string;
  readonly subtitle?: string;
  readonly type?: string;
}

function AssetSelectThumb({
  store,
  id,
  label,
}: {
  store: PortfolioStore;
  id: string;
  label: string;
}): React.ReactElement {
  const media = usePortfolioMedia(store, id);
  return (
    <span className="pf-asset-select-thumb" aria-hidden="true">
      {media.value?.mimeType.startsWith('image/') ? (
        <img src={media.value.url} alt={label} />
      ) : (
        <span>图</span>
      )}
    </span>
  );
}

export function PortfolioAssetSelect({
  state,
  store,
  label,
  selected,
  onChange,
  items,
  emptyHint,
  searchable,
  maxHeight = 168,
  headerAction,
  dataOdId,
}: {
  state: PortfolioUiState;
  store?: PortfolioStore;
  label: string;
  selected: string[];
  onChange: (ids: string[]) => void;
  items?: readonly PortfolioAssetSelectItem[];
  emptyHint?: string;
  searchable?: boolean;
  maxHeight?: number;
  headerAction?: ReactNode;
  dataOdId?: string;
}): React.ReactElement {
  const [query, setQuery] = useState('');

  const resolvedItems = useMemo<readonly PortfolioAssetSelectItem[]>(() => {
    if (items) return items;
    const metaMap = state.sources?.assetMeta ?? {};
    return (state.sources?.assets ?? []).map((asset) => {
      const meta = metaMap[asset.id];
      const badge = meta?.stateName
        ? meta.roleLabel
          ? `${meta.stateName} · ${meta.roleLabel}`
          : meta.stateName
        : meta?.roleLabel;
      const subtitle = meta?.ownerName;
      return {
        id: asset.id,
        label: asset.label,
        type: asset.type,
        ...(badge ? { badge } : {}),
        ...(subtitle ? { subtitle } : {}),
      };
    });
  }, [items, state.sources?.assets, state.sources?.assetMeta]);

  const showSearch = searchable ?? resolvedItems.length > 6;
  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!showSearch || !q) return resolvedItems;
    return resolvedItems.filter((item) => {
      const hay = `${item.label}\n${item.badge ?? ''}\n${item.subtitle ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [resolvedItems, showSearch, query]);

  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const toggle = (id: string, checked: boolean): void => {
    if (checked) {
      if (!selectedSet.has(id)) onChange([...selected, id]);
    } else if (selectedSet.has(id)) {
      onChange(selected.filter((item) => item !== id));
    }
  };

  return (
    <div className="pf-asset-select" data-od-id={dataOdId} role="group" aria-label={label}>
      <div className="pf-asset-select-head">
        <span className="pf-asset-select-title">{label}</span>
        {selected.length > 0 && <span className="tag ok">已选 {selected.length}</span>}
        {headerAction && <span className="pf-asset-select-action">{headerAction}</span>}
      </div>
      {showSearch && (
        <input
          type="search"
          className="pf-asset-select-search"
          placeholder={`搜索${label}…`}
          aria-label={`搜索${label}`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
      {resolvedItems.length === 0 ? (
        <p className="pf-asset-select-empty">{emptyHint ?? '暂无可选素材'}</p>
      ) : filteredItems.length === 0 ? (
        <p className="pf-asset-select-empty">没有匹配的素材</p>
      ) : (
        <div className="pf-asset-select-list" style={{ maxHeight }}>
          {filteredItems.map((item) => {
            const checked = selectedSet.has(item.id);
            return (
              <label
                key={item.id}
                className={`pf-asset-select-item${checked ? ' is-selected' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(event) => toggle(item.id, event.target.checked)}
                />
                {store && item.type === 'IMAGE' && (
                  <AssetSelectThumb store={store} id={item.id} label={item.label} />
                )}
                <span className="pf-asset-select-meta">
                  <strong title={item.label}>{item.label}</strong>
                  {(item.badge || item.subtitle) && (
                    <small>
                      {[item.subtitle, item.badge].filter(Boolean).join(' · ')}
                    </small>
                  )}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
