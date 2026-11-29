import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  computeSelectMenuPlacement,
  type SelectMenuPlacement,
  type SelectPreferSide,
} from './select-placement';

export interface SegmentTileOption {
  readonly value: string;
  readonly label: string;
  readonly triggerLabel?: string;
  readonly title?: string;
  readonly wide?: boolean;
  readonly status?: 'ready' | 'occupied';
  readonly disabled?: boolean;
  readonly nativeLabel?: string;
}

function nextEnabledOptionIndex(
  options: readonly SegmentTileOption[],
  start: number,
  step: 1 | -1,
): number {
  if (options.length === 0) return -1;
  for (let offset = 1; offset <= options.length; offset += 1) {
    const idx = (start + step * offset + options.length) % options.length;
    if (!options[idx]?.disabled) return idx;
  }
  return -1;
}

/**
 * Tactile row of compact square segment tiles where only the hovered tile lifts smoothly on
 * hover, paired with a visually-hidden synced `<select>` for accessibility & form compatibility.
 */
export function SegmentTilePicker({
  id,
  ariaLabel,
  dataOdId,
  value,
  options,
  disabled = false,
  compact = false,
  className = '',
  onChange,
}: {
  readonly id?: string;
  readonly ariaLabel: string;
  readonly dataOdId?: string;
  readonly value: string;
  readonly options: readonly SegmentTileOption[];
  readonly disabled?: boolean;
  readonly compact?: boolean;
  readonly className?: string;
  readonly onChange: (value: string) => void;
}): React.ReactElement {
  const gridRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (disabled || options.length === 0) return;
    if (
      event.key !== 'ArrowRight' &&
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp'
    ) {
      return;
    }
    event.preventDefault();
    const step: 1 | -1 = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
    const currentIdx = Math.max(0, options.findIndex((opt) => opt.value === value));
    const nextIdx = nextEnabledOptionIndex(options, currentIdx, step);
    if (nextIdx < 0) return;
    const nextOpt = options[nextIdx];
    if (!nextOpt) return;
    onChange(nextOpt.value);
    const btn = gridRef.current?.querySelectorAll<HTMLButtonElement>('.seg-tile')[nextIdx];
    btn?.focus();
  };

  return (
    <div
      className={`seg-tile-picker${compact ? ' is-compact' : ''}${className ? ` ${className}` : ''}`}
      data-od-id={dataOdId ? `${dataOdId}-wrap` : undefined}
    >
      <select
        className="seg-tile-native"
        id={id}
        aria-label={ariaLabel}
        data-od-id={dataOdId}
        tabIndex={-1}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.nativeLabel ?? opt.title ?? opt.label}
          </option>
        ))}
      </select>
      <div
        ref={gridRef}
        className="seg-tile-grid"
        role="listbox"
        aria-label={ariaLabel}
        data-od-id={dataOdId ? `${dataOdId}-tiles` : undefined}
        onKeyDown={handleKeyDown}
      >
        {options.map((opt) => {
          const selected = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              role="option"
              aria-selected={selected}
              data-seg-value={opt.value}
              title={opt.title}
              disabled={disabled || opt.disabled}
              className={`seg-tile${compact ? ' is-compact' : ''}${opt.wide ? ' is-wide' : ''}${
                selected ? ' is-selected' : ''
              }`}
              onClick={() => onChange(opt.value)}
            >
              <span className="seg-tile-text">{opt.label}</span>
              {opt.status && <i className={`seg-tile-dot is-${opt.status}`} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Compact select trigger whose portaled popover opens a grid of single-lift square tiles instead
 * of a stacked text list. Keeps a visually-hidden synced `<select>` for compatibility.
 */
export function SegmentTileDropdown({
  id,
  ariaLabel,
  dataOdId,
  value,
  options,
  placeholder,
  disabled = false,
  preferSide = 'auto',
  maxMenuWidth = 360,
  className = '',
  onChange,
}: {
  readonly id?: string;
  readonly ariaLabel: string;
  readonly dataOdId?: string;
  readonly value: string;
  readonly options: readonly SegmentTileOption[];
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly preferSide?: SelectPreferSide;
  readonly maxMenuWidth?: number;
  readonly className?: string;
  readonly onChange: (value: string) => void;
}): React.ReactElement {
  const autoId = useId();
  const listboxId = id ? `${id}-listbox` : `${autoId}-listbox`;
  const triggerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<SelectMenuPlacement>({
    side: preferSide === 'above' ? 'above' : 'below',
    top: 44,
    left: 12,
    minWidth: 200,
    maxWidth: maxMenuWidth,
    maxHeight: 240,
  });

  const selected = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value],
  );

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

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
            optionCount: Math.max(2, Math.ceil(options.length / 6) + 1),
            preferSide,
            maxMenuHeight: 240,
            maxMenuWidth,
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
  }, [open, options.length, preferSide, maxMenuWidth]);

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
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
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
  }, [open]);

  const pickOption = (opt: SegmentTileOption): void => {
    if (disabled || opt.disabled) return;
    if (opt.value !== value) onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <span className={`seg-tile-dropdown${className ? ` ${className}` : ''}`}>
      <select
        className="seg-tile-native"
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
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.nativeLabel ?? opt.triggerLabel ?? opt.title ?? opt.label}
          </option>
        ))}
      </select>
      <div
        ref={triggerRef}
        role="combobox"
        tabIndex={disabled ? -1 : 0}
        className={`app-select-trigger seg-tile-dropdown-trigger${open ? ' is-open' : ''}`}
        aria-disabled={disabled ? 'true' : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        data-select-trigger={id}
        data-od-id={dataOdId ? `${dataOdId}-trigger` : undefined}
        title={selected?.title ?? selected?.triggerLabel ?? selected?.label}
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
        <span className="app-select-value">
          {selected?.triggerLabel ?? selected?.label ?? placeholder ?? ''}
        </span>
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
            className={`app-select-menu seg-tile-dropdown-menu is-${placement.side}`}
            data-od-id={dataOdId ? `${dataOdId}-menu` : 'seg-tile-dropdown-menu'}
            data-side={placement.side}
            style={{
              position: 'fixed',
              ...(placement.top !== undefined ? { top: placement.top } : {}),
              ...(placement.bottom !== undefined ? { bottom: placement.bottom } : {}),
              left: placement.left,
              minWidth: placement.minWidth,
              maxWidth: placement.maxWidth,
            }}
          >
            <div
              id={listboxId}
              className="seg-tile-grid seg-tile-dropdown-grid"
              role="listbox"
              aria-label={ariaLabel}
              data-od-id={dataOdId ? `${dataOdId}-tiles` : undefined}
              style={{ maxHeight: Math.max(88, placement.maxHeight - 16) }}
            >
              {options.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-seg-value={opt.value}
                    title={opt.title}
                    disabled={disabled || opt.disabled}
                    className={`seg-tile${opt.wide ? ' is-wide' : ''}${
                      isSelected ? ' is-selected' : ''
                    }`}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      pickOption(opt);
                    }}
                  >
                    <span className="seg-tile-text">{opt.label}</span>
                    {opt.status && <i className={`seg-tile-dot is-${opt.status}`} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </span>
  );
}

/**
 * Interactive start-to-end range selector rendered on a flat single-lift square-tile strip.
 * First click picks a starting tile, second click completes the contiguous range.
 */
export function SegmentRangeTilePicker({
  startAriaLabel,
  endAriaLabel,
  dataOdId,
  options,
  startValue,
  endValue,
  disabled = false,
  onChange,
}: {
  readonly startAriaLabel: string;
  readonly endAriaLabel: string;
  readonly dataOdId?: string;
  readonly options: readonly SegmentTileOption[];
  readonly startValue: string;
  readonly endValue: string;
  readonly disabled?: boolean;
  readonly onChange: (nextStart: string, nextEnd: string) => void;
}): React.ReactElement {
  const [anchorIdx, setAnchorIdx] = useState<number | null>(null);

  useEffect(() => {
    setAnchorIdx(null);
  }, [options.length, disabled]);

  const idxA = options.findIndex((opt) => opt.value === startValue);
  const idxB = options.findIndex((opt) => opt.value === endValue);
  const hasRange = idxA >= 0 && idxB >= 0;
  const minIdx = hasRange ? Math.min(idxA, idxB) : -1;
  const maxIdx = hasRange ? Math.max(idxA, idxB) : -1;

  const handleTileClick = (idx: number): void => {
    const clicked = options[idx];
    if (!clicked || disabled || clicked.disabled) return;
    if (anchorIdx === null) {
      setAnchorIdx(idx);
      onChange(clicked.value, clicked.value);
      return;
    }
    const lo = Math.min(anchorIdx, idx);
    const hi = Math.max(anchorIdx, idx);
    const startOpt = options[lo] ?? clicked;
    const endOpt = options[hi] ?? clicked;
    setAnchorIdx(null);
    onChange(startOpt.value, endOpt.value);
  };

  return (
    <div
      className="seg-tile-picker is-range"
      data-od-id={dataOdId ? `${dataOdId}-wrap` : undefined}
    >
      <select
        className="seg-tile-native"
        aria-label={startAriaLabel}
        tabIndex={-1}
        disabled={disabled}
        value={startValue}
        onChange={(event) => onChange(event.target.value, endValue)}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.nativeLabel ?? opt.title ?? opt.label}
          </option>
        ))}
      </select>
      <select
        className="seg-tile-native"
        aria-label={endAriaLabel}
        tabIndex={-1}
        disabled={disabled}
        value={endValue}
        onChange={(event) => onChange(startValue, event.target.value)}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.nativeLabel ?? opt.title ?? opt.label}
          </option>
        ))}
      </select>
      <div
        className="seg-tile-grid"
        role="group"
        aria-label={`${startAriaLabel}至${endAriaLabel}`}
        data-od-id={dataOdId}
      >
        {options.map((opt, index) => {
          const isEndpoint = hasRange && (index === minIdx || index === maxIdx);
          const isInRange = hasRange && index > minIdx && index < maxIdx;
          return (
            <button
              key={opt.value}
              type="button"
              data-seg-value={opt.value}
              aria-pressed={isEndpoint || isInRange}
              title={opt.title}
              disabled={disabled || opt.disabled}
              className={`seg-tile${opt.wide ? ' is-wide' : ''}${
                isEndpoint ? ' is-selected' : isInRange ? ' is-in-range' : ''
              }`}
              onClick={() => handleTileClick(index)}
            >
              <span className="seg-tile-text">{opt.label}</span>
              {opt.status && <i className={`seg-tile-dot is-${opt.status}`} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <div className="seg-tile-range-status">
        {anchorIdx !== null
          ? `已选第 ${options[anchorIdx]?.label ?? ''} 段为起点，再点击结束段完成区间`
          : hasRange
            ? minIdx === maxIdx
              ? `当前范围：仅第 ${options[minIdx]?.label ?? ''} 段`
              : `当前范围：第 ${options[minIdx]?.label ?? ''} — ${options[maxIdx]?.label ?? ''} 段`
            : '点击起止方块选择段区间'}
      </div>
    </div>
  );
}

/**
 * Compact scope dropdown with a 1-char "总" whole-scene tile + numbered segment tiles supporting
 * both single-segment pick and two-click contiguous range selection (e.g. 第 a — b 段).
 */
export function SegmentScopeRangeDropdown({
  id,
  ariaLabel,
  dataOdId,
  allLabel = '总',
  allTitle,
  allTriggerLabel,
  segments,
  startValue,
  endValue,
  disabled = false,
  preferSide = 'auto',
  maxMenuWidth = 312,
  className = '',
  onChange,
}: {
  readonly id?: string;
  readonly ariaLabel: string;
  readonly dataOdId?: string;
  readonly allLabel?: string;
  readonly allTitle?: string;
  readonly allTriggerLabel?: string;
  readonly segments: readonly SegmentTileOption[];
  readonly startValue: string;
  readonly endValue: string;
  readonly disabled?: boolean;
  readonly preferSide?: SelectPreferSide;
  readonly maxMenuWidth?: number;
  readonly className?: string;
  readonly onChange: (nextStart: string, nextEnd: string) => void;
}): React.ReactElement {
  const autoId = useId();
  const listboxId = id ? `${id}-listbox` : `${autoId}-listbox`;
  const triggerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [anchorIdx, setAnchorIdx] = useState<number | null>(null);
  const [placement, setPlacement] = useState<SelectMenuPlacement>({
    side: preferSide === 'above' ? 'above' : 'below',
    top: 44,
    left: 12,
    minWidth: 220,
    maxWidth: maxMenuWidth,
    maxHeight: 260,
  });

  useEffect(() => {
    setAnchorIdx(null);
  }, [segments.length, disabled]);

  useEffect(() => {
    if (!open) setAnchorIdx(null);
  }, [open]);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  const idxA = segments.findIndex((opt) => opt.value === startValue);
  const idxB = segments.findIndex((opt) => opt.value === (endValue || startValue));
  const isWholeScene = idxA < 0;
  const minIdx = isWholeScene ? -1 : idxB < 0 ? idxA : Math.min(idxA, idxB);
  const maxIdx = isWholeScene ? -1 : idxB < 0 ? idxA : Math.max(idxA, idxB);
  const isRange = !isWholeScene && minIdx !== maxIdx;

  const nativeValue = isWholeScene
    ? ''
    : isRange
      ? `${segments[minIdx]!.value}..${segments[maxIdx]!.value}`
      : segments[minIdx]!.value;

  const singleStatusTag = (opt: SegmentTileOption): string =>
    opt.status === 'ready'
      ? '（已有视频）'
      : opt.status === 'occupied'
        ? '（已有提示词）'
        : '（未生成提示词）';

  const triggerText = isWholeScene
    ? (allTriggerLabel ?? allLabel)
    : isRange
      ? `第 ${segments[minIdx]!.label}—${segments[maxIdx]!.label} 段（共 ${maxIdx - minIdx + 1} 段）`
      : `第 ${segments[minIdx]!.label} 段${singleStatusTag(segments[minIdx]!)}`;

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
            optionCount: Math.max(3, Math.ceil((segments.length + 1) / 7) + 2),
            preferSide,
            maxMenuHeight: 260,
            maxMenuWidth,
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
  }, [open, segments.length, preferSide, maxMenuWidth]);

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
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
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
  }, [open]);

  const pickWholeScene = (): void => {
    if (disabled) return;
    setAnchorIdx(null);
    if (!isWholeScene) onChange('', '');
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleSegmentTileClick = (idx: number): void => {
    const clicked = segments[idx];
    if (!clicked || disabled || clicked.disabled) return;
    if (anchorIdx === null) {
      setAnchorIdx(idx);
      onChange(clicked.value, clicked.value);
      return;
    }
    const lo = Math.min(anchorIdx, idx);
    const hi = Math.max(anchorIdx, idx);
    const startOpt = segments[lo] ?? clicked;
    const endOpt = segments[hi] ?? clicked;
    setAnchorIdx(null);
    onChange(startOpt.value, endOpt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <span className={`seg-tile-dropdown${className ? ` ${className}` : ''}`}>
      <select
        className="seg-tile-native"
        id={id}
        aria-label={ariaLabel}
        data-od-id={dataOdId}
        tabIndex={-1}
        disabled={disabled}
        value={nativeValue}
        onChange={(event) => {
          const val = event.target.value;
          if (!val) {
            onChange('', '');
            return;
          }
          if (val.includes('..')) {
            const [s, e] = val.split('..');
            onChange(s ?? '', e ?? s ?? '');
            return;
          }
          onChange(val, val);
        }}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.preventDefault();
          if (disabled) return;
          triggerRef.current?.focus();
          setOpen((prev) => !prev);
        }}
      >
        <option value="">{allTriggerLabel ?? allLabel}</option>
        {segments.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.nativeLabel ?? opt.triggerLabel ?? `第 ${opt.label} 段`}
          </option>
        ))}
        {isRange && (
          <option value={nativeValue}>
            {`第 ${segments[minIdx]!.label}—${segments[maxIdx]!.label} 段`}
          </option>
        )}
      </select>
      <div
        ref={triggerRef}
        role="combobox"
        tabIndex={disabled ? -1 : 0}
        className={`app-select-trigger seg-tile-dropdown-trigger${open ? ' is-open' : ''}`}
        aria-disabled={disabled ? 'true' : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        data-select-trigger={id}
        data-od-id={dataOdId ? `${dataOdId}-trigger` : undefined}
        title={isWholeScene ? (allTitle ?? allTriggerLabel ?? allLabel) : triggerText}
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
        <span className="app-select-value">{triggerText}</span>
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
            className={`app-select-menu seg-tile-dropdown-menu seg-scope-menu is-${placement.side}`}
            data-od-id={dataOdId ? `${dataOdId}-menu` : 'seg-scope-menu'}
            data-side={placement.side}
            style={{
              position: 'fixed',
              ...(placement.top !== undefined ? { top: placement.top } : {}),
              ...(placement.bottom !== undefined ? { bottom: placement.bottom } : {}),
              left: placement.left,
              minWidth: Math.min(240, placement.maxWidth),
              maxWidth: placement.maxWidth,
            }}
          >
            <div
              id={listboxId}
              className="seg-tile-grid seg-tile-dropdown-grid is-compact-scope"
              role="listbox"
              aria-label={ariaLabel}
              data-od-id={dataOdId ? `${dataOdId}-tiles` : undefined}
              style={{ maxHeight: Math.max(88, placement.maxHeight - 54) }}
            >
              <button
                type="button"
                role="option"
                aria-selected={isWholeScene}
                data-seg-value=""
                title={allTitle ?? allTriggerLabel ?? allLabel}
                disabled={disabled}
                className={`seg-tile is-compact${isWholeScene ? ' is-selected' : ''}`}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  pickWholeScene();
                }}
              >
                <span className="seg-tile-text">{allLabel}</span>
              </button>
              {segments.map((opt, index) => {
                const isEndpoint = !isWholeScene && (index === minIdx || index === maxIdx);
                const isInRange = !isWholeScene && index > minIdx && index < maxIdx;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isEndpoint || isInRange}
                    data-seg-value={opt.value}
                    title={opt.title}
                    disabled={disabled || opt.disabled}
                    className={`seg-tile is-compact${
                      isEndpoint ? ' is-selected' : isInRange ? ' is-in-range' : ''
                    }`}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      handleSegmentTileClick(index);
                    }}
                  >
                    <span className="seg-tile-text">{opt.label}</span>
                    {opt.status && <i className={`seg-tile-dot is-${opt.status}`} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            <div className="seg-scope-popover-foot">
              {anchorIdx !== null ? (
                <>
                  <span className="seg-scope-hint">
                    已选第 {segments[anchorIdx]?.label ?? ''} 段，点另一段选区间
                  </span>
                  <button
                    type="button"
                    className="seg-scope-confirm-single"
                    data-od-id={dataOdId ? `${dataOdId}-confirm-single` : undefined}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setAnchorIdx(null);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                  >
                    仅该段
                  </button>
                </>
              ) : (
                <>
                  <span className="seg-scope-legend">
                    <span>
                      <i className="seg-scope-dot is-ready" aria-hidden="true" />
                      视频
                    </span>
                    <span>
                      <i className="seg-scope-dot is-occupied" aria-hidden="true" />
                      提示词
                    </span>
                    <span>
                      <i className="seg-scope-dot is-empty" aria-hidden="true" />
                      未生成
                    </span>
                  </span>
                  <span className="seg-scope-hint">点两段选区间</span>
                </>
              )}
            </div>
          </div>,
          document.body,
        )}
    </span>
  );
}
