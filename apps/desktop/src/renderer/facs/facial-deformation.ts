import { supplementalPose, supplementalVertex, tongueVertices } from './procedural-actions';
import {
  DoubleSide,
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from 'three';
import type { BufferAttribute, InterleavedBufferAttribute } from 'three';
import type { AUSides, FacialSimulationOptions } from './facial-response';
import { smoothRange } from './facial-response';
import { cavityShader } from './oral-cavity-shader';
import { neutralLipCorrection } from './lip-surface';
import {
  AU_PEAK_IPD,
  HEAD_IPD,
  auOf,
  deltaMush,
  liftDents,
  smoothWeight,
  followsMouth,
  globeRadius,
  inversionGuard,
  inversionsAround,
  lidSphere,
  mirrorTwins,
  fairMoving,
  nasalFramework,
  nasolabial,
  preventInversion,
  refineAuTargets,
  softLimit,
  softPins,
  weldField,
  weldGraph,
  weldedPositions,
} from './au-dynamics';
import type { Contour, InversionGuard, LidSphere, RefineReport, WeldGraph } from './au-dynamics';

type Attribute = BufferAttribute | InterleavedBufferAttribute;
const plainCopies = new WeakMap<Attribute, Float32Array>();
/** The xyz components of a vec3 attribute as one flat array (the attribute's own when it is plain). */
function flat(attr: Attribute): ArrayLike<number> {
  if (
    !(attr as InterleavedBufferAttribute).isInterleavedBufferAttribute &&
    attr.itemSize === 3 &&
    !attr.normalized
  )
    return attr.array;
  let copy = plainCopies.get(attr);
  if (!copy) {
    copy = Float32Array.from({ length: attr.count * 3 }, (_, k) =>
      attr.getComponent(Math.floor(k / 3), k % 3),
    );
    plainCopies.set(attr, copy);
  }
  return copy;
}
const normalSeams = new WeakMap<BufferGeometry, Int32Array>();
/** Authored normals can disagree with the cavity winding. Semantic classification
 * uses actual rest triangles, not a baked shading normal. `out` (same vertex count) is reused when given. */
export function neutralSurfaceNormals(
  source: BufferGeometry,
  out?: Float32BufferAttribute,
): Attribute {
  const attr = source.getAttribute('position'),
    index = source.index,
    count = attr.count;
  const plain =
    !(attr as InterleavedBufferAttribute).isInterleavedBufferAttribute &&
    attr.itemSize === 3 &&
    !attr.normalized;
  const p = plain
    ? (attr.array as ArrayLike<number>)
    : Float32Array.from({ length: count * 3 }, (_, k) =>
        attr.getComponent(Math.floor(k / 3), k % 3),
      );
  const ids = index ? index.array : null,
    n = index?.count ?? count;
  const sums = new Float64Array(count * 3);
  for (let k = 0; k + 2 < n; k += 3) {
    const i0 = ids ? ids[k]! : k,
      i1 = ids ? ids[k + 1]! : k + 1,
      i2 = ids ? ids[k + 2]! : k + 2;
    for (let j = 0; j < 3; j++) {
      const a = j === 0 ? i0 : j === 1 ? i1 : i2,
        b = j === 0 ? i1 : j === 1 ? i2 : i0,
        c = j === 0 ? i2 : j === 1 ? i0 : i1;
      const ax = p[a * 3]!,
        ay = p[a * 3 + 1]!,
        az = p[a * 3 + 2]!;
      const ux = p[b * 3]! - ax,
        uy = p[b * 3 + 1]! - ay,
        uz = p[b * 3 + 2]! - az;
      const vx = p[c * 3]! - ax,
        vy = p[c * 3 + 1]! - ay,
        vz = p[c * 3 + 2]! - az;
      const nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx;
      const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (length < 1e-16) continue;
      const weight = Math.atan2(length, ux * vx + uy * vy + uz * vz) / length;
      sums[a * 3]! += nx * weight;
      sums[a * 3 + 1]! += ny * weight;
      sums[a * 3 + 2]! += nz * weight;
    }
  }
  const normal =
    out && out.count === count ? out : new Float32BufferAttribute(new Float32Array(count * 3), 3);
  // Seams: groups of coincident vertices (UV splits), flattened as [size, ids...]; found once per geometry.
  let seams = normalSeams.get(source);
  if (!seams) {
    const locations = new Map<string, number[]>();
    for (let i = 0; i < count; i++) {
      const key = `${Math.round(p[i * 3]! * 1e7)},${Math.round(p[i * 3 + 1]! * 1e7)},${Math.round(p[i * 3 + 2]! * 1e7)}`;
      const group = locations.get(key);
      if (group) group.push(i);
      else locations.set(key, [i]);
    }
    const flat: number[] = [];
    for (const group of locations.values()) if (group.length > 1) flat.push(group.length, ...group);
    seams = Int32Array.from(flat);
    normalSeams.set(source, seams);
  }
  // Weld shading across UV splits, never across oppositely facing lip walls.
  let original = new Float64Array(24);
  for (let g = 0; g < seams.length; g += 1 + seams[g]!) {
    const size = seams[g]!;
    if (original.length < size * 3) original = new Float64Array(size * 3);
    for (let a = 0; a < size; a++) {
      const i = seams[g + 1 + a]!;
      original[a * 3] = sums[i * 3]!;
      original[a * 3 + 1] = sums[i * 3 + 1]!;
      original[a * 3 + 2] = sums[i * 3 + 2]!;
    }
    for (let a = 0; a < size; a++) {
      const i = seams[g + 1 + a]!;
      for (let b = 0; b < size; b++) {
        if (a === b) continue;
        if (
          original[a * 3]! * original[b * 3]! +
            original[a * 3 + 1]! * original[b * 3 + 1]! +
            original[a * 3 + 2]! * original[b * 3 + 2]! <=
          0
        )
          continue;
        sums[i * 3]! += original[b * 3]!;
        sums[i * 3 + 1]! += original[b * 3 + 1]!;
        sums[i * 3 + 2]! += original[b * 3 + 2]!;
      }
    }
  }
  const o = normal.array as Float32Array;
  for (let i = 0; i < count; i++) {
    const x = sums[i * 3]!,
      y = sums[i * 3 + 1]!,
      z = sums[i * 3 + 2]!,
      length = Math.sqrt(x * x + y * y + z * z) || 1;
    o[i * 3] = x / length;
    o[i * 3 + 1] = y / length;
    o[i * 3 + 2] = z / length;
  }
  return normal;
}
/** CF01/MetaHuman head-local glTF coordinates: metres, +Y up, +Z anterior.
 * The TMJ midpoint defines a transverse hinge through both pre-auricular joints.
 * Keep this editable per character; a different topology requires a fitted profile.
 */
export const CF01_ANATOMY = {
  jawPivot: [0, -0.035, -0.035] as const,
  jaw26Radians: (12 * Math.PI) / 180,
  jaw27Radians: (15 * Math.PI) / 180,
  jointDownSlide: 0.002,
  jaw26MaxDrop: 0.009,
  // Authored CF01 AU26 central lip travel, used only to normalize skin follow.
  authoredLipDrop: 0.016,
  jaw27MaxDrop: 0.018,
  jawMaxRetreatRatio: 0.08,
  chinAnchor: [0, -0.107324, 0.012502] as const,
  mouthY: -0.064,
  mouthHalfWidth: 0.023,
  dentalCenterZ: -0.025,
  creaseDepth: 0.00065,
  modiolusBulge: 0.0012,
  jawCornerContraction: 0.06,
  upperIncisorReveal: 0.0018,
};

/** Rest-space coordinates for anatomical classification only. A refitted head of
 * the same topology ships each vertex's canonical CF01 rest position as the glTF
 * attribute _FACS_SEMANTIC, so lip/oral/jaw regions keep their ownership when the
 * fitted surface moves (the mouth of a likeness fit sits millimetres away).
 * Deformation and normals always use the actual surface. */
export function semanticRest(geometry: BufferGeometry): Attribute {
  return geometry.getAttribute('_facs_semantic') ?? geometry.getAttribute('position');
}

/** No shared attribute is ever written. GPU morph position deltas stay immutable. */
export function mutableSurface(source: BufferGeometry): BufferGeometry {
  const geometry = new BufferGeometry();
  for (const [name, attr] of Object.entries(source.attributes))
    geometry.setAttribute(name, ['position', 'normal'].includes(name) ? attr.clone() : attr);
  geometry.setIndex(source.index);
  geometry.morphAttributes = { position: source.morphAttributes.position ?? [] };
  geometry.morphTargetsRelative = source.morphTargetsRelative;
  geometry.groups = source.groups.map((group) => ({ ...group }));
  geometry.setDrawRange(source.drawRange.start, source.drawRange.count);
  geometry.userData = { ...source.userData };
  // Recomputed deformed normals require a deformed tangent frame too. The PBR
  // shader derives that frame from position/UV derivatives instead of stale tangents.
  geometry.deleteAttribute('tangent');
  return geometry;
}

/** Rigid arc, never a vertical translation or a lerped rotation endpoint. */
export function rotateJawPoint(
  x: number,
  y: number,
  z: number,
  angle: number,
  retraction: number,
  pivot: readonly number[] = CF01_ANATOMY.jawPivot,
): readonly [number, number, number] {
  const dy = y - pivot[1]!,
    dz = z - pivot[2]!;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return [x, pivot[1]! + c * dy - s * dz, pivot[2]! + s * dy + c * dz - retraction];
}

/** Chin target used to fit one shared joint translation, not per-vertex clamps. */
export function constrainedJawDisplacement(
  angle: number,
  anchor: readonly [number, number, number] = CF01_ANATOMY.chinAnchor,
): readonly [number, number, number] {
  const hinged = rotateJawPoint(...anchor, angle, 0);
  const progress = Math.min(1.25, Math.max(0, angle / CF01_ANATOMY.jaw26Radians));
  const full = rotateJawPoint(...anchor, CF01_ANATOMY.jaw26Radians, 0);
  const arc = Math.max(0, anchor[1] - hinged[1]) + CF01_ANATOMY.jointDownSlide * progress;
  const fullArc = anchor[1] - full[1] + CF01_ANATOMY.jointDownSlide;
  const down =
    CF01_ANATOMY.jaw26MaxDrop * Math.min(1, arc / fullArc) +
    (CF01_ANATOMY.jaw27MaxDrop - CF01_ANATOMY.jaw26MaxDrop) * smoothRange(1, 1.25, progress);
  return [0, -down, -down * CF01_ANATOMY.jawMaxRetreatRatio];
}

/** Rotation plus anterior/inferior condylar glide. All bone-owned points use
 * the same transform, preserving distances and the mandibular silhouette. */
export function articulatedJawPoint(
  x: number,
  y: number,
  z: number,
  angle: number,
  anchor: readonly [number, number, number] = CF01_ANATOMY.chinAnchor,
): readonly [number, number, number] {
  return jawTransform(angle, anchor)(x, y, z);
}

/** Cache the joint transform once per pose rather than evaluating its trigonometry
 * for every skin vertex. Expressing it around the chin anchor is algebraically
 * identical to a TMJ rotation with the fitted common joint translation. */
function jawTransform(
  angle: number,
  anchor: readonly [number, number, number] = CF01_ANATOMY.chinAnchor,
): (x: number, y: number, z: number) => readonly [number, number, number] {
  const target = constrainedJawDisplacement(angle, anchor);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return (x, y, z) => [
    x,
    anchor[1] + target[1] + c * (y - anchor[1]) - s * (z - anchor[2]),
    anchor[2] + target[2] + s * (y - anchor[1]) + c * (z - anchor[2]),
  ];
}

/** Lip parting (AU25) with the jaw closed, as a share of its 3 mm: the reference's parted lips open as a lens over
 * the middle of the mouth, about 2 mm high (the lower lip drops 0.75 of the way out to 15 % of the half width and not
 * at all from 60 %); the upper lip and the corners stay where they are. With a dropped jaw the parting follows
 * the continuous authored mandibular field instead. */
export function lipPartWeight(x: number, lower: number): number {
  const t = Math.min(1, Math.abs(x) / CF01_ANATOMY.mouthHalfWidth);
  return lower ? 0.75 * (1 - smoothRange(0.15, 0.6, t)) : 0;
}

export const lipSplitY = (x: number): number =>
  -0.065 + 0.001 * Math.min(1, (x / CF01_ANATOMY.mouthHalfWidth) ** 2);

/** The imported contact rims overlap in XYZ. Their immutable authored seam
 * labels disambiguate that overlap; unlabelled tissue uses the static split.
 * Membership never depends on the posed position or a distance interpolation. */
export function lowerLipOwner(x: number, y: number, partingY: number): number {
  if (Math.abs(partingY) > 1e-7) return partingY < 0 ? 1 : 0;
  return y < lipSplitY(x) ? 1 : 0;
}

/** Oral mucosa faces the cavity, unlike exterior chin/cheek skin. Coordinates
 * only bound the oral domain; they must never classify exterior skin as cavity. */
export function oralInteriorWeight(x: number, y: number, z: number, normalZ: number): number {
  const archFront = 0.026 - 15 * x * x;
  const behindLip =
    (1 - smoothRange(archFront - 0.006, archFront - 0.003, z)) *
    smoothRange(-0.078, -0.074, y) *
    (1 - smoothRange(-0.06, -0.052, y)) *
    (1 - smoothRange(0.022, 0.028, Math.abs(x))) *
    (1 - smoothRange(0.3, 0.85, normalZ));
  // Deep buccal walls are oral even where their normals turn sideways. Without
  // this depth floor, alternating normal directions pinch adjacent inner faces.
  const deepWall = 1 - smoothRange(-0.012, -0.004, z);
  const inward = Math.max(1 - smoothRange(-0.25, 0.05, normalZ), behindLip, deepWall);
  return (
    (1 - smoothRange(0.025, 0.035, Math.abs(x))) *
    smoothRange(-0.105, -0.09, y) *
    (1 - smoothRange(-0.05, -0.04, y)) *
    smoothRange(-0.06, -0.04, z) *
    inward *
    (1 - smoothRange(archFront - 0.003, archFront - 0.001, z))
  );
}

/** Reduce soft underside travel without affecting the anterior chin projection. */
export function submentalFollow(y: number, z: number): number {
  const depth = Math.max(0, Math.min(1, (z + 0.055) / 0.065));
  return 1 - (1 - 0.85 * depth) * (1 - smoothRange(-0.125, -0.108, y));
}

/** Regional stacking ceilings (IPD): upper lip 0.065, mouth corner 0.14, cheek 0.09, chin 0.09, brow 0.085, blended
 * by soft region weights (cap / weight, the tightest region wins). Semantic coordinates; Infinity outside them. */
function regionalCap(x: number, y: number, z: number): number {
  const ax = Math.abs(x),
    front = smoothRange(-0.02, -0.005, z);
  const regions: [number, number][] = [
    [
      0.065,
      (1 - smoothRange(0.01, 0.016, ax)) *
        smoothRange(-0.066, -0.06, y) *
        (1 - smoothRange(-0.05, -0.046, y)) *
        front,
    ],
    [0.14, 1 - smoothRange(0.006, 0.01, Math.hypot(ax - 0.024, y + 0.068))],
    [
      0.09,
      smoothRange(0.03, 0.04, ax) *
        (1 - smoothRange(0.058, 0.064, ax)) *
        smoothRange(-0.066, -0.06, y) *
        (1 - smoothRange(-0.018, -0.012, y)) *
        front,
    ],
    [
      0.09,
      (1 - smoothRange(-0.09, -0.084, y)) *
        smoothRange(-0.15, -0.14, y) *
        (1 - smoothRange(0.032, 0.038, ax)) *
        front,
    ],
    [
      0.085,
      smoothRange(0.01, 0.014, y) *
        (1 - smoothRange(0.032, 0.038, y)) *
        (1 - smoothRange(0.056, 0.062, ax)) *
        front,
    ],
  ];
  let cap = Infinity;
  for (const [ipd, w] of regions) if (w > 0.01) cap = Math.min(cap, (ipd * HEAD_IPD) / w);
  return cap;
}

/** Lateral chin border zone (semantic, welded): |x| 14-40 mm, 90-135 mm below the eye line, front. */
function chinBorderZone(
  semantic: Float64Array,
  count: number,
): { ids: Uint32Array; weight: Float32Array } {
  const ids: number[] = [],
    weight: number[] = [];
  for (let c = 0; c < count; c++) {
    const ax = Math.abs(semantic[c * 3]!),
      y = semantic[c * 3 + 1]!,
      z = semantic[c * 3 + 2]!;
    const w =
      smoothRange(0.012, 0.016, ax) *
      (1 - smoothRange(0.038, 0.044, ax)) *
      smoothRange(-0.138, -0.13, y) *
      (1 - smoothRange(-0.094, -0.088, y)) *
      smoothRange(-0.035, -0.025, z);
    if (w > 0.01) {
      ids.push(c);
      weight.push(w);
    }
  }
  return { ids: Uint32Array.from(ids), weight: Float32Array.from(weight) };
}
const CHIN_BORDER_FAIRING = 4;
const SPHINCTER = /^AU(?:18|22|23)_[BLR]$/,
  RADIAL = /^AU(?:12|13|20)_[BLR]$/,
  ANTAGONIST_DAMPING = 0.5;
const NOSE_CORE_BUDGET = 0.022 * HEAD_IPD,
  ALA_BUDGET = 0.0018;

/** Share of the lid-sphere projection that pulls lid skin raised off its rest sphere back onto it (sunken skin is always
 * pushed out in full). */
const LID_PULL_IN = 0.35;

/** Resting upper-lid height: the reference's relaxed lids cover the top third of the iris, where the authored open eye
 * shows it whole. At rest each lid therefore sits this share of the way to closed; a closure command runs from there to
 * shut, and the upper-lid raiser (AU5) lifts the lid back to the authored open position. */
export const RESTING_LID_CLOSURE = 0.2;
const EYE_CLOSURE = { left: 'EyeClose_L', right: 'EyeClose_R' } as const;
/** The morph weights as drawn: `weights` with the resting lid height folded into each eye's closure. */
export function restingLidWeights(
  weights: Readonly<Record<string, number>>,
  aus: Readonly<Record<string, AUSides>>,
): Record<string, number> {
  const drawn: Record<string, number> = { ...weights };
  for (const side of ['left', 'right'] as const) {
    const rest = RESTING_LID_CLOSURE * (1 - Math.min(1, aus['AU5']?.[side] ?? 0)),
      name = EYE_CLOSURE[side];
    drawn[name] = rest + (1 - rest) * Math.min(1, drawn[name] ?? 0);
  }
  return drawn;
}

/** Load-time rest fairing (Taubin, shrink-free) of two refit regions whose polygonal relief reads in close-up: the
 * lateral chin and lower jaw border (|x| 10-50 mm below the lower lip: two boxy chin corners in the front silhouette)
 * and the nostril rims (alae and columella around the openings). Region weights are semantic; the actual corrected
 * neutral surface (with the lip and chin-depth corrections) is smoothed; the result is a further neutral correction. */
export function neutralFaceFairing(
  source: BufferGeometry,
  lip: Float32Array,
  chinZ: Float32Array,
  iterations = FACE_FAIRING,
): Float32Array {
  const p = source.getAttribute('position'),
    region = source.getAttribute('_facs_semantic') ?? p,
    index = source.index,
    count = p.count;
  const out = new Float32Array(count * 3);
  if (!index) return out;
  const canon = new Uint32Array(count),
    first = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(p.getX(i) * 1e7)},${Math.round(p.getY(i) * 1e7)},${Math.round(p.getZ(i) * 1e7)}`;
    const c = first.get(key) ?? i;
    first.set(key, c);
    canon[i] = c;
  }
  // weight: Taubin (shrink-free) fairing; round: plain Laplacian, which also pulls convex bulges in (the chin corners).
  const weight = new Float64Array(count),
    round = new Float64Array(count),
    pos = new Float64Array(count * 3);
  for (let i = 0; i < count; i++) {
    const x = region.getX(i),
      y = region.getY(i),
      z = region.getZ(i),
      ax = Math.abs(x),
      c = canon[i]!;
    const chin =
      smoothRange(0.008, 0.014, ax) *
      (1 - smoothRange(0.044, 0.052, ax)) *
      smoothRange(-0.142, -0.132, y) *
      (1 - smoothRange(-0.095, -0.087, y)) *
      smoothRange(-0.05, -0.03, z);
    // Nostril rims: the shell around the vestibule ellipsoid (see nostrilInterior), 1-2.4 of its radii.
    const q = Math.hypot((ax * 1000 - 6.8) / 7.2, (y * 1000 + 42.2) / 6.3, (z * 1000 - 25.8) / 9.3);
    const rim = 0.6 * (1 - smoothRange(1.6, 2.4, q)) * smoothRange(-0.0495, -0.0465, y); // above the subnasale (not the lip)
    const corner =
      smoothRange(0.014, 0.022, ax) *
      (1 - smoothRange(0.038, 0.048, ax)) *
      smoothRange(-0.138, -0.128, y) *
      (1 - smoothRange(-0.092, -0.084, y)) *
      smoothRange(-0.05, -0.03, z);
    // The chin pad's bottom crease (its flat front meeting its flat underside, about 100-105 mm below the eye line; seen
    // from below a straight edge whose ends at |x| 20 mm were the two corners) is rounded across its whole width.
    const crease =
      (1 - smoothRange(0.034, 0.042, ax)) *
      smoothRange(-0.124, -0.116, y) *
      (1 - smoothRange(-0.094, -0.088, y)) *
      smoothRange(-0.03, -0.022, z);
    weight[c] = Math.max(weight[c]!, chin, rim);
    round[c] = Math.max(round[c]!, corner, crease);
    pos[c * 3] = p.getX(i) + lip[i * 3]!;
    pos[c * 3 + 1] = p.getY(i) + lip[i * 3 + 1]!;
    pos[c * 3 + 2] = p.getZ(i) + lip[i * 3 + 2]! + chinZ[i]!;
  }
  const neighbors = Array.from({ length: count }, () => new Set<number>()),
    edgeUse = new Map<number, number>();
  for (let k = 0; k < index.count; k += 3)
    for (let e = 0; e < 3; e++) {
      const a = canon[index.getX(k + e)]!,
        b = canon[index.getX(k + ((e + 1) % 3))]!;
      if (a === b) continue;
      const key = Math.min(a, b) * count + Math.max(a, b);
      edgeUse.set(key, (edgeUse.get(key) ?? 0) + 1);
      if (weight[a]! > 0 || weight[b]! > 0 || round[a]! > 0 || round[b]! > 0) {
        neighbors[a]!.add(b);
        neighbors[b]!.add(a);
      }
    }
  // Open boundaries stay put (smoothing would pull them in).
  for (const [key, uses] of edgeUse)
    if (uses === 1)
      for (const c of [Math.floor(key / count), key % count]) {
        weight[c] = 0;
        round[c] = 0;
      }
  const start = Float64Array.from(pos),
    step = new Float64Array(count * 3);
  for (let it = 0; it < iterations * 2; it++) {
    const f = it % 2 ? -0.53 : 0.5;
    for (let c = 0; c < count; c++) {
      const list = neighbors[c]!,
        w = it % 2 ? weight[c]! * (1 - round[c]!) : Math.max(weight[c]!, round[c]!);
      if (!w || !list.size) {
        step[c * 3] = step[c * 3 + 1] = step[c * 3 + 2] = 0;
        continue;
      }
      let x = 0,
        y = 0,
        z = 0;
      for (const n of list) {
        x += pos[n * 3]!;
        y += pos[n * 3 + 1]!;
        z += pos[n * 3 + 2]!;
      }
      step[c * 3] = f * w * (x / list.size - pos[c * 3]!);
      step[c * 3 + 1] = f * w * (y / list.size - pos[c * 3 + 1]!);
      step[c * 3 + 2] = f * w * (z / list.size - pos[c * 3 + 2]!);
    }
    for (let c = 0; c < count; c++)
      if (weight[c] || round[c]) for (let k = 0; k < 3; k++) pos[c * 3 + k]! += step[c * 3 + k]!;
  }
  for (let i = 0; i < count; i++) {
    const c = canon[i]!;
    for (let k = 0; k < 3; k++) out[i * 3 + k] = pos[c * 3 + k]! - start[c * 3 + k]!;
  }
  return out;
}
const FACE_FAIRING = 30;

/** Neutral sculpt of the lower lip toward the 2026-11-11 reference photo (m per vertex, load time, semantic
 * coordinates; added to the neutral correction, so every expression starts from it): below the mouth line only,
 * fuller either side of the middle (0.5 mm forward, 0.2 mm down, 11 mm off the midline) and less pointed in the middle
 * of its lower border (0.4 mm up, 0.2 mm back), a rounder U for the mesh's V.
 * - More (0.7 mm), or nearer the commissure (12.5 mm), folded skin in the open smile; any lift of the mouth corners
 *   (0.5 mm and up) folded the commissure there.
 * - It is not baked into the asset: the same sculpt in the rest mesh (r82 pipeline, with or without giving it back in
 *   the AU12 deltas) left more short edges in the open smile (18 -> 26, or 30-48 with the deltas relaxed), because the
 *   rest mesh also feeds the dental-arch and jaw terms. The outer-canthus sculpt is in the asset. */
export function referenceSculpt(region: Attribute): Float32Array {
  const out = new Float32Array(region.count * 3),
    g = (v: number, c: number, w: number) => Math.exp(-0.5 * ((v - c) / w) ** 2);
  for (let i = 0; i < region.count; i++) {
    const y = region.getY(i),
      z = region.getZ(i),
      ax = Math.abs(region.getX(i));
    if (z < -0.01) continue;
    const front = smoothRange(-0.01, 0.005, z),
      below = 1 - smoothRange(-0.0725, -0.0705, y);
    const full = g(ax, 0.011, 0.0045) * g(y, -0.0745, 0.004) * front * below,
      point = g(ax, 0, 0.005) * g(y, -0.0785, 0.0035) * front * below;
    out[i * 3 + 1] = -0.0002 * full + 0.0004 * point;
    out[i * 3 + 2] = 0.0005 * full - 0.0002 * point;
    // Compact support: no sub-0.1 micron tails elsewhere on the head.
    for (let k = i * 3 + 1; k < i * 3 + 3; k++) if (Math.abs(out[k]!) < 1e-7) out[k] = 0;
  }
  return out;
}

/** Smooth, symmetrical load-time aesthetic proportion refinements on the neutral head (metres per vertex, semantic
 * coords): straightens the nasal bridge and refines tip/alar width, softens under-eye bags, balances chin projection
 * and lower-lip bulk, and keeps lateral cheeks, jaw contours, and the central upper rim / oral contact seal intact. */
export function portraitHarmonizeSculpt(region: Attribute): Float32Array {
  const out = new Float32Array(region.count * 3),
    g = (v: number, c: number, w: number) => Math.exp(-0.5 * ((v - c) / w) ** 2);
  if (region.count < 500) return out;
  for (let i = 0; i < region.count; i++) {
    const x = region.getX(i),
      y = region.getY(i),
      z = region.getZ(i),
      ax = Math.abs(x),
      side = Math.sign(x) || 1;
    if (z < -0.095) continue;
    // Keep central upper vermilion rim and dental reveal zone untouched.
    if (ax < 0.008 && y >= -0.069 && y <= -0.062) continue;

    let dx = 0,
      dy = 0,
      dz = 0;

    const bridgeW = g(ax, 0, 0.0065) * g(y, -0.02, 0.015) * smoothRange(0.014, 0.02, z);
    dz += 0.0024 * bridgeW;

    const tipW = g(ax, 0, 0.007) * g(y, -0.039, 0.006) * smoothRange(0.02, 0.026, z);
    dz += 0.0018 * tipW;
    dy -= 0.0015 * tipW;

    const alaW =
      g(ax, 0.017, 0.0065) *
      g(y, -0.04, 0.0055) *
      smoothRange(0.009, 0.016, z) *
      smoothRange(0.004, 0.012, ax);
    dx -= side * 0.0015 * alaW;

    const underEyeW =
      g(ax, 0.03, 0.009) *
      g(y, -0.016, 0.004) *
      smoothRange(0.005, 0.012, z) *
      (1 - smoothRange(-0.014, -0.01, y));
    dz -= 0.0006 * underEyeW;

    const chinW =
      g(ax, 0, 0.024) *
      g(y, -0.106, 0.016) *
      smoothRange(-0.02, 0.008, z) *
      (1 - smoothRange(-0.095, -0.082, y));
    dz += 0.0008 * chinW;
    dy -= 0.0009 * chinW;

    const lipTrimW =
      g(ax, 0, 0.016) *
      g(y, -0.0775, 0.0045) *
      smoothRange(0.012, 0.019, z) *
      (1 - smoothRange(-0.0765, -0.0705, y));
    dz -= 0.00012 * lipTrimW;
    dy += 0.00018 * lipTrimW;

    const cornerW = g(ax, 0.024, 0.0045) * g(y, -0.068, 0.0045) * smoothRange(0.006, 0.013, z);
    dx += side * 0.0012 * cornerW;

    out[i * 3] = Math.abs(dx) < 1e-7 ? 0 : dx;
    out[i * 3 + 1] = Math.abs(dy) < 1e-7 ? 0 : dy;
    out[i * 3 + 2] = Math.abs(dz) < 1e-7 ? 0 : dz;
  }
  return out;
}

/** Fit a smooth quadratic patch to exterior lower-face samples at load time.
 * XY, lip boundaries, UVs and authored morphs are preserved. A spatial fit (not
 * edge-valence averaging) gives UV duplicates the same displacement. */
export function neutralChinCorrection(source: BufferGeometry): Float32Array {
  // Region and patch parameters are semantic; the fitted depth is the actual surface.
  const p = semanticRest(source),
    actual = source.getAttribute('position'),
    n = source.getAttribute('normal');
  const correction = new Float32Array(p.count);
  if (!n) return correction;
  const basis = (x: number, y: number) => {
    const u = (Math.abs(x) - 0.032) / 0.025,
      v = (y + 0.1) / 0.028;
    return [1, u, v, u * u, u * v, v * v];
  };
  for (const side of [-1, 1]) {
    const matrix = Array.from({ length: 6 }, () => new Float64Array(7));
    let samples = 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        ax = Math.abs(x);
      if (
        x * side <= 0 ||
        ax < 0.01 ||
        ax > 0.065 ||
        y < -0.135 ||
        y > -0.075 ||
        z < -0.015 ||
        n.getZ(i) < 0.5
      )
        continue;
      const q = basis(x, y);
      samples++;
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c < 6; c++) matrix[r]![c]! += q[r]! * q[c]!;
        matrix[r]![6]! += q[r]! * actual.getZ(i);
      }
    }
    if (samples < 30) continue;
    let valid = true;
    for (let k = 0; k < 6; k++) {
      let pivot = k;
      for (let r = k + 1; r < 6; r++)
        if (Math.abs(matrix[r]![k]!) > Math.abs(matrix[pivot]![k]!)) pivot = r;
      [matrix[k], matrix[pivot]] = [matrix[pivot]!, matrix[k]!];
      if (Math.abs(matrix[k]![k]!) < 1e-10) {
        valid = false;
        break;
      }
      const d = matrix[k]![k]!;
      for (let c = k; c < 7; c++) matrix[k]![c]! /= d;
      for (let r = 0; r < 6; r++)
        if (r !== k) {
          const f = matrix[r]![k]!;
          for (let c = k; c < 7; c++) matrix[r]![c]! -= f * matrix[k]![c]!;
        }
    }
    if (!valid) continue;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        ax = Math.abs(x);
      if (x * side <= 0 || n.getZ(i) < 0.1) continue;
      const mask =
        smoothRange(0.01, 0.022, ax) *
        (1 - smoothRange(0.043, 0.063, ax)) *
        smoothRange(-0.135, -0.112, y) *
        (1 - smoothRange(-0.086, -0.075, y)) *
        smoothRange(-0.02, 0, z);
      const fit = basis(x, y).reduce((sum, v, j) => sum + v * matrix[j]![6]!, 0);
      correction[i] = mask * 0.004 * Math.tanh((fit - actual.getZ(i)) / 0.004);
    }
  }
  return correction;
}

/** Full mandibular body, with a 50 mm lateral feather (over 60% of half-face
 * width) and a smooth fade into the upper neck. */
export function lowerFaceJawWeight(x: number, y: number, z: number): number {
  const lateral = 1 - smoothRange(0.04, 0.09, Math.abs(x));
  const lowerFace = 1 - smoothRange(-0.09, -0.045, y);
  const neck = smoothRange(-0.225, -0.12, y);
  const anterior = smoothRange(-0.125, -0.055, z);
  return lateral * lowerFace * neck * anterior;
}

export function mandibleCoreWeight(x: number, y: number, z: number): number {
  return (
    (1 - smoothRange(-0.099, -0.087, y)) *
    smoothRange(-0.135, -0.115, y) *
    (1 - smoothRange(0.04, 0.09, Math.abs(x))) *
    smoothRange(-0.1, -0.055, z)
  );
}

const gaussian = (value: number, center: number, width: number) =>
  Math.exp(-0.5 * ((value - center) / width) ** 2);
const jawTarget = (name: string) => /^AU(?:26|27)_[BLR]$/.test(name);

interface Surface {
  mesh: Mesh;
  source: BufferGeometry;
  geometry: BufferGeometry;
  scratch: BufferGeometry;
  rest: Attribute;
  /** Classification coordinates (semanticRest); equals rest for the canonical asset. */
  region: Attribute;
  targets: readonly (readonly [string, Attribute])[];
  /** Immutable symmetric seam labels, never inferred from refined morph deltas. */
  lipParting: Attribute | undefined;
  jawMask: Float32Array;
  muscleMasks: Float32Array;
  upperLip: Float32Array;
  lowerLip: Float32Array;
  lipBand: Float32Array;
  oralInterior: Float32Array;
  /** Rigid mandible core weight per vertex (static, from the semantic coordinates). */
  core: Float32Array;
  /** Head: rest and semantic positions averaged with their mirror twins (x antisymmetric, y and z symmetric). */
  mirrorRest?: Float32Array;
  mirrorRegion?: Float32Array;
  /** Cavity recession weight when the mouth opens: the oral interior, relaxed so the mucosa recedes without folding. */
  recess: Float32Array<ArrayBufferLike>;
  neutralCorrection: Float32Array;
  lipCorrection: Float32Array;
  dentalCorrectionY: Float32Array;
  tongue: Float32Array;
  /** Per-vertex soft budget (m) for the summed AU motion: the nasal framework (Infinity elsewhere). */
  budget: Float32Array;
  /** Per-vertex regional ceiling (m) on stacked muscle motion beyond the largest single AU there (Infinity: none). */
  regionCap: Float32Array;
  restNormals: Attribute;
  /** Head only: welded source graph (connected commissures), soft pins of the delta mush, inversion guard, lid
   * sphere, and the AU number each capped target belongs to (per-frame soft limit). */
  dynamics?: {
    graph: WeldGraph;
    pin: Float32Array;
    guard: InversionGuard;
    contour: Contour;
    lids: LidSphere | null;
    original: readonly (readonly [string, Attribute])[];
    /** Lateral chin border (welded ids, weights) the per-frame fairing keeps round while the lower face moves. */
    chinBorder: { ids: Uint32Array; weight: Float32Array };
    caps: ReadonlyMap<string, number>;
    /** Baked jaw correctives at AU26 and AU27 = 1 (welded field). */
    jawFix?: {
      at26: Float64Array;
      at27: Float64Array;
      smile26: Float64Array;
      smile27: Float64Array;
    };
    /** Welded vertex on the subject's left (region x >= 0). */
    leftSide: Uint8Array;
    /** Eye closure targets and the union of their rotated lid sheets (per welded vertex). */
    closures: readonly string[];
    sheet: Uint8Array;
    /** Hidden lining per welded vertex (oral mucosa, lid conjunctiva): not watched by the inversion guard. */
    hidden: Uint8Array;
    /** Rigid mandible core: per-vertex slot and each mouth AU's own motion there, tangential only (slides on the bone). */
    chin: { slot: Int32Array; follow: readonly (readonly [string, Float32Array])[] };
  };
  /** Lashes, eye shell, brows: 4 nearest head vertices and weights, to carry the head's refinement. */
  follow?: { ids: Uint32Array; weights: Float32Array };
  neckMask: Float32Array;
  neckIds: number[];
  neighbors: number[][];
  smoothingBuffer: Float32Array;
  frustumCulled: boolean;
}

/**
 * Compose immutable morphs on the CPU to evaluate anatomy and normals. Write only
 * the nonlinear residual into the GPU base position:
 *   GPU = (rest + desired - linearPose) + sum(weight * originalMorph) = desired.
 * Morph dictionaries/weights remain inspectable and correctives have one writer.
 * Normals are recomputed from desired positions, never from the neutral base.
 */
export class FacialSurfaceSolver {
  private surfaces: Surface[] = [];
  private oralLinings: Mesh<BufferGeometry, MeshStandardMaterial>[] = [];
  private lastMilliseconds = 0;
  private upperIncisorEdgeY = -0.0658;
  private upperLipEdgeVertex = -1;
  /** Head refinement this frame (final dynamic displacement minus the authored linear one), carried by followers. */
  private headRefinement: Float32Array | null = null;
  /** Eyeballs larger than their partner: drawn at the partner's size in proportion to their lid's closure. */
  private globes: {
    eye: Mesh;
    side: string;
    rest: Vector3;
    position: Vector3;
    centre: Vector3;
    ratio: number;
  }[] = [];
  /** While baking the jaw correctives: receives the guard's repair. */
  private baking: Float64Array | null = null;
  private refineReport: RefineReport | null = null;
  /** Triangles the inversion guard could not resolve in the last frame (expected 0). */
  private invertedTriangles = 0;
  /** Mean actual-minus-semantic offset of the mouth (zero for the canonical asset). */
  private readonly mouthShift = [0, 0, 0];
  /** Fitted chin anchor on the actual surface: the canonical anchor carried by its semantic vertex. */
  private chinAnchor: readonly [number, number, number] = CF01_ANATOMY.chinAnchor;
  /** Anterior mandibular contact frame, fitted to the lower incisors. */
  private dentalAnchor: readonly [number, number, number] = [0, -0.065, 0.015];
  constructor(meshes: readonly Mesh[]) {
    let upperDentalOffset = 0;
    const teeth = meshes.find((mesh) => mesh.name === 'GEO-Teeth');
    if (teeth?.morphTargetDictionary) {
      const rest = teeth.geometry.getAttribute('position'),
        toothRegion = semanticRest(teeth.geometry);
      const jaw = teeth.geometry.morphAttributes.position?.[teeth.morphTargetDictionary['AU26_B']!];
      const candidates: number[] = [];
      const dentalFit = [0, 0, 0];
      let dentalCount = 0;
      if (jaw)
        for (let i = 0; i < rest.count; i++) {
          const relative = teeth.geometry.morphTargetsRelative;
          const move = Math.hypot(
            jaw.getX(i) - (relative ? 0 : rest.getX(i)),
            jaw.getY(i) - (relative ? 0 : rest.getY(i)),
            jaw.getZ(i) - (relative ? 0 : rest.getZ(i)),
          );
          if (move < 1e-7 && Math.abs(toothRegion.getX(i)) < 0.009 && toothRegion.getZ(i) > 0.012)
            candidates.push(rest.getY(i));
          if (
            move > 0.0005 &&
            Math.abs(toothRegion.getX(i)) < 0.009 &&
            toothRegion.getZ(i) > 0.012
          ) {
            for (let k = 0; k < 3; k++)
              dentalFit[k]! += rest.getComponent(i, k) - toothRegion.getComponent(i, k);
            dentalCount++;
          }
        }
      if (dentalCount > 0)
        this.dentalAnchor = [
          dentalFit[0]! / dentalCount,
          -0.065 + dentalFit[1]! / dentalCount,
          0.015 + dentalFit[2]! / dentalCount,
        ];
      if (candidates.length > 10) {
        candidates.sort((a, b) => a - b);
        this.upperIncisorEdgeY = candidates[Math.floor(candidates.length * 0.02)]!;
        const head = meshes.find((mesh) => mesh.name === 'Head');
        const p = head?.geometry.getAttribute('position'),
          region = head && semanticRest(head.geometry);
        const part =
          head?.geometry.morphAttributes.position?.[head.morphTargetDictionary?.['AU25_B'] ?? -1];
        if (p && region && part) {
          let edgeY = Infinity;
          for (let i = 0; i < p.count; i++) {
            const d = part.getY(i) - (head!.geometry.morphTargetsRelative ? 0 : p.getY(i));
            if (
              d < 0.001 ||
              Math.abs(region.getX(i)) > 0.009 ||
              region.getZ(i) < 0.024 ||
              region.getY(i) < -0.075
            )
              continue;
            if (p.getY(i) < edgeY) {
              edgeY = p.getY(i);
              this.upperLipEdgeVertex = i;
            }
          }
          if (Number.isFinite(edgeY)) {
            upperDentalOffset = Math.max(
              -0.004,
              Math.min(0.004, edgeY - CF01_ANATOMY.upperIncisorReveal - this.upperIncisorEdgeY),
            );
            this.upperIncisorEdgeY += upperDentalOffset;
          }
        }
      }
    }
    for (const mesh of meshes) {
      const source = mesh.geometry,
        rest = source.getAttribute('position');
      const attrs = source.morphAttributes.position;
      if (!rest || !attrs?.length || !mesh.morphTargetDictionary) continue;
      const geometry = mutableSurface(source),
        region = semanticRest(source);
      if (mesh.name === 'Head' && region !== rest) {
        // A refitted chin keeps the jaw calibration (drop, retreat ratio) at the same anatomical point.
        const a = CF01_ANATOMY.chinAnchor,
          n = source.getAttribute('normal');
        let best = Infinity,
          id = -1;
        for (let i = 0; i < rest.count; i++) {
          if (n && n.getZ(i) < 0.3) continue;
          const d =
            (region.getX(i) - a[0]) ** 2 +
            (region.getY(i) - a[1]) ** 2 +
            (region.getZ(i) - a[2]) ** 2;
          if (d < best) {
            best = d;
            id = i;
          }
        }
        if (id >= 0)
          this.chinAnchor = [
            a[0] + rest.getX(id) - region.getX(id),
            a[1] + rest.getY(id) - region.getY(id),
            a[2] + rest.getZ(id) - region.getZ(id),
          ];
      }
      let semanticNormals = source.getAttribute('normal');
      const scratch = new BufferGeometry().setIndex(source.index);
      scratch.setAttribute(
        'position',
        new Float32BufferAttribute(new Float32Array(rest.count * 3), 3),
      );
      let targets: readonly (readonly [string, Attribute])[] = Object.entries(
        mesh.morphTargetDictionary,
      ).flatMap(([name, index]) => (attrs[index] ? [[name, attrs[index]!] as const] : []));
      const jaw = targets.find(([name]) => name === 'AU26_B')?.[1];
      const jawMask = new Float32Array(rest.count);
      const muscleMasks = new Float32Array(rest.count * 8);
      const upperLip = new Float32Array(rest.count),
        lowerLip = new Float32Array(rest.count),
        neckMask = new Float32Array(rest.count);
      const oralInterior = new Float32Array(rest.count);
      const dentalCorrectionY = new Float32Array(rest.count);
      const lipBand = new Float32Array(rest.count);
      const neutralCorrection =
        mesh.name === 'Head' ? neutralChinCorrection(source) : new Float32Array(rest.count);
      let lipParting = targets.find(([name]) => name === 'AU25_B')?.[1];
      if (mesh.name === 'Head' && lipParting && source.hasAttribute('uv')) {
        const twins = mirrorTwins(source.getAttribute('uv'), region);
        const seam = lipParting.clone();
        const delta = (i: number) =>
          lipParting!.getY(i) - (source.morphTargetsRelative ? 0 : rest.getY(i));
        for (let i = 0; i < rest.count; i++) {
          const j = twins[i]!;
          if (j >= 0)
            seam.setY(
              i,
              (delta(i) + delta(j)) * 0.5 + (source.morphTargetsRelative ? 0 : rest.getY(i)),
            );
        }
        lipParting = seam;
      }
      const lipCorrection =
        mesh.name === 'Head'
          ? neutralLipCorrection(source, lipParting)
          : new Float32Array(rest.count * 3);
      if (mesh.name === 'Head') {
        const fairing = neutralFaceFairing(source, lipCorrection, neutralCorrection);
        for (let k = 0; k < fairing.length; k++) lipCorrection[k]! += fairing[k]!;
        const sculpt = referenceSculpt(region);
        for (let k = 0; k < sculpt.length; k++) lipCorrection[k]! += sculpt[k]!;
        const harmonize = portraitHarmonizeSculpt(region);
        for (let k = 0; k < harmonize.length; k++) lipCorrection[k]! += harmonize[k]!;
      }
      if (mesh.name === 'Head') {
        const repaired = mutableSurface(source),
          p = repaired.getAttribute('position');
        for (let i = 0; i < rest.count; i++)
          p.setXYZ(
            i,
            rest.getX(i) + lipCorrection[i * 3]!,
            rest.getY(i) + lipCorrection[i * 3 + 1]!,
            rest.getZ(i) + lipCorrection[i * 3 + 2]!,
          );
        semanticNormals = neutralSurfaceNormals(repaired);
        repaired.dispose();
      }
      if (mesh.name === 'Head') {
        scratch.setIndex(geometry.index);
        {
          // A real open-front, closed-back mucosal cup seals the deep oral volume
          // without cutting the source lip/commissure topology. It sits behind the
          // dental arches, never in the aperture or on the face surface.
          const vertices: number[] = [],
            indices: number[] = [];
          for (let r = 0; r <= 12; r++)
            for (let j = 0; j <= 40; j++) {
              const t = r / 12,
                a = (j / 40) * Math.PI * 2,
                shrink = Math.sqrt(1 - t * t);
              const x = (0.024 + 0.008 * Math.sin(Math.PI * t)) * shrink * Math.cos(a);
              const y = (0.009 + 0.017 * Math.sin(Math.PI * t)) * shrink * Math.sin(a);
              // Rim at z=.012 (behind the incisors): at .020 it poked through thinner refitted lower-face skin when
              // AU12 wraps the lips back onto the dental arch, drawing a black arc under the lower lip.
              vertices.push(x, y, 0.012 - 0.055 * t - 18 * x * x - 20 * y * y * (1 - t));
              if (r < 12 && j < 40) {
                const a = r * 41 + j,
                  b = a + 1,
                  c = a + 41,
                  d = c + 1;
                indices.push(a, b, c);
                if (r < 11) indices.push(b, d, c);
              }
            }
          const cup = new BufferGeometry();
          cup.setAttribute('position', new Float32BufferAttribute(vertices, 3));
          cup.setIndex(indices);
          cup.computeVertexNormals();
          cup.setAttribute(
            'facsCavity',
            new Float32BufferAttribute(new Float32Array(vertices.length / 3).fill(1), 1),
          );
          const material = new MeshStandardMaterial({
            color: 0x291014,
            roughness: 1,
            metalness: 0,
            side: DoubleSide,
            envMapIntensity: 0.15,
          });
          cavityShader(material);
          const lining = new Mesh(cup, material);
          lining.name = 'GEO-FACS-Oral-Lining';
          lining.receiveShadow = true;
          // The cup is authored around the canonical mouth; follow a refitted one.
          let n = 0;
          for (let i = 0; i < rest.count; i++) {
            if (
              Math.abs(region.getX(i)) >= 0.024 ||
              region.getY(i) <= -0.08 ||
              region.getY(i) >= -0.055 ||
              region.getZ(i) <= -0.005
            )
              continue;
            this.mouthShift[0]! += rest.getX(i) - region.getX(i);
            this.mouthShift[1]! += rest.getY(i) - region.getY(i);
            this.mouthShift[2]! += rest.getZ(i) - region.getZ(i);
            n++;
          }
          if (n) for (let k = 0; k < 3; k++) this.mouthShift[k]! /= n;
          lining.position.set(
            this.mouthShift[0]!,
            -0.071 + this.mouthShift[1]!,
            this.mouthShift[2]!,
          );
          mesh.add(lining);
          this.oralLinings.push(lining);
        }
      }
      const neckIds: number[] = [],
        neighbors: number[][] = Array.from({ length: rest.count }, () => []);
      if (mesh.name === 'Head')
        for (let i = 0; i < rest.count; i++) {
          const x = region.getX(i),
            y = region.getY(i),
            z = region.getZ(i),
            ax = Math.abs(x),
            k = i * 8;
          const front = smoothRange(-0.012, 0.005, z);
          muscleMasks[k] =
            gaussian(ax, CF01_ANATOMY.mouthHalfWidth, 0.008) *
            gaussian(y, CF01_ANATOMY.mouthY, 0.01) *
            front;
          muscleMasks[k + 1] =
            gaussian(ax, CF01_ANATOMY.mouthHalfWidth + 0.004, 0.0045) *
            gaussian(y, CF01_ANATOMY.mouthY + 0.002, 0.006) *
            front;
          const t = Math.max(0, Math.min(1, (-y - 0.033) / 0.033));
          const distance = ax - (0.016 + 0.015 * t + 0.002 * Math.sin(Math.PI * t));
          muscleMasks[k + 2] =
            gaussian(distance, 0, 0.0018) *
            smoothRange(-0.073, -0.06, y) *
            (1 - smoothRange(-0.035, -0.025, y)) *
            front;
          muscleMasks[k + 3] = distance;
          muscleMasks[k + 4] = gaussian(ax, 0.038, 0.012) * gaussian(y, -0.023, 0.013) * front;
          muscleMasks[k + 5] = gaussian(ax, 0.045, 0.007) * gaussian(y, -0.007, 0.004) * front;
          muscleMasks[k + 6] = gaussian(x, 0, 0.019) * gaussian(y, -0.059, 0.003) * front;
          muscleMasks[k + 7] = smoothRange(-0.008, 0.008, x);
          // The upper/lower contact rims overlap in rest space. The authored
          // parting direction supplies their semantic identity without a hard Y cut.
          const partingY = lipParting
            ? lipParting.getY(i) - (source.morphTargetsRelative ? 0 : rest.getY(i))
            : 0;
          oralInterior[i] = oralInteriorWeight(
            x + lipCorrection[i * 3]!,
            y + lipCorrection[i * 3 + 1]!,
            z + lipCorrection[i * 3 + 2]!,
            semanticNormals?.getZ(i) ?? 1,
          );
          upperLip[i] =
            smoothRange(0.0002, 0.002, partingY) *
            gaussian(x, 0, 0.02) *
            gaussian(y, -0.06, 0.009) *
            front;
          lowerLip[i] =
            smoothRange(0.001, 0.004, -partingY) *
            (1 - smoothRange(0.02, 0.033, ax)) *
            smoothRange(-0.1, -0.084, y) *
            (1 - smoothRange(-0.06, -0.048, y)) *
            front;
          neckMask[i] =
            smoothRange(-0.195, -0.175, y) *
            (1 - smoothRange(-0.12, -0.108, y)) *
            smoothRange(-0.09, -0.045, z) *
            (1 - smoothRange(-0.005, 0.01, z)) *
            (1 - smoothRange(0.06, 0.085, ax));
          if (neckMask[i]! > 1e-6) neckIds.push(i);
        }
      if (mesh.name === 'Head') {
        const index = source.index,
          count = index?.count ?? rest.count;
        for (let i = 0; i < count; i += 3) {
          const a = index ? index.getX(i) : i,
            b = index ? index.getX(i + 1) : i + 1,
            c = index ? index.getX(i + 2) : i + 2;
          if (neckMask[a]! > 1e-6) neighbors[a]!.push(b, c);
          if (neckMask[b]! > 1e-6) neighbors[b]!.push(a, c);
          if (neckMask[c]! > 1e-6) neighbors[c]!.push(a, b);
        }
      }
      if (jaw)
        for (let i = 0; i < rest.count; i++) {
          const dx = jaw.getX(i) - (source.morphTargetsRelative ? 0 : rest.getX(i));
          const dy = jaw.getY(i) - (source.morphTargetsRelative ? 0 : rest.getY(i));
          const dz = jaw.getZ(i) - (source.morphTargetsRelative ? 0 : rest.getZ(i));
          const length = Math.hypot(dx, dy, dz);
          if (mesh.name === 'GEO-Teeth') {
            // Moving lower dental vertices are rigid; fixed upper teeth stay fixed.
            jawMask[i] = length > 0.0005 ? 1 : 0;
            if (jawMask[i] === 0) dentalCorrectionY[i] = upperDentalOffset;
          } else if (mesh.name === 'Head') {
            const x = region.getX(i),
              y = region.getY(i),
              z = region.getZ(i),
              ax = Math.abs(x);
            const field = lowerFaceJawWeight(x, y, z) * submentalFollow(y, z);
            // Flat coverage of the lip thickness; a broad feather into surrounding
            // skin prevents stretching a single rim. Both lips close at the corner.
            const band =
              smoothRange(-0.099, -0.082, y) *
              (1 - smoothRange(-0.058, -0.045, y)) *
              (1 - smoothRange(0.023, 0.048, ax)) *
              smoothRange(-0.012, 0.01, z);
            lipBand[i] = band;
            const authoredFollow = lipParting
              ? Math.max(0, Math.min(1, -dy / CF01_ANATOMY.authoredLipDrop))
              : field;
            jawMask[i] = field * (1 - band) + authoredFollow * band;
            if (oralInterior[i]! > 0 && lipParting) {
              // The authored mandibular field is continuous around the folded
              // commissure. AU25's sign is a lip identity, not a skinning weight:
              // thresholding it made neighbouring inner-wall vertices receive
              // zero and full jaw travel, tearing the apparent lip junction.
              const innerWeight = authoredFollow;
              jawMask[i] = jawMask[i]! * (1 - oralInterior[i]!) + innerWeight * oralInterior[i]!;
              lipBand[i] = Math.max(band, oralInterior[i]!);
            }
          }
        }
      let dynamics: Surface['dynamics'],
        recess: Float32Array = oralInterior,
        mirrorRest: Float32Array | undefined,
        mirrorRegion: Float32Array | undefined;
      if (mesh.name === 'Head') {
        // AU dynamics: refine the authored targets once (tangent sliding, spherical lid closure, soft-tissue follow,
        // mirror symmetry, anatomical peaks); GPU and CPU then use the same refined deltas. The rest shape is untouched.
        const parting = (i: number) =>
          lipParting ? lipParting.getY(i) - (source.morphTargetsRelative ? 0 : rest.getY(i)) : 0;
        const uv = source.getAttribute('uv'),
          twins = source.hasAttribute('uv') ? mirrorTwins(uv, region) : undefined;
        // Locate the seam for pinning only; retain its graph edges.
        const atMouth = (i: number) =>
          region.getY(i) > -0.088 && region.getY(i) < -0.048 && Math.abs(region.getX(i)) < 0.034;
        const parts = (a: number, b: number) => {
          const pa = parting(a),
            pb = parting(b);
          return (
            pa * pb < 0 && Math.abs(pa) > 1e-7 && Math.abs(pb) > 1e-7 && atMouth(a) && atMouth(b)
          );
        };
        const isSeamEdge = (a: number, b: number) =>
          parts(a, b) ||
          (!!twins && twins[a]! >= 0 && twins[b]! >= 0 && parts(twins[a]!, twins[b]!));
        const graph = weldGraph(source);
        const exclude = new Float32Array(rest.count),
          seal = new Uint8Array(graph.count),
          lips = new Uint8Array(graph.count),
          core = new Uint8Array(graph.count);
        for (let i = 0; i < rest.count; i++) {
          const x = region.getX(i),
            y = region.getY(i),
            z = region.getZ(i),
            ax = Math.abs(x),
            c = graph.canon[i]!;
          const vermilion =
            smoothRange(-0.084, -0.08, y) *
            (1 - smoothRange(-0.056, -0.052, y)) *
            (1 - smoothRange(0.022, 0.028, ax)) *
            smoothRange(0.008, 0.014, z);
          exclude[i] = Math.max(vermilion, oralInterior[i]!);
          if (exclude[i]! > 0.5) lips[c] = 1;
          if (mandibleCoreWeight(x, y, z) > 0.01) core[c] = 1;
        }
        // The seal: vertices on the lip contact line (an edge across the parting); only these are hard-pinned.
        const sourceIndex = source.index;
        if (sourceIndex)
          for (let k = 0; k < sourceIndex.count; k += 3)
            for (let j = 0; j < 3; j++) {
              const a = sourceIndex.getX(k + j),
                b = sourceIndex.getX(k + ((j + 1) % 3));
              if (isSeamEdge(a, b)) {
                seal[graph.canon[a]!] = 1;
                seal[graph.canon[b]!] = 1;
              }
            }
        const restNormals = semanticNormals ?? neutralSurfaceNormals(source);
        // Eyeball centres in head-local space, from the runtime pivots.
        // Globe size per eye (head-local eyeball mesh): the two globe meshes are not the same size (the image-left one
        // is ~0.55 mm larger) while the lids are mirror-exact, so while its lid closes the larger globe is drawn at its
        // partner's size about its own centre (the iris is covered by then; the open eye is untouched).
        const scene = mesh.parent,
          centres: [number, number, number][] = [],
          globes: number[] = [],
          eyes: Mesh[] = [],
          sides: string[] = [];
        let eyeRadius = 0;
        if (scene) {
          scene.updateMatrixWorld(true);
          for (const side of ['L', 'R']) {
            const pivot = scene.getObjectByName(`FACS_EyePivot_${side}`),
              eye = scene.getObjectByName(`GEO-Eye-${side}`) as Mesh | undefined;
            if (!pivot) continue;
            const c = mesh.worldToLocal(pivot.getWorldPosition(pivot.position.clone()));
            centres.push([c.x, c.y, c.z]);
            let globe = 0;
            if (eye) {
              eyes.push(eye);
              sides.push(side);
            }
            if (eye?.geometry) {
              eye.geometry.computeBoundingSphere();
              eyeRadius = Math.max(eyeRadius, eye.geometry.boundingSphere?.radius ?? 0);
              const p = eye.geometry.getAttribute('position'),
                v = new Vector3(),
                points = new Float32Array(p.count * 3);
              for (let i = 0; i < p.count; i++) {
                mesh.worldToLocal(eye.localToWorld(v.fromBufferAttribute(p, i)));
                v.toArray(points, i * 3);
              }
              globe = globeRadius(points, [c.x, c.y, c.z]);
            }
            if (eye) globes.push(globe);
          }
        }
        eyeRadius ||= 0.012;
        const smallest = Math.min(...globes.filter((g) => g > 0));
        eyes.forEach((eye, k) => {
          // Scaled about the globe's own centre (the geometry is offset inside its mesh).
          const centre = eye.geometry
            .boundingSphere!.center.clone()
            .multiply(eye.scale)
            .applyQuaternion(eye.quaternion);
          if (globes[k]! > smallest)
            this.globes.push({
              eye,
              side: sides[k]!,
              rest: eye.scale.clone(),
              position: eye.position.clone(),
              centre,
              ratio: smallest / globes[k]!,
            });
        });
        // Static base (rest plus the neutral repairs) of the inversion guard. It may move any vertex, the seal included:
        // it only acts on triangles that would flip or collapse.
        const base = weldedPositions(
          graph,
          (i, k) =>
            rest.getComponent(i, k) +
            lipCorrection[i * 3 + k]! +
            (k === 2 ? neutralCorrection[i]! : 0),
        );
        const mirror = new Int32Array(graph.count).fill(-1);
        if (twins)
          for (let i = 0; i < rest.count; i++)
            if (twins[i]! >= 0) mirror[graph.canon[i]!] = graph.canon[twins[i]!]!;
        // Hidden lining (never watched by the guard): oral mucosa, and lid conjunctiva (within 1.5 mm of its globe,
        // facing it).
        const hidden = new Uint8Array(graph.count);
        for (let i = 0; i < rest.count; i++) {
          if (oralInterior[i]! > 0.5) {
            hidden[graph.canon[i]!] = 1;
            continue;
          }
          for (const c of centres) {
            const px = rest.getX(i) - c[0],
              py = rest.getY(i) - c[1],
              pz = rest.getZ(i) - c[2],
              r = Math.hypot(px, py, pz);
            if (
              r < eyeRadius + 0.0015 &&
              restNormals.getX(i) * px + restNormals.getY(i) * py + restNormals.getZ(i) * pz <
                -0.2 * r
            )
              hidden[graph.canon[i]!] = 1;
          }
        }
        const guard = inversionGuard(
          graph,
          geometry.index?.array ?? [],
          base,
          new Uint8Array(graph.count).fill(1),
          mirror,
          hidden,
        );
        // Mouth/nasal skin must be repaired before it crushes into a dark fold.
        // Eyelid closure deliberately compresses its margin, retaining its own
        // 25% floor; feather the transition below the orbital region.
        const compressionFloor = new Float32Array(graph.count);
        for (let i = 0; i < rest.count; i++)
          compressionFloor[graph.canon[i]!] =
            0.25 + 0.2 * (1 - smoothRange(-0.035, -0.015, region.getY(i)));
        guard.minimumEdgeRatio = compressionFloor;
        // Symmetric input, symmetric jaw: the jaw ownership masks came from the (asymmetric) authored lip parting.
        if (twins)
          for (const mask of [jawMask, lipBand]) {
            const src = Float32Array.from(mask);
            for (let i = 0; i < rest.count; i++)
              if (twins[i]! >= 0) mask[i] = 0.5 * (src[i]! + src[twins[i]!]!);
          }
        if (twins) {
          // Mirror frame and mirror-averaged muscle masks (channel 7 is the left/right split: it mirrors to 1 - m).
          const average = (attr: Attribute) =>
            Float32Array.from({ length: rest.count * 3 }, (_, k) => {
              const i = Math.floor(k / 3),
                axis = k % 3,
                j = twins[i]!,
                own = attr.getComponent(i, axis);
              return j < 0 ? own : 0.5 * (own + (axis === 0 ? -1 : 1) * attr.getComponent(j, axis));
            });
          mirrorRest = average(rest);
          mirrorRegion = average(region);
          const src = Float32Array.from(muscleMasks);
          for (let i = 0; i < rest.count; i++) {
            const j = twins[i]!;
            if (j >= 0)
              for (let m = 0; m < 8; m++)
                muscleMasks[i * 8 + m] =
                  0.5 * (src[i * 8 + m]! + (m === 7 ? 1 - src[j * 8 + m]! : src[j * 8 + m]!));
          }
        }
        const { refined, report, sheet } = refineAuTargets({
          rest,
          region,
          normals: restNormals,
          relative: source.morphTargetsRelative,
          targets,
          graph,
          exclude,
          twins,
          eyes: centres.length ? { centres, radius: eyeRadius } : undefined,
          guard,
        });
        this.refineReport = report;
        guard.free = Uint8Array.from(sheet, (v) => 1 - v);
        const morphs = [...(geometry.morphAttributes.position ?? [])];
        for (const [name, index] of Object.entries(mesh.morphTargetDictionary))
          if (refined.has(name)) morphs[index] = refined.get(name)!;
        geometry.morphAttributes.position = morphs;
        const original = targets;
        targets = targets.map(([name, attr]) => [name, refined.get(name) ?? attr] as const);
        // Chin skin rides the rigid mandible but still slides with the mouth: each mouth AU's own (refined) motion
        // there, without its normal component.
        const slot = new Int32Array(rest.count).fill(-1),
          coreIds: number[] = [];
        const coreOf = (i: number) =>
          mirrorRegion
            ? mandibleCoreWeight(
                mirrorRegion[i * 3]!,
                mirrorRegion[i * 3 + 1]!,
                mirrorRegion[i * 3 + 2]!,
              )
            : mandibleCoreWeight(region.getX(i), region.getY(i), region.getZ(i));
        for (let i = 0; i < rest.count; i++)
          if (coreOf(i) > 0) {
            slot[i] = coreIds.length;
            coreIds.push(i);
          }
        const relative = source.morphTargetsRelative;
        const chinFollow = targets
          .filter(([name]) => followsMouth(name))
          .map(([name, attr]) => {
            const out = new Float32Array(coreIds.length * 3);
            coreIds.forEach((i, k) => {
              const dx = attr.getX(i) - (relative ? 0 : rest.getX(i)),
                dy = attr.getY(i) - (relative ? 0 : rest.getY(i)),
                dz = attr.getZ(i) - (relative ? 0 : rest.getZ(i));
              const nx = restNormals.getX(i),
                ny = restNormals.getY(i),
                nz = restNormals.getZ(i),
                dn = dx * nx + dy * ny + dz * nz;
              out[k * 3] = dx - dn * nx;
              out[k * 3 + 1] = dy - dn * ny;
              out[k * 3 + 2] = dz - dn * nz;
            });
            // Bilateral targets slide both chin halves alike (the rest normals are not quite mirrored).
            if (twins && name.endsWith('_B')) {
              const src = Float32Array.from(out);
              coreIds.forEach((i, k) => {
                const j = twins[i]!,
                  m = j >= 0 ? slot[j]! : -1;
                if (m >= 0)
                  for (let a = 0; a < 3; a++)
                    out[k * 3 + a] = 0.5 * (src[k * 3 + a]! + (a === 0 ? -1 : 1) * src[m * 3 + a]!);
              });
            }
            return [name, out] as const;
          });
        const caps = new Map<string, number>();
        for (const [name] of targets) {
          const au = auOf(name);
          if (au !== null && AU_PEAK_IPD[au] !== undefined) caps.set(name, au);
        }
        // Cavity depth is a continuous field through the folded commissure;
        // lip-identity cuts used by morph refinement must not split this field.
        recess = smoothWeight(weldGraph(source), oralInterior, 32);
        if (twins) {
          const src = Float32Array.from(recess);
          for (let i = 0; i < rest.count; i++)
            if (twins[i]! >= 0) recess[i] = 0.5 * (src[i]! + src[twins[i]!]!);
        }
        const semantic = weldedPositions(graph, (i, k) => region.getComponent(i, k)),
          pin = softPins(graph, semantic, seal, lips, core);
        // The nasolabial sulcus keeps its crease under the per-frame mush (soft pin 0.65 along the fold line).
        for (let i = 0; i < rest.count; i++) {
          if (region.getZ(i) < 0) continue;
          const { s, t } = nasolabial(region.getX(i), region.getY(i)),
            c = graph.canon[i]!;
          pin[c] = Math.max(
            pin[c]!,
            0.65 *
              Math.exp(-((s / 0.002) ** 2)) *
              smoothRange(0, 0.12, t) *
              (1 - smoothRange(0.85, 1, t)),
          );
        }
        // Mirror-averaged per welded vertex (pins, contour zones), like every other static mask of the head.
        const mirrored = (values: Float32Array) => {
          const src = Float32Array.from(values);
          for (let c = 0; c < graph.count; c++)
            if (mirror[c]! >= 0) values[c] = 0.5 * (src[c]! + src[mirror[c]!]!);
        };
        mirrored(pin);
        // Contour zones: zygoma to cheek apple, jaw angle to chin (no lips, nasolabial crease or lid aperture).
        const zoneOf = new Float32Array(graph.count),
          contourNormal = new Float32Array(graph.count * 3);
        for (let i = 0; i < rest.count; i++) {
          const x = region.getX(i),
            y = region.getY(i),
            z = region.getZ(i),
            ax = Math.abs(x),
            c = graph.canon[i]!;
          const cheek =
            smoothRange(0.028, 0.036, ax) *
            (1 - smoothRange(0.066, 0.074, ax)) *
            smoothRange(-0.08, -0.07, y) *
            (1 - smoothRange(-0.012, -0.004, y));
          const jawLine =
            smoothRange(-0.15, -0.14, y) *
            (1 - smoothRange(-0.09, -0.08, y)) *
            smoothRange(0.004, 0.012, ax) *
            (1 - smoothRange(0.07, 0.078, ax));
          const w =
            Math.max(cheek, jawLine) *
            smoothRange(-0.03, -0.015, z) *
            (1 - exclude[i]!) *
            (1 - Math.min(1, muscleMasks[i * 8 + 2]! * 4));
          if (w > zoneOf[c]!) {
            zoneOf[c] = w;
            contourNormal[c * 3] = restNormals.getX(i);
            contourNormal[c * 3 + 1] = restNormals.getY(i);
            contourNormal[c * 3 + 2] = restNormals.getZ(i);
          }
        }
        mirrored(zoneOf);
        const zone = [...zoneOf.keys()].filter((c) => zoneOf[c]! > 0.01);
        const contour: Contour = {
          ids: Uint32Array.from(zone),
          weight: Float32Array.from(zone, (c) => zoneOf[c]!),
          normal: Float32Array.from(
            zone.flatMap((c) => [
              contourNormal[c * 3]!,
              contourNormal[c * 3 + 1]!,
              contourNormal[c * 3 + 2]!,
            ]),
          ),
        };
        dynamics = {
          graph,
          pin,
          guard,
          contour,
          lids: centres.length ? lidSphere(rest, region, centres, eyeRadius) : null,
          original,
          caps,
          closures: targets
            .map(([name]) => name)
            .filter((name) => /^(EyeClose|AU4[356])_[BLR]$/.test(name)),
          sheet,
          hidden,
          leftSide: Uint8Array.from({ length: graph.count }, (_, c) =>
            semantic[c * 3]! >= 0 ? 1 : 0,
          ),
          chin: { slot, follow: chinFollow },
          chinBorder: chinBorderZone(semantic, graph.count),
        };
      }
      const core = Float32Array.from({ length: rest.count }, (_, i) =>
        mirrorRegion
          ? mandibleCoreWeight(
              mirrorRegion[i * 3]!,
              mirrorRegion[i * 3 + 1]!,
              mirrorRegion[i * 3 + 2]!,
            )
          : mandibleCoreWeight(region.getX(i), region.getY(i), region.getZ(i)),
      );
      // Nasal framework budget: however many mouth and cheek AUs stack, the tip and columella move at most 0.022 IPD
      // (1.25 mm) and the alar wings 1.8 mm (soft). The nose itself only (from 48.5 mm below the eye line up): the framework's feather
      // into the upper lip is a load-time hold, and a hard cap there flipped the philtrum in the open smile.
      const budget = Float32Array.from({ length: rest.count }, (_, i) => {
        if (mesh.name !== 'Head' || region.getY(i) < -0.0485) return Infinity;
        const { core, ala } = nasalFramework(region.getX(i), region.getY(i), region.getZ(i));
        return core > 0.5 ? NOSE_CORE_BUDGET : ala > 0.5 ? ALA_BUDGET : Infinity;
      });
      const regionCap = Float32Array.from({ length: rest.count }, (_, i) =>
        mesh.name === 'Head'
          ? regionalCap(region.getX(i), region.getY(i), region.getZ(i))
          : Infinity,
      );
      this.surfaces.push({
        mesh,
        source,
        geometry,
        scratch,
        rest,
        region,
        targets,
        lipParting,
        jawMask,
        muscleMasks,
        upperLip,
        lowerLip,
        lipBand,
        oralInterior,
        recess,
        core,
        mirrorRest,
        mirrorRegion,
        neutralCorrection,
        lipCorrection,
        dentalCorrectionY,
        tongue: mesh.name === 'GEO-Teeth' ? tongueVertices(source) : new Float32Array(rest.count),
        budget,
        regionCap,
        restNormals: semanticNormals ?? neutralSurfaceNormals(source),
        neckMask,
        neckIds,
        neighbors,
        smoothingBuffer: new Float32Array(rest.count * 3),
        frustumCulled: mesh.frustumCulled,
        dynamics,
      });
      mesh.geometry = geometry;
      mesh.frustumCulled = false;
    }
    this.surfaces.sort((a, b) => Number(b.mesh.name === 'Head') - Number(a.mesh.name === 'Head'));
    const head = this.surfaces.find((s) => s.mesh.name === 'Head');
    // Candidate skin for followers: the eye/brow region (keeps the load-time nearest-neighbour search small).
    const candidates: number[] = [];
    if (head)
      for (let j = 0; j < head.rest.count; j++)
        if (
          Math.abs(head.region.getY(j)) < 0.06 &&
          Math.abs(head.region.getX(j)) < 0.075 &&
          head.region.getZ(j) > -0.035
        )
          candidates.push(j);
    if (head)
      for (const surface of this.surfaces) {
        if (!/^GEO-(Eyebrows|Eyelashes|EyeOcclusion)/.test(surface.mesh.name)) continue;
        const r = surface.rest,
          h = head.rest,
          n = r.count,
          ids = new Uint32Array(n * 4),
          weights = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
          const best = [Infinity, Infinity, Infinity, Infinity],
            idx = [0, 0, 0, 0];
          for (const j of candidates) {
            const d =
              (h.getX(j) - r.getX(i)) ** 2 +
              (h.getY(j) - r.getY(i)) ** 2 +
              (h.getZ(j) - r.getZ(i)) ** 2;
            if (d >= best[3]!) continue;
            let k = 3;
            while (k > 0 && d < best[k - 1]!) {
              best[k] = best[k - 1]!;
              idx[k] = idx[k - 1]!;
              k--;
            }
            best[k] = d;
            idx[k] = j;
          }
          const reach = 1 - smoothRange(0.006, 0.012, Math.sqrt(best[0]!));
          let total = 0;
          const w = best.map((d) => 1 / (Math.sqrt(d) + 1e-4));
          w.forEach((v) => {
            total += v;
          });
          for (let k = 0; k < 4; k++) {
            ids[i * 4 + k] = idx[k]!;
            weights[i * 4 + k] = (w[k]! / total) * reach;
          }
        }
        surface.follow = { ids, weights };
      }
  }

  /** Jaw correctives: the procedural jaw rotation never passes through the load-time morph refinement, so its own
   * inversions (and those of a smile on an open jaw) are repaired once here with the full guard budget, at AU26 and
   * AU27 = 1, alone and with AU12 = 1; per frame the repair is replayed linearly in the jaw angle, the smile part per
   * side by that side's AU12, and the per-frame guard only meets what other combinations add. `pose` drives the
   * runtime (coupling and correctives included) to a set of AU levels. */
  bakeCorrectives(pose: (levels: Readonly<Record<string, number>>) => void): void {
    const dynamics = this.surfaces.find((s) => s.mesh.name === 'Head')?.dynamics;
    if (!dynamics) return;
    const bake = (levels: Record<string, number>) => {
      const out = (this.baking = new Float64Array(dynamics.graph.count * 3));
      pose(levels);
      return out;
    };
    const at26 = bake({ AU26: 1 }),
      at27 = bake({ AU27: 1 }),
      smile26 = bake({ AU12: 1, AU26: 1 }),
      smile27 = bake({ AU12: 1, AU27: 1 });
    this.baking = null;
    for (let k = 0; k < at26.length; k++) {
      smile26[k]! -= at26[k]!;
      smile27[k]! -= at27[k]!;
    }
    dynamics.jawFix = { at26, at27, smile26, smile27 };
    pose({});
  }

  apply(
    weights: Readonly<Record<string, number>>,
    aus: Readonly<Record<string, AUSides>>,
    _options: Readonly<FacialSimulationOptions>,
  ): void {
    const started = performance.now();
    const supplement = supplementalPose(aus);
    const hasSupplement = Object.values(supplement).some((value) => value !== 0);
    const au = (id: string, side: 'left' | 'right') => aus[id]?.[side] ?? 0;
    // A mandible is one bone: unilateral commands cannot shear its two halves.
    const angleL = Math.max(au('AU26', 'left'), au('AU26', 'right')) * CF01_ANATOMY.jaw26Radians;
    const angleR = Math.max(
      angleL,
      Math.max(au('AU27', 'left'), au('AU27', 'right')) * CF01_ANATOMY.jaw27Radians,
    );
    const jawAngle = Math.max(angleL, angleR);
    const jawTravel = constrainedJawDisplacement(jawAngle, this.chinAnchor);
    const transformJaw = jawTransform(jawAngle, this.chinAnchor);
    // Skin at the oral rim follows jawTravel. Seat the rigid dental arch in that
    // same contact frame; the chin's anterior glide otherwise advances the lower
    // incisors through the stationary-depth lip by almost 7 mm at AU26=1.
    const dentalArc = transformJaw(...this.dentalAnchor);
    const dentalSeat = this.dentalAnchor.map((v, k) => v + jawTravel[k]! - dentalArc[k]!);
    const oralOpening = Math.min(1.25, Math.max(angleL, angleR) / CF01_ANATOMY.jaw26Radians);
    for (const lining of this.oralLinings) {
      lining.position.y = -0.071 + this.mouthShift[1]! - 0.004 * oralOpening;
      lining.scale.y = 1 + 0.35 * oralOpening;
    }
    for (const surface of this.surfaces) {
      const {
        mesh,
        rest,
        region,
        geometry,
        scratch,
        targets,
        jawMask,
        muscleMasks,
        lipBand,
        neckMask,
        source,
        recess,
        neutralCorrection,
      } = surface;
      const position = geometry.getAttribute('position'),
        posed = scratch.getAttribute('position');
      const parting = surface.lipParting;
      const caps = surface.dynamics?.caps,
        capped: number[] = [];
      // Antagonists: the lip sphincter (AU18, AU22, AU23) and the radial corner pull (AU12, AU13, AU20) work against each
      // other; with both groups on, each is damped by half the weaker group's strength (both full: they average rather
      // than add, so the upper lip keeps its roll instead of stretching flat over the teeth).
      const strength = (pattern: RegExp) =>
        Object.entries(weights).reduce(
          (m, [name, w]) => (pattern.test(name) ? Math.max(m, Math.abs(w)) : m),
          0,
        );
      const sphincter = strength(SPHINCTER),
        radial = strength(RADIAL),
        damp = 1 - ANTAGONIST_DAMPING * Math.min(sphincter, radial);
      const active = targets
        .filter(([name]) => (weights[name] ?? 0) !== 0)
        .map(([name, attr]) => {
          const au = caps?.get(name);
          let cap = -1;
          if (au !== undefined) {
            cap = capped.indexOf(au);
            if (cap < 0) cap = capped.push(au) - 1;
          }
          const weight = weights[name]! * (SPHINCTER.test(name) || RADIAL.test(name) ? damp : 1);
          return {
            attr: flat(attr),
            weight,
            jaw: jawTarget(name),
            part: /^AU25_[BLR]$/.test(name),
            smile: /^AU(?:12|15|20)_[BLR]$/.test(name),
            cap,
          };
        });
      // Anatomical limit after all secondary coupling: each capped AU's summed motion is soft-saturated per vertex.
      const limits = capped.map((au) => AU_PEAK_IPD[au]! * HEAD_IPD),
        bucket = new Float64Array(capped.length * 3);
      const chinSlot = surface.dynamics?.chin.slot;
      const chinFollow = (surface.dynamics?.chin.follow ?? [])
        .filter(([name]) => (weights[name] ?? 0) !== 0)
        .map(([name, add]) => [weights[name]!, add] as const);
      // Mirror frame (head): rest and semantic coordinates averaged with the UV twin, so the procedural mouth terms
      // see both commissures at the same place relative to their own rest position (the base mesh is 2-3 mm off-mirror
      // there) and a symmetric input moves both sides alike.
      const R = flat(rest),
        S = surface.mirrorRegion ?? flat(region),
        F = surface.mirrorRest ?? R,
        absolute = source.morphTargetsRelative ? 0 : 1,
        partingArray = parting ? flat(parting) : null;
      const sideAU = (side: 'left' | 'right') => ({
        smile: au('AU12', side),
        depress: au('AU15', side),
        cheek: au('AU6', side),
        stretch: au('AU20', side),
      });
      const sides = { left: sideAU('left'), right: sideAU('right') },
        part25L = au('AU25', 'left'),
        part25R = au('AU25', 'right');
      for (let i = 0; i < rest.count; i++) {
        const rx = R[i * 3]!,
          ry = R[i * 3 + 1]!,
          rz = R[i * 3 + 2]!;
        const sx = S[i * 3]!,
          sy = S[i * 3 + 1]!,
          fx = F[i * 3]!,
          fy = F[i * 3 + 1]!,
          fz = F[i * 3 + 2]!;
        let lx = rx,
          ly = ry,
          lz = rz,
          jx = 0,
          jy = 0,
          jz = 0,
          px = 0,
          py = 0,
          pz = 0,
          single = 0;
        if (capped.length) bucket.fill(0);
        for (const { attr, weight: w, jaw, part, cap } of active) {
          const dx = (attr[i * 3]! - absolute * rx) * w;
          const dy = (attr[i * 3 + 1]! - absolute * ry) * w;
          const dz = (attr[i * 3 + 2]! - absolute * rz) * w;
          lx += dx;
          ly += dy;
          lz += dz;
          if (jaw) {
            jx += dx;
            jy += dy;
            jz += dz;
          }
          if (part) {
            px += dx;
            py += dy;
            pz += dz;
          }
          if (cap >= 0) {
            bucket[cap * 3]! += dx;
            bucket[cap * 3 + 1]! += dy;
            bucket[cap * 3 + 2]! += dz;
          }
          if (!jaw && !part) single = Math.max(single, dx * dx + dy * dy + dz * dz);
        }
        let x = lx,
          y = ly,
          z = lz;
        for (let k = 0; k < capped.length; k++) {
          const bx = bucket[k * 3]!,
            by = bucket[k * 3 + 1]!,
            bz = bucket[k * 3 + 2]!,
            m = Math.sqrt(bx * bx + by * by + bz * bz);
          if (m < 1e-9) continue;
          const s = softLimit(m, limits[k]!) / m - 1;
          x += bx * s;
          y += by * s;
          z += bz * s;
        }
        const budget = surface.budget[i]!;
        if (budget < Infinity) {
          const ex = x - rx,
            ey = y - ry,
            ez = z - rz,
            m = Math.sqrt(ex * ex + ey * ey + ez * ez);
          if (m > 1e-9) {
            const s = softLimit(m, budget) / m;
            x = rx + ex * s;
            y = ry + ey * s;
            z = rz + ez * s;
          }
        }
        // Regional ceiling on stacking: the muscle motion here (jaw and lip parting aside) may exceed the region's cap only
        // as far as the largest single AU does; beyond that it saturates (C1, at most a quarter more).
        const regional = surface.regionCap[i]!;
        if (regional < Infinity) {
          const mx = x - rx - jx - px,
            my = y - ry - jy - py,
            mz = z - rz - jz - pz,
            m = Math.sqrt(mx * mx + my * my + mz * mz);
          const limit = Math.max(regional, Math.sqrt(single));
          if (m > limit) {
            const s = (limit + 0.25 * limit * Math.tanh((m - limit) / (0.25 * limit))) / m - 1;
            x += mx * s;
            y += my * s;
            z += mz * s;
          }
        }
        if (mesh.name === 'Head' || mesh.name === 'GEO-Teeth') {
          // AU25 parts soft tissue only. The imported target also translated
          // the chin and flared the upper rim; remove that contribution first.
          x -= px;
          y -= py;
          z -= pz;
          const angle = jawAngle;
          const opening = angle / CF01_ANATOMY.jaw27Radians;
          if (angle !== 0) {
            const neutralZ = fz + neutralCorrection[i]!;
            const transformed = transformJaw(fx, fy, neutralZ);
            const lip = lipBand[i]!;
            const dy = (transformed[1] - fy) * (1 - lip) + jawTravel[1] * lip;
            const dz = (transformed[2] - neutralZ) * (1 - lip) + jawTravel[2] * lip;
            x -= jx;
            y += -jy + dy * jawMask[i]!;
            z += -jz + dz * jawMask[i]! * (1 - neckMask[i]!);
            if (mesh.name === 'GEO-Teeth') {
              y += dentalSeat[1]! * jawMask[i]!;
              z += dentalSeat[2]! * jawMask[i]!;
            }
          }
          if (mesh.name === 'Head') {
            const sign = sx >= 0 ? 1 : -1,
              { smile, depress, cheek, stretch } = sx >= 0 ? sides.left : sides.right;
            const partingY = partingArray ? partingArray[i * 3 + 1]! - absolute * ry : 0;
            const owner = lowerLipOwner(sx, sy, partingY);
            const partingIntensity =
              part25L * muscleMasks[i * 8 + 7]! + part25R * (1 - muscleMasks[i * 8 + 7]!);
            // Jaw closed: the lens of lipPartWeight. As the jaw drops (to AU26) the lips part across the whole width.
            const jawShare = Math.min(1, angle / CF01_ANATOMY.jaw26Radians),
              partShare = lipPartWeight(sx, owner) * (1 - jawShare) + jawMask[i]! * jawShare;
            y -= 0.003 * partingIntensity * partShare * lipBand[i]!;
            const k = i * 8,
              corner = muscleMasks[k]!;
            // Corners that widen (AU12/15/20) wrap back around the dental arch instead of sliding straight out.
            if ((smile > 0 || depress > 0 || stretch > 0) && corner > 1e-7) {
              const radius2 = fx * fx + (fz - CF01_ANATOMY.dentalCenterZ) ** 2,
                posedX = x - rx + fx;
              const dentalZ =
                CF01_ANATOMY.dentalCenterZ +
                Math.sqrt(Math.max(0.000025, radius2 - posedX * posedX));
              const wrap = Math.max(-0.005, Math.min(0, dentalZ - fz));
              // Replace the mouth's linear smile depth component with the dental arc;
              // retain depth produced by other AUs and the anatomical jaw.
              let originalDepth = 0;
              for (const { attr, weight, smile: isSmile } of active)
                if (isSmile) originalDepth += (attr[i * 3 + 2]! - absolute * rz) * weight;
              z += corner * (wrap - originalDepth);
              const knot = muscleMasks[k + 1]!;
              z += CF01_ANATOMY.modiolusBulge * smile * knot;
            }
            if (opening > 0) {
              x -=
                fx *
                CF01_ANATOMY.jawCornerContraction *
                Math.min(1, angle / CF01_ANATOMY.jaw26Radians) *
                corner *
                lipBand[i]! *
                (1 - recess[i]!);
              z -= 0.0008 * opening * muscleMasks[k + 6]!;
            }
            if (opening > 0) {
              // r84: a dropped jaw draws the lips taut off the teeth. The lower lip's rim slides down its own teeth
              // (2 mm at the centre at AU27, feathered over the lip's 20 mm, none at the corners), so the lower crowns
              // show; the upper lip's rim rises 1 mm off the upper teeth. It fades out under a full smile, which
              // already bares them. (2.2 and 1.8 mm over half those heights left 60 more short skin edges in the open
              // smile, on the lower lip and where the upper lip met the held alar base.)
              const span = 1 - (Math.abs(sx) / CF01_ANATOMY.mouthHalfWidth) ** 2;
              if (span > 0) {
                const taut =
                  opening *
                  (1 - smile) *
                  lipBand[i]! *
                  (1 - recess[i]!) *
                  (1 - smoothRange(0.01, 0.021, Math.abs(sx)));
                y +=
                  owner > 0
                    ? -0.002 * taut * span * smoothRange(-0.09, -0.07, sy)
                    : 0.001 * taut * Math.sqrt(span) * (1 - smoothRange(-0.066, -0.05, sy));
              }
            }
            if (opening > 0 || partingIntensity > 0) {
              // Jaw closed: the mucosal recess keeps to the lens of the parting (it opened a slit corner to corner).
              const jawIntensity = Math.max(
                partingIntensity * 0.4 * (lipPartWeight(sx, 1) / 0.75) * (1 - jawShare) +
                  partingIntensity * 0.4 * jawShare,
                Math.min(1, angle / CF01_ANATOMY.jaw26Radians),
              );
              // Only recess the posterior cavity. Pulling the inner lip wall
              // backwards sends it through the incisors/gingiva it must enclose.
              const posterior = 1 - smoothRange(-0.018, 0.008, S[i * 3 + 2]!);
              z -= 0.008 * jawIntensity * recess[i]! * posterior;
            }
            // Narrow trough plus tangential convergence beside a broad cheek bulge.
            // The displacement has zero support at neutral; do not carve static wrinkles.
            const distance = muscleMasks[k + 3]!;
            const compression = Math.max(smile, cheek * 0.55);
            const pinch = muscleMasks[k + 2]! * compression;
            z -= CF01_ANATOMY.creaseDepth * pinch;
            x -= sign * distance * 0.18 * pinch;
            z += 0.00045 * cheek * muscleMasks[k + 4]!;
            const eyeCrease = muscleMasks[k + 5]! * cheek;
            z -= 0.00025 * eyeCrease;
          }
        }
        z += neutralCorrection[i]!;
        x += surface.lipCorrection[i * 3]!;
        y += surface.lipCorrection[i * 3 + 1]!;
        z += surface.lipCorrection[i * 3 + 2]!;
        y += surface.dentalCorrectionY[i]!;
        if (mesh.name === 'Head') {
          // Blendshapes describe soft tissue, not independent bone motions.
          // Project the mandibular core back to its one rigid transform after
          // all muscles, preserving volume even during composite expressions.
          const core = surface.core[i]!;
          if (core > 0) {
            // The rigid core starts from the corrected neutral (lip and face fairing included): without the lip
            // correction it threw the chin fairing away wherever the core weight was 1, and the two knobs came back.
            const lc = surface.lipCorrection;
            const bone = transformJaw(
              rx + lc[i * 3]!,
              ry + lc[i * 3 + 1]!,
              rz + neutralCorrection[i]! + lc[i * 3 + 2]!,
            );
            x = x * (1 - core) + bone[0] * core;
            y = y * (1 - core) + bone[1] * core;
            z = z * (1 - core) + bone[2] * core;
            const k = chinSlot ? chinSlot[i]! : -1;
            if (k >= 0 && chinFollow.length) {
              // The slide is tangent at rest; carry it with the bone so it stays on the (rotated) chin surface.
              let fx = 0,
                fy = 0,
                fz = 0;
              for (const [w, add] of chinFollow) {
                fx += w * add[k * 3]!;
                fy += w * add[k * 3 + 1]!;
                fz += w * add[k * 3 + 2]!;
              }
              const slid = transformJaw(
                rx + lc[i * 3]! + fx,
                ry + lc[i * 3 + 1]! + fy,
                rz + neutralCorrection[i]! + lc[i * 3 + 2]! + fz,
              );
              x += core * (slid[0] - bone[0]);
              y += core * (slid[1] - bone[1]);
              z += core * (slid[2] - bone[2]);
            }
          }
        }
        if (hasSupplement && (mesh.name === 'Head' || mesh.name === 'GEO-Teeth')) {
          const partY = partingArray ? partingArray[i * 3 + 1]! - absolute * ry : 0;
          const extra = supplementalVertex(
            supplement,
            mesh.name,
            sx,
            sy,
            S[i * 3 + 2]!,
            jawMask[i]!,
            lipBand[i]!,
            lowerLipOwner(sx, sy, partY),
            surface.tongue[i]!,
          );
          x += extra[0];
          y += extra[1];
          z += extra[2];
        }
        if (surface.follow && this.headRefinement) {
          // Lashes, eye shell and brows keep their authored motion plus the skin's refinement under them.
          const { ids, weights } = surface.follow,
            h = this.headRefinement;
          for (let k = i * 4; k < i * 4 + 4; k++) {
            const j = ids[k]!,
              w = weights[k]!;
            x += w * h[j * 3]!;
            y += w * h[j * 3 + 1]!;
            z += w * h[j * 3 + 2]!;
          }
        }
        posed.setXYZ(i, x, y, z);
        position.setXYZ(i, rx + x - lx, ry + y - ly, rz + z - lz);
      }
      if (mesh.name === 'Head' && (angleL > 0 || angleR > 0))
        this.smoothNeckJunction(
          surface,
          Math.min(1, Math.max(angleL, angleR) / CF01_ANATOMY.jaw26Radians),
        );
      if (mesh.name === 'Head' && jawAngle > 0) {
        // Project the submental displacement onto its inward tangent half-space.
        // Applied after smoothing, so the neck pass cannot reintroduce a balloon.
        for (let i = 0; i < rest.count; i++) {
          if (
            region.getY(i) > -0.115 ||
            region.getY(i) < -0.18 ||
            region.getZ(i) > 0.005 ||
            region.getZ(i) < -0.06
          )
            continue;
          const n = surface.restNormals,
            nx = n.getX(i),
            ny = n.getY(i),
            nz = n.getZ(i);
          const dot =
            (posed.getX(i) - rest.getX(i)) * nx +
            (posed.getY(i) - rest.getY(i)) * ny +
            (posed.getZ(i) - rest.getZ(i) - neutralCorrection[i]!) * nz;
          if (dot <= 0) continue;
          posed.setXYZ(
            i,
            posed.getX(i) - dot * nx,
            posed.getY(i) - dot * ny,
            posed.getZ(i) - dot * nz,
          );
          position.setXYZ(
            i,
            position.getX(i) - dot * nx,
            position.getY(i) - dot * ny,
            position.getZ(i) - dot * nz,
          );
        }
      }
      if (surface.dynamics) {
        this.applyDynamics(surface, weights, jawAngle, au('AU12', 'left'), au('AU12', 'right'));
        for (const { eye, side, rest, position, centre, ratio } of this.globes) {
          // Closure beyond the resting lid height: the open eye keeps its own size.
          const lid =
            RESTING_LID_CLOSURE * (1 - Math.min(1, au('AU5', side === 'L' ? 'left' : 'right')));
          const closing = Math.max(
            0,
            (surface.dynamics.closures
              .filter((name) => name.endsWith(`_${side}`) || name.endsWith('_B'))
              .reduce((m, name) => Math.max(m, Math.min(1, Math.abs(weights[name] ?? 0))), 0) -
              lid) /
              (1 - lid),
          );
          const scale = 1 - (1 - ratio) * closing;
          eye.scale.copy(rest).multiplyScalar(scale);
          eye.position.copy(position).addScaledVector(centre, 1 - scale);
        }
      }
      const normal = neutralSurfaceNormals(
        scratch,
        scratch.getAttribute('normal') as Float32BufferAttribute | undefined,
      );
      scratch.setAttribute('normal', normal);
      if (!geometry.getAttribute('normal')) geometry.setAttribute('normal', normal.clone());
      else (geometry.getAttribute('normal') as BufferAttribute).copyArray(normal.array);
      position.needsUpdate = true;
      geometry.getAttribute('normal').needsUpdate = true;
    }
    this.lastMilliseconds = performance.now() - started;
  }

  /** Head, after the anatomical and neck passes: soft-pinned delta mush over the dynamic displacement (with pinned
   * lip rims and closing lids), eyelid skin slides on its own globe at its rest radius (plus that globe's size
   * lift), the baked jaw correctives are added, then a short inversion guard relaxes any visible triangle that would
   * still flip or collapse. Records the refinement (final dynamic displacement minus the authored linear one) for the
   * follower meshes. */
  private applyDynamics(
    surface: Surface,
    weights: Readonly<Record<string, number>>,
    jawAngle: number,
    smileL: number,
    smileR: number,
  ): void {
    const {
      rest,
      scratch,
      geometry,
      dynamics,
      neutralCorrection,
      lipCorrection,
      dentalCorrectionY,
    } = surface;
    if (!dynamics) return;
    const posed = scratch.getAttribute('position'),
      position = geometry.getAttribute('position'),
      n = rest.count,
      { graph } = dynamics;
    const disp = new Float32Array(n * 3),
      P = flat(posed),
      R = flat(rest);
    for (let i = 0; i < n; i++) {
      disp[i * 3] = P[i * 3]! - R[i * 3]! - lipCorrection[i * 3]!;
      disp[i * 3 + 1] =
        P[i * 3 + 1]! - R[i * 3 + 1]! - lipCorrection[i * 3 + 1]! - dentalCorrectionY[i]!;
      disp[i * 3 + 2] =
        P[i * 3 + 2]! - R[i * 3 + 2]! - neutralCorrection[i]! - lipCorrection[i * 3 + 2]!;
    }
    const field = weldField(graph, disp);
    // The closing lid sheet is a rigid rotation: while a closure is active the mush leaves it alone.
    const closing = dynamics.closures.reduce(
      (m, name) => Math.max(m, Math.abs(weights[name] ?? 0)),
      0,
    );
    deltaMush(
      graph,
      field,
      closing
        ? Float32Array.from(dynamics.pin, (p, c) => Math.max(p, closing * dynamics.sheet[c]!))
        : dynamics.pin,
      2,
    );
    liftDents(graph, field, dynamics.contour);
    const lids = dynamics.lids;
    if (lids)
      for (let k = 0; k < lids.ids.length; k++) {
        const i = lids.ids[k]!,
          c = graph.canon[i]!;
        if (
          Math.abs(field[c * 3]!) + Math.abs(field[c * 3 + 1]!) + Math.abs(field[c * 3 + 2]!) <
          1e-9
        )
          continue;
        const cx = lids.center[k * 3]!,
          cy = lids.center[k * 3 + 1]!,
          cz = lids.center[k * 3 + 2]!;
        const px = rest.getX(i) + field[c * 3]! - cx,
          py = rest.getY(i) + field[c * 3 + 1]! - cy,
          pz = rest.getZ(i) + field[c * 3 + 2]! - cz;
        // Sunken skin is pushed out in full; skin raised off the sphere (the cheek raiser bunching the lower lid forward)
        // is pulled back only by LID_PULL_IN, so it keeps some fullness and its canthal skin is not folded into short edges.
        const r = Math.hypot(px, py, pz),
          s =
            (lids.radius[k]! / Math.max(r, 1e-9) - 1) *
            (r < lids.radius[k]! ? 1 : LID_PULL_IN) *
            lids.weight[k]!;
        field[c * 3]! += px * s;
        field[c * 3 + 1]! += py * s;
        field[c * 3 + 2]! += pz * s;
      }
    // Lateral chin border: stacked mouth AUs must not fold the chin corners into a ridge; the moving surface there is
    // faired in posed space (nothing changes at rest).
    fairMoving(
      graph,
      dynamics.guard.base,
      field,
      dynamics.chinBorder.ids,
      dynamics.chinBorder.weight,
      CHIN_BORDER_FAIRING,
    );
    // Baked jaw correctives, linear in the jaw angle (0 -> AU26 -> AU27); the smile part scaled per side by AU12.
    const fix = dynamics.jawFix,
      a26 = CF01_ANATOMY.jaw26Radians,
      a27 = CF01_ANATOMY.jaw27Radians;
    if (fix && jawAngle > 0) {
      const t = jawAngle <= a26 ? jawAngle / a26 : (jawAngle - a26) / (a27 - a26),
        first = jawAngle <= a26;
      const lo = first ? null : fix.at26,
        hi = first ? fix.at26 : fix.at27,
        slo = first ? null : fix.smile26,
        shi = first ? fix.smile26 : fix.smile27;
      for (let c = 0; c < graph.count; c++) {
        const smile = dynamics.leftSide[c] ? smileL : smileR;
        for (let k = c * 3; k < c * 3 + 3; k++)
          field[k]! +=
            (lo ? lo[k]! : 0) * (1 - t) +
            hi[k]! * t +
            smile * ((slo ? slo[k]! : 0) * (1 - t) + shi[k]! * t);
      }
    }
    // Inversion guard (visible skin, dirty region, an 8-iteration budget; the full budget while baking) on mirrored
    // patches; its repair is then averaged with the mirror image (the mouth interior is not quite mirror-meshed) and
    // what that touched is rechecked.
    const before = Float64Array.from(field),
      mirror = dynamics.guard.mirror,
      residual: number[] = [];
    preventInversion(
      dynamics.guard,
      graph,
      field,
      this.baking ? 60 : 8,
      this.baking ? 3 : 1,
      residual,
    );
    const touched: number[] = [];
    for (const t of residual)
      for (let j = 0; j < 3; j++) touched.push(dynamics.guard.tris[t * 3 + j]!);
    if (mirror)
      for (let c = 0; c < graph.count; c++) {
        const m = mirror[c]!;
        if (m < 0 || m < c) continue;
        let changed = false;
        for (let k = 0; k < 3; k++) {
          const flip = k === 0 ? -1 : 1,
            a = field[c * 3 + k]! - before[c * 3 + k]!,
            b = field[m * 3 + k]! - before[m * 3 + k]!;
          if (a === 0 && b === 0) continue;
          field[c * 3 + k] = before[c * 3 + k]! + 0.5 * (a + flip * b);
          field[m * 3 + k] = before[m * 3 + k]! + 0.5 * (b + flip * a);
          changed = true;
        }
        if (changed) touched.push(c, m);
      }
    this.invertedTriangles = inversionsAround(dynamics.guard, field, touched);
    if (this.baking) for (let k = 0; k < field.length; k++) this.baking[k] = field[k]! - before[k]!;
    // UV-split duplicates take the one welded value, so no seam can open or fold.
    for (let i = 0; i < n; i++) {
      const c = graph.canon[i]!,
        dx = field[c * 3]! - disp[i * 3]!,
        dy = field[c * 3 + 1]! - disp[i * 3 + 1]!,
        dz = field[c * 3 + 2]! - disp[i * 3 + 2]!;
      if (dx === 0 && dy === 0 && dz === 0) continue;
      posed.setXYZ(i, posed.getX(i) + dx, posed.getY(i) + dy, posed.getZ(i) + dz);
      position.setXYZ(i, position.getX(i) + dx, position.getY(i) + dy, position.getZ(i) + dz);
      disp[i * 3]! += dx;
      disp[i * 3 + 1]! += dy;
      disp[i * 3 + 2]! += dz;
    }
    // Authored (unrefined) linear displacement, for what the followers' own morphs already carry.
    const refinement = disp;
    const absolute = surface.source.morphTargetsRelative ? 0 : 1;
    for (const [name, attr] of dynamics.original) {
      const w = weights[name] ?? 0;
      if (!w) continue;
      const A = flat(attr);
      for (let k = 0; k < n * 3; k++) refinement[k]! -= w * (A[k]! - absolute * R[k]!);
    }
    this.headRefinement = refinement;
  }

  private smoothNeckJunction(surface: Surface, opening: number): void {
    const { scratch, geometry, rest, source, neckIds, neighbors, neckMask, smoothingBuffer } =
      surface;
    const posed = scratch.getAttribute('position') as BufferAttribute;
    const base = geometry.getAttribute('position');
    const normal = source.getAttribute('normal');
    if (!normal) return;
    // Smooth the displacement tangentially, rather than shrinking the neutral
    // neck or the rigid chin. Two bounded Jacobi passes cannot accumulate drift.
    for (let pass = 0; pass < 2; pass++) {
      smoothingBuffer.set(posed.array);
      for (const i of neckIds) {
        const adjacent = neighbors[i]!;
        if (!adjacent.length) continue;
        let dx = 0,
          dy = 0,
          dz = 0;
        for (const j of adjacent) {
          dx += smoothingBuffer[j * 3]! - rest.getX(j);
          dy += smoothingBuffer[j * 3 + 1]! - rest.getY(j);
          dz += smoothingBuffer[j * 3 + 2]! - rest.getZ(j);
        }
        dx = dx / adjacent.length - (smoothingBuffer[i * 3]! - rest.getX(i));
        dy = dy / adjacent.length - (smoothingBuffer[i * 3 + 1]! - rest.getY(i));
        dz = dz / adjacent.length - (smoothingBuffer[i * 3 + 2]! - rest.getZ(i));
        const nx = normal.getX(i),
          ny = normal.getY(i),
          nz = normal.getZ(i);
        const dot = dx * nx + dy * ny + dz * nz;
        dx -= nx * dot;
        dy -= ny * dot;
        dz -= nz * dot;
        const soft = 1 - surface.core[i]!;
        const strength =
          soft *
          0.35 *
          opening *
          neckMask[i]! *
          Math.min(1, 0.0004 / Math.max(Math.hypot(dx, dy, dz), 1e-12));
        dx *= strength;
        dy *= strength;
        dz *= strength;
        posed.setXYZ(i, posed.getX(i) + dx, posed.getY(i) + dy, posed.getZ(i) + dz);
        base.setXYZ(i, base.getX(i) + dx, base.getY(i) + dy, base.getZ(i) + dz);
      }
    }
    for (const i of neckIds) {
      const floor = rest.getZ(i) - 0.0003 * (1 - neckMask[i]!);
      const correction = (1 - surface.core[i]!) * Math.max(0, floor - posed.getZ(i));
      if (correction > 0) {
        posed.setZ(i, posed.getZ(i) + correction);
        base.setZ(i, base.getZ(i) + correction);
      }
    }
  }

  getDiagnostics(): {
    surfaces: number;
    lastMilliseconds: number;
    upperIncisorEdgeY: number;
    upperLipEdgeVertex: number;
    chinAnchor: readonly [number, number, number];
    auRefinement?: RefineReport | null;
    invertedTriangles?: number;
  } {
    return {
      surfaces: this.surfaces.length,
      lastMilliseconds: this.lastMilliseconds,
      upperIncisorEdgeY: this.upperIncisorEdgeY,
      upperLipEdgeVertex: this.upperLipEdgeVertex,
      chinAnchor: this.chinAnchor,
      auRefinement: this.refineReport,
      invertedTriangles: this.invertedTriangles,
    };
  }
  dispose(): void {
    for (const { eye, rest, position } of this.globes) {
      eye.scale.copy(rest);
      eye.position.copy(position);
    }
    this.globes = [];
    for (const lining of this.oralLinings) {
      lining.removeFromParent();
      lining.geometry.dispose();
      lining.material.dispose();
    }
    this.oralLinings = [];
    for (const surface of this.surfaces) {
      if (surface.mesh.geometry === surface.geometry) surface.mesh.geometry = surface.source;
      surface.mesh.frustumCulled = surface.frustumCulled;
      surface.geometry.dispose();
      surface.scratch.dispose();
    }
    this.surfaces = [];
  }
}
