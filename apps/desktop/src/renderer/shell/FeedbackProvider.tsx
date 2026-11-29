/**
 * Shell-level feedback shared by every module: transient toasts and the custom context menu host.
 * Class names (.toast, .menu) come from the frozen design system; the native browser context menu is
 * never shown outside editable fields.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

export interface ContextMenuItem {
  readonly label: string;
  readonly run?: () => void;
  readonly disabled?: boolean;
  readonly danger?: boolean;
  /** Shortcut hint shown at the right edge. */
  readonly shortcut?: string;
}

export interface ContextMenuSeparator {
  readonly separator: true;
}

export type ContextMenuEntry = ContextMenuItem | ContextMenuSeparator;

export interface FeedbackApi {
  readonly toast: (message: string) => void;
  readonly showMenu: (x: number, y: number, entries: readonly ContextMenuEntry[]) => void;
  readonly closeMenu: () => void;
}

interface ToastEntry {
  readonly id: number;
  readonly message: string;
}

interface OpenMenu {
  readonly x: number;
  readonly y: number;
  readonly entries: readonly ContextMenuEntry[];
}

const TOAST_MILLISECONDS = 3200;
const MENU_WIDTH_ESTIMATE = 220;
const MENU_ROW_HEIGHT = 32;

const FeedbackContext = createContext<FeedbackApi | null>(null);

function isSeparator(entry: ContextMenuEntry): entry is ContextMenuSeparator {
  return 'separator' in entry;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.matches('input, textarea, select');
}

export function FeedbackProvider({
  children,
}: {
  readonly children: ReactNode;
}): React.ReactElement {
  const [toasts, setToasts] = useState<readonly ToastEntry[]>([]);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const nextId = useRef(1);
  const timers = useRef(new Set<number>());

  const toast = useCallback((message: string): void => {
    const id = nextId.current++;
    setToasts((current) => [...current, { id, message }]);
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      setToasts((current) => current.filter((entry) => entry.id !== id));
    }, TOAST_MILLISECONDS);
    timers.current.add(timer);
  }, []);

  const closeMenu = useCallback((): void => setMenu(null), []);

  const showMenu = useCallback(
    (x: number, y: number, entries: readonly ContextMenuEntry[]): void => {
      const height = entries.length * MENU_ROW_HEIGHT + 12;
      setMenu({
        x: Math.max(8, Math.min(x, window.innerWidth - MENU_WIDTH_ESTIMATE - 8)),
        y: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
        entries,
      });
    },
    [],
  );

  useEffect(() => {
    const pendingTimers = timers.current;
    return () => {
      pendingTimers.forEach((timer) => window.clearTimeout(timer));
      pendingTimers.clear();
    };
  }, []);

  useEffect(() => {
    const blockNativeMenu = (event: MouseEvent): void => {
      if (!isEditableTarget(event.target)) event.preventDefault();
    };
    document.addEventListener('contextmenu', blockNativeMenu);
    return () => document.removeEventListener('contextmenu', blockNativeMenu);
  }, []);

  useEffect(() => {
    if (!menu) return undefined;
    const dismiss = (event: Event): void => {
      if (event.target instanceof Element && event.target.closest('.menu')) return;
      setMenu(null);
    };
    const dismissOnEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenu(null);
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', dismissOnEscape);
    window.addEventListener('blur', closeMenu);
    window.addEventListener('resize', closeMenu);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', dismissOnEscape);
      window.removeEventListener('blur', closeMenu);
      window.removeEventListener('resize', closeMenu);
    };
  }, [menu, closeMenu]);

  const api = useMemo(() => ({ toast, showMenu, closeMenu }), [toast, showMenu, closeMenu]);

  return (
    <FeedbackContext.Provider value={api}>
      {children}
      {menu && (
        <div
          className="menu"
          role="menu"
          style={{ left: menu.x, top: menu.y }}
          data-od-id="context-menu"
        >
          {menu.entries.map((entry, index) =>
            isSeparator(entry) ? (
              <hr key={index} />
            ) : (
              <button
                key={index}
                type="button"
                role="menuitem"
                className={entry.danger ? 'danger' : undefined}
                disabled={entry.disabled}
                onClick={() => {
                  setMenu(null);
                  entry.run?.();
                }}
              >
                {entry.label}
                {entry.shortcut && <span className="kbd">{entry.shortcut}</span>}
              </button>
            ),
          )}
        </div>
      )}
      {toasts.map((entry, index) => (
        <div key={entry.id} className="toast" role="status" style={{ bottom: 44 + index * 48 }}>
          {entry.message}
        </div>
      ))}
    </FeedbackContext.Provider>
  );
}

/** The feedback API, or null outside the shell (component tests, static renders). */
export function useOptionalFeedback(): FeedbackApi | null {
  return useContext(FeedbackContext);
}

export function useFeedback(): FeedbackApi {
  const value = useContext(FeedbackContext);
  if (!value) throw new Error('useFeedback must be used inside FeedbackProvider');
  return value;
}
