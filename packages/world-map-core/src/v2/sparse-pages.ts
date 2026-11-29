import { SPARSE_LIMITS } from './sparse-validation';

/** A future disk adapter must implement atomic commit: throw before any changes,
 * or publish all immutable page replacements. Reads always return detached bytes. */
export interface TerrainPageBacking {
  read(id: string): Uint8Array | undefined;
  commit(pages: ReadonlyMap<string, Uint8Array>): void;
  ids(): readonly string[];
}
export class MemoryTerrainPageBacking implements TerrainPageBacking {
  #pages = new Map<string, Uint8Array>();
  read(id: string): Uint8Array | undefined {
    const bytes = this.#pages.get(id);
    return bytes ? new Uint8Array(bytes) : undefined;
  }
  ids(): readonly string[] {
    return [...this.#pages.keys()].sort();
  }
  commit(pages: ReadonlyMap<string, Uint8Array>): void {
    const next = new Map(this.#pages);
    for (const [id, bytes] of pages) {
      if (!/^-?\d+,-?\d+$/.test(id) || bytes.byteLength !== SPARSE_LIMITS.pageBytes)
        throw new Error('INVALID_PAGE');
      next.set(id, new Uint8Array(bytes));
    }
    if (next.size > SPARSE_LIMITS.maxPages) throw new Error('BACKING_PAGE_BUDGET');
    this.#pages = next;
  }
}
/** Bounded mutable residency. Backing bytes remain authoritative across eviction;
 * commits publish to backing atomically before any resident cache is invalidated. */
export class TerrainPageCache {
  readonly #resident = new Map<string, Uint8Array>();
  #loads = 0;
  #evictions = 0;
  constructor(
    readonly backing: TerrainPageBacking,
    readonly capacity: number,
  ) {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > SPARSE_LIMITS.residentPages)
      throw new Error('RESIDENT_PAGE_BUDGET');
  }
  get(id: string): Uint8Array {
    let page = this.#resident.get(id);
    if (page) this.#resident.delete(id);
    else {
      page = this.backing.read(id);
      this.#loads++;
    }
    if (!page) throw new Error('MISSING_PAGE');
    while (this.#resident.size >= this.capacity) {
      const oldest = this.#resident.keys().next().value;
      if (oldest === undefined) break;
      // Every edit already commits to immutable backing before invalidation.
      // Evicting a clean derived copy must not write the same page again.
      this.#resident.delete(oldest);
      this.#evictions++;
    }
    this.#resident.set(id, page);
    return page;
  }
  commit(pages: ReadonlyMap<string, Uint8Array>): void {
    this.backing.commit(pages);
    for (const id of pages.keys()) this.#resident.delete(id);
  }
  stats(): {
    residentPages: number;
    residentBytes: number;
    backingPages: number;
    backingBytes: number;
    loads: number;
    evictions: number;
  } {
    return {
      residentPages: this.#resident.size,
      residentBytes: this.#resident.size * SPARSE_LIMITS.pageBytes,
      backingPages: this.backing.ids().length,
      backingBytes: this.backing.ids().length * SPARSE_LIMITS.pageBytes,
      loads: this.#loads,
      evictions: this.#evictions,
    };
  }
}
