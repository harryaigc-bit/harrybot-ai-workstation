/**
 * Categorized, searchable `@` mention popover for 创作需求. Keeps long entity lists (such as many
 * characters) tidy by grouping items into category tabs, capping the `全部` overview preview per
 * group, and offering instant search filtering + direct 资料库 search.
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../shell/Icon';
import type { MentionTarget } from './mention';

const ALL_TAB = '__ALL__';
const ALL_PREVIEW_LIMIT = 8;

export interface MentionPickerProps {
  readonly anchor: { readonly left: number; readonly top: number; readonly bottom?: number };
  readonly targets: readonly MentionTarget[];
  readonly onSelect: (target: MentionTarget) => void;
  readonly onOpenLibrary: () => void;
  readonly onClose: () => void;
}

export function MentionPicker({
  anchor,
  targets,
  onSelect,
  onOpenLibrary,
  onClose,
}: MentionPickerProps): React.ReactElement {
  const [query, setQuery] = useState('');
  const [activeGroup, setActiveGroup] = useState<string>(ALL_TAB);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Element && event.target.closest('[data-od-id="mention-picker"]')) {
        return;
      }
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const groups = useMemo(() => {
    const map = new Map<MentionTarget['group'], MentionTarget[]>();
    for (const target of targets) {
      const bucket = map.get(target.group);
      if (bucket) bucket.push(target);
      else map.set(target.group, [target]);
    }
    return [...map.entries()].map(([name, items]) => ({ name, items }));
  }, [targets]);

  const trimmedQuery = query.trim().toLowerCase();

  const visibleSections = useMemo(() => {
    return groups
      .filter((group) => activeGroup === ALL_TAB || group.name === activeGroup)
      .map((group) => {
        const matched = trimmedQuery
          ? group.items.filter(
              (item) =>
                item.label.toLowerCase().includes(trimmedQuery) ||
                item.group.toLowerCase().includes(trimmedQuery),
            )
          : group.items;
        return { name: group.name, items: matched };
      })
      .filter((section) => section.items.length > 0);
  }, [groups, activeGroup, trimmedQuery]);

  const firstVisible = visibleSections[0]?.items[0] ?? null;

  const left = Math.max(12, Math.min(anchor.left, window.innerWidth - 412));
  const openAbove = anchor.top > window.innerHeight * 0.45;
  const positionStyle: React.CSSProperties = openAbove
    ? { left, bottom: Math.max(16, window.innerHeight - anchor.top + 10) }
    : {
        left,
        top: Math.max(
          44,
          Math.min(anchor.bottom ? anchor.bottom + 8 : anchor.top + 44, window.innerHeight - 436),
        ),
      };

  return createPortal(
    <div
      className="pw-mention-picker"
      data-od-id="mention-picker"
      role="dialog"
      aria-label="选择引用内容"
      style={positionStyle}
    >
      <div className="pw-mention-head">
        <span className="pw-mention-search-ico" aria-hidden="true">
          <Icon name="search" size={14} />
        </span>
        <input
          type="text"
          className="pw-mention-search"
          data-od-id="mention-search"
          aria-label="搜索引用项"
          placeholder="搜索角色、场景、道具、动作…"
          value={query}
          autoFocus
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && firstVisible) {
              event.preventDefault();
              onSelect(firstVisible);
            }
          }}
        />
        {query && (
          <button
            type="button"
            className="pw-mention-clear"
            aria-label="清空搜索"
            onClick={() => setQuery('')}
          >
            <Icon name="close" size={12} />
          </button>
        )}
      </div>

      {groups.length > 1 && (
        <div className="pw-mention-tabs" role="tablist" aria-label="引用分类">
          <button
            type="button"
            role="tab"
            className={`pw-mention-tab${activeGroup === ALL_TAB ? ' active' : ''}`}
            data-od-id="mention-tab-all"
            aria-selected={activeGroup === ALL_TAB}
            onClick={() => setActiveGroup(ALL_TAB)}
          >
            <span>全部</span>
            <span className="pw-mention-tab-cnt">{targets.length}</span>
          </button>
          {groups.map((group) => (
            <button
              key={group.name}
              type="button"
              role="tab"
              className={`pw-mention-tab${activeGroup === group.name ? ' active' : ''}`}
              data-od-id={`mention-tab-${group.name}`}
              aria-selected={activeGroup === group.name}
              onClick={() => setActiveGroup(group.name)}
            >
              <span>{group.name}</span>
              <span className="pw-mention-tab-cnt">{group.items.length}</span>
            </button>
          ))}
        </div>
      )}

      <div className="pw-mention-body">
        {visibleSections.length === 0 ? (
          <div className="pw-mention-empty">
            {targets.length === 0
              ? '当前暂无可引用的角色、场景或参考素材，可直接搜索资料库。'
              : '未找到匹配的引用项，可换个关键词或搜索资料库。'}
          </div>
        ) : (
          visibleSections.map((section) => {
            const capped =
              activeGroup === ALL_TAB &&
              !trimmedQuery &&
              groups.length > 1 &&
              section.items.length > ALL_PREVIEW_LIMIT;
            const shown = capped ? section.items.slice(0, ALL_PREVIEW_LIMIT) : section.items;

            return (
              <section
                key={section.name}
                className="pw-mention-group"
                data-mention-group={section.name}
              >
                <div className="pw-mention-group-h">
                  <span className="pw-mention-group-title">{section.name}</span>
                  <span className="pw-mention-group-count">{section.items.length}</span>
                  {capped && (
                    <button
                      type="button"
                      className="pw-mention-more-link"
                      data-od-id={`mention-expand-${section.name}`}
                      onClick={() => setActiveGroup(section.name)}
                    >
                      查看全部 {section.items.length} 项 →
                    </button>
                  )}
                </div>
                <div className="pw-mention-grid">
                  {shown.map((item) => (
                    <button
                      key={`${item.group}:${item.label}:${item.text}`}
                      type="button"
                      className="pw-mention-item"
                      data-od-id="mention-item"
                      data-mention-group={item.group}
                      title={`${item.group} · ${item.label}`}
                      onClick={() => onSelect(item)}
                    >
                      <span className="pw-mention-at" aria-hidden="true">
                        @
                      </span>
                      <span className="pw-mention-label">{item.label}</span>
                    </button>
                  ))}
                </div>
              </section>
            );
          })
        )}
      </div>

      <div className="pw-mention-foot">
        <button
          type="button"
          className="pw-mention-lib-btn"
          data-od-id="mention-library-search"
          onClick={onOpenLibrary}
        >
          <Icon name="search" size={14} />
          <span>资料库 · 搜索并引用条目…</span>
          <span className="pw-mention-lib-arrow" aria-hidden="true">
            <Icon name="arrowR" size={13} />
          </span>
        </button>
      </div>
    </div>,
    document.body,
  );
}
