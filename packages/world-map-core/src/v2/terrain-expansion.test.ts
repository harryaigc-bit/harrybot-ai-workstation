import { describe, expect, it } from 'vitest';
import { createBlankTerrain } from './terrain-document';
import { captureTerrain, restoreTerrain, sameTerrainContent } from './terrain-snapshot';
import { planTerrainExpansion } from './terrain-expansion';
import { generateTerrain } from './terrain-generation';
import { blank, value } from './fixtures.test-support';

describe('deterministic generated and expanded authoritative terrain', () => {
  it('records deterministic generation provenance and preserves values on restore', () => {
    const params = { seed: 'mountains', amplitude: 30, wavelength: 10, baseElevation: 10 };
    const a = value(generateTerrain(blank(), params)),
      b = value(generateTerrain(blank(), params));
    expect(sameTerrainContent(a, b)).toBe(true);
    expect(a.sparse?.provenance?.algorithm).toBe('value-noise-v1');
    expect(sameTerrainContent(a, captureTerrain(value(restoreTerrain(a))))).toBe(true);
  });
  it('expansion order preserves every original edit/NoData and deterministic seams', () => {
    const initial = value(
      createBlankTerrain(blank({ baseElevation: 5, noData: [{ x: 1, y: 1 }] })),
    );
    const options = { mode: 'NATURAL' as const, seed: 'same', amplitude: 10, wavelength: 20 };
    const east = { minX: 0, minY: 0, maxX: 20, maxY: 2 },
      north = { minX: 0, minY: 0, maxX: 2, maxY: 20 };
    const whole = { minX: 0, minY: 0, maxX: 20, maxY: 20 };
    const a = value(
      planTerrainExpansion(
        value(restoreTerrain(value(planTerrainExpansion(initial, east, options)))),
        whole,
        options,
      ),
    );
    const b = value(
      planTerrainExpansion(
        value(restoreTerrain(value(planTerrainExpansion(initial, north, options)))),
        whole,
        options,
      ),
    );
    expect(sameTerrainContent(a, b)).toBe(true);
    const restored = value(restoreTerrain(a));
    for (let y = 0; y <= 2; y++)
      for (let x = 0; x <= 2; x++)
        expect(restored.readSample(x, y)).toEqual(initial.readSample(x, y));
    expect(restored.readSample(3, 0).status).toBe('VALID');
  });
});
