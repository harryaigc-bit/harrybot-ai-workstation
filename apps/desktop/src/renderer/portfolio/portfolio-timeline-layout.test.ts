import { expect, it } from 'vitest';
import { createTimelineLayout, MIN_NODE_SPACING } from './portfolio-timeline-layout';

it('keeps short intervals local while both zoom levels fit their requested widths', () => {
  const times = [0, 0.1, 600];
  const wide = createTimelineLayout(times, 720),
    small = createTimelineLayout(times, 360);
  expect(wide.width).toBe(720);
  expect(small.width).toBe(360);
  expect(small.position(0.1) - small.position(0)).toBeCloseTo(MIN_NODE_SPACING);
  expect(small.position(600)).toBeCloseTo(360);
  expect(times).toEqual([0, 0.1, 600]);
});
it('maps mouse positions back to the actual times across constrained and long intervals', () => {
  const layout = createTimelineLayout([0, 0.1, 60, 600], 720);
  for (const time of [0, 0.05, 0.1, 17.3, 60, 202, 600])
    expect(layout.time(layout.position(time))).toBeCloseTo(time, 8);
  const points = [0, 0.1, 60, 600].map(layout.position);
  for (let index = 1; index < points.length; index++)
    expect((points[index] ?? 0) - (points[index - 1] ?? 0)).toBeGreaterThanOrEqual(
      MIN_NODE_SPACING - 1e-8,
    );
});
it('keeps every circle separate when there are more points than fit at minimum spacing', () => {
  const layout = createTimelineLayout([0, 0.1, 0.2, 0.3, 600], 40);
  expect(layout.width).toBe(4 * MIN_NODE_SPACING);
  expect(layout.position(600)).toBeCloseTo(layout.width);
  expect(createTimelineLayout([], 240).position(0)).toBe(0);
});
it('keeps scene cards readable and preserves inverse time mapping while shrinking with zoom', () => {
  const times = [0, 5, 10, 15, 1000];
  const normal = createTimelineLayout(times, 720, 96);
  const small = createTimelineLayout(times, 360, 56);
  expect(small.width).toBeLessThan(normal.width);
  for (const layout of [normal, small]) {
    for (const time of times) expect(layout.time(layout.position(time))).toBeCloseTo(time);
  }
  expect(normal.position(5)).toBeCloseTo(96);
  expect(small.position(5)).toBeCloseTo(56);
});
it('uses the exact 18:1 width ratio for 90 and 5 seconds at both zoom levels', () => {
  for (const width of [360, 720]) {
    const layout = createTimelineLayout([0, 5, 95], width, 0);
    expect((layout.position(95) - layout.position(5)) / layout.position(5)).toBeCloseTo(18);
    expect(layout.time(layout.position(32.5))).toBeCloseTo(32.5);
    expect(layout.width).toBe(width);
  }
});
it('translates later blocks without changing their widths when an edited duration grows', () => {
  const before = createTimelineLayout([0, 10, 15, 35], 720, 58);
  const after = createTimelineLayout([0, 20, 25, 45], 720, 58, before.pixelsPerSecond);
  expect(after.position(25) - after.position(20)).toBeCloseTo(
    before.position(15) - before.position(10),
  );
  expect(after.position(45) - after.position(25)).toBeCloseTo(
    before.position(35) - before.position(15),
  );
  expect(after.position(20)).toBeGreaterThan(before.position(10));
  expect(after.width).toBeGreaterThan(before.width);
});
