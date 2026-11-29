/**
 * Order of the U1 modules (the upper block; 总设置 is fixed at the bottom and never takes part). The author reorders
 * them by long-pressing and dragging a module; the order is a device convenience kept in local storage, so the
 * shell always works from the default order without it.
 */
export interface Ordered {
  readonly id: string;
}

/**
 * The modules in the saved order. A saved id that no longer exists is ignored; a module the saved order does not
 * know (a new one) keeps its default position relative to the others and goes after the saved ones.
 */
export function applyOrder<T extends Ordered>(
  defaults: readonly T[],
  saved: readonly string[],
): T[] {
  const byId = new Map(defaults.map((item) => [item.id, item]));
  const result: T[] = [];
  for (const id of saved) {
    const item = byId.get(id);
    if (item !== undefined) {
      result.push(item);
      byId.delete(id);
    }
  }
  for (const item of defaults) if (byId.has(item.id)) result.push(item);
  return result;
}

/** `ids` with `id` moved so that it ends up at `toIndex` among the others (clamped). */
export function moveItem(ids: readonly string[], id: string, toIndex: number): string[] {
  const rest = ids.filter((item) => item !== id);
  if (rest.length === ids.length) return [...ids];
  const at = Math.max(0, Math.min(toIndex, rest.length));
  rest.splice(at, 0, id);
  return rest;
}

/**
 * Where a dragged module would be dropped: the number of the OTHER modules whose centre lies above the pointer
 * (so 0 = before the first, `others.length` = after the last).
 */
export function dropIndexFor(
  others: readonly { readonly center: number }[],
  pointerY: number,
): number {
  return others.filter((item) => item.center < pointerY).length;
}
