/**
 * AU Provider / AU Search / AU selection view model — all over the (faked) real knowledge bridge.
 */

import { describe, expect, it, vi } from 'vitest';
import { mergeAuthoringCatalog, createAuKnowledgePort } from './au-knowledge-port';
import type { AuKnowledgeTransport } from './au-knowledge-port';
import {
  buildAuSelectionViewModel,
  matchesAuQuery,
  regionOptionsOf,
} from './au-selection-view-model';
import type { AuSelectionQuery } from './au-selection-view-model';
import { pageContaining, paginate } from './pagination';
import { ANATOMY, AU_SEARCH_RESULTS } from './test-fixtures';

function transport(overrides: Partial<AuKnowledgeTransport> = {}): AuKnowledgeTransport {
  return {
    search: () => Promise.resolve({ ok: true, data: AU_SEARCH_RESULTS }),
    getAnatomy: (code) => {
      const found = ANATOMY[code];
      return Promise.resolve(
        found
          ? { ok: true, data: found }
          : {
              ok: false,
              error: { code: 'NF', message: 'nf', category: 'NOT_FOUND', recoverable: true },
            },
      );
    },
    ...overrides,
  };
}

describe('AU Knowledge port', () => {
  it('lists AUs from the knowledge search: anatomy AU entries only, de-duplicated, sorted', async () => {
    const result = await createAuKnowledgePort(transport()).listAUs();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.map((item) => item.code)).toEqual(['AU1', 'AU4', 'AU12']);
    expect(result.data[0]).toEqual({
      code: 'AU1',
      number: 1,
      summary: 'Inner brows lift.',
      region: null,
    });
  });

  it('asks the real knowledge search for the AU list (no demo list, no network)', async () => {
    const search = vi.fn(transport().search);
    await createAuKnowledgePort(transport({ search })).listAUs();
    expect(search).toHaveBeenCalledWith('AU', 100);
  });

  it('fills region from the knowledge anatomy (primaryRegion) only when asked', async () => {
    const getAnatomy = vi.fn(transport().getAnatomy);
    const port = createAuKnowledgePort(transport({ getAnatomy }));
    await port.listAUs();
    expect(getAnatomy).not.toHaveBeenCalled();
    const withRegions = await port.listAUs({ withRegions: true });
    if (!withRegions.ok) throw new Error('expected ok');
    expect(withRegions.data.map((item) => [item.code, item.region])).toEqual([
      ['AU1', 'brow'],
      ['AU4', 'brow'],
      ['AU12', 'mouth'],
    ]);
  });

  it('a failed anatomy read leaves that region null instead of failing the list', async () => {
    const port = createAuKnowledgePort(
      transport({
        getAnatomy: (code) =>
          code === 'AU4' ? Promise.reject(new Error('boom')) : transport().getAnatomy(code),
      }),
    );
    const result = await port.listAUs({ withRegions: true });
    if (!result.ok) throw new Error('expected ok');
    expect(result.data.find((item) => item.code === 'AU4')?.region).toBeNull();
    expect(result.data.find((item) => item.code === 'AU1')?.region).toBe('brow');
  });

  it('searchAUs uses the deterministic knowledge search and keeps only AU entries', async () => {
    const search = vi.fn(transport().search);
    const result = await createAuKnowledgePort(transport({ search })).searchAUs(' brow ');
    expect(search).toHaveBeenCalledWith('brow', 100);
    expect(result.ok && result.data.length).toBe(3);
    expect(await createAuKnowledgePort(transport()).searchAUs('   ')).toEqual({
      ok: false,
      reason: 'INVALID_INPUT',
    });
  });

  it('getAU returns display metadata; invalid / unknown codes fail without a bridge call', async () => {
    const getAnatomy = vi.fn(transport().getAnatomy);
    const port = createAuKnowledgePort(transport({ getAnatomy }));
    const detail = await port.getAU('AU12');
    expect(detail).toEqual({
      ok: true,
      data: {
        code: 'AU12',
        number: 12,
        summary: 'Lip corners pull up.',
        region: 'mouth',
        muscles: ['zygomaticus major'],
        secondaryRegions: ['cheek'],
        lateralityCapability: 'either side',
      },
    });
    expect(await port.getAU('AU012')).toEqual({ ok: false, reason: 'INVALID_INPUT' });
    expect(getAnatomy).toHaveBeenCalledTimes(1);
    expect(await port.getAU('AU99')).toEqual({ ok: false, reason: 'NOT_FOUND' });
  });

  it('degrades to UNAVAILABLE when the bridge fails or throws', async () => {
    const down = createAuKnowledgePort(
      transport({
        search: () =>
          Promise.resolve({
            ok: false,
            error: { code: 'X', message: 'down', category: 'UNAVAILABLE', recoverable: false },
          }),
      }),
    );
    expect(await down.listAUs()).toEqual({ ok: false, reason: 'UNAVAILABLE' });
    const throwing = createAuKnowledgePort(
      transport({ search: () => Promise.reject(new Error('x')) }),
    );
    expect(await throwing.listAUs()).toEqual({ ok: false, reason: 'UNAVAILABLE' });
  });
});

const ITEMS = [
  { code: 'AU1', number: 1, summary: 'Inner brows lift.', region: 'brow' },
  { code: 'AU4', number: 4, summary: 'Brows drawn together.', region: 'brow' },
  { code: 'AU12', number: 12, summary: 'Lip corners pull up.', region: 'mouth' },
  { code: 'AU26', number: 26, summary: 'Jaw drops.', region: 'mouth' },
] as const;

const QUERY: AuSelectionQuery = {
  query: '',
  region: null,
  listPage: 0,
  listPageSize: 3,
  chipPage: 0,
  chipPageSize: 2,
};

describe('AU search (deterministic, local)', () => {
  it('matches AU code, bare number, summary and region', () => {
    expect(matchesAuQuery(ITEMS[2], 'AU12')).toBe(true);
    expect(matchesAuQuery(ITEMS[2], 'au 12')).toBe(true);
    expect(matchesAuQuery(ITEMS[2], '12')).toBe(true);
    expect(matchesAuQuery(ITEMS[0], '12')).toBe(false);
    expect(matchesAuQuery(ITEMS[2], 'lip')).toBe(true);
    expect(matchesAuQuery(ITEMS[2], 'mouth')).toBe(true);
    expect(matchesAuQuery(ITEMS[2], 'brow')).toBe(false);
    expect(matchesAuQuery(ITEMS[2], '')).toBe(true);
  });

  it('region options come from the knowledge data, not a hand-written table', () => {
    expect(regionOptionsOf(ITEMS)).toEqual(['brow', 'mouth']);
    expect(regionOptionsOf([{ code: 'AU1', number: 1, summary: '', region: null }])).toEqual([]);
  });
});

describe('AU selection view model', () => {
  it('paginates the list, marks active / selected rows, and filters by region and query', () => {
    const vm = buildAuSelectionViewModel({
      status: 'ready',
      items: ITEMS,
      ui: QUERY,
      activeCodes: ['AU4', 'AU12'],
      selectedAuCode: 'AU12',
      readOnly: false,
    });
    expect(vm.list.pageCount).toBe(2);
    expect(vm.list.items.map((row) => [row.code, row.isActive, row.isSelected])).toEqual([
      ['AU1', false, false],
      ['AU4', true, false],
      ['AU12', true, true],
    ]);

    const mouth = buildAuSelectionViewModel({
      status: 'ready',
      items: ITEMS,
      ui: { ...QUERY, region: 'mouth' },
      activeCodes: [],
      selectedAuCode: null,
      readOnly: false,
    });
    expect(mouth.list.items.map((row) => row.code)).toEqual(['AU12', 'AU26']);

    const searched = buildAuSelectionViewModel({
      status: 'ready',
      items: ITEMS,
      ui: { ...QUERY, query: 'jaw' },
      activeCodes: [],
      selectedAuCode: null,
      readOnly: false,
    });
    expect(searched.list.items.map((row) => row.code)).toEqual(['AU26']);
  });

  it('active chips paginate separately, keep draft order and locate the selected chip page', () => {
    const vm = buildAuSelectionViewModel({
      status: 'ready',
      items: ITEMS,
      ui: QUERY,
      activeCodes: ['AU1', 'AU4', 'AU12', 'AU26'],
      selectedAuCode: 'AU12',
      readOnly: true,
    });
    expect(vm.chips.pageCount).toBe(2);
    expect(vm.chips.items.map((chip) => chip.code)).toEqual(['AU1', 'AU4']);
    expect(vm.selectedChipPage).toBe(1);
    expect(vm.readOnly).toBe(true);
    expect(
      buildAuSelectionViewModel({
        status: 'ready',
        items: ITEMS,
        ui: { ...QUERY, chipPage: 1 },
        activeCodes: ['AU1', 'AU4', 'AU12', 'AU26'],
        selectedAuCode: null,
        readOnly: false,
      }).chips.items.map((chip) => chip.code),
    ).toEqual(['AU12', 'AU26']);
  });

  it('out-of-range pages clamp, an empty list is one empty page', () => {
    expect(paginate([1, 2, 3], 9, 2)).toMatchObject({ page: 1, pageCount: 2, items: [3] });
    expect(paginate([], 3, 5)).toMatchObject({ page: 0, pageCount: 1, items: [], total: 0 });
    expect(pageContaining(7, 4)).toBe(1);
    expect(pageContaining(-1, 4)).toBe(0);
  });
});

describe('r84 authoring catalog', () => {
  it('keeps all 86 entries searchable with Chinese names, driver modes and knowledge descriptions', () => {
    const catalog = mergeAuthoringCatalog([
      { code: 'AU12', number: 12, summary: 'live knowledge', region: 'mouth' },
    ]);
    expect(catalog).toHaveLength(86);
    expect(catalog.find((a) => a.code === 'AU12')?.summary).toContain('live knowledge');
    expect(catalog.find((a) => a.code === 'AU61')?.name).toBe('眼球左转');
    expect(catalog.find((a) => a.code === 'AU70')?.mode).toBe('annotation');
    expect(catalog.filter((a) => a.mode === 'morph' || a.mode === 'procedural')).toHaveLength(58);
  });
});
