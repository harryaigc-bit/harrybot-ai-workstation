/**
 * AUSelectionPanel view model: AU list (filter, search, page) + selected-AU chips (page).
 *
 * Pure projection of (knowledge list, UI query state, active draft AUs). Filtering is local and
 * deterministic (NFKC + lowercase substring on code / summary / region) so paging never waits on
 * IPC; the port's `searchAUs` is available when a broader knowledge search is wanted.
 */

import { paginate } from './pagination';
import type { Page } from './pagination';
import type { AUListItemViewModel } from './au-knowledge-port';

export type AuCatalogStatus = 'loading' | 'ready' | 'unavailable';

export interface AuSelectionQuery {
  readonly query: string;
  /** Region filter value from `regionOptions`; null = all regions. */
  readonly region: string | null;
  readonly listPage: number;
  readonly listPageSize: number;
  readonly chipPage: number;
  readonly chipPageSize: number;
}

export interface AuListRow extends AUListItemViewModel {
  /** In the draft's AU composition. */
  readonly isActive: boolean;
  /** The AU currently focused in the Active AU panel. */
  readonly isSelected: boolean;
}

export interface AuChip {
  readonly code: string;
  readonly isSelected: boolean;
}

export interface AuSelectionViewModel {
  readonly status: AuCatalogStatus;
  /** Distinct knowledge regions among the loaded items (no hand-written region table). */
  readonly regionOptions: readonly string[];
  readonly query: string;
  readonly region: string | null;
  readonly list: Page<AuListRow>;
  readonly chips: Page<AuChip>;
  /** The page of chips that shows `selectedAuCode` (for "click chip → locate"). */
  readonly selectedChipPage: number | null;
  /** Add / remove is disabled (read-only expression). */
  readonly readOnly: boolean;
}

const norm = (value: string): string => value.normalize('NFKC').toLowerCase().trim();

export function matchesAuQuery(item: AUListItemViewModel, rawQuery: string): boolean {
  const query = norm(rawQuery).replace(/\s+/g, '');
  if (query === '') return true;
  if (/^[1-9][0-9]*$/.test(query)) return String(item.number) === query;
  return (
    norm(item.code).includes(query) ||
    norm(item.summary).includes(norm(rawQuery)) ||
    (item.region !== null && norm(item.region).includes(norm(rawQuery)))
  );
}

export function regionOptionsOf(items: readonly AUListItemViewModel[]): string[] {
  const regions = new Set<string>();
  for (const item of items)
    if (item.region !== null && item.region !== '') regions.add(item.region);
  return [...regions].sort();
}

export function buildAuSelectionViewModel(input: {
  readonly status: AuCatalogStatus;
  readonly items: readonly AUListItemViewModel[];
  readonly ui: AuSelectionQuery;
  /** Draft base AU codes in draft order. */
  readonly activeCodes: readonly string[];
  readonly selectedAuCode: string | null;
  readonly readOnly: boolean;
}): AuSelectionViewModel {
  const { items, ui } = input;
  const active = new Set(input.activeCodes);
  const filtered = items.filter(
    (item) => (ui.region === null || item.region === ui.region) && matchesAuQuery(item, ui.query),
  );
  const rows: AuListRow[] = filtered.map((item) => ({
    ...item,
    isActive: active.has(item.code),
    isSelected: input.selectedAuCode === item.code,
  }));
  const chips: AuChip[] = input.activeCodes.map((code) => ({
    code,
    isSelected: input.selectedAuCode === code,
  }));
  const selectedIndex = chips.findIndex((chip) => chip.isSelected);
  return {
    status: input.status,
    regionOptions: regionOptionsOf(items),
    query: ui.query,
    region: ui.region,
    list: paginate(rows, ui.listPage, ui.listPageSize),
    chips: paginate(chips, ui.chipPage, ui.chipPageSize),
    selectedChipPage:
      selectedIndex < 0 ? null : Math.floor(selectedIndex / Math.max(1, ui.chipPageSize)),
    readOnly: input.readOnly,
  };
}
