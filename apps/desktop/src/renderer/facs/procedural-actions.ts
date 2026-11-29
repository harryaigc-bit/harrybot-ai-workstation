/** Supplemental authoring drivers. Metres, head-local +X subject-left, +Y up, +Z forward.
 * Coefficients are editable rig calibration; descriptors are not added to the canonical muscle inventory.
 */
import { Euler, Quaternion, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import type { AUSides } from './facial-response';
import { smoothRange } from './facial-response';

type Actions = Readonly<Record<string, AUSides>>;
const strength = (a: Actions, id: string) => Math.max(a[id]?.left ?? 0, a[id]?.right ?? 0);
const gauss = (x: number, c: number, r: number) => Math.exp(-0.5 * ((x - c) / r) ** 2);

/** Compose descriptor prerequisites only when that AU was not explicitly authored, including an explicit zero. */
export function supplementalResponse(
  a: Record<string, AUSides>,
  explicit: ReadonlySet<string>,
): void {
  const add = (source: string, target: string, gain: number) => {
    if (explicit.has(target)) return;
    const s = a[source];
    if (!s) return;
    const t = (a[target] ??= { left: 0, right: 0 });
    t.left = Math.max(t.left, s.left * gain);
    t.right = Math.max(t.right, s.right * gain);
  };
  add('AU8', 'AU24', 0.65);
  add('AU8', 'AU25', 0.5);
  add('AU19', 'AU26', 0.65);
  add('AU19', 'AU25', 0.7);
  add('AU37', 'AU26', 0.45);
  add('AU37', 'AU25', 0.5);
  add('AU33', 'AU22', 0.6);
  add('AU33', 'AU25', 0.4);
  add('AU32', 'AU25', 0.25);
  add('AU41', 'AU43', 0.45);
  add('AU42', 'AU43', 0.7);
  add('AU44', 'AU43', 0.55);
  add('AU44', 'AU7', 0.75);
}

export interface SupplementalPose {
  jawX: number;
  jawZ: number;
  tongueOut: number;
  tongueUp: number;
  tongueSide: number;
  biteLeft: number;
  biteRight: number;
  puffLeft: number;
  puffRight: number;
  bulgeLeft: number;
  bulgeRight: number;
}
export function supplementalPose(a: Actions): SupplementalPose {
  const jaw = a['AU30'];
  // A directional descriptor moves one mandible, never two independently shearing halves.
  const jawX = jaw ? 0.005 * (jaw.left === jaw.right ? jaw.left : jaw.left - jaw.right) : 0;
  const bulgeLeft = a['AU36']?.left ?? 0,
    bulgeRight = a['AU36']?.right ?? 0;
  const puff = (side: 'left' | 'right') =>
    0.005 * (a['AU34']?.[side] ?? 0) +
    0.003 * (a['AU33']?.[side] ?? 0) -
    0.004 * (a['AU35']?.[side] ?? 0);
  return {
    jawX,
    jawZ: 0.006 * strength(a, 'AU29'),
    tongueOut: 0.022 * strength(a, 'AU19') + 0.018 * strength(a, 'AU37'),
    tongueUp: 0.008 * strength(a, 'AU37'),
    tongueSide: 0.008 * ((a['AU36']?.left ?? 0) - (a['AU36']?.right ?? 0)),
    biteLeft: a['AU32']?.left ?? 0,
    biteRight: a['AU32']?.right ?? 0,
    puffLeft: puff('left'),
    puffRight: puff('right'),
    bulgeLeft: bulgeLeft >= bulgeRight ? 0.005 * bulgeLeft : 0,
    bulgeRight: bulgeRight > bulgeLeft ? 0.005 * bulgeRight : 0,
  };
}
export function supplementalVertex(
  pose: SupplementalPose,
  mesh: string,
  x: number,
  y: number,
  z: number,
  jaw: number,
  lip: number,
  lower: number,
  tongue: number,
): readonly [number, number, number] {
  // Translating a closed mandible carries the contacting lip envelope with it.
  // Reusing the opening mask sheared the upper/lower commissure by up to 6 mm.
  // Dentition remains rigid and only the mandibular arch follows translation.
  const translationWeight = mesh === 'Head' ? jaw * (1 - lip) + lip : jaw;
  let dx = pose.jawX * translationWeight,
    dy = 0,
    dz = pose.jawZ * translationWeight;
  if (mesh === 'GEO-Teeth') {
    const tip = smoothRange(-0.035, 0.005, z) * tongue;
    dx += pose.tongueSide * tip;
    dy += pose.tongueUp * tip;
    dz += Math.min(0.028, pose.tongueOut) * tip;
  } else if (mesh === 'Head') {
    const side = smoothRange(-0.008, 0.008, x);
    const puff = pose.puffRight * (1 - side) + pose.puffLeft * side;
    const cheek =
      gauss(Math.abs(x), 0.036, 0.014) * gauss(y, -0.047, 0.022) * smoothRange(-0.015, 0.012, z);
    dz += puff * cheek;
    dx += Math.sign(x) * puff * cheek * 0.45;
    const bulge = pose.bulgeRight * (1 - side) + pose.bulgeLeft * side;
    dz +=
      bulge *
      gauss(Math.abs(x), 0.038, 0.009) *
      gauss(y, -0.055, 0.012) *
      smoothRange(-0.01, 0.012, z);
    const bite =
      (pose.biteRight * (1 - side) + pose.biteLeft * side) *
      lip *
      lower *
      (1 - smoothRange(0.015, 0.027, Math.abs(x)));
    dy += 0.002 * bite;
    dz -= 0.003 * bite;
  }
  return [dx, dy, dz];
}

/** Pivot at the upper neck. This rigid transform is also used for hair, dentition and eye pivots. */
export function supplementalHeadPose(a: Actions): { rotation: Quaternion; translation: Vector3 } {
  const v = (id: string) => strength(a, id),
    r = Math.PI / 180;
  const rotation = new Quaternion().setFromEuler(
    new Euler(
      18 * r * (v('AU54') - v('AU53')),
      25 * r * (v('AU51') - v('AU52')),
      15 * r * (v('AU56') - v('AU55')),
    ),
  );
  const pivot = new Vector3(0, -0.14, -0.025);
  const translation = pivot.clone().sub(pivot.clone().applyQuaternion(rotation));
  translation.z += 0.018 * (v('AU57') - v('AU58'));
  return { rotation, translation };
}
export function supplementalEyePose(a: Actions, side: 'left' | 'right'): Quaternion {
  const v = (id: string) => a[id]?.[side] ?? 0,
    r = Math.PI / 180;
  const divergence = (side === 'left' ? 1 : -1) * 18 * r * (v('AU65') - v('AU66'));
  return new Quaternion().setFromEuler(
    new Euler(18 * r * (v('AU64') - v('AU63')), 25 * r * (v('AU61') - v('AU62')) + divergence, 0),
  );
}

/** The shipped oral mesh has disconnected arches, tongue and lining. Identify the tongue by
 * connected topology and its rest-space bounds, never by a lip/teeth overlap threshold per vertex. */
export function tongueVertices(geometry: BufferGeometry): Float32Array {
  const p = geometry.hasAttribute('_facs_semantic')
    ? geometry.getAttribute('_facs_semantic')
    : geometry.getAttribute('position');
  const parent = Int32Array.from({ length: p.count }, (_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const index = geometry.index;
  for (let k = 0; k < (index?.count ?? p.count); k += 3) {
    const a = index ? index.getX(k) : k;
    for (let j = 1; j < 3; j++) parent[root(index ? index.getX(k + j) : k + j)] = root(a);
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < p.count; i++) {
    const r = root(i);
    const ids = groups.get(r) ?? [];
    ids.push(i);
    groups.set(r, ids);
  }
  const mask = new Float32Array(p.count);
  for (const ids of groups.values()) {
    if (ids.length < 450 || ids.length > 650) continue;
    const meanY = ids.reduce((v, i) => v + p.getY(i), 0) / ids.length;
    const minZ = Math.min(...ids.map((i) => p.getZ(i))),
      maxZ = Math.max(...ids.map((i) => p.getZ(i)));
    // The tongue includes its deep root. The smaller, shallower 330-vertex
    // component is the mandibular gingiva, not the tongue (isolated render audit).
    if (meanY < -0.065 && minZ < -0.045 && maxZ > 0.008) for (const i of ids) mask[i] = 1;
  }
  return mask;
}
