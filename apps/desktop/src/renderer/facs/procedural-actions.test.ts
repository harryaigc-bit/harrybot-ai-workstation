import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import {
  supplementalEyePose,
  supplementalHeadPose,
  supplementalResponse,
  supplementalPose,
  supplementalVertex,
} from './procedural-actions';
import type { AUSides } from './facial-response';

describe('supplemental action semantics', () => {
  it('places a tongue bulge at one point rather than puffing both cheeks', () => {
    const both = supplementalPose({ AU36: { left: 1, right: 1 } });
    expect(both.bulgeLeft).toBeGreaterThan(0);
    expect(both.bulgeRight).toBe(0);
    const right = supplementalPose({ AU36: { left: 0, right: 1 } });
    expect(right.bulgeLeft).toBe(0);
    expect(right.bulgeRight).toBeGreaterThan(0);
  });
  it('honors explicit zero on prerequisites while opening the mouth for an unopposed tongue show', () => {
    const actions: Record<string, AUSides> = {
      AU19: { left: 1, right: 1 },
      AU26: { left: 0, right: 0 },
    };
    supplementalResponse(actions, new Set(['AU19', 'AU26']));
    expect(actions['AU26']).toEqual({ left: 0, right: 0 });
    expect(actions['AU25']).toEqual({ left: 0.7, right: 0.7 });
    const unopposed: Record<string, AUSides> = { AU19: { left: 1, right: 1 } };
    supplementalResponse(unopposed, new Set(['AU19']));
    expect(unopposed['AU26']?.left).toBe(0.65);
  });

  it('moves the closed lip contact together without translating the fixed upper teeth', () => {
    const pose = supplementalPose({ AU29: { left: 1, right: 1 } });
    expect(supplementalVertex(pose, 'Head', 0, -0.064, 0.02, 0, 1, 0, 0)[2]).toBe(
      supplementalVertex(pose, 'Head', 0, -0.066, 0.02, 1, 1, 1, 0)[2],
    );
    expect(supplementalVertex(pose, 'GEO-Teeth', 0, -0.06, 0.02, 0, 0, 0, 0)).toEqual([0, 0, 0]);
  });

  it('turns gaze and head toward the named side, with antagonists canceling', () => {
    const left = { AU61: { left: 1, right: 1 } };
    for (const side of ['left', 'right'] as const)
      expect(
        new Vector3(0, 0, 1).applyQuaternion(supplementalEyePose(left, side)).x,
      ).toBeGreaterThan(0);
    const crossed = { AU66: { left: 1, right: 1 } };
    expect(
      new Vector3(0, 0, 1).applyQuaternion(supplementalEyePose(crossed, 'left')).x,
    ).toBeLessThan(0);
    expect(
      new Vector3(0, 0, 1).applyQuaternion(supplementalEyePose(crossed, 'right')).x,
    ).toBeGreaterThan(0);
    const head = supplementalHeadPose({ AU51: { left: 1, right: 1 }, AU52: { left: 1, right: 1 } });
    expect(head.rotation.toArray()).toEqual([0, 0, 0, 1]);
    expect(head.translation.length()).toBe(0);
  });
});
