/**
 * The reference library's pages: the status panel and the twelve library cards (inside the 数据库 home), a library's views
 * with their keyword box, filters and picture grid, and the entry dialog. Pictures: the thumbnail in lists (lazy), the
 * full image in the dialog; a remote picture is a link that opens outside the app; a picture that is missing is simply
 * not shown. Long text keeps its line breaks. Source / credit / licence sit in small print at the bottom of an entry.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  ReferenceDetailBlock,
  ReferenceDetailField,
  ReferenceEntrySummary,
  ReferenceImage,
  ReferenceLibraryDefinition,
} from '@hairuibo/ipc-contracts';
import { Dialog } from '../../shell/Dialog';
import { useFeedback } from '../../shell/FeedbackProvider';
import { Icon } from '../../shell/Icon';
import type { IconName } from '../../shell/icons.data';
import { PAGE_SIZE, nodeAt, useReferenceLibrary } from './ReferenceLibraryProvider';
import type { SourcePill } from './ReferenceLibraryProvider';
import './reference-library.css';

type DensityMode = 'large' | 'compact' | 'list';
const DENSITY_KEY = 'hairuibo.database.density';
const FAVORITES_KEY = 'hairuibo.database.favorites';

function readDensity(): DensityMode {
  try {
    const v = localStorage.getItem(DENSITY_KEY);
    if (v === 'compact' || v === 'list') return v;
  } catch {
    /* Optional */
  }
  return 'large';
}

function readFavorites(): ReadonlySet<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? 'null');
    if (Array.isArray(parsed)) return new Set(parsed.filter((x): x is string => typeof x === 'string'));
  } catch {
    /* Optional */
  }
  return new Set();
}

function writeFavorites(next: ReadonlySet<string>): void {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify([...next]));
  } catch {
    /* Optional */
  }
}

const LIBRARY_ICONS: Readonly<Record<string, IconName>> = {
  ACTION: 'play',
  EXPRESSION: 'smile',
  SCENE: 'scene',
  SHOT: 'video',
  LIGHTING: 'star',
  COSTUME: 'layers',
  PROP: 'cube',
  SOUND: 'audio',
  IDIOM: 'chat',
  DIALOGUE: 'comment',
};
export const iconOf = (id: string): IconName => LIBRARY_ICONS[id] ?? 'db';

const DIRECTORY_SOURCES = {
  environment: '环境变量',
  saved: '已选择的目录',
  default: '默认目录',
} as const;

/** A picture of the package, or a link for a remote one, or nothing (no broken-picture icon). */
export function PictureBox({
  image,
  alt,
  className,
  omitEmpty = false,
}: {
  readonly image: ReferenceImage | null;
  readonly alt: string;
  readonly className?: string;
  /** Cards: no picture (or a broken one, or only a remote address) means NO picture box at all — never a grey placeholder. */
  readonly omitEmpty?: boolean;
}): React.ReactElement | null {
  const [failed, setFailed] = useState(false);
  if (omitEmpty && (image?.kind !== 'local' || failed)) return null;
  if (image?.kind === 'local' && !failed)
    return (
      <span className={`ref-pic${className ? ` ${className}` : ''}`}>
        <img
          src={image.url}
          alt={alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailed(true)}
        />
      </span>
    );
  if (image?.kind === 'remote')
    return (
      <span className={`ref-pic remote${className ? ` ${className}` : ''}`}>
        <a href={image.url} target="_blank" rel="noreferrer noopener" title={image.url}>
          <Icon name="external" size={16} />
          外链图片 · {image.host}
        </a>
      </span>
    );
  return (
    <span className={`ref-pic empty${className ? ` ${className}` : ''}`} aria-hidden="true">
      <Icon name="image" size={22} />
    </span>
  );
}

// ------------------------------------------------------------------ status

export function ReferenceStatusPanel(): React.ReactElement | null {
  const ref = useReferenceLibrary();
  const { status } = ref;
  if (status === null) return null;
  const ready = status.state === 'ready';
  const { update } = ref;
  const available = update.state === 'available' ? update.version : undefined;
  const checking = update.state === 'checking';
  const busy = ref.downloading || checking;
  const updateMessage = available
    ? `发现资料库 v${available}`
    : update.state === 'current'
      ? '已是最新版本'
      : update.state === 'updated'
        ? '资料库已更新'
        : null;
  return (
    <div
      className={`pstate ${ready ? '' : 'bad'} ref-status`}
      data-od-id="reference-status"
      role="status"
    >
      {ready ? (
        <>
          <b>资料库 v{status.version ?? '？'}</b>
          {' · '}共 {status.totalRows?.toLocaleString('zh-CN') ?? '？'} 条
        </>
      ) : (
        <>
          <b>{status.state === 'invalid' ? '资料库数据包不可用' : '还没有资料库数据包'}</b>
          <div>{status.message}</div>
        </>
      )}
      <div className="muted ref-dir">
        {DIRECTORY_SOURCES[status.directorySource]}：<code>{status.directory}</code>
      </div>
      <div className="row-flex" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
        {status.directorySource !== 'environment' && (
          <button
            type="button"
            className={`btn ${available ? 'btn-primary' : 'btn-secondary'} sm`}
            data-od-id="reference-update"
            disabled={busy}
            onClick={() => void (available ? ref.download(available) : ref.checkUpdate())}
          >
            <Icon name={available ? 'download' : 'refresh'} size={15} />
            {ref.downloading ? '正在更新…' : checking ? '检查中…' : available ? '立即更新' : '检查更新'}
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary sm"
          data-od-id="reference-choose"
          disabled={busy}
          onClick={() => void ref.chooseDirectory()}
        >
          <Icon name="folder" size={15} />
          选择资料库目录
        </button>
        {status.directorySource === 'saved' && (
          <button
            type="button"
            className="btn btn-ghost sm"
            data-od-id="reference-reset"
            disabled={busy}
            onClick={() => void ref.resetDirectory()}
          >
            恢复默认目录
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost sm"
          data-od-id="reference-reload"
          disabled={busy}
          onClick={() => void ref.reload()}
        >
          <Icon name="refresh" size={15} />
          重新读取
        </button>
        {ready && (
          <button
            type="button"
            className="btn btn-ghost sm"
            data-od-id="reference-verify"
            disabled={busy}
            onClick={() => void ref.verify()}
          >
            <Icon name="check" size={15} />
            校验数据包
          </button>
        )}
      </div>
      {!busy && !ref.message && updateMessage && (
        <div className="muted" role="status" data-od-id="reference-update-status">
          {updateMessage}
        </div>
      )}
      {ref.verification && (
        <div
          className={`ref-verify${ref.verification.ok ? ' ok' : ' bad'}`}
          data-od-id="reference-verification"
          role="status"
        >
          {ref.verification.ok ? '校验通过' : '校验失败'}
        </div>
      )}
      {ref.message && (
        <div className="muted" role="alert">
          {ref.message}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ home bar

/** One compact line at the top of the 数据库 home: the package status, its settings, and a search across the libraries. */
export function ReferenceHomeBar(): React.ReactElement | null {
  const ref = useReferenceLibrary();
  const [settings, setSettings] = useState(false);
  const [text, setText] = useState('');
  const { status } = ref;
  if (status === null) return null;
  const ready = status.state === 'ready';
  const canDownload = !ready && status.directorySource !== 'environment';
  return (
    <section className="ref-bar" data-od-id="reference-bar" aria-label="资料库">
      <div className="ref-bar-row">
        <span
          className={`ref-bar-status${ready ? '' : ' bad'}`}
          data-od-id="reference-bar-status"
          role="status"
        >
          <i className="ref-dot" aria-hidden="true" />
          {ready
            ? `资料库 v${status.version ?? '？'} · 共 ${status.totalRows?.toLocaleString('zh-CN') ?? '？'} 条`
            : status.state === 'invalid'
              ? '资料库数据包不可用'
              : '还没有资料库数据包'}
        </span>
        {canDownload && (
          <button
            type="button"
            className="btn btn-primary sm"
            data-od-id="reference-download"
            disabled={ref.downloading}
            onClick={() => void ref.download()}
          >
            <Icon name="download" size={15} />
            {ref.downloading ? '正在下载并安装…' : '一键下载资料库'}
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost sm"
          data-od-id="reference-settings"
          disabled={ref.downloading}
          onClick={() => setSettings(true)}
        >
          <Icon name="sliders" size={15} />
          {ready ? '资料库设置' : '选择资料库目录'}
        </button>
        {ready && (
          <form
            className="ref-search"
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              ref.runSearch(text);
            }}
          >
            <span className="ref-searchbox">
              <Icon name="search" size={15} />
              <input
                className="input"
                type="search"
                placeholder="跨库搜索：动作、服装、发型、场景……（3 个字以上用全文检索）"
                aria-label="跨库搜索"
                data-od-id="reference-search"
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  if (event.target.value.trim() === '') ref.clearSearch();
                }}
              />
            </span>
            <button type="submit" className="btn btn-secondary sm" disabled={text.trim() === ''}>
              <Icon name="search" size={15} />
              搜索
            </button>
          </form>
        )}
      </div>
      {!settings && !ready && ref.message && (
        <div className="muted" role="alert">{ref.message}</div>
      )}
      {ready && ref.search && <SearchResults />}
      {settings && (
        <Dialog
          title="资料库设置"
          onClose={() => setSettings(false)}
          dataOdId="reference-settings-dialog"
          footer={
            <button type="button" className="btn btn-secondary" onClick={() => setSettings(false)}>
              关闭
            </button>
          }
        >
          <ReferenceStatusPanel />
        </Dialog>
      )}
    </section>
  );
}

function SearchResults(): React.ReactElement {
  const ref = useReferenceLibrary();
  const result = ref.search;
  if (!result) return <></>;
  return (
    <div className="ref-results" data-od-id="reference-search-results">
      <div className="muted">
        “{result.query}” 共 {result.total} 条
        {result.mode === 'like' ? '（2 个字以内，用普通搜索）' : ''}
        {result.perTable.length > 0 &&
          ` · ${result.perTable.map((t) => `${labelOfTable(ref.libraries, t.table)} ${t.count}`).join(' · ')}`}
      </div>
      {result.hits.length === 0 ? (
        <div className="muted">没有找到。</div>
      ) : (
        <div className="ref-grid">
          {result.hits.map((hit) => (
            <button
              key={`${hit.table}:${hit.id}`}
              type="button"
              className="ref-card-btn"
              onClick={() => ref.openEntry(hit.table, hit.id)}
            >
              <PictureBox image={hit.image} alt="" />
              <span className="t">{hit.title}</span>
              <span className="s">
                {labelOfTable(ref.libraries, hit.table)}
                {hit.subtitle ? ` · ${hit.subtitle}` : ''}
              </span>
            </button>
          ))}
        </div>
      )}
      <EntryDialog overlay />
    </div>
  );
}

function labelOfTable(libraries: readonly ReferenceLibraryDefinition[], table: string): string {
  for (const library of libraries)
    for (const view of library.views) if (view.table === table) return view.label;
  return table;
}

// ------------------------------------------------------------------ a library

function EntryCard({
  entry,
  density,
  selected,
  favorite,
  onToggleFavorite,
  onOpenLocal,
  onBeforeOpen,
}: {
  readonly entry: ReferenceEntrySummary;
  readonly density: DensityMode;
  readonly selected: boolean;
  readonly favorite: boolean;
  readonly onToggleFavorite: (key: string) => void;
  readonly onOpenLocal?: (entryId: string) => void;
  readonly onBeforeOpen?: () => void;
}): React.ReactElement {
  const ref = useReferenceLibrary();
  const { toast } = useFeedback();
  const mine = entry.source === 'local';
  const favKey = `${entry.source}:${entry.table}:${entry.entryId ?? entry.id}`;
  const allTags = entry.tags.filter((tag) => !mine || tag !== '我的自建');
  const visibleTags = allTags.slice(0, 2);
  const overflowCount = Math.max(0, allTags.length - visibleTags.length);

  const copyQuick = (text: string, msg: string): void => {
    void navigator.clipboard?.writeText(text).then(
      () => toast(msg),
      () => toast(msg),
    );
  };

  return (
    <div
      className={`ref-card-wrap is-${density}${selected ? ' is-selected' : ''}`}
      data-card-key={favKey}
      data-table={entry.table}
    >
      <button
        type="button"
        className={`ref-card-btn${mine ? ' mine' : ''}${selected ? ' is-selected' : ''}`}
        data-od-id={
          mine ? `ref-local-${entry.entryId ?? ''}` : `ref-entry-${entry.table}-${entry.id}`
        }
        data-source={entry.source}
        aria-current={selected ? 'true' : undefined}
        onClick={() => {
          if (mine && entry.entryId !== null) onOpenLocal?.(entry.entryId);
          else {
            onBeforeOpen?.();
            ref.openEntry(entry.table, entry.id);
          }
        }}
      >
        {/* an entry without a picture is a typography card: no picture box, no placeholder */}
        <PictureBox image={entry.image} alt={entry.title} omitEmpty />
        <div className="ref-card-info">
          <span className="t">{entry.title}</span>
          {entry.subtitle && <span className="s">{entry.subtitle}</span>}
          <span className="tags">
            {mine ? <span className="tag solid">我的自建</span> : <span className="tag src">内置</span>}
            {visibleTags.map((tag) => (
              <span key={tag} className="tag" title={tag}>
                {tag}
              </span>
            ))}
            {overflowCount > 0 && (
              <span className="tag ref-tag-more" title={allTags.slice(2).join(' · ')}>
                +{overflowCount}
              </span>
            )}
          </span>
          {entry.snippet && <span className="x">{entry.snippet}</span>}
        </div>
      </button>
      <div className="ref-card-actions" aria-label="快捷操作">
        <button
          type="button"
          className="ref-qa-btn"
          title="复制 @ 引用名到剪贴板"
          onClick={(e) => {
            e.stopPropagation();
            copyQuick(`@${entry.title}`, `已复制 @${entry.title}`);
          }}
        >
          @ 引用
        </button>
        <button
          type="button"
          className="ref-qa-btn"
          title="复制条目描述"
          onClick={(e) => {
            e.stopPropagation();
            copyQuick(entry.snippet || entry.subtitle || entry.title, '已复制条目描述');
          }}
        >
          复制
        </button>
        <button
          type="button"
          className={`ref-qa-btn ref-qa-fav${favorite ? ' is-fav' : ''}`}
          aria-pressed={favorite}
          title={favorite ? '取消收藏' : '收藏'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(favKey);
          }}
        >
          {favorite ? '★' : '☆'}
        </button>
      </div>
    </div>
  );
}

const PILLS: readonly { readonly id: SourcePill; readonly label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'builtin', label: '内置资料库' },
  { id: 'local', label: '我的自建' },
];

/** 全部 | 内置资料库 | 我的自建 — the source filter inside one library. */
function SourcePills(): React.ReactElement {
  const ref = useReferenceLibrary();
  return (
    <div className="ref-pills" role="tablist" aria-label="内容来源" data-od-id="reference-pills">
      {PILLS.map((pill) => (
        <button
          key={pill.id}
          type="button"
          role="tab"
          className="chip"
          data-od-id={`reference-pill-${pill.id}`}
          aria-selected={ref.source === pill.id}
          aria-pressed={ref.source === pill.id}
          onClick={() => ref.setSource(pill.id)}
        >
          {pill.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The quick sub-category row of the page: single-line horizontally scrollable ribbon with subtle
 * scroll-forward arrow and quiet hover counts.
 */
function SubCategoryPills(): React.ReactElement | null {
  const ref = useReferenceLibrary();
  const stripRef = useRef<HTMLDivElement>(null);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const { tree, node, nav } = ref;
  const path = nav.category;
  const base = node !== null && node.children.length === 0 ? path.slice(0, -1) : path;
  const level =
    tree === null ? [] : base.length === 0 ? tree.categories : (nodeAt(tree, base)?.children ?? []);
  const levelCount = level.length;

  useEffect(() => {
    const el = stripRef.current;
    if (!el) {
      setCanScrollRight(false);
      return;
    }
    const update = (): void => {
      setCanScrollRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(update);
      observer.observe(el);
    }
    return () => {
      el.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [levelCount, tree?.id, path.join('/')]);

  if (tree === null) return null;
  if (level.length === 0 || (base.length > 0 && level.length === 0)) return null;
  const parentName = base.length === 0 ? '全部' : (base[base.length - 1] ?? '全部');
  const parentNode = base.length === 0 ? null : nodeAt(tree, base);
  const parentTotal =
    parentNode === null
      ? tree.builtinCount + tree.localCount
      : parentNode.builtinCount + parentNode.localCount;
  const atBase = path.length === base.length;
  return (
    <div className="ref-subpills-wrap">
      <div
        ref={stripRef}
        className="ref-subpills"
        role="tablist"
        aria-label="子分类"
        data-od-id="reference-subpills"
      >
        <button
          type="button"
          role="tab"
          className="chip"
          data-od-id="refpill-all"
          aria-selected={atBase}
          onClick={() => ref.setCategory(base)}
        >
          {base.length === 0 ? '全部' : `全部 · ${parentName}`}
          <span className="sub"> {parentTotal.toLocaleString('zh-CN')}</span>
        </button>
        {level.map((child) => {
          const selected = !atBase && child.name === path[base.length];
          return (
            <button
              key={child.name}
              type="button"
              role="tab"
              className="chip"
              data-od-id={`refpill-${child.name}`}
              aria-selected={selected}
              onClick={() => ref.setCategory([...base, child.name])}
            >
              {child.name}
              <span className="sub">
                {' '}
                {(child.builtinCount + child.localCount).toLocaleString('zh-CN')}
              </span>
            </button>
          );
        })}
      </div>
      {canScrollRight && (
        <button
          type="button"
          className="ref-subpills-next"
          aria-label="向右查看更多子分类"
          onClick={() => stripRef.current?.scrollBy?.({ left: 200, behavior: 'smooth' })}
        >
          ›
        </button>
      )}
    </div>
  );
}

const DENSITY_OPTIONS: readonly { readonly id: DensityMode; readonly label: string }[] = [
  { id: 'large', label: '大卡' },
  { id: 'compact', label: '紧凑' },
  { id: 'list', label: '列表' },
];

export function ReferenceLibraryPanel({
  header,
  onOpenLocal,
  canCreate = false,
}: {
  readonly header?: React.ReactNode;
  readonly onOpenLocal?: (entryId: string) => void;
  /** The library accepts entries of the user's own (the empty 我的自建 page says how to add one). */
  readonly canCreate?: boolean;
}): React.ReactElement {
  const ref = useReferenceLibrary();
  const { library, view, listing } = ref;
  const queryRef = useRef<HTMLInputElement>(null);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const cardRectsRef = useRef<Map<string, { left: number; top: number }>>(new Map());
  const hasInspector = ref.selected !== null;
  const prevHasInspectorRef = useRef(hasInspector);
  const [exitingInspector, setExitingInspector] = useState(false);
  const [density, setDensity] = useState<DensityMode>(readDensity);
  const [favorites, setFavorites] = useState<ReadonlySet<string>>(readFavorites);

  const captureCardRects = useCallback((): void => {
    const grid = gridRef.current;
    if (!grid) return;
    const next = new Map<string, { left: number; top: number }>();
    grid.querySelectorAll<HTMLElement>('[data-card-key]').forEach((el) => {
      const k = el.dataset['cardKey'];
      if (!k) return;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) next.set(k, { left: r.left, top: r.top });
    });
    if (next.size > 0) cardRectsRef.current = next;
  }, []);

  const changeDensity = (next: DensityMode): void => {
    captureCardRects();
    setDensity(next);
    try {
      localStorage.setItem(DENSITY_KEY, next);
    } catch {
      /* Optional */
    }
  };

  const toggleFavorite = useCallback((key: string): void => {
    setFavorites((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      writeFavorites(next);
      return next;
    });
  }, []);

  useEffect(() => {
    // Keep last-known card screen coords fresh while scrolling so Cmd+K or keyboard opens animate smoothly
    const scrollEl = mainScrollRef.current;
    if (!scrollEl) return;
    let raf = 0;
    const onScroll = (): void => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        captureCardRects();
      });
    };
    scrollEl.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scrollEl.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [captureCardRects]);

  useLayoutEffect(() => {
    const wasOpen = prevHasInspectorRef.current;
    prevHasInspectorRef.current = hasInspector;
    let exitTimer: number | undefined;
    if (wasOpen && !hasInspector) {
      setExitingInspector(true);
      exitTimer = window.setTimeout(() => setExitingInspector(false), 260);
    } else if (hasInspector) {
      setExitingInspector(false);
    }

    const grid = gridRef.current;
    const prev = cardRectsRef.current;
    if (!grid || prev.size === 0) {
      return () => {
        if (exitTimer !== undefined) window.clearTimeout(exitTimer);
      };
    }

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reduced) {
      captureCardRects();
      return () => {
        if (exitTimer !== undefined) window.clearTimeout(exitTimer);
      };
    }

    const moved: { el: HTMLElement; dx: number; dy: number }[] = [];
    grid.querySelectorAll<HTMLElement>('[data-card-key]').forEach((el) => {
      const k = el.dataset['cardKey'];
      if (!k) return;
      const before = prev.get(k);
      if (!before) return;
      const after = el.getBoundingClientRect();
      if (after.width <= 0 || after.height <= 0) return;
      const dx = before.left - after.left;
      const dy = before.top - after.top;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        moved.push({ el, dx, dy });
      }
    });

    if (moved.length === 0) {
      captureCardRects();
      return () => {
        if (exitTimer !== undefined) window.clearTimeout(exitTimer);
      };
    }

    for (const { el, dx, dy } of moved) {
      el.style.transition = 'none';
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      el.style.willChange = 'transform';
    }
    // Single forced reflow to commit inverted transforms before transitioning back
    void grid.offsetHeight;

    let cleanTimer = 0;
    const rafId = requestAnimationFrame(() => {
      moved.forEach(({ el }, idx) => {
        const delay = Math.min(idx, 12) * 14;
        el.style.transition = `transform 360ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms`;
        el.style.transform = 'translate3d(0, 0, 0)';
      });
      cleanTimer = window.setTimeout(() => {
        for (const { el } of moved) {
          el.style.transition = '';
          el.style.transform = '';
          el.style.willChange = '';
        }
        captureCardRects();
      }, 560);
    });

    return () => {
      cancelAnimationFrame(rafId);
      if (cleanTimer) window.clearTimeout(cleanTimer);
      if (exitTimer !== undefined) window.clearTimeout(exitTimer);
      for (const { el } of moved) {
        el.style.transition = '';
        el.style.transform = '';
        el.style.willChange = '';
      }
    };
  }, [hasInspector, density, captureCardRects]);

  useEffect(() => {
    const id = requestAnimationFrame(captureCardRects);
    return () => cancelAnimationFrame(id);
  }, [listing?.page, listing?.entries, ref.query, ref.source, ref.filters, ref.nav.category, captureCardRects]);

  useEffect(() => {
    if (!ref.active) return;
    // "/" jumps to the search box of the page, like most search-first apps
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (target?.isContentEditable) return;
      event.preventDefault();
      queryRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ref.active]);

  if (library === null || view === null)
    return (
      <>
        {header}
        <ReferenceStatusPanel />
      </>
    );
  const pages = listing === null ? 0 : Math.max(1, Math.ceil(listing.total / PAGE_SIZE));
  const filtered = Object.values(ref.filters).some((values) => values.length > 0);
  const narrowed = filtered || ref.query !== '';
  const emptyText =
    ref.source === 'local'
      ? narrowed
        ? '没有符合条件的自建条目。'
        : canCreate
          ? '这个分类下还没有你自建的条目。点左侧的「+」按钮创建。'
          : '这个分类下还没有你自建的条目。'
      : narrowed
        ? '没有符合条件的条目。'
        : view.emptyText;

  const handleGridKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const container = gridRef.current;
    if (!container) return;
    const cards = [...container.querySelectorAll<HTMLButtonElement>('.ref-card-btn')];
    const idx = cards.indexOf(document.activeElement as HTMLButtonElement);
    if (idx < 0) return;
    event.preventDefault();
    let step = 1;
    if (event.key === 'ArrowLeft') step = -1;
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const cols =
        density === 'list'
          ? 1
          : Math.max(
              1,
              window.getComputedStyle(container).gridTemplateColumns.split(' ').filter(Boolean)
                .length || 1,
            );
      step = event.key === 'ArrowDown' ? cols : -cols;
    }
    const target = cards[Math.max(0, Math.min(cards.length - 1, idx + step))];
    target?.focus();
  };

  return (
    <div className={`ref-split${hasInspector ? ' has-inspector' : ''}`}>
      <div ref={mainScrollRef} className="ref-split-main">
        {header}
        <SubCategoryPills />
        <div className="ref-toolbar" data-od-id="reference-toolbar">
          <div className="ref-toolbar-main">
            <span className="ref-searchbox">
              <Icon name="search" size={14} />
              <input
                ref={queryRef}
                className="input"
                type="search"
                placeholder={view.fullText ? '搜索本分类（按 / 聚焦）' : '搜索本分类（/）'}
                aria-label="搜索本分类"
                data-od-id="reference-query"
                value={ref.query}
                onChange={(event) => ref.setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && ref.query !== '') {
                    event.stopPropagation();
                    ref.setQuery('');
                  }
                }}
              />
            </span>
            <div className="ref-toolbar-right">
              <SourcePills />
              <div className="ref-density" role="group" aria-label="视图密度" data-od-id="reference-density">
                {DENSITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`ref-density-btn${density === opt.id ? ' is-active' : ''}`}
                    aria-pressed={density === opt.id}
                    onClick={() => changeDensity(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {(ref.facets.length > 0 || narrowed) && (
            <div className="ref-filters">
              {ref.facets.map((facet) => {
                const chosen = ref.filters[facet.column] ?? [];
                const current =
                  chosen.length === 0 ? '' : chosen[0] === null ? '__none__' : `v:${chosen[0]}`;
                return (
                  <span
                    key={facet.column}
                    className={`select-wrap ref-filter-wrap${current !== '' ? ' is-active' : ''}`}
                  >
                    <select
                      className="select ref-filter-select"
                      aria-label={facet.label}
                      data-od-id={`reference-filter-${facet.column}`}
                      value={current}
                      onChange={(event) => {
                        const value = event.target.value;
                        ref.setFilter(
                          facet.column,
                          value === '' ? [] : value === '__none__' ? [null] : [value.slice(2)],
                        );
                      }}
                    >
                      <option value="">{facet.label}：全部</option>
                      {facet.values.map((item) => (
                        <option
                          key={item.value ?? '__none__'}
                          value={item.value === null ? '__none__' : `v:${item.value}`}
                        >
                          {item.label}（{item.count}）
                        </option>
                      ))}
                    </select>
                  </span>
                );
              })}
              {narrowed && (
                <button
                  type="button"
                  className="btn btn-ghost sm ref-filter-clear"
                  data-od-id="reference-clear"
                  onClick={() => {
                    ref.clearFilters();
                    ref.setQuery('');
                  }}
                >
                  清除筛选
                </button>
              )}
            </div>
          )}
        </div>
        {ref.message && (
          <div className="pstate bad" role="alert">
            {ref.message}
          </div>
        )}
        {listing && (
          <div className="muted ref-count" data-od-id="reference-count" aria-live="polite">
            {ref.loading ? '读取中……' : `共 ${listing.total.toLocaleString('zh-CN')} 条`}
            {!ref.loading && listing.total > 0 && `，第 ${listing.page + 1} / ${pages} 页`}
          </div>
        )}
        {ref.loading && (listing === null || listing.entries.length === 0) && (
          <div
            className="ref-grid ref-skeleton"
            data-library={library.id}
            aria-hidden="true"
            data-od-id="reference-skeleton"
          >
            {Array.from({ length: 12 }, (_, index) => (
              <span key={index} className="ref-card-skel">
                <span className="ref-skel-pic" />
                <span className="ref-skel-line" />
                <span className="ref-skel-line short" />
              </span>
            ))}
          </div>
        )}
        {listing && listing.entries.length === 0 && !ref.loading && (
          <div className="ref-empty" data-od-id="reference-empty">
            <span className="ref-empty-ico">
              <Icon name="folder" size={26} />
            </span>
            <span>{emptyText}</span>
            {narrowed && (
              <button
                type="button"
                className="btn btn-secondary sm"
                onClick={() => {
                  ref.clearFilters();
                  ref.setQuery('');
                }}
              >
                清除筛选
              </button>
            )}
          </div>
        )}
        {listing && listing.entries.length > 0 && (
          <div
            ref={gridRef}
            className={`ref-grid is-${density}`}
            data-library={library.id}
            data-od-id="reference-grid"
            onKeyDown={handleGridKeyDown}
          >
            {listing.entries.map((entry) => {
              const key = `${entry.source}:${entry.table}:${entry.entryId ?? entry.id}`;
              const isSelected =
                ref.selected !== null &&
                entry.source === 'builtin' &&
                entry.table === ref.selected.table &&
                entry.id === ref.selected.id;
              return (
                <EntryCard
                  key={key}
                  entry={entry}
                  density={density}
                  selected={isSelected}
                  favorite={favorites.has(key)}
                  onToggleFavorite={toggleFavorite}
                  onBeforeOpen={captureCardRects}
                  {...(onOpenLocal ? { onOpenLocal } : {})}
                />
              );
            })}
          </div>
        )}
        {listing && pages > 1 && (
          <div className="row-flex ref-pager" style={{ gap: 8, justifyContent: 'center' }}>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="reference-prev"
              disabled={listing.page === 0}
              onClick={() => ref.setPage(listing.page - 1)}
            >
              上一页
            </button>
            <span className="muted">
              {listing.page + 1} / {pages}
            </span>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="reference-next"
              disabled={listing.page + 1 >= pages}
              onClick={() => ref.setPage(listing.page + 1)}
            >
              下一页
            </button>
          </div>
        )}
      </div>
      <EntryDialog onBeforeClose={captureCardRects} />
      {!hasInspector && exitingInspector && (
        <div className="ref-inspector-exit-ghost" aria-hidden="true" />
      )}
    </div>
  );
}

/**
 * The content of a library of the 数据库 module: the package's entries and the user's own in one list (全部 by default),
 * in the one category the left column has open, with filters, search, paging and the detail. Without a package it is
 * just the library's own directory.
 */
export function UnifiedLibraryView({
  libraryKey,
  header,
  local,
  canCreate,
  onOpenLocal,
}: {
  readonly libraryKey: string;
  readonly header?: React.ReactNode;
  readonly local: React.ReactNode;
  readonly canCreate: boolean;
  readonly onOpenLocal: (entryId: string) => void;
}): React.ReactElement {
  const ref = useReferenceLibrary();
  if (ref.status?.state !== 'ready' || ref.library === null || ref.library.id !== libraryKey)
    return (
      <>
        {header}
        {local}
      </>
    );
  return <ReferenceLibraryPanel header={header} canCreate={canCreate} onOpenLocal={onOpenLocal} />;
}

// ------------------------------------------------------------------ an entry

/** A small "复制" button for long texts (prompts, breakdowns): one click, a short "已复制" confirmation. */
function CopyButton({ text }: { readonly text: string }): React.ReactElement {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={`ref-copy${done ? ' done' : ''}`}
      aria-label="复制这段文字"
      title="复制这段文字"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(
          () => {
            setDone(true);
            window.setTimeout(() => setDone(false), 1400);
          },
          () => undefined,
        );
      }}
    >
      <Icon name={done ? 'check' : 'copy'} size={13} />
      {done ? '已复制' : '复制'}
    </button>
  );
}

function FieldRow({ field }: { readonly field: ReferenceDetailField }): React.ReactElement {
  const long = field.kind === 'long';
  return (
    <div className={`ref-field${long ? ' is-long' : ''}`}>
      <dt>
        {field.label}
        {long && <CopyButton text={field.value} />}
      </dt>
      <dd className={long ? 'long' : undefined}>
        {field.kind === 'link' ? (
          <a href={field.value} target="_blank" rel="noreferrer noopener">
            {field.value}
          </a>
        ) : (
          field.value
        )}
      </dd>
    </div>
  );
}

function Block({ block }: { readonly block: ReferenceDetailBlock }): React.ReactElement {
  if (block.kind === 'fields')
    return (
      <section className="ref-block">
        {block.title && <h4>{block.title}</h4>}
        <dl>
          {block.fields.map((field) => (
            <FieldRow key={field.key} field={field} />
          ))}
        </dl>
      </section>
    );
  if (block.kind === 'recipe')
    return (
      <section className="ref-block">
        <h4>{block.title}</h4>
        <div className="row-flex" style={{ gap: 6, flexWrap: 'wrap' }}>
          {block.recipe.map((item, index) => (
            <span key={`${item.au}:${index}`} className="tag">
              {item.au} · {item.intensity}
            </span>
          ))}
        </div>
      </section>
    );
  if (block.kind === 'frames')
    return (
      <section className="ref-block" data-od-id="reference-frames">
        <h4>{block.title}</h4>
        <div className="ref-frames">
          {block.frames.map((frame) => (
            <figure key={frame.order} className="ref-frame" data-stage={frame.stage}>
              <PictureBox image={frame.image} alt={`${frame.stage}帧`} />
              <figcaption>
                <b>
                  {frame.order}. {frame.stage}
                </b>
                {frame.label && <span className="long">{frame.label}</span>}
                {frame.recipe.length > 0 && (
                  <span className="muted">
                    {frame.recipe.map((item) => `${item.au} ${item.intensity}`).join(' · ')}
                  </span>
                )}
                {frame.hold && <span className="muted">保持 {frame.hold}</span>}
                {frame.credit && <span className="muted small">{frame.credit}</span>}
              </figcaption>
            </figure>
          ))}
        </div>
      </section>
    );
  return (
    <section className="ref-block">
      <h4>{block.title}</h4>
      <table className="ref-table">
        <thead>
          <tr>
            {block.columns.map((column) => (
              <th key={column}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** One picture of a detail dialog's media column. */
export interface ViewerItem {
  readonly key: string;
  readonly label: string;
  readonly image: ReferenceImage | null;
  readonly credit?: string | null;
  /** Lines under the caption (a frame's AU recipe, how long it is held). */
  readonly notes?: readonly string[];
}

/**
 * The media column of a detail dialog: the picture at a size that fits the dialog, its caption, and — when there are
 * several (a costume's three slots, an expression's three frames) — a row of thumbnails that switches the picture.
 */
export function MediaViewer({
  items,
  kind,
}: {
  readonly items: readonly ViewerItem[];
  readonly kind: 'slot' | 'frame';
}): React.ReactElement | null {
  const [active, setActive] = useState(0);
  const current = items[Math.min(active, items.length - 1)];
  if (current === undefined) return null;
  const caption = (
    <figcaption className="ref-viewer-cap">
      <b>{current.label}</b>
      {current.notes?.map((note) => (
        <span key={note} className="muted">
          {note}
        </span>
      ))}
      {current.credit && <span className="muted small">{current.credit}</span>}
    </figcaption>
  );
  const mark = (label: string): Record<string, string> =>
    kind === 'slot' ? { 'data-slot': label } : { 'data-stage': label };
  const part = kind === 'slot' ? 'ref-slot' : 'ref-frame';
  if (items.length === 1)
    return (
      <div className="ref-viewer" data-od-id="reference-images">
        <div className="ref-slots slots-1">
          <figure className={part} {...mark(current.label)}>
            <PictureBox image={current.image} alt={current.label} />
            {caption}
          </figure>
        </div>
      </div>
    );
  return (
    <div
      className="ref-viewer"
      data-od-id={kind === 'slot' ? 'reference-images' : 'reference-frames'}
    >
      <figure className="ref-viewer-main">
        <PictureBox image={current.image} alt={current.label} />
        {caption}
      </figure>
      <div className="ref-thumbs" role="tablist" aria-label={kind === 'slot' ? '图片' : '帧'}>
        {items.map((item, index) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            className={part}
            {...mark(item.label)}
            aria-selected={index === active}
            aria-label={item.label}
            title={item.label}
            onClick={() => setActive(index)}
          >
            <PictureBox image={item.image} alt={item.label} omitEmpty />
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function EntryDialog({
  overlay = false,
  onBeforeClose,
}: {
  readonly overlay?: boolean;
  readonly onBeforeClose?: () => void;
} = {}): React.ReactElement | null {
  const ref = useReferenceLibrary();
  const { toast } = useFeedback();
  // ← / → step through the entries of the list the panel was opened from; Escape closes it
  const siblings = (ref.listing?.entries ?? []).filter((entry) => entry.source === 'builtin');
  const position =
    ref.selected === null
      ? -1
      : siblings.findIndex(
          (entry) => entry.table === ref.selected?.table && entry.id === ref.selected?.id,
        );
  const previous = position > 0 ? siblings[position - 1] : undefined;
  const next = position >= 0 ? siblings[position + 1] : undefined;
  const { openEntry, closeEntry } = ref;
  const handleClose = useCallback((): void => {
    onBeforeClose?.();
    closeEntry();
  }, [onBeforeClose, closeEntry]);
  useEffect(() => {
    if (!ref.active || ref.selected === null) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.key === 'ArrowLeft' && previous) openEntry(previous.table, previous.id);
      else if (event.key === 'ArrowRight' && next) openEntry(next.table, next.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ref.active, ref.selected, previous, next, openEntry, handleClose]);

  if (ref.selected === null) return null;
  const detail = ref.detail;
  const title = detail?.title ?? '资料库条目';
  const frames = detail?.blocks.find((block) => block.kind === 'frames');
  let media: React.ReactElement | null = null;
  if (detail !== null && frames?.kind === 'frames')
    media = (
      <MediaViewer
        kind="frame"
        items={frames.frames.map((frame) => ({
          key: String(frame.order),
          label: frame.stage,
          image: frame.image,
          credit: frame.credit,
          notes: [
            ...(frame.label ? [`${frame.order}. ${frame.label}`] : []),
            ...(frame.recipe.length > 0
              ? [frame.recipe.map((item) => `${item.au} ${item.intensity}`).join(' · ')]
              : []),
            ...(frame.hold ? [`保持 ${frame.hold}`] : []),
          ],
        }))}
      />
    );
  else if (detail !== null && detail.images.length > 0)
    media = (
      <MediaViewer
        kind="slot"
        items={detail.images.map((item) => ({
          key: item.label,
          label: item.label,
          image: item.image,
          credit: item.credit,
        }))}
      />
    );

  const fullText = detail
    ? [
        detail.title,
        detail.subtitle,
        ...detail.blocks.flatMap((b) =>
          b.kind === 'fields' ? b.fields.map((f) => `${f.label}：${f.value}`) : [],
        ),
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  return (
    <aside
      className={`ref-inspector${overlay ? ' is-overlay' : ''}`}
      aria-label={`${title} 详情检查器`}
    >
      <div className="ref-inspector-inner ref-detail" data-od-id="reference-entry">
        <header className="ref-inspector-head">
          {position >= 0 && siblings.length > 1 ? (
            <div className="ref-stepper" data-od-id="reference-stepper">
              <button
                type="button"
                className="btn btn-ghost sm"
                disabled={!previous}
                aria-label="上一条（←）"
                title="上一条（←）"
                onClick={() => previous && openEntry(previous.table, previous.id)}
              >
                <Icon name="chevL" size={14} />
                上一条
              </button>
              <span className="muted small">
                {position + 1} / {siblings.length}
              </span>
              <button
                type="button"
                className="btn btn-ghost sm"
                disabled={!next}
                aria-label="下一条（→）"
                title="下一条（→）"
                onClick={() => next && openEntry(next.table, next.id)}
              >
                下一条
                <Icon name="chevR" size={14} />
              </button>
            </div>
          ) : (
            <span className="muted small">条目详情</span>
          )}
          <div className="ref-inspector-close-acts">
            <button
              type="button"
              className="btn btn-ghost sm"
              data-od-id="dialog-close-x"
              aria-label="关闭检查器"
              onClick={handleClose}
            >
              关闭 ✕
            </button>
          </div>
        </header>

        <div className="ref-inspector-scroll">
          {detail === null ? (
            <p className="muted">{ref.detailMissing ? '这个条目已不在资料库里。' : '正在读取……'}</p>
          ) : (
            <div
              key={`${ref.selected.table}:${ref.selected.id}`}
              className={`ref-entry ref-inspector-content${media !== null ? ' two' : ''}`}
            >
              {media !== null && <div className="ref-entry-media">{media}</div>}
              <div className="ref-entry-main">
                <h2 className="ref-entry-title">{title}</h2>
                {detail.subtitle && <p className="muted ref-entry-sub">{detail.subtitle}</p>}
                {detail.tags.length > 0 && (
                  <div className="row-flex" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {detail.tags.map((tag) => (
                      <span key={tag} className="tag">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
                {detail.blocks
                  .filter((block) => block !== frames)
                  .map((block, index) => (
                    <Block key={index} block={block} />
                  ))}
                <footer className="ref-provenance" data-od-id="reference-provenance">
                  {detail.provenance.source && <span>来源：{detail.provenance.source}</span>}
                  {detail.provenance.sourceUrl && (
                    <span>
                      <a href={detail.provenance.sourceUrl} target="_blank" rel="noreferrer noopener">
                        来源链接
                      </a>
                    </span>
                  )}
                  {detail.provenance.credit && <span>出处：{detail.provenance.credit}</span>}
                  {detail.provenance.license && <span>授权：{detail.provenance.license}</span>}
                  {detail.restricted && (
                    <span className="notice" data-od-id="reference-restricted">
                      {detail.provenance.notice ?? '这些图片不得导出或分享。'}
                    </span>
                  )}
                </footer>
              </div>
            </div>
          )}
        </div>

        <footer className="ref-inspector-foot">
          <button
            type="button"
            className="btn btn-primary sm"
            disabled={!detail}
            onClick={() => {
              void navigator.clipboard?.writeText(`@${title}`).then(
                () => toast(`已复制 @${title}，可在提示词中直接粘贴引用`),
                () => toast(`已复制 @${title}`),
              );
            }}
          >
            @ 用于提示词
          </button>
          <button
            type="button"
            className="btn btn-secondary sm"
            disabled={!fullText}
            onClick={() => {
              void navigator.clipboard?.writeText(fullText).then(
                () => toast('已复制条目全部内容'),
                () => toast('已复制条目全部内容'),
              );
            }}
          >
            复制全部
          </button>
          <button type="button" className="btn btn-ghost sm" onClick={handleClose}>
            关闭
          </button>
        </footer>
      </div>
    </aside>
  );
}
