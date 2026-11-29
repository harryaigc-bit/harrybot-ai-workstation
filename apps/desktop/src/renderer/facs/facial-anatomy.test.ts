import { BufferGeometry, Float32BufferAttribute } from 'three';
import { describe, expect, it } from 'vitest';
import {
  CF01_ANATOMY,
  lipPartWeight,
  lowerFaceJawWeight,
  neutralSurfaceNormals,
  referenceSculpt,
} from './facial-deformation';
import { resolveFacialResponse } from './facial-response';

const options = { secondaryCoupling: false, symmetryLocked: true };
const sides = (n: number) => ({ left: n, right: n });
describe('anatomical reconstruction acceptance', () => {
  it('maps tension once and resolves antagonists without changing authored input', () => {
    const authored = {
      AU1: sides(0.25),
      AU12: sides(1),
      AU15: sides(1),
      AU26: sides(1),
      AU18: sides(1),
      AU5: sides(1),
      AU43: sides(1),
    };
    const result = resolveFacialResponse(authored, new Set(), new Set(), options);
    expect(result['AU1']!.left).toBe(0.15625);
    expect(result['AU12']!.left).toBeLessThan(0.6);
    expect(result['AU15']!.left).toBeLessThan(0.6);
    expect(result['AU18']!.left).toBeLessThan(0.4);
    expect(result['AU5']!.left).toBe(0);
    expect(authored.AU18.left).toBe(1);
  });
  it('has a 12 degree hinge and a rigid mandible core', () => {
    expect(CF01_ANATOMY.jaw26Radians).toBeCloseTo(Math.PI / 15, 12);
    for (const x of [0, 0.02, 0.04]) expect(lowerFaceJawWeight(x, -0.106, 0.01)).toBe(1);
  });
  it('parts the lips (AU25) as a lens over the middle of the mouth, shut toward the corners', () => {
    // r81, jaw closed: the lower lip drops 0.75 of the way over the middle 15 % of the half width and not at all from
    // 60 % out (about 2 mm at the centre, the reference's sliver of incisors); the upper lip and the corners stay.
    expect(lipPartWeight(0, 1)).toBeCloseTo(0.75, 10);
    expect(lipPartWeight(0.15 * 0.023, 1)).toBeCloseTo(0.75, 10);
    for (const t of [0, 0.5, 1]) expect(lipPartWeight(t * 0.023, 0)).toBe(0);
    for (const t of [0.61, 0.85, 1]) expect(lipPartWeight(t * 0.023, 1)).toBeCloseTo(0, 10);
    expect(lipPartWeight(0.375 * 0.023, 1)).toBeCloseTo(0.375, 10);
  });
  it('uses corner angles instead of triangle areas for smooth vertex normals', () => {
    const g = new BufferGeometry();
    g.setAttribute(
      'position',
      new Float32BufferAttribute([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 1, 1, 0, 0], 3),
    );
    g.setIndex([0, 1, 2, 0, 3, 4]);
    const n = neutralSurfaceNormals(g);
    expect(n.getY(0)).toBeCloseTo(Math.SQRT1_2, 6);
    expect(n.getZ(0)).toBeCloseTo(Math.SQRT1_2, 6);
  });
  it('sculpts the neutral lower lip toward the reference and nothing else (r81; the canthus is in the r82 asset)', () => {
    // Semantic points (m): lateral lower lip, lower-lip bottom centre, upper lip above the seam, a lid margin, the cheek.
    const points = [
      [0.011, -0.0745, 0.02],
      [0, -0.0785, 0.02],
      [0.011, -0.066, 0.02],
      [0.0395, 0.0022, 0.01],
      [0.04, -0.03, 0.01],
    ];
    const d = referenceSculpt(new Float32BufferAttribute(points.flat(), 3));
    const at = (i: number) => [d[i * 3]!, d[i * 3 + 1]!, d[i * 3 + 2]!].map((v) => v * 1000);
    expect(at(0)[2]).toBeCloseTo(0.5, 1); // fuller: forward
    expect(at(0)[1]).toBeCloseTo(-0.2, 1); // and down
    expect(at(1)[1]).toBeGreaterThan(0.3); // the pointed bottom centre comes up
    for (const i of [2, 3, 4]) expect(Math.max(...at(i).map(Math.abs))).toBe(0); // seal, lids and cheek stay
  });
});
