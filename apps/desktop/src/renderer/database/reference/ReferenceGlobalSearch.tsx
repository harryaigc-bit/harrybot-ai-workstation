import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReferenceLibraryDefinition, ReferenceSearchHit, ReferenceTable } from '@hairuibo/ipc-contracts';
import { Icon } from '../../shell/Icon';
import { useDatabase } from '../DatabaseProvider';
import { LIBRARIES, LIBRARY_BY_KEY } from '../library-meta';
import { useReferenceLibrary } from './ReferenceLibraryProvider';

const RECENT_KEY = 'hairuibo.database.recentSearches';
const MAX_RECENT = 5;

function readRecent(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? 'null');
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, MAX_RECENT);
    }
  } catch {
    /* Optional */
  }
  return [];
}

function saveRecent(query: string): string[] {
  const clean = query.trim();
  if (!clean) return readRecent();
  const next = [clean, ...readRecent().filter((q) => q !== clean)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* Optional */
  }
  return next;
}

function libraryOfTable(libraries: readonly ReferenceLibraryDefinition[], table: ReferenceTable): string {
  for (const lib of libraries) {
    if (lib.views.some((v) => v.table === table)) return lib.id;
  }
  return 'SHOT';
}

function highlightMatch(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark>{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export function ReferenceGlobalSearch({
  open,
  onClose,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
}): React.ReactElement | null {
  const db = useDatabase();
  const ref = useReferenceLibrary();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [hits, setHits] = useState<readonly ReferenceSearchHit[]>([]);
  const [total, setTotal] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [recent, setRecent] = useState<string[]>(readRecent);
  const inputRef = useRef<HTMLInputElement>(null);
  const ticketRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setHits([]);
    setTotal(0);
    setActiveIndex(0);
    setRecent(readRecent());
    window.setTimeout(() => inputRef.current?.focus(), 10);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const text = query.trim();
    if (!text) {
      setHits([]);
      setTotal(0);
      setLoading(false);
      return;
    }
    const id = ++ticketRef.current;
    setLoading(true);
    const timer = window.setTimeout(() => {
      window.hairuiboAPI.referenceLibrary
        .SEARCH({ query: text, pageSize: 40 })
        .then((res) => {
          if (id !== ticketRef.current) return;
          setHits(res.hits);
          setTotal(res.total);
          setActiveIndex(0);
          setLoading(false);
        })
        .catch(() => {
          if (id === ticketRef.current) setLoading(false);
        });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, query]);

  const grouped = useMemo(() => {
    const groups = new Map<string, { meta: (typeof LIBRARIES)[number] | undefined; items: ReferenceSearchHit[] }>();
    for (const hit of hits) {
      const libId = libraryOfTable(ref.libraries, hit.table);
      const entry = groups.get(libId) ?? {
        meta: LIBRARY_BY_KEY.get(libId as (typeof LIBRARIES)[number]['key']),
        items: [],
      };
      entry.items.push(hit);
      groups.set(libId, entry);
    }
    return [...groups.entries()];
  }, [hits, ref.libraries]);

  const flatHits = useMemo(() => grouped.flatMap(([, g]) => g.items), [grouped]);

  const chooseHit = (hit: ReferenceSearchHit): void => {
    setRecent(saveRecent(query));
    const libId = libraryOfTable(ref.libraries, hit.table) as (typeof LIBRARIES)[number]['key'];
    const meta = LIBRARY_BY_KEY.get(libId);
    db.go({
      key: libId,
      group: meta?.projectPart ? 'global' : null,
      categoryPath: [],
      selected: null,
      workId: null,
    });
    ref.setCategory([]);
    ref.clearFilters();
    ref.setQuery('');
    onClose();
    window.setTimeout(() => {
      ref.openEntry(hit.table, hit.id);
    }, 0);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      } else if (event.key === 'ArrowDown' && flatHits.length > 0) {
        event.preventDefault();
        setActiveIndex((i) => (i + 1) % flatHits.length);
      } else if (event.key === 'ArrowUp' && flatHits.length > 0) {
        event.preventDefault();
        setActiveIndex((i) => (i - 1 + flatHits.length) % flatHits.length);
      } else if (event.key === 'Enter' && flatHits[activeIndex]) {
        event.preventDefault();
        chooseHit(flatHits[activeIndex]);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  if (!open) return null;

  return (
    <div
      className="backdrop open ref-cmdk-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="跨库全局搜索"
      data-od-id="reference-global-search"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="ref-cmdk">
        <div className="ref-cmdk-head">
          <Icon name="search" size={16} />
          <input
            ref={inputRef}
            type="search"
            value={query}
            placeholder="跨 10 大专业库搜索动作、镜头、光影、服装、声音…（↑↓ 选择，Enter 直达）"
            aria-label="全局搜索关键词"
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <button type="button" className="ref-cmdk-clear" onClick={() => setQuery('')}>
              清除
            </button>
          )}
          <kbd className="ref-cmdk-esc">Esc</kbd>
        </div>

        <div className="ref-cmdk-body">
          {query.trim() === '' ? (
            recent.length > 0 ? (
              <div className="ref-cmdk-recent">
                <div className="ref-cmdk-sec">最近搜索</div>
                <div className="ref-cmdk-chips">
                  {recent.map((q) => (
                    <button key={q} type="button" className="chip" onClick={() => setQuery(q)}>
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="ref-cmdk-empty">输入任意关键词即可跨全部 10 个专业库检索。</div>
            )
          ) : loading ? (
            <div className="ref-cmdk-empty">正在检索全库…</div>
          ) : flatHits.length === 0 ? (
            <div className="ref-cmdk-empty">没有找到与“{query}”相关的条目。</div>
          ) : (
            <>
              <div className="ref-cmdk-meta">共命中 {total.toLocaleString('zh-CN')} 条结果</div>
              {grouped.map(([libId, group]) => (
                <div key={libId} className="ref-cmdk-group">
                  <div className="ref-cmdk-sec">
                    <span
                      className="u2-lib-dot"
                      style={{ background: group.meta?.dotColor ?? 'var(--accent)' }}
                    />
                    <span>{group.meta?.name ?? libId}</span>
                  </div>
                  {group.items.map((hit) => {
                    const idx = flatHits.indexOf(hit);
                    return (
                      <button
                        key={`${hit.table}:${hit.id}`}
                        type="button"
                        className={`ref-cmdk-item${idx === activeIndex ? ' is-active' : ''}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => chooseHit(hit)}
                      >
                        <span className="t">{highlightMatch(hit.title, query)}</span>
                        {hit.subtitle && (
                          <span className="s">{highlightMatch(hit.subtitle, query)}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
