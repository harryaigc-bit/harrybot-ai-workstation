import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import type {
  SeriesPartPlan,
  SeriesPlatform,
  WorkSeriesBibleDto,
  WorkSeriesSummaryDto,
} from '@hairuibo/ipc-contracts';
import { readWorkPackPart } from '../../shared/work-pack';
import { Icon } from '../shell/Icon';
import { onSeriesBibleChanged, useActiveWorkContext } from '../shell/active-work-context';
import { onStructureChanged } from '../shell/structure-events';
import { WorkCover } from './WorkCover';
import './unified-work-nav.css';

export interface UnifiedNavWorkItem {
  readonly id: string;
  readonly title: string;
  readonly category: SeriesPlatform | null;
  readonly badgeText?: string;
  readonly isReady?: boolean;
  readonly isOccupied?: boolean;
}

export interface UnifiedWorkNavigatorProps {
  readonly projectId: string | null;
  readonly works: readonly UnifiedNavWorkItem[];
  readonly activeWorkId: string | null;
  readonly activePackName?: string | null;
  readonly platform?: SeriesPlatform;
  readonly forceRootList?: boolean;
  readonly includeUnassignedInRoot?: boolean;
  readonly readOnly?: boolean;
  readonly compact?: boolean;
  readonly showPlatformSwitch?: boolean;
  readonly showCreateButton?: boolean;
  readonly onPlatformChange?: (platform: SeriesPlatform) => void;
  readonly onOpenPack?: (seriesName: string, platform: SeriesPlatform) => void;
  readonly onClosePack?: () => void;
  readonly onSelectWork: (
    workId: string,
    meta: { readonly platform: SeriesPlatform; readonly packName: string | null },
  ) => void;
  readonly onOpenSeriesBible?: (seriesName: string, platform: SeriesPlatform) => void;
  readonly onMaterializePart?: (
    seriesName: string,
    platform: SeriesPlatform,
    ordinal: number,
  ) => void;
  readonly onCreateWork?: (activePack?: {
    readonly name: string;
    readonly nextOrdinal: number;
    readonly category: SeriesPlatform;
  }) => void;
  readonly onContextMenuWork?: (event: MouseEvent, workId: string) => void;
  readonly onBackFromWork?: () => void;
  readonly children?: ReactNode;
}

function padOrdinal(ordinal: number): string {
  return String(ordinal).padStart(2, '0');
}

export function UnifiedWorkNavigator({
  projectId,
  works,
  activeWorkId,
  activePackName: controlledPackName,
  platform: controlledPlatform,
  forceRootList = false,
  includeUnassignedInRoot = false,
  readOnly = false,
  compact = false,
  showPlatformSwitch = true,
  showCreateButton = true,
  onPlatformChange,
  onOpenPack,
  onClosePack,
  onSelectWork,
  onOpenSeriesBible,
  onMaterializePart,
  onCreateWork,
  onContextMenuWork,
  onBackFromWork,
  children,
}: UnifiedWorkNavigatorProps): React.ReactElement {
  const [ctx, setCtx] = useActiveWorkContext(projectId);
  const platform = controlledPlatform ?? ctx.platform;
  const activePackName = controlledPackName !== undefined ? controlledPackName : ctx.activePackName;

  const [query, setQuery] = useState('');
  const [seriesList, setSeriesList] = useState<readonly WorkSeriesSummaryDto[]>([]);
  const [activeBible, setActiveBible] = useState<WorkSeriesBibleDto | null>(null);
  const [hoveredOrdinal, setHoveredOrdinal] = useState<number | null>(null);
  const [jumpOpen, setJumpOpen] = useState(false);
  const jumpRef = useRef<HTMLDivElement | null>(null);

  const reloadSeriesList = useCallback(async () => {
    const api = window.hairuiboAPI.seriesBible;
    if (!projectId || !api) {
      setSeriesList([]);
      return;
    }
    try {
      const res = await api.LIST({ projectId });
      setSeriesList(res.records);
    } catch {
      // Keep previous list on transient IPC error.
    }
  }, [projectId]);

  useEffect(() => {
    void reloadSeriesList();
    const offBible = onSeriesBibleChanged((changedProjectId) => {
      if (!changedProjectId || changedProjectId === projectId) {
        void reloadSeriesList();
      }
    });
    const offStruct = onStructureChanged(() => {
      void reloadSeriesList();
    });
    return () => {
      offBible();
      offStruct();
    };
  }, [projectId, reloadSeriesList]);

  const activeWork = useMemo(
    () => (activeWorkId ? (works.find((w) => w.id === activeWorkId) ?? null) : null),
    [works, activeWorkId],
  );
  const activeWorkPackPart = useMemo(
    () => (activeWork ? readWorkPackPart(activeWork.title) : null),
    [activeWork],
  );
  const effectivePackName = activePackName ?? activeWorkPackPart?.name ?? null;
  const effectivePlatform: SeriesPlatform = activeWork?.category ?? platform;

  useEffect(() => {
    const api = window.hairuiboAPI.seriesBible;
    if (!projectId || !effectivePackName || !api) {
      setActiveBible(null);
      return;
    }
    let cancelled = false;
    void api
      .GET({ projectId, platform: effectivePlatform, seriesName: effectivePackName })
      .then((res) => {
        if (!cancelled) setActiveBible(res.record);
      })
      .catch(() => {
        if (!cancelled) setActiveBible(null);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, effectivePlatform, effectivePackName, seriesList]);

  useEffect(() => {
    if (!jumpOpen) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setJumpOpen(false);
    };
    const onPointerDown = (e: globalThis.MouseEvent): void => {
      if (jumpRef.current && !jumpRef.current.contains(e.target as Node)) {
        setJumpOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [jumpOpen]);

  const countByPlatform = useMemo(() => {
    const movieSeries = new Set<string>();
    const dramaSeries = new Set<string>();
    let movieStandalone = 0;
    let dramaStandalone = 0;

    for (const s of seriesList) {
      if (s.platform === 'MOVIE') movieSeries.add(s.seriesName);
      else dramaSeries.add(s.seriesName);
    }

    for (const w of works) {
      const cat: SeriesPlatform | null = w.category ?? (includeUnassignedInRoot ? 'MOVIE' : null);
      if (!cat) continue;
      const part = readWorkPackPart(w.title);
      if (part) {
        if (cat === 'MOVIE') movieSeries.add(part.name);
        else dramaSeries.add(part.name);
      } else if (cat === 'MOVIE') {
        movieStandalone += 1;
      } else {
        dramaStandalone += 1;
      }
    }

    return {
      MOVIE: movieSeries.size + movieStandalone,
      SHORT_DRAMA: dramaSeries.size + dramaStandalone,
    };
  }, [works, seriesList, includeUnassignedInRoot]);

  const rootItems = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const seriesMap = new Map<
      string,
      {
        seriesName: string;
        targetPartsCount: number;
        materializedCount: number;
        totalMinutes: number | null;
        members: UnifiedNavWorkItem[];
      }
    >();
    const standalone: UnifiedNavWorkItem[] = [];

    for (const summary of seriesList) {
      if (summary.platform !== platform) continue;
      seriesMap.set(summary.seriesName, {
        seriesName: summary.seriesName,
        targetPartsCount: summary.targetPartsCount,
        materializedCount: summary.materializedCount,
        totalMinutes: summary.totalTargetMinutes,
        members: [],
      });
    }

    for (const w of works) {
      const matchesPlatform =
        w.category === platform ||
        (includeUnassignedInRoot && w.category === null && platform === 'MOVIE');
      if (!matchesPlatform) continue;

      const part = readWorkPackPart(w.title);
      if (part) {
        const entry = seriesMap.get(part.name) ?? {
          seriesName: part.name,
          targetPartsCount: part.ordinal,
          materializedCount: 0,
          totalMinutes: null,
          members: [],
        };
        entry.members.push(w);
        entry.materializedCount = Math.max(entry.materializedCount, entry.members.length);
        entry.targetPartsCount = Math.max(
          entry.targetPartsCount,
          entry.members.length,
          part.ordinal,
        );
        seriesMap.set(part.name, entry);
      } else {
        standalone.push(w);
      }
    }

    const seriesCards = Array.from(seriesMap.values()).filter(
      (s) => !needle || s.seriesName.toLowerCase().includes(needle),
    );
    const soloRows = standalone.filter((w) => !needle || w.title.toLowerCase().includes(needle));
    return { seriesCards, soloRows };
  }, [works, seriesList, platform, includeUnassignedInRoot, query]);

  const packTiles = useMemo(() => {
    if (!effectivePackName) return [];
    const workByOrdinal = new Map<number, UnifiedNavWorkItem>();
    for (const w of works) {
      const cat: SeriesPlatform = w.category ?? 'MOVIE';
      if (cat !== effectivePlatform) continue;
      const part = readWorkPackPart(w.title);
      if (part && part.name === effectivePackName) {
        workByOrdinal.set(part.ordinal, w);
      }
    }
    const planMap = new Map<number, SeriesPartPlan>();
    for (const p of activeBible?.partsPlan ?? []) {
      planMap.set(p.ordinal, p);
    }
    const maxOrdinal = Math.max(
      1,
      activeBible?.targetPartsCount ?? 0,
      ...Array.from(workByOrdinal.keys()),
      ...Array.from(planMap.keys()),
    );
    const list: Array<{
      ordinal: number;
      subtitle: string;
      targetMinutes: number | null;
      work: UnifiedNavWorkItem | null;
      status: 'ready' | 'occupied' | 'planned';
    }> = [];
    for (let ordinal = 1; ordinal <= maxOrdinal; ordinal += 1) {
      const w = workByOrdinal.get(ordinal) ?? null;
      const plan = planMap.get(ordinal);
      const parsed = w ? readWorkPackPart(w.title) : null;
      const status: 'ready' | 'occupied' | 'planned' = w
        ? w.isReady
          ? 'ready'
          : 'occupied'
        : 'planned';
      list.push({
        ordinal,
        subtitle: parsed?.subtitle || plan?.subtitle || '',
        targetMinutes: plan?.targetMinutes ?? null,
        work: w,
        status,
      });
    }
    return list;
  }, [effectivePackName, effectivePlatform, works, activeBible]);

  const activeTile = useMemo(() => {
    if (hoveredOrdinal !== null) {
      return packTiles.find((t) => t.ordinal === hoveredOrdinal) ?? packTiles[0] ?? null;
    }
    if (activeWorkId) {
      return packTiles.find((t) => t.work?.id === activeWorkId) ?? packTiles[0] ?? null;
    }
    return packTiles[0] ?? null;
  }, [hoveredOrdinal, activeWorkId, packTiles]);

  const handlePlatformSwitch = (nextPlatform: SeriesPlatform): void => {
    setCtx({
      platform: nextPlatform,
      activePackName: null,
      activeWorkId: null,
      viewMode: 'WORK',
    });
    onPlatformChange?.(nextPlatform);
  };

  const handleOpenPack = (seriesName: string): void => {
    setCtx({
      platform,
      activePackName: seriesName,
      activeWorkId: null,
      viewMode: 'SERIES_BIBLE',
    });
    onOpenPack?.(seriesName, platform);
  };

  const handleClosePack = (): void => {
    setCtx({
      activePackName: null,
      activeWorkId: null,
      viewMode: 'WORK',
    });
    onClosePack?.();
  };

  const handlePickTile = (tile: (typeof packTiles)[number]): void => {
    setJumpOpen(false);
    if (tile.work) {
      setCtx({
        platform: effectivePlatform,
        activePackName: effectivePackName,
        activeWorkId: tile.work.id,
        viewMode: 'WORK',
      });
      onSelectWork(tile.work.id, {
        platform: effectivePlatform,
        packName: effectivePackName,
      });
      return;
    }
    if (effectivePackName) {
      if (onMaterializePart) {
        onMaterializePart(effectivePackName, effectivePlatform, tile.ordinal);
      } else {
        setCtx({
          platform: effectivePlatform,
          activePackName: effectivePackName,
          activeWorkId: null,
          viewMode: 'SERIES_BIBLE',
        });
        onOpenSeriesBible?.(effectivePackName, effectivePlatform);
      }
    }
  };

  // State 3: Single-work immersive (when an activeWorkId is selected and not forcing root list)
  if (!forceRootList && activeWorkId && activeWork) {
    const partLabel = activeWorkPackPart
      ? `第${padOrdinal(activeWorkPackPart.ordinal)}部${
          activeWorkPackPart.subtitle ? `·${activeWorkPackPart.subtitle}` : ''
        }`
      : activeWork.title;
    return (
      <div className={`uwn-root${compact ? ' is-compact' : ''}`}>
        {effectivePackName ? (
          <div className="uwn-jump-wrap" ref={jumpRef}>
            <button
              type="button"
              className="uwn-jump-pill"
              data-od-id="uwn-series-jump-pill"
              onClick={() => setJumpOpen((prev) => !prev)}
            >
              <span aria-hidden="true">📚</span>
              <span className="uwn-jump-label">
                {effectivePackName} ▸ {partLabel}
              </span>
              <span aria-hidden="true">▾</span>
            </button>
            {jumpOpen && (
              <div className="uwn-jump-popover" role="dialog" aria-label="快速切换分部">
                <div className="uwn-part-grid">
                  {packTiles.map((tile) => (
                    <button
                      key={tile.ordinal}
                      type="button"
                      className={`uwn-part-tile${tile.status === 'planned' ? ' is-planned' : ''}${
                        tile.work?.id === activeWorkId ? ' is-selected' : ''
                      }`}
                      onMouseEnter={() => setHoveredOrdinal(tile.ordinal)}
                      onFocus={() => setHoveredOrdinal(tile.ordinal)}
                      onClick={() => handlePickTile(tile)}
                    >
                      <span>{padOrdinal(tile.ordinal)}</span>
                      {tile.status !== 'planned' && (
                        <span className={`uwn-part-dot is-${tile.status}`} aria-hidden="true" />
                      )}
                    </button>
                  ))}
                </div>
                {activeTile && (
                  <div className="uwn-part-status-bar">
                    第 {padOrdinal(activeTile.ordinal)} 部
                    {activeTile.subtitle ? ` · ${activeTile.subtitle}` : ''}
                    {activeTile.targetMinutes ? ` (${activeTile.targetMinutes}m)` : ''}
                    {activeTile.work ? ' · 已立项' : ' · 规划槽位'}
                  </div>
                )}
                <button
                  type="button"
                  className="uwn-bible-entry"
                  style={{ margin: 0 }}
                  onClick={() => {
                    setJumpOpen(false);
                    setCtx({
                      platform: effectivePlatform,
                      activePackName: effectivePackName,
                      activeWorkId: null,
                      viewMode: 'SERIES_BIBLE',
                    });
                    onOpenSeriesBible?.(effectivePackName, effectivePlatform);
                  }}
                >
                  <span className="uwn-bible-title">🌐 回到系列总纲</span>
                </button>
                {onBackFromWork && (
                  <button
                    type="button"
                    className="uwn-back-btn"
                    onClick={() => {
                      setJumpOpen(false);
                      onBackFromWork();
                    }}
                  >
                    ‹ 返回全部作品
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          onBackFromWork && (
            <div className="uwn-pack-header">
              <button
                type="button"
                className="uwn-back-btn"
                data-od-id="uwn-back-to-works"
                onClick={onBackFromWork}
              >
                <Icon name="chevL" size={13} />
                全部作品
              </button>
              <span className="uwn-pack-title">{activeWork.title}</span>
            </div>
          )
        )}
        {children && <div className="uwn-children">{children}</div>}
      </div>
    );
  }

  // State 2: Series Master view (pack open, no single work selected)
  if (!forceRootList && effectivePackName) {
    const nextOrdinal = (packTiles.at(-1)?.ordinal ?? 0) + 1;
    return (
      <div className={`uwn-root${compact ? ' is-compact' : ''}`}>
        <div className="uwn-pack-header">
          <button
            type="button"
            className="uwn-back-btn"
            data-od-id="uwn-back-all-works"
            onClick={handleClosePack}
          >
            <Icon name="chevL" size={13} />
            返回全部作品
          </button>
          <span className="uwn-pack-title">{effectivePackName}</span>
          {showCreateButton && onCreateWork && (
            <button
              type="button"
              className="uwn-icon-btn"
              disabled={readOnly}
              data-od-id="uwn-add-part"
              title="追加分部"
              aria-label="追加分部"
              onClick={() =>
                onCreateWork({
                  name: effectivePackName,
                  nextOrdinal,
                  category: effectivePlatform,
                })
              }
            >
              <Icon name="plus" size={13} />
            </button>
          )}
        </div>

        <button
          type="button"
          className={`uwn-bible-entry${ctx.viewMode === 'SERIES_BIBLE' ? ' is-active' : ''}`}
          data-od-id="uwn-series-bible-entry"
          onClick={() => {
            setCtx({
              platform: effectivePlatform,
              activePackName: effectivePackName,
              activeWorkId: null,
              viewMode: 'SERIES_BIBLE',
            });
            onOpenSeriesBible?.(effectivePackName, effectivePlatform);
          }}
        >
          <span className="uwn-bible-title">🌐 系列总纲与共享底座</span>
          <span className="uwn-bible-sub">分卷总纲 · 共享世界观 · 跨部演员</span>
        </button>

        <div className="uwn-matrix-wrap">
          <div className="uwn-part-grid" role="grid" aria-label={`${effectivePackName}分部矩阵`}>
            {packTiles.map((tile) => (
              <button
                key={tile.ordinal}
                type="button"
                className={`uwn-part-tile${tile.status === 'planned' ? ' is-planned' : ''}`}
                data-od-id={`uwn-part-${tile.ordinal}`}
                onMouseEnter={() => setHoveredOrdinal(tile.ordinal)}
                onFocus={() => setHoveredOrdinal(tile.ordinal)}
                onClick={() => handlePickTile(tile)}
                onContextMenu={(e) => {
                  if (tile.work && onContextMenuWork) onContextMenuWork(e, tile.work.id);
                }}
              >
                <span>{padOrdinal(tile.ordinal)}</span>
                {tile.status !== 'planned' && (
                  <span className={`uwn-part-dot is-${tile.status}`} aria-hidden="true" />
                )}
              </button>
            ))}
          </div>
          {activeTile && (
            <div className="uwn-part-status-bar" data-od-id="uwn-part-hover-status">
              第 {padOrdinal(activeTile.ordinal)} 部
              {activeTile.subtitle ? ` · ${activeTile.subtitle}` : ''}
              {activeTile.targetMinutes ? ` (${activeTile.targetMinutes}m)` : ''}
              {activeTile.work
                ? activeTile.status === 'ready'
                  ? ' · 已成片/开工'
                  : ' · 已立项'
                : ' · 规划槽位（点击立项）'}
            </div>
          )}
        </div>
        {children && <div className="uwn-children">{children}</div>}
      </div>
    );
  }

  // State 1: Platform Root
  return (
    <div className={`uwn-root${compact ? ' is-compact' : ''}`}>
      <div className="uwn-toolbar">
        {showPlatformSwitch && (
          <div className="uwn-platform-seg" role="tablist" aria-label="创作台切换">
            <button
              type="button"
              role="tab"
              aria-selected={platform === 'MOVIE'}
              data-od-id="uwn-plat-movie"
              className={`uwn-platform-btn${platform === 'MOVIE' ? ' is-active' : ''}`}
              onClick={() => handlePlatformSwitch('MOVIE')}
            >
              <span>电影台</span>
              <span className="uwn-platform-count">{countByPlatform.MOVIE}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={platform === 'SHORT_DRAMA'}
              data-od-id="uwn-plat-short-drama"
              className={`uwn-platform-btn${platform === 'SHORT_DRAMA' ? ' is-active' : ''}`}
              onClick={() => handlePlatformSwitch('SHORT_DRAMA')}
            >
              <span>短剧台</span>
              <span className="uwn-platform-count">{countByPlatform.SHORT_DRAMA}</span>
            </button>
          </div>
        )}

        <div className="uwn-search-row">
          <div className="uwn-search-wrap">
            <Icon name="search" size={13} />
            <input
              type="search"
              className="uwn-search-input"
              placeholder="搜索系列或作品…"
              aria-label="搜索系列或作品"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {showCreateButton && onCreateWork && (
            <button
              type="button"
              className="uwn-icon-btn"
              data-od-id="uwn-create-work"
              disabled={readOnly}
              title={readOnly ? '当前项目只读，无法新建' : '新建作品或系列合集'}
              aria-label="新建作品或系列合集"
              onClick={() => onCreateWork(undefined)}
            >
              <Icon name="plus" size={14} />
            </button>
          )}
        </div>
      </div>

      <div className="uwn-list" role="list" aria-label="作品与系列列表">
        {rootItems.seriesCards.map((series) => {
          const pct =
            series.targetPartsCount > 0
              ? Math.min(
                  100,
                  Math.round((series.materializedCount / series.targetPartsCount) * 100),
                )
              : 0;
          return (
            <button
              key={`series:${series.seriesName}`}
              type="button"
              className="uwn-series-card"
              data-od-id={`uwn-series-${series.seriesName}`}
              onClick={() => handleOpenPack(series.seriesName)}
            >
              <div className="uwn-series-top">
                <span aria-hidden="true">📚</span>
                <span className="uwn-series-name">{series.seriesName}</span>
                <Icon name="chevR" size={13} />
              </div>
              <div className="uwn-series-sub">
                {series.materializedCount}/{series.targetPartsCount} 部
                {series.totalMinutes ? ` · ${series.totalMinutes} 分钟` : ''}
              </div>
              <div className="uwn-progress-track" aria-hidden="true">
                <div className="uwn-progress-fill" style={{ width: `${pct}%` }} />
              </div>
            </button>
          );
        })}

        {rootItems.soloRows.map((w) => (
          <button
            key={w.id}
            type="button"
            className={`uwn-work-row${activeWorkId === w.id ? ' is-selected' : ''}`}
            data-od-id={`work-${w.id}`}
            aria-selected={activeWorkId === w.id}
            onClick={() => {
              setCtx({
                platform: w.category ?? platform,
                activePackName: null,
                activeWorkId: w.id,
                viewMode: 'WORK',
              });
              onSelectWork(w.id, {
                platform: w.category ?? platform,
                packName: null,
              });
            }}
            onContextMenu={(e) => onContextMenuWork?.(e, w.id)}
          >
            <WorkCover projectId={projectId ?? ''} storyId={w.id} title={w.title} />
            <span className="uwn-work-title">{w.title}</span>
            {w.badgeText && <span className="uwn-work-badge">{w.badgeText}</span>}
          </button>
        ))}

        {rootItems.seriesCards.length === 0 && rootItems.soloRows.length === 0 && (
          <div className="uwn-empty">
            {query.trim() ? '没有匹配的系列或作品。' : '当前平台下还没有作品或系列。'}
          </div>
        )}
      </div>
    </div>
  );
}
