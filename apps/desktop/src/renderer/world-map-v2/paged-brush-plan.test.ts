import { describe, expect, it, vi } from 'vitest';
import type { TerrainSessionToken, TerrainV2Result } from '@hairuibo/shared-types';
import { AsyncPagedTerrain, planTerrainCommand, restoreTerrain } from '@hairuibo/world-map-core';
import { createAsyncPageTestStore } from '../../../../../packages/world-map-core/src/v2/async-paged-terrain-test-support';
import { fixtureInput } from './fixtures';
import { planBrush, type BrushSettings } from './terrain-brush';
import { planPagedBrush } from './paged-brush-plan';

function value<T>(result: TerrainV2Result<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

async function setup() {
  const store = createAsyncPageTestStore();
  const scope = { ...fixtureInput().identity, sessionEpoch: crypto.randomUUID() };
  const document = value(
    await AsyncPagedTerrain.create(
      {
        ...fixtureInput(),
        bounds: { minX: -256, minY: -256, maxX: 256, maxY: 256 },
        baseElevation: Math.fround(0.1),
        noData: [
          { x: 0, y: 0 },
          { x: 255, y: 255 },
        ],
      },
      scope,
      store,
      { residentPages: 1 },
    ),
  );
  for (const [x, y, elevation] of [
    [-1, -1, 4.25],
    [0, 1, 11.5],
    [256, 256, -3.75],
  ]) {
    const samples = [{ x: x!, y: y! }];
    await document.ensureSamples(samples);
    value(
      document.applyPatch(
        value(
          planTerrainCommand(document, {
            schemaVersion: '2.0.0',
            identity: scope,
            kind: 'SET_ELEVATION',
            samples,
            elevation: elevation!,
          }),
        ),
        document.describe().draftRevision,
      ),
    );
  }
  const token: TerrainSessionToken = {
    schemaVersion: '2.0.0',
    ...scope,
    sessionId: crypto.randomUUID(),
    expectedRevision: document.describe().draftRevision,
  };
  return { document, token, store };
}

const settings = (kind: BrushSettings['kind']): BrushSettings => ({
  kind,
  radius: 3.5,
  strength: kind === 'SMOOTH' || kind === 'FLATTEN' ? 0.75 : 2.5,
  height: -7,
});

describe('paged brush planning from one bounded authoritative page stream', () => {
  it('accepts a 16384×1 SMOOTH candidate with its bounded three-row halo', async () => {
    const scope = { ...fixtureInput().identity, sessionEpoch: crypto.randomUUID() };
    const document = value(
      await AsyncPagedTerrain.create(
        {
          ...fixtureInput(),
          bounds: { minX: 0, minY: 0, maxX: 16383, maxY: 2 },
          baseElevation: 0,
        },
        scope,
        createAsyncPageTestStore(),
        { residentPages: 1 },
      ),
    );
    await document.ensureSamples([{ x: 8192, y: 1 }]);
    value(
      document.applyPatch(
        value(
          planTerrainCommand(document, {
            schemaVersion: '2.0.0',
            identity: scope,
            kind: 'SET_ELEVATION',
            samples: [{ x: 8192, y: 1 }],
            elevation: 9,
          }),
        ),
        0,
      ),
    );
    const token: TerrainSessionToken = {
      schemaVersion: '2.0.0',
      ...scope,
      sessionId: crypto.randomUUID(),
      expectedRevision: 1,
    };
    const actual = value(
      await planPagedBrush(
        document,
        token,
        [
          { east: 0, north: 1 },
          { east: 16383, north: 1 },
        ],
        { kind: 'SMOOTH', radius: 0.4, strength: 0.5, height: 0 },
      ),
    );
    expect(actual.changes.map((c) => [c.x, c.y, c.before.elevation, c.after.elevation])).toEqual([
      [8191, 1, 0, 0.5],
      [8192, 1, 9, 5],
      [8193, 1, 0, 0.5],
    ]);
    expect(document.stats().residentPages).toBe(1);
    expect(document.describe().draftRevision).toBe(1);
  });

  it.each(['RAISE', 'LOWER', 'FLATTEN', 'SMOOTH'] as const)(
    'matches materialized %s across four negative/positive owners and NoData',
    async (kind) => {
      const { document, token } = await setup();
      const original = value(restoreTerrain(await document.snapshotAsync()));
      document.releasePages(document.describe().ownerTileIds);
      const path = [
        { east: -1.5, north: -1.5 },
        { east: 1.5, north: 1.5 },
      ];
      const expected = planBrush(original, path, settings(kind));
      const ensure = vi.spyOn(document, 'ensurePages');
      const actual = await planPagedBrush(document, token, path, settings(kind));
      expect(actual).toEqual(expected);
      expect(value(actual).changes.length).toBeGreaterThan(0);
      expect(value(actual).changes.some((c) => c.x === 0 && c.y === 0)).toBe(false);
      expect(ensure.mock.calls.length).toBeGreaterThanOrEqual(4);
      expect(ensure.mock.calls.every(([ids]) => ids.length === 1)).toBe(true);
      expect(document.describe().draftRevision).toBe(token.expectedRevision);
      expect(document.stats().residentPages).toBeLessThanOrEqual(1);
      expect(document.stats().dirtyPages).toBe(0);
    },
  );

  it('matches SMOOTH at the inclusive maximum and negative minimum boundaries', async () => {
    const { document, token } = await setup();
    const original = value(restoreTerrain(await document.snapshotAsync()));
    for (const point of [
      { east: 256, north: 256 },
      { east: -256, north: -256 },
    ]) {
      const actual = await planPagedBrush(document, token, [point], settings('SMOOTH'));
      expect(actual).toEqual(planBrush(original, [point], settings('SMOOTH')));
    }
  });

  it('rejects bad settings and over-budget candidates before page loading', async () => {
    const { document, token } = await setup();
    const ensure = vi.spyOn(document, 'ensurePages');
    const huge = await planPagedBrush(document, token, [{ east: 0, north: 0 }], {
      ...settings('SMOOTH'),
      radius: 100,
    });
    expect(huge).toMatchObject({ ok: false, error: { code: 'INVALID_COMMAND' } });
    expect(await planPagedBrush(document, token, [], settings('RAISE'))).toMatchObject({
      ok: false,
      error: { code: 'INVALID_COMMAND' },
    });
    expect(
      await planPagedBrush(document, token, [{ east: 0, north: 0 }], {
        ...settings('RAISE'),
        strength: NaN,
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_COMMAND' } });
    expect(ensure).not.toHaveBeenCalled();
  });

  it('rejects wrong scope, stale revision and cancelled planning before loading', async () => {
    const { document, token } = await setup();
    const ensure = vi.spyOn(document, 'ensurePages');
    const path = [{ east: 0, north: 0 }];
    for (const wrong of [
      { ...token, projectId: crypto.randomUUID() },
      { ...token, sessionEpoch: crypto.randomUUID() },
      { ...token, expectedRevision: 0 },
    ])
      await expect(planPagedBrush(document, wrong, path, settings('RAISE'))).rejects.toThrow();
    const abort = new AbortController();
    abort.abort();
    await expect(
      planPagedBrush(document, token, path, settings('RAISE'), abort.signal),
    ).rejects.toThrow('ABORT');
    expect(ensure).not.toHaveBeenCalled();
  });

  it('rejects a cancellation or new document revision during owner loading', async () => {
    const { document, token } = await setup();
    const ensure = document.ensurePages.bind(document);
    const abort = new AbortController();
    vi.spyOn(document, 'ensurePages').mockImplementationOnce(async (...args) => {
      await ensure(...args);
      abort.abort();
    });
    const path = [{ east: -1, north: -1 }];
    await expect(
      planPagedBrush(document, token, path, settings('SMOOTH'), abort.signal),
    ).rejects.toThrow('ABORT');
    vi.spyOn(document, 'ensurePages').mockImplementationOnce(async (...args) => {
      await ensure(...args);
      value(
        document.applyPatch(
          value(
            planTerrainCommand(document, {
              schemaVersion: '2.0.0',
              identity: token,
              kind: 'SET_ELEVATION',
              samples: [{ x: -1, y: -1 }],
              elevation: 20,
            }),
          ),
          token.expectedRevision,
        ),
      );
    });
    await expect(planPagedBrush(document, token, path, settings('SMOOTH'))).rejects.toThrow(
      'REVISION',
    );
  });
});
