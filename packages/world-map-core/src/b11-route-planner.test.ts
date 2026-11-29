/**
 * M08-B11 Route geometry + AUTO planner tests (pure logic, no persistence).
 *
 * A. Geometry: distance, segment/rect crossing semantics
 * B. Passability contacts
 * C. AUTO planner: open field, detours, gaps, unreachable, endpoints
 * D. Constrained (RESTRICTED/SEASONAL/CUSTOM) regions: avoid vs cross
 * E. Determinism and input-order independence
 * F. Resource guard + invalid input
 * G. Terrain → obstacle projection
 */

import { describe, it, expect } from 'vitest';
import type { SpatialPosition } from '@hairuibo/shared-types';
import {
  AUTO_ROUTE_ALGORITHM,
  AUTO_ROUTE_COST_FACTORS,
  AUTO_ROUTE_MAX_CELLS,
  buildPassabilityObstacles,
  distance2D,
  findPassabilityContacts,
  isBuiltInRouteType,
  planAutoRoute,
  pointInRect,
  routeDistanceMeters,
  segmentCrossesRect,
  type EditableTerrainState,
  type PassabilityObstacle,
} from './index';

const EXTENT = { minX: 0, minY: 0, maxX: 100, maxY: 100 };

function obstacle(
  regionId: string,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  passability: PassabilityObstacle['passability'] = 'IMPASSABLE',
): PassabilityObstacle {
  return { regionId, terrainId: 'terrain-1', extent: { minX, minY, maxX, maxY }, passability };
}

function p(x: number, y: number, z?: number): SpatialPosition {
  return z === undefined ? { x, y } : { x, y, z };
}

function assertPathAvoids(
  points: readonly SpatialPosition[],
  rects: readonly PassabilityObstacle[],
) {
  for (let i = 0; i + 1 < points.length; i++) {
    for (const r of rects) {
      expect(
        segmentCrossesRect(
          points[i] as SpatialPosition,
          points[i + 1] as SpatialPosition,
          r.extent,
        ),
      ).toBe(false);
    }
  }
}

describe('B11 A. route geometry', () => {
  it('distance2D is Euclidean in meters and ignores z', () => {
    expect(distance2D(p(0, 0), p(3, 4))).toBe(5);
    expect(distance2D(p(0, 0, 100), p(3, 4, -50))).toBe(5);
  });

  it('routeDistanceMeters sums ordered segment lengths', () => {
    expect(routeDistanceMeters([])).toBe(0);
    expect(routeDistanceMeters([p(1, 1)])).toBe(0);
    expect(routeDistanceMeters([p(0, 0), p(3, 4), p(3, 10)])).toBe(11);
  });

  it('routeDistanceMeters depends on waypoint order', () => {
    const a = routeDistanceMeters([p(0, 0), p(10, 0), p(5, 0)]);
    const b = routeDistanceMeters([p(0, 0), p(5, 0), p(10, 0)]);
    expect(a).toBe(15);
    expect(b).toBe(10);
  });

  it('pointInRect treats the boundary as inside', () => {
    const r = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    expect(pointInRect(p(0, 0), r)).toBe(true);
    expect(pointInRect(p(10, 5), r)).toBe(true);
    expect(pointInRect(p(10.001, 5), r)).toBe(false);
  });

  const rect = { minX: 10, minY: 10, maxX: 20, maxY: 20 };

  it('segment through the interior crosses', () => {
    expect(segmentCrossesRect(p(0, 15), p(30, 15), rect)).toBe(true);
    expect(segmentCrossesRect(p(15, 0), p(15, 30), rect)).toBe(true);
    expect(segmentCrossesRect(p(0, 0), p(30, 30), rect)).toBe(true);
  });

  it('segment grazing an edge or touching a corner does not cross a positive-area rect', () => {
    expect(segmentCrossesRect(p(0, 10), p(30, 10), rect)).toBe(false);
    expect(segmentCrossesRect(p(0, 20), p(30, 20), rect)).toBe(false);
    expect(segmentCrossesRect(p(0, 20), p(10, 30), rect)).toBe(false);
    expect(segmentCrossesRect(p(5, 25), p(10, 20), rect)).toBe(false);
  });

  it('segment entirely outside does not cross; segment inside does', () => {
    expect(segmentCrossesRect(p(0, 0), p(5, 5), rect)).toBe(false);
    expect(segmentCrossesRect(p(12, 12), p(18, 18), rect)).toBe(true);
  });

  it('a zero-width wall is crossed by any contact', () => {
    const wall = { minX: 50, minY: 0, maxX: 50, maxY: 80 };
    expect(segmentCrossesRect(p(10, 40), p(90, 40), wall)).toBe(true);
    expect(segmentCrossesRect(p(10, 90), p(90, 90), wall)).toBe(false);
  });
});

describe('B11 B. passability contacts', () => {
  it('reports non-PASSABLE contacts ordered by segment then regionId', () => {
    const obstacles = [
      obstacle('r-b', 40, 0, 60, 100, 'RESTRICTED'),
      obstacle('r-a', 45, 0, 55, 100, 'IMPASSABLE'),
      obstacle('r-c', 45, 0, 55, 100, 'PASSABLE'),
    ];
    const contacts = findPassabilityContacts([p(0, 50), p(100, 50), p(100, 90)], obstacles);
    expect(contacts.map((c) => [c.segmentIndex, c.obstacle.regionId])).toEqual([
      [0, 'r-a'],
      [0, 'r-b'],
    ]);
  });

  it('returns nothing when the path avoids everything', () => {
    expect(findPassabilityContacts([p(0, 5), p(100, 5)], [obstacle('r', 40, 20, 60, 80)])).toEqual(
      [],
    );
  });
});

describe('B11 C. AUTO planner', () => {
  it('open field → direct line without a grid', () => {
    const r = planAutoRoute({ from: p(10, 10), to: p(90, 10), obstacles: [], extent: EXTENT });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.points).toEqual([p(10, 10), p(90, 10)]);
    expect(r.distanceMeters).toBe(80);
    expect(r.cellSizeMeters).toBe(0);
    expect(r.restrictedRegionIds).toEqual([]);
    expect(AUTO_ROUTE_ALGORITHM).toBe('GRID_ASTAR_V1');
  });

  it('null extent still plans (bounds derived from endpoints/obstacles)', () => {
    const r = planAutoRoute({ from: p(0, 0), to: p(10, 10), obstacles: [], extent: null });
    expect(r.ok).toBe(true);
  });

  it('IMPASSABLE wall in the way → detour that never crosses it, endpoints exact', () => {
    const wall = obstacle('wall', 45, 0, 55, 80);
    const r = planAutoRoute({ from: p(10, 50), to: p(90, 50), obstacles: [wall], extent: EXTENT });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.points[0]).toEqual(p(10, 50));
    expect(r.points[r.points.length - 1]).toEqual(p(90, 50));
    expect(r.points.length).toBeGreaterThan(2);
    assertPathAvoids(r.points, [wall]);
    expect(r.distanceMeters).toBeGreaterThan(80);
    expect(r.distanceMeters).toBeCloseTo(routeDistanceMeters(r.points), 9);
    // Must pass above the wall top (y >= 80) since the wall spans y 0..80.
    expect(Math.max(...r.points.map((q) => q.y))).toBeGreaterThanOrEqual(80);
    expect(r.cellSizeMeters).toBeGreaterThan(0);
  });

  it('uses the gap in a wall', () => {
    const walls = [obstacle('w-low', 45, 0, 55, 40), obstacle('w-high', 45, 60, 55, 100)];
    const r = planAutoRoute({ from: p(10, 50), to: p(90, 50), obstacles: walls, extent: EXTENT });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    assertPathAvoids(r.points, walls);
    // Through a 20m gap the path stays close to the straight line.
    expect(r.distanceMeters).toBeLessThan(85);
  });

  it('a zero-width wall is respected', () => {
    const wall = obstacle('thin', 50, 0, 50, 90);
    const r = planAutoRoute({ from: p(10, 40), to: p(90, 40), obstacles: [wall], extent: EXTENT });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    assertPathAvoids(r.points, [wall]);
    expect(Math.max(...r.points.map((q) => q.y))).toBeGreaterThanOrEqual(90);
  });

  it('sealed target → UNREACHABLE, never a fake straight line', () => {
    const ring = [
      obstacle('left', 80, 40, 82, 60),
      obstacle('right', 98, 40, 100, 60),
      obstacle('top', 80, 58, 100, 60),
      obstacle('bottom', 80, 40, 100, 42),
    ];
    const r = planAutoRoute({ from: p(10, 50), to: p(90, 50), obstacles: ring, extent: EXTENT });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe('UNREACHABLE');
  });

  it('endpoint inside an IMPASSABLE region → ENDPOINT_BLOCKED (start and end)', () => {
    const block = obstacle('lake', 40, 40, 60, 60);
    const start = planAutoRoute({
      from: p(50, 50),
      to: p(90, 90),
      obstacles: [block],
      extent: EXTENT,
    });
    const end = planAutoRoute({
      from: p(10, 10),
      to: p(50, 50),
      obstacles: [block],
      extent: EXTENT,
    });
    for (const r of [start, end]) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe('ENDPOINT_BLOCKED');
    }
  });

  it('endpoint outside the map extent → ENDPOINT_OUT_OF_EXTENT', () => {
    const r = planAutoRoute({ from: p(-1, 10), to: p(90, 10), obstacles: [], extent: EXTENT });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('ENDPOINT_OUT_OF_EXTENT');
  });

  it('endpoint on the border of the map extent is allowed', () => {
    const r = planAutoRoute({ from: p(0, 0), to: p(100, 100), obstacles: [], extent: EXTENT });
    expect(r.ok).toBe(true);
  });

  it('identical endpoints → zero-length direct route', () => {
    const r = planAutoRoute({ from: p(20, 20), to: p(20, 20), obstacles: [], extent: EXTENT });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.distanceMeters).toBe(0);
  });

  it('a diagonal detour around a corner never cuts through the blocker corner', () => {
    const block = obstacle('corner', 40, 40, 60, 60);
    const r = planAutoRoute({ from: p(20, 20), to: p(80, 80), obstacles: [block], extent: EXTENT });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    assertPathAvoids(r.points, [block]);
  });

  it('PASSABLE obstacles are ignored by the planner', () => {
    const r = planAutoRoute({
      from: p(10, 50),
      to: p(90, 50),
      obstacles: [obstacle('road', 40, 0, 60, 100, 'PASSABLE')],
      extent: EXTENT,
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.cellSizeMeters).toBe(0);
  });
});

describe('B11 D. constrained regions (RESTRICTED / SEASONAL / CUSTOM)', () => {
  it('avoids a RESTRICTED patch when a cheaper detour exists', () => {
    const patch = obstacle('patch', 40, 30, 60, 70, 'RESTRICTED');
    const r = planAutoRoute({ from: p(10, 50), to: p(90, 50), obstacles: [patch], extent: EXTENT });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    assertPathAvoids(r.points, [patch]);
    expect(r.restrictedRegionIds).toEqual([]);
  });

  it('still crosses a RESTRICTED band when it is the only way, and reports it', () => {
    const band = obstacle('band', 40, 0, 60, 100, 'RESTRICTED');
    const r = planAutoRoute({ from: p(10, 50), to: p(90, 50), obstacles: [band], extent: EXTENT });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.restrictedRegionIds).toEqual(['band']);
  });

  it('SEASONAL and CUSTOM bands are traversable too', () => {
    for (const passability of ['SEASONAL', 'CUSTOM'] as const) {
      const band = obstacle('band', 40, 0, 60, 100, passability);
      const r = planAutoRoute({
        from: p(10, 50),
        to: p(90, 50),
        obstacles: [band],
        extent: EXTENT,
      });
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.restrictedRegionIds).toEqual(['band']);
    }
  });

  it('cost factors are ordered RESTRICTED > SEASONAL > CUSTOM > 1', () => {
    expect(AUTO_ROUTE_COST_FACTORS.RESTRICTED).toBeGreaterThan(AUTO_ROUTE_COST_FACTORS.SEASONAL);
    expect(AUTO_ROUTE_COST_FACTORS.SEASONAL).toBeGreaterThan(AUTO_ROUTE_COST_FACTORS.CUSTOM);
    expect(AUTO_ROUTE_COST_FACTORS.CUSTOM).toBeGreaterThan(1);
  });

  it('IMPASSABLE overrides a RESTRICTED region it overlaps', () => {
    const obstacles = [
      obstacle('soft', 40, 0, 60, 100, 'RESTRICTED'),
      obstacle('hard', 45, 0, 55, 100, 'IMPASSABLE'),
    ];
    const r = planAutoRoute({ from: p(10, 50), to: p(90, 50), obstacles, extent: EXTENT });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('UNREACHABLE');
  });
});

describe('B11 E. determinism', () => {
  const walls = [obstacle('w1', 45, 0, 55, 80), obstacle('w2', 20, 60, 30, 100)];

  it('same input → identical output', () => {
    const a = planAutoRoute({ from: p(10, 50), to: p(90, 50), obstacles: walls, extent: EXTENT });
    const b = planAutoRoute({ from: p(10, 50), to: p(90, 50), obstacles: walls, extent: EXTENT });
    expect(a).toEqual(b);
  });

  it('obstacle input order does not change the result', () => {
    const a = planAutoRoute({ from: p(10, 50), to: p(90, 50), obstacles: walls, extent: EXTENT });
    const b = planAutoRoute({
      from: p(10, 50),
      to: p(90, 50),
      obstacles: [...walls].reverse(),
      extent: EXTENT,
    });
    expect(a).toEqual(b);
  });

  it('does not mutate its input', () => {
    const input = [...walls];
    const snapshot = JSON.stringify(input);
    planAutoRoute({ from: p(10, 50), to: p(90, 50), obstacles: input, extent: EXTENT });
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});

describe('B11 F. guards and invalid input', () => {
  it('rejects non-finite endpoints', () => {
    const r = planAutoRoute({
      from: p(Number.NaN, 0),
      to: p(1, 1),
      obstacles: [],
      extent: EXTENT,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('INVALID_INPUT');
  });

  it('rejects invalid obstacle extents', () => {
    const r = planAutoRoute({
      from: p(1, 1),
      to: p(2, 2),
      obstacles: [obstacle('bad', 10, 10, 5, 5)],
      extent: EXTENT,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('INVALID_INPUT');
  });

  it('rejects non-positive / non-finite cellSizeMeters', () => {
    for (const cellSizeMeters of [0, -1, Number.POSITIVE_INFINITY]) {
      const r = planAutoRoute({
        from: p(1, 1),
        to: p(2, 2),
        obstacles: [],
        extent: EXTENT,
        cellSizeMeters,
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe('INVALID_INPUT');
    }
  });

  it('refuses a grid beyond the resource guard', () => {
    const r = planAutoRoute({
      from: p(10, 50),
      to: p(90, 50),
      obstacles: [obstacle('wall', 45, 0, 55, 80)],
      extent: EXTENT,
      cellSizeMeters: 100 / Math.sqrt(AUTO_ROUTE_MAX_CELLS * 4),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('GRID_TOO_LARGE');
  });

  it('isBuiltInRouteType guards the route type list', () => {
    expect(isBuiltInRouteType('AUTO')).toBe(true);
    expect(isBuiltInRouteType('HAND_DRAWN')).toBe(true);
    expect(isBuiltInRouteType('GPS')).toBe(false);
  });
});

describe('B11 G. terrain → obstacle projection', () => {
  function region(
    id: string,
    extent: EditableTerrainState['regions'][number]['extent'],
    deletedAt: string | null = null,
  ) {
    return {
      id,
      projectId: 'p',
      terrainId: 't1',
      name: id,
      type: 'ZONE' as const,
      extent,
      description: null,
      metadata: null,
      sortOrder: 0,
      createdAt: 'x',
      updatedAt: 'x',
      deletedAt,
    };
  }
  function sem(regionId: string, passability: PassabilityObstacle['passability'] | null) {
    return {
      id: `s-${regionId}`,
      projectId: 'p',
      terrainId: 't1',
      regionId,
      waterType: null,
      waterSurfaceElevationMeters: null,
      waterMetadata: null,
      vegetationCategory: null,
      vegetationDensity: null,
      vegetationMetadata: null,
      infrastructureType: null,
      infrastructureMetadata: null,
      passability,
      semanticType: null,
      createdAt: 'x',
      updatedAt: 'x',
    };
  }

  it('keeps only extent-bearing, non-deleted regions with non-PASSABLE passability', () => {
    const state: EditableTerrainState = {
      terrainId: 't1',
      projectId: 'p',
      worldMapId: 'wm',
      normalizationStatus: 'NORMALIZED',
      elevationMapping: null,
      editOperations: [],
      regions: [
        region('r-b', { minX: 0, minY: 0, maxX: 1, maxY: 1 }),
        region('r-a', { minX: 2, minY: 2, maxX: 3, maxY: 3 }),
        region('r-pass', { minX: 0, minY: 0, maxX: 1, maxY: 1 }),
        region('r-null', { minX: 0, minY: 0, maxX: 1, maxY: 1 }),
        region('r-noext', null),
        region('r-del', { minX: 0, minY: 0, maxX: 1, maxY: 1 }, '2026-01-01'),
        region('r-nosem', { minX: 0, minY: 0, maxX: 1, maxY: 1 }),
      ],
      regionSemantics: [
        sem('r-b', 'IMPASSABLE'),
        sem('r-a', 'RESTRICTED'),
        sem('r-pass', 'PASSABLE'),
        sem('r-null', null),
        sem('r-noext', 'IMPASSABLE'),
        sem('r-del', 'IMPASSABLE'),
      ],
    };
    const result = buildPassabilityObstacles([state]);
    expect(result.map((o) => [o.regionId, o.passability, o.terrainId])).toEqual([
      ['r-a', 'RESTRICTED', 't1'],
      ['r-b', 'IMPASSABLE', 't1'],
    ]);
  });
});
