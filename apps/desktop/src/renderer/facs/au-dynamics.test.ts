import { BufferGeometry, Float32BufferAttribute } from 'three';
import { describe, expect, it } from 'vitest';
import {
  AU_PEAK_IPD,
  HEAD_IPD,
  LOWER_LID_RISE,
  PEAK_HEADROOM,
  deltaMush,
  globeRadius,
  inversionGuard,
  inversionsAround,
  lidSphere,
  liftDents,
  mirrorTwins,
  preventInversion,
  refineAuTargets,
  softLimit,
  weldField,
  weldGraph,
  weldedPositions,
} from './au-dynamics';

/** A flat 5x5 forehead patch (semantic = actual, normals +Z) at brow height. */
function patch(): { geometry: BufferGeometry; normals: Float32BufferAttribute } {
  const points: number[] = [],
    index: number[] = [],
    normals: number[] = [];
  for (let r = 0; r < 5; r++)
    for (let c = 0; c < 5; c++) {
      points.push(-0.02 + c * 0.01, 0.01 + r * 0.01, 0.02);
      normals.push(0, 0, 1);
    }
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) {
      const a = r * 5 + c;
      index.push(a, a + 1, a + 5, a + 1, a + 6, a + 5);
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  geometry.setIndex(index);
  return { geometry, normals: new Float32BufferAttribute(normals, 3) };
}

describe('AU dynamics', () => {
  it('slides lifting AUs along the surface, caps them with headroom and spreads them into the forehead', () => {
    const { geometry, normals } = patch(),
      rest = geometry.getAttribute('position') as Float32BufferAttribute;
    const lift = new Float32Array(25 * 3);
    lift[12 * 3 + 1] = 0.02;
    lift[12 * 3 + 2] = 0.01; // centre: 20 mm up, 10 mm outward — far beyond 0.08 IPD
    const graph = weldGraph(geometry);
    const { refined, report } = refineAuTargets({
      rest,
      region: rest,
      normals,
      relative: true,
      graph,
      exclude: new Float32Array(25),
      targets: [
        ['AU1_B', new Float32BufferAttribute(lift, 3)],
        ['AU1_AU2_B', new Float32BufferAttribute(lift, 3)],
      ],
    });
    const out = refined.get('AU1_B')!;
    let peak = 0;
    for (let i = 0; i < 25; i++)
      peak = Math.max(peak, Math.hypot(out.getX(i), out.getY(i), out.getZ(i)));
    expect(peak).toBeCloseTo(PEAK_HEADROOM * AU_PEAK_IPD[1]! * HEAD_IPD, 6);
    expect(softLimit(peak, AU_PEAK_IPD[1]! * HEAD_IPD)).toBeLessThan(AU_PEAK_IPD[1]! * HEAD_IPD); // after coupling
    expect(out.getZ(12) / out.getY(12)).toBeLessThan((0.75 * 0.01) / 0.02); // outward bulge largely removed (relaxed)
    expect(Math.hypot(out.getX(7), out.getY(7), out.getZ(7))).toBeGreaterThan(0.05 * peak); // 1 cm neighbours follow
    expect(report.scales['AU1_AU2_B']).toBe(report.scales['AU1_B']); // correctives share the AU's scale
  });

  it('soft limit is the identity below the knee, continuous and never reaches the limit', () => {
    expect(softLimit(0.5, 1)).toBe(0.5);
    expect(softLimit(0.6, 1)).toBeCloseTo(0.6, 12);
    expect(softLimit(0.6 + 1e-6, 1) - softLimit(0.6, 1)).toBeCloseTo(1e-6, 9); // C1 at the knee
    expect(softLimit(3, 1)).toBeLessThan(1);
    expect(softLimit(1.2, 1)).toBeGreaterThan(softLimit(1, 1));
  });

  it('delta mush smooths a spike, keeps the seal and blends soft pins back toward the input', () => {
    const { geometry } = patch(),
      graph = weldGraph(geometry);
    const still = new Float64Array(75);
    deltaMush(graph, still, new Float32Array(graph.count));
    expect(still.every((v) => v === 0)).toBe(true);
    const field = new Float64Array(75),
      pin = new Float32Array(graph.count);
    field[12 * 3 + 1] = 0.01;
    field[0 * 3 + 1] = 0.004;
    pin[0] = 1;
    pin[13] = 0.85;
    deltaMush(graph, field, pin, 2);
    expect(field[12 * 3 + 1]).toBeLessThan(0.01);
    expect(field[7 * 3 + 1]).toBeGreaterThan(0);
    expect(field[0 * 3 + 1]).toBeCloseTo(0.004, 9);
    const free = Float64Array.from({ length: 75 }, (_, k) => (k === 12 * 3 + 1 ? 0.01 : 0));
    deltaMush(graph, free, new Float32Array(graph.count), 2);
    expect(field[13 * 3 + 1]!).toBeCloseTo(0.15 * free[13 * 3 + 1]!, 9); // 0.85 pinned: 15 % of the mush
  });

  it('untangles a flipped triangle, leaves sound ones alone, and repairs both mirror sides alike', () => {
    const { geometry } = patch(),
      graph = weldGraph(geometry),
      rest = geometry.getAttribute('position');
    const base = weldedPositions(graph, (i, k) => rest.getComponent(i, k));
    const mirror = Int32Array.from({ length: 25 }, (_, i) => Math.floor(i / 5) * 5 + 4 - (i % 5));
    const guard = inversionGuard(
      graph,
      geometry.index!.array,
      base,
      new Uint8Array(25).fill(1),
      mirror,
    );
    const sound = new Float64Array(75);
    sound[12 * 3 + 1] = 0.002;
    expect(preventInversion(guard, graph, sound)).toBe(0);
    expect(sound[12 * 3 + 1]).toBe(0.002);
    // Vertex 11 pushed 15 mm right, across its neighbour 12: its triangles invert. Its mirror twin is 13.
    const field = new Float64Array(75);
    field[11 * 3] = 0.015;
    expect(preventInversion(guard, graph, field)).toBe(0);
    expect(field[11 * 3]!).toBeLessThan(0.01);
    expect(Math.abs(field[13 * 3]!)).toBeGreaterThan(0); // the mirror side joined the repair patch
  });

  it('repairs compressed mouth skin before the generic inversion threshold without changing a sound region', () => {
    const { geometry } = patch(),
      graph = weldGraph(geometry),
      rest = geometry.getAttribute('position'),
      base = weldedPositions(graph, (i, k) => rest.getComponent(i, k));
    const guard = inversionGuard(graph, geometry.index!.array, base, new Uint8Array(25).fill(1));
    // A 10 mm edge compressed to 3.5 mm has not inverted, but forms a dark fold.
    const field = new Float64Array(75);
    field[11 * 3] = 0.0065;
    expect(inversionsAround(guard, field, [11])).toBe(0);
    guard.minimumEdgeRatio = new Float32Array(25).fill(0.45);
    expect(inversionsAround(guard, field, [11])).toBeGreaterThan(0);
    expect(preventInversion(guard, graph, field)).toBe(0);
    expect(field[11 * 3]!).toBeLessThan(0.0065);
    const sound = Float64Array.from(field);
    expect(preventInversion(guard, graph, field)).toBe(0);
    expect(field).toEqual(sound);
  });

  it('watches visible skin only and rechecks just the vertices it is given', () => {
    const { geometry } = patch(),
      graph = weldGraph(geometry),
      rest = geometry.getAttribute('position');
    const base = weldedPositions(graph, (i, k) => rest.getComponent(i, k)),
      free = new Uint8Array(25).fill(1);
    const field = new Float64Array(75);
    field[11 * 3] = 0.015;
    const visible = inversionGuard(graph, geometry.index!.array, base, free);
    expect(inversionsAround(visible, field, [11])).toBeGreaterThan(0);
    expect(inversionsAround(visible, field, [0])).toBe(0); // far from the fold
    // Lining (two or more hidden corners) is not watched: its rotation relative to rest is not a fold.
    const lining = inversionGuard(
      graph,
      geometry.index!.array,
      base,
      free,
      undefined,
      new Uint8Array(25).fill(1),
    );
    const untouched = Float64Array.from(field);
    expect(preventInversion(lining, graph, field, 4, 1)).toBe(0);
    expect(field).toEqual(untouched);
  });

  it('finds UV mirror twins and lifts a contour dent back to its neighbours', () => {
    const uv = new Float32BufferAttribute([0.3, 0.5, 0.7, 0.5, 0.5, 0.5], 2),
      region = new Float32BufferAttribute([-0.02, 0, 0.01, 0.0201, 0, 0.01, 0, 0, 0.02], 3);
    expect([...mirrorTwins(uv, region)]).toEqual([1, 0, 2]);
    const { geometry } = patch(),
      graph = weldGraph(geometry),
      field = new Float64Array(75);
    field[12 * 3 + 2] = -0.002; // 2 mm inward dent in the middle of the patch
    liftDents(
      graph,
      field,
      { ids: Uint32Array.of(12), normal: Float32Array.of(0, 0, 1), weight: Float32Array.of(1) },
      0.00015,
      1,
    );
    expect(field[12 * 3 + 2]).toBeCloseTo(-0.00015, 9);
  });

  it('closes the lid as one sheet about the globe, meeting the rising lower lid and unfolding evenly up to the brow', () => {
    // A 12.5 mm sphere patch about the eye axis: nine columns (one per azimuth bin), rows from the lower lid (static)
    // through the upper lid (authored: 10 mm straight down) to orbital skin above it the authored closure leaves, and
    // the brow (from 11.1 mm up).
    const phis = [-0.4, -0.25, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95, 1.1, 1.25],
      moving = new Set([2, 3, 4, 5]),
      r = 0.0125,
      points: number[] = [],
      move: number[] = [],
      index: number[] = [];
    for (let c = 0; c < 9; c++)
      for (const [k, phi] of phis.entries()) {
        const az = (c - 4) * 0.06,
          ryz = r * Math.cos(az);
        points.push(0.03 + r * Math.sin(az), ryz * Math.sin(phi), ryz * Math.cos(phi));
        move.push(0, moving.has(k) ? -0.01 : 0, 0);
      }
    const id = (c: number, k: number) => c * phis.length + k;
    for (let c = 0; c < 8; c++)
      for (let k = 0; k + 1 < phis.length; k++)
        index.push(
          id(c, k),
          id(c + 1, k),
          id(c, k + 1),
          id(c + 1, k),
          id(c + 1, k + 1),
          id(c, k + 1),
        );
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
    geometry.setIndex(index);
    const rest = geometry.getAttribute('position') as Float32BufferAttribute,
      graph = weldGraph(geometry);
    const { refined, sheet } = refineAuTargets({
      rest,
      region: rest,
      normals: rest,
      relative: true,
      graph,
      exclude: new Float32Array(rest.count),
      targets: [['EyeClose_L', new Float32BufferAttribute(move, 3)]],
      eyes: { centres: [[0.03, 0, 0]], radius: 0.012 },
    });
    const out = refined.get('EyeClose_L')!;
    const posed = (i: number) => [rest.getY(i) + out.getY(i), rest.getZ(i) + out.getZ(i)] as const;
    const turn = (i: number) => {
      const [y, z] = posed(i);
      return Math.atan2(y, z) - Math.atan2(rest.getY(i), rest.getZ(i));
    };
    for (let c = 0; c < 7; c++)
      for (let k = 0; k < phis.length; k++) {
        const [y, z] = posed(id(c, k)); // on its sphere (the outer columns reach the faired lateral hood)
        expect(
          Math.abs(Math.hypot(y, z) - Math.hypot(rest.getY(id(c, k)), rest.getZ(id(c, k)))),
        ).toBeLessThan(1e-6);
      }
    // The lower lid rises 12 % of the aperture (0.45 rad) at its margin, less toward the cheek; the upper margin
    // travels the rest and meets it there, not past it.
    const rise = LOWER_LID_RISE * (0.2 - -0.25);
    expect(turn(id(4, 1))).toBeCloseTo(rise, 5);
    expect(turn(id(4, 0))).toBeGreaterThan(0);
    expect(turn(id(4, 0))).toBeLessThan(rise);
    expect(Math.atan2(...posed(id(4, 2)))).toBeCloseTo(-0.25 + rise + 0.005, 5);
    // Even unfolding: every row step between the margin and the brow takes a similar share (eased only at the ends),
    // and the brow does not move.
    const steps = [3, 4, 5, 6, 7, 8].map((k) => turn(id(4, k)) - turn(id(4, k - 1)));
    for (const step of steps) expect(step).toBeGreaterThan(0);
    expect(Math.max(...steps.slice(1, -1)) / Math.min(...steps.slice(1, -1))).toBeLessThan(1.3);
    expect(Math.max(...steps) / (-turn(id(4, 2)) / steps.length)).toBeLessThan(1.4);
    let brow = 0;
    for (let i = 0; i < rest.count; i++)
      if (rest.getY(i) >= 0.011) {
        brow++;
        for (const a of [out.getX(i), out.getY(i), out.getZ(i)])
          expect(Math.abs(a)).toBeLessThan(1e-9);
      }
    expect(brow).toBeGreaterThan(8);
    expect(sheet.some((v) => v === 1)).toBe(true);
  });

  it('zips the lateral canthus: a pocket vertex between the lids collapses onto the seam and its neighbours still land', () => {
    // 33 dense columns (0.016 rad, about one fine column each); in the lateral quarter one column's margin vertex sits
    // low in the canthal pocket (elevation 0 between the margins at 0.2 and -0.25).
    const phis = [-0.4, -0.25, 0.2, 0.35, 0.5, 0.65, 0.8],
      moving = new Set([2, 3, 4, 5]),
      r = 0.0125,
      points: number[] = [],
      move: number[] = [],
      index: number[] = [];
    const POCKET = 30;
    for (let c = 0; c < 33; c++)
      for (const [k, phi0] of phis.entries()) {
        const az = (c - 16) * 0.016,
          ryz = r * Math.cos(az),
          phi = c === POCKET && k === 2 ? 0 : phi0;
        points.push(0.03 + r * Math.sin(az), ryz * Math.sin(phi), ryz * Math.cos(phi));
        move.push(0, moving.has(k) ? -0.01 : 0, 0);
      }
    const id = (c: number, k: number) => c * phis.length + k;
    for (let c = 0; c < 32; c++)
      for (let k = 0; k + 1 < phis.length; k++)
        index.push(
          id(c, k),
          id(c + 1, k),
          id(c, k + 1),
          id(c + 1, k),
          id(c + 1, k + 1),
          id(c, k + 1),
        );
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
    geometry.setIndex(index);
    const rest = geometry.getAttribute('position') as Float32BufferAttribute;
    const { refined } = refineAuTargets({
      rest,
      region: rest,
      normals: rest,
      relative: true,
      graph: weldGraph(geometry),
      exclude: new Float32Array(rest.count),
      targets: [['EyeClose_L', new Float32BufferAttribute(move, 3)]],
      eyes: { centres: [[0.03, 0, 0]], radius: 0.012 },
    });
    const out = refined.get('EyeClose_L')!,
      elevation = (i: number) => Math.atan2(rest.getY(i) + out.getY(i), rest.getZ(i) + out.getZ(i));
    const seam = -0.25 + LOWER_LID_RISE * (0.2 - -0.25);
    for (const c of [29, 31, 32]) {
      expect(elevation(id(c, 2))).toBeGreaterThan(seam - 0.01);
      expect(elevation(id(c, 2))).toBeLessThan(seam + 0.01);
    }
    // The pocket vertex ends between the lower margin and the seam (not driven past the lower lid as a margin).
    expect(elevation(id(POCKET, 2))).toBeGreaterThan(-0.25 - 0.001);
    expect(elevation(id(POCKET, 2))).toBeLessThan(seam + 0.006);
  });

  it('fairs a fold of the lateral hood in the closed positions, leaving the margin seam and the open head alone', () => {
    // Columns from 4 mm medial to 10 mm lateral; a groove 1.5 mm deep runs across the lateral hood (row 5, 7.6 mm up).
    const phis = [-0.4, -0.25, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95, 1.1, 1.25],
      moving = new Set([2, 3, 4, 5]),
      r = 0.0125,
      GROOVE = 5;
    const points: number[] = [],
      move: number[] = [],
      index: number[] = [],
      cols = 23;
    const azOf = (c: number) => -0.3 + c * 0.06,
      lateralOf = (c: number) => r * Math.sin(azOf(c));
    for (let c = 0; c < cols; c++)
      for (const [k, phi] of phis.entries()) {
        const rr =
            k === GROOVE && lateralOf(c) > 0.005
              ? r - 0.0015 * Math.min(1, (lateralOf(c) - 0.005) / 0.002)
              : r,
          ryz = rr * Math.cos(azOf(c));
        points.push(0.03 + rr * Math.sin(azOf(c)), ryz * Math.sin(phi), ryz * Math.cos(phi));
        move.push(0, moving.has(k) ? -0.01 : 0, 0);
      }
    const id = (c: number, k: number) => c * phis.length + k;
    for (let c = 0; c + 1 < cols; c++)
      for (let k = 0; k + 1 < phis.length; k++)
        index.push(
          id(c, k),
          id(c + 1, k),
          id(c, k + 1),
          id(c + 1, k),
          id(c + 1, k + 1),
          id(c, k + 1),
        );
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
    geometry.setIndex(index);
    const rest = geometry.getAttribute('position') as Float32BufferAttribute;
    const { refined } = refineAuTargets({
      rest,
      region: rest,
      normals: rest,
      relative: true,
      graph: weldGraph(geometry),
      exclude: new Float32Array(rest.count),
      targets: [['EyeClose_L', new Float32BufferAttribute(move, 3)]],
      eyes: { centres: [[0.03, 0, 0]], radius: 0.012 },
    });
    const out = refined.get('EyeClose_L')!;
    const at = (i: number, posed: boolean) =>
      [0, 1, 2].map((k) => rest.getComponent(i, k) + (posed ? out.getComponent(i, k) : 0));
    // Groove depth: how far the groove vertex sits from the midpoint of the rows above and below it.
    const depth = (c: number, posed: boolean) => {
      const a = at(id(c, GROOVE - 1), posed),
        b = at(id(c, GROOVE), posed),
        d = at(id(c, GROOVE + 1), posed);
      return Math.hypot(...b.map((v, k) => v - (a[k]! + d[k]!) / 2));
    };
    const deep = [...Array(cols).keys()].filter((c) => lateralOf(c) > 0.008);
    expect(deep.length).toBeGreaterThan(2);
    for (const c of deep) expect(depth(c, true)).toBeLessThan(0.5 * depth(c, false));
    // The margin row still lands on the seam; the medial lid keeps its sphere (no fairing there).
    const seam = -0.25 + LOWER_LID_RISE * (0.2 - -0.25);
    for (const c of [5, 10])
      expect(Math.atan2(at(id(c, 2), true)[1]!, at(id(c, 2), true)[2]!)).toBeCloseTo(
        seam + 0.005,
        4,
      );
    for (let k = 2; k < phis.length; k++)
      expect(
        Math.abs(
          Math.hypot(...at(id(2, k), true).slice(1)) - Math.hypot(...at(id(2, k), false).slice(1)),
        ),
      ).toBeLessThan(1e-6);
  });

  it('keeps lid skin on its rest radius about the globe', () => {
    const points: number[] = [];
    for (let a = 0; a < 6; a++) {
      const t = a * 0.2;
      points.push(0.03 + 0.0125 * Math.sin(t - 0.5), 0.002 * a, 0.0125 * Math.cos(t - 0.5));
    }
    const rest = new Float32BufferAttribute(points, 3),
      lids = lidSphere(
        rest,
        rest,
        [
          [0.03, 0, 0],
          [-0.03, 0, 0],
        ],
        0.012,
      );
    expect(lids.ids.length).toBeGreaterThan(0);
    for (let k = 0; k < lids.ids.length; k++) expect(lids.center[k * 3]).toBeCloseTo(0.03, 6);
    expect(
      weldField(
        weldGraph(new BufferGeometry().setAttribute('position', rest)),
        new Float32Array(18),
      ).length,
    ).toBe(18);
  });

  it('measures each globe from its own front hemisphere', () => {
    const sphere = (radius: number) =>
      Float32Array.from({ length: 300 }, (_, k) => {
        const i = Math.floor(k / 3),
          a = i * 2.399963,
          z = 1 - (i + 0.5) / 50,
          s = Math.sqrt(1 - z * z);
        return [0.03 + radius * s * Math.cos(a), radius * s * Math.sin(a), radius * z][k % 3]!;
      });
    expect(globeRadius(sphere(0.0125), [0.03, 0, 0])).toBeCloseTo(0.0125, 9);
    expect(
      globeRadius(sphere(0.0125), [0.03, 0, 0]) / globeRadius(sphere(0.013), [0.03, 0, 0]),
    ).toBeCloseTo(0.0125 / 0.013, 7); // closing scale
  });
});
