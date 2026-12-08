export interface OrderedUnit {
  readonly id: string;
  readonly sortOrder: number;
}
export interface SortOrderWrite {
  readonly id: string;
  readonly sortOrder: number;
}
export function inDisplayOrder<T extends OrderedUnit>(units: readonly T[]): T[] {
  return [...units].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
}
export function planUnitMove(
  units: readonly OrderedUnit[],
  id: string,
  direction: -1 | 1,
): SortOrderWrite[] | null {
  const ordered = inDisplayOrder(units).map((unit) => unit.id);
  const from = ordered.indexOf(id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= ordered.length) return null;
  const moved = ordered[from];
  const other = ordered[to];
  if (moved === undefined || other === undefined) return null;
  ordered[from] = other;
  ordered[to] = moved;
  const current = new Map(units.map((unit) => [unit.id, unit.sortOrder]));
  return ordered
    .map((unitId, index) => ({ id: unitId, sortOrder: index }))
    .filter((write) => current.get(write.id) !== write.sortOrder);
}
