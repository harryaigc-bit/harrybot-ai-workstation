import { describe, expect, it } from 'vitest';
import { mergeStructure, divisionContent } from '@hairuibo/portfolio-production';
import {
  productionFixture,
  sourceId,
} from '../../../../../packages/portfolio-domain/src/testing/production-fixture';

const state = (): ReturnType<typeof productionFixture> => productionFixture();
const work = (s: ReturnType<typeof productionFixture>): string => s.works[0]?.id ?? '';
const existing = (s: ReturnType<typeof productionFixture>): string => s.divisions[0]?.id ?? '';

describe('merging the Story’s acts into the 作品集 divisions', () => {
  it('adds a missing unit with the act’s own id and the work’s kind, and follows the act order', () => {
    const s = state();
    const added = sourceId(90);
    const merged = mergeStructure(
      s,
      new Map([
        [
          work(s),
          [
            { id: added, sortOrder: 0 },
            { id: existing(s), sortOrder: 1 },
          ],
        ],
      ]),
    );
    expect(merged.changed).toBe(true);
    expect(merged.state.divisions.map((d) => [d.id, d.kind])).toEqual([
      [added, 'ACT'],
      [existing(s), 'ACT'],
    ]);
  });

  it('a short drama’s unit is an EPISODE', () => {
    const s = state();
    const drama = {
      ...s,
      works: [{ ...(s.works[0] ?? { id: '', projectId: '' }), kind: 'SHORT_DRAMA' as const }],
    };
    const merged = mergeStructure(
      drama,
      new Map([
        [
          work(s),
          [
            { id: sourceId(91), sortOrder: 0 },
            { id: existing(s), sortOrder: 1 },
          ],
        ],
      ]),
    );
    expect(merged.state.divisions.find((d) => d.id === sourceId(91))?.kind).toBe('EPISODE');
  });

  it('is idempotent: nothing to change returns the same state', () => {
    const s = state();
    const merged = mergeStructure(s, new Map([[work(s), [{ id: existing(s), sortOrder: 0 }]]]));
    expect(merged.changed).toBe(false);
    expect(merged.state).toBe(s);
  });

  it('a unit whose act is gone stays while it holds production content (never discarded)', () => {
    const s = state();
    expect(Object.keys(divisionContent(s, existing(s))).length).toBeGreaterThan(0);
    const merged = mergeStructure(s, new Map([[work(s), []]]));
    expect(merged.state.divisions.map((d) => d.id)).toEqual([existing(s)]);
    expect(merged.state.segments).toEqual(s.segments);
  });

  it('an EMPTY unit whose act is gone leaves with it', () => {
    const s = state();
    const emptyId = sourceId(92);
    const withEmpty = {
      ...s,
      divisions: [
        ...s.divisions,
        { id: emptyId, projectId: s.projectId, workId: work(s), kind: 'ACT' as const },
      ],
    };
    const merged = mergeStructure(
      withEmpty,
      new Map([[work(s), [{ id: existing(s), sortOrder: 0 }]]]),
    );
    expect(merged.state.divisions.map((d) => d.id)).toEqual([existing(s)]);
  });

  it('a unit that lost its act but holds content becomes an archived (detached) unit with a name of its own', () => {
    const s = state();
    const merged = mergeStructure(s, new Map([[work(s), []]]), '2026-10-28T00:00:00.000Z');
    expect(merged.changed).toBe(true);
    expect(merged.state.divisions).toHaveLength(1);
    expect(merged.state.divisions[0]).toMatchObject({
      id: existing(s),
      detachedTitle: '已移除的幕',
      detachedAt: '2026-10-28T00:00:00.000Z',
    });
    // once detached it stays exactly as it is (idempotent)
    const again = mergeStructure(merged.state, new Map([[work(s), []]]));
    expect(again.changed).toBe(false);
  });

  it('keeps the title a unit had when it was detached', () => {
    const s = state();
    const detached = {
      ...s,
      divisions: s.divisions.map((d) => ({
        ...d,
        detachedTitle: '第一幕 · 启程',
        detachedAt: '2026-10-27T00:00:00.000Z',
      })),
    };
    const merged = mergeStructure(detached, new Map([[work(s), []]]));
    expect(merged.changed).toBe(false);
    expect(merged.state.divisions[0]?.detachedTitle).toBe('第一幕 · 启程');
  });
});
