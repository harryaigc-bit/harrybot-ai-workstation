import { describe, expect, it } from 'vitest';
import { createBlankTerrain } from './terrain-document';
import { sampleHeight } from './terrain-sampling';
import { sampleOwner } from './terrain-ownership';
import { applyTerrainCommand } from './terrain-commands';
import { blank, command, value } from './fixtures.test-support';

describe('V2 blank terrain, ownership and sampling', () => {
  it('creates reproducible dimensions, valid zeros and Float32 base values', () => {
    const a = value(createBlankTerrain(blank())),
      b = value(createBlankTerrain(blank()));
    expect(a.describe()).toEqual(b.describe());
    expect(a.describe()).toMatchObject({
      sampleCount: 9,
      allocatedBytes: 327680,
      draftRevision: 0,
    });
    expect(sampleHeight(a, 0.5, 1.5)).toEqual({ status: 'VALID', elevation: 0 });
    const c = value(createBlankTerrain(blank({ baseElevation: 0.1 })));
    expect(c.readSample(1, 1)).toEqual({ status: 'VALID', elevation: Math.fround(0.1) });
  });
  it('copies metadata and does not expose authoritative arrays', () => {
    const input = blank(),
      doc = value(createBlankTerrain(input));
    Object.assign(input.coordinates, { originEast: 99 });
    Object.assign(doc.describe().bounds, { maxX: 99 });
    expect(doc.describe().coordinates.originEast).toBe(0);
    expect(doc.describe().bounds.maxX).toBe(2);
    expect(Object.keys(doc)).toEqual([]);
  });
  it('allocates explicit positive boundary blocks, including four-block corner', () => {
    const doc = value(
      createBlankTerrain(blank({ bounds: { minX: 0, minY: 0, maxX: 256, maxY: 256 } })),
    );
    expect(doc.describe().ownerTileIds).toEqual(['0,0', '0,1', '1,0', '1,1']);
    expect(sampleOwner(256, 256)).toEqual({ tileId: '1,1', offset: 0 });
    value(applyTerrainCommand(doc, command(256, 256, 9), 0));
    expect(doc.readSample(256, 256)).toEqual({ status: 'VALID', elevation: 9 });
    expect(sampleHeight(doc, 256, 256)).toEqual({ status: 'VALID', elevation: 9 });
    expect(sampleHeight(doc, 256.001, 256).status).toBe('OUTSIDE');
  });
  it.each([
    [-1, -1, '-1,-1', 65535],
    [-256, -256, '-1,-1', 0],
    [-257, 0, '-2,0', 255],
    [0, 0, '0,0', 0],
    [256, 255, '1,0', 65280],
  ])('uses floor ownership for (%s,%s)', (x, y, tileId, offset) => {
    expect(sampleOwner(Number(x), Number(y))).toEqual({ tileId, offset });
  });
  it('writes one shared corner and dirties four neighboring render tiles', () => {
    const doc = value(
      createBlankTerrain(blank({ bounds: { minX: -2, minY: -2, maxX: 258, maxY: 258 } })),
    );
    const receipt = value(applyTerrainCommand(doc, command(256, 256, 10), 0));
    expect(receipt.patch.changes).toHaveLength(1);
    expect(receipt.dirty.ownerTileIds).toEqual(['1,1']);
    expect(receipt.dirty.renderTileIds).toEqual(['0,0', '0,1', '1,0', '1,1']);
    expect(receipt.dirty.sampleBounds).toEqual({ minX: 256, minY: 256, maxX: 256, maxY: 256 });
    expect(sampleHeight(doc, 255.5, 256)).toEqual({ status: 'VALID', elevation: 5 });
    expect(sampleHeight(doc, 256.5, 256)).toEqual({ status: 'VALID', elevation: 5 });
  });
  it('samples across the negative-to-zero boundary without competing owners', () => {
    const doc = value(
      createBlankTerrain(blank({ bounds: { minX: -256, minY: -1, maxX: 1, maxY: 1 } })),
    );
    value(applyTerrainCommand(doc, command(0, 0, 4), 0));
    expect(sampleHeight(doc, -0.5, 0)).toEqual({ status: 'VALID', elevation: 2 });
    expect(sampleHeight(doc, 0.5, 0)).toEqual({ status: 'VALID', elevation: 2 });
    expect(sampleHeight(doc, -256, -1)).toEqual({ status: 'VALID', elevation: 0 });
  });
  it('distinguishes outside, NoData, invalid coordinates and valid zero', () => {
    const doc = value(createBlankTerrain(blank({ noData: [{ x: 1, y: 1 }] })));
    expect(sampleHeight(doc, 1, 1).status).toBe('NO_DATA');
    expect(sampleHeight(doc, 0.5, 0.5).status).toBe('NO_DATA');
    expect(sampleHeight(doc, 0, 0)).toEqual({ status: 'VALID', elevation: 0 });
    expect(sampleHeight(doc, 1, 0)).toEqual({ status: 'VALID', elevation: 0 });
    expect(sampleHeight(doc, -0.01, 0).status).toBe('OUTSIDE');
    expect(sampleHeight(doc, NaN, 0).status).toBe('INVALID_COORDINATE');
    expect(doc.readSample(0.5, 0).status).toBe('INVALID_COORDINATE');
  });
  it('uses SW-NE triangles, not bilinear interpolation, on both sides of the diagonal', () => {
    const doc = value(createBlankTerrain(blank()));
    value(applyTerrainCommand(doc, command(1, 1, 8), 0));
    expect(sampleHeight(doc, 0.75, 0.25)).toEqual({ status: 'VALID', elevation: 2 });
    expect(sampleHeight(doc, 0.25, 0.75)).toEqual({ status: 'VALID', elevation: 2 });
    expect(sampleHeight(doc, 0.5, 0.5)).toEqual({ status: 'VALID', elevation: 4 });
    expect(sampleHeight(doc, 1, 1)).toEqual({ status: 'VALID', elevation: 8 });
  });
  it('does not inspect zero-weight NoData vertices on the diagonal', () => {
    const doc = value(
      createBlankTerrain(
        blank({
          baseElevation: 5,
          noData: [
            { x: 1, y: 0 },
            { x: 0, y: 1 },
          ],
        }),
      ),
    );
    expect(sampleHeight(doc, 0.5, 0.5)).toEqual({ status: 'VALID', elevation: 5 });
    expect(sampleHeight(doc, 0.6, 0.5).status).toBe('NO_DATA');
  });
  it('uses explicit origin and anisotropic spacing, including exact fractional lattice edges', () => {
    const c = {
      ...blank().coordinates,
      originEast: 123456.7,
      originNorth: -50,
      spacingEast: 0.1,
      spacingNorth: 3,
    };
    const doc = value(createBlankTerrain(blank({ coordinates: c })));
    value(applyTerrainCommand(doc, command(2, 2, 12), 0));
    expect(sampleHeight(doc, c.originEast + 2 * c.spacingEast, -44)).toEqual({
      status: 'VALID',
      elevation: 12,
    });
  });
  it.each([
    null,
    {},
    blank({ schemaVersion: '1.0.0' as '2.0.0' }),
    blank({ baseElevation: Infinity }),
    blank({ baseElevation: 1e39 }),
    blank({ bounds: { minX: 0, minY: 0, maxX: 0, maxY: 1 } }),
    blank({ bounds: { minX: 0.5, minY: 0, maxX: 2, maxY: 2 } }),
    blank({ bounds: { minX: 0, minY: 0, maxX: 2000, maxY: 2000 } }),
    blank({ bounds: { minX: 0, minY: 0, maxX: 20000, maxY: 1 } }),
    blank({ coordinates: { ...blank().coordinates, spacingEast: 0 } }),
    blank({ coordinates: { ...blank().coordinates, spacingNorth: 1e-12 } }),
    blank({ coordinates: { ...blank().coordinates, originEast: 1e10 } }),
    blank({ noData: [{ x: 3, y: 0 }] }),
    blank({
      noData: [
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ],
    }),
  ])('rejects invalid contract/allocation before creating a document (%#)', (input) => {
    expect(createBlankTerrain(input).ok).toBe(false);
  });
});
