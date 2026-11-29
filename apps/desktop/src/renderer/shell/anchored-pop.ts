/**
 * Viewport-aware placement of a popup next to its trigger. Pure geometry: the popup prefers to sit
 * above the trigger (the design's position), flips below when there is not enough room above, then to
 * the side, and is always clamped into the viewport so no part of it can be cut off.
 */
export interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}
export interface Size {
  readonly width: number;
  readonly height: number;
}
export type PopSide = 'above' | 'below' | 'right' | 'left';
export interface PopPlacement {
  readonly side: PopSide;
  readonly top: number;
  readonly left: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(value, Math.max(min, max)));

export function placePopup(
  anchor: Box,
  pop: Size,
  viewport: Size,
  gap = 6,
  margin = 8,
): PopPlacement {
  const centeredLeft = clamp(
    anchor.left + anchor.width / 2 - pop.width / 2,
    margin,
    viewport.width - margin - pop.width,
  );
  const middleTop = clamp(
    anchor.top + anchor.height / 2 - pop.height / 2,
    margin,
    viewport.height - margin - pop.height,
  );
  const roomAbove = anchor.top - gap - margin;
  const roomBelow = viewport.height - (anchor.top + anchor.height) - gap - margin;
  const roomRight = viewport.width - (anchor.left + anchor.width) - gap - margin;
  const roomLeft = anchor.left - gap - margin;
  if (roomAbove >= pop.height)
    return { side: 'above', top: anchor.top - gap - pop.height, left: centeredLeft };
  if (roomBelow >= pop.height)
    return { side: 'below', top: anchor.top + anchor.height + gap, left: centeredLeft };
  if (roomRight >= pop.width)
    return { side: 'right', top: middleTop, left: anchor.left + anchor.width + gap };
  if (roomLeft >= pop.width)
    return { side: 'left', top: middleTop, left: anchor.left - gap - pop.width };
  // Nothing fits whole: use the roomier vertical side and keep the popup inside the viewport.
  const below = roomBelow >= roomAbove;
  return {
    side: below ? 'below' : 'above',
    top: clamp(
      below ? anchor.top + anchor.height + gap : anchor.top - gap - pop.height,
      margin,
      viewport.height - margin - pop.height,
    ),
    left: centeredLeft,
  };
}
