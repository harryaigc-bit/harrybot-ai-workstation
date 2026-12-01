import type { BufferGeometry, BufferAttribute, InterleavedBufferAttribute } from 'three';
import { smoothRange } from './facial-response';

/** Load-time Jacobi Laplacian on the outer vermilion/skin transition. The
 * contact rims and oral walls are fixed; no proximity edges cross the mouth.
 * UV duplicates share a welded adjacency, but source topology/morphs are intact. */
export function neutralLipCorrection(
  source: BufferGeometry,
  part?: BufferAttribute | InterleavedBufferAttribute,
): Float32Array {
  const p = source.getAttribute('position'),
    count = p.count,
    index = source.index;
  // Region weights use canonical rest coordinates (_FACS_SEMANTIC on a refitted head); smoothing moves the actual surface.
  const region = source.getAttribute('_facs_semantic') ?? p;
  const canonical = new Uint32Array(count),
    locations = new Map<string, number>();
  const neighbors = Array.from({ length: count }, () => new Set<number>());
  const edges = new Map<string, { a: number; b: number; count: number }>();
  const weight = new Float32Array(count),
    delta = new Float32Array(count * 3);
  let current = new Float64Array(count * 3),
    next = new Float64Array(count * 3);
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(p.getX(i) * 1e7)},${Math.round(p.getY(i) * 1e7)},${Math.round(p.getZ(i) * 1e7)}`;
    const first = locations.get(key) ?? i;
    locations.set(key, first);
    canonical[i] = first;
    current.set([p.getX(i), p.getY(i), p.getZ(i)], i * 3);
    const x = region.getX(i),
      y = region.getY(i),
      z = region.getZ(i),
      ax = Math.abs(x);
    const lowerBorder = -0.079 + 0.013 * Math.min(1, (ax / 0.023) ** 2);
    const lower =
      (1 - smoothRange(0.002, 0.007, Math.abs(y - lowerBorder))) *
      (1 - smoothRange(-0.074, -0.071, y)) *
      (1 - smoothRange(0.019, 0.028, ax));
    const corner =
      smoothRange(0.016, 0.023, ax) *
      (1 - smoothRange(0.024, 0.032, ax)) *
      (1 - smoothRange(0.002, 0.008, Math.abs(y + 0.068)));
    const upperBorder = -0.058 - 0.009 * Math.min(1, (ax / 0.023) ** 2);
    const upper =
      (1 - smoothRange(0.002, 0.006, Math.abs(y - upperBorder))) *
      (1 - smoothRange(0.02, 0.029, ax)) *
      smoothRange(0.02, 0.026, z);
    // Commissure folds sit deeper (12-15 mm) than the vermilion border; gate the corner term shallower.
    weight[i] = Math.max(
      Math.max(lower, upper) * smoothRange(0.01, 0.019, z),
      corner * smoothRange(0.008, 0.013, z),
    );
  }
  for (let k = 0; k < (index?.count ?? count); k += 3)
    for (let j = 0; j < 3; j++) {
      const a = canonical[index ? index.getX(k + j) : k + j]!,
        b = canonical[index ? index.getX(k + ((j + 1) % 3)) : k + ((j + 1) % 3)]!;
      if (a !== b) {
        neighbors[a]!.add(b);
        neighbors[b]!.add(a);
      }
      const key = `${Math.min(a, b)},${Math.max(a, b)}`,
        edge = edges.get(key);
      if (edge) edge.count++;
      else edges.set(key, { a, b, count: 1 });
    }
  for (const { a, b, count: uses } of edges.values()) {
    const da = part ? part.getY(a) - (source.morphTargetsRelative ? 0 : p.getY(a)) : 0;
    const db = part ? part.getY(b) - (source.morphTargetsRelative ? 0 : p.getY(b)) : 0;
    if (uses === 1 || da * db < 0) {
      weight[a] = 0;
      weight[b] = 0;
    }
  }
  for (let pass = 0; pass < 48; pass++) {
    next.set(current);
    for (let i = 0; i < count; i++) {
      if (!weight[i] || canonical[i] !== i || !neighbors[i]!.size) continue;
      const mean = [0, 0, 0];
      for (const j of neighbors[i]!)
        for (let axis = 0; axis < 3; axis++) mean[axis]! += current[j * 3 + axis]!;
      for (let axis = 0; axis < 3; axis++)
        next[i * 3 + axis]! +=
          0.45 * weight[i]! * (mean[axis]! / neighbors[i]!.size - current[i * 3 + axis]!);
    }
    for (let i = 0; i < count; i++)
      if (canonical[i] !== i)
        for (let axis = 0; axis < 3; axis++) next[i * 3 + axis] = next[canonical[i]! * 3 + axis]!;
    [current, next] = [next, current];
  }
  // A pinned commissure can make a neighbouring tiny triangle turn inside out.
  // Backtrack only those proposed moves; already folded source faces remain
  // free to unfold. This is a geometric guard, not a normal-only cover-up.
  for (let pass = 0; pass < 12; pass++) {
    let changed = false;
    for (let k = 0; k < (index?.count ?? count); k += 3) {
      const ids = [0, 1, 2].map((j) => canonical[index ? index.getX(k + j) : k + j]!);
      const [a, b, c] = ids as [number, number, number];
      if (!weight[a] && !weight[b] && !weight[c]) continue;
      const restArea =
        (p.getX(b) - p.getX(a)) * (p.getY(c) - p.getY(a)) -
        (p.getY(b) - p.getY(a)) * (p.getX(c) - p.getX(a));
      if (restArea <= 1e-13) continue;
      const area =
        (current[b * 3]! - current[a * 3]!) * (current[c * 3 + 1]! - current[a * 3 + 1]!) -
        (current[b * 3 + 1]! - current[a * 3 + 1]!) * (current[c * 3]! - current[a * 3]!);
      if (area > 1e-13) continue;
      changed = true;
      for (const i of ids)
        for (let axis = 0; axis < 3; axis++)
          current[i * 3 + axis] = 0.5 * (current[i * 3 + axis]! + p.getComponent(i, axis));
    }
    if (!changed) break;
  }
  for (let i = 0; i < count; i++)
    if (canonical[i] !== i)
      for (let axis = 0; axis < 3; axis++)
        current[i * 3 + axis] = current[canonical[i]! * 3 + axis]!;
  for (let i = 0; i < count; i++)
    for (let axis = 0; axis < 3; axis++)
      delta[i * 3 + axis] = current[i * 3 + axis]! - p.getComponent(i, axis);
  return delta;
}

/** CF01 rest-space envelope. Both colour and optical properties feather over
 * five millimetres; the attribute follows deformation rather than sliding. */
export function lipTintWeight(x: number, y: number, z: number): number {
  const ax = Math.abs(x),
    t = Math.min(1, ax / 0.023),
    axMm = ax * 1000;
  // Lower border: a round U (cubic toward the corners), as the reference's full lower lip; a parabola read as a V.
  // Upper border (_FACS_SEMANTIC space, ~4.15 mm below rest POSITION): aligned to the 3D sculpted Cupid's bow ridge.
  const bowPeak = Math.exp(-(((axMm - 4.6) / 2.7) ** 2)),
    bowNotch = Math.exp(-((axMm / 2.0) ** 2)),
    lat = Math.min(1, Math.max(0, (axMm - 4.4) / 18.8));
  const bottom = -0.079 + 0.011 * t * t * t,
    top = (-59.3 + 0.62 * bowPeak - 0.72 * bowNotch - 10.2 * lat ** 1.52) * 0.001;
  const front =
    smoothRange(bottom - 0.0025, bottom + 0.0025, y) *
    (1 - smoothRange(top - 0.0025, top + 0.0025, y)) *
    (1 - smoothRange(0.0225, 0.0265, ax)) * // to the commissure (24 mm): pale rim triangles showed beside it
    smoothRange(0.013, 0.021, z);
  // The vermilion turns inward at the commissure. A single frontal Z gate
  // cut its colour off before the upper/lower rims joined, leaving a pale gap.
  const corner =
    smoothRange(0.016, 0.02, ax) *
    (1 - smoothRange(0.023, 0.027, ax)) *
    smoothRange(-0.074, -0.0705, y) *
    (1 - smoothRange(-0.066, -0.062, y)) *
    smoothRange(0.006, 0.012, z);
  return Math.max(front, corner);
}
