import { describe, expect, it } from 'vitest';
import { placePopup } from './anchored-pop';

const viewport = { width: 1440, height: 900 };
const pop = { width: 256, height: 220 };
const anchor = (
  top: number,
  left: number,
): { top: number; left: number; width: number; height: number } => ({
  top,
  left,
  width: 22,
  height: 22,
});

describe('viewport-aware popup placement', () => {
  it('sits above the trigger when there is room (the design position)', () => {
    const placed = placePopup(anchor(500, 700), pop, viewport);
    expect(placed.side).toBe('above');
    expect(placed.top).toBe(500 - 6 - 220);
  });

  it('flips below when the page top would clip it', () => {
    const placed = placePopup(anchor(60, 700), pop, viewport);
    expect(placed.side).toBe('below');
    expect(placed.top).toBe(60 + 22 + 6);
  });

  it('goes sideways when neither above nor below fits', () => {
    const placed = placePopup(anchor(100, 500), pop, { width: 1440, height: 260 });
    expect(['right', 'left']).toContain(placed.side);
    expect(placed.top).toBeGreaterThanOrEqual(8);
    expect(placed.top + pop.height).toBeLessThanOrEqual(260 - 8);
  });

  it('never leaves the viewport horizontally', () => {
    const farRight = placePopup(anchor(500, 1430), pop, viewport);
    expect(farRight.left + pop.width).toBeLessThanOrEqual(1440 - 8);
    const farLeft = placePopup(anchor(500, 2), pop, viewport);
    expect(farLeft.left).toBeGreaterThanOrEqual(8);
  });

  it('with no side that fits whole it still stays inside the viewport', () => {
    const placed = placePopup(
      anchor(100, 100),
      { width: 256, height: 300 },
      { width: 300, height: 240 },
    );
    expect(placed.top).toBeGreaterThanOrEqual(8);
    expect(placed.left).toBeGreaterThanOrEqual(8);
  });
});
