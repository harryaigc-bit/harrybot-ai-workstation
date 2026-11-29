/**
 * Order of the 幕 / 集 of one work. The order is the Story acts' `sortOrder` — the one value the 写作台, the
 * 作品集 and the 角色库 all read — so a move in any module is just new sort orders for the acts, nothing else.
 */
export interface OrderedUnit {
  readonly id: string;
  readonly sortOrder: number;
}

export interface SortOrderWrite {
  readonly id: string;
  readonly sortOrder: number;
}

/** Units in display order (sort order, then id — the same tie-break the 作品集 index uses). */
export function inDisplayOrder<T extends OrderedUnit>(units: readonly T[]): T[] {
  return [...units].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
}

/**
 * Moves one unit a place. Returns the sort-order writes that realise it (every unit that is not already at
 * its index gets that index, so the result is 0, 1, 2 …), or null when the unit is already first / last or
 * unknown. Identities never change; only the order does.
 */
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
