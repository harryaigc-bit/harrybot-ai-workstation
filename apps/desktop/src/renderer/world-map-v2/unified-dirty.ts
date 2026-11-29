import type { TerrainPatch, TerrainReader, TerrainSnapshot } from '@hairuibo/shared-types';

/** One bit per saved logical sample; exact Float32 comparison across storage layouts. */
export class UnifiedDirtyTracker {
  private bits: Uint8Array;
  private count = 0;
  private structural = false;
  private metadata = false;
  private readonly pages: Map<string, number>;
  constructor(
    private readonly saved: TerrainSnapshot,
    current: TerrainSnapshot,
  ) {
    const b = saved.terrain.bounds;
    this.bits = new Uint8Array(Math.ceil(((b.maxX - b.minX + 1) * (b.maxY - b.minY + 1)) / 8));
    this.pages = new Map(saved.sparse?.pageIds.map((id, i) => [id, i]));
    const structure = (s: TerrainSnapshot) =>
      JSON.stringify({
        identity: s.terrain.identity,
        regionId: s.terrain.regionId,
        bounds: s.terrain.bounds,
        coordinates: s.terrain.coordinates,
        provenance: s.sparse?.provenance,
        continuation: s.sparse?.continuation,
      });
    this.structural = structure(saved) !== structure(current);
    this.metadata = JSON.stringify(saved.scene) !== JSON.stringify(current.scene);
    if (this.structural) return;
    const currentPages = new Map(current.sparse?.pageIds.map((id, i) => [id, i]));
    for (let y = b.minY; y <= b.maxY; y++)
      for (let x = b.minX; x <= b.maxX; x++) {
        const old = this.offset(saved, this.pages, x, y),
          now = this.offset(current, currentPages, x, y);
        let differs = false;
        for (let j = 0; j < 5; j++)
          if (saved.samples[old + j] !== current.samples[now + j]) differs = true;
        this.set(x, y, differs);
      }
  }
  private offset(s: TerrainSnapshot, pages: Map<string, number>, x: number, y: number): number {
    const b = s.terrain.bounds;
    if (!s.sparse) return ((y - b.minY) * (b.maxX - b.minX + 1) + x - b.minX) * 5;
    const tx = Math.floor(x / 256),
      ty = Math.floor(y / 256),
      page = pages.get(`${tx},${ty}`);
    if (page === undefined) throw new Error('MISSING_SAVED_OWNER');
    return (page * 65536 + (y - ty * 256) * 256 + x - tx * 256) * 5;
  }
  private set(x: number, y: number, different: boolean): void {
    const b = this.saved.terrain.bounds,
      i = (y - b.minY) * (b.maxX - b.minX + 1) + x - b.minX;
    const at = Math.floor(i / 8),
      bit = 1 << (i % 8),
      old = this.bits[at] ?? 0;
    if (Boolean(old & bit) === different) return;
    this.bits[at] = different ? old | bit : old & ~bit;
    this.count += different ? 1 : -1;
  }
  update(patch: TerrainPatch, reader: TerrainReader): void {
    if (this.structural) return;
    const view = new DataView(
      this.saved.samples.buffer,
      this.saved.samples.byteOffset,
      this.saved.samples.byteLength,
    );
    for (const { x, y } of patch.changes) {
      const offset = this.offset(this.saved, this.pages, x, y),
        current = reader.readSample(x, y);
      const valid = this.saved.samples[offset + 4] === 1;
      this.set(
        x,
        y,
        current.status === 'VALID'
          ? !valid || !Object.is(current.elevation, view.getFloat32(offset, true))
          : current.status !== 'NO_DATA' || valid,
      );
    }
  }
  get dirty(): boolean {
    return this.structural || this.metadata || this.count > 0;
  }
}
