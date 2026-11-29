import { Float32BufferAttribute } from 'three';
import type { BufferAttribute, BufferGeometry, InterleavedBufferAttribute } from 'three';
import { smoothRange } from './facial-response';

type Attribute = BufferAttribute | InterleavedBufferAttribute;

/** Interpupillary distance of the CF01/MetaHuman head (eye pivot centres), the unit for anatomical limits. */
export const HEAD_IPD = 0.0568;

/** Peak displacement at 100 % for each AU, in IPD (anatomical scale; larger authored targets are scaled down). */
export const AU_PEAK_IPD: Readonly<Record<number, number>> = {
  1: 0.08,
  2: 0.08,
  4: 0.08,
  5: 0.04,
  7: 0.04,
  9: 0.05,
  10: 0.05,
  12: 0.16,
  15: 0.12,
  17: 0.1,
  20: 0.12,
};

/** Lifting/pulling AUs slide along the skull: only this fraction of an outward-normal component is kept.
 * Pucker, pressor, chin raiser, nostril and jaw AUs are deliberately absent (they do push tissue). */
export const AU_OUTWARD_KEEP: Readonly<Record<number, number>> = {
  1: 0.25,
  2: 0.25,
  4: 0.25,
  5: 0.25,
  6: 0.4,
  7: 0.25,
  9: 0.25,
  10: 0.25,
  11: 0.25,
  12: 0.25,
  14: 0.25,
  15: 0.25,
  16: 0.25,
  20: 0.25,
  21: 0.25,
};

/** AUs whose motion spreads into surrounding soft tissue. */
const MOUTH_FOLLOW = new Set([10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 23, 24, 28]);
// Not carried into the cheeks (their chin motion is still re-added over the mandible): chin raiser and pucker lifted
// (AU17, 3.9 mm) or pushed (AU18, 2.4 mm) the alar base, which neither moves.
const NO_CHEEK_FOLLOW = new Set([17, 18]);
const BROW_FOLLOW = new Set([1, 2, 4]);
/** Soft-tissue follow: Gaussian falloff (m) from the AU's moving area (~1.5x the area's own radius) and gain. */
const FOLLOW_KERNEL = 0.008;
const MOUTH_FOLLOW_SIGMA = 0.035,
  MOUTH_GAIN = 0.6,
  BROW_FOLLOW_SIGMA = 0.025,
  BROW_GAIN = 0.6;
/** Eye closure: the lower lid rises this share of the aperture (the upper lid travels the rest). */
export const LOWER_LID_RISE = 0.12;
/** Lateral-canthus zipper: the outer share of each palpebral fissure is landed column by column at fine resolution. */
const ZIPPER_SHARE = 0.25;
/** Height above the eye centre (semantic, m) where the closing upper lid's motion has run out: the brow above stays. */
const BROW_FENCE = 0.011;
/** Re-weighting passes of the even unfolding (each one evens the stretch the previous solve left). */
const UNFOLD_PASSES = 2;
/** Taubin (shrink-free) iterations of the closed lid's lateral hood fairing. */
const HOOD_FAIRING = 12;
/** Load-time peak headroom over AU_PEAK_IPD; the per-frame soft limit (after coupling) brings it under the limit. */
export const PEAK_HEADROOM = 1.2;
const SOFT_KNEE = 0.6;

export const auOf = (name: string): number | null => {
  const m = /^AU(\d+)_[BLR]$/.exec(name);
  return m ? Number(m[1]) : null;
};
/** Mouth AU targets: their chin motion slides over the rigid mandible instead of being discarded with it. */
export const followsMouth = (name: string): boolean => {
  const au = auOf(name);
  return au !== null && MOUTH_FOLLOW.has(au);
};

/** Soft saturation of a displacement length: identity up to 60 % of the limit, then a tanh shoulder that approaches
 * (never reaches) it, C1 at the knee. */
export function softLimit(length: number, limit: number): number {
  const knee = SOFT_KNEE * limit;
  return length <= knee
    ? length
    : knee + (limit - knee) * Math.tanh((length - knee) / (limit - knee));
}

/** Welded (UV-split duplicates merged) adjacency in CSR form; `canon[i]` is vertex i's welded id. */
export interface WeldGraph {
  canon: Uint32Array;
  count: number;
  offsets: Uint32Array;
  neighbors: Uint32Array;
}

export function weldGraph(
  geometry: BufferGeometry,
  keep?: (a: number, b: number) => boolean,
): WeldGraph {
  const p = geometry.getAttribute('position'),
    index = geometry.index;
  const canon = new Uint32Array(p.count),
    ids = new Map<string, number>();
  let count = 0;
  for (let i = 0; i < p.count; i++) {
    const key = `${Math.round(p.getX(i) * 1e6)},${Math.round(p.getY(i) * 1e6)},${Math.round(p.getZ(i) * 1e6)}`;
    let c = ids.get(key);
    if (c === undefined) {
      c = count++;
      ids.set(key, c);
    }
    canon[i] = c;
  }
  const sets = Array.from({ length: count }, () => new Set<number>());
  const n = index?.count ?? p.count;
  for (let k = 0; k < n; k += 3)
    for (let j = 0; j < 3; j++) {
      const a = index ? index.getX(k + j) : k + j,
        b = index ? index.getX(k + ((j + 1) % 3)) : k + ((j + 1) % 3);
      const ca = canon[a]!,
        cb = canon[b]!;
      if (ca === cb || (keep && !keep(a, b))) continue;
      sets[ca]!.add(cb);
      sets[cb]!.add(ca);
    }
  const offsets = new Uint32Array(count + 1);
  for (let c = 0; c < count; c++) offsets[c + 1] = offsets[c]! + sets[c]!.size;
  const neighbors = new Uint32Array(offsets[count]!);
  for (let c = 0; c < count; c++) neighbors.set([...sets[c]!], offsets[c]!);
  return { canon, count, offsets, neighbors };
}

/** Jacobi diffusion of a per-welded-vertex vec3 field inside `inside` (others stay zero). */
function diffuse(
  graph: WeldGraph,
  field: Float64Array,
  inside: Uint8Array,
  iterations: number,
): Float64Array {
  let a: Float64Array = field,
    b: Float64Array = new Float64Array(field.length);
  for (let it = 0; it < iterations; it++) {
    for (let c = 0; c < graph.count; c++) {
      if (!inside[c]) {
        b[c * 3] = b[c * 3 + 1] = b[c * 3 + 2] = 0;
        continue;
      }
      let x = 0,
        y = 0,
        z = 0,
        m = 0;
      for (let e = graph.offsets[c]!; e < graph.offsets[c + 1]!; e++) {
        const n = graph.neighbors[e]!;
        if (!inside[n]) continue;
        x += a[n * 3]!;
        y += a[n * 3 + 1]!;
        z += a[n * 3 + 2]!;
        m++;
      }
      const s = m ? 1 / m : 0;
      b[c * 3] = 0.5 * a[c * 3]! + 0.5 * x * s;
      b[c * 3 + 1] = 0.5 * a[c * 3 + 1]! + 0.5 * y * s;
      b[c * 3 + 2] = 0.5 * a[c * 3 + 2]! + 0.5 * z * s;
    }
    [a, b] = [b, a];
  }
  return a;
}

/** Scalar surface distance (m) from `sources` over the welded graph, exact up to `reach` (farther stays Infinity);
 * with `scale`, each edge's length counts times the mean scale of its ends. */
function surfaceDistance(
  graph: WeldGraph,
  pos: Float64Array,
  sources: Uint8Array,
  reach: number,
  scale?: Float64Array,
): Float64Array {
  const dist = new Float64Array(graph.count).fill(Infinity);
  for (let c = 0; c < graph.count; c++) if (sources[c]) dist[c] = 0;
  for (let changed = true, sweep = 0; changed && sweep < 64; sweep++) {
    changed = false;
    for (let k = 0; k < graph.count; k++) {
      const c = sweep % 2 ? graph.count - 1 - k : k;
      if (dist[c]! >= reach) continue;
      for (let e = graph.offsets[c]!; e < graph.offsets[c + 1]!; e++) {
        const n = graph.neighbors[e]!;
        const d =
          dist[c]! +
          Math.hypot(
            pos[c * 3]! - pos[n * 3]!,
            pos[c * 3 + 1]! - pos[n * 3 + 1]!,
            pos[c * 3 + 2]! - pos[n * 3 + 2]!,
          ) *
            (scale ? 0.5 * (scale[c]! + scale[n]!) : 1);
        if (d < dist[n]!) {
          dist[n] = d;
          changed = true;
        }
      }
    }
  }
  return dist;
}

/** A per-vertex weight relaxed over the welded graph (support grows by one ring per pass), back per vertex. */
export function smoothWeight(graph: WeldGraph, weight: Float32Array, passes: number): Float32Array {
  const field = new Float64Array(graph.count * 3);
  for (let i = 0; i < weight.length; i++)
    field[graph.canon[i]! * 3] = Math.max(field[graph.canon[i]! * 3]!, weight[i]!);
  const out = diffuse(graph, field, new Uint8Array(graph.count).fill(1), passes);
  return Float32Array.from(weight, (_, i) => out[graph.canon[i]! * 3]!);
}

/** Welded rest positions (first raw vertex of each welded id). */
export function weldedPositions(
  graph: WeldGraph,
  position: (i: number, k: number) => number,
): Float64Array {
  const pos = new Float64Array(graph.count * 3),
    seen = new Uint8Array(graph.count);
  for (let i = 0; i < graph.canon.length; i++) {
    const c = graph.canon[i]!;
    if (seen[c]) continue;
    seen[c] = 1;
    pos[c * 3] = position(i, 0);
    pos[c * 3 + 1] = position(i, 1);
    pos[c * 3 + 2] = position(i, 2);
  }
  return pos;
}

/** Soft pinning for the delta mush, per welded vertex: 1 on the seal (the oral fissure's contact line), 0.85 on the
 * lips and the rigid mandible core, fading to 0 over 8 mm (lips) / 12 mm (core) of surface distance. */
export function softPins(
  graph: WeldGraph,
  pos: Float64Array,
  seal: Uint8Array,
  lips: Uint8Array,
  core: Uint8Array,
): Float32Array {
  const dl = surfaceDistance(graph, pos, lips, 0.008),
    dc = surfaceDistance(graph, pos, core, 0.012),
    pin = new Float32Array(graph.count);
  for (let c = 0; c < graph.count; c++)
    pin[c] = seal[c]
      ? 1
      : 0.85 * Math.max(1 - smoothRange(0, 0.008, dl[c]!), 1 - smoothRange(0, 0.012, dc[c]!));
  return pin;
}

/** UV mirror twins (MetaHuman UVs are left/right mirrored about u = 0.5); among UV-near candidates the one whose
 * semantic position best matches the mirrored one wins (lid layers overlap in UV). -1 without a good twin. */
export function mirrorTwins(uv: Attribute, region: Attribute): Int32Array {
  const n = uv.count,
    cell = 1 / 512,
    grid = new Map<number, number[]>(),
    twin = new Int32Array(n).fill(-1);
  const key = (a: number, b: number) => a * 4096 + b;
  for (let i = 0; i < n; i++) {
    const k = key(Math.floor(uv.getX(i) / cell), Math.floor(uv.getY(i) / cell));
    let list = grid.get(k);
    if (!list) grid.set(k, (list = []));
    list.push(i);
  }
  for (let i = 0; i < n; i++) {
    const mu = 1 - uv.getX(i),
      mv = uv.getY(i),
      cu = Math.floor(mu / cell),
      cv = Math.floor(mv / cell);
    let best = Infinity,
      semantic = Infinity;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const j of grid.get(key(cu + a, cv + b)) ?? []) {
          const s =
            (region.getX(j) + region.getX(i)) ** 2 +
            (region.getY(j) - region.getY(i)) ** 2 +
            (region.getZ(j) - region.getZ(i)) ** 2;
          const d = 1e4 * ((uv.getX(j) - mu) ** 2 + (uv.getY(j) - mv) ** 2) + s;
          if (d < best) {
            best = d;
            semantic = s;
            twin[i] = j;
          }
        }
    if (semantic > 0.004 ** 2) twin[i] = -1;
  }
  return twin;
}

export interface RefineInput {
  rest: Attribute;
  region: Attribute;
  normals: Attribute;
  relative: boolean;
  targets: readonly (readonly [string, Attribute])[];
  graph: WeldGraph;
  /** Vertices whose own motion must not be blended into a follow field (vermilion, oral interior). */
  exclude: Float32Array;
  /** Mirror twin per vertex (or -1): refined fields are made exactly left/right symmetric. */
  twins?: Int32Array;
  /** Eyeball centres and radius: eye closure is rebuilt as a rotation about the globe. */
  eyes?: { centres: readonly (readonly [number, number, number])[]; radius: number };
  /** Inversion guard of the posed mesh: every refined target is untangled at 100 % before use. */
  guard?: InversionGuard;
}
export interface RefineReport {
  scales: Record<string, number>;
  follow: Record<string, number>;
}

/** The nasolabial fold line (semantic, one side, |x|): a quadratic curve from the alar base (17, -45 mm) bowing
 * out through (27, -55) to 8 mm outside the mouth corner (32, -75). Returns the signed distance (m, + toward the
 * cheek: lateral and up) from it and how far along it the closest point is (0..1). */
export function nasolabial(x: number, y: number): { s: number; t: number } {
  const ax = Math.abs(x);
  let best = Infinity,
    bt = 0,
    bx = 0,
    by = 0,
    tx = 0,
    ty = 0;
  for (let k = 0; k <= 32; k++) {
    const t = k / 32,
      u = 1 - t;
    const px = u * u * 0.017 + 2 * u * t * 0.027 + t * t * 0.032,
      py = u * u * -0.045 + 2 * u * t * -0.055 + t * t * -0.075;
    const d = (ax - px) ** 2 + (y - py) ** 2;
    if (d < best) {
      best = d;
      bt = t;
      bx = px;
      by = py;
      tx = 2 * u * (0.027 - 0.017) + 2 * t * (0.032 - 0.027);
      ty = 2 * u * (-0.055 + 0.045) + 2 * t * (-0.075 + 0.055);
    }
  }
  // Normal to the curve, toward the cheek (+x side of a downward-running line).
  const l = Math.hypot(tx, ty) || 1,
    nx = -ty / l,
    ny = tx / l,
    sign = nx * (ax - bx) + ny * (y - by) >= 0 ? 1 : -1;
  return { s: sign * Math.sqrt(best), t: bt };
}

/** AU12 shape (load time, one side or both): the mouth corner pulled further along the zygomatic line (a ~45 degree
 * up-and-out arc, wrapping back around the dental arch), and the nasolabial fold sculpted: a narrow sulcus pinched in
 * along the fold line and the malar roll above it raised. Along the smoothed surface normal; semantic regions. */
function smileShape(d: Float64Array, name: string, input: RefineInput, normal: Float64Array): void {
  const { region, graph } = input,
    sides = name.endsWith('_L') ? [1] : name.endsWith('_R') ? [-1] : [1, -1];
  for (let i = 0; i < region.count; i++) {
    const x = region.getX(i),
      y = region.getY(i),
      z = region.getZ(i),
      side = Math.sign(x) || 1;
    if (!sides.includes(side) || z < -0.01) continue;
    const front = smoothRange(-0.004, 0.006, z),
      c = graph.canon[i]!;
    // The cheek raiser owns the inner lower lid and the lateral orbital rim: there the smile's own lift would add onto
    // it and fold the canthal skin, so it fades out (4-5 mm Gaussians).
    const ax = Math.abs(x),
      keep =
        (1 - Math.exp(-((ax - 0.0165) ** 2 + (y + 0.005) ** 2) / (2 * 0.004 ** 2))) *
        (1 - Math.exp(-((ax - 0.0485) ** 2 + (y + 0.0057) ** 2) / (2 * 0.005 ** 2)));
    for (let k = 0; k < 3; k++) d[i * 3 + k]! *= keep;
    // Corner: Gaussian about the commissure (24, -68 mm), 9 mm.
    const w = Math.exp(-((Math.abs(x) - 0.024) ** 2 + (y + 0.068) ** 2) / (2 * 0.009 ** 2)) * front;
    d[i * 3]! += side * 0.005 * w;
    d[i * 3 + 1]! += 0.003 * w;
    d[i * 3 + 2]! -= 0.0012 * w;
    // Fold: sulcus 0.7 mm in (1.6 mm wide), malar roll 1.4 mm out (3.5 mm wide, centred 5 mm on the cheek side).
    const { s, t } = nasolabial(x, y),
      along =
        smoothRange(0, 0.12, t) * (1 - smoothRange(0.85, 1, t)) * front * (1 - input.exclude[i]!);
    if (along <= 0) continue;
    const push =
      (-0.0007 * Math.exp(-((s / 0.0016) ** 2)) +
        0.0014 * Math.exp(-(((s - 0.005) / 0.0035) ** 2))) *
      along;
    const nx = normal[c * 3]!,
      ny = normal[c * 3 + 1]!,
      nz = normal[c * 3 + 2]!,
      nl = Math.hypot(nx, ny, nz) || 1;
    d[i * 3]! += (push * nx) / nl;
    d[i * 3 + 1]! += (push * ny) / nl;
    d[i * 3 + 2]! += (push * nz) / nl;
  }
  // The corner's oral lining (inside the commissure, within 14 mm of it): the corner pull folded it into short edges, so
  // its motion is relaxed toward its neighbours' (hidden tissue; the lips, skin and fold keep theirs).
  const lining = new Uint8Array(graph.count);
  for (let i = 0; i < region.count; i++)
    if (
      input.exclude[i]! > 0.5 &&
      region.getY(i) < -0.05 &&
      Math.hypot(Math.abs(region.getX(i)) - 0.024, region.getY(i) + 0.064) < 0.014 &&
      sides.includes(Math.sign(region.getX(i)) || 1)
    )
      lining[graph.canon[i]!] = 1;
  const field = weldField(graph, d);
  for (let it = 0; it < SMILE_LINING_RELAX; it++) {
    const next = Float64Array.from(field);
    for (let c = 0; c < graph.count; c++) {
      if (!lining[c]) continue;
      let x = 0,
        y = 0,
        z = 0,
        m = 0;
      for (let e = graph.offsets[c]!; e < graph.offsets[c + 1]!; e++) {
        const n = graph.neighbors[e]!;
        x += field[n * 3]!;
        y += field[n * 3 + 1]!;
        z += field[n * 3 + 2]!;
        m++;
      }
      if (m) {
        next[c * 3] = 0.5 * field[c * 3]! + (0.5 * x) / m;
        next[c * 3 + 1] = 0.5 * field[c * 3 + 1]! + (0.5 * y) / m;
        next[c * 3 + 2] = 0.5 * field[c * 3 + 2]! + (0.5 * z) / m;
      }
    }
    field.set(next);
  }
  for (let i = 0; i < region.count; i++) {
    const c = graph.canon[i]!;
    if (lining[c]) for (let k = 0; k < 3; k++) d[i * 3 + k] = field[c * 3 + k]!;
  }
}
const SMILE_LINING_RELAX = 8;

/** Nasal framework (semantic): `core` 1 on the dorsum, tip and columella (|x| under 8-12 mm, from the subnasale up),
 * `ala` 1 on the alar wings around them (|x| 10-19 mm, 30-46 mm below the eye line), both feathered into the lip. Cartilage and bone: neither is
 * moved by the mouth or cheek muscles. */
export function nasalFramework(x: number, y: number, z: number): { core: number; ala: number } {
  // Feathered (C1): under the columella and nostril sills 14 mm down into the upper lip, so a rising lip neither shelves
  // against the held nose nor closes the nostrils; at the alar base 8 mm up into the ala, where the cheek lifts; 3-6 mm
  // into the cheek.
  const ax = Math.abs(x),
    front = smoothRange(-0.005, 0.005, z),
    sill = smoothRange(-0.06, -0.046, y),
    base = smoothRange(-0.0505, -0.0425, y);
  const core =
    (1 - smoothRange(0.008, 0.012, ax)) * sill * (1 - smoothRange(0.004, 0.01, y)) * front;
  const ala =
    smoothRange(0.008, 0.012, ax) *
    (1 - smoothRange(0.019, 0.026, ax)) *
    (sill + (base - sill) * smoothRange(0.01, 0.016, ax)) *
    (1 - smoothRange(-0.032, -0.028, y)) *
    front;
  return { core, ala };
}

/** Mouth and cheek AUs leave the nose as it is: their motion (authored and followed) on the dorsum, tip and columella
 * goes, and the alar wings keep 40 % (AU10, AU12, which flare them a little) or 15 % (the others). Not AU9. */
function holdNose(d: Float64Array, au: number, input: RefineInput): void {
  const { region } = input,
    keepAla = au === 10 ? 0.4 : au === 12 ? 0.65 : 0.15;
  for (let i = 0; i < region.count; i++) {
    const { core, ala } = nasalFramework(region.getX(i), region.getY(i), region.getZ(i));
    const keep = (1 - core) * (1 - ala * (1 - keepAla));
    if (keep < 1) for (let k = 0; k < 3; k++) d[i * 3 + k]! *= keep;
  }
}

/** Per-frame posed-space fairing of a zone (Taubin, `rounds` shrink-free pairs): each zone vertex's displacement moves
 * its posed position toward its neighbours' average, by `weight` times how far it has moved (0 below 0.3 mm, full from
 * 1.5 mm), so the rest shape never changes and only a moving surface is smoothed. In place on `field`. */
export function fairMoving(
  graph: WeldGraph,
  base: Float64Array,
  field: Float64Array,
  ids: Uint32Array,
  weight: Float32Array,
  rounds: number,
): void {
  const w = new Float64Array(ids.length);
  let any = false;
  for (let k = 0; k < ids.length; k++) {
    const c = ids[k]!,
      m = Math.hypot(field[c * 3]!, field[c * 3 + 1]!, field[c * 3 + 2]!);
    w[k] = weight[k]! * smoothRange(0.0003, 0.0015, m);
    if (w[k]) any = true;
  }
  if (!any) return;
  const step = new Float64Array(ids.length * 3);
  for (let it = 0; it < rounds * 2; it++) {
    const f = it % 2 ? -0.53 : 0.5;
    for (let k = 0; k < ids.length; k++) {
      const c = ids[k]!;
      if (!w[k]) {
        step[k * 3] = step[k * 3 + 1] = step[k * 3 + 2] = 0;
        continue;
      }
      let x = 0,
        y = 0,
        z = 0,
        m = 0;
      for (let e = graph.offsets[c]!; e < graph.offsets[c + 1]!; e++) {
        const n = graph.neighbors[e]!;
        x += base[n * 3]! + field[n * 3]!;
        y += base[n * 3 + 1]! + field[n * 3 + 1]!;
        z += base[n * 3 + 2]! + field[n * 3 + 2]!;
        m++;
      }
      if (!m) {
        step[k * 3] = step[k * 3 + 1] = step[k * 3 + 2] = 0;
        continue;
      }
      const g = f * w[k]!;
      step[k * 3] = g * (x / m - base[c * 3]! - field[c * 3]!);
      step[k * 3 + 1] = g * (y / m - base[c * 3 + 1]! - field[c * 3 + 1]!);
      step[k * 3 + 2] = g * (z / m - base[c * 3 + 2]! - field[c * 3 + 2]!);
    }
    for (let k = 0; k < ids.length; k++) {
      const c = ids[k]!;
      field[c * 3]! += step[k * 3]!;
      field[c * 3 + 1]! += step[k * 3 + 1]!;
      field[c * 3 + 2]! += step[k * 3 + 2]!;
    }
  }
}

/** AU4 corrugator & procerus: pulls medial brows in and down while sculpting real 3D corrugator ridges,
 * a subtle glabella pinch valley, and a soft procerus roll across the nasal root without touching the eyelids. */
function browKnit(d: Float64Array, name: string, input: RefineInput, normal: Float64Array): void {
  const { region, graph } = input,
    sides = name.endsWith('_L') ? [1] : name.endsWith('_R') ? [-1] : [1, -1];
  for (let i = 0; i < region.count; i++) {
    const x = region.getX(i),
      y = region.getY(i),
      z = region.getZ(i),
      ax = Math.abs(x),
      side = Math.sign(x) || 1;
    if (!sides.includes(side) || z < -0.01) continue;
    const front = smoothRange(-0.004, 0.006, z),
      keep = front * (1 - input.exclude[i]!),
      c = graph.canon[i]!;
    if (keep <= 0) continue;
    const pullW =
      Math.exp(-((ax - 0.016) ** 2 + (y - 0.018) ** 2) / (2 * 0.01 ** 2)) *
      front *
      smoothRange(0.001, 0.006, ax) *
      smoothRange(0.008, 0.013, y);
    if (pullW > 0) {
      d[i * 3]! -= side * 0.0024 * pullW;
      d[i * 3 + 1]! -= 0.0012 * pullW;
    }
    const padW =
      Math.exp(-((ax - 0.0095) ** 2 + (y - 0.0145) ** 2) / (2 * 0.0065 ** 2)) *
      smoothRange(0.006, 0.01, y) *
      keep;
    const valleyW =
      Math.exp(-(((ax - 0.0038) / 0.0026) ** 2 + ((y - 0.0135) / 0.0045) ** 2) / 2) *
      smoothRange(0.007, 0.011, y) *
      keep;
    const bridgeMask = 1 - smoothRange(0.005, 0.009, ax);
    const procRollW =
      Math.exp(-(((y - 0.0075) / 0.0045) ** 2) / 2) * bridgeMask * smoothRange(0.002, 0.005, y) * keep;
    const procTuckW =
      Math.exp(-(((y - 0.004) / 0.0028) ** 2) / 2) * bridgeMask * smoothRange(0.0, 0.003, y) * keep;
    const normalDisp =
      0.0015 * padW - 0.00085 * valleyW + 0.00065 * procRollW - 0.00035 * procTuckW;
    if (Math.abs(normalDisp) > 1e-9) addNormalOffset(d, i, c, normal, normalDisp);
  }
}

function addNormalOffset(
  d: Float64Array,
  i: number,
  canonIdx: number,
  normal: Float64Array,
  amount: number,
): void {
  const nx = normal[canonIdx * 3]!,
    ny = normal[canonIdx * 3 + 1]!,
    nz = normal[canonIdx * 3 + 2]!,
    nl = Math.hypot(nx, ny, nz) || 1;
  d[i * 3]! += (amount * nx) / nl;
  d[i * 3 + 1]! += (amount * ny) / nl;
  d[i * 3 + 2]! += (amount * nz) / nl;
}

/** AU6 cheek raiser: subtle malar eminence pad lift kept strictly below the lower eyelid and canthal skin. */
function cheekShape(d: Float64Array, name: string, input: RefineInput, normal: Float64Array): void {
  const { region, graph } = input,
    sides = name.endsWith('_L') ? [1] : name.endsWith('_R') ? [-1] : [1, -1];
  for (let i = 0; i < region.count; i++) {
    const x = region.getX(i),
      y = region.getY(i),
      z = region.getZ(i),
      side = Math.sign(x) || 1;
    if (!sides.includes(side) || z < -0.01) continue;
    const front = smoothRange(-0.004, 0.006, z),
      ax = Math.abs(x),
      belowLid = 1 - smoothRange(-0.024, -0.014, y);
    if (belowLid <= 0) continue;
    const w =
      Math.exp(-((ax - 0.036) ** 2 + (y + 0.022) ** 2) / (2 * 0.012 ** 2)) *
      front *
      belowLid *
      (1 - input.exclude[i]!);
    if (w <= 0) continue;
    d[i * 3 + 1]! += 0.0009 * w;
    addNormalOffset(d, i, graph.canon[i]!, normal, 0.00075 * w);
  }
}

/** AU9 nose wrinkler: smooth nasal radix bunching and alar wing lift. */
function noseWrinkleShape(
  d: Float64Array,
  name: string,
  input: RefineInput,
  normal: Float64Array,
): void {
  const { region, graph } = input,
    sides = name.endsWith('_L') ? [1] : name.endsWith('_R') ? [-1] : [1, -1];
  for (let i = 0; i < region.count; i++) {
    const x = region.getX(i),
      y = region.getY(i),
      z = region.getZ(i),
      side = Math.sign(x) || 1;
    if (!sides.includes(side) || z < -0.01) continue;
    const front = smoothRange(-0.004, 0.006, z),
      ax = Math.abs(x),
      keep = front * (1 - input.exclude[i]!),
      c = graph.canon[i]!;
    if (keep <= 0) continue;
    const bridgeW =
      Math.exp(-(ax ** 2 + (y + 0.002) ** 2) / (2 * 0.008 ** 2)) *
      (1 - smoothRange(0.01, 0.016, ax)) *
      keep;
    if (bridgeW > 0) {
      d[i * 3]! -= side * 0.0005 * bridgeW * smoothRange(0.001, 0.005, ax);
      d[i * 3 + 1]! += 0.0009 * bridgeW;
      addNormalOffset(d, i, c, normal, 0.0004 * bridgeW);
    }
    const alaW = Math.exp(-((ax - 0.014) ** 2 + (y + 0.038) ** 2) / (2 * 0.007 ** 2)) * keep;
    if (alaW > 0) {
      d[i * 3 + 1]! += 0.001 * alaW;
      addNormalOffset(d, i, c, normal, 0.0004 * alaW);
    }
  }
}

/** AU15 lip corner depressor: downward modiolus pull and subtle lower marionette trough. */
function depressorShape(
  d: Float64Array,
  name: string,
  input: RefineInput,
  normal: Float64Array,
): void {
  const { region, graph } = input,
    sides = name.endsWith('_L') ? [1] : name.endsWith('_R') ? [-1] : [1, -1];
  for (let i = 0; i < region.count; i++) {
    const x = region.getX(i),
      y = region.getY(i),
      z = region.getZ(i),
      side = Math.sign(x) || 1;
    if (!sides.includes(side) || z < -0.01) continue;
    const front = smoothRange(-0.004, 0.006, z),
      ax = Math.abs(x),
      keep = front * (1 - input.exclude[i]!),
      c = graph.canon[i]!;
    if (keep <= 0) continue;
    const pullW = Math.exp(-((ax - 0.025) ** 2 + (y + 0.07) ** 2) / (2 * 0.009 ** 2)) * keep;
    if (pullW > 0) {
      d[i * 3 + 1]! -= 0.0011 * pullW;
      d[i * 3 + 2]! -= 0.0005 * pullW;
    }
    const troughW = Math.exp(-((ax - 0.026) ** 2 + (y + 0.079) ** 2) / (2 * 0.005 ** 2)) * keep;
    if (troughW > 0) addNormalOffset(d, i, c, normal, -0.00035 * troughW);
  }
}

/** AU17 chin raiser: soft mentalis pad elevation and labiomental sulcus tuck strictly below y = -0.078 m. */
function chinShape(d: Float64Array, name: string, input: RefineInput, normal: Float64Array): void {
  const { region, graph } = input,
    sides = name.endsWith('_L') ? [1] : name.endsWith('_R') ? [-1] : [1, -1];
  for (let i = 0; i < region.count; i++) {
    const x = region.getX(i),
      y = region.getY(i),
      z = region.getZ(i),
      side = Math.sign(x) || 1;
    if (!sides.includes(side) || z < -0.01) continue;
    const front = smoothRange(-0.004, 0.006, z),
      ax = Math.abs(x),
      keep = front * (1 - input.exclude[i]!),
      c = graph.canon[i]!;
    if (keep <= 0) continue;
    const bossMask = 1 - smoothRange(-0.086, -0.078, y);
    if (bossMask > 0) {
      const bossW =
        Math.exp(-(ax ** 2 + (y + 0.094) ** 2) / (2 * 0.01 ** 2)) *
        (1 - smoothRange(0.013, 0.021, ax)) *
        bossMask *
        keep;
      if (bossW > 0) {
        d[i * 3 + 1]! += 0.0011 * bossW;
        addNormalOffset(d, i, c, normal, 0.0006 * bossW);
      }
    }
    const tuckMask = 1 - smoothRange(-0.079, -0.074, y);
    if (tuckMask > 0) {
      const tuckW =
        Math.exp(-(ax ** 2 + (y + 0.082) ** 2) / (2 * 0.004 ** 2)) *
        (1 - smoothRange(0.011, 0.017, ax)) *
        tuckMask *
        keep;
      if (tuckW > 0) addNormalOffset(d, i, c, normal, -0.00035 * tuckW);
    }
  }
}

/** 0..1 over q in [0, 1] with a constant slope between short eased ends (12 % of the range each): its steepest slope
 * is 1.14, close to the least a smooth ramp can have. */
function evenRamp(q: number): number {
  const a = 0.12,
    x = Math.max(0, Math.min(1, q));
  return x < a
    ? (x * x) / (2 * a * (1 - a))
    : x > 1 - a
      ? 1 - (1 - x) ** 2 / (2 * a * (1 - a))
      : (x - a / 2) / (1 - a);
}

/** Eye closure as a spherical arc in each eye's own frame (its globe centre). The upper lid (every vertex the
 * authored closure carries down: skin, margin and conjunctival lining alike, plus the orbital skin above it up to the
 * brow) rotates about the eye's horizontal axis as one sheet: at each azimuth the margin lands on the lower margin
 * (both margin curves smoothed across azimuth, the angle continuous in it), and the angle runs out at the brow fence
 * (BROW_FENCE above the eye centre) evenly in surface distance, re-weighted by the stretch each row took, so every row
 * between the lashes and the brow shares the unfolding and the brow stays still. The lower lid rises LOWER_LID_RISE
 * of the aperture to meet it (easing off toward the cheek). Lateral-canthus zipper: over the outer ZIPPER_SHARE of the
 * fissure and one bin past it, single low vertices of the canthal pocket drag the smoothed margin down (the lid then
 * landed 1-2 mm short and the pocket stayed open), so there the margin strip lands by a 4x finer, median-filtered
 * margin, and the pocket between the lids collapses onto the seam in order. Rotation keeps every vertex's own radius
 * (globe + lid thickness); away from the globe the authored motion is kept. The closed lateral hood is then faired in
 * posed space (fairHood). */
function sphericalClosure(d: Float64Array, input: RefineInput): Uint8Array | null {
  const { rest, eyes } = input;
  if (!eyes?.centres.length) return null;
  const sheet = new Uint8Array(input.graph.count);
  const count = rest.count,
    R = eyes.radius,
    BINS = 48,
    DOWN = (-3 * Math.PI) / 180;
  const centre = new Int8Array(count).fill(-1),
    elevation = new Float64Array(count),
    azimuth = new Int16Array(count),
    weight = new Float64Array(count);
  const FINE = 4 * BINS;
  const margin = eyes.centres.map(() => ({
    phi: new Float64Array(BINS).fill(Infinity),
    theta: new Float64Array(BINS),
    lower: new Float64Array(BINS).fill(-Infinity),
    upper: new Float64Array(BINS),
    lowerS: new Float64Array(BINS),
    fine: new Float64Array(FINE).fill(Infinity),
    fineS: new Float64Array(FINE).fill(Infinity),
    zone: [0, 0],
  }));
  // Margin curves smoothed across azimuth (triangular kernel over 7 bins, empty bins ignored): the tarsal plate is
  // rigid, so neighbouring columns must not land at different heights.
  const smooth = (v: Float64Array) =>
    Float64Array.from(v, (x, b) => {
      let sum = 0,
        n = 0;
      for (let k = -3; k <= 3; k++)
        if (b + k >= 0 && b + k < BINS && Number.isFinite(v[b + k]!)) {
          sum += (4 - Math.abs(k)) * v[b + k]!;
          n += 4 - Math.abs(k);
        }
      return n ? sum / n : x;
    });
  const bandOf = (i: number) => {
    let best = -1,
      r = Infinity;
    eyes.centres.forEach((c, k) => {
      const v = Math.hypot(rest.getX(i) - c[0], rest.getY(i) - c[1], rest.getZ(i) - c[2]);
      if (v < r) {
        r = v;
        best = k;
      }
    });
    const c = eyes.centres[best]!,
      px = rest.getX(i) - c[0],
      py = rest.getY(i) - c[1],
      pz = rest.getZ(i) - c[2];
    // Column: the angle off the rotation (+X) axis's equator, which the closing rotation leaves unchanged.
    const u = (Math.atan2(px, Math.hypot(py, pz)) / Math.PI + 0.5) * BINS,
      bin = Math.max(0, Math.min(BINS - 1, Math.floor(u)));
    // w: the globe band (lids and canthi); reach: the upper sheet's, out to the brow (its unfolding runs out by itself).
    const inner = smoothRange(R - 0.002, R - 0.0005, r);
    return {
      u,
      best,
      w: inner * (1 - smoothRange(R + 0.008, R + 0.016, r)),
      reach: inner * (1 - smoothRange(R + 0.016, R + 0.026, r)),
      phi: Math.atan2(py, pz),
      bin,
      pz,
    };
  };
  const authored = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const { u, best, w, phi, bin, pz } = bandOf(i);
    if (w <= 0 || pz < -0.002) continue;
    const c = eyes.centres[best]!,
      py = rest.getY(i) - c[1];
    const theta = Math.atan2(py + d[i * 3 + 1]!, pz + d[i * 3 + 2]!) - phi;
    if (!(theta <= DOWN)) continue; // upper lid only (carried down)
    centre[i] = best;
    elevation[i] = phi;
    azimuth[i] = bin;
    weight[i] = w;
    authored[i] = theta;
    const m = margin[best]!,
      fine = Math.max(0, Math.min(FINE - 1, Math.floor(u * 4)));
    if (phi < m.phi[bin]!) m.phi[bin] = phi;
    if (phi < m.fine[fine]!) m.fine[fine] = phi;
  }
  // Lower lid margin per azimuth: the highest globe-band vertex below the upper margin that stays put.
  for (let i = 0; i < count; i++) {
    if (centre[i]! >= 0) continue;
    const { best, w, phi, bin, pz } = bandOf(i),
      m = margin[best]!;
    if (w > 0.5 && pz > 0 && phi < m.phi[bin]! - 0.02 && phi > m.lower[bin]!) m.lower[bin] = phi;
  }
  // Closure angle at the margin per azimuth: the strongest authored angle within 3 degrees of the margin, smoothed.
  for (let i = 0; i < count; i++) {
    if (centre[i]! < 0) continue;
    const m = margin[centre[i]!]!,
      bin = azimuth[i]!;
    if (elevation[i]! - m.phi[bin]! < 0.05) m.theta[bin] = Math.min(m.theta[bin]!, authored[i]!);
  }
  margin.forEach((m, e) => {
    // The fissure: the run of bins around the eye's front whose lids stand apart (> 0.1 rad). Its lateral end is the
    // lateral canthus; the zipper takes its outer ZIPPER_SHARE (in bin units) and the bin past it.
    const open = (b: number) =>
      Number.isFinite(m.phi[b]!) && Number.isFinite(m.lower[b]!) && m.phi[b]! - m.lower[b]! > 0.1;
    let lo = BINS / 2,
      hi = BINS / 2;
    while (lo > 0 && open(lo - 1)) lo--;
    while (hi < BINS - 1 && open(hi + 1)) hi++;
    const span = (hi + 1 - lo) * ZIPPER_SHARE;
    m.zone = eyes.centres[e]![0] >= 0 ? [hi + 1 - span, hi + 2] : [lo + span, lo - 1];
    // Bins whose lower margin left the globe band (canthi) borrow the nearest bin's.
    const known = [...m.lower.keys()].filter((b) => Number.isFinite(m.lower[b]!));
    for (let b = 0; b < BINS; b++)
      if (!Number.isFinite(m.lower[b]!) && known.length)
        m.lower[b] = m.lower[known.reduce((x, y) => (Math.abs(y - b) < Math.abs(x - b) ? y : x))]!;
    const raw = Float64Array.from(m.theta),
      lower = smooth(m.lower);
    m.upper = smooth(m.phi);
    m.lowerS = lower;
    for (let b = 0; b < BINS; b++) {
      let sum = 0,
        n = 0;
      for (let k = -1; k <= 1; k++)
        if (b + k >= 0 && b + k < BINS && raw[b + k]) {
          sum += raw[b + k]!;
          n++;
        }
      m.theta[b] = n ? sum / n : 0;
      // Contact, neither short of nor past the lower lid: the upper margin lands on the lower margin raised by its share
      // of the aperture (the canthi taper to zero by themselves).
      if (n && Number.isFinite(lower[b]!) && Number.isFinite(m.upper[b]!))
        m.theta[b] = Math.min(0, (1 - LOWER_LID_RISE) * (lower[b]! - m.upper[b]!) + 0.005);
    }
    // Zipper columns: the fine margin, empty columns filled linearly between their neighbours, then a 5-column median
    // (single low vertices of the canthal pocket, or single high ones where a column misses the margin, must not pass
    // for the margin of their column). Margin vertices land by it exactly; the skin above follows its smoothed version
    // (triangular, +-1 bin), so neighbouring columns of the lid never shear.
    const f0 = Math.max(0, Math.floor(Math.min(...m.zone) * 4) - 12),
      f1 = Math.min(FINE - 1, Math.ceil(Math.max(...m.zone) * 4) + 12);
    let prev = -1;
    for (let f = f0; f <= f1; f++) {
      if (!Number.isFinite(m.fine[f]!)) continue;
      if (prev >= 0)
        for (let g = prev + 1; g < f; g++)
          m.fine[g] = m.fine[prev]! + ((m.fine[f]! - m.fine[prev]!) * (g - prev)) / (f - prev);
      prev = f;
    }
    const filled = Float64Array.from(m.fine);
    for (let f = f0; f <= f1; f++) {
      const near = [-2, -1, 0, 1, 2]
        .map((k) => filled[f + k])
        .filter((v): v is number => v !== undefined && Number.isFinite(v))
        .sort((a, b) => a - b);
      if (near.length) m.fine[f] = near[near.length >> 1]!;
    }
    for (let f = f0; f <= f1; f++) {
      let sum = 0,
        n = 0;
      for (let k = -4; k <= 4; k++)
        if (f + k >= f0 && f + k <= f1 && Number.isFinite(m.fine[f + k]!)) {
          sum += (5 - Math.abs(k)) * m.fine[f + k]!;
          n += 5 - Math.abs(k);
        }
      m.fineS[f] = n ? sum / n : m.fine[f]!;
    }
  });
  // Continuous in azimuth (linear between bin centres): a stepped angle would shear the thin margin triangles.
  const columnAt = (values: Float64Array, u: number) => {
    const b0 = Math.floor(u - 0.5),
      f = u - 0.5 - b0;
    const v0 = values[Math.max(0, Math.min(BINS - 1, b0))]!,
      v1 = values[Math.max(0, Math.min(BINS - 1, b0 + 1))]!;
    return Number.isFinite(v0) && Number.isFinite(v1)
      ? v0 + (v1 - v0) * f
      : Number.isFinite(v0)
        ? v0
        : v1;
  };
  // Even unfolding: each vertex's share of the way from the upper margin (0) to the brow fence (1) by surface distance
  // over the rest mesh, so equal lengths of lid skin take equal shares of the stretch, however deep the hood tucks them.
  const graph = input.graph,
    wpos = weldedPositions(graph, (i, k) => rest.getComponent(i, k));
  const marginSrc = new Uint8Array(graph.count),
    fenceSrc = new Uint8Array(graph.count);
  for (let i = 0; i < count; i++) {
    const { u, best, phi } = bandOf(i),
      c = graph.canon[i]!;
    if (input.region.getY(i) - eyes.centres[best]![1] >= BROW_FENCE) fenceSrc[c] = 1;
    else if (centre[i]! >= 0 && phi - columnAt(margin[best]!.upper, u) < 0.03) marginSrc[c] = 1;
  }
  // Distances are re-weighted twice by the stretch the previous solve left (rows that took more than the mean count
  // shorter), since a row's stretch per radian depends on how its skin runs (meridional, or forward under the brow).
  const authoredD = Float64Array.from(d),
    scale = new Float64Array(graph.count).fill(1),
    share = new Float64Array(graph.count);
  for (let pass = 0; ; pass++) {
    d.set(authoredD);
    sheet.fill(0);
    const toMargin = surfaceDistance(graph, wpos, marginSrc, 0.08, scale),
      toFence = surfaceDistance(graph, wpos, fenceSrc, 0.08, scale);
    for (let c = 0; c < graph.count; c++) {
      const dm = toMargin[c]!,
        df = toFence[c]!;
      share[c] = !Number.isFinite(dm)
        ? 1
        : !Number.isFinite(df)
          ? 0
          : dm / Math.max(dm + df, 1e-12);
    }
    // The sheet: every globe-band vertex from just under the (smoothed) upper margin up to the brow, the orbital skin
    // included even where the authored closure leaves it, so the motion has no edge inside the lid.
    for (let i = 0; i < count; i++) {
      const { u, best, w, reach, phi, pz } = bandOf(i);
      if (reach <= 0 || pz < -0.002) continue;
      const m = margin[best]!,
        c = eyes.centres[best]!,
        at = (values: Float64Array) => columnAt(values, u);
      const py = rest.getY(i) - c[1],
        pz2 = rest.getZ(i) - c[2];
      // Rotation about +X through the centre (radius preserved); x keeps its authored slide.
      const rotate = (t: number, keep: number, weight: number) => {
        const cos = Math.cos(t),
          sin = Math.sin(t);
        d[i * 3 + 1] = d[i * 3 + 1]! * keep + (py * cos + pz2 * sin - py) * weight;
        d[i * 3 + 2] = d[i * 3 + 2]! * keep + (-py * sin + pz2 * cos - pz2) * weight;
      };
      const upper = at(m.upper),
        lowerS = at(m.lowerS),
        rise = phi - upper;
      // Zipper weight: 0 inside the fissure, 1 over its outer share and one bin past the lateral canthus (the slit where
      // the lids already nearly touch), fading out over the next bin.
      const [z0, z1] = m.zone as [number, number],
        s = Math.sign(z1 - z0);
      const lateral = smoothRange(0, 1, s * (u - z0)) * (1 - smoothRange(0, 1, s * (u - z1)));
      const fine = Math.max(0, Math.min(FINE - 1, Math.floor(u * 4))),
        upperF = Number.isFinite(m.fine[fine]!) ? m.fine[fine]! : upper,
        riseF = phi - upperF;
      const upperFS = Number.isFinite(m.fineS[fine]!) ? m.fineS[fine]! : upperF,
        riseFS = phi - upperFS;
      // Sheet angle: full at the margin, run out at the brow fence, the skin between taking even shares of the unfolding
      // (constant slope in surface distance, eased ends); r is the elevation above the margin (soft lower edge).
      const sheetAngle = (theta: number, r: number) =>
        theta * (1 - evenRamp(share[graph.canon[i]!]!)) * smoothRange(-0.06, 0, r);
      // The brow stays: nothing above the fence moves.
      const brow = 1 - smoothRange(BROW_FENCE, BROW_FENCE + 0.002, input.region.getY(i) - c[1]);
      const cheek = 1 - smoothRange(0.01, 0.016, c[1] - input.region.getY(i));
      // Lower lid (never carried down): rises its share of the aperture at the margin, easing off toward the cheek.
      const lowerLid = (aperture: number): [number, number, number] | null => {
        const drop = lowerS - phi;
        if (
          centre[i]! >= 0 ||
          w <= 0 ||
          !(drop > -0.005 && drop < 0.6) ||
          !Number.isFinite(aperture)
        )
          return null;
        return [
          LOWER_LID_RISE * Math.max(0, aperture) * (1 - Math.max(0, drop) / 0.6) ** 2 * cheek,
          1,
          w,
        ];
      };
      // [angle, share of the authored motion kept, weight], or null where the closure leaves the vertex as authored.
      // Zipper sheet angle: exact landing at the margin, the smoothed margin's above it.
      const landing = (up: number) => Math.min(0, (1 - LOWER_LID_RISE) * (lowerS - up) + 0.005),
        atMargin = 1 - smoothRange(0.04, 0.2, riseF);
      const theta = at(m.theta),
        thetaF = landing(upperF) * atMargin + landing(upperFS) * (1 - atMargin);
      const coarse =
        rise > -0.06 && rise < 1.42
          ? ([sheetAngle(theta, rise) * brow, 1 - reach, reach] as [number, number, number])
          : lowerLid(upper - lowerS);
      // Zipper: the lid above the fine margin as a sheet; the canthal pocket between the lower margin and it collapses
      // onto the seam in order (its height shrinks to 0.005 rad); the lower lid as above.
      const seam = lowerS + LOWER_LID_RISE * Math.max(0, upperF - lowerS);
      const zipped =
        !lateral || !Number.isFinite(upperF) || !Number.isFinite(lowerS)
          ? null
          : riseF >= 0 && riseF < 1.42
            ? ([sheetAngle(thetaF, Math.max(0, riseFS)) * brow, 1 - reach, reach] as [
                number,
                number,
                number,
              ])
            : riseF < 0 && phi >= lowerS
              ? ([
                  seam + (0.005 * (phi - lowerS)) / Math.max(upperF - lowerS, 1e-6) - phi,
                  1 - w,
                  w,
                ] as [number, number, number])
              : lowerLid(upperF - lowerS);
      if (!coarse && !zipped) continue;
      // The zipper drives the margin strip (and the pocket and lower lid under it); the skin above it keeps the smooth
      // field of the coarse columns, so the canthal drop of the margin never steps the lid skin over the canthus.
      const zip = lateral * (1 - smoothRange(0.05, 0.3, riseF));
      const [tc, kc, wc] = coarse ?? [0, 1, 0],
        [tz, kz, wz] = zipped ?? [0, 1, 0];
      const t = tc * (1 - zip) + tz * zip,
        full = theta * (1 - zip) + thetaF * zip;
      // Frozen for the guard: the substantially rotated lid only (the canthi, rotated a little, stay repairable).
      if (w > 0.5 && t < 0 && Math.abs(t) > 0.5 * Math.abs(full) && Math.abs(t) > 0.15)
        sheet[input.graph.canon[i]!] = 1;
      const weight = wc * (1 - zip) + wz * zip;
      rotate(t, kc * (1 - zip) + kz * zip, weight);
      d[i * 3] = d[i * 3]! * (1 - weight * (1 - brow)); // above the fence the authored sideways slide goes too
    }
    if (pass === UNFOLD_PASSES) break;
    // Stretch per vertex of the unfolding skin: its longest edge, posed over rest.
    const posed = weldField(graph, d),
      excess = new Float64Array(graph.count).fill(NaN);
    let sum = 0,
      n = 0;
    for (let c = 0; c < graph.count; c++) {
      if (!(share[c]! > 0.02 && share[c]! < 0.98)) continue;
      let s = 0;
      for (let e = graph.offsets[c]!; e < graph.offsets[c + 1]!; e++) {
        const o = graph.neighbors[e]!,
          rx = wpos[c * 3]! - wpos[o * 3]!,
          ry = wpos[c * 3 + 1]! - wpos[o * 3 + 1]!,
          rz = wpos[c * 3 + 2]! - wpos[o * 3 + 2]!;
        const r0 = Math.hypot(rx, ry, rz);
        if (r0 < 1e-7) continue;
        s = Math.max(
          s,
          Math.hypot(
            rx + posed[c * 3]! - posed[o * 3]!,
            ry + posed[c * 3 + 1]! - posed[o * 3 + 1]!,
            rz + posed[c * 3 + 2]! - posed[o * 3 + 2]!,
          ) / r0,
        );
      }
      excess[c] = Math.max(0.05, s - 1);
      sum += excess[c]!;
      n++;
    }
    const mean = n ? sum / n : 1;
    for (let c = 0; c < graph.count; c++)
      if (Number.isFinite(excess[c]!))
        scale[c] = scale[c]! * Math.max(0.5, Math.min(2, (mean / excess[c]!) ** 0.7));
  }
  fairHood(d, input, share, (i) => {
    const { best } = bandOf(i),
      c = eyes.centres[best]!,
      lateral = Math.sign(c[0]) * (rest.getX(i) - c[0]),
      h = input.region.getY(i) - c[1];
    return rest.getZ(i) < c[2]
      ? 0
      : smoothRange(0.002, 0.005, lateral) *
          (1 - smoothRange(0.016, 0.02, lateral)) *
          smoothRange(0, 0.003, h);
  });
  return sheet;
}

/** Posed-space fairing of the closed lid's lateral hood: the rest mesh folds where the lateral end of the lid hood meets
 * the orbital skin beside it, and any smoothing of the displacement keeps that fold, so here the closed positions
 * themselves are Taubin-smoothed (shrink-free), weighted by `region` (lateral hood) and by the share of the way from the
 * margin seam (0) to the brow fence (1) that the unfolding gave each vertex: the seam, the pocket and the brow stay
 * pinned. Part of the closure target, so the open head is untouched and the fairing scales with the closure. */
function fairHood(
  d: Float64Array,
  input: RefineInput,
  share: Float64Array,
  region: (i: number) => number,
): void {
  const { graph, rest } = input,
    W = graph.count,
    weight = new Float64Array(W);
  for (let i = 0; i < rest.count; i++) {
    const c = graph.canon[i]!,
      s = share[c]!;
    weight[c] = Math.max(
      weight[c]!,
      region(i) * smoothRange(0.06, 0.2, s) * (1 - smoothRange(0.8, 0.97, s)),
    );
  }
  // Closed positions, welded.
  const p = weldedPositions(graph, (i, k) => rest.getComponent(i, k)),
    field = weldField(graph, d),
    q = new Float64Array(W * 3);
  for (let k = 0; k < p.length; k++) p[k]! += field[k]!;
  const before = Float64Array.from(p);
  for (let it = 0; it < HOOD_FAIRING * 2; it++) {
    const step = it % 2 ? -0.53 : 0.5;
    for (let c = 0; c < W; c++) {
      if (!weight[c]) continue;
      let x = 0,
        y = 0,
        z = 0,
        m = 0;
      for (let e = graph.offsets[c]!; e < graph.offsets[c + 1]!; e++) {
        const n = graph.neighbors[e]!;
        x += p[n * 3]!;
        y += p[n * 3 + 1]!;
        z += p[n * 3 + 2]!;
        m++;
      }
      if (!m) continue;
      const g = step * weight[c]!;
      q[c * 3] = g * (x / m - p[c * 3]!);
      q[c * 3 + 1] = g * (y / m - p[c * 3 + 1]!);
      q[c * 3 + 2] = g * (z / m - p[c * 3 + 2]!);
    }
    for (let c = 0; c < W; c++)
      if (weight[c]) for (let k = 0; k < 3; k++) p[c * 3 + k]! += q[c * 3 + k]!;
  }
  for (let i = 0; i < rest.count; i++) {
    const c = graph.canon[i]!;
    if (!weight[c]) continue;
    for (let k = 0; k < 3; k++) d[i * 3 + k]! += p[c * 3 + k]! - before[c * 3 + k]!;
  }
}

/**
 * Load-time refinement of authored AU morphs (rest shape untouched; linear, so per-frame cost is unchanged):
 * 1. tangent sliding — clamp the outward-normal component of lifting AUs; eye closure becomes a spherical arc;
 * 2. global soft-tissue follow — mouth/brow AU motion carried into the cheeks, alar base, chin / lids, glabella,
 *    forehead with a wide Gaussian falloff, never into the vermilion or the oral interior. A bilateral AU's two sides
 *    are followed separately and superposed, so on the midline the lateral pulls cancel while lift and tightening
 *    add up; the whole change is then relaxed over the mesh so neighbouring vertices never diverge;
 * 3. symmetry — bilateral fields are mirrored onto themselves and side pairs onto each other (UV twins);
 * 4. anatomical limits — scale each AU (all sides, their sum and its correctives alike) to PEAK_HEADROOM x
 *    AU_PEAK_IPD at 100 %; the per-frame soft limit (after coupling) takes it under AU_PEAK_IPD.
 */
export function refineAuTargets(input: RefineInput): {
  refined: Map<string, Float32BufferAttribute>;
  report: RefineReport;
  sheet: Uint8Array;
} {
  const { rest, region, normals, relative, targets, graph, exclude, twins } = input;
  const count = rest.count,
    W = graph.count;
  const sem = (i: number) => [region.getX(i), region.getY(i), region.getZ(i)] as const;
  // Follow masks and the diffusion domain, per welded vertex (semantic coordinates).
  const mouthMask = new Float64Array(W),
    browMask = new Float64Array(W);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = sem(i),
      ax = Math.abs(x),
      c = graph.canon[i]!,
      front = smoothRange(-0.03, -0.015, z);
    const keep = 1 - exclude[i]!;
    mouthMask[c] =
      smoothRange(-0.13, -0.12, y) *
      (1 - smoothRange(-0.04, -0.03, y)) *
      (1 - smoothRange(0.064, 0.078, ax)) *
      front *
      keep;
    browMask[c] =
      smoothRange(-0.004, 0.006, y) * (1 - smoothRange(0.062, 0.076, ax)) * front * keep;
  }
  const delta = (attr: Attribute) => {
    const d = new Float64Array(count * 3);
    for (let i = 0; i < count; i++) {
      d[i * 3] = attr.getX(i) - (relative ? 0 : rest.getX(i));
      d[i * 3 + 1] = attr.getY(i) - (relative ? 0 : rest.getY(i));
      d[i * 3 + 2] = attr.getZ(i) - (relative ? 0 : rest.getZ(i));
    }
    return d;
  };
  const length = (d: Float64Array, i: number) =>
    Math.sqrt(
      d[i * 3]! * d[i * 3]! + d[i * 3 + 1]! * d[i * 3 + 1]! + d[i * 3 + 2]! * d[i * 3 + 2]!,
    );
  const work = new Map<string, Float64Array>(),
    report: RefineReport = { scales: {}, follow: {} };
  /** Closure targets: the rigidly rotated lid sheet, which untangling must not smooth away. */
  const sheets = new Map<string, Uint8Array>();
  // Smoothed (unnormalised) normal field: across thin folds (lid margin, commissure) opposite normals cancel, so
  // the outward clamp fades there instead of pulling neighbouring vertices apart.
  const nf = new Float64Array(W * 3),
    all = new Uint8Array(W).fill(1),
    nn = new Float64Array(W);
  for (let i = 0; i < count; i++) {
    const c = graph.canon[i]!;
    nf[c * 3]! += normals.getX(i);
    nf[c * 3 + 1]! += normals.getY(i);
    nf[c * 3 + 2]! += normals.getZ(i);
    nn[c]!++;
  }
  for (let c = 0; c < W; c++) if (nn[c]) for (let k = 0; k < 3; k++) nf[c * 3 + k]! /= nn[c]!;
  const smoothN = diffuse(graph, nf, all, 6);
  const pos = new Float64Array(count * 3),
    palpebral = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = sem(i),
      ax = Math.abs(x);
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
    // Lid aperture: the per-frame spherical slide keeps this skin on the globe, so no normal clamp here.
    palpebral[i] =
      (1 - smoothRange(0.008, 0.016, Math.abs(y))) *
      smoothRange(0.004, 0.01, ax) *
      (1 - smoothRange(0.05, 0.058, ax));
  }
  /** Follow field from one set of sources (Shepard-weighted near the sources, Gaussian falloff with distance). */
  const followFrom = (
    d: Float64Array,
    src: number[],
    peak: number,
    mask: Float64Array,
    sigma: number,
    gain: number,
    add: Float64Array,
  ) => {
    const stride = Math.max(1, Math.ceil(src.length / 256)),
      S = src.filter((_, k) => k % stride === 0),
      n = S.length;
    if (!n) return;
    // Sources as flat arrays: position, displacement and its length (the Shepard weight).
    const sp = new Float64Array(n * 3),
      sd = new Float64Array(n * 3),
      sl = new Float64Array(n),
      d2 = new Float64Array(n);
    S.forEach((j, k) => {
      for (let a = 0; a < 3; a++) {
        sp[k * 3 + a] = pos[j * 3 + a]!;
        sd[k * 3 + a] = d[j * 3 + a]!;
      }
      sl[k] = length(d, j);
    });
    const kernel = 1 / (2 * FOLLOW_KERNEL * FOLLOW_KERNEL);
    for (let i = 0; i < count; i++) {
      const free = (1 - Math.min(1, length(d, i) / (0.3 * peak))) * mask[graph.canon[i]!]!;
      if (free <= 0) continue;
      const px = pos[i * 3]!,
        py = pos[i * 3 + 1]!,
        pz = pos[i * 3 + 2]!;
      let dmin = Infinity;
      for (let k = 0; k < n; k++) {
        const ex = px - sp[k * 3]!,
          ey = py - sp[k * 3 + 1]!,
          ez = pz - sp[k * 3 + 2]!,
          v = ex * ex + ey * ey + ez * ez;
        d2[k] = v;
        if (v < dmin) dmin = v;
      }
      let w = 0,
        x = 0,
        y = 0,
        z = 0;
      for (let k = 0; k < n; k++) {
        const e = (d2[k]! - dmin) * kernel;
        if (e > 30) continue; // exp(-30): no weight
        const g = Math.exp(-e) * sl[k]!;
        w += g;
        x += g * sd[k * 3]!;
        y += g * sd[k * 3 + 1]!;
        z += g * sd[k * 3 + 2]!;
      }
      const s = w ? (free * gain * Math.exp(-dmin / (2 * sigma * sigma))) / w : 0;
      add[i * 3]! += x * s;
      add[i * 3 + 1]! += y * s;
      add[i * 3 + 2]! += z * s;
    }
  };
  /** Adds the follow field to d in place; returns the mean follow / peak over the masked skin. */
  const follow = (
    d: Float64Array,
    mask: Float64Array,
    sigma: number,
    gain: number,
    bilateral: boolean,
  ): number => {
    let peak = 0;
    for (let i = 0; i < count; i++) peak = Math.max(peak, length(d, i));
    if (!peak) return 0;
    const left: number[] = [],
      right: number[] = [];
    for (let i = 0; i < count; i++)
      if (exclude[i]! < 0.5 && pos[i * 3 + 2]! > -0.01 && length(d, i) > 0.3 * peak)
        (pos[i * 3]! >= 0 ? left : right).push(i);
    const add = new Float64Array(count * 3);
    if (bilateral && left.length && right.length) {
      followFrom(d, left, peak, mask, sigma, gain, add);
      followFrom(d, right, peak, mask, sigma, gain, add);
    } else followFrom(d, [...left, ...right], peak, mask, sigma, gain, add);
    let sum = 0,
      m = 0;
    for (let i = 0; i < count; i++) {
      const a = length(add, i);
      if (a) {
        sum += a;
        m++;
      }
    }
    for (let k = 0; k < add.length; k++) d[k]! += add[k]!;
    return m ? sum / m / peak : 0;
  };
  for (const [name, attr] of targets) {
    const au = auOf(name),
      d = delta(attr),
      a0 = Float64Array.from(d);
    const closure = /^(EyeClose|AU4[356])_[BLR]$/.test(name);
    if (closure) {
      const sheet = sphericalClosure(d, input);
      if (sheet) sheets.set(name, sheet);
    }
    if (au !== null && AU_OUTWARD_KEEP[au] !== undefined) {
      const keepOut = AU_OUTWARD_KEEP[au]!;
      for (let i = 0; i < count; i++) {
        const c = graph.canon[i]!,
          nx = smoothN[c * 3]!,
          ny = smoothN[c * 3 + 1]!,
          nz = smoothN[c * 3 + 2]!;
        const dn = d[i * 3]! * nx + d[i * 3 + 1]! * ny + d[i * 3 + 2]! * nz;
        if (dn <= 0) continue;
        const cut = (1 - keepOut) * dn * (1 - exclude[i]!) * (1 - palpebral[i]!);
        d[i * 3]! -= cut * nx;
        d[i * 3 + 1]! -= cut * ny;
        d[i * 3 + 2]! -= cut * nz;
      }
    }
    const mask =
      au !== null && MOUTH_FOLLOW.has(au) && !NO_CHEEK_FOLLOW.has(au)
        ? mouthMask
        : au !== null && BROW_FOLLOW.has(au)
          ? browMask
          : null;
    if (mask)
      report.follow[name] =
        mask === mouthMask
          ? follow(d, mask, MOUTH_FOLLOW_SIGMA, MOUTH_GAIN, name.endsWith('_B'))
          : follow(d, mask, BROW_FOLLOW_SIGMA, BROW_GAIN, name.endsWith('_B'));
    // Keep the change continuous: lips and mouth interior move as authored, the rest of the change is relaxed (not
    // the lid closure, a rigid rotation per column with soft edges of its own, which relaxing would shear across the
    // folded lid layers).
    if (mask || (!closure && au !== null && AU_OUTWARD_KEEP[au] !== undefined)) {
      const mod = new Float64Array(W * 3),
        wn = new Float64Array(W);
      for (let i = 0; i < count; i++) {
        const c = graph.canon[i]!;
        for (let k = 0; k < 3; k++) mod[c * 3 + k]! += d[i * 3 + k]! - a0[i * 3 + k]!;
        wn[c]!++;
      }
      for (let c = 0; c < W; c++) if (wn[c]) for (let k = 0; k < 3; k++) mod[c * 3 + k]! /= wn[c]!;
      const relaxed = diffuse(graph, mod, all, 4);
      for (let i = 0; i < count; i++) {
        const c = graph.canon[i]!,
          keep = 1 - exclude[i]!;
        for (let k = 0; k < 3; k++) d[i * 3 + k] = a0[i * 3 + k]! + relaxed[c * 3 + k]! * keep;
      }
    }
    if (au === 12) smileShape(d, name, input, smoothN);
    if (au === 6) cheekShape(d, name, input, smoothN);
    if (au === 9) noseWrinkleShape(d, name, input, smoothN);
    if (au === 15) depressorShape(d, name, input, smoothN);
    if (au === 17) chinShape(d, name, input, smoothN);
    if (au !== null && (MOUTH_FOLLOW.has(au) || au === 6)) holdNose(d, au, input);
    if (au === 4) browKnit(d, name, input, smoothN);
    work.set(name, d);
  }
  // Exact mirror symmetry: X_B onto itself, X_L and X_R onto each other (x component flips).
  const mirror = (from: Float64Array, i: number, k: number) => {
    const j = twins![i]!;
    return j < 0 ? from[i * 3 + k]! : (k === 0 ? -1 : 1) * from[j * 3 + k]!;
  };
  const symmetrize = (d: Float64Array) => {
    const src = Float64Array.from(d);
    for (let i = 0; i < count; i++)
      for (let k = 0; k < 3; k++) d[i * 3 + k] = 0.5 * (src[i * 3 + k]! + mirror(src, i, k));
  };
  if (twins) {
    for (const [name, d] of work) {
      if (name.endsWith('_B')) symmetrize(d);
      else if (name.endsWith('_L') && work.has(`${name.slice(0, -2)}_R`)) {
        const r = work.get(`${name.slice(0, -2)}_R`)!,
          l = Float64Array.from(d);
        for (let i = 0; i < count; i++)
          for (let k = 0; k < 3; k++) d[i * 3 + k] = 0.5 * (l[i * 3 + k]! + mirror(r, i, k));
        for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) r[i * 3 + k] = mirror(d, i, k);
      }
    }
  }
  if (input.guard)
    for (const [name, d] of work) {
      // Load-time untangling at 100 % (generous budget; the per-frame guard only meets combination residues).
      const field = weldField(graph, d),
        before = Float64Array.from(field);
      const sheet = sheets.get(name),
        guard = sheet
          ? {
              ...input.guard,
              free: Uint8Array.from(input.guard.free, (v, c) => (v && !sheet[c] ? 1 : 0)),
            }
          : input.guard;
      if (!preventInversion(guard, graph, field, 60) && before.every((v, k) => v === field[k]))
        continue;
      for (let i = 0; i < count; i++) {
        const c = graph.canon[i]!;
        for (let k = 0; k < 3; k++) d[i * 3 + k]! += field[c * 3 + k]! - before[c * 3 + k]!;
      }
      if (twins && name.endsWith('_B')) symmetrize(d);
    }
  // Anatomical peak per AU number, over the bilateral target, each side and both sides together.
  const scaleOf = new Map<number, number>(),
    peakOf = (d: Float64Array, e?: Float64Array) => {
      let peak = 0;
      for (let i = 0; i < count; i++)
        peak = Math.max(
          peak,
          e
            ? Math.hypot(
                d[i * 3]! + e[i * 3]!,
                d[i * 3 + 1]! + e[i * 3 + 1]!,
                d[i * 3 + 2]! + e[i * 3 + 2]!,
              )
            : length(d, i),
        );
      return peak;
    };
  for (const [name, d] of work) {
    const au = auOf(name);
    if (au === null || AU_PEAK_IPD[au] === undefined) continue;
    const other = name.endsWith('_L') ? work.get(`AU${au}_R`) : undefined;
    const peak = Math.max(peakOf(d), other ? peakOf(d, other) : 0);
    const s = Math.min(1, (PEAK_HEADROOM * AU_PEAK_IPD[au]! * HEAD_IPD) / Math.max(peak, 1e-9));
    scaleOf.set(au, Math.min(scaleOf.get(au) ?? 1, s));
  }
  const refined = new Map<string, Float32BufferAttribute>();
  for (const [name, d] of work) {
    const welded = weldField(graph, d);
    for (let i = 0; i < count; i++) {
      const c = graph.canon[i]!;
      for (let k = 0; k < 3; k++) d[i * 3 + k] = welded[c * 3 + k]!;
    }
    const au = auOf(name);
    const parts = au !== null ? [au] : [...name.matchAll(/AU(\d+)/g)].map((m) => Number(m[1]));
    const scale = Math.min(1, ...parts.map((a) => scaleOf.get(a) ?? 1));
    if (scale < 1) report.scales[name] = scale;
    const out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++)
      for (let k = 0; k < 3; k++)
        out[i * 3 + k] = d[i * 3 + k]! * scale + (relative ? 0 : rest.getComponent(i, k));
    refined.set(name, new Float32BufferAttribute(out, 3));
  }
  // Union of the closing lid sheets: the per-frame guard leaves them to the closure too.
  const sheet = new Uint8Array(W);
  for (const m of sheets.values()) for (let c = 0; c < W; c++) sheet[c] = sheet[c]! | m[c]!;
  return { refined, report, sheet };
}

/** Per-welded-vertex average of a per-vertex vec3 field (UV-split duplicates carry the same value). */
export function weldField(graph: WeldGraph, disp: ArrayLike<number>): Float64Array {
  const W = graph.count,
    field = new Float64Array(W * 3),
    n = new Uint16Array(W);
  for (let i = 0; i < graph.canon.length; i++) {
    const c = graph.canon[i]!;
    field[c * 3]! += disp[i * 3]!;
    field[c * 3 + 1]! += disp[i * 3 + 1]!;
    field[c * 3 + 2]! += disp[i * 3 + 2]!;
    n[c]!++;
  }
  for (let c = 0; c < W; c++)
    if (n[c]) {
      field[c * 3]! /= n[c]!;
      field[c * 3 + 1]! /= n[c]!;
      field[c * 3 + 2]! /= n[c]!;
    }
  return field;
}

/** Post-deformation delta mush on the welded dynamic displacement: Jacobi passes over moved vertices and their
 * 1-ring, then a soft-pin blend back to the input (pin 1 = untouched seal, 0.85 lips/mandible core, fading out). */
export function deltaMush(
  graph: WeldGraph,
  field: Float64Array,
  pin: Float32Array,
  passes = 2,
): void {
  const W = graph.count,
    active = new Uint8Array(W),
    original = Float64Array.from(field);
  for (let c = 0; c < W; c++)
    if (
      Math.abs(field[c * 3]!) + Math.abs(field[c * 3 + 1]!) + Math.abs(field[c * 3 + 2]!) >
      1e-9
    ) {
      active[c] = 1;
      for (let e = graph.offsets[c]!; e < graph.offsets[c + 1]!; e++)
        active[graph.neighbors[e]!] = 1;
    }
  let a = Float64Array.from(field),
    b = new Float64Array(field.length);
  for (let pass = 0; pass < passes; pass++) {
    b.set(a);
    for (let c = 0; c < W; c++) {
      if (!active[c] || pin[c]! >= 1) continue;
      let x = 0,
        y = 0,
        z = 0,
        m = 0;
      for (let e = graph.offsets[c]!; e < graph.offsets[c + 1]!; e++) {
        const q = graph.neighbors[e]!;
        x += a[q * 3]!;
        y += a[q * 3 + 1]!;
        z += a[q * 3 + 2]!;
        m++;
      }
      if (!m) continue;
      b[c * 3] = 0.5 * a[c * 3]! + (0.5 * x) / m;
      b[c * 3 + 1] = 0.5 * a[c * 3 + 1]! + (0.5 * y) / m;
      b[c * 3 + 2] = 0.5 * a[c * 3 + 2]! + (0.5 * z) / m;
    }
    [a, b] = [b, a];
  }
  for (let c = 0; c < W; c++) {
    const p = pin[c]!;
    for (let k = 0; k < 3; k++)
      field[c * 3 + k] = a[c * 3 + k]! * (1 - p) + original[c * 3 + k]! * p;
  }
}

/** Triangle inversion guard on the welded mesh: rest area normals and edge lengths, vertex-to-triangle adjacency.
 * Only visible triangles are watched: oral mucosa and the palpebral conjunctiva face away from every view, and a
 * rotation of that lining relative to rest is legitimate, not a fold. */
export interface InversionGuard {
  /** Optional regional compression floor per welded vertex; defaults to 0.25. */
  minimumEdgeRatio?: Float32Array;
  tris: Uint32Array;
  normal: Float64Array;
  area: Float64Array;
  edge: Float64Array;
  base: Float64Array;
  offsets: Uint32Array;
  faces: Uint32Array;
  free: Uint8Array;
  /** Welded mirror twin (or -1): a repair patch always takes both sides, so symmetric input stays symmetric. */
  mirror?: Int32Array;
}

/** `hidden` (per welded vertex): a triangle with two or more hidden corners is not watched. */
export function inversionGuard(
  graph: WeldGraph,
  index: ArrayLike<number>,
  base: Float64Array,
  free: Uint8Array,
  mirror?: Int32Array,
  hidden?: Uint8Array,
): InversionGuard {
  const list: number[] = [];
  for (let k = 0; k + 2 < index.length; k += 3) {
    const a = graph.canon[index[k]!]!,
      b = graph.canon[index[k + 1]!]!,
      c = graph.canon[index[k + 2]!]!;
    if (a === b || b === c || c === a || (hidden && hidden[a]! + hidden[b]! + hidden[c]! >= 2))
      continue;
    list.push(a, b, c);
  }
  const tris = Uint32Array.from(list),
    T = tris.length / 3,
    normal = new Float64Array(T * 3),
    edge = new Float64Array(T * 3);
  const counts = new Uint32Array(graph.count + 1);
  for (let t = 0; t < T; t++) {
    triangleNormal(base, null, tris, t, normal, t);
    for (let j = 0; j < 3; j++) {
      const u = tris[t * 3 + j]!,
        v = tris[t * 3 + ((j + 1) % 3)]!;
      edge[t * 3 + j] = Math.hypot(
        base[u * 3]! - base[v * 3]!,
        base[u * 3 + 1]! - base[v * 3 + 1]!,
        base[u * 3 + 2]! - base[v * 3 + 2]!,
      );
      counts[u + 1]!++;
    }
  }
  const offsets = new Uint32Array(graph.count + 1);
  for (let c = 0; c < graph.count; c++) offsets[c + 1] = offsets[c]! + counts[c + 1]!;
  const fill = offsets.slice(0, graph.count),
    faces = new Uint32Array(offsets[graph.count]!);
  for (let t = 0; t < T; t++)
    for (let j = 0; j < 3; j++) {
      const u = tris[t * 3 + j]!;
      faces[fill[u]!++] = t;
    }
  const area = Float64Array.from({ length: T }, (_, t) =>
    Math.hypot(normal[t * 3]!, normal[t * 3 + 1]!, normal[t * 3 + 2]!),
  );
  return { tris, normal, area, edge, base, offsets, faces, free, mirror };
}

function triangleNormal(
  base: Float64Array,
  field: Float64Array | null,
  tris: Uint32Array,
  t: number,
  out: Float64Array,
  o: number,
): void {
  const p = (c: number, k: number) => base[c * 3 + k]! + (field ? field[c * 3 + k]! : 0);
  const a = tris[t * 3]!,
    b = tris[t * 3 + 1]!,
    c = tris[t * 3 + 2]!;
  const ux = p(b, 0) - p(a, 0),
    uy = p(b, 1) - p(a, 1),
    uz = p(b, 2) - p(a, 2),
    vx = p(c, 0) - p(a, 0),
    vy = p(c, 1) - p(a, 1),
    vz = p(c, 2) - p(a, 2);
  out[o * 3] = uy * vz - uz * vy;
  out[o * 3 + 1] = uz * vx - ux * vz;
  out[o * 3 + 2] = ux * vy - uy * vx;
}

/** The guard's test: a watched triangle whose posed normal turns against its rest normal (cos < 0.05), or one of whose
 * edges is compressed below its regional floor (25% by default). A triangle none of whose corners moved 10 um (outside the dirty
 * region) cannot have flipped. */
function inversionTest(guard: InversionGuard, field: Float64Array): (t: number) => boolean {
  const { tris, normal, area, edge, base } = guard,
    n1 = new Float64Array(3);
  const moved = (c: number) =>
    Math.abs(field[c * 3]!) + Math.abs(field[c * 3 + 1]!) + Math.abs(field[c * 3 + 2]!) > 1e-5;
  const P = (c: number, k: number) => base[c * 3 + k]! + field[c * 3 + k]!;
  return (t: number) => {
    const a = tris[t * 3]!,
      b = tris[t * 3 + 1]!,
      c = tris[t * 3 + 2]!;
    if (!moved(a) && !moved(b) && !moved(c)) return false;
    triangleNormal(base, field, tris, t, n1, 0);
    const l0 = area[t]!,
      l1 = Math.sqrt(n1[0]! * n1[0]! + n1[1]! * n1[1]! + n1[2]! * n1[2]!);
    if (l0 < 1e-14) return false;
    if (
      normal[t * 3]! * n1[0]! + normal[t * 3 + 1]! * n1[1]! + normal[t * 3 + 2]! * n1[2]! <
      0.05 * l0 * l1
    )
      return true;
    for (let j = 0; j < 3; j++) {
      const u = tris[t * 3 + j]!,
        v = tris[t * 3 + ((j + 1) % 3)]!;
      const ex = P(u, 0) - P(v, 0),
        ey = P(u, 1) - P(v, 1),
        ez = P(u, 2) - P(v, 2),
        ratio = guard.minimumEdgeRatio
          ? Math.min(guard.minimumEdgeRatio[u]!, guard.minimumEdgeRatio[v]!)
          : 0.25,
        e = ratio * edge[t * 3 + j]!;
      if (ex * ex + ey * ey + ez * ez < e * e) return true;
    }
    return false;
  };
}

/**
 * Inversion guard: a triangle whose posed normal turns against its rest normal (cos < 0.05), or one of whose edges
 * is compressed below its regional floor, starts a repair patch (its vertices, feathered over two more rings)
 * whose displacement is relaxed toward the neighbourhood mean (Jacobi, so a fully relaxed patch is a translated rest
 * patch and cannot be inverted). Needle slivers, which a linear shear keeps inverted, get their apex put back on its
 * rest place along the opposite edge; everything around a moved vertex is rechecked. Returns the triangles still
 * inverted.
 */
export function preventInversion(
  guard: InversionGuard,
  graph: WeldGraph,
  field: Float64Array,
  iterations = 24,
  rounds = 3,
  residual?: number[],
): number {
  const { tris, edge, base, offsets, faces, free, area } = guard,
    T = tris.length / 3,
    bad = inversionTest(guard, field);
  const weight = new Float32Array(graph.count),
    patch: number[] = [],
    copy = new Float64Array(field.length);
  const { mirror } = guard;
  const grow = (c: number, w: number) => {
    for (const q of [c, mirror && mirror[c]! >= 0 ? mirror[c]! : c]) {
      if (!free[q] || weight[q]! >= w) continue;
      if (!weight[q]) patch.push(q);
      weight[q] = w;
    }
  };
  const stamp = new Uint32Array(T);
  let epoch = 0;
  const around = (vertices: Iterable<number>) => {
    const out: number[] = [];
    epoch++;
    for (const c of vertices)
      for (let f = offsets[c]!; f < offsets[c + 1]!; f++) {
        const t = faces[f]!;
        if (stamp[t] === epoch) continue;
        stamp[t] = epoch;
        if (bad(t)) out.push(t);
      }
    return out;
  };
  // First pass over the dirty region only: the triangles around vertices that moved.
  const dirty: number[] = [];
  for (let c = 0; c < graph.count; c++)
    if (Math.abs(field[c * 3]!) + Math.abs(field[c * 3 + 1]!) + Math.abs(field[c * 3 + 2]!) > 1e-5)
      dirty.push(c);
  let failing = around(dirty);
  if (!failing.length) return 0;
  for (let round = 0; round < rounds && failing.length; round++) {
    for (let it = 0; it < iterations && failing.length; it++) {
      // Patch: the failing vertices plus a feathered margin that widens while they keep failing (a steep boundary
      // gradient needs room to spread).
      const fresh: number[] = [],
        rings = Math.min(6, 2 + Math.floor(it / 6) + 2 * round);
      let front: number[] = [];
      for (const t of failing)
        for (let j = 0; j < 3; j++) {
          const c = tris[t * 3 + j]!;
          grow(c, 1);
          front.push(c);
        }
      const seen = new Set(front);
      for (let r = 1; r <= rings && front.length; r++) {
        const next: number[] = [],
          w = 1 - r / (rings + 1);
        for (const c of front)
          for (let e = graph.offsets[c]!; e < graph.offsets[c + 1]!; e++) {
            const q = graph.neighbors[e]!;
            if (seen.has(q)) continue;
            seen.add(q);
            grow(q, w);
            next.push(q);
          }
        front = next;
      }
      for (let pass = 0; pass < 3; pass++) {
        for (const c of patch) for (let k = 0; k < 3; k++) copy[c * 3 + k] = field[c * 3 + k]!;
        for (const c of patch) {
          let x = 0,
            y = 0,
            z = 0,
            m = 0;
          for (let e = graph.offsets[c]!; e < graph.offsets[c + 1]!; e++) {
            const q = graph.neighbors[e]!,
              src = weight[q] ? copy : field;
            x += src[q * 3]!;
            y += src[q * 3 + 1]!;
            z += src[q * 3 + 2]!;
            m++;
          }
          if (!m) continue;
          const s = 0.5 * weight[c]!;
          field[c * 3] = copy[c * 3]! + s * (x / m - copy[c * 3]!);
          field[c * 3 + 1] = copy[c * 3 + 1]! + s * (y / m - copy[c * 3 + 1]!);
          field[c * 3 + 2] = copy[c * 3 + 2]! + s * (z / m - copy[c * 3 + 2]!);
        }
      }
      for (const t of failing)
        for (let j = 0; j < 3; j++) {
          const c = tris[t * 3 + j]!;
          fresh.push(c);
          for (let e = graph.offsets[c]!; e < graph.offsets[c + 1]!; e++)
            fresh.push(graph.neighbors[e]!);
        }
      failing = around(it % 4 === 3 ? patch : fresh);
    }
    // Needle slivers survive smoothing (a linear shear has no Laplacian): put the apex opposite the longest rest edge
    // back at its rest place along that edge, carried by the edge's own displacement; then recheck around it.
    const apexes = new Set<number>();
    for (const t of failing) {
      let j = 0;
      if (edge[t * 3 + 1]! > edge[t * 3 + j]!) j = 1;
      if (edge[t * 3 + 2]! > edge[t * 3 + j]!) j = 2;
      const u = tris[t * 3 + j]!,
        v = tris[t * 3 + ((j + 1) % 3)]!,
        apex = tris[t * 3 + ((j + 2) % 3)]!;
      // Needles only (apex within 0.25 mm of the opposite edge): the move stays sub-millimetre.
      if (!free[apex] || area[t]! / edge[t * 3 + j]! > 0.00025) continue;
      let dot = 0,
        len2 = 0;
      for (let k = 0; k < 3; k++) {
        const e = base[v * 3 + k]! - base[u * 3 + k]!;
        dot += (base[apex * 3 + k]! - base[u * 3 + k]!) * e;
        len2 += e * e;
      }
      const f = len2 ? Math.max(0, Math.min(1, dot / len2)) : 0.5;
      for (let k = 0; k < 3; k++)
        field[apex * 3 + k] = field[u * 3 + k]! * (1 - f) + field[v * 3 + k]! * f;
      apexes.add(apex);
    }
    failing = around([...apexes, ...patch]);
  }
  residual?.push(...failing);
  return failing.length;
}

/** Watched triangles around `vertices` that are inverted or crushed (the guard's own test). */
export function inversionsAround(
  guard: InversionGuard,
  field: Float64Array,
  vertices: Iterable<number>,
): number {
  const bad = inversionTest(guard, field),
    seen = new Set<number>();
  let count = 0;
  for (const c of vertices)
    for (let f = guard.offsets[c]!; f < guard.offsets[c + 1]!; f++) {
      const t = guard.faces[f]!;
      if (seen.has(t)) continue;
      seen.add(t);
      if (bad(t)) count++;
    }
  return count;
}

/** Contour zones (cheekbone to cheek apple, jaw angle to chin): welded ids, rest normals and zone weight. */
export interface Contour {
  ids: Uint32Array;
  normal: Float32Array;
  weight: Float32Array;
}

/** Convex contours: a vertex whose displacement sinks along the normal below its neighbours' mean by more than
 * `tolerance` (a new local dent or a sharp kink) is lifted back to that bound, so the cheek and jaw lines keep a
 * smooth, outward-curving profile under any expression. Intended creases are outside the zones. */
export function liftDents(
  graph: WeldGraph,
  field: Float64Array,
  contour: Contour,
  tolerance = 0.00015,
  passes = 2,
): void {
  const { ids, normal, weight } = contour,
    dn = new Float64Array(ids.length);
  for (let pass = 0; pass < passes; pass++) {
    const along = (c: number, k: number) =>
      field[c * 3]! * normal[k * 3]! +
      field[c * 3 + 1]! * normal[k * 3 + 1]! +
      field[c * 3 + 2]! * normal[k * 3 + 2]!;
    for (let k = 0; k < ids.length; k++) {
      const c = ids[k]!;
      let mean = 0,
        m = 0;
      for (let e = graph.offsets[c]!; e < graph.offsets[c + 1]!; e++) {
        mean += along(graph.neighbors[e]!, k);
        m++;
      }
      dn[k] = m ? Math.max(0, mean / m - tolerance - along(c, k)) * weight[k]! : 0;
    }
    for (let k = 0; k < ids.length; k++) {
      if (!dn[k]) continue;
      const c = ids[k]!;
      for (let j = 0; j < 3; j++) field[c * 3 + j]! += dn[k]! * normal[k * 3 + j]!;
    }
  }
}

/** Eyelid skin over the globe: posed points keep their rest radius about their own eyeball centre (spherical
 * slide), so closure and lid raising never cut through the eye or lift off it. */
export interface LidSphere {
  ids: Uint32Array;
  weight: Float32Array;
  center: Float32Array;
  radius: Float32Array;
}

export function lidSphere(
  rest: Attribute,
  region: Attribute,
  centres: readonly (readonly [number, number, number])[],
  eyeRadius: number,
): LidSphere {
  const ids: number[] = [],
    weight: number[] = [],
    center: number[] = [],
    radius: number[] = [];
  for (let i = 0; i < rest.count; i++) {
    const sy = region.getY(i),
      ax = Math.abs(region.getX(i));
    if (Math.abs(sy) > 0.024 || ax < 0.004 || ax > 0.06) continue;
    let best = -1,
      r0 = Infinity;
    centres.forEach((c, k) => {
      const r = Math.hypot(rest.getX(i) - c[0], rest.getY(i) - c[1], rest.getZ(i) - c[2]);
      if (r < r0) {
        r0 = r;
        best = k;
      }
    });
    const w =
      smoothRange(eyeRadius - 0.002, eyeRadius - 0.0005, r0) *
      (1 - smoothRange(eyeRadius + 0.003, eyeRadius + 0.006, r0));
    if (best < 0 || w <= 1e-3 || rest.getZ(i) < centres[best]![2] - 0.002) continue;
    ids.push(i);
    weight.push(w);
    center.push(...centres[best]!);
    radius.push(r0);
  }
  return {
    ids: Uint32Array.from(ids),
    weight: Float32Array.from(weight),
    center: Float32Array.from(center),
    radius: Float32Array.from(radius),
  };
}

/** Globe size per eye: the mean radius of the front hemisphere of its eyeball mesh about its centre. */
export function globeRadius(
  points: ArrayLike<number>,
  centre: readonly [number, number, number],
): number {
  let sum = 0,
    n = 0;
  for (let k = 0; k + 2 < points.length; k += 3) {
    const dz = points[k + 2]! - centre[2];
    if (dz <= 0) continue;
    sum += Math.hypot(points[k]! - centre[0], points[k + 1]! - centre[1], dz);
    n++;
  }
  return n ? sum / n : 0;
}
