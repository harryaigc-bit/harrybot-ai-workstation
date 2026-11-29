import { describe, expect, it } from 'vitest';
import { createBlankTerrain } from './terrain-document';
import { captureTerrain, restoreTerrain, sameTerrainContent } from './terrain-snapshot';
import { expansionBounds, planTerrainExpansion } from './terrain-expansion';
import { generateTerrain, terrainNoise } from './terrain-generation';
import { applyTerrainCommand } from './terrain-commands';
import { blank, command, value } from './fixtures.test-support';

describe('expansion seams, original anchors and generation validation', () => {
  it.each(['NORTH', 'SOUTH', 'EAST', 'WEST'])(
    'expands %s without mutating the source',
    (direction) => {
      const doc = value(createBlankTerrain(blank({ baseElevation: 8 }))),
        before = captureTerrain(doc);
      value(applyTerrainCommand(doc, command(0, 0, 12), 0));
      const edited = captureTerrain(doc);
      const bounds = value(expansionBounds(doc, direction, 8));
      const expanded = value(
        restoreTerrain(value(planTerrainExpansion(doc, bounds, { mode: 'FLAT' }))),
      );
      expect(sameTerrainContent(captureTerrain(doc), edited)).toBe(true);
      expect(expanded.describe().bounds).toEqual(bounds);
      for (let y = 0; y <= 2; y++)
        for (let x = 0; x <= 2; x++)
          expect(expanded.readSample(x, y)).toEqual(doc.readSample(x, y));
      expect(sameTerrainContent(before, edited)).toBe(false);
    },
  );
  it('crosses negative tile corners with a deterministic fixed original boundary anchor', () => {
    const doc = value(
      createBlankTerrain(
        blank({ bounds: { minX: -2, minY: -2, maxX: 2, maxY: 2 }, baseElevation: 5 }),
      ),
    );
    const options = { mode: 'NATURAL' as const, seed: 'negative', amplitude: 8, wavelength: 10 };
    const final = { minX: -260, minY: -260, maxX: 2, maxY: 2 };
    const direct = value(planTerrainExpansion(doc, final, options));
    const west = value(planTerrainExpansion(doc, { ...final, minY: -2 }, options));
    const staged = value(planTerrainExpansion(value(restoreTerrain(west)), final, options));
    expect(sameTerrainContent(direct, staged)).toBe(true);
    expect(value(restoreTerrain(staged)).readSample(-256, -256).status).toBe('VALID');
    expect(staged.sparse?.continuation?.sourceDraftRevision).toBe(0);
  });
  it('rejects shrinking, huge extents, changed original continuation parameters and stale source snapshots', () => {
    const doc = value(createBlankTerrain(blank()));
    expect(expansionBounds(doc, 'EAST', 0).ok).toBe(false);
    expect(expansionBounds(doc, 'invalid', 2).ok).toBe(false);
    expect(
      planTerrainExpansion(doc, { minX: 1, minY: 0, maxX: 2, maxY: 2 }, { mode: 'FLAT' }).ok,
    ).toBe(false);
    const old = captureTerrain(doc);
    value(applyTerrainCommand(doc, command(1, 1, 10), 0));
    expect(
      planTerrainExpansion(doc, { minX: 0, minY: 0, maxX: 8, maxY: 8 }, { mode: 'FLAT' }, old).ok,
    ).toBe(false);
    const expanded = value(
      planTerrainExpansion(doc, { minX: 0, minY: 0, maxX: 8, maxY: 8 }, { mode: 'FLAT' }),
    );
    expect(
      planTerrainExpansion(
        value(restoreTerrain(expanded)),
        { minX: 0, minY: 0, maxX: 9, maxY: 9 },
        { mode: 'NATURAL' },
      ).ok,
    ).toBe(false);
    expect(
      planTerrainExpansion(doc, { minX: 0, minY: 0, maxX: 999999, maxY: 999999 }, { mode: 'FLAT' })
        .ok,
    ).toBe(false);
  });
  it('wrapper readers use explicit snapshot metadata to preserve the same continuation across expansion', () => {
    const original = value(createBlankTerrain(blank({ baseElevation: 6 })));
    const first = value(
      planTerrainExpansion(original, { minX: 0, minY: 0, maxX: 5, maxY: 2 }, { mode: 'NATURAL' }),
    );
    const doc = value(restoreTerrain(first)),
      reader = {
        describe: () => doc.describe(),
        readSample: (x: number, y: number) => doc.readSample(x, y),
      };
    const target = { minX: 0, minY: 0, maxX: 5, maxY: 5 };
    expect(
      sameTerrainContent(
        value(planTerrainExpansion(doc, target, { mode: 'NATURAL' })),
        value(planTerrainExpansion(reader, target, { mode: 'NATURAL' }, first)),
      ),
    ).toBe(true);
  });
  it('generation uses world coordinates and validates every seed/parameter budget', () => {
    const parameters = { seed: 'stable', amplitude: 20, wavelength: 16, baseElevation: 3 };
    const a = value(
      restoreTerrain(
        value(
          generateTerrain(blank({ bounds: { minX: -2, minY: -2, maxX: 4, maxY: 4 } }), parameters),
        ),
      ),
    );
    const b = value(
      restoreTerrain(
        value(
          generateTerrain(blank({ bounds: { minX: 0, minY: 0, maxX: 4, maxY: 4 } }), parameters),
        ),
      ),
    );
    for (let y = 0; y <= 4; y++)
      for (let x = 0; x <= 4; x++) expect(a.readSample(x, y)).toEqual(b.readSample(x, y));
    expect(a.readSample(1, 2)).toEqual({
      status: 'VALID',
      elevation: Math.fround(terrainNoise(1, 2, parameters)),
    });
    for (const bad of [
      { seed: '' },
      { amplitude: Infinity },
      { wavelength: 0 },
      { baseElevation: NaN },
      { seed: 'x'.repeat(129) },
    ])
      expect(generateTerrain(blank(), { ...parameters, ...bad }).ok).toBe(false);
  });
});
