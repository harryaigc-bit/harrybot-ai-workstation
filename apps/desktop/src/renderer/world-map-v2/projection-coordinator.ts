import type { TerrainDirtySet } from '@hairuibo/shared-types';
import type { WorldMapDocumentSession } from './document-session';
import { validateContours, type ContourSettings } from './contour-settings';
import { ContourRangeCache } from './contour-range-cache';
import {
  projectionTag,
  renderTileIds,
  sameTag,
  snapshotTile,
  type ProjectionTag,
  type TileProjection,
  type TileSnapshot,
} from './tile-projection';

export interface ProjectionCoordinatorState {
  target: ProjectionTag;
  two: ProjectionTag | null;
  three: ProjectionTag | null;
  current: boolean;
  error: string | null;
  metrics: ProjectionMetrics;
}
interface ProjectionJobMetrics {
  tileId: string;
  revision: number;
  snapshotMs: number;
  executionMs: number;
  workerBuildMs: number;
}
interface ProjectionMetrics {
  snapshots: number;
  snapshotMs: number;
  executionMs: number;
  workerBuildMs: number;
  completedTiles: number;
  staleResults: number;
  recentJobs: ProjectionJobMetrics[];
}
export type TileExecutor = (snapshot: TileSnapshot) => Promise<TileProjection>;
/** One in-flight job, maximum 64 cached tiles/192 MiB. No history lives here. */
export class ProjectionCoordinator {
  readonly tiles = new Map<string, TileProjection>();
  private pending = new Set<string>();
  private validIds = new Set<string>();
  private active = false;
  private closed = false;
  private isClosed(): boolean {
    return this.closed;
  }
  private generation = 0;
  private target: ProjectionTag;
  private contourSettings: ContourSettings | null = null;
  private readonly contourRange = new ContourRangeCache();
  private readonly metrics: ProjectionMetrics = {
    snapshots: 0,
    snapshotMs: 0,
    executionMs: 0,
    workerBuildMs: 0,
    completedTiles: 0,
    staleResults: 0,
    recentJobs: [],
  };
  private resolvedContours: ContourSettings = { interval: 8, minimum: 0, maximum: 0 };
  private visibleTiles: ReadonlySet<string> | null = null;
  private applied: Record<'two' | 'three', ProjectionTag | null> = { two: null, three: null };
  error: string | null = null;
  constructor(
    private readonly session: WorldMapDocumentSession,
    private readonly execute: TileExecutor,
    private readonly ready: (
      tiles: ReadonlyMap<string, TileProjection>,
      tag: ProjectionTag,
    ) => void,
  ) {
    this.target = projectionTag(session.state().token);
  }
  invalidate(dirty?: TerrainDirtySet): void {
    if (this.isClosed()) return;
    this.target = projectionTag(this.session.state().token);
    this.error = null;
    const nextContours =
      this.contourSettings ?? this.contourRange.resolve(this.session.terrain, dirty);
    const contourChanged = nextContours.interval !== this.resolvedContours.interval;
    this.resolvedContours = nextContours;
    const allIds = renderTileIds(this.session.terrain);
    const ids = this.visibleTiles ? allIds.filter((id) => this.visibleTiles?.has(id)) : allIds;
    this.validIds = new Set(ids);
    for (const id of this.tiles.keys()) if (!this.validIds.has(id)) this.tiles.delete(id);
    for (const id of this.pending) if (!this.validIds.has(id)) this.pending.delete(id);
    for (const id of contourChanged ? ids : (dirty?.renderTileIds ?? ids))
      if (this.validIds.has(id)) this.pending.add(id);
    for (const id of ids) if (!this.tiles.has(id)) this.pending.add(id);
    void this.pump();
  }
  private async pump(): Promise<void> {
    if (this.active || this.isClosed()) return;
    this.active = true;
    const generation = this.generation;
    try {
      while (this.pending.size && !this.isClosed() && generation === this.generation) {
        const id = this.pending.values().next().value;
        if (!id) break;
        this.pending.delete(id);
        const started = performance.now();
        const job = snapshotTile(
          this.session.terrain,
          { ...this.target },
          id,
          this.resolvedContours,
        );
        const snapshotMs = performance.now() - started;
        const executionStart = performance.now();
        this.metrics.snapshots++;
        this.metrics.snapshotMs += snapshotMs;
        const result = await this.execute(job);
        const executionMs = performance.now() - executionStart;
        const workerBuildMs = result.buildMilliseconds ?? 0;
        this.metrics.executionMs += executionMs;
        this.metrics.workerBuildMs += workerBuildMs;
        this.metrics.recentJobs.push({
          tileId: id,
          revision: job.tag.draftRevision,
          snapshotMs,
          executionMs,
          workerBuildMs,
        });
        if (this.metrics.recentJobs.length > 64) this.metrics.recentJobs.shift();
        if (this.isClosed() || generation !== this.generation) break;
        if (!this.validIds.has(id)) continue;
        if (!sameTag(result.tag, this.target) || result.id !== id) {
          this.metrics.staleResults++;
          this.pending.add(id);
          continue;
        }
        const bytes = (p: TileProjection): number =>
          p.positions.byteLength +
          p.normals.byteLength +
          p.colors.byteLength +
          p.indices.byteLength +
          p.contours.byteLength;
        const total = [...this.tiles.values()].reduce(
          (sum, p) => sum + (p.id === id ? 0 : bytes(p)),
          bytes(result),
        );
        if (total > 192 * 1024 * 1024 || (!this.tiles.has(id) && this.tiles.size >= 64))
          throw new Error('Display cache budget exceeded');
        this.tiles.set(id, result);
        this.metrics.completedTiles++;
      }
      if (!this.isClosed() && generation === this.generation && !this.pending.size) {
        // Unchanged tiles are valid for the new revision; changed tiles all completed.
        for (const p of this.tiles.values()) p.tag = { ...this.target };
        this.ready(this.tiles, { ...this.target });
      }
    } catch (error) {
      if (!this.isClosed() && generation === this.generation) this.error = String(error);
    } finally {
      this.active = false;
      if (!this.isClosed() && generation !== this.generation) void this.pump();
    }
  }
  markApplied(view: 'two' | 'three', tag: ProjectionTag): boolean {
    if (this.isClosed() || !sameTag(tag, this.target) || this.pending.size || this.error)
      return false;
    this.applied[view] = { ...tag };
    return true;
  }
  state(): ProjectionCoordinatorState {
    return {
      target: { ...this.target },
      two: this.applied.two,
      three: this.applied.three,
      current:
        !this.isClosed() &&
        !this.error &&
        !this.pending.size &&
        !this.active &&
        this.applied.two !== null &&
        this.applied.three !== null &&
        sameTag(this.applied.two, this.target) &&
        sameTag(this.applied.three, this.target),
      error: this.error,
      metrics: { ...this.metrics, recentJobs: this.metrics.recentJobs.map((job) => ({ ...job })) },
    };
  }
  contextLost(): void {
    this.applied.three = null;
  }
  setContours(settings: ContourSettings | null): void {
    if (settings) validateContours(settings);
    this.contourSettings = settings ? { ...settings } : null;
    this.recover();
  }
  setVisibleTiles(ids: readonly string[] | null): void {
    if (ids && ids.length > 64) throw new Error('Visible tile budget is 64');
    this.visibleTiles = ids ? new Set(ids) : null;
    this.recover();
  }
  recover(): void {
    if (!this.isClosed()) {
      this.generation++;
      this.contourRange.clear();
      this.tiles.clear();
      this.pending.clear();
      this.invalidate();
    }
  }
  dispose(): void {
    this.closed = true;
    this.generation++;
    this.tiles.clear();
    this.pending.clear();
    this.applied = { two: null, three: null };
  }
}

/** Worker transport with exactly one request at a time, bounded timeout and termination. */
export function workerExecutor(worker: Worker): { execute: TileExecutor; dispose: () => void } {
  let rejectActive: ((reason: Error) => void) | null = null;
  let closed = false;
  const execute: TileExecutor = (snapshot) =>
    new Promise((resolve, reject) => {
      if (closed || rejectActive) {
        reject(new Error('Worker unavailable'));
        return;
      }
      const finish = (): void => {
        clearTimeout(timer);
        worker.removeEventListener('message', message);
        worker.removeEventListener('error', error);
        rejectActive = null;
      };
      const message = (
        event: MessageEvent<TileProjection | { tag: ProjectionTag; id: string; error: string }>,
      ): void => {
        if (!sameTag(event.data.tag, snapshot.tag) || event.data.id !== snapshot.id) return;
        finish();
        if ('error' in event.data) reject(new Error(event.data.error));
        else resolve(event.data);
      };
      const error = (): void => {
        finish();
        reject(new Error('Terrain worker failed'));
      };
      const timer = setTimeout(() => {
        finish();
        closed = true;
        worker.terminate();
        reject(new Error('Terrain worker timeout'));
      }, 30000);
      rejectActive = (reason) => {
        finish();
        reject(reason);
      };
      worker.addEventListener('message', message);
      worker.addEventListener('error', error);
      worker.postMessage(snapshot, [snapshot.heights.buffer, snapshot.valid.buffer]);
    });
  return {
    execute,
    dispose: () => {
      closed = true;
      rejectActive?.(new Error('Worker disposed'));
      worker.terminate();
    },
  };
}
