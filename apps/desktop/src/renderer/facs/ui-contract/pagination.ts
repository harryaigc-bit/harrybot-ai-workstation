/**
 * Pagination helpers shared by the AU list, the selected-AU chips and the Active AU list.
 * The page size is a UI decision (it follows the available height); these helpers only keep the
 * arithmetic deterministic and the current page valid.
 */

export interface Page<T> {
  readonly items: readonly T[];
  /** 0-based, clamped into range. */
  readonly page: number;
  readonly pageSize: number;
  readonly pageCount: number;
  readonly total: number;
}

export function paginate<T>(items: readonly T[], page: number, pageSize: number): Page<T> {
  const size = Math.max(1, Math.floor(pageSize));
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(
    pageCount - 1,
    Math.max(0, Math.floor(Number.isFinite(page) ? page : 0)),
  );
  return {
    items: items.slice(current * size, (current + 1) * size),
    page: current,
    pageSize: size,
    pageCount,
    total: items.length,
  };
}

/** The page that shows the item at `index` (used to bring a newly added / focused item into view). */
export function pageContaining(index: number, pageSize: number): number {
  if (index < 0) return 0;
  return Math.floor(index / Math.max(1, Math.floor(pageSize)));
}
