/** A compact track keeps short intervals selectable without stretching the whole time range. */
export const MIN_NODE_SPACING = 22;
export function createTimelineLayout(
  times: readonly number[],
  requestedWidth: number,
  minimumSpacing = MIN_NODE_SPACING,
  fixedPixelsPerSecond?: number,
): {
  width: number;
  pixelsPerSecond: number;
  position: (time: number) => number;
  time: (position: number) => number;
} {
  const durations = times.slice(1).map((time, index) => time - (times[index] ?? 0));
  let width = Math.max(requestedWidth, durations.length * minimumSpacing);
  const sizes = durations.map(() => 0);
  let pending = durations.map((_, index) => index),
    remaining = width;
  while (pending.length && fixedPixelsPerSecond === undefined) {
    const duration = pending.reduce((sum, index) => sum + (durations[index] ?? 0), 0);
    if (duration === 0) {
      for (const index of pending) sizes[index] = remaining / pending.length;
      break;
    }
    const small = pending.filter(
      (index) => ((durations[index] ?? 0) / duration) * remaining < minimumSpacing,
    );
    if (!small.length) {
      for (const index of pending) sizes[index] = ((durations[index] ?? 0) / duration) * remaining;
      break;
    }
    for (const index of small) {
      sizes[index] = minimumSpacing;
      remaining -= minimumSpacing;
    }
    const fixed = new Set(small);
    pending = pending.filter((index) => !fixed.has(index));
  }
  if (fixedPixelsPerSecond !== undefined) {
    for (const [index, duration] of durations.entries())
      sizes[index] = Math.max(minimumSpacing, duration * fixedPixelsPerSecond);
    width = sizes.reduce((sum, size) => sum + size, 0);
  }
  const sections = durations.map((duration, index) => ({
    start: times[index] ?? 0,
    duration,
    size: sizes[index] ?? 0,
    x: 0,
  }));
  let x = 0;
  for (const section of sections) {
    section.x = x;
    x += section.size;
  }
  const timed = sections.filter((section) => section.duration > 0);
  return {
    width,
    pixelsPerSecond:
      fixedPixelsPerSecond ??
      (timed.length
        ? Math.min(...timed.map((section) => section.size / section.duration))
        : 1),
    position: (time) => {
      const section =
        sections.find((item) => time <= item.start + item.duration) ?? sections.at(-1);
      return section && section.duration > 0 ? section.x + ((time - section.start) / section.duration) * section.size : (section?.x ?? 0);
    },
    time: (position) => {
      const section = sections.find((item) => position <= item.x + item.size) ?? sections.at(-1);
      return section && section.size > 0
        ? section.start + ((position - section.x) / section.size) * section.duration
        : 0;
    },
  };
}
