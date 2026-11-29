import { resolve } from 'node:path';
import { Mesh, BufferGeometry, Float32BufferAttribute } from 'three';
import { expect, it, vi } from 'vitest';
import { readProductionHead } from '../../main/ipc/production-head';
import { loadPreviewModel } from './model-loader';
import { neutralLipCorrection } from './lip-surface';

// Detect back-facing folds that are actually exposed, rather than counting
// legitimate inward-facing mucosa hidden behind the exterior lip surface.
function visibleFolds(g: BufferGeometry): number {
  const p = g.getAttribute('position'),
    index = g.index!,
    tris: number[][] = [];
  for (let k = 0; k < index.count; k += 3) {
    const ids = [index.getX(k), index.getX(k + 1), index.getX(k + 2)];
    const x = ids.reduce((s, i) => s + p.getX(i) / 3, 0),
      y = ids.reduce((s, i) => s + p.getY(i) / 3, 0);
    if (Math.abs(x) < 0.04 && y > -0.095 && y < -0.04) tris.push(ids);
  }
  let folds = 0;
  for (const ids of tris) {
    const [a, b, c] = ids as [number, number, number];
    const area =
      (p.getX(b) - p.getX(a)) * (p.getY(c) - p.getY(a)) -
      (p.getY(b) - p.getY(a)) * (p.getX(c) - p.getX(a));
    if (area >= -1e-13) continue;
    const x = ids.reduce((s, i) => s + p.getX(i) / 3, 0),
      y = ids.reduce((s, i) => s + p.getY(i) / 3, 0),
      z = ids.reduce((s, i) => s + p.getZ(i) / 3, 0);
    if (Math.abs(x) >= 0.032 || y <= -0.088 || y >= -0.052 || z <= 0.012) continue;
    let depth = -Infinity;
    for (const [u, v, w] of tris as [number, number, number][]) {
      const ux = p.getX(u),
        uy = p.getY(u),
        vx = p.getX(v) - ux,
        vy = p.getY(v) - uy,
        wx = p.getX(w) - ux,
        wy = p.getY(w) - uy;
      const den = vx * wy - vy * wx;
      if (Math.abs(den) < 1e-13) continue;
      const s = ((x - ux) * wy - (y - uy) * wx) / den,
        t = (vx * (y - uy) - vy * (x - ux)) / den;
      if (s >= 0 && t >= 0 && s + t <= 1)
        depth = Math.max(depth, p.getZ(u) * (1 - s - t) + p.getZ(v) * s + p.getZ(w) * t);
    }
    if (z >= depth - 0.00015) folds++;
  }
  return folds;
}

it('removes exposed lip-border foldovers on the installed head, preserving morph buffers', async () => {
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }));
  const response = await readProductionHead(resolve('resources/facs-head'));
  if (response.status !== 'loaded') throw new Error('Missing production head');
  const model = await loadPreviewModel(response);
  try {
    const head = model.scene.getObjectByName('Head') as Mesh,
      g = head.geometry,
      p = g.getAttribute('position');
    const part = g.morphAttributes.position?.[head.morphTargetDictionary!['AU25_B']!];
    const original = Array.from(p.array),
      d = neutralLipCorrection(g, part),
      corrected = g.clone();
    const q = new Float32BufferAttribute(
      original.map((v, i) => v + d[i]!),
      3,
    );
    corrected.setAttribute('position', q);
    const before = visibleFolds(g),
      after = visibleFolds(corrected);
    const maxMoveMm = Math.max(
      ...Array.from(
        { length: p.count },
        (_, i) => Math.hypot(d[i * 3]!, d[i * 3 + 1]!, d[i * 3 + 2]!) * 1000,
      ),
    );
    console.log('visible lip folds', JSON.stringify({ before, after, maxMoveMm }));
    expect(before).toBeGreaterThan(0);
    expect(after).toBe(0);
    expect(maxMoveMm).toBeLessThan(3.5);
    expect(Array.from(p.array)).toEqual(original);
    corrected.dispose();
  } finally {
    model.dispose();
    vi.unstubAllGlobals();
  }
});
