export interface Ordered {
  readonly id: string;
}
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
export function moveItem(ids: readonly string[], id: string, toIndex: number): string[] {
  const rest = ids.filter((item) => item !== id);
  if (rest.length === ids.length) return [...ids];
  const at = Math.max(0, Math.min(toIndex, rest.length));
  rest.splice(at, 0, id);
  return rest;
}
export function dropIndexFor(
  others: readonly { readonly center: number }[],
  pointerY: number,
): number {
  return others.filter((item) => item.center < pointerY).length;
}
