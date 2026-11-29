/**
 * The single U1 rail: upper module buttons, a spacer, then footer modules (总设置).
 *
 * The upper modules can be reordered: long-press a module (about a third of a second) and drag it up or down; the
 * tile follows the pointer, a line shows where it will land, and the order is kept on release (device-local, see
 * u1-order.ts). 总设置 and the other footer modules are fixed and never take part. A short click selects the module
 * as before; a long press WITHOUT dragging is just a click. The browser's native link drag (the file path +
 * #module tooltip with the prohibition sign) is switched off for every module.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { readU1Order, U1_ORDER_EVENT, writeU1Order } from './shell-preferences';
import { isU2Collapsible, u2Collapse, useU2Collapsed } from './u2-collapse';
import { applyOrder, dropIndexFor, moveItem } from './u1-order';
import type { ShellModuleDefinition, ShellModuleId } from './shell-types';

export interface U1NavProps {
  readonly modules: readonly ShellModuleDefinition[];
  readonly active: ShellModuleId | null;
  readonly onSelect: (id: ShellModuleId) => void;
}

/** How long a press must last before it starts a drag, and how far it may move before it is not a long press. */
const LONG_PRESS_MS = 350;
const CANCEL_MOVE_PX = 8;
const DRAG_MOVE_PX = 6;

interface Press {
  readonly id: ShellModuleId;
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  timer: number | null;
  active: boolean;
  moved: boolean;
}

interface Dragging {
  readonly id: ShellModuleId;
  readonly dy: number;
  readonly dropIndex: number;
}

export function U1Nav({ modules, active, onSelect }: U1NavProps): React.ReactElement {
  const defaults = useMemo(
    () => modules.filter((module) => module.placement === 'upper'),
    [modules],
  );
  const footer = modules.filter((module) => module.placement === 'footer');
  const [savedOrder, setSavedOrder] = useState<string[]>(() => readU1Order());
  useEffect(() => {
    const onOrderReset = (): void => setSavedOrder(readU1Order());
    window.addEventListener(U1_ORDER_EVENT, onOrderReset);
    return () => window.removeEventListener(U1_ORDER_EVENT, onOrderReset);
  }, []);
  const upper = useMemo(() => applyOrder(defaults, savedOrder), [defaults, savedOrder]);
  const [dragging, setDragging] = useState<Dragging | null>(null);
  const press = useRef<Press | null>(null);
  const suppressClick = useRef(false);
  const tiles = useRef(new Map<string, HTMLAnchorElement>());

  const collapsedModules = useU2Collapsed();
  // The collapse button acts on the module that is showing: independent per module, only where a U2
  // exists and nothing else controls it (写作台 has its own sidebar control; ComfyUI / 总设置 have no U2).
  const eligible = isU2Collapsible(active);
  const collapsed = active !== null && collapsedModules.has(active);
  const label = !eligible
    ? '此模块没有可收起的二级侧边栏'
    : collapsed
      ? '展开二级侧边栏'
      : '收起二级侧边栏';

  const commit = useCallback(
    (id: string, toIndex: number): void => {
      const ids = upper.map((module) => module.id);
      const next = moveItem(ids, id, toIndex);
      if (next.join('|') === ids.join('|')) return;
      setSavedOrder(next);
      writeU1Order(next);
    },
    [upper],
  );

  const endPress = (): void => {
    const current = press.current;
    if (current?.timer !== null && current?.timer !== undefined) window.clearTimeout(current.timer);
    press.current = null;
    setDragging(null);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLAnchorElement>, id: ShellModuleId): void => {
    if (event.button !== 0) return;
    const target = event.currentTarget;
    const started: Press = {
      id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      timer: null,
      active: false,
      moved: false,
    };
    started.timer = window.setTimeout(() => {
      if (press.current !== started) return;
      started.active = true;
      started.timer = null;
      try {
        target.setPointerCapture(started.pointerId);
      } catch {
        // capture is an aid only; the drag still follows the pointer events that reach the tile
      }
      setDragging({ id, dy: 0, dropIndex: upper.findIndex((module) => module.id === id) });
    }, LONG_PRESS_MS);
    press.current = started;
  };

  const onPointerMove = (event: React.PointerEvent<HTMLAnchorElement>): void => {
    const current = press.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    const dy = event.clientY - current.startY;
    if (!current.active) {
      // moving before the long press elapsed is an ordinary gesture, not a drag
      if (
        Math.abs(dy) > CANCEL_MOVE_PX ||
        Math.abs(event.clientX - current.startX) > CANCEL_MOVE_PX
      ) {
        if (current.timer !== null) window.clearTimeout(current.timer);
        press.current = null;
      }
      return;
    }
    current.moved = Math.abs(dy) > DRAG_MOVE_PX;
    const others = upper
      .filter((module) => module.id !== current.id)
      .map((module) => {
        const rect = tiles.current.get(module.id)?.getBoundingClientRect();
        return { center: rect === undefined ? 0 : rect.top + rect.height / 2 };
      });
    setDragging({ id: current.id, dy, dropIndex: dropIndexFor(others, event.clientY) });
  };

  const onPointerUp = (event: React.PointerEvent<HTMLAnchorElement>): void => {
    const current = press.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    if (current.active && current.moved && dragging !== null) {
      commit(current.id, dragging.dropIndex);
      // the browser still sends a click after the release: it must not select the module that was dragged
      suppressClick.current = true;
      window.setTimeout(() => {
        suppressClick.current = false;
      }, 60);
    }
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // nothing was captured
    }
    endPress();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLAnchorElement>, id: ShellModuleId): void => {
    // keyboard: Alt + ↑ / ↓ moves the focused module one place
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    const at = upper.findIndex((module) => module.id === id);
    commit(id, event.key === 'ArrowUp' ? at - 1 : at + 1);
    window.setTimeout(() => tiles.current.get(id)?.focus(), 0);
  };

  const renderButton = (
    module: ShellModuleDefinition,
    reorderable: boolean,
  ): React.ReactElement => {
    const isDragged = dragging?.id === module.id;
    // the line that shows where the dragged module lands: above the module now at the drop place, or below the last
    let dropClass = '';
    if (dragging !== null && !isDragged && reorderable) {
      const others = upper.filter((item) => item.id !== dragging.id);
      const at = others.findIndex((item) => item.id === module.id);
      if (at === dragging.dropIndex) dropClass = ' u1-drop-before';
      else if (at === others.length - 1 && dragging.dropIndex >= others.length)
        dropClass = ' u1-drop-after';
    }
    return (
      <a
        key={module.id}
        ref={(element) => {
          if (element === null) tiles.current.delete(module.id);
          else tiles.current.set(module.id, element);
        }}
        className={`u1-btn${isDragged ? ' u1-dragging' : ''}${dropClass}`}
        href={`#${module.id}`}
        // no native link drag: that is the file path / #module tooltip with the prohibition sign
        draggable={false}
        data-mod={module.id}
        data-od-id={`u1-${module.id}`}
        aria-current={module.id === active ? 'page' : undefined}
        style={isDragged ? { transform: `translateY(${dragging.dy}px)` } : undefined}
        onDragStart={(event) => event.preventDefault()}
        onPointerDown={reorderable ? (event) => onPointerDown(event, module.id) : undefined}
        onPointerMove={reorderable ? onPointerMove : undefined}
        onPointerUp={reorderable ? onPointerUp : undefined}
        onPointerCancel={reorderable ? endPress : undefined}
        onKeyDown={reorderable ? (event) => onKeyDown(event, module.id) : undefined}
        onClick={(event) => {
          event.preventDefault();
          if (suppressClick.current) {
            suppressClick.current = false;
            return;
          }
          onSelect(module.id);
        }}
      >
        <Icon name={module.icon} size={20} />
        <span>{module.label}</span>
      </a>
    );
  };
  return (
    <nav
      className={`u1${dragging !== null ? ' u1-reordering' : ''}`}
      id="u1"
      data-od-id="u1-nav"
      aria-label="一级导航"
    >
      <button
        type="button"
        className={`icon-btn u1-collapse${collapsed ? ' on' : ''}`}
        data-od-id="u1-u2-toggle"
        aria-label={label}
        aria-pressed={eligible ? collapsed : undefined}
        aria-disabled={!eligible}
        disabled={!eligible}
        title={label}
        onClick={() => {
          if (active !== null) u2Collapse.toggle(active);
        }}
      >
        <Icon name="sidebar" size={17} />
      </button>
      <div className="u1-group">{upper.map((module) => renderButton(module, true))}</div>
      <div className="u1-spacer" />
      <div className="u1-sep" />
      {footer.map((module) => renderButton(module, false))}
    </nav>
  );
}
