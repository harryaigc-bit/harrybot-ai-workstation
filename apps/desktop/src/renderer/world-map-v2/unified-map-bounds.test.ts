import { describe, expect, it } from 'vitest';
import { Terrain2DView } from './terrain-map-2d';
import { createFixture } from './fixtures';
import { buildTile, projectionTag, snapshotTile } from './tile-projection';

describe('2D viewport coordinates and exact terrain raster', () => {
  it('pans pointer coordinates independently of immutable terrain bounds', () => {
    const session = createFixture('flat'),
      before = session.snapshot();
    const canvas = {
      getBoundingClientRect: () => ({ left: 100, top: 200, width: 200, height: 100 }),
    } as HTMLCanvasElement;
    const view = new Terrain2DView(canvas, session.terrain);
    expect(view.point(200, 250)).toEqual({ east: 0, north: 0 });
    view.setBounds({ minX: -30, minY: 10, maxX: -10, maxY: 30 });
    expect(view.point(100, 200)).toEqual({ east: -30, north: 30 });
    expect(view.point(200, 250)).toEqual({ east: -20, north: 20 });
    expect(view.point(300, 300)).toEqual({ east: -10, north: 10 });
    expect(session.snapshot()).toEqual(before);
    expect(session.terrain.describe().bounds).toEqual({ minX: -32, minY: -32, maxX: 32, maxY: 32 });
    expect(() => view.setBounds({ minX: 0, maxX: 0, minY: 0, maxY: 10 })).toThrow('viewport');
  });

  it('composites full resolution tile buffers into the selected map viewport', () => {
    const session = createFixture('slope'),
      before = session.snapshot();
    let rendered: Uint8ClampedArray = new Uint8ClampedArray();
    const context = {
      createImageData: (width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4),
      }),
      putImageData: (image: { data: Uint8ClampedArray }) => {
        rendered = image.data;
      },
    };
    const canvas = {
      width: 16,
      height: 16,
      getContext: () => context,
    } as unknown as HTMLCanvasElement;
    const view = new Terrain2DView(canvas, session.terrain);
    view.setBounds({ minX: 1, minY: 1, maxX: 10, maxY: 10 });
    const tile = buildTile(
      snapshotTile(session.terrain, projectionTag(session.state().token), '0,0'),
    );
    const positions = tile.positions;
    view.draw(new Map([['0,0', tile]]));
    expect(rendered).toHaveLength(16 * 16 * 4);
    expect(rendered[0]).not.toBe(21);
    expect(tile.positions).toBe(positions);
    expect(session.snapshot()).toEqual(before);
  });
});
