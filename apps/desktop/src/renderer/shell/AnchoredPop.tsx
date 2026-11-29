/**
 * A tooltip-style popup that cannot be clipped. It is rendered in a portal on `document.body` with fixed
 * coordinates, so no parent `overflow` or stacking context can cut it off, and its side (above / below /
 * sideways) is chosen from the room the viewport really has (`placePopup`). It keeps the design's `.pop`
 * look; hovering the popup itself keeps it open through the callbacks of the caller.
 */
import { useLayoutEffect, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { placePopup } from './anchored-pop';
import type { PopPlacement } from './anchored-pop';

export interface AnchoredPopProps {
  readonly anchor: RefObject<HTMLElement | null>;
  readonly open: boolean;
  readonly className?: string;
  readonly dataOdId?: string;
  readonly onPointerEnter?: () => void;
  readonly onPointerLeave?: () => void;
  readonly children: ReactNode;
}

export function AnchoredPop({
  anchor,
  open,
  className = '',
  dataOdId,
  onPointerEnter,
  onPointerLeave,
  children,
}: AnchoredPopProps): React.ReactElement | null {
  const [element, setElement] = useState<HTMLSpanElement | null>(null);
  const [placement, setPlacement] = useState<PopPlacement | null>(null);

  useLayoutEffect(() => {
    if (!open || !element) {
      setPlacement(null);
      return undefined;
    }
    const place = (): void => {
      const trigger = anchor.current?.getBoundingClientRect();
      if (!trigger) return;
      const size = { width: element.offsetWidth, height: element.offsetHeight };
      setPlacement(
        placePopup(
          { top: trigger.top, left: trigger.left, width: trigger.width, height: trigger.height },
          size,
          { width: window.innerWidth, height: window.innerHeight },
        ),
      );
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, element, anchor, children]);

  if (!open) return null;
  return createPortal(
    <span
      ref={setElement}
      className={`pop anchored-pop ${className}`.trim()}
      role="tooltip"
      data-od-id={dataOdId}
      data-side={placement?.side ?? 'measuring'}
      style={{
        position: 'fixed',
        display: 'block',
        top: placement?.top ?? 0,
        left: placement?.left ?? 0,
        right: 'auto',
        bottom: 'auto',
        // measured first, shown once placed
        visibility: placement ? 'visible' : 'hidden',
      }}
      onMouseEnter={onPointerEnter}
      onMouseLeave={onPointerLeave}
    >
      {children}
    </span>,
    document.body,
  );
}
