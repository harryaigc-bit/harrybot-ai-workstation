import { BufferGeometry, Float32BufferAttribute } from 'three';
import { expect, it } from 'vitest';
import { lipTintWeight, neutralLipCorrection } from './lip-surface';

it('feathers lip colour over five millimetres and excludes deep oral surfaces', () => {
  expect(lipTintWeight(0, -0.0815, 0.03)).toBeCloseTo(0);
  expect(lipTintWeight(0, -0.079, 0.03)).toBeCloseTo(0.5);
  expect(lipTintWeight(0, -0.0765, 0.03)).toBeCloseTo(1);
  expect(lipTintWeight(0, -0.07, 0.01)).toBe(0);
  expect(lipTintWeight(0.04, -0.07, 0.03)).toBe(0);
});

it('carries vermilion around both folded commissures without tinting the cheek or deep cavity', () => {
  for (const side of [-1, 1]) {
    expect(lipTintWeight(side * 0.021, -0.068, 0.014)).toBeGreaterThan(0.6);
    expect(lipTintWeight(side * 0.021, -0.07, 0.014)).toBeGreaterThan(0.6);
    expect(lipTintWeight(side * 0.03, -0.068, 0.014)).toBe(0);
    expect(lipTintWeight(side * 0.021, -0.068, 0)).toBe(0);
  }
});

it('relaxes a lower vermilion step without moving the contact rim or mutating the source', () => {
  const positions: number[] = [],
    indices: number[] = [];
  for (let row = 0; row < 9; row++)
    for (let col = 0; col < 9; col++) {
      positions.push((col - 4) * 0.001, -0.084 + row * 0.002, 0.025 + (row === 3 ? 0.0015 : 0));
      if (row < 8 && col < 8) {
        const i = row * 9 + col;
        indices.push(i, i + 1, i + 9, i + 1, i + 10, i + 9);
      }
    }
  const g = new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(positions, 3))
    .setIndex(indices);
  const delta = neutralLipCorrection(g);
  expect(delta[31 * 3 + 2]).toBeLessThan(-0.0007);
  for (let i = 72; i < 81; i++) expect([...delta.slice(i * 3, i * 3 + 3)]).toEqual([0, 0, 0]);
  expect(Array.from(g.getAttribute('position').array)).toEqual(
    Array.from(new Float32Array(positions)),
  );
  expect(Array.from(neutralLipCorrection(g))).toEqual(Array.from(delta));
});
