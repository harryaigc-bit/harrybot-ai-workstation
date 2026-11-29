import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import {
  computeSelectMenuPlacement,
  type SelectMenuPlacement,
  type SelectPreferSide,
} from './select-placement';

export interface AppSelectOption {
  readonly value: string;
  readonly label: string;
  /** Optional muted secondary text displayed below the label inside the open menu. */
  readonly hint?: string;
  /** Optional exact text for the synced native `<option>` when tests check exact option text. */
  readonly nativeLabel?: string;
  readonly disabled?: boolean;
  readonly title?: string;
}

export interface AppSelectProps {
  readonly id?: string;
  readonly ariaLabel?: string;
  readonly dataOdId?: string;
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly value: string;
  readonly options: readonly AppSelectOption[];
  readonly disabled?: boolean;
  readonly preferSide?: SelectPreferSide;
  readonly maxMenuHeight?: number;
  readonly maxMenuWidth?: number;
  readonly searchable?: boolean;
  readonly searchPlaceholder?: string;
  readonly placeholder?: string;
  readonly onChange: (value: string) => void;
}

function nextEnabledIndex(
  options: readonly AppSelectOption[],
  start: number,
  step: 1 | -1,
): number {
  if (options.length === 0) return -1;
  for (let offset = 0; offset < options.length; offset += 1) {
    const idx = (start + step * offset + options.length) % options.length;
    if (!options[idx]?.disabled) return idx;
  }
  return -1;
}

/**
 * Reusable frosted-glass custom select portaled to `document.body` so dropdown menus never clip
 * inside panels/bars or overflow past the top/bottom/right edges of the application window.
 * Keeps a visually-hidden native `<select>` synced for `<label htmlFor>` association and
 * selector/form compatibility.
 */
export function AppSelect({
  id,
  ariaLabel,
  dataOdId,
  className = '',
  style,
  value,
  options,
  disabled = false,
  preferSide = 'auto',
  maxMenuHeight,
  maxMenuWidth,
  searchable = false,
  searchPlaceholder = '搜索选项…',
  placeholder,
  onChange,
}: AppSelectProps): React.ReactElement {
  const autoId = useId();
  const listboxId = id ? `${id}-listbox` : `${autoId}-listbox`;
  const triggerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [placement, setPlacement] = useState<SelectMenuPlacement>({
    side: preferSide === 'above' ? 'above' : 'below',
    top: 44,
    left: 12,
    minWidth: 132,
    maxWidth: 440,
    maxHeight: 320,
  });

  const normalizedQuery = searchable ? query.trim().toLowerCase() : '';
  const visibleOptions = useMemo(() => {
    if (!normalizedQuery) return options;
    return options.filter((opt) => {
      if (opt.value === '') return false;
      const hay = `${opt.label}\n${opt.hint ?? ''}\n${opt.title ?? ''}\n${opt.value}`.toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }, [options, normalizedQuery]);

  const selectedIndex = useMemo(
    () => options.findIndex((item) => item.value === value),
    [options, value],
  );
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const visibleSelectedIdx = visibleOptions.findIndex((item) => item.value === value);
    if (visibleSelectedIdx >= 0 && !visibleOptions[visibleSelectedIdx]?.disabled) {
      setActiveIndex(visibleSelectedIdx);
    } else {
      setActiveIndex(nextEnabledIndex(visibleOptions, 0, 1));
    }
  }, [open, value, visibleOptions]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = (): void => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const measuredWidth = menuRef.current?.offsetWidth;
      setPlacement(
        computeSelectMenuPlacement(
          {
            top: rect.top,
            bottom: rect.bottom,
            left: rect.left,
            width: rect.width,
          },
          {
            width: window.innerWidth,
            height: window.innerHeight,
          },
          {
            optionCount: Math.max(1, visibleOptions.length) + (searchable ? 1 : 0),
            preferSide,
            ...(maxMenuHeight !== undefined ? { maxMenuHeight } : {}),
            ...(maxMenuWidth !== undefined ? { maxMenuWidth } : {}),
            ...(measuredWidth && measuredWidth > 0 ? { measuredWidth } : {}),
          },
        ),
      );
    };
    place();
    const raf = window.requestAnimationFrame(place);
    const onScroll = (event: Event): void => {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target)) return;
      place();
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, visibleOptions.length, searchable, preferSide, maxMenuHeight, maxMenuWidth]);

  useLayoutEffect(() => {
    if (!open || !listRef.current) return;
    const highlighted =
      listRef.current.querySelector<HTMLElement>('.app-select-option.is-active') ??
      listRef.current.querySelector<HTMLElement>('.app-select-option[aria-selected="true"]');
    highlighted?.scrollIntoView?.({ block: 'nearest' });
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (
        target instanceof Node &&
        (triggerRef.current?.contains(target) || menuRef.current?.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      const fromInput =
        event.target instanceof HTMLInputElement && Boolean(menuRef.current?.contains(event.target));
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (event.key === 'Tab') {
        setOpen(false);
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) => nextEnabledIndex(visibleOptions, prev < 0 ? 0 : prev + 1, 1));
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) =>
          nextEnabledIndex(visibleOptions, prev < 0 ? visibleOptions.length - 1 : prev - 1, -1),
        );
        return;
      }
      if (!fromInput && event.key === 'Home') {
        event.preventDefault();
        setActiveIndex(nextEnabledIndex(visibleOptions, 0, 1));
        return;
      }
      if (!fromInput && event.key === 'End') {
        event.preventDefault();
        setActiveIndex(nextEnabledIndex(visibleOptions, visibleOptions.length - 1, -1));
        return;
      }
      if (event.key === 'Enter' || (!fromInput && event.key === ' ')) {
        const picked = activeIndex >= 0 ? visibleOptions[activeIndex] : undefined;
        if (picked && !picked.disabled) {
          event.preventDefault();
          event.stopPropagation();
          onChange(picked.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    const onBlur = (): void => setOpen(false);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [open, visibleOptions, activeIndex, onChange]);

  const handleSelect = (option: AppSelectOption): void => {
    if (option.disabled) return;
    if (option.value !== value) onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <span className={`app-select-root${className ? ` ${className}` : ''}`} style={style}>
      <select
        className="app-select-native"
        id={id}
        aria-label={ariaLabel}
        data-od-id={dataOdId}
        tabIndex={-1}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.preventDefault();
          if (disabled) return;
          triggerRef.current?.focus();
          setOpen((prev) => !prev);
        }}
      >
        {options.map((opt) => (
          <option
            key={opt.value}
            value={opt.value}
            disabled={opt.disabled}
            title={opt.title}
          >
            {opt.nativeLabel ?? opt.label}
          </option>
        ))}
      </select>
      <div
        ref={triggerRef}
        role="combobox"
        tabIndex={disabled ? -1 : 0}
        className={`app-select-trigger${open ? ' is-open' : ''}`}
        aria-disabled={disabled ? 'true' : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        data-select-trigger={id}
        data-od-id={dataOdId ? `${dataOdId}-trigger` : undefined}
        title={selected?.title ?? selected?.label}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!disabled) setOpen((prev) => !prev);
        }}
        onKeyDown={(event) => {
          if (disabled || open) return;
          if (
            event.key === 'ArrowDown' ||
            event.key === 'ArrowUp' ||
            event.key === 'Enter' ||
            event.key === ' '
          ) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="app-select-value">{selected?.label ?? placeholder ?? ''}</span>
        <span className="app-select-chevron" aria-hidden="true">
          <svg viewBox="0 0 10 10" width="10" height="10" fill="none">
            <path
              d="M1.5 3.5L5 7l3.5-3.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </div>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            className={`app-select-menu is-${placement.side}`}
            data-od-id={dataOdId ? `${dataOdId}-menu` : 'app-select-menu'}
            data-side={placement.side}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              ...(placement.top !== undefined ? { top: placement.top } : {}),
              ...(placement.bottom !== undefined ? { bottom: placement.bottom } : {}),
              left: placement.left,
              minWidth: placement.minWidth,
              maxWidth: placement.maxWidth,
            }}
          >
            {searchable && (
              <div className="app-select-search-wrap">
                <input
                  type="search"
                  className="app-select-search"
                  aria-label={searchPlaceholder}
                  placeholder={searchPlaceholder}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
            )}
            <div
              ref={listRef}
              className="app-select-list"
              style={{
                maxHeight: searchable
                  ? Math.max(88, placement.maxHeight - 44)
                  : placement.maxHeight,
              }}
            >
              {visibleOptions.length === 0 ? (
                <div className="app-select-empty">无匹配选项</div>
              ) : (
                visibleOptions.map((opt, index) => {
                  const isSelected = opt.value === value;
                  const isActive = index === activeIndex;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      title={opt.title}
                      className={`app-select-option${isSelected ? ' is-selected' : ''}${
                        isActive ? ' is-active' : ''
                      }`}
                      onMouseEnter={() => {
                        if (!opt.disabled) setActiveIndex(index);
                      }}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        handleSelect(opt);
                      }}
                    >
                      <span className="app-select-option-text">
                        <span>{opt.label}</span>
                        {opt.hint && <span className="app-select-option-hint">{opt.hint}</span>}
                      </span>
                      {isSelected && (
                        <span className="app-select-check" aria-hidden="true">
                          <Icon name="check" size={14} />
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </span>
  );
}
