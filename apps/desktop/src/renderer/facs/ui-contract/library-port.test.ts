import { describe, expect, it } from 'vitest';
import { loadExpressionCardDetail, loadExpressionCollections } from './library-port';
import { cardFromBuiltInSummary, cardFromExpressionRow } from './expression-card-view-model';
import type { ExpressionLibraryPort } from './library-port';
import { draftContent, draftRecord, expressionRow, SEED } from './test-fixtures';

const CAPS = { supportsBuiltInCopy: true, supportsUserDelete: true };

function port(overrides: Partial<ExpressionLibraryPort> = {}): ExpressionLibraryPort {
  return {
    listExpressionRows: () => Promise.resolve([]),
    listBuiltIns: () => Promise.resolve({ ok: true, data: [] }),
    getBuiltIn: () => Promise.resolve({ ok: true, data: SEED }),
    loadRecord: () => Promise.reject(new Error('unused')),
    ...overrides,
  };
}

describe('library collections come from the real data sources', () => {
  it('splits expression rows into the user collection and seeds into the system collection', async () => {
    const collections = await loadExpressionCollections(
      port({
        listExpressionRows: () =>
          Promise.resolve([
            expressionRow({ id: 'u1', name: 'Mine' }),
            expressionRow({ id: 'b1', name: 'Built-in row', isBuiltIn: 1 }),
          ]),
        listBuiltIns: () =>
          Promise.resolve({
            ok: true,
            data: [
              {
                ref: { scope: 'SYSTEM', id: 'EXP-C01' },
                name: { zh: '强颜欢笑' },
                tier: null,
                builtIn: true,
              },
            ],
          }),
      }),
      CAPS,
    );
    expect(collections.system.map((card) => [card.id, card.source])).toEqual([
      ['EXP-C01', 'knowledge-seed'],
      ['b1', 'expression-row'],
    ]);
    expect(collections.user.map((card) => card.id)).toEqual(['u1']);
    expect(collections.systemUnavailable).toBe(false);
    expect(
      collections.system.every((card) => card.readonly && !card.editable && !card.deletable),
    ).toBe(true);
    expect(collections.user.every((card) => card.editable && !card.readonly)).toBe(true);
  });

  it('shows nothing invented when there is no data: empty collections, never demo seeds', async () => {
    const collections = await loadExpressionCollections(port(), CAPS);
    expect(collections.system).toEqual([]);
    expect(collections.user).toEqual([]);
  });

  it('a failed seed read still yields the user collection and flags the system one', async () => {
    const collections = await loadExpressionCollections(
      port({
        listExpressionRows: () => Promise.resolve([expressionRow({ id: 'u1' })]),
        listBuiltIns: () =>
          Promise.resolve({
            ok: false,
            error: { code: 'X', message: 'down', category: 'UNAVAILABLE', recoverable: false },
          }),
      }),
      CAPS,
    );
    expect(collections.user).toHaveLength(1);
    expect(collections.systemUnavailable).toBe(true);
    const thrown = await loadExpressionCollections(
      port({ listBuiltIns: () => Promise.reject(new Error('x')) }),
      CAPS,
    );
    expect(thrown.systemUnavailable).toBe(true);
  });

  it('does not use any browser storage or demo seed (no localStorage reads)', async () => {
    const reads: string[] = [];
    const original = globalThis.localStorage as Storage | undefined;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => {
          reads.push(key);
          return null;
        },
        setItem: () => undefined,
      },
    });
    try {
      await loadExpressionCollections(port(), CAPS);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original });
    }
    expect(reads).toEqual([]);
  });
});

describe('card detail comes from the real record', () => {
  it('loads the full user card (AU composition, phases) and the full seed card', async () => {
    const lib = port({
      loadRecord: (id) =>
        Promise.resolve({ ok: true, data: draftRecord(id, draftContent()) } as never),
    });
    const userCard = cardFromExpressionRow(expressionRow({ id: 'u1' }), CAPS);
    const full = await loadExpressionCardDetail(lib, userCard, CAPS);
    expect(full?.detailLevel).toBe('full');
    expect(full?.auSummary?.count).toBe(2);
    expect(full?.phaseSummary?.phases).toHaveLength(2);

    const seedCard = cardFromBuiltInSummary(
      {
        ref: { scope: 'SYSTEM', id: 'EXP-C01' },
        name: { zh: '强颜欢笑' },
        tier: null,
        builtIn: true,
      },
      CAPS,
    );
    const seedFull = await loadExpressionCardDetail(lib, seedCard, CAPS);
    expect(seedFull?.detailLevel).toBe('full');
    expect(seedFull?.auSummary?.items.every((item) => item.intensityPercent === null)).toBe(true);
  });

  it('returns null (card unchanged) when the record cannot be read', async () => {
    const userCard = cardFromExpressionRow(expressionRow({ id: 'u1' }), CAPS);
    const failing = port({
      loadRecord: () =>
        Promise.resolve({
          ok: false,
          error: { code: 'NF', message: 'nf', category: 'NOT_FOUND' },
        } as never),
    });
    expect(await loadExpressionCardDetail(failing, userCard, CAPS)).toBeNull();
    const throwing = port({ loadRecord: () => Promise.reject(new Error('x')) });
    expect(await loadExpressionCardDetail(throwing, userCard, CAPS)).toBeNull();
  });
});
