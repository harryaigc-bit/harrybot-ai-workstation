import type { GalaxyPhysicsParams, GalaxyTier } from './types';

export interface PhysicsNodeInput {
  readonly id: string;
  readonly degree: number;
  readonly tier: GalaxyTier;
  readonly radius: number;
}

export interface PhysicsLinkInput {
  readonly sourceIndex: number;
  readonly targetIndex: number;
}

export interface GalaxyPhysicsState {
  readonly count: number;
  readonly nodes: readonly PhysicsNodeInput[];
  readonly links: readonly PhysicsLinkInput[];
  readonly positions: Float32Array;
  readonly velocities: Float32Array;
  readonly radii: Float32Array;
  readonly tierWeights: Float32Array;
  params: GalaxyPhysicsParams;
  alpha: number;
  tickCount: number;
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function seededUnit(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export function createGalaxyPhysicsState(
  nodes: readonly PhysicsNodeInput[],
  links: readonly PhysicsLinkInput[],
  params: GalaxyPhysicsParams,
  genesisBloom = true,
): GalaxyPhysicsState {
  const count = nodes.length;
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  const radii = new Float32Array(count);
  const tierWeights = new Float32Array(count);

  const rankedIndices = nodes.map((_, i) => i).sort((a, b) => nodes[b]!.degree - nodes[a]!.degree);
  const rankMap = new Uint16Array(count);
  rankedIndices.forEach((origIdx, rank) => {
    rankMap[origIdx] = rank;
  });

  for (let i = 0; i < count; i += 1) {
    const n = nodes[i]!;
    const rank = rankMap[i]!;
    radii[i] = n.radius;
    tierWeights[i] = n.tier === 'CORE' ? 0 : n.tier === 'SUPPORT' ? 1 : 2;

    if (count === 1) {
      positions[i * 3] = 0;
      positions[i * 3 + 1] = 0;
      positions[i * 3 + 2] = 0;
      continue;
    }

    const theta = rank * GOLDEN_ANGLE + seededUnit(i + 5) * 0.4;
    const phi = (seededUnit(i * 3 + 17) - 0.5) * Math.PI * 0.65;
    if (genesisBloom) {
      // Genesis Big-Bang singularity seed: bloom outward into the galaxy over the first ~45 ticks
      const seedR = rank === 0 ? 0.5 : 3.0 + seededUnit(i + 9) * 8.0;
      positions[i * 3] = Math.cos(theta) * Math.cos(phi) * seedR;
      positions[i * 3 + 1] = Math.sin(phi) * seedR * (1 - params.flatten * 0.75);
      positions[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * seedR;

      const burst = 1.6 + Math.sqrt(rank + 1) * 1.15;
      velocities[i * 3] = Math.cos(theta) * burst;
      velocities[i * 3 + 1] = Math.sin(phi) * burst * (1 - params.flatten * 0.72);
      velocities[i * 3 + 2] = Math.sin(theta) * burst;
    } else {
      const targetR = n.tier === 'CORE' ? 24 : n.tier === 'SUPPORT' ? 88 : 155;
      positions[i * 3] = Math.cos(theta) * Math.cos(phi) * targetR;
      positions[i * 3 + 1] = Math.sin(phi) * targetR * (1 - params.flatten * 0.75);
      positions[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * targetR;
    }
  }

  return {
    count,
    nodes,
    links,
    positions,
    velocities,
    radii,
    tierWeights,
    params: { ...params },
    alpha: genesisBloom ? 1.0 : 0.75,
    tickCount: 0,
  };
}

export function stepGalaxyPhysics(state: GalaxyPhysicsState): number {
  const { count, links, positions, velocities, radii, tierWeights, params } = state;
  if (count === 0) {
    state.alpha = 0;
    return 0;
  }
  if (count === 1) {
    positions[0] = 0;
    positions[1] = 0;
    positions[2] = 0;
    state.alpha = 0;
    return 0;
  }

  const alpha = state.alpha;
  const repulseStrength = Math.max(15, params.repulsion) * 4.6;
  const baseRestLen = Math.max(24, params.linkDistance);
  const kSpring = Math.max(0.02, params.linkStrength) * 0.085;
  const kCenter = Math.max(0.004, params.centerPull);
  const kFlatten = Math.max(0, Math.min(1, params.flatten));
  const kOrbit = Math.max(0, Math.min(1, params.orbitStrength));

  const ringBase = Math.max(85, Math.sqrt(count) * 26);
  const coreOrbitR = ringBase * 0.24;
  const supportOrbitR = ringBase * 0.76;
  const extrasOrbitR = ringBase * 1.24;

  // 1. All-pairs 3D repulsion + strict planet/ring clearance barrier
  for (let i = 0; i < count; i += 1) {
    const ix = i * 3;
    const x1 = positions[ix]!;
    const y1 = positions[ix + 1]!;
    const z1 = positions[ix + 2]!;
    const r1 = radii[i]!;

    for (let j = i + 1; j < count; j += 1) {
      const jx = j * 3;
      let dx = positions[jx]! - x1;
      let dy = positions[jx + 1]! - y1;
      let dz = positions[jx + 2]! - z1;
      let d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < 0.04) {
        dx = Math.cos((i + j + 1) * GOLDEN_ANGLE) * 0.6;
        dy = (i % 2 === 0 ? 0.35 : -0.35) * (1 - kFlatten * 0.85);
        dz = Math.sin((i * 2 + j + 1) * GOLDEN_ANGLE) * 0.6;
        d2 = dx * dx + dy * dy + dz * dz;
      }
      const dist = Math.sqrt(d2);
      const minClear = (r1 + radii[j]!) * 2.8 + 12;
      let push = (repulseStrength / (d2 + 120)) * Math.max(0.18, alpha);
      if (dist < minClear) {
        push += (minClear - dist) * 0.24;
      }
      const invD = 1 / dist;
      const fx = dx * invD * push;
      const fy = dy * invD * push;
      const fz = dz * invD * push;

      velocities[ix] = velocities[ix]! - fx;
      velocities[ix + 1] = velocities[ix + 1]! - fy;
      velocities[ix + 2] = velocities[ix + 2]! - fz;
      velocities[jx] = velocities[jx]! + fx;
      velocities[jx + 1] = velocities[jx + 1]! + fy;
      velocities[jx + 2] = velocities[jx + 2]! + fz;
    }
  }

  // 2. Link springs pulling related characters into star constellations
  for (const link of links) {
    const a = link.sourceIndex * 3;
    const b = link.targetIndex * 3;
    const dx = positions[b]! - positions[a]!;
    const dy = positions[b + 1]! - positions[a + 1]!;
    const dz = positions[b + 2]! - positions[a + 2]!;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1e-4) continue;
    const desired = baseRestLen + (radii[link.sourceIndex]! + radii[link.targetIndex]!) * 1.4;
    const force = ((dist - desired) * kSpring * Math.max(0.25, alpha)) / dist;
    const fx = dx * force;
    const fy = dy * force;
    const fz = dz * force;
    velocities[a] = velocities[a]! + fx;
    velocities[a + 1] = velocities[a + 1]! + fy;
    velocities[a + 2] = velocities[a + 2]! + fz;
    velocities[b] = velocities[b]! - fx;
    velocities[b + 1] = velocities[b + 1]! - fy;
    velocities[b + 2] = velocities[b + 2]! - fz;
  }

  // 3. Center pull + Flatten (galactic disk) + Orbits (CORE / SUPPORT / EXTRAS rings) + integrate
  const maxBound = Math.max(240, ringBase * 1.75);
  let cx = 0;
  let cy = 0;
  let cz = 0;

  for (let i = 0; i < count; i += 1) {
    const ix = i * 3;
    const px = positions[ix]!;
    const py = positions[ix + 1]!;
    const pz = positions[ix + 2]!;
    const tierW = tierWeights[i]!;

    // Center pull (stronger for rank CORE so protagonist naturally anchors inner core)
    const centerBias = tierW === 0 ? kCenter * 1.85 : kCenter;
    let vx = velocities[ix]! - px * centerBias * Math.max(0.22, alpha);
    let vy = velocities[ix + 1]! - py * (centerBias + kFlatten * 0.16);
    let vz = velocities[ix + 2]! - pz * centerBias * Math.max(0.22, alpha);

    // Flatten galactic plane pressure
    if (kFlatten > 0.01) {
      vy -= py * (kFlatten * 0.18) * Math.max(0.2, alpha);
    }

    // Concentric planetary Orbits force
    if (kOrbit > 0.01) {
      const xzR = Math.hypot(px, pz) || 0.001;
      const targetOrbit = tierW === 0 ? coreOrbitR : tierW === 1 ? supportOrbitR : extrasOrbitR;
      const radialErr = (targetOrbit - xzR) * kOrbit * 0.095;
      vx += (px / xzR) * radialErr;
      vz += (pz / xzR) * radialErr;
      // Subtle galactic spiral shear tangent when Flatten is high
      if (kFlatten > 0.65 && state.tickCount < 60) {
        const swirl = kFlatten * 0.08 * alpha;
        vx += (-pz / xzR) * swirl;
        vz += (px / xzR) * swirl;
      }
    }

    const damping = 0.68;
    vx *= damping;
    vy *= damping * (1 - kFlatten * 0.15);
    vz *= damping;

    let nx = px + vx;
    let ny = (py + vy) * (1 - kFlatten * 0.035);
    let nz = pz + vz;

    const r = Math.hypot(nx, ny, nz);
    if (r > maxBound) {
      const clampScale = maxBound / r;
      nx *= clampScale;
      ny *= clampScale;
      nz *= clampScale;
    }

    velocities[ix] = vx;
    velocities[ix + 1] = vy;
    velocities[ix + 2] = vz;
    positions[ix] = nx;
    positions[ix + 1] = ny;
    positions[ix + 2] = nz;

    cx += nx;
    cy += ny;
    cz += nz;
  }

  // Softly keep galactic centroid balanced around (0,0,0)
  cx /= count;
  cy /= count;
  cz /= count;
  for (let i = 0; i < count; i += 1) {
    const ix = i * 3;
    positions[ix] = positions[ix]! - cx * 0.35;
    positions[ix + 1] = positions[ix + 1]! - cy * 0.35;
    positions[ix + 2] = positions[ix + 2]! - cz * 0.35;
  }

  state.tickCount += 1;
  state.alpha = Math.max(0, state.alpha * 0.972 - 0.0014);
  return state.alpha;
}
