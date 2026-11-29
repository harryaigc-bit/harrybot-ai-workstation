import type { TerrainPatch, TerrainReader, TerrainSnapshot } from '@hairuibo/shared-types';

/** Exact sample difference bits against the acknowledged Save; no lossy hashes. */
export class DocumentDirtyTracker {
  private baseline: TerrainSnapshot;
  private bits = new Uint8Array();
  private count = 0;
  private structural = false;
  private metadata = false;
  private pages = new Map<string, number>();
  constructor(saved: TerrainSnapshot) {
    this.baseline = saved;
    this.reset(saved, saved);
  }
  reset(saved: TerrainSnapshot, current: TerrainSnapshot): void {
    this.baseline = saved;
    this.bits = new Uint8Array(Math.ceil(saved.samples.length / 5 / 8));
    this.count = 0;
    this.pages = new Map(saved.sparse?.pageIds.map((id, i) => [id, i]));
    this.structural =
      saved.snapshotVersion !== current.snapshotVersion ||
      JSON.stringify(saved.terrain) !== JSON.stringify(current.terrain) ||
      JSON.stringify(saved.sparse) !== JSON.stringify(current.sparse) ||
      saved.samples.length !== current.samples.length;
    this.metadata = JSON.stringify(saved.scene) !== JSON.stringify(current.scene);
    if (this.structural) return;
    for (let i = 0; i < saved.samples.length; i += 5) {
      let differs = false;
      for (let j = 0; j < 5; j++)
        if (saved.samples[i + j] !== current.samples[i + j]) differs = true;
      this.set(i / 5, differs);
    }
  }
  private set(index: number, differs: boolean): void {
    const at = Math.floor(index / 8),
      mask = 1 << (index % 8),
      old = this.bits[at] ?? 0;
    if (Boolean(old & mask) === differs) return;
    this.bits[at] = differs ? old | mask : old & ~mask;
    this.count += differs ? 1 : -1;
  }
  update(patch: TerrainPatch, reader: TerrainReader): void {
    if (this.structural) return;
    const b = this.baseline.terrain.bounds;
    const view = new DataView(
      this.baseline.samples.buffer,
      this.baseline.samples.byteOffset,
      this.baseline.samples.byteLength,
    );
    for (const { x, y } of patch.changes) {
      let index: number;
      if (this.baseline.sparse) {
        const tx = Math.floor(x / 256),
          ty = Math.floor(y / 256),
          page = this.pages.get(`${tx},${ty}`);
        if (page === undefined) throw new Error('Missing saved sample owner');
        index = page * 65536 + (y - ty * 256) * 256 + x - tx * 256;
      } else index = (y - b.minY) * (b.maxX - b.minX + 1) + x - b.minX;
      const value = reader.readSample(x, y),
        offset = index * 5;
      const valid = this.baseline.samples[offset + 4] === 1;
      const differs =
        value.status === 'VALID'
          ? !valid || !Object.is(value.elevation, view.getFloat32(offset, true))
          : value.status !== 'NO_DATA' || valid;
      this.set(index, differs);
    }
  }
  get dirty(): boolean {
    return this.structural || this.metadata || this.count > 0;
  }
}
