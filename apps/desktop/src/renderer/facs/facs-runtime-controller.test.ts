import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolve } from 'node:path';
import {
  Box3,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Quaternion,
  Raycaster,
  Vector3,
} from 'three';
import { readProductionHead } from '../../main/ipc/production-head';
import { loadPreviewModel } from './model-loader';
import type { LoadedPreviewModel } from './model-loader';
import type { FacsRuntimeContract } from '@hairuibo/ipc-contracts';
import { FacsRuntimeController } from './facs-runtime-controller';
import type { FacialPreviewState } from './authoring/facial-preview-driver';
import {
  CF01_ANATOMY,
  RESTING_LID_CLOSURE,
  articulatedJawPoint,
  semanticRest,
} from './facial-deformation';
import { mirrorTwins } from './au-dynamics';
import { configurePortraitMaterials } from './portrait-materials';
import { SKIN_PORE_TILE_BASE64, SKIN_PORE_TILE_SIZE } from './skin-pore-reference';
import { tongueVertices } from './procedural-actions';
const tension = (w: number) => w * w * (3 - 2 * w);

const emptyFacialState: FacialPreviewState = {
  activeAUs: [],
  phase: null,
  gaze: null,
  blink: null,
  head: null,
  jaw: null,
};

let model: LoadedPreviewModel;
let contract: FacsRuntimeContract;
let runtime: FacsRuntimeController;
beforeAll(async () => {
  // Decode actual GLB geometry/dictionaries; texture decoding is covered by desktop WebGL smoke.
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }));
  const response = await readProductionHead(resolve('resources/facs-head'));
  if (response.status !== 'loaded' || !response.facsRuntime)
    throw new Error('Production input missing');
  contract = response.facsRuntime;
  model = await loadPreviewModel(response);
});
afterAll(() => {
  model.dispose();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  // Each load is seconds of synchronous work: yield a task so the worker can answer the runner between tests.
  await new Promise((resolve) => setTimeout(resolve, 0));
  runtime = new FacsRuntimeController();
  // Canonical mapping tests isolate authored AU values. Default physiological
  // response is covered separately below, including explicit zero/mute precedence.
  runtime.setSimulationOptions({ secondaryCoupling: false, symmetryLocked: true });
  runtime.loadHead(model.scene, contract);
});
afterEach(async () => {
  runtime.unloadHead();
  // Give IPC acknowledgements a real poll turn between CPU-heavy GLB cases.
  await new Promise((resolve) => setTimeout(resolve, 10));
});

describe('CF02 actual GLB morph runtime', () => {
  it('seats upper incisors 1.8 mm below the actual central upper rim, more of them showing as the jaw drops', () => {
    const head = model.scene.getObjectByName('Head') as Mesh;
    let previous = 0;
    for (const value of [0, 0.25, 0.5, 0.75, 1]) {
      runtime.setAU('AU26', value);
      const diagnostics = runtime.getDeformationDiagnostics()!;
      expect(diagnostics.upperLipEdgeVertex).toBeGreaterThanOrEqual(0);
      const rim = head.getVertexPosition(diagnostics.upperLipEdgeVertex, new Vector3());
      const reveal = (rim.y - diagnostics.upperIncisorEdgeY) * 1000;
      // r84: the upper rim rises up to 1 mm with an open jaw.
      if (value === 0) expect(reveal).toBeCloseTo(1.8, 4);
      else expect(reveal).toBeGreaterThan(previous);
      expect(reveal).toBeLessThan(2.85);
      previous = reveal;
    }
  });
  it('keeps the bone core on the rigid jaw under combined muscles (chin skin only slides) and AU25 out of the chin', () => {
    const head = model.scene.getObjectByName('Head') as Mesh;
    const rest = head.geometry.getAttribute('position').clone();
    const ids: number[] = [];
    for (let i = 0; i < rest.count; i++)
      if (
        Math.abs(rest.getX(i)) < 0.038 &&
        rest.getY(i) < -0.1 &&
        rest.getY(i) > -0.112 &&
        rest.getZ(i) > 0.006
      )
        ids.push(i);
    expect(ids.length).toBeGreaterThan(20);
    runtime.setAU('AU25', 1);
    for (const i of ids)
      expect(
        head
          .getVertexPosition(i, new Vector3())
          .distanceTo(new Vector3().fromBufferAttribute(rest, i)),
      ).toBeLessThan(1e-7);
    runtime.setAU('AU26', 1);
    runtime.setAU('AU12', 1);
    runtime.setAU('AU18', 1);
    for (const i of ids) {
      const p = new Vector3().fromBufferAttribute(rest, i);
      const expected = new Vector3(
        ...articulatedJawPoint(
          p.x,
          p.y,
          p.z,
          CF01_ANATOMY.jaw26Radians,
          runtime.getDeformationDiagnostics().chinAnchor,
        ),
      );
      // Mouth AUs carry the chin's soft tissue along the bone (the smile lifts the mentalis ~2 mm), never off it.
      const slide = head.getVertexPosition(i, new Vector3()).sub(expected);
      expect(slide.length()).toBeLessThan(0.003);
      // Along the chin surface, not off it: the old fault pushed the skin mm-scale out of the bone.
      const normal = new Vector3()
        .fromBufferAttribute(head.geometry.getAttribute('normal'), i)
        .normalize();
      expect(slide.dot(normal)).toBeLessThan(1e-3); // sub-millimetre (surface curvature over a ~2 mm slide)
    }
  });
  it('keeps visible skin unfolded on the open jaw and the open smile (baked correctives, short per-frame guard)', () => {
    // AU12 + AU27: 11 since r76's wider zygomatic smile; all inside the open commissure (none camera-visible at 0/35 deg).
    for (const [levels, left] of [
      [{ AU27: 1 }, 0],
      [{ AU26: 1 }, 2],
      [{ AU12: 1, AU26: 1 }, 4],
      [{ AU12: 1, AU27: 1 }, 11],
    ] as const) {
      runtime.resetAll();
      for (const [id, value] of Object.entries(levels)) runtime.setAU(id, value);
      // A few sub-millimetre slivers stay at the inner commissure (off-mirror base mesh), most with the widest smile.
      expect(
        runtime.getDeformationDiagnostics().invertedTriangles,
        JSON.stringify(levels),
      ).toBeLessThanOrEqual(left);
    }
  });
  it('keeps the nose tip on its alae in the smile (the lip-parting cut stays at the mouth)', () => {
    // AU25 moves the tip and the alae opposite ways by microns; cut there, the welded graph sheared the tip off.
    type Surface = {
      mesh: Mesh;
      region: import('three').BufferAttribute;
      scratch: import('three').BufferGeometry;
    };
    const s = (
      runtime as unknown as { surfaceSolver: { surfaces: Surface[] } }
    ).surfaceSolver.surfaces.find((x) => x.mesh.name === 'Head')!;
    const index = s.mesh.geometry.index!,
      rest = Float32Array.from(s.scratch.getAttribute('position').array as Float32Array);
    runtime.setAU('AU12', 1);
    const posed = s.scratch.getAttribute('position').array as Float32Array,
      region = s.region;
    let worst = 0;
    for (let k = 0; k < index.count; k += 3) {
      const ids = [index.getX(k), index.getX(k + 1), index.getX(k + 2)];
      if (
        !ids.every(
          (i) =>
            region.getY(i) > -0.05 &&
            region.getY(i) < -0.02 &&
            Math.abs(region.getX(i)) < 0.02 &&
            region.getZ(i) > 0.01,
        )
      )
        continue;
      for (let e = 0; e < 3; e++) {
        const a = ids[e]!,
          b = ids[(e + 1) % 3]!,
          len = (p: Float32Array) =>
            Math.hypot(
              p[a * 3]! - p[b * 3]!,
              p[a * 3 + 1]! - p[b * 3 + 1]!,
              p[a * 3 + 2]! - p[b * 3 + 2]!,
            );
        if (len(rest) > 1e-5) worst = Math.max(worst, len(posed) / len(rest));
      }
    }
    expect(worst).toBeGreaterThan(1);
    expect(worst).toBeLessThan(1.6); // 3.0 with the graph cut around the tip
  });

  it('smiles along the zygomatic line, knits the brows and raises the chin without lifting the nose', () => {
    type Surface = {
      mesh: Mesh;
      region: import('three').BufferAttribute;
      scratch: import('three').BufferGeometry;
    };
    const s = (
      runtime as unknown as { surfaceSolver: { surfaces: Surface[] } }
    ).surfaceSolver.surfaces.find((x) => x.mesh.name === 'Head')!;
    const region = s.region,
      rest = Float32Array.from(s.scratch.getAttribute('position').array as Float32Array);
    const near = (px: number, py: number) => {
      let best = 0,
        d = Infinity;
      for (let i = 0; i < region.count; i++) {
        if (region.getZ(i) < 0.004) continue;
        const v = Math.hypot(region.getX(i) - px, region.getY(i) - py) - 0.02 * region.getZ(i);
        if (v < d) {
          d = v;
          best = i;
        }
      }
      return best;
    };
    const corner = near(0.024, -0.068),
      cheek = near(0.032, -0.022),
      medialBrow = near(0.013, 0.019),
      ala = near(0.016, -0.04),
      chin = near(0, -0.104);
    const move = (aus: Record<string, number>, i: number) => {
      runtime.resetAll();
      for (const [id, v] of Object.entries(aus)) runtime.setAU(id, v);
      const p = s.scratch.getAttribute('position').array as Float32Array;
      return [0, 1, 2].map((k) => (p[i * 3 + k]! - rest[i * 3 + k]!) * 1000);
    };
    // AU12: the corner lifts 4.5-6 mm on a 42-48 degree up-and-out arc, wrapping back, and outruns the cheek above.
    const [cx, cy, cz] = move({ AU12: 1 }, corner);
    expect(cy!).toBeGreaterThan(4.5);
    expect(cy!).toBeLessThan(6);
    const angle = (Math.atan2(cy!, cx!) * 180) / Math.PI;
    expect(angle).toBeGreaterThan(42);
    expect(angle).toBeLessThan(48);
    expect(cz!).toBeLessThan(-0.5);
    expect(Math.hypot(...move({ AU12: 1 }, corner))).toBeGreaterThan(
      Math.hypot(...move({ AU12: 1 }, cheek)) + 1,
    );
    // AU4: the medial brows come down and together (toward the midline, x > 0 side).
    const [bx, by] = move({ AU4: 1 }, medialBrow);
    expect(by!).toBeLessThan(-2);
    expect(bx!).toBeLessThan(-1.5);
    // AU17: the chin boss rises; the alar base stays (not carried up through the cheeks).
    expect(move({ AU17: 1 }, chin)[1]!).toBeGreaterThan(3);
    expect(Math.hypot(...move({ AU17: 1 }, ala))).toBeLessThan(0.6);
    expect(Math.hypot(...move({ AU18: 1 }, ala))).toBeLessThan(0.6);
  });

  it('keeps the nose and upper lip whole under the 11-AU stress pose (cartilage, antagonists, regional budget)', () => {
    type Surface = {
      mesh: Mesh;
      region: import('three').BufferAttribute;
      scratch: import('three').BufferGeometry;
    };
    const s = (
      runtime as unknown as { surfaceSolver: { surfaces: Surface[] } }
    ).surfaceSolver.surfaces.find((x) => x.mesh.name === 'Head')!;
    const region = s.region,
      rest = Float32Array.from(s.scratch.getAttribute('position').array as Float32Array);
    const near = (px: number, py: number, zMin: number) => {
      let best = 0,
        d = Infinity;
      for (let i = 0; i < region.count; i++) {
        if (region.getZ(i) < zMin) continue;
        const v = Math.hypot(region.getX(i) - px, region.getY(i) - py) - 0.02 * region.getZ(i);
        if (v < d) {
          d = v;
          best = i;
        }
      }
      return best;
    };
    const tip = near(0, -0.036, 0.03),
      columella = near(0, -0.044, 0.03),
      ala = near(0.016, -0.04, 0.015),
      upperLip = near(0, -0.058, 0.02);
    for (const [id, v] of Object.entries({
      AU1: 0.5,
      AU2: 1,
      AU4: 1,
      AU6: 1,
      AU12: 1,
      AU13: 1,
      AU18: 1,
      AU20: 1,
      AU21: 1,
      AU22: 1,
      AU23: 1,
    }))
      runtime.setAU(id, v);
    const p = s.scratch.getAttribute('position').array as Float32Array;
    const moved = (i: number) =>
      Math.hypot(
        p[i * 3]! - rest[i * 3]!,
        p[i * 3 + 1]! - rest[i * 3 + 1]!,
        p[i * 3 + 2]! - rest[i * 3 + 2]!,
      ) * 1000;
    expect(moved(tip)).toBeLessThan(1.2);
    expect(moved(columella)).toBeLessThan(1.2); // r77: 3.6 and 7.0 mm
    expect(moved(ala)).toBeLessThan(1.8); // r77: 7.7 mm
    expect(moved(upperLip)).toBeLessThan(4); // r77: 5.7 mm, a shelf over the gums
    expect(runtime.getDeformationDiagnostics().invertedTriangles).toBeLessThanOrEqual(4); // r77: 58
  });

  it('keeps visible skin from folding into short edges in the cheek raiser, the smile and the brow lowerer', () => {
    // The lid sphere pulls raised lid skin back only partly (a full pull folded the canthal skin under AU6), and the
    // smile's corner pull relaxes the hidden corner lining; edges under 0.45 of their rest length stay off the skin.
    type Surface = {
      mesh: Mesh;
      scratch: import('three').BufferGeometry;
      dynamics: { hidden: Uint8Array; graph: { canon: Uint32Array } };
    };
    const s = (
      runtime as unknown as { surfaceSolver: { surfaces: Surface[] } }
    ).surfaceSolver.surfaces.find((x) => x.mesh.name === 'Head')!;
    const index = s.mesh.geometry.index!,
      rest = Float32Array.from(s.scratch.getAttribute('position').array as Float32Array);
    const hidden = (i: number) => s.dynamics.hidden[s.dynamics.graph.canon[i]!] === 1;
    const short = (aus: Record<string, number>) => {
      runtime.resetAll();
      for (const [id, v] of Object.entries(aus)) runtime.setAU(id, v);
      const p = s.scratch.getAttribute('position').array as Float32Array;
      let visible = 0,
        inside = 0;
      for (let k = 0; k < index.count; k += 3)
        for (let e = 0; e < 3; e++) {
          const a = index.getX(k + e),
            b = index.getX(k + ((e + 1) % 3));
          const l0 = Math.hypot(
            rest[a * 3]! - rest[b * 3]!,
            rest[a * 3 + 1]! - rest[b * 3 + 1]!,
            rest[a * 3 + 2]! - rest[b * 3 + 2]!,
          );
          if (l0 < 1e-6) continue;
          if (
            Math.hypot(
              p[a * 3]! - p[b * 3]!,
              p[a * 3 + 1]! - p[b * 3 + 1]!,
              p[a * 3 + 2]! - p[b * 3 + 2]!,
            ) /
              l0 >=
            0.45
          )
            continue;
          if (hidden(a) && hidden(b)) inside++;
          else visible++;
        }
      return { visible, inside };
    };
    // r80: with the resting lid height two sub-0.2 mm edges at the inner lower-lid corner pass under 0.45.
    expect(short({ AU6: 1 }).visible).toBeLessThanOrEqual(2);
    expect(short({ AU4: 1 }).visible).toBe(0);
    expect(short({ AU12: 1 })).toMatchObject({ visible: 0 });
    expect(short({ AU12: 1 }).inside).toBeLessThan(20); // 32 before the lining relaxation
    expect(short({ AU6: 1, AU12: 1 }).visible).toBeLessThan(16);
    // r79: the regional ceilings, the feathered nasal hold and the chin core stay off the skin under stacked AUs.
    const stress = short({
      AU1: 0.5,
      AU2: 1,
      AU4: 1,
      AU6: 1,
      AU12: 1,
      AU13: 1,
      AU18: 1,
      AU20: 1,
      AU21: 1,
      AU22: 1,
      AU23: 1,
    });
    const openSmile = short({ AU6: 1, AU12: 1, AU25: 1, AU26: 1 }),
      disgust = short({ AU9: 1, AU10: 1, AU15: 1 });
    expect(stress.visible).toBeLessThan(40); // 92 with the r79 upper-lip and cheek ceilings first drawn across the lip line
    expect(openSmile.visible).toBeLessThan(12);
    expect(disgust.visible).toBe(0);
  });

  it('keeps the corrected neutral chin on the mandible core while other AUs act', () => {
    // r78 rebuilt the rigid core from the bare rest, so the faired chin (neutral and lip corrections) was thrown away
    // wherever the core weight was 1 and its two knobs came back.
    type Surface = {
      mesh: Mesh;
      scratch: import('three').BufferGeometry;
      rest: import('three').BufferAttribute;
      core: Float32Array;
      neutralCorrection: Float32Array;
      lipCorrection: Float32Array;
      region: import('three').BufferAttribute;
    };
    const s = (
      runtime as unknown as { surfaceSolver: { surfaces: Surface[] } }
    ).surfaceSolver.surfaces.find((x) => x.mesh.name === 'Head')!;
    const chin: number[] = [];
    for (let i = 0; i < s.core.length; i++) {
      const corr = Math.hypot(
        s.lipCorrection[i * 3]!,
        s.lipCorrection[i * 3 + 1]!,
        s.lipCorrection[i * 3 + 2]! + s.neutralCorrection[i]!,
      );
      if (s.core[i]! > 0.99 && s.region.getY(i) < -0.09 && corr > 0.0005) chin.push(i);
    }
    expect(chin.length).toBeGreaterThan(20);
    for (const aus of [{ AU1: 1 }, { AU4: 1, AU6: 1 }]) {
      runtime.resetAll();
      for (const [id, v] of Object.entries(aus)) runtime.setAU(id, v);
      const p = s.scratch.getAttribute('position').array as Float32Array;
      let worst = 0;
      for (const i of chin) {
        const ex = s.rest.getX(i) + s.lipCorrection[i * 3]!,
          ey = s.rest.getY(i) + s.lipCorrection[i * 3 + 1]!,
          ez = s.rest.getZ(i) + s.lipCorrection[i * 3 + 2]! + s.neutralCorrection[i]!;
        worst = Math.max(worst, Math.hypot(p[i * 3]! - ex, p[i * 3 + 1]! - ey, p[i * 3 + 2]! - ez));
      }
      expect(worst * 1000).toBeLessThan(0.05);
    }
  });

  it('opens AU27 as a pointed oval: the lips meet at the corners, the teeth show, AU28 at 0 changes nothing (r84)', () => {
    runtime.unloadHead();
    const release = configurePortraitMaterials(model.scene, null);
    runtime.loadHead(model.scene, contract);
    try {
      type Surface = {
        mesh: Mesh;
        region: import('three').BufferAttribute;
        rest: import('three').BufferAttribute;
        scratch: import('three').BufferGeometry;
        targets: [string, import('three').BufferAttribute][];
        lipParting: import('three').BufferAttribute;
        oralInterior: Float32Array;
      };
      const s = (
        runtime as unknown as { surfaceSolver: { surfaces: Surface[] } }
      ).surfaceSolver.surfaces.find((x) => x.mesh.name === 'Head')!;
      const part = s.lipParting;
      const rendered = new Set(s.mesh.geometry.index!.array);
      // Lip gap (mm) per 2 mm of |x|: lowest upper-lip rim against highest lower-lip rim, front skin only.
      const gaps = () => {
        const p = s.scratch.getAttribute('position'),
          out: number[] = [];
        for (let b = 0; b <= 12; b++) {
          let up = Infinity,
            lo = -Infinity;
          for (let i = 0; i < s.region.count; i++) {
            const ax = Math.abs(s.region.getX(i)),
              y = s.region.getY(i);
            if (
              !rendered.has(i) ||
              s.oralInterior[i]! > 0.5 ||
              Math.abs(ax - b * 0.002) > 0.001 ||
              s.region.getZ(i) < 0.008 ||
              y < -0.085 ||
              y > -0.05
            )
              continue;
            const py = part.getY(i);
            if (py > 1e-5) up = Math.min(up, p.getY(i));
            if (py < -1e-5) lo = Math.max(lo, p.getY(i));
          }
          out.push(Math.max(0, (up - lo) * 1000));
        }
        return out;
      };
      runtime.setAU('AU27', 1);
      const open = gaps();
      // Use the immutable seam, not a refined AU25 delta whose sign can change
      // after smoothing. Assert a progressively narrowing aperture relative to
      // its central opening; the actual commissure must close below 1 mm.
      expect(open[0]).toBeGreaterThan(15);
      // The retained buccal wall makes a rounded oval, not the old deleted
      // triangle's artificial parabola. Half-width at 18 mm must be below half
      // the central height, narrowing to a closed seam at the actual corner.
      expect(open[9]).toBeLessThan(open[0]! * 0.5);
      expect(open[10]).toBeLessThan(open[0]! * 0.25);
      expect(open[11]).toBeLessThan(open[0]! * 0.1);
      expect(open[12]).toBeLessThan(1);
      for (let b = 1; b <= 12; b++) expect(open[b]!).toBeLessThanOrEqual(open[b - 1]! + 0.4); // no step back open
      const posed = Float32Array.from(s.scratch.getAttribute('position').array as Float32Array);
      runtime.setAU('AU28', 0);
      expect(Array.from(s.scratch.getAttribute('position').array as Float32Array)).toEqual(
        Array.from(posed),
      );
      // Teeth: the lower arch and the enamel light come back with the jaw, not only with parted lips.
      const teeth = model.scene.getObjectByName('GEO-Teeth') as Mesh;
      const stub = {
        vertexShader: '#include <common>',
        fragmentShader: '#include <common>',
        uniforms: {} as Record<string, { value: number }>,
      };
      (teeth.material as MeshPhysicalMaterial).onBeforeCompile(stub as never, null as never);
      expect(stub.uniforms['facsJawDrop']!.value).toBe(1);
      runtime.resetAll();
      runtime.setAU('AU25', 1);
      expect(stub.uniforms['facsJawDrop']!.value).toBe(0);
    } finally {
      runtime.unloadHead();
      release();
    }
  });

  it('keeps adjacent inner-lip vertices on the same jaw owner despite spatial mirror pairs (r84)', () => {
    type Surface = {
      mesh: Mesh;
      rest: import('three').BufferAttribute;
      jawMask: Float32Array;
      oralInterior: Float32Array;
      lipParting: import('three').BufferAttribute;
      targets: [string, import('three').BufferAttribute][];
    };
    const s = (
      runtime as unknown as { surfaceSolver: { surfaces: Surface[] } }
    ).surfaceSolver.surfaces.find((s) => s.mesh.name === 'Head')!;
    const part = s.lipParting;
    const idx = s.mesh.geometry.index!;
    let checked = 0,
      worst = 0;
    for (let k = 0; k < idx.count; k += 3)
      for (let e = 0; e < 3; e++) {
        const a = idx.getX(k + e),
          b = idx.getX(k + ((e + 1) % 3));
        if (
          Math.min(s.oralInterior[a]!, s.oralInterior[b]!) < 0.99 ||
          Math.min(Math.abs(part.getY(a)), Math.abs(part.getY(b))) < 1e-7 ||
          part.getY(a) * part.getY(b) < 0
        )
          continue;
        const distance = Math.hypot(
          s.rest.getX(a) - s.rest.getX(b),
          s.rest.getY(a) - s.rest.getY(b),
          s.rest.getZ(a) - s.rest.getZ(b),
        );
        if (distance < 0.00001 || distance > 0.001) continue;
        checked++;
        worst = Math.max(worst, Math.abs(s.jawMask[a]! - s.jawMask[b]!));
      }
    expect(checked).toBeGreaterThan(100);
    // A sub-millimetre mucosal edge must not acquire half a jaw's travel
    // from a mirror pairing across the upper/lower parting (before: 0.309).
    expect(worst).toBeLessThan(0.08);
  });

  it('preserves the source lip-to-commissure topology without cutting new oral boundaries (r84)', () => {
    type Surface = {
      mesh: Mesh;
      source: import('three').BufferGeometry;
      region: import('three').BufferAttribute;
    };
    const s = (
      runtime as unknown as { surfaceSolver: { surfaces: Surface[] } }
    ).surfaceSolver.surfaces.find((s) => s.mesh.name === 'Head')!;
    const edges = (geometry: import('three').BufferGeometry) => {
      const p = s.source.getAttribute('position'),
        canonical: number[] = [],
        positions = new Map<string, number>();
      for (let i = 0; i < p.count; i++) {
        const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e7)).join(',');
        const first = positions.get(key) ?? i;
        positions.set(key, first);
        canonical.push(first);
      }
      const counts = new Map<string, number>(),
        index = geometry.index!;
      for (let k = 0; k < index.count; k += 3)
        for (let e = 0; e < 3; e++) {
          const a = canonical[index.getX(k + e)]!,
            b = canonical[index.getX(k + ((e + 1) % 3))]!;
          if (
            a === b ||
            ![a, b].every(
              (i) =>
                Math.abs(s.region.getX(i)) < 0.032 &&
                s.region.getY(i) > -0.092 &&
                s.region.getY(i) < -0.045 &&
                s.region.getZ(i) > -0.015,
            )
          )
            continue;
          const key = `${Math.min(a, b)},${Math.max(a, b)}`;
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      return [...counts].filter(([, count]) => count === 1).map(([key]) => key);
    };
    expect(edges(s.source)).toHaveLength(0);
    expect(edges(s.mesh.geometry)).toHaveLength(0);
  });

  it('keeps the connected inner commissure from acquiring a discontinuous jaw displacement (r84)', () => {
    type Surface = {
      mesh: Mesh;
      region: import('three').BufferAttribute;
      rest: import('three').BufferAttribute;
      scratch: import('three').BufferGeometry;
      oralInterior: Float32Array;
    };
    const s = (
      runtime as unknown as { surfaceSolver: { surfaces: Surface[] } }
    ).surfaceSolver.surfaces.find((s) => s.mesh.name === 'Head')!;
    const index = s.mesh.geometry.index!,
      edges = new Set<string>();
    let worst = 0,
      checked = 0;
    runtime.setAU('AU27', 1);
    const posed = s.scratch.getAttribute('position');
    for (let k = 0; k < index.count; k += 3)
      for (let e = 0; e < 3; e++) {
        const a = index.getX(k + e),
          b = index.getX(k + ((e + 1) % 3));
        const key = `${Math.min(a, b)},${Math.max(a, b)}`;
        if (edges.has(key)) continue;
        edges.add(key);
        if (
          ![a, b].every(
            (i) =>
              Math.abs(s.region.getX(i)) > 0.014 &&
              Math.abs(s.region.getX(i)) < 0.024 &&
              s.region.getY(i) > -0.075 &&
              s.region.getY(i) < -0.06 &&
              s.region.getZ(i) > 0.002 &&
              s.region.getZ(i) < 0.018 &&
              s.oralInterior[i]! > 0.5,
          )
        )
          continue;
        const length = (p: typeof posed) =>
          Math.hypot(p.getX(a) - p.getX(b), p.getY(a) - p.getY(b), p.getZ(a) - p.getZ(b));
        const restLength = length(s.rest);
        if (restLength < 0.0001) continue;
        checked++;
        worst = Math.max(worst, length(posed) / restLength);
      }
    expect(checked).toBeGreaterThan(3000);
    // Before: 93.86x across an authored edge; retaining its face alone still
    // left a 12.38x jump. This checks the full connected lining, not an empty ray.
    expect(worst).toBeLessThan(10);
  });

  it('selects the actual tongue including its root, never the mandibular gingiva (r84)', () => {
    const teeth = model.scene.getObjectByName('GEO-Teeth') as Mesh;
    const mask = tongueVertices(teeth.geometry);
    const rest = semanticRest(teeth.geometry);
    const ids = Array.from(mask.keys()).filter((i) => mask[i] === 1);
    expect(ids).toHaveLength(476);
    expect(Math.min(...ids.map((i) => rest.getZ(i)))).toBeLessThan(-0.045);
    const p = new Vector3();
    const before = ids.map((i) => teeth.getVertexPosition(i, p).clone());
    runtime.setAU('AU19', 1);
    const travel = ids.map((i, k) => teeth.getVertexPosition(i, p).z - before[k]!.z);
    expect(Math.max(...travel)).toBeGreaterThan(0.015);
  });

  it('translates the mandible without folding the contacting lip envelope (r84)', () => {
    for (const id of ['AU29', 'AU30'])
      for (const v of [0.25, 0.5, 0.75, 1]) {
        runtime.resetAll();
        runtime.setAU(id, v);
        expect(runtime.getDeformationDiagnostics().invertedTriangles, `${id} ${v}`).toBe(0);
      }
  });

  it('drives every supplemental action on actual geometry or eye/head transforms and resets without drift (r84)', async () => {
    const actions = runtime.getCapabilities().aus.filter((au) => au.driver === 'PROCEDURAL');
    expect(actions).toHaveLength(27);
    const sample = () => {
      model.scene.updateMatrixWorld(true);
      const values: number[] = [];
      const p = new Vector3();
      model.scene.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        const count = node.geometry.getAttribute('position').count;
        for (let i = 0; i < count; i += 3) {
          node.getVertexPosition(i, p).applyMatrix4(node.matrixWorld);
          values.push(p.x, p.y, p.z);
        }
      });
      return values;
    };
    const neutral = sample();
    for (const au of actions) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      runtime.setAU(au.id, 0);
      expect(sample(), `${au.id} explicit zero`).toEqual(neutral);
      if (au.sideSupport === 'UNILATERAL_ONLY') runtime.setAUSide(au.id, 1, 0);
      else runtime.setAU(au.id, 1);
      const moved = sample();
      expect(moved.every(Number.isFinite), au.id).toBe(true);
      expect(
        moved.reduce((max, v, i) => Math.max(max, Math.abs(v - neutral[i]!)), 0),
        au.id,
      ).toBeGreaterThan(0.0002);
      runtime.resetAll();
      expect(sample(), `${au.id} reset`).toEqual(neutral);
    }
  }, 90_000);

  it('ships the r82 asset: doubled lashes that still follow the lids, and a reference pore tile', () => {
    const lashes = model.scene.getObjectByName('GEO-Eyelashes') as Mesh,
      count = lashes.geometry.getAttribute('position').count;
    expect(count % 15).toBe(0); // 15-vertex tubes, as the lash-line and width code expects
    expect(count / 15).toBe(616); // 310 before the r82 pipeline
    expect(Object.keys(lashes.morphTargetDictionary ?? {})).toHaveLength(31);
    const before = lashes.getVertexPosition(count - 15, new Vector3()); // a new lash's root
    runtime.setAU('AU43', 1);
    expect(lashes.getVertexPosition(count - 15, new Vector3()).distanceTo(before)).toBeGreaterThan(
      0.0002,
    );
    expect(atob(SKIN_PORE_TILE_BASE64)).toHaveLength(SKIN_PORE_TILE_SIZE ** 2);
  });

  it('rests the upper lids over the top of the iris, closes from there and lifts them with AU5', () => {
    // r80: the reference's relaxed lids sit 20 % of the way to closed. The canonical weights stay as authored; the
    // drawn ones carry the posture.
    const head = model.scene.getObjectByName('Head') as Mesh,
      drawn = (name: string) => head.morphTargetInfluences![head.morphTargetDictionary![name]!]!;
    const lidY = () => {
      // Upper-lid skin over the left pupil (semantic x 28.4 mm, 2-6 mm above the eye line).
      const region = semanticRest(head.geometry);
      let y = 0,
        count = 0;
      for (let i = 0; i < region.count; i++)
        if (
          Math.abs(region.getX(i) - 0.0284) < 0.004 &&
          region.getY(i) > 0.002 &&
          region.getY(i) < 0.006 &&
          region.getZ(i) > 0.005
        ) {
          y += head.getVertexPosition(i, new Vector3()).y;
          count++;
        }
      expect(count).toBeGreaterThan(5);
      return y / count;
    };
    expect(runtime.getMorphState()['EyeClose_L']).toBe(0);
    expect(drawn('EyeClose_L')).toBeCloseTo(RESTING_LID_CLOSURE, 6);
    expect(drawn('EyeClose_R')).toBeCloseTo(RESTING_LID_CLOSURE, 6);
    const rest = lidY();
    runtime.setAU('AU5', 1);
    expect(drawn('EyeClose_L')).toBe(0);
    expect(lidY()).toBeGreaterThan(rest + 0.0005); // the raiser opens the eye past its resting height
    runtime.resetAll();
    runtime.setAU('AU43', 0.5);
    expect(runtime.getMorphState()['EyeClose_L']).toBe(0.5);
    expect(drawn('EyeClose_L')).toBeCloseTo(
      RESTING_LID_CLOSURE + (1 - RESTING_LID_CLOSURE) * 0.5,
      6,
    );
    expect(lidY()).toBeLessThan(rest - 0.001);
    runtime.setAU('AU43', 1);
    expect(drawn('EyeClose_L')).toBe(1);
  });

  it('draws the larger eyeball at its partner size about its own centre only while its lid closes', () => {
    const eyes = ['L', 'R'].map((side) => model.scene.getObjectByName(`GEO-Eye-${side}`) as Mesh);
    const centre = (eye: Mesh) => {
      eye.geometry.computeBoundingSphere();
      eye.updateWorldMatrix(true, false);
      return eye.localToWorld(eye.geometry.boundingSphere!.center.clone());
    };
    const before = eyes.map(centre);
    expect(eyes.map((eye) => eye.scale.x)).toEqual([1, 1]); // open eyes untouched
    runtime.setAU('AU43', 1);
    const larger = eyes.find((eye) => eye.scale.x < 1)!;
    expect(larger).toBeDefined();
    expect(larger.scale.x).toBeGreaterThan(0.9); // ~0.55 mm on a 13 mm globe
    expect(eyes.filter((eye) => eye.scale.x === 1)).toHaveLength(1);
    expect(centre(larger).distanceTo(before[eyes.indexOf(larger)]!)).toBeLessThan(1e-6);
    runtime.resetAll();
    expect(larger.scale.x).toBe(1);
    runtime.setAU('AU43', 1);
    runtime.unloadHead();
    expect(larger.scale.x).toBe(1);
    runtime.loadHead(model.scene, contract);
  });
  it('moves both mouth corners alike under symmetric input although the base mesh is off-mirror there', () => {
    const head = model.scene.getObjectByName('Head') as Mesh,
      region = semanticRest(head.geometry);
    const twins = mirrorTwins(head.geometry.getAttribute('uv'), region),
      rest = head.geometry.getAttribute('position').clone();
    const corner: number[] = [];
    for (let i = 0; i < rest.count; i++) {
      const ax = Math.abs(region.getX(i)),
        y = region.getY(i);
      if (
        ax > 0.018 &&
        ax < 0.036 &&
        y > -0.078 &&
        y < -0.052 &&
        region.getZ(i) > 0.008 &&
        twins[i]! >= 0
      )
        corner.push(i);
    }
    expect(corner.length).toBeGreaterThan(50);
    for (const levels of [{ AU12: 1 }, { AU20: 1 }, { AU12: 1, AU26: 1 }]) {
      runtime.resetAll();
      for (const [id, value] of Object.entries(levels)) runtime.setAU(id, value);
      const d = (i: number) =>
        head.getVertexPosition(i, new Vector3()).sub(new Vector3().fromBufferAttribute(rest, i));
      let worst = 0;
      for (const i of corner) {
        const a = d(i),
          b = d(twins[i]!);
        worst = Math.max(worst, Math.hypot(a.x + b.x, a.y - b.y, a.z - b.z));
      }
      expect(worst).toBeLessThan(0.00015); // < 0.15 mm between the two commissures
    }
  });
  it('opens the internal seam into a nondegenerate deep cavity and removes the lining on unload', () => {
    const head = model.scene.getObjectByName('Head') as Mesh;
    const source = (
      runtime as unknown as {
        surfaceSolver: { surfaces: { mesh: Mesh; source: import('three').BufferGeometry }[] };
      }
    ).surfaceSolver.surfaces.find((s) => s.mesh === head)!.source;
    expect(Array.from(head.geometry.index!.array)).toEqual(Array.from(source.index!.array));
    const lining = head.getObjectByName('GEO-FACS-Oral-Lining') as Mesh;
    expect(lining).toBeDefined();
    const p = lining.geometry.getAttribute('position'),
      index = lining.geometry.index!;
    for (let k = 0; k < index.count; k += 3) {
      const a = new Vector3().fromBufferAttribute(p, index.getX(k));
      const b = new Vector3().fromBufferAttribute(p, index.getX(k + 1));
      const c = new Vector3().fromBufferAttribute(p, index.getX(k + 2));
      expect(b.sub(a).cross(c.sub(a)).length()).toBeGreaterThan(1e-10);
    }
    model.scene.updateMatrixWorld(true);
    const origin = lining.localToWorld(new Vector3(0, 0, 0.04));
    const direction = new Vector3(0, 0, -1).transformDirection(lining.matrixWorld);
    const hits = new Raycaster(origin, direction).intersectObject(lining, false);
    expect(hits.length).toBeGreaterThan(0);
    expect(lining.worldToLocal(hits[0]!.point.clone()).z).toBeLessThan(-0.025);
    runtime.unloadHead();
    expect(head.getObjectByName('GEO-FACS-Oral-Lining')).toBeUndefined();
  });
  it('separates actual upper/lower mucosa and restores the repaired neutral without drift', () => {
    const head = model.scene.getObjectByName('Head') as Mesh;
    const rest = head.geometry.getAttribute('position').clone(),
      normal = head.geometry.getAttribute('normal').clone();
    // The drawn neutral (the resting lid height is a morph weight on top of the position attribute).
    const neutral = Array.from({ length: rest.count }, (_, i) =>
      head.getVertexPosition(i, new Vector3()),
    );
    const part = head.geometry.morphAttributes.position![head.morphTargetDictionary!['AU25_B']!]!;
    const upper: number[] = [],
      lower: number[] = [],
      underside: number[] = [];
    for (let i = 0; i < rest.count; i++) {
      const x = rest.getX(i),
        y = rest.getY(i),
        z = rest.getZ(i);
      if (Math.abs(x) < 0.01 && y > -0.085 && y < -0.053 && z > -0.02 && normal.getZ(i) < -0.9) {
        if (part.getY(i) > 0.0003) upper.push(i);
        if (part.getY(i) < -0.001) lower.push(i);
      }
      if (Math.abs(x) < 0.025 && y < -0.122 && y > -0.14 && z < -0.012 && z > -0.035)
        underside.push(i);
    }
    expect(upper.length).toBeGreaterThan(20);
    expect(lower.length).toBeGreaterThan(20);
    expect(underside.length).toBeGreaterThan(5);
    for (const intensity of [0.5, 1]) {
      runtime.setAU('AU26', intensity);
      for (const i of upper) {
        const p = head.getVertexPosition(i, new Vector3());
        // The upper central lining follows the authored continuous jaw field
        // slightly; forcing binary zero here tears it away from the commissure.
        expect(Math.abs(p.y - rest.getY(i))).toBeLessThan(0.0006 * intensity);
        // The anterior inner lip encloses the incisors; forcing it backwards
        // by 6-8 mm caused the cross-surface collision covered by mouth-contact.test.
        if (rest.getZ(i) > 0.008) expect(p.z - rest.getZ(i)).toBeGreaterThan(-0.002 * intensity);
      }
      for (const i of lower) {
        const p = head.getVertexPosition(i, new Vector3());
        // No separate 4 mm floor drop: the lining travels with its lower lip.
        expect(p.y - rest.getY(i)).toBeLessThan(-0.005 * intensity);
        // The anterior inner lip encloses the incisors; forcing it backwards
        // by 6-8 mm caused the cross-surface collision covered by mouth-contact.test.
        if (rest.getZ(i) > 0.008) expect(p.z - rest.getZ(i)).toBeGreaterThan(-0.002 * intensity);
      }
      for (const i of underside)
        expect(rest.getY(i) - head.getVertexPosition(i, new Vector3()).y).toBeLessThan(0.0045);
      runtime.resetAll();
      for (let i = 0; i < rest.count; i++)
        expect(head.getVertexPosition(i, new Vector3()).distanceTo(neutral[i]!)).toBeLessThan(1e-8);
    }
  });
  it('limits relaxed jaw drop and soft-tissue strain while keeping neck and flank triangles oriented', () => {
    const head = model.scene.getObjectByName('Head') as Mesh;
    const rest = head.geometry.getAttribute('position');
    const normal = head.geometry.getAttribute('normal');
    const closest = (target: readonly number[]) => {
      let best = Infinity,
        id = -1;
      for (let i = 0; i < rest.count; i++) {
        if (normal.getZ(i) < 0.3 || rest.getZ(i) < 0) continue;
        const d =
          (rest.getX(i) - target[0]!) ** 2 +
          (rest.getY(i) - target[1]!) ** 2 +
          (rest.getZ(i) - target[2]!) ** 2;
        if (d < best) {
          best = d;
          id = i;
        }
      }
      expect(id).toBeGreaterThanOrEqual(0);
      return id;
    };
    const ids = [
      [0, -0.106, 0.012],
      [0, -0.091, 0.02],
      [0.025, -0.1, 0.012],
      [-0.025, -0.1, 0.012],
    ].map(closest);
    const neutral = ids.map((i) => new Vector3().fromBufferAttribute(rest, i));
    const index = head.geometry.index!;
    const neck: number[][] = [];
    for (let i = 0; i < index.count; i += 3) {
      const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const center = tri
        .reduce((p, j) => p.add(new Vector3().fromBufferAttribute(rest, j)), new Vector3())
        .divideScalar(3);
      const atNeck =
        center.y > -0.19 &&
        center.y < -0.098 &&
        center.z > -0.07 &&
        center.z < 0.01 &&
        Math.abs(center.x) < 0.075;
      const atFlank =
        center.y > -0.13 &&
        center.y < -0.07 &&
        center.z > -0.06 &&
        center.z < 0.03 &&
        Math.abs(center.x) > 0.025 &&
        Math.abs(center.x) < 0.075;
      if (atNeck || atFlank) neck.push(tri);
    }
    const cross = (points: Vector3[]) =>
      points[1]!.clone().sub(points[0]!).cross(points[2]!.clone().sub(points[0]!));
    const restNeck = neck.map((tri) =>
      cross(tri.map((i) => new Vector3().fromBufferAttribute(rest, i))),
    );
    for (const value of [0.25, 0.5, 0.75, 1]) {
      runtime.setAU('AU26', value);
      const posed = ids.map((i) => head.getVertexPosition(i, new Vector3()));
      const delta = posed[0]!.clone().sub(neutral[0]!);
      expect(delta.y).toBeLessThan(0);
      expect(-delta.y).toBeLessThanOrEqual(0.00901);
      expect(delta.z).toBeLessThanOrEqual(1e-8);
      expect(Math.abs(delta.z / delta.y)).toBeLessThanOrEqual(0.15);
      for (let j = 1; j < ids.length; j++)
        expect(
          Math.abs(posed[j]!.distanceTo(posed[0]!) - neutral[j]!.distanceTo(neutral[0]!)),
        ).toBeLessThan(neutral[j]!.distanceTo(neutral[0]!) * 0.1);
      const reversed = neck.filter(
        (tri, j) =>
          cross(tri.map((i) => head.getVertexPosition(i, new Vector3()))).dot(restNeck[j]!) < 0,
      );
      expect(reversed).toHaveLength(0);
    }
  });
  it('moves real lower teeth rigidly with compensated TMJ travel while retaining fixed upper teeth', () => {
    const teeth = model.scene.getObjectByName('GEO-Teeth') as Mesh;
    // The solver rewrites the drawing buffer every pose; retain the actual neutral.
    const rest = teeth.geometry.getAttribute('position').clone();
    const jaw = teeth.geometry.morphAttributes.position![teeth.morphTargetDictionary!['AU26_B']!]!;
    const moving: number[] = [],
      fixed: number[] = [];
    for (let i = 0; i < rest.count; i++) {
      const distance = Math.hypot(jaw.getX(i), jaw.getY(i), jaw.getZ(i));
      if (distance > 0.001) moving.push(i);
      else if (distance < 1e-8) fixed.push(i);
    }
    expect(moving.length).toBeGreaterThan(100);
    expect(fixed.length).toBeGreaterThan(100);
    const ids = [moving[0]!, moving[Math.floor(moving.length / 2)]!, moving.at(-1)!];
    const neutral = ids.map((i) => new Vector3().fromBufferAttribute(rest, i));
    const upper = new Vector3().fromBufferAttribute(rest, fixed[0]!);
    for (const value of [0.25, 0.5, 0.75, 1]) {
      runtime.setAU('AU26', value);
      const posed = ids.map((i) => teeth.getVertexPosition(i, new Vector3()));
      // The dental arch retains one rigid rotation; its translation is fitted
      // to the lip contact frame instead of inheriting the chin's forward glide.
      const angle = CF01_ANATOMY.jaw26Radians * tension(value);
      for (let i = 1; i < ids.length; i++) {
        const delta = neutral[i]!.clone().sub(neutral[0]!);
        const expected = new Vector3(
          delta.x,
          Math.cos(angle) * delta.y - Math.sin(angle) * delta.z,
          Math.sin(angle) * delta.y + Math.cos(angle) * delta.z,
        );
        expect(posed[i]!.clone().sub(posed[0]!).distanceTo(expected)).toBeLessThan(1e-7);
      }
      for (const i of moving) {
        // Front crowns only; the embedded roots rotate farther behind the gum.
        if (
          Math.abs(rest.getX(i)) > 0.009 ||
          rest.getZ(i) < 0.012 ||
          rest.getY(i) < -0.068 ||
          rest.getY(i) > -0.06
        )
          continue;
        const displacement = teeth
          .getVertexPosition(i, new Vector3())
          .sub(new Vector3().fromBufferAttribute(rest, i));
        expect(displacement.y).toBeLessThan(0);
        expect(displacement.z).toBeLessThan(0.001);
        expect(displacement.z).toBeGreaterThan(-0.003);
      }
      expect(posed[0]!.distanceTo(posed[1]!)).toBeCloseTo(neutral[0]!.distanceTo(neutral[1]!), 7);
      expect(teeth.getVertexPosition(fixed[0]!, new Vector3()).distanceTo(upper)).toBeLessThan(
        1e-8,
      );
    }
  });
  it('uses effective secondary weights on the actual mesh without changing saved input, with mute precedence', () => {
    runtime.setSimulationOptions({ secondaryCoupling: true, symmetryLocked: false });
    runtime.setAU('AU12', 1);
    expect(runtime.getAUState()['AU6']).toEqual({ left: 0, right: 0 });
    expect(runtime.getEffectiveAUState()['AU6']!.left).toBeCloseTo(0.45);
    expect(runtime.getMorphState()['AU6_L']).toBeCloseTo(0.45);
    expect(runtime.getMorphState()['AU12_R']).toBeCloseTo(0.94);
    runtime.applyFacialState({
      ...emptyFacialState,
      activeAUs: [{ code: 'AU12', intensity: 1, laterality: null }],
      mutedAUs: ['AU6'],
    });
    expect(runtime.getEffectiveAUState()['AU6']).toEqual({ left: 0, right: 0 });
    expect(runtime.getEffectiveAUState()['AU7']!.right).toBeCloseTo(0.35);
    runtime.resetAll();
    expect(Object.values(runtime.getMorphState()).every((value) => value === 0)).toBe(true);
  });
  it('loads short hair geometry with the appropriate material and no facial morph bindings', () => {
    const strands = model.scene.getObjectByName('GEO-Reference-Short-Strands');
    const hair = strands ?? model.scene.getObjectByName('GEO-Hair');
    if (!(hair instanceof Mesh) || !(hair.material instanceof MeshStandardMaterial))
      throw new Error('Missing short hair geometry');
    expect(hair.morphTargetDictionary).toBeUndefined();
    if (strands) {
      // Tapered mesh fibres have real silhouettes, so they need no alpha atlas.
      expect(hair.material.transparent).toBe(false);
      expect(hair.material.opacity).toBe(1);
      expect(hair.material.metalness).toBe(0);
      expect(hair.material.color.getHex()).toBeLessThan(0x303030);
      expect(hair.geometry.index?.count).toBeGreaterThan(100000);
    } else {
      expect(hair.material.map).not.toBeNull();
      expect(hair.material.alphaTest).toBeGreaterThan(0);
    }
    expect(hair.geometry.getAttribute('position').count).toBeGreaterThan(40000);
  });
  it('moves the eyebrow cards with the brow skin', () => {
    const brows = model.scene.getObjectByName('GEO-Eyebrows');
    if (!(brows instanceof Mesh) || !brows.morphTargetDictionary) throw new Error('Missing brows');
    for (const name of ['AU1_B', 'AU2_B', 'AU4_B'])
      expect(brows.morphTargetDictionary[name]).toBeDefined();
    runtime.setAU('AU1', 1);
    expect(brows.morphTargetInfluences?.[brows.morphTargetDictionary['AU1_B']!]).toBe(1);
  });
  it('retains subdued oral highlights through GLB export and the actual Three loader', () => {
    // Teeth, gums and tongue are one MetaHuman mesh. Strong dielectric highlights over occluded
    // diffuse colour made the earlier CF01 tongue look gray-white.
    const mesh = model.scene.getObjectByName('GEO-Teeth');
    if (!(mesh instanceof Mesh)) throw new Error('Missing GEO-Teeth');
    expect(mesh.material).toBeInstanceOf(MeshPhysicalMaterial);
    const material = mesh.material as MeshPhysicalMaterial;
    expect(material.specularIntensity).toBeGreaterThan(0);
    expect(material.specularIntensity).toBeLessThanOrEqual(0.3);
    expect(material.map).not.toBeNull();
    expect(material.vertexColors).toBe(true);
    expect(mesh.morphTargetDictionary?.['AU26_B']).toBeDefined();
  });
  it('loads a smooth optical surface from the exported eye material', () => {
    for (const side of ['L', 'R']) {
      const eye = model.scene.getObjectByName(`GEO-Eye-${side}`);
      if (!(eye instanceof Mesh) || !(eye.material instanceof MeshPhysicalMaterial))
        throw new Error('Missing optical eye material');
      if (eye.material.clearcoat === 0) {
        // The reference-fitted eye uses the wet dielectric surface directly,
        // avoiding a second broad reflection from the old clearcoat layer.
        expect(eye.material.ior).toBeCloseTo(1.376, 5);
        expect(eye.material.roughness).toBeCloseTo(0.09, 5);
      } else {
        expect(eye.material.clearcoat).toBeCloseTo(0.9, 5);
        expect(eye.material.clearcoatRoughness).toBeCloseTo(0.06, 5);
      }
    }
  });
  it('keeps the skin colour and normal maps on the same finite UV coordinates', () => {
    const head = model.scene.getObjectByName('Head');
    if (!(head instanceof Mesh) || !(head.material instanceof MeshStandardMaterial))
      throw new Error('Missing production skin');
    const { map, normalMap } = head.material;
    if (!map || !normalMap) throw new Error('Missing production skin maps');
    expect(map.channel).toBe(normalMap.channel);
    const attribute = (channel: number) =>
      head.geometry.getAttribute(channel ? `uv${channel}` : 'uv');
    const color = attribute(map.channel);
    const normal = attribute(normalMap.channel);
    expect(color.count).toBe(normal.count);
    for (let i = 0; i < color.count; i++) {
      expect(Number.isFinite(color.getX(i)) && Number.isFinite(color.getY(i))).toBe(true);
    }
  });
  it('ships real oral occlusion in the vertex color channel used by Three', () => {
    for (const name of ['Head', 'GEO-Teeth']) {
      const mesh = model.scene.getObjectByName(name);
      if (!(mesh instanceof Mesh)) throw new Error(`Missing ${name}`);
      const colors = mesh.geometry.attributes['color'];
      if (!colors) throw new Error(`Missing visible vertex occlusion on ${name}`);
      let darkest = 1;
      let unshaded = 0;
      for (let i = 0; i < colors.count; i++) {
        darkest = Math.min(darkest, colors.getX(i));
        if (colors.getX(i) > 0.999) unshaded++;
      }
      // An earlier CF01 export shipped a white COLOR_0 and the real AO in COLOR_1.
      expect(darkest).toBeLessThan(name === 'Head' ? 0.2 : 0.6);
      // Head COLOR_0 only darkens the mouth interior and the scalp under the hair cards; the face stays unshaded.
      if (name === 'Head') expect(unshaded / colors.count).toBeGreaterThan(0.65);
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials)
        expect('vertexColors' in material && material.vertexColors).toBe(true);
    }
  });
  it('parts either lip side consistently without the inherited right-side deformation', () => {
    // Followers (lashes, brows) also carry EyeClose targets; the head is named.
    const found = model.scene.getObjectByName('Head');
    const head = found instanceof Mesh ? found : undefined;
    if (!head?.morphTargetDictionary) throw new Error('No head');
    const attributes = head.geometry.morphAttributes['position']!;
    const left = attributes[head.morphTargetDictionary['AU25_L']!]!;
    const right = attributes[head.morphTargetDictionary['AU25_R']!]!;
    const bilateral = attributes[head.morphTargetDictionary['AU25_B']!]!;
    head.geometry.computeBoundingBox();
    const width = head.geometry.boundingBox!.getSize(new Vector3()).x;
    let residual = 0;
    for (let i = 0; i < left.count; i++) {
      residual = Math.max(
        residual,
        new Vector3()
          .fromBufferAttribute(left, i)
          .add(new Vector3().fromBufferAttribute(right, i))
          .sub(new Vector3().fromBufferAttribute(bilateral, i))
          .length(),
      );
    }
    // Source v1 fails at 2.13% of head width. Allow float32 export rounding only.
    expect(residual / width).toBeLessThan(1e-6);
  });
  it('keeps lip pressing out of the outer cheek instead of extending the seal across it', () => {
    // Followers (lashes, brows) also carry EyeClose targets; the head is named.
    const found = model.scene.getObjectByName('Head');
    const head = found instanceof Mesh ? found : undefined;
    if (!head?.morphTargetDictionary) throw new Error('No head');
    const positions = head.geometry.attributes['position']!;
    const press =
      head.geometry.morphAttributes['position']![head.morphTargetDictionary['AU24_B']!]!;
    head.geometry.computeBoundingBox();
    const width = head.geometry.boundingBox!.getSize(new Vector3()).x;
    let outside = 0;
    for (let i = 0; i < positions.count; i++) {
      if (Math.abs(positions.getX(i)) > width * 0.16)
        outside = Math.max(outside, new Vector3().fromBufferAttribute(press, i).length());
    }
    expect(outside / width).toBeLessThan(1e-6);
  });
  it('ships centered eye pivots aligned to world axes and keeps eye centers fixed throughout gaze and reset', () => {
    model.scene.updateMatrixWorld(true);
    const eyes = ['L', 'R'].map((side) => {
      const pivot = model.scene.getObjectByName(`FACS_EyePivot_${side}`);
      const eye = model.scene.getObjectByName(`GEO-Eye-${side}`);
      if (!pivot || !(eye instanceof Mesh)) throw new Error(`Missing shipped eye/pivot ${side}`);
      expect(pivot.getObjectByName(eye.name)).toBe(eye);
      const worldRotation = pivot.getWorldQuaternion(new Quaternion());
      expect(
        new Vector3(0, 1, 0).applyQuaternion(worldRotation).distanceTo(new Vector3(0, 1, 0)),
      ).toBeLessThan(1e-6);
      expect(
        new Vector3(0, 0, 1).applyQuaternion(worldRotation).distanceTo(new Vector3(0, 0, 1)),
      ).toBeLessThan(1e-6);
      eye.geometry.computeBoundingBox();
      const localCenter = eye.geometry.boundingBox!.getCenter(new Vector3());
      const worldCenter = eye.localToWorld(localCenter.clone());
      const pivotCenter = pivot.getWorldPosition(new Vector3());
      expect(pivotCenter.distanceTo(worldCenter)).toBeLessThan(1e-6);
      return { pivot, eye, localCenter, worldCenter, pivotCenter, worldRotation };
    });
    expect(runtime.getCapabilities().gazeAvailable).toBe(true);
    for (const [direction, x, y] of [
      ['LEFT', Math.sin((25 * Math.PI) / 180), 0],
      ['RIGHT', -Math.sin((25 * Math.PI) / 180), 0],
      ['UP', 0, Math.sin((18 * Math.PI) / 180)],
      ['DOWN', 0, -Math.sin((18 * Math.PI) / 180)],
    ] as const) {
      runtime.applyFacialState({ ...emptyFacialState, gaze: { direction, intensity: 1 } });
      model.scene.updateMatrixWorld(true);
      for (const { pivot, eye, localCenter, worldCenter, pivotCenter } of eyes) {
        // Transform one fixed geometric center; a rotated asymmetric globe's world bbox can drift.
        expect(eye.localToWorld(localCenter.clone()).distanceTo(worldCenter)).toBeLessThan(1e-6);
        expect(pivot.getWorldPosition(new Vector3()).distanceTo(pivotCenter)).toBeLessThan(1e-7);
        const forward = new Vector3(0, 0, 1).applyQuaternion(
          pivot.getWorldQuaternion(new Quaternion()),
        );
        expect(forward.x).toBeCloseTo(x, 6);
        expect(forward.y).toBeCloseTo(y, 6);
      }
      runtime.resetAll();
      model.scene.updateMatrixWorld(true);
      for (const { pivot, eye, localCenter, worldCenter, worldRotation } of eyes) {
        expect(eye.localToWorld(localCenter.clone()).distanceTo(worldCenter)).toBeLessThan(1e-7);
        expect(pivot.getWorldQuaternion(new Quaternion()).angleTo(worldRotation)).toBeLessThan(
          1e-7,
        );
      }
    }
  });
  it('rotates only centered eye pivots, keeps eye centers fixed and restores neutral transforms', () => {
    const scene = model.scene.clone(true);
    // Use a controlled pivot fixture even after the shipped asset gains its own pivots.
    scene.traverse((node) => {
      if (node.name.startsWith('FACS_EyePivot_')) node.name = `FixtureRest_${node.name}`;
    });
    const pivots = ['L', 'R'].map((side) => {
      const eye = scene.getObjectByName(`GEO-Eye-${side}`);
      if (!eye?.parent) throw new Error('No eye');
      scene.updateMatrixWorld(true);
      const center = new Box3().setFromObject(eye).getCenter(new Vector3());
      const pivot = new Group();
      pivot.name = `FACS_EyePivot_${side}`;
      pivot.position.copy(eye.parent.worldToLocal(center.clone()));
      eye.parent.add(pivot);
      pivot.attach(eye);
      return { pivot, eye, center, eyePosition: eye.position.clone() };
    });
    const gazeRuntime = new FacsRuntimeController();
    gazeRuntime.loadHead(scene, contract);
    expect(gazeRuntime.getCapabilities().gazeAvailable).toBe(true);
    gazeRuntime.applyFacialState({
      ...emptyFacialState,
      gaze: { direction: 'LEFT', intensity: 1 },
    });
    for (const { pivot, eye, center, eyePosition } of pivots) {
      expect(
        pivot.quaternion.angleTo(
          new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (25 * Math.PI) / 180),
        ),
      ).toBeLessThan(1e-7);
      expect(pivot.getWorldPosition(new Vector3()).distanceTo(center)).toBeLessThan(1e-7);
      expect(
        new Box3().setFromObject(eye).getCenter(new Vector3()).distanceTo(center),
      ).toBeLessThan(1e-4);
      expect(eye.position.equals(eyePosition)).toBe(true);
    }
    gazeRuntime.resetAll();
    for (const { pivot } of pivots) expect(pivot.quaternion.equals(new Quaternion())).toBe(true);
    gazeRuntime.applyFacialState({
      ...emptyFacialState,
      gaze: { direction: 'UP', intensity: null },
    });
    for (const { pivot } of pivots) {
      const direction = new Vector3(0, 0, 1).applyQuaternion(pivot.quaternion);
      expect(direction.y).toBeCloseTo(Math.sin((9 * Math.PI) / 180));
    }
    for (const [direction, x, y] of [
      ['RIGHT', -Math.sin((25 * Math.PI) / 180), 0],
      ['DOWN', 0, -Math.sin((18 * Math.PI) / 180)],
      ['FORWARD', 0, 0],
      ['TARGET', 0, 0],
      ['AVERTED', 0, 0],
      ['CUSTOM', 0, 0],
    ] as const) {
      gazeRuntime.applyFacialState({ ...emptyFacialState, gaze: { direction, intensity: 1 } });
      for (const { pivot } of pivots) {
        const forward = new Vector3(0, 0, 1).applyQuaternion(pivot.quaternion);
        expect(forward.x).toBeCloseTo(x);
        expect(forward.y).toBeCloseTo(y);
      }
    }
    gazeRuntime.applyFacialState({
      ...emptyFacialState,
      gaze: { direction: 'LEFT', intensity: 1 },
    });
    gazeRuntime.unloadHead();
    for (const { pivot } of pivots) expect(pivot.quaternion.equals(new Quaternion())).toBe(true);
  });
  it('never rotates head-origin eyeball meshes when centered pivots are unavailable', () => {
    const scene = model.scene.clone(true);
    scene.traverse((node) => {
      if (node.name.startsWith('FACS_EyePivot_')) node.name = `FixtureRest_${node.name}`;
    });
    const withoutPivots = new FacsRuntimeController();
    withoutPivots.loadHead(scene, contract);
    expect(withoutPivots.getCapabilities().gazeAvailable).toBe(false);
    const eye = scene.getObjectByName('GEO-Eye-L')!;
    const rest = eye.quaternion.clone();
    withoutPivots.applyFacialState({
      ...emptyFacialState,
      gaze: { direction: 'LEFT', intensity: 1 },
    });
    expect(eye.quaternion.equals(rest)).toBe(true);
    withoutPivots.unloadHead();
  });
  it('rejects invalid gaze intensity before changing morph state', () => {
    runtime.setAU('AU12', 0.3);
    const before = runtime.getMorphState();
    expect(() =>
      runtime.applyFacialState({
        ...emptyFacialState,
        gaze: { direction: 'LEFT', intensity: 1.1 },
      }),
    ).toThrow();
    expect(runtime.getMorphState()).toEqual(before);
  });
  it.each([
    ['lips', 'PRESSED', 'AU24'],
    ['lips', 'PARTED', 'AU25'],
    ['lips', 'PURSED', 'AU18'],
    ['lips', 'SMILING', 'AU12'],
    ['jaw', 'TIGHT', 'AU31'],
    ['jaw', 'DROPPED', 'AU26'],
  ] as const)(
    'previews %s %s preserving authored %s and applying tension only to the rendered weights',
    (field, state, au) => {
      runtime.applyFacialState({ ...emptyFacialState, [field]: { state, intensity: 0.7 } });
      expect(runtime.getAUState()[au]).toEqual({ left: 0.7, right: 0.7 });
      expect(runtime.getMorphState()[`${au}_B`]).toBe(tension(0.7));
    },
  );
  it('keeps explicit zero and asymmetric AU values ahead of performance fallbacks', () => {
    runtime.applyFacialState({
      ...emptyFacialState,
      activeAUs: [
        { code: 'AU24', intensity: 0, laterality: 'left' },
        { code: 'AU24', intensity: 0.2, laterality: 'right' },
        { code: 'AU26', intensity: 0, laterality: null },
      ],
      lips: { state: 'PRESSED', intensity: 1 },
      jaw: { state: 'DROPPED', intensity: 1 },
    });
    expect(runtime.getAUState()['AU24']).toEqual({ left: 0, right: 0.2 });
    expect(runtime.getAUState()['AU26']).toEqual({ left: 0, right: 0 });
    expect(runtime.getMorphState()['AU24_B']).toBe(0);
  });
  it('defaults mapped performance intensity to half and clears it with neutral metadata', () => {
    runtime.applyFacialState({ ...emptyFacialState, lips: { state: 'PRESSED', intensity: null } });
    expect(runtime.getMorphState()['AU24_B']).toBe(0.5);
    runtime.applyFacialState({ ...emptyFacialState, lips: { state: 'NEUTRAL', intensity: 1 } });
    expect(Object.values(runtime.getMorphState()).every((value) => value === 0)).toBe(true);
  });
  it('does not reactivate a muted AU through performance metadata', () => {
    runtime.applyFacialState({
      ...emptyFacialState,
      mutedAUs: ['AU24'],
      lips: { state: 'PRESSED', intensity: 0.8 },
    });
    expect(runtime.getMorphState()['AU24_B']).toBe(0);
  });
  it('keeps descriptive states and blink frequency from inventing a static pose', () => {
    runtime.applyFacialState({
      ...emptyFacialState,
      lips: { state: 'TREMBLING', intensity: 1 },
      jaw: { state: 'SHIFTED', intensity: 1 },
      blink: { mode: 'INCREASED', rate: 30 },
    });
    expect(Object.values(runtime.getMorphState()).every((value) => value === 0)).toBe(true);
  });
  it.each([NaN, Infinity, -0.1, 1.1])(
    'rejects invalid performance intensity atomically: %s',
    (value) => {
      runtime.setAU('AU12', 0.3);
      const before = runtime.getMorphState();
      expect(() =>
        runtime.applyFacialState({
          ...emptyFacialState,
          lips: { state: 'PRESSED', intensity: value },
        }),
      ).toThrow();
      expect(runtime.getMorphState()).toEqual(before);
    },
  );
  it('notifies controls of external expression updates and releases subscriptions', () => {
    const listener = vi.fn(() => runtime.getAUState()['AU12']);
    const unsubscribe = runtime.subscribe(listener);
    runtime.applyFacialState({
      activeAUs: [{ code: 'AU12', intensity: 0.8, laterality: 'right' }],
      phase: null,
      gaze: null,
      blink: null,
      head: null,
      jaw: null,
    });
    expect(listener).toHaveLastReturnedWith({ left: 0, right: 0.8 });
    unsubscribe();
    runtime.resetAll();
    expect(listener).toHaveBeenCalledTimes(1);
  });
  it('independent side geometry and correctives stay continuous through equal intensities', () => {
    const meshes: Mesh[] = [];
    model.scene.traverse((node) => {
      if (node instanceof Mesh && node.morphTargetDictionary) meshes.push(node as Mesh);
    });
    for (const au of contract.aus.filter((entry) => entry.shapeKeyNames.length)) {
      runtime.resetAll();
      runtime.setAU('AU43', 0.8);
      runtime.setAUSide(au.id, 0.5, 0.5);
      expect(runtime.getMorphState()[`${au.id}_B`]).toBe(0);
      const before = meshes.map((mesh) => {
        const v = model.scene.position.clone();
        return Array.from({ length: mesh.geometry.getAttribute('position').count }, (_, i) =>
          mesh.getVertexPosition(i, v).clone(),
        );
      });
      for (const value of [0.499999, 0.500001]) {
        runtime.setAUSide(au.id, 0.5, value);
        for (const [m, mesh] of meshes.entries()) {
          const v = model.scene.position.clone();
          let maximum = 0;
          for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++)
            maximum = Math.max(maximum, mesh.getVertexPosition(i, v).distanceTo(before[m]![i]!));
          expect(maximum).toBeLessThan(1e-6);
        }
      }
      runtime.setAU(au.id, 0.5);
      expect(runtime.getMorphState()[`${au.id}_B`]).toBe(
        runtime.getEffectiveAUState()[au.id]!.left,
      );
      expect(runtime.getMorphState()[`${au.id}_L`]).toBe(0);
      expect(runtime.getMorphState()[`${au.id}_R`]).toBe(0);
    }
  });
  it('discovers 132 unique head targets, follower bindings, all 31 AUs and 46 hidden correctives', () => {
    const caps = runtime.getCapabilities();
    expect(caps.shapeKeyCount).toBe(132);
    // Head 132 + teeth 9 + lashes 31 + eye occlusion 31 + brows 79 (followers carry only the targets that move them).
    expect(caps.manifest).toHaveLength(282);
    expect(caps.manifest.filter((row) => row.meshName === 'Head')).toHaveLength(132);
    expect(caps.aus.filter((au) => au.driver !== 'PROCEDURAL')).toHaveLength(31);
    expect(caps.aus).toHaveLength(58);
    const correctiveNames = new Set(
      caps.manifest.filter((row) => row.isCorrective).map((row) => row.shapeKeyName),
    );
    expect(correctiveNames.size).toBe(46);
    expect(
      caps.manifest.filter((row) => row.isCorrective).every((row) => !row.runtimeVisible),
    ).toBe(true);
    expect(caps.diagnostics).toEqual({ missing: [], duplicate: [], unknown: [], unbound: [] });
  });
  it.each([0, 0.25, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1])(
    'drives independent eyes and continuous correctives at %s',
    (value) => {
      for (const side of ['LEFT', 'RIGHT', 'BILATERAL']) {
        runtime.resetAll();
        runtime.setAU('AU1', 0.6);
        runtime.setAUSide('AU43', side === 'RIGHT' ? 0 : value, side === 'LEFT' ? 0 : value);
        const weights = runtime.getMorphState();
        expect(weights['EyeClose_L']).toBe(side === 'RIGHT' ? 0 : tension(value));
        expect(weights['EyeClose_R']).toBe(side === 'LEFT' ? 0 : tension(value));
        expect(weights['CORR_EyeClose_L_AU1_B']).toBeCloseTo(
          side === 'RIGHT' ? 0 : tension(value) * tension(0.6),
        );
        expect(weights['CORR_EyeClose_R_AU1_B']).toBeCloseTo(
          side === 'LEFT' ? 0 : tension(value) * tension(0.6),
        );
      }
    },
  );
  it('all 31 AUs reach real targets with correct sides and reset', () => {
    for (const au of contract.aus) {
      runtime.resetAll();
      runtime.setAUSide(au.id, 0.25, au.sideSupport === 'UNILATERAL_ONLY' ? 0 : 0.8);
      const state = runtime.getAUState()[au.id];
      expect(state?.left).toBe(0.25);
      expect(Object.values(runtime.getMorphState()).some((value) => value > 0)).toBe(true);
      runtime.resetAU(au.id);
      expect(Object.values(runtime.getMorphState()).every((value) => value === 0)).toBe(true);
    }
  });
  it('composes eyes, brow, cheek, nose, mouth and asymmetric AUs without state loss or B+L/R doubling', () => {
    runtime.setAUSide('AU43', 0.7, 0.9);
    for (const id of ['AU1', 'AU6', 'AU9', 'AU12', 'AU26']) runtime.setAUSide(id, 0.25, 0.8);
    const weights = runtime.getMorphState();
    for (const id of ['AU1', 'AU6', 'AU9', 'AU12', 'AU26']) {
      expect(weights[`${id}_L`]).toBe(tension(0.25));
      expect(weights[`${id}_R`]).toBe(tension(0.8));
      expect(weights[`${id}_B`]).toBe(0);
    }
    expect(weights['CORR_EyeClose_L_AU1_L']).toBeCloseTo(tension(0.7) * tension(0.25));
    expect(weights['CORR_EyeClose_R_AU1_R']).toBeCloseTo(tension(0.9) * tension(0.8));
    expect(weights['CORR_EyeClose_L_AU7_L']).toBe(0);
    model.scene.traverse((node) => {
      if (node instanceof Mesh && node.morphTargetDictionary?.['AU26_L'] !== undefined) {
        expect(node.morphTargetInfluences?.[node.morphTargetDictionary['AU26_L']]).toBe(
          tension(0.25),
        );
      }
    });
    runtime.setAU('AU12', 0.4);
    expect(runtime.getMorphState()['AU12_B']).toBe(tension(0.4));
    expect(runtime.getMorphState()['AU12_L']).toBe(0);
    expect(runtime.getAUState()['AU9']?.right).toBe(0.8);
  });
  it('automatically drives every production corrective with continuous product weights', () => {
    for (const rule of contract.correctives) {
      runtime.resetAll();
      runtime.setMorph(rule.multiply[0], 0.7);
      runtime.setMorph(rule.multiply[1], 0.3);
      expect(runtime.getMorphState()[rule.target]).toBeCloseTo(
        runtime.getMorphState()[rule.multiply[0]]! * runtime.getMorphState()[rule.multiply[1]]!,
      );
      runtime.setMorph(rule.multiply[1], 0.31);
      expect(runtime.getMorphState()[rule.target]).toBeCloseTo(
        runtime.getMorphState()[rule.multiply[0]]! * runtime.getMorphState()[rule.multiply[1]]!,
      );
    }
  });
  it('shared eye AUs combine by maximum rather than adding and reset is idempotent', () => {
    runtime.setAU('AU43', 0.6);
    runtime.setAU('AU45', 0.8);
    runtime.setAUSide('AU46', 1, 0);
    expect(runtime.getMorphState()['EyeClose_L']).toBe(1);
    expect(runtime.getMorphState()['EyeClose_R']).toBe(tension(0.8));
    for (let i = 0; i < 3; i++) {
      runtime.resetAll();
      expect(Object.values(runtime.getMorphState()).every((value) => value === 0)).toBe(true);
    }
  });
  it.each([NaN, Infinity, -1, 1.1])('rejects invalid values atomically: %s', (value) => {
    runtime.setAU('AU12', 0.3);
    const before = runtime.getMorphState();
    expect(() => runtime.setAUSide('AU12', 0.6, value)).toThrow();
    expect(runtime.getMorphState()).toEqual(before);
  });
  it('rejects unknown AUs, direct corrective writes, bilateral wink and unloaded calls', () => {
    expect(() => runtime.setAU('AU999', 0.5)).toThrow();
    expect(() => runtime.setAU('AU46', 0.5)).toThrow();
    expect(() => runtime.setAUSide('AU46', 0.5, 0.5)).toThrow();
    expect(() => runtime.setMorph(contract.correctives[0]!.target, 0.5)).toThrow();
    expect(() => runtime.setMorph('unknown', 0.5)).toThrow();
    runtime.unloadHead();
    runtime.unloadHead();
    expect(() => runtime.setAU('AU1', 0.5)).toThrow();
  });
  it('rejects incomplete mapping and missing or unknown morphs before attaching', () => {
    runtime.unloadHead();
    expect(() =>
      runtime.loadHead(model.scene, { ...contract, aus: contract.aus.slice(1) }),
    ).toThrow();
    expect(() =>
      runtime.loadHead(model.scene, { ...contract, correctives: contract.correctives.slice(1) }),
    ).toThrow();
  });
  it('detects missing targets, unknown targets, duplicate indices and duplicate exported names', () => {
    // Followers (lashes, brows) also carry EyeClose targets; the head is named.
    const found = model.scene.getObjectByName('Head');
    const head = found instanceof Mesh ? found : undefined;
    if (!head?.morphTargetDictionary) throw new Error('No head');
    const dictionary = head.morphTargetDictionary;
    const original = { ...dictionary };
    const names: unknown = head.userData['targetNames'];
    try {
      delete dictionary['AU1_L'];
      expect(() => runtime.loadHead(model.scene, contract)).toThrow();
      Object.assign(dictionary, original);
      dictionary['UNKNOWN'] = 0;
      expect(() => runtime.loadHead(model.scene, contract)).toThrow();
      delete dictionary['UNKNOWN'];
      dictionary['AU1_L'] = dictionary['AU1_R']!;
      expect(() => runtime.loadHead(model.scene, contract)).toThrow();
      Object.assign(dictionary, original);
      head.userData['targetNames'] = ['duplicate', 'duplicate'];
      expect(() => runtime.loadHead(model.scene, contract)).toThrow();
    } finally {
      Object.assign(dictionary, original);
      head.userData['targetNames'] = names;
    }
  });
  it('expression driver applies atomically and keeps independently sided entries', () => {
    const facial = {
      activeAUs: [
        { code: 'AU12', intensity: 0.25, laterality: 'left' },
        { code: 'AU12', intensity: 0.8, laterality: 'right' },
      ],
      phase: null,
      gaze: null,
      blink: null,
      head: null,
      jaw: null,
    };
    runtime.applyFacialState(facial);
    expect(runtime.getAUState()['AU12']).toEqual({ left: 0.25, right: 0.8 });
    const before = runtime.getMorphState();
    expect(() =>
      runtime.applyFacialState({
        ...facial,
        activeAUs: [...facial.activeAUs, { code: 'UNKNOWN', intensity: 0.8, laterality: 'right' }],
      }),
    ).toThrow();
    expect(runtime.getMorphState()).toEqual(before);
  });
});
