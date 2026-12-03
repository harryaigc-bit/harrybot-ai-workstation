/**
 * Modal dialog in the frozen design's style (.backdrop / .dialog), portalled to <body> so no ancestor
 * (for example a backdrop-filter bar) can become the containing block of its fixed backdrop. Escape closes it unless the
 * caller marks it busy; focus stays in the dialog and returns to the opener on close.
 */
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';

export interface DialogProps {
  readonly title: string;
  readonly lead?: ReactNode;
  readonly wide?: boolean;
  /** While true Escape does not close the dialog (an operation is running). */
  readonly busy?: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly footer: ReactNode;
  readonly dataOdId?: string;
  /** Extra class on the backdrop (the design scopes some dialog styles to it, for example `api-dlg`). */
  readonly backdropClass?: string;
  /** Extra class on the dialog box itself (for example `wm-d xl`). */
  readonly boxClass?: string;
  /** No heading of its own: the content carries its title (a detail dialog with a picture column). */
  readonly bare?: boolean;
  /** A × in the top-right corner; a click on the backdrop closes the dialog too (a detail dialog, not a form). */
  readonly dismissible?: boolean;
}

export function Dialog({
  title,
  lead,
  wide,
  busy,
  onClose,
  children,
  footer,
  dataOdId,
  backdropClass,
  boxClass,
  bare,
  dismissible,
}: DialogProps): React.ReactElement {
  const boxRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const busyRef = useRef(busy === true);
  busyRef.current = busy === true;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = boxRef.current?.querySelector<HTMLElement>(
      'input:not([disabled]), textarea:not([disabled]), button:not([disabled])',
    );
    first?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      const layers = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (layers[layers.length - 1] !== boxRef.current?.parentElement) return;
      if (event.key === 'Tab') {
        const box = boxRef.current;
        if (!box) return;
        const targets = [
          ...box.querySelectorAll<HTMLElement>(
            'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        ].filter((element) => element.tabIndex >= 0 && !element.closest('[hidden]'));
        const firstTarget = targets[0];
        const lastTarget = targets[targets.length - 1];
        if (
          !box.contains(document.activeElement) ||
          (event.shiftKey
            ? document.activeElement === firstTarget
            : document.activeElement === lastTarget)
        ) {
          event.preventDefault();
          (event.shiftKey ? lastTarget : firstTarget)?.focus();
        }
      }
      if (event.key === 'Escape' && !busyRef.current) {
        event.stopPropagation();
        closeRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      opener?.focus();
    };
  }, []);

  return createPortal(
    <div
      className={`backdrop open${backdropClass ? ` ${backdropClass}` : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (dismissible === true && event.target === event.currentTarget && !busyRef.current)
          closeRef.current();
      }}
    >
      <div
        ref={boxRef}
        className={`dialog${wide ? ' wide' : ''}${boxClass ? ` ${boxClass}` : ''}`}
        data-od-id={dataOdId}
      >
        {dismissible === true && (
          <button
            type="button"
            className="dialog-x"
            aria-label="关闭"
            data-od-id="dialog-close-x"
            disabled={busy}
            onClick={onClose}
          >
            ×
          </button>
        )}
        {bare !== true && <h3>{title}</h3>}
        {lead && <p className="lead">{lead}</p>}
        <div className="body">{children}</div>
        <div className="foot">{footer}</div>
      </div>
    </div>,
    document.body,
  );
}
