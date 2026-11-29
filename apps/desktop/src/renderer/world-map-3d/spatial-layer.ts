/**
 * SpatialLayer — CR-07: renders the editable spatial objects with primitive meshes inside the EXISTING
 * renderer scene (no second engine).
 *
 * Ownership: the layer owns a Group (added to the scene by the renderer), shared unit geometries, one
 * material per object and, for river ribbons, one geometry per object. `releaseGpu()` disposes the GPU
 * side while the context is lost (same B2 contract as terrain/model); `dispose()` releases everything.
 * Meshes are keyed by object id; a representation change rebuilds the body, never the identity.
 *
 * Display frame: X east, Y up, Z = -north, rebased by the display origin (the same rule as the terrain
 * placement adapter): display = (x - E0, z - H0, N0 - y).
 */
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Raycaster,
} from 'three';
import type {
  SpatialDiagnostics,
  SpatialDisplayObject,
  SpatialDisplayOrigin,
} from './spatial-types';

const WALL = 0.15;
const SELECT_COLOR = 0xf4d03f;

// display axis i <- map axis PERM[i] with sign SIGN[i]
const PERM = [0, 2, 1] as const;
const SIGN = [1, 1, -1] as const;

interface Entry {
  data: SpatialDisplayObject;
  group: Group;
  material: MeshStandardMaterial;
  meshes: Mesh[];
  ownedGeometry: BufferGeometry | null;
}

function finite(n: number): boolean {
  return Number.isFinite(n);
}

/** Display-space matrix of a map-frame rigid transform (rotation C R C^T, translation rebased). */
export function displayMatrixElements(
  data: SpatialDisplayObject,
  origin: SpatialDisplayOrigin,
): [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
] {
  const at = (values: readonly number[], index: number): number => values[index] ?? 0;
  const R = data.world.r;
  const m: number[] = [];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      m.push(at(SIGN, i) * at(SIGN, j) * at(R, at(PERM, i) * 3 + at(PERM, j)));
  const t = data.world.t;
  const tx = t[0] - origin.east;
  const ty = t[2] - origin.elevation;
  const tz = origin.north - t[1];
  return [
    at(m, 0),
    at(m, 1),
    at(m, 2),
    tx,
    at(m, 3),
    at(m, 4),
    at(m, 5),
    ty,
    at(m, 6),
    at(m, 7),
    at(m, 8),
    tz,
  ];
}

export class SpatialLayer {
  readonly root = new Group();
  private readonly entries = new Map<string, Entry>();
  private box: BoxGeometry | null = null;
  private cylinder: CylinderGeometry | null = null;
  private cone: ConeGeometry | null = null;
  private edges: EdgesGeometry | null = null;
  private outline: LineSegments | null = null;
  private outlineMaterial: LineBasicMaterial | null = null;
  private selectedId: string | null = null;
  private origin: SpatialDisplayOrigin = { east: 0, north: 0, elevation: 0 };
  private disposed = false;

  constructor() {
    this.root.name = 'SPATIAL_OBJECTS';
  }

  // ---- shared geometries (created lazily, translated so the base sits at y = 0) -------------------------
  private unitBox(): BoxGeometry {
    return (this.box ??= new BoxGeometry(1, 1, 1));
  }
  private unitCylinder(): CylinderGeometry {
    return (this.cylinder ??= new CylinderGeometry(0.5, 0.5, 1, 28));
  }
  private unitCone(): ConeGeometry {
    return (this.cone ??= new ConeGeometry(0.5, 1, 28));
  }

  // ---- reconcile -------------------------------------------------------------------------------------------
  sync(objects: readonly SpatialDisplayObject[], origin: SpatialDisplayOrigin): void {
    if (this.disposed) return;
    this.origin = origin;
    const seen = new Set<string>();
    for (const o of objects) {
      if (!this.valid(o)) continue; // never draw something with non-finite numbers
      seen.add(o.id);
      const cur = this.entries.get(o.id);
      if (!cur) this.entries.set(o.id, this.build(o));
      else this.update(cur, o);
    }
    for (const [id, entry] of [...this.entries]) {
      if (seen.has(id)) continue;
      this.destroy(entry);
      this.entries.delete(id);
    }
    if (this.selectedId !== null && !this.entries.has(this.selectedId)) this.selectedId = null;
    this.applySelection();
  }

  private valid(o: SpatialDisplayObject): boolean {
    return (
      o.size.every((n) => finite(n) && n > 0) &&
      o.world.r.length === 9 &&
      o.world.r.every(finite) &&
      o.world.t.every(finite) &&
      finite(o.opacity)
    );
  }

  private newMaterial(o: SpatialDisplayObject): MeshStandardMaterial {
    const material = new MeshStandardMaterial({
      color: new Color(o.color),
      roughness: 0.9,
      metalness: 0,
      transparent: o.opacity < 1,
      opacity: o.opacity,
      depthWrite: o.opacity >= 1,
      side: o.shape === 'PATH' || o.shape === 'ROOM_SHELL' ? DoubleSide : 0,
    });
    return material;
  }

  private build(o: SpatialDisplayObject): Entry {
    const group = new Group();
    group.name = `SPATIAL_${o.id}`;
    group.matrixAutoUpdate = false;
    const entry: Entry = {
      data: o,
      group,
      material: this.newMaterial(o),
      meshes: [],
      ownedGeometry: null,
    };
    this.root.add(group);
    this.buildBody(entry, o);
    this.place(entry, o);
    return entry;
  }

  private mesh(entry: Entry, geometry: BufferGeometry, id: string): Mesh {
    const m = new Mesh(geometry, entry.material);
    m.userData['spatialId'] = id;
    entry.group.add(m);
    entry.meshes.push(m);
    return m;
  }

  private buildBody(entry: Entry, o: SpatialDisplayObject): void {
    for (const m of entry.meshes) entry.group.remove(m);
    entry.meshes = [];
    if (entry.ownedGeometry) {
      entry.ownedGeometry.dispose();
      entry.ownedGeometry = null;
    }
    if (o.shape === 'ROOM_SHELL') {
      for (let i = 0; i < 4; i++) this.mesh(entry, this.unitBox(), o.id);
    } else if (o.shape === 'PATH') {
      entry.ownedGeometry = this.ribbon(o);
      this.mesh(entry, entry.ownedGeometry, o.id);
    } else {
      this.mesh(
        entry,
        o.shape === 'CYLINDER'
          ? this.unitCylinder()
          : o.shape === 'CONE'
            ? this.unitCone()
            : this.unitBox(),
        o.id,
      );
    }
    this.layoutBody(entry, o);
  }

  /** Size-dependent placement of the body meshes (no geometry rebuild for primitives). */
  private layoutBody(entry: Entry, o: SpatialDisplayObject): void {
    const [sx, sy, sz] = o.size; // east, north, up -> display X, Z, Y
    const [m0, m1, m2, m3] = entry.meshes;
    if (!m0) return;
    if (o.shape === 'ROOM_SHELL') {
      if (!m1 || !m2 || !m3) return;
      const t = Math.min(WALL, sx / 4, sy / 4);
      const set = (m: Mesh, px: number, pz: number, w: number, d: number): void => {
        m.position.set(px, sz / 2, pz);
        m.scale.set(w, sz, d);
      };
      set(m0, 0, sy / 2 - t / 2, sx, t); // north wall (display +Z is south; symmetric anyway)
      set(m1, 0, -(sy / 2 - t / 2), sx, t);
      set(m2, sx / 2 - t / 2, 0, t, Math.max(sy - 2 * t, 0.01));
      set(m3, -(sx / 2 - t / 2), 0, t, Math.max(sy - 2 * t, 0.01));
    } else if (o.shape === 'PATH') {
      m0.position.set(0, 0, 0);
      m0.scale.set(1, 1, 1);
    } else {
      m0.position.set(0, sz / 2, 0);
      m0.scale.set(sx, sz, sy);
    }
  }

  private ribbon(o: SpatialDisplayObject): BufferGeometry {
    const pts = o.pathPoints ?? [];
    const half = (o.pathWidth ?? 4) / 2;
    const positions: number[] = [];
    const index: number[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (!a || !b) continue;
      // local display coordinates: (x, y_up, z = -north)
      const ax = a.x,
        az = -a.y,
        bx = b.x,
        bz = -b.y;
      const dx = bx - ax,
        dz = bz - az;
      const len = Math.hypot(dx, dz) || 1;
      const nx = (-dz / len) * half,
        nz = (dx / len) * half;
      const base = positions.length / 3;
      const y = Math.max(Math.min(o.size[2], 1), 0.05);
      positions.push(
        ax + nx,
        y,
        az + nz,
        ax - nx,
        y,
        az - nz,
        bx + nx,
        y,
        bz + nz,
        bx - nx,
        y,
        bz - nz,
      );
      index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(positions, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }

  private place(entry: Entry, o: SpatialDisplayObject): void {
    const e = displayMatrixElements(o, this.origin);
    entry.group.matrix.set(
      e[0],
      e[1],
      e[2],
      e[3],
      e[4],
      e[5],
      e[6],
      e[7],
      e[8],
      e[9],
      e[10],
      e[11],
      0,
      0,
      0,
      1,
    );
    entry.group.matrixWorldNeedsUpdate = true;
    entry.group.updateMatrixWorld(true);
  }

  private update(entry: Entry, o: SpatialDisplayObject): void {
    const prev = entry.data;
    const bodyChanged =
      prev.shape !== o.shape ||
      (o.shape === 'PATH' &&
        (prev.pathWidth !== o.pathWidth ||
          prev.size[2] !== o.size[2] ||
          JSON.stringify(prev.pathPoints) !== JSON.stringify(o.pathPoints)));
    if (prev.color !== o.color || prev.opacity !== o.opacity || bodyChanged) {
      entry.material.color.set(o.color);
      entry.material.opacity = o.opacity;
      entry.material.transparent = o.opacity < 1;
      entry.material.depthWrite = o.opacity >= 1;
      entry.material.side = o.shape === 'PATH' || o.shape === 'ROOM_SHELL' ? DoubleSide : 0;
      entry.material.needsUpdate = true;
    }
    entry.data = o;
    if (bodyChanged) this.buildBody(entry, o);
    else if (prev.size[0] !== o.size[0] || prev.size[1] !== o.size[1] || prev.size[2] !== o.size[2])
      this.layoutBody(entry, o);
    this.place(entry, o);
  }

  private destroy(entry: Entry): void {
    this.root.remove(entry.group);
    entry.group.clear();
    entry.ownedGeometry?.dispose();
    entry.material.dispose();
  }

  // ---- selection feedback ----------------------------------------------------------------------------------
  setSelection(id: string | null): void {
    this.selectedId = id !== null && this.entries.has(id) ? id : null;
    this.applySelection();
  }

  private applySelection(): void {
    for (const [id, e] of this.entries) {
      const on = id === this.selectedId;
      e.material.emissive.set(on ? 0x332200 : 0x000000);
    }
    if (this.selectedId === null) {
      if (this.outline) this.outline.visible = false;
      return;
    }
    const entry = this.entries.get(this.selectedId);
    if (!entry) {
      if (this.outline) this.outline.visible = false;
      return;
    }
    if (!this.outline) {
      this.edges ??= new EdgesGeometry(this.unitBox());
      this.outlineMaterial ??= new LineBasicMaterial({ color: SELECT_COLOR, depthTest: false });
      this.outline = new LineSegments(this.edges, this.outlineMaterial);
      this.outline.name = 'SPATIAL_SELECTION';
      this.outline.renderOrder = 10;
      this.outline.raycast = () => undefined; // never pickable
    }
    const [sx, sy, sz] = entry.data.size;
    let cx = 0,
      cz = 0;
    if (entry.data.shape === 'PATH' && entry.data.pathPoints) {
      const xs = entry.data.pathPoints.map((p) => p.x);
      const ys = entry.data.pathPoints.map((p) => p.y);
      cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      cz = -(Math.min(...ys) + Math.max(...ys)) / 2;
    }
    this.outline.position.set(cx, sz / 2, cz);
    this.outline.scale.set(sx, sz, sy);
    this.outline.visible = true;
    entry.group.add(this.outline);
  }

  // ---- queries ---------------------------------------------------------------------------------------------
  /** The most specific object hit by the ray (deeper hierarchy wins over a nearer ancestor volume). */
  pick(raycaster: Raycaster): string | null {
    if (this.disposed) return null;
    const hits = raycaster.intersectObjects(this.root.children, true);
    let best: { id: string; depth: number; distance: number } | null = null;
    for (const h of hits) {
      const id = h.object.userData['spatialId'] as string | undefined;
      if (!id) continue;
      const depth = this.entries.get(id)?.data.depth ?? 0;
      if (
        best === null ||
        depth > best.depth ||
        (depth === best.depth && h.distance < best.distance)
      )
        best = { id, depth, distance: h.distance };
    }
    return best?.id ?? null;
  }

  data(id: string): SpatialDisplayObject | null {
    return this.entries.get(id)?.data ?? null;
  }

  /** Display-space position of the object's local origin. */
  originOf(id: string): Vector3 | null {
    const e = this.entries.get(id);
    return e ? new Vector3().setFromMatrixPosition(e.group.matrixWorld) : null;
  }

  /** Display-space bounds (center, size) of one object or of the whole layer. */
  bounds(
    id: string | null,
  ): { center: [number, number, number]; size: [number, number, number] } | null {
    const one = id === null ? undefined : this.entries.get(id);
    const targets = id === null ? [...this.entries.values()] : one ? [one] : [];
    if (targets.length === 0) return null;
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    const corner = new Vector3();
    for (const e of targets) {
      const [sx, sy, sz] = e.data.size;
      let cx = 0,
        cz = 0;
      let hx = sx / 2,
        hz = sy / 2;
      if (e.data.shape === 'PATH' && e.data.pathPoints) {
        const xs = e.data.pathPoints.map((p) => p.x);
        const ys = e.data.pathPoints.map((p) => p.y);
        cx = (Math.min(...xs) + Math.max(...xs)) / 2;
        cz = -(Math.min(...ys) + Math.max(...ys)) / 2;
        hx = (Math.max(...xs) - Math.min(...xs)) / 2 + (e.data.pathWidth ?? 0) / 2;
        hz = (Math.max(...ys) - Math.min(...ys)) / 2 + (e.data.pathWidth ?? 0) / 2;
      }
      for (const dx of [-hx, hx])
        for (const dz of [-hz, hz])
          for (const y of [0, sz]) {
            corner.set(cx + dx, y, cz + dz).applyMatrix4(e.group.matrixWorld);
            min.min(corner);
            max.max(corner);
          }
    }
    const size = max.clone().sub(min);
    const center = min.clone().add(max).multiplyScalar(0.5);
    return {
      center: center.toArray(),
      size: size.toArray(),
    };
  }

  diagnostics(): SpatialDiagnostics {
    let meshes = 0;
    let owned = 0;
    for (const e of this.entries.values()) {
      meshes += e.meshes.length;
      if (e.ownedGeometry) owned++;
    }
    return {
      objects: this.entries.size,
      meshes,
      ownedGeometries: owned,
      materials: this.entries.size,
      selectedId: this.selectedId,
    };
  }

  // ---- lifecycle ---------------------------------------------------------------------------------------------
  /** Context lost: the browser freed every GL object; dispose the GPU side only (CPU data stays). */
  releaseGpu(): void {
    this.box?.dispose();
    this.cylinder?.dispose();
    this.cone?.dispose();
    this.edges?.dispose();
    this.outlineMaterial?.dispose();
    for (const e of this.entries.values()) {
      e.material.dispose();
      e.ownedGeometry?.dispose();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const e of this.entries.values()) this.destroy(e);
    this.entries.clear();
    this.root.removeFromParent();
    this.root.clear();
    this.outline = null;
    this.box?.dispose();
    this.cylinder?.dispose();
    this.cone?.dispose();
    this.edges?.dispose();
    this.outlineMaterial?.dispose();
    this.box = this.cylinder = this.cone = this.edges = null;
    this.outlineMaterial = null;
  }
}
