export interface SelectTriggerBox {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly width: number;
}

export interface SelectViewport {
  readonly width: number;
  readonly height: number;
}

export type SelectOpenSide = 'above' | 'below';
export type SelectPreferSide = 'auto' | 'above' | 'below';

export interface SelectMenuPlacement {
  readonly side: SelectOpenSide;
  readonly top?: number;
  readonly bottom?: number;
  readonly left: number;
  readonly minWidth: number;
  readonly maxWidth: number;
  readonly maxHeight: number;
}

export interface ComputeSelectPlacementOptions {
  readonly optionCount: number;
  readonly preferSide?: SelectPreferSide;
  readonly maxMenuHeight?: number;
  readonly maxMenuWidth?: number;
  readonly measuredWidth?: number;
}

const TOP_SAFE = 44; // Clears 36px custom title bar + 8px breathing room.
const BOTTOM_MARGIN = 10;
const SIDE_MARGIN = 12;
const GAP = 6;
const DEFAULT_MAX_HEIGHT = 320;
const DEFAULT_MAX_WIDTH = 440;

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(value, Math.max(min, max)));

/**
 * Computes fixed viewport coordinates for a portaled select menu so it opens upward when near
 * the bottom edge (or when `preferSide === 'above'`), clamps height inside available space, and
 * stays within the application window horizontally and vertically.
 */
export function computeSelectMenuPlacement(
  trigger: SelectTriggerBox,
  viewport: SelectViewport,
  options: ComputeSelectPlacementOptions,
): SelectMenuPlacement {
  const {
    optionCount,
    preferSide = 'auto',
    maxMenuHeight = DEFAULT_MAX_HEIGHT,
    maxMenuWidth = DEFAULT_MAX_WIDTH,
    measuredWidth,
  } = options;

  const roomAbove = Math.max(0, trigger.top - TOP_SAFE - GAP);
  const roomBelow = Math.max(0, viewport.height - BOTTOM_MARGIN - trigger.bottom - GAP);
  const estimatedHeight = Math.min(maxMenuHeight, Math.max(46, optionCount * 34 + 14));

  let side: SelectOpenSide;
  if (preferSide === 'above') {
    side =
      roomAbove >= Math.min(estimatedHeight, 120) || roomAbove >= roomBelow ? 'above' : 'below';
  } else if (preferSide === 'below') {
    side =
      roomBelow >= Math.min(estimatedHeight, 120) || roomBelow >= roomAbove ? 'below' : 'above';
  } else if (roomBelow >= estimatedHeight) {
    side = 'below';
  } else if (roomAbove >= estimatedHeight) {
    side = 'above';
  } else {
    side = roomAbove > roomBelow ? 'above' : 'below';
  }

  const maxWidth = Math.max(160, Math.min(maxMenuWidth, viewport.width - SIDE_MARGIN * 2));
  const minWidth = Math.min(Math.max(trigger.width, 132), maxWidth);
  const effectiveWidth = Math.min(maxWidth, Math.max(minWidth, measuredWidth ?? minWidth));

  let left: number;
  if (trigger.left + effectiveWidth <= viewport.width - SIDE_MARGIN) {
    left = Math.max(SIDE_MARGIN, trigger.left);
  } else {
    left = clamp(
      trigger.left + trigger.width - effectiveWidth,
      SIDE_MARGIN,
      Math.max(SIDE_MARGIN, viewport.width - SIDE_MARGIN - effectiveWidth),
    );
  }

  if (side === 'above') {
    const rawBottom = viewport.height - trigger.top + GAP;
    const bottom = Math.max(BOTTOM_MARGIN, rawBottom);
    const availableAbove = Math.max(0, viewport.height - bottom - TOP_SAFE);
    const maxHeight = clamp(availableAbove, 88, maxMenuHeight);
    return {
      side: 'above',
      bottom,
      left,
      minWidth,
      maxWidth,
      maxHeight,
    };
  }

  const top = Math.max(TOP_SAFE, trigger.bottom + GAP);
  const availableBelow = Math.max(0, viewport.height - BOTTOM_MARGIN - top);
  const maxHeight = clamp(availableBelow, 88, maxMenuHeight);
  return {
    side: 'below',
    top,
    left,
    minWidth,
    maxWidth,
    maxHeight,
  };
}
