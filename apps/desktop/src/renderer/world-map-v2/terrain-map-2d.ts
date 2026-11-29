import { TileRasterCache, type RasterMetrics } from './tile-raster-cache';
import type { TerrainIndexBounds, TerrainReader } from '@hairuibo/shared-types';
import type { MapPoint } from './terrain-brush';
import type { TileProjection } from './tile-projection';
export class Terrain2DView {
  mode: 'contour' | 'hillshade' = 'hillshade';
  private readonly raster = new TileRasterCache();
  private totalMs = 0;
  private viewBounds: TerrainIndexBounds | null = null;
  bounds(): TerrainIndexBounds {
    return { ...(this.viewBounds ?? this.reader.describe().bounds) };
  }
  setBounds(bounds: TerrainIndexBounds): void {
    if (
      !Object.values(bounds).every(Number.isFinite) ||
      bounds.minX >= bounds.maxX ||
      bounds.minY >= bounds.maxY
    )
      throw new Error('Invalid map viewport');
    this.viewBounds = { ...bounds };
  }
  get metrics(): RasterMetrics & { totalMs: number } {
    return { ...this.raster.metrics, totalMs: this.totalMs };
  }
  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly reader: TerrainReader,
  ) {}
  point(clientX: number, clientY: number): MapPoint {
    const r = this.canvas.getBoundingClientRect(),
      d = this.reader.describe(),
      b = this.bounds(),
      c = d.coordinates;
    return {
      east:
        c.originEast +
        (b.minX + ((clientX - r.left) / r.width) * (b.maxX - b.minX)) * c.spacingEast,
      north:
        c.originNorth +
        (b.maxY - ((clientY - r.top) / r.height) * (b.maxY - b.minY)) * c.spacingNorth,
    };
  }
  draw(tiles: ReadonlyMap<string, TileProjection>): void {
    const started = performance.now();
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas2D unavailable');
    const b = this.bounds(),
      c = this.reader.describe().coordinates,
      w = this.canvas.width,
      h = this.canvas.height;
    const image = ctx.createImageData(w, h);
    image.data.set(
      this.raster.draw(
        {
          describe: () => ({ ...this.reader.describe(), bounds: b }),
          readSample: (x, y) => this.reader.readSample(x, y),
        },
        tiles,
        w,
        h,
        this.mode,
      ),
    );
    const screen = (
      p: Float32Array,
      i: number,
      origin: { east: number; north: number },
    ): [number, number] => [
      ((((p[i * 3] ?? 0) + origin.east) / c.spacingEast - b.minX) / (b.maxX - b.minX)) * w,
      ((b.maxY + ((p[i * 3 + 2] ?? 0) - origin.north) / c.spacingNorth) / (b.maxY - b.minY)) * h,
    ];
    ctx.putImageData(image, 0, 0);
    for (const tile of tiles.values()) {
      if (this.mode === 'contour') {
        ctx.strokeStyle = '#e1d7ad';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < tile.contours.length / 3; i += 2) {
          const a = screen(tile.contours, i, tile.displayOrigin),
            d = screen(tile.contours, i + 1, tile.displayOrigin);
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(d[0], d[1]);
        }
        ctx.stroke();
      }
    }
    this.totalMs = performance.now() - started;
  }
}
