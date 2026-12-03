import type { TerrainDirtySet, TerrainSessionToken } from '@hairuibo/shared-types';
import type { AsyncPagedTerrain } from '@hairuibo/world-map-core';
import { snapshotPagedTile } from './async-paged-projection';
import { validateContours, type ContourSettings } from './contour-settings';
import type { TileExecutor } from './projection-coordinator';
import { projectionTag, sameTag, type ProjectionTag, type TileProjection } from './tile-projection';
import { MAX_VIEWPORT_TILES } from './unified-viewport-coverage';
export { cameraCoverage, viewportTileIds } from './unified-viewport-coverage';

export interface UnifiedViewportState {
  target: ProjectionTag;
  two: ProjectionTag | null;
  three: ProjectionTag | null;
  applied: ProjectionTag | null;
  coverage: string[];
  displayedCoverage: string[];
  loading: boolean;
  current: boolean;
  error: string | null;
  cachedTiles: number;
  staleResults: number;
  recentJobs: {
    tile: string;
    revision: number;
    snapshotMs: number;
    executionMs: number;
    workerBuildMs: number;
    pageLoads: number;
  }[];
}

/** One paged authority, one sequential snapshot/worker job, atomically published visible coverage. */
export class UnifiedViewport {
  private displayed: ReadonlyMap<string, TileProjection> = new Map();
  private readonly cache = new Map<string, TileProjection>();
  private coverage: string[] = [];
  private target: ProjectionTag;
  private applied: ProjectionTag | null = null;
  private threeAvailable: boolean;
  private readonly views: Record<'two' | 'three', ProjectionTag | null> = {
    two: null,
    three: null,
  };
  private contours: ContourSettings = { interval: 5, minimum: -100, maximum: 200 };
  private generation = 0;
  private publishedGeneration = -1;
  private running: Promise<void> | null = null;
  private abort: AbortController | null = null;
  private closed = false;
  private error: string | null = null;
  private staleResults = 0;
  private readonly recentJobs: UnifiedViewportState['recentJobs'] = [];
  constructor(
    private readonly document: AsyncPagedTerrain,
    private readonly execute: TileExecutor,
    private readonly publish: (
      tiles: ReadonlyMap<string, TileProjection>,
      tag: ProjectionTag,
    ) => void,
    private readonly token: () => TerrainSessionToken,
    threeAvailable = true,
  ) {
    this.threeAvailable = threeAvailable;
    this.target = projectionTag(token());
  }
  get tiles(): ReadonlyMap<string, TileProjection> {
    return this.displayed;
  }
  private isClosed(): boolean {
    return this.closed;
  }
  setCoverage(ids: readonly string[]): void {
    if (this.closed) return;
    const next = [...new Set(ids)];
    if (next.length > MAX_VIEWPORT_TILES)
      throw new Error(`Visible tile budget is ${MAX_VIEWPORT_TILES}`);
    const bounds = this.document.describe().bounds;
    for (const id of next) {
      if (!/^-?\d+,-?\d+$/.test(id)) throw new Error('Invalid viewport tile ID');
      const [x = NaN, y = NaN] = id.split(',').map(Number);
      if (
        !Number.isSafeInteger(x) ||
        !Number.isSafeInteger(y) ||
        x * 256 >= bounds.maxX ||
        (x + 1) * 256 <= bounds.minX ||
        y * 256 >= bounds.maxY ||
        (y + 1) * 256 <= bounds.minY
      )
        throw new Error('Viewport tile outside document');
    }
    const target = projectionTag(this.token());
    if (
      sameTag(target, this.target) &&
      next.length === this.coverage.length &&
      next.every((id, index) => id === this.coverage[index]) &&
      !this.error
    )
      return;
    if (!sameTag(target, this.target)) this.cache.clear();
    this.target = target;
    this.coverage = next;
    this.schedule();
  }
  invalidate(dirty?: TerrainDirtySet): void {
    if (this.closed) return;
    const target = projectionTag(this.token());
    const sameScope = sameTag({ ...this.target, draftRevision: target.draftRevision }, target);
    if (!dirty || !sameScope) this.cache.clear();
    else for (const id of this.cache.keys()) if (affected(id, dirty)) this.cache.delete(id);
    this.target = target;
    this.schedule();
  }
  private schedule(): void {
    this.generation++;
    this.error = null;
    this.abort?.abort();
    this.startPump();
  }
  private startPump(): void {
    if (this.running || this.closed) return;
    this.running = this.pump().finally(() => {
      this.running = null;
      if (!this.closed && !this.error && this.publishedGeneration !== this.generation)
        this.startPump();
    });
  }
  private async pump(): Promise<void> {
    while (!this.isClosed()) {
      const generation = this.generation,
        tag = { ...this.target };
      const id = this.coverage.find((candidate) => !this.cache.has(candidate));
      if (!id) {
        if (!sameTag(tag, projectionTag(this.token()))) {
          this.error = 'STALE_PAGED_PROJECTION';
          this.staleResults++;
          return;
        }
        if (this.publishedGeneration !== generation) {
          const tiles = new Map<string, TileProjection>();
          for (const tileId of this.coverage) {
            const projection = this.cache.get(tileId);
            if (projection) {
              const current = { ...projection, tag: { ...tag } };
              tiles.set(tileId, current);
              this.cache.delete(tileId);
              this.cache.set(tileId, current);
            }
          }
          this.displayed = tiles;
          this.applied = tag;
          this.publishedGeneration = generation;
          this.views.two = this.views.three = null;
          try {
            this.publish(tiles, tag);
          } catch (error) {
            this.error = String(error);
            return;
          }
          if (this.generation !== generation) continue;
        }
        return;
      }
      this.abort = new AbortController();
      try {
        const started = performance.now(),
          loads = this.document.stats().loads;
        const snapshot = await snapshotPagedTile(
          this.document,
          tag,
          id,
          this.contours,
          this.abort.signal,
        );
        const snapshotMs = performance.now() - started,
          executionStart = performance.now();
        if (generation !== this.generation || this.isClosed()) continue;
        const projection = await this.execute(snapshot);
        this.recentJobs.push({
          tile: id,
          revision: tag.draftRevision,
          snapshotMs,
          executionMs: performance.now() - executionStart,
          workerBuildMs: projection.buildMilliseconds ?? 0,
          pageLoads: this.document.stats().loads - loads,
        });
        if (this.recentJobs.length > 64) this.recentJobs.shift();
        if (this.isClosed() || generation !== this.generation) {
          this.staleResults++;
          continue;
        }
        if (
          !sameTag(tag, projectionTag(this.token())) ||
          !sameTag(projection.tag, tag) ||
          projection.id !== id
        )
          throw new Error('STALE_PAGED_PROJECTION');
        this.cache.set(id, projection);
        try {
          this.trimCache();
        } catch (error) {
          this.cache.delete(id);
          throw error;
        }
      } catch (error) {
        if (this.isClosed() || generation !== this.generation) continue;
        this.error = String(error);
        if (this.error.includes('STALE')) this.staleResults++;
        return;
      }
    }
  }
  private trimCache(): void {
    const protectedIds = new Set(this.coverage);
    while (
      this.cache.size > 32 ||
      projectionBytes(this.cache, this.displayed) > 192 * 1024 * 1024
    ) {
      const evict = [...this.cache.keys()].find((id) => !protectedIds.has(id));
      if (!evict) throw new Error('Display cache budget exceeded');
      this.cache.delete(evict);
    }
  }
  markApplied(view: 'two' | 'three', tag: ProjectionTag): boolean {
    if (
      this.closed ||
      this.error ||
      this.publishedGeneration !== this.generation ||
      !sameTag(tag, this.target) ||
      !sameTag(tag, projectionTag(this.token()))
    )
      return false;
    this.views[view] = { ...tag };
    return true;
  }
  setThreeAvailable(available: boolean): void {
    if (this.closed || this.threeAvailable === available) return;
    this.threeAvailable = available;
    this.views.three = null;
  }
  state(): UnifiedViewportState {
    const loading = !this.closed && !this.error && this.publishedGeneration !== this.generation;
    const current =
      !this.closed &&
      !loading &&
      !this.error &&
      sameTag(this.target, projectionTag(this.token())) &&
      this.views.two !== null &&
      sameTag(this.views.two, this.target) &&
      (!this.threeAvailable ||
        (this.views.three !== null && sameTag(this.views.three, this.target)));
    return {
      target: { ...this.target },
      two: this.views.two,
      three: this.views.three,
      applied: this.applied,
      coverage: [...this.coverage],
      displayedCoverage: [...this.displayed.keys()],
      loading,
      current,
      error: this.error,
      cachedTiles: this.cache.size,
      staleResults: this.staleResults,
      recentJobs: this.recentJobs.map((job) => ({ ...job })),
    };
  }
  contextLost(): void {
    this.views.three = null;
  }
  setContours(contours: ContourSettings): void {
    validateContours(contours);
    this.contours = { ...contours };
    this.invalidate();
  }
  async waitForIdle(): Promise<void> {
    while (this.running) await this.running;
  }
  dispose(): void {
    this.closed = true;
    this.generation++;
    this.abort?.abort();
    this.cache.clear();
    this.displayed = new Map();
    this.views.two = this.views.three = this.applied = null;
  }
}

function affected(id: string, dirty: TerrainDirtySet): boolean {
  if (dirty.renderTileIds.includes(id)) return true;
  const bounds = dirty.sampleBounds;
  if (!bounds) return false;
  const [x = NaN, y = NaN] = id.split(',').map(Number);
  return (
    bounds.maxX >= x * 256 - 1 &&
    bounds.minX <= (x + 1) * 256 + 1 &&
    bounds.maxY >= y * 256 - 1 &&
    bounds.minY <= (y + 1) * 256 + 1
  );
}
function projectionBytes(...maps: ReadonlyMap<string, TileProjection>[]): number {
  const buffers = new Set<ArrayBufferLike>();
  for (const map of maps)
    for (const tile of map.values())
      for (const array of [tile.positions, tile.normals, tile.colors, tile.indices, tile.contours])
        buffers.add(array.buffer);
  return [...buffers].reduce((sum, buffer) => sum + buffer.byteLength, 0);
}
