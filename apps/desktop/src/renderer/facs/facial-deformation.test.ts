import { BufferGeometry, Float32BufferAttribute, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  CF01_ANATOMY,
  FacialSurfaceSolver,
  rotateJawPoint,
  constrainedJawDisplacement,
  lowerFaceJawWeight,
  neutralChinCorrection,
  neutralFaceFairing,
  oralInteriorWeight,
  submentalFollow,
} from './facial-deformation';

describe('jaw arcs and actual posed normals', () => {
  it('does not classify the external nose base or a folded outer lip as oral cavity', () => {
    expect(oralInteriorWeight(0, -0.047, 0.034, -0.3)).toBe(0);
    expect(oralInteriorWeight(0, -0.078, 0.027, -0.2)).toBe(0);
    expect(oralInteriorWeight(0, -0.07, 0.012, -1)).toBe(1);
  });
  it('fits neutral dents without modifying source data or separating UV duplicates', () => {
    const positions: number[] = [],
      normals: number[] = [];
    for (let ix = 0; ix < 25; ix++)
      for (let iy = 0; iy < 25; iy++) {
        const x = 0.012 + ix * 0.002,
          y = -0.13 + iy * 0.002;
        const z =
          0.02 -
          0.6 * x * x -
          0.0015 * Math.exp(-(((x - 0.03) / 0.005) ** 2) - ((y + 0.1) / 0.008) ** 2);
        positions.push(x, y, z);
        normals.push(0, 0, 1);
      }
    const id = 9 * 25 + 15;
    positions.push(...positions.slice(id * 3, id * 3 + 3));
    normals.push(0, 0, 1);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    const original = Array.from(geometry.getAttribute('position').array),
      correction = neutralChinCorrection(geometry);
    expect(correction[id]).toBeGreaterThan(0.0008);
    expect(correction[id]).toBe(correction.at(-1));
    expect(Array.from(geometry.getAttribute('position').array)).toEqual(original);
    expect(Math.max(...correction.map(Math.abs))).toBeLessThan(0.004);
  });
  it('keeps exterior chin out of cavity darkening and reduces underside travel', () => {
    expect(oralInteriorWeight(0.028, -0.09, 0.008, 0.7)).toBe(0);
    expect(oralInteriorWeight(0, -0.07, 0.012, -0.9)).toBe(1);
    expect(submentalFollow(-0.125, -0.015)).toBeCloseTo((0.85 * 0.04) / 0.065, 8);
    expect(submentalFollow(-0.102, 0.02)).toBe(1);
  });
  it('preserves TMJ radius at every intermediate weight, with posterior/inferior travel', () => {
    const rest = new Vector3(0.015, -0.095, 0.012),
      pivot = new Vector3(...CF01_ANATOMY.jawPivot);
    const radius = rest.distanceTo(pivot);
    for (const weight of [0, 0.1, 0.25, 0.5, 0.75, 1]) {
      const position = new Vector3(
        ...rotateJawPoint(rest.x, rest.y, rest.z, CF01_ANATOMY.jaw26Radians * weight, 0),
      );
      expect(position.distanceTo(pivot)).toBeCloseTo(radius, 12);
      if (weight > 0) {
        expect(position.y).toBeLessThan(rest.y);
        expect(position.z).toBeLessThan(rest.z);
      }
    }
    const end = new Vector3(
      ...rotateJawPoint(rest.x, rest.y, rest.z, CF01_ANATOMY.jaw26Radians, 0),
    );
    const linearHalf = rest.clone().lerp(end, 0.5);
    const arcHalf = new Vector3(
      ...rotateJawPoint(rest.x, rest.y, rest.z, CF01_ANATOMY.jaw26Radians * 0.5, 0),
    );
    expect(arcHalf.distanceTo(linearHalf)).toBeGreaterThan(0.0003);
  });
  it('replaces the old jaw translation exactly once, recomputes posed normals, and resets without drift', () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      // An exterior chin patch below the oral cavity, with anterior-facing winding.
      new Float32BufferAttribute([-0.012, -0.112, 0.012, 0.012, -0.112, 0.012, 0, -0.13, 0.016], 3),
    );
    geometry.setIndex([0, 2, 1]);
    geometry.computeVertexNormals();
    const morph = new Float32BufferAttribute([0, -0.025, 0, 0, -0.025, 0, 0, -0.025, 0], 3);
    morph.name = 'AU26_B';
    const sourceDelta = Array.from(morph.array);
    geometry.morphAttributes.position = [morph];
    geometry.morphTargetsRelative = true;
    const mesh = new Mesh(geometry);
    mesh.name = 'Head';
    const solver = new FacialSurfaceSolver([mesh]);
    const options = { secondaryCoupling: false, symmetryLocked: true };
    const rest = new Vector3().fromBufferAttribute(geometry.getAttribute('position'), 0);
    for (let repeat = 0; repeat < 3; repeat++) {
      mesh.morphTargetInfluences![0] = 1;
      solver.apply({ AU26_B: 1 }, { AU26: { left: 1, right: 1 } }, options);
      const posed = mesh.getVertexPosition(0, new Vector3());
      expect(rest.y - posed.y).toBeGreaterThan(0.006);
      // 9 mm is the chin-anchor limit; this point below the anchor also has
      // its rotational component. It must still be far below the raw 25 mm.
      expect(rest.y - posed.y).toBeLessThanOrEqual(0.01);
      expect(posed.z).toBeLessThan(rest.z);
      const posedNormal = new Vector3().fromBufferAttribute(
        mesh.geometry.getAttribute('normal'),
        0,
      );
      const a = mesh.getVertexPosition(0, new Vector3()),
        b = mesh.getVertexPosition(2, new Vector3()),
        c = mesh.getVertexPosition(1, new Vector3());
      expect(posedNormal.distanceTo(b.sub(a).cross(c.sub(a)).normalize())).toBeLessThan(1e-5);
      expect(posedNormal.length()).toBeCloseTo(1, 6);
      mesh.morphTargetInfluences![0] = 0;
      solver.apply({}, {}, options);
      expect(mesh.getVertexPosition(0, new Vector3()).distanceTo(rest)).toBeLessThan(1e-8);
    }
    expect(Array.from(morph.array)).toEqual(sourceDelta);
    solver.dispose();
    expect(mesh.geometry).toBe(geometry);
  });
  it('limits posterior travel to 12% of vertical opening at all partial and full intensities', () => {
    let previousDown = 0;
    for (const value of [0, 0.1, 0.25, 0.5, 0.75, 1, 1.25]) {
      const [x, y, z] = constrainedJawDisplacement(CF01_ANATOMY.jaw26Radians * value);
      expect(x).toBe(0);
      expect(y).toBeLessThanOrEqual(0);
      expect(z).toBeLessThanOrEqual(0);
      expect(Math.abs(z)).toBeLessThanOrEqual(Math.abs(y) * 0.15 + 1e-12);
      expect(-y).toBeGreaterThanOrEqual(previousDown);
      previousDown = -y;
    }
    expect(-constrainedJawDisplacement(CF01_ANATOMY.jaw26Radians)[1]).toBeCloseTo(0.009, 8);
    expect(-constrainedJawDisplacement(CF01_ANATOMY.jaw27Radians)[1]).toBeCloseTo(0.018, 8);
  });
  it('feathers across the entire mandibular width into the upper neck', () => {
    let previous = lowerFaceJawWeight(0, -0.105, 0.01);
    for (let x = 0.001; x <= 0.09; x += 0.001) {
      const weight = lowerFaceJawWeight(x, -0.105, 0.01);
      expect(weight).toBeLessThanOrEqual(previous);
      expect(previous - weight).toBeLessThan(0.031); // 50 mm feather without an isolated chin boundary
      previous = weight;
    }
    expect(lowerFaceJawWeight(0.04, -0.105, 0.01)).toBeGreaterThan(0.4);
    expect(lowerFaceJawWeight(0, -0.17, -0.02)).toBeGreaterThan(0.4);
  });
  it('preserves continuous authored lip follow at the corners throughout jaw opening', () => {
    const geometry = new BufferGeometry(),
      points: number[] = [],
      jaw: number[] = [],
      part: number[] = [];
    for (const x of [-0.023, -0.0115, 0, 0.0115, 0.023])
      for (const lower of [false, true]) {
        points.push(x, lower ? -0.065 : -0.063, 0.022);
        const at = Math.abs(x);
        const follow = at > 0.02 ? 0.3 : at > 0.01 ? (lower ? 0.7 : 0.1) : lower ? 1 : 0;
        jaw.push(0, -0.016 * follow, 0);
        part.push(0, lower ? -0.005 : 0.003, 0);
      }
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
    geometry.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6, 5, 7, 6, 6, 7, 8, 7, 9, 8]);
    geometry.computeVertexNormals();
    const j = new Float32BufferAttribute(jaw, 3),
      p = new Float32BufferAttribute(part, 3);
    j.name = 'AU26_B';
    p.name = 'AU25_B';
    geometry.morphAttributes.position = [j, p];
    geometry.morphTargetsRelative = true;
    const mesh = new Mesh(geometry);
    mesh.name = 'Head';
    const solver = new FacialSurfaceSolver([mesh]);
    for (const value of [0.25, 0.5, 0.75, 1]) {
      mesh.morphTargetInfluences![0] = value;
      solver.apply(
        { AU26_B: value },
        { AU26: { left: value, right: value } },
        { secondaryCoupling: false, symmetryLocked: true },
      );
      const gaps = [0, 2, 4, 6, 8].map(
        (i) =>
          mesh.getVertexPosition(i, new Vector3()).y -
          mesh.getVertexPosition(i + 1, new Vector3()).y,
      );
      expect(gaps[0]).toBeCloseTo(0.002, 5);
      expect(gaps[4]).toBeCloseTo(0.002, 5);
      expect(gaps[2]!).toBeGreaterThan(gaps[1]!);
      expect(gaps[1]!).toBeGreaterThan(gaps[0]!);
      // r84: a dropped jaw also draws both lips off the teeth (up to 1.3 mm more at the centre at AU26).
      expect(gaps[2]!).toBeLessThan(0.0135);
    }
    solver.dispose();
  });
  it('rounds a bumped lateral chin corner at rest, keeps open edges and leaves the face outside the regions alone', () => {
    // A 9 x 9 grid (2.5 mm) over the lateral chin, |x| 20-40 mm, y -125..-105 mm, with a 2 mm bump in the middle, plus a
    // second grid on the cheek (outside both regions).
    const points: number[] = [],
      index: number[] = [];
    for (const [x0, y0] of [
      [0.02, -0.125],
      [0.02, -0.04],
    ] as const) {
      const base = points.length / 3;
      for (let r = 0; r < 9; r++)
        for (let c = 0; c < 9; c++)
          points.push(x0 + c * 0.0025, y0 + r * 0.0025, 0.01 + (r === 4 && c === 4 ? 0.002 : 0));
      for (let r = 0; r < 8; r++)
        for (let c = 0; c < 8; c++) {
          const a = base + r * 9 + c;
          index.push(a, a + 1, a + 9, a + 1, a + 10, a + 9);
        }
    }
    const geometry = new BufferGeometry().setAttribute(
      'position',
      new Float32BufferAttribute(points, 3),
    );
    geometry.setIndex(index);
    const n = points.length / 3,
      fairing = neutralFaceFairing(geometry, new Float32Array(n * 3), new Float32Array(n));
    expect(fairing[(4 * 9 + 4) * 3 + 2]!).toBeLessThan(-0.0005); // the bump comes down by more than 0.5 mm
    for (const i of [0, 8, 72, 80]) for (let k = 0; k < 3; k++) expect(fairing[i * 3 + k]).toBe(0); // open corners stay
    for (let i = 81; i < n; i++) for (let k = 0; k < 3; k++) expect(fairing[i * 3 + k]).toBe(0); // the cheek grid
  });
});
