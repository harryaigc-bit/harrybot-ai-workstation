import type { GraphEdge, GraphNode } from './graph-layout';

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type GalaxyWorldType =
  'sun' | 'terrestrial' | 'gas-giant' | 'amber-mars' | 'ice-giant' | 'nebula-obsidian';

export interface GalaxyPlanetPalette {
  readonly base: string;
  readonly band: string;
  readonly highlight: string;
  readonly glow: string;
  readonly ring: string;
}

export interface GalaxyPlanetNode {
  readonly node: GraphNode;
  readonly pos: Vec3;
  readonly radius: number;
  readonly paletteIndex: number;
  readonly hasRing: boolean;
  readonly worldType: GalaxyWorldType;
  readonly orbitRadius: number;
  readonly axialTilt: number;
  readonly spinSpeed: number;
}

export interface GalaxyCameraTarget {
  readonly pos: Vec3;
  readonly target: Vec3;
}

export const GALAXY_PLANET_PALETTES: readonly GalaxyPlanetPalette[] = [
  {
    base: '#3b6fe8',
    band: '#2246a8',
    highlight: '#a7ccff',
    glow: '#5ea1ff',
    ring: '#9ec4ff',
  },
  {
    base: '#7a52d8',
    band: '#5030a3',
    highlight: '#d3bfff',
    glow: '#a078ff',
    ring: '#c8b0ff',
  },
  {
    base: '#d97a36',
    band: '#9f4e18',
    highlight: '#ffcf96',
    glow: '#ff9d52',
    ring: '#f7c588',
  },
  {
    base: '#1f9d76',
    band: '#126b50',
    highlight: '#8ef0ce',
    glow: '#3dd4a2',
    ring: '#8ce3c3',
  },
  {
    base: '#c94c82',
    band: '#8f2c58',
    highlight: '#ffb6d8',
    glow: '#f472aa',
    ring: '#f7b2d1',
  },
  {
    base: '#2b93b8',
    band: '#186382',
    highlight: '#9ee8ff',
    glow: '#4fc5eb',
    ring: '#99dff5',
  },
] as const;

const WORLD_CYCLE: readonly GalaxyWorldType[] = [
  'terrestrial',
  'gas-giant',
  'amber-mars',
  'ice-giant',
  'nebula-obsidian',
] as const;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function seededUnit(seed: number): number {
  const raw = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return raw - Math.floor(raw);
}

export function computeGalaxySphereRadius(planetCount: number): number {
  const raw = 88 + Math.sqrt(Math.max(1, planetCount)) * 22;
  return Math.max(95, Math.min(210, raw));
}

export function planetRadiusForNode(
  node: GraphNode,
  overrideRadius?: number,
  isPrimaryHub = false,
): number {
  if (isPrimaryHub) return 11.8;
  const base2d =
    overrideRadius ?? Math.min(26, 20 + Math.floor(Math.sqrt(Math.max(0, node.degree)) * 2));
  if (base2d >= 26) return 9.8;
  if (base2d >= 23) return 7.9;
  if (node.degree <= 0 || node.isolated) return 4.9;
  return 6.1;
}

/**
 * Computes a deterministic 3D force-directed planetary galaxy layout:
 * - High-degree protagonists anchor the glowing galactic core / inner star systems
 * - Connected characters cluster naturally via 3D spring forces into local constellations
 * - Repulsion + minimum-clearance separation guarantee zero overlapping planets or rings
 * - Gentle ecliptic disk profile preserves rich 3D depth while reading clearly like a star system
 */
export function computeGalaxyLayout(
  nodes: readonly GraphNode[],
  nodeRadii?: ReadonlyMap<string, number>,
  edges?: readonly GraphEdge[],
): readonly GalaxyPlanetNode[] {
  const count = nodes.length;
  if (count === 0) return [];
  const galaxyRadius = computeGalaxySphereRadius(count);

  if (count === 1) {
    const only = nodes[0];
    if (!only) return [];
    const r = planetRadiusForNode(only, nodeRadii?.get(only.id), true);
    return [
      {
        node: only,
        pos: { x: 0, y: 0, z: 0 },
        radius: Math.max(10.5, r),
        paletteIndex: 2,
        hasRing: true,
        worldType: 'sun',
        orbitRadius: 0,
        axialTilt: 0.16,
        spinSpeed: 0.11,
      },
    ];
  }

  // Rank by degree descending so key hubs lead inner star systems cleanly
  const ranked = nodes
    .map((node, originalIdx) => ({ node, originalIdx }))
    .sort(
      (a, b) =>
        b.node.degree - a.node.degree ||
        a.node.name.localeCompare(b.node.name, 'zh-CN') ||
        a.node.id.localeCompare(b.node.id),
    );

  const indexById = new Map<string, number>();
  ranked.forEach((item, rank) => {
    indexById.set(item.node.id, rank);
  });

  const radii = ranked.map((item, rank) =>
    planetRadiusForNode(
      item.node,
      nodeRadii?.get(item.node.id),
      rank === 0 && item.node.degree > 0,
    ),
  );

  // Initial tiered 3D distribution (core star -> mid worlds -> outer belt moons)
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  const zs = new Float64Array(count);

  for (let i = 0; i < count; i += 1) {
    const item = ranked[i]!;
    const frac = i / Math.max(1, count - 1);
    const tierFrac =
      i === 0 && item.node.degree > 0
        ? 0.08
        : item.node.degree <= 0 || item.node.isolated
          ? 0.8 + seededUnit(i + 11) * 0.22
          : 0.28 + Math.sqrt(frac) * 0.56;

    const r = galaxyRadius * tierFrac;
    const theta = i * GOLDEN_ANGLE + seededUnit(i * 3 + 7) * 0.45;
    // Soft tilted ecliptic profile: rich 3D depth (~0.62 aspect) without hollow spherical shell
    const latOffset = (seededUnit(i * 5 + 19) - 0.5) * (i === 0 ? 0.24 : 0.92);
    const cosLat = Math.sqrt(Math.max(0.18, 1 - latOffset * latOffset * 0.65));

    xs[i] = Math.cos(theta) * cosLat * r;
    ys[i] = latOffset * r * 0.58;
    zs[i] = Math.sin(theta) * cosLat * r;
  }

  // Unique undirected edge pairs for 3D spring attraction
  const linkPairs: [number, number][] = [];
  if (edges && edges.length > 0) {
    const seenPairs = new Set<string>();
    for (const edge of edges) {
      const ia = indexById.get(edge.from);
      const ib = indexById.get(edge.to);
      if (ia === undefined || ib === undefined || ia === ib) continue;
      const key = ia < ib ? `${ia}:${ib}` : `${ib}:${ia}`;
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      linkPairs.push([ia, ib]);
    }
  }

  const vx = new Float64Array(count);
  const vy = new Float64Array(count);
  const vz = new Float64Array(count);
  const maxR = galaxyRadius * 1.18;
  const iterations = 65;

  for (let iter = 0; iter < iterations; iter += 1) {
    const fx = new Float64Array(count);
    const fy = new Float64Array(count);
    const fz = new Float64Array(count);

    // 1. All-pairs 3D Coulomb repulsion + hard minimum clearance
    for (let i = 0; i < count; i += 1) {
      for (let j = i + 1; j < count; j += 1) {
        let dx = xs[j]! - xs[i]!;
        let dy = ys[j]! - ys[i]!;
        let dz = zs[j]! - zs[i]!;
        let dist = Math.hypot(dx, dy, dz);
        if (dist < 0.01) {
          dx = Math.cos((i + 1) * GOLDEN_ANGLE) * 0.5;
          dy = 0.25;
          dz = Math.sin((j + 1) * GOLDEN_ANGLE) * 0.5;
          dist = Math.hypot(dx, dy, dz);
        }
        const nx = dx / dist;
        const ny = dy / dist;
        const nz = dz / dist;

        const minClear = (radii[i]! + radii[j]!) * 3.1 + 14;
        const repulse = 1350 / (dist * dist + 140);
        let push = repulse;
        if (dist < minClear) {
          push += (minClear - dist) * 0.42;
        }
        fx[i]! -= nx * push;
        fy[i]! -= ny * push;
        fz[i]! -= nz * push;
        fx[j]! += nx * push;
        fy[j]! += ny * push;
        fz[j]! += nz * push;
      }
    }

    // 2. Spring attraction along relationship links (forms cohesive star constellations)
    for (const [ia, ib] of linkPairs) {
      const dx = xs[ib]! - xs[ia]!;
      const dy = ys[ib]! - ys[ia]!;
      const dz = zs[ib]! - zs[ia]!;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 1e-4) continue;
      const restLen = (radii[ia]! + radii[ib]!) * 3.8 + 28;
      const pull = (dist - restLen) * 0.065;
      const nx = dx / dist;
      const ny = dy / dist;
      const nz = dz / dist;
      fx[ia]! += nx * pull;
      fy[ia]! += ny * pull;
      fz[ia]! += nz * pull;
      fx[ib]! -= nx * pull;
      fy[ib]! -= ny * pull;
      fz[ib]! -= nz * pull;
    }

    // 3. Gentle galactic core gravity + soft ecliptic vertical flattening + hub anchor bias
    for (let i = 0; i < count; i += 1) {
      const hubPull = i === 0 && ranked[i]!.node.degree > 0 ? 0.06 : 0.016;
      fx[i]! -= xs[i]! * hubPull;
      fy[i]! -= ys[i]! * (hubPull + 0.024);
      fz[i]! -= zs[i]! * hubPull;

      vx[i] = (vx[i]! + fx[i]!) * 0.72;
      vy[i] = (vy[i]! + fy[i]!) * 0.72;
      vz[i] = (vz[i]! + fz[i]!) * 0.72;

      xs[i] = xs[i]! + vx[i]!;
      ys[i] = (ys[i]! + vy[i]!) * 0.992;
      zs[i] = zs[i]! + vz[i]!;

      const r = Math.hypot(xs[i]!, ys[i]!, zs[i]!);
      if (r > maxR) {
        const s = maxR / r;
        xs[i] = xs[i]! * s;
        ys[i] = ys[i]! * s;
        zs[i] = zs[i]! * s;
      }
    }
  }

  // Final strict minimum-distance polish pass & centroid centering
  for (let pass = 0; pass < 8; pass += 1) {
    for (let i = 0; i < count; i += 1) {
      for (let j = i + 1; j < count; j += 1) {
        const dx = xs[j]! - xs[i]!;
        const dy = ys[j]! - ys[i]!;
        const dz = zs[j]! - zs[i]!;
        const dist = Math.hypot(dx, dy, dz) || 0.01;
        const minClear = (radii[i]! + radii[j]!) * 3.1 + 14;
        if (dist < minClear) {
          const shift = (minClear - dist) * 0.52;
          const nx = dx / dist;
          const ny = dy / dist;
          const nz = dz / dist;
          xs[i] = xs[i]! - nx * shift;
          ys[i] = ys[i]! - ny * shift;
          zs[i] = zs[i]! - nz * shift;
          xs[j] = xs[j]! + nx * shift;
          ys[j] = ys[j]! + ny * shift;
          zs[j] = zs[j]! + nz * shift;
        }
      }
    }
  }

  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < count; i += 1) {
    cx += xs[i]!;
    cy += ys[i]!;
    cz += zs[i]!;
  }
  cx /= count;
  cy /= count;
  cz /= count;

  const result: GalaxyPlanetNode[] = [];
  for (let rank = 0; rank < count; rank += 1) {
    const item = ranked[rank]!;
    const px = xs[rank]! - cx;
    const py = ys[rank]! - cy;
    const pz = zs[rank]! - cz;
    const radius = radii[rank]!;
    const orbitRadius = Math.hypot(px, py, pz);

    const worldType: GalaxyWorldType =
      rank === 0 && item.node.degree > 0
        ? 'sun'
        : (WORLD_CYCLE[(rank - 1) % WORLD_CYCLE.length] ?? 'terrestrial');

    const paletteIndex =
      worldType === 'sun' || worldType === 'amber-mars'
        ? 2
        : worldType === 'terrestrial'
          ? 0
          : worldType === 'gas-giant'
            ? 1
            : worldType === 'ice-giant'
              ? 5
              : 4;

    const hasRing =
      worldType === 'gas-giant' || (radius >= 9.4 && worldType !== 'sun' && rank % 2 === 1);

    const axialTilt = (rank % 2 === 0 ? 1 : -1) * (0.14 + seededUnit(rank * 9 + 3) * 0.28);
    const spinSpeed = 0.08 + seededUnit(rank * 7 + 5) * 0.14;

    result.push({
      node: item.node,
      pos: { x: px, y: py, z: pz },
      radius,
      paletteIndex,
      hasRing,
      worldType,
      orbitRadius,
      axialTilt,
      spinSpeed,
    });
  }

  return result;
}

export function computeGalaxyOverviewCamera(
  planetCount: number,
  planets?: readonly GalaxyPlanetNode[],
): GalaxyCameraTarget {
  let boundingRadius = computeGalaxySphereRadius(planetCount);
  if (planets && planets.length > 0) {
    let maxDist = 72;
    for (const p of planets) {
      const d = Math.hypot(p.pos.x, p.pos.y, p.pos.z) + p.radius * 2.2;
      if (d > maxDist) maxDist = d;
    }
    boundingRadius = Math.max(82, maxDist);
  }
  return {
    pos: {
      x: boundingRadius * 0.22,
      y: boundingRadius * 0.72,
      z: boundingRadius * 2.15,
    },
    target: { x: 0, y: 0, z: 0 },
  };
}

export function computePlanetFlyInCamera(
  planet: GalaxyPlanetNode,
  currentCameraPos: Vec3,
): GalaxyCameraTarget {
  const dx = currentCameraPos.x - planet.pos.x;
  const dy = currentCameraPos.y - planet.pos.y;
  const dz = currentCameraPos.z - planet.pos.z;
  const viewLen = Math.hypot(dx, dy, dz);

  let dirX = 0.2;
  let dirY = 0.24;
  let dirZ = 0.95;

  if (viewLen > 4) {
    dirX = dx / viewLen;
    dirY = dy / viewLen;
    dirZ = dz / viewLen;
  } else {
    const distFromCenter = Math.hypot(planet.pos.x, planet.pos.y, planet.pos.z);
    if (distFromCenter > 4) {
      dirX = planet.pos.x / distFromCenter;
      dirY = planet.pos.y / distFromCenter;
      dirZ = planet.pos.z / distFromCenter;
    }
  }

  const elevatedY = dirY + 0.22;
  const dirNorm = Math.max(1e-4, Math.hypot(dirX, elevatedY, dirZ));
  const pullDistance = planet.radius * 4.2 + 22;
  return {
    pos: {
      x: planet.pos.x + (dirX / dirNorm) * pullDistance,
      y: planet.pos.y + (elevatedY / dirNorm) * pullDistance,
      z: planet.pos.z + (dirZ / dirNorm) * pullDistance,
    },
    target: { ...planet.pos },
  };
}

export function computeArcMidpoint3D(a: Vec3, b: Vec3, laneOffset: number): Vec3 {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const mz = (a.z + b.z) / 2;
  const chord = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const radialLen = Math.hypot(mx, my, mz);
  const outwardLift = Math.min(28, chord * 0.14);
  const rx = radialLen > 1 ? mx / radialLen : 0;
  const ry = radialLen > 1 ? my / radialLen : 1;
  const rz = radialLen > 1 ? mz / radialLen : 0;

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  let px = dy * rz - dz * ry;
  let py = dz * rx - dx * rz;
  let pz = dx * ry - dy * rx;
  const pLen = Math.hypot(px, py, pz);
  if (pLen > 1e-4) {
    px /= pLen;
    py /= pLen;
    pz /= pLen;
  } else {
    px = 0;
    py = 1;
    pz = 0;
  }
  const laneLift = laneOffset * Math.min(20, chord * 0.11);
  return {
    x: mx + rx * outwardLift + px * laneLift,
    y: my + ry * outwardLift + py * laneLift,
    z: mz + rz * outwardLift + pz * laneLift,
  };
}
