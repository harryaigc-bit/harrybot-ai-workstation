/**
 * Unified corner quarter-circle radial navigation (replaces the standalone 56px U1 rail).
 *
 * At rest, a compact 68px 1/4-circle sits in the configured corner (`top-left` by default) with a
 * smaller concentric 30px `总设置` 1/4-circle nested inside it. On hover/focus, it expands to
 * 88px/40px and fans out the 7 upper module orbs cleanly packed across the full 90° quarter arc
 * (3 inner + 4 outer), showing Chinese label bubbles on hover. In stealth mode (ComfyUI or
 * collapsed U2), the corner shrinks to a 22px transparent trigger until hovered.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { readU1Order, U1_ORDER_EVENT, type NavCornerPosition } from './shell-preferences';
import { applyOrder } from './u1-order';
import type { ShellModuleDefinition, ShellModuleId } from './shell-types';

export interface U1NavProps {
  readonly modules: readonly ShellModuleDefinition[];
  readonly active: ShellModuleId | null;
  readonly onSelect: (id: ShellModuleId) => void;
  readonly corner?: NavCornerPosition;
  readonly stealth?: boolean;
  readonly onExpandedChange?: (expanded: boolean) => void;
}

interface RadialSlot {
  readonly x: number;
  readonly y: number;
}

/**
 * Center offsets (px from corner origin) for 40px orbs closely tiled across the full 90° arc around
 * the 88px expanded core: 3 orbs on the inner arc + 4 orbs on the outer arc, mirror-symmetric.
 */
const RADIAL_SLOTS: readonly RadialSlot[] = [
  { x: 104, y: 42 },
  { x: 79, y: 79 },
  { x: 42, y: 104 },
  { x: 149, y: 40 },
  { x: 125, y: 89 },
  { x: 89, y: 125 },
  { x: 40, y: 149 },
];

function slotForIndex(index: number): RadialSlot {
  const slot = RADIAL_SLOTS[index];
  if (slot) return slot;
  const ring = index - RADIAL_SLOTS.length;
  return { x: 152 - ring * 24, y: 156 + ring * 20 };
}

export function U1Nav({
  modules,
  active,
  onSelect,
  corner = 'top-left',
  stealth,
  onExpandedChange,
}: U1NavProps): React.ReactElement {
  const defaults = useMemo(
    () => modules.filter((module) => module.placement === 'upper'),
    [modules],
  );
  const [savedOrder, setSavedOrder] = useState<string[]>(() => readU1Order());
  useEffect(() => {
    const onOrderReset = (): void => setSavedOrder(readU1Order());
    window.addEventListener(U1_ORDER_EVENT, onOrderReset);
    return () => window.removeEventListener(U1_ORDER_EVENT, onOrderReset);
  }, []);

  const upper = useMemo(() => applyOrder(defaults, savedOrder), [defaults, savedOrder]);
  const settingsModule = useMemo(
    () => modules.find((module) => module.placement === 'footer' || module.id === 'settings'),
    [modules],
  );
  const activeModule = useMemo(
    () => modules.find((module) => module.id === active) ?? null,
    [modules, active],
  );

  const isStealth = stealth ?? active === 'comfyui';
  const [expanded, setExpanded] = useState(false);
  const [settingsHover, setSettingsHover] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const settingsRef = useRef<HTMLAnchorElement | null>(null);
  const satellitesExpanded = expanded && !settingsHover;

  const clearCloseTimer = (): void => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => {
    onExpandedChange?.(satellitesExpanded);
  }, [satellitesExpanded, onExpandedChange]);

  useEffect(() => {
    return () => {
      clearCloseTimer();
      onExpandedChange?.(false);
    };
  }, [onExpandedChange]);

  const openMenu = (): void => {
    clearCloseTimer();
    setExpanded(true);
  };

  const enterSettings = (): void => {
    clearCloseTimer();
    setSettingsHover(true);
    setExpanded(false);
  };

  const scheduleClose = (): void => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setExpanded(false);
      setSettingsHover(false);
    }, 45);
  };

  const handleBlur = (event: React.FocusEvent<HTMLElement>): void => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      clearCloseTimer();
      setExpanded(false);
      setSettingsHover(false);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Escape' && (satellitesExpanded || settingsHover)) {
      event.stopPropagation();
      clearCloseTimer();
      setExpanded(false);
      setSettingsHover(false);
    }
  };

  const handleSelect = (event: React.MouseEvent<HTMLElement>, id: ShellModuleId): void => {
    event.preventDefault();
    clearCloseTimer();
    setExpanded(false);
    setSettingsHover(false);
    onSelect(id);
  };

  return (
    <nav
      id="u1"
      className={`u1-radial is-${corner}${satellitesExpanded ? ' is-expanded' : ''}${settingsHover ? ' is-settings-hover' : ''}${isStealth ? ' is-stealth' : ''}`}
      data-od-id="u1-nav"
      data-corner={corner}
      data-stealth={isStealth ? 'true' : undefined}
      aria-label="一级导航"
      onMouseEnter={(event) => {
        if (settingsRef.current?.contains(event.target as Node)) {
          enterSettings();
          return;
        }
        setSettingsHover(false);
        openMenu();
      }}
      onMouseLeave={() => {
        setSettingsHover(false);
        scheduleClose();
      }}
      onFocus={(event) => {
        if (settingsRef.current?.contains(event.target as Node)) {
          enterSettings();
          return;
        }
        setSettingsHover(false);
        openMenu();
      }}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    >
      <div className="u1-quarter-shield" aria-hidden="true" />
      <button
        type="button"
        className="u1-quarter-core"
        data-od-id="u1-quarter-trigger"
        aria-label={`切换模块（当前：${activeModule?.label ?? '工作站'}）`}
        aria-expanded={satellitesExpanded}
        onMouseEnter={() => {
          setSettingsHover(false);
          openMenu();
        }}
        onClick={() => {
          clearCloseTimer();
          setSettingsHover(false);
          setExpanded((current) => !current);
        }}
      >
        <Icon
          name={activeModule?.icon ?? 'workflow'}
          size={isStealth && !satellitesExpanded && !settingsHover ? 11 : satellitesExpanded ? 22 : 18}
        />
      </button>

      {settingsModule && (
        <a
          ref={settingsRef}
          className={`u1-quarter-settings${active === settingsModule.id ? ' is-active' : ''}`}
          href={`#${settingsModule.id}`}
          draggable={false}
          data-mod={settingsModule.id}
          data-od-id={`u1-${settingsModule.id}`}
          aria-current={active === settingsModule.id ? 'page' : undefined}
          aria-label={settingsModule.label}
          onMouseEnter={enterSettings}
          onMouseLeave={() => setSettingsHover(false)}
          onDragStart={(event) => event.preventDefault()}
          onClick={(event) => handleSelect(event, settingsModule.id)}
        >
          <Icon name={settingsModule.icon} size={satellitesExpanded || settingsHover ? 15 : 12} />
          <span className="u1-sat-tip">{settingsModule.label}</span>
        </a>
      )}

      <div
        className="u1-sat-layer"
        role="group"
        aria-label="功能区块"
        style={{ '--sat-count': upper.length } as React.CSSProperties}
      >
        {upper.map((module, index) => {
          const slot = slotForIndex(index);
          const isActive = module.id === active;
          return (
            <a
              key={module.id}
              className={`u1-sat${isActive ? ' is-active' : ''}`}
              href={`#${module.id}`}
              draggable={false}
              data-mod={module.id}
              data-od-id={`u1-${module.id}`}
              aria-current={isActive ? 'page' : undefined}
              aria-label={module.label}
              style={
                {
                  '--sat-x': `${slot.x}px`,
                  '--sat-y': `${slot.y}px`,
                  '--sat-i': index,
                } as React.CSSProperties
              }
              onDragStart={(event) => event.preventDefault()}
              onClick={(event) => handleSelect(event, module.id)}
            >
              <Icon name={module.icon} size={17} />
              <span className="u1-sat-tip">{module.label}</span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}
