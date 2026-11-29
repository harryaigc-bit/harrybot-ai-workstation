/**
 * Pre-M14: World Map integration reservation — pure contract tests
 *
 * A. Coordinate frames (map LOGICAL_2D x=east/y=north; terrain Y-up x=east/z=south/y=up)
 * B. Placement: map ↔ terrain forward / inverse (origin, rotation, scale, elevation), round trips
 * C. Placement validation: invalid and non-invertible transforms are rejected
 * D. Stored placement: legacy (none stored) → identity; corrupt / invalid → reported, not replaced
 * E. Terrain validation: every code / reason, PINNED vs LEGACY_UNPINNED, content checks
 */

import { describe, it, expect } from 'vitest';
import {
  TERRAIN_COORDINATE_FRAME,
  TERRAIN_PLACEMENT_CONTRACT_VERSION,
  TERRAIN_SOURCE_FORMATS,
  TERRAIN_VALIDATION_REASONS,
  WORLD_MAP_COORDINATE_FRAME,
  type TerrainPlacement,
  type TerrainSourceProvenance,
} from '@hairuibo/shared-types';
import {
  DEFAULT_TERRAIN_PLACEMENT,
  TERRAIN_PLACEMENT_MAX_SCALE,
  TERRAIN_PLACEMENT_MIN_SCALE,
  mapPointToTerrain,
  parseStoredTerrainPlacement,
  terrainBoundsToMapExtent,
  terrainPointToMap,
  validateTerrainPlacement,
} from './integration/terrain-placement';
import {
  evaluateTerrainIntegration,
  terrainSourceProtection,
  type TerrainValidationInput,
} from './integration/terrain-validation';

const EPS = 1e-9;

function placement(overrides: Partial<TerrainPlacement> = {}): TerrainPlacement {
  return {
    contractVersion: TERRAIN_PLACEMENT_CONTRACT_VERSION,
    origin: { x: 0, y: 0, elevation: 0 },
    rotationDegrees: 0,
    scale: 1,
    ...overrides,
  };
}

function expectClose(actual: number | null, expected: number | null): void {
  if (expected === null) {
    expect(actual).toBeNull();
    return;
  }
  expect(actual).not.toBeNull();
  expect(Math.abs((actual as number) - expected)).toBeLessThan(
    EPS * Math.max(1, Math.abs(expected)),
  );
}

describe('Pre-M14 World Map integration contracts (pure)', () => {
  describe('A. coordinate frames', () => {
    it('map frame: x = EAST, y = NORTH, z = UP (elevation), meters, right-handed', () => {
      expect(WORLD_MAP_COORDINATE_FRAME.axes).toEqual([
        { axis: 'x', meaning: 'EAST' },
        { axis: 'y', meaning: 'NORTH' },
        { axis: 'z', meaning: 'UP' },
      ]);
      expect(WORLD_MAP_COORDINATE_FRAME.elevationAxis).toBe('z');
      expect(WORLD_MAP_COORDINATE_FRAME.unit).toBe('METER');
    });

    it('terrain frame: x = EAST, y = UP (elevation), z = SOUTH (right-handed Y-up)', () => {
      expect(TERRAIN_COORDINATE_FRAME.axes).toEqual([
        { axis: 'x', meaning: 'EAST' },
        { axis: 'y', meaning: 'UP' },
        { axis: 'z', meaning: 'SOUTH' },
      ]);
      expect(TERRAIN_COORDINATE_FRAME.elevationAxis).toBe('y');
    });

    it('identity placement maps east → +x, north → -z, elevation → y', () => {
      const p = DEFAULT_TERRAIN_PLACEMENT;
      expect(mapPointToTerrain({ x: 10, y: 0, elevation: null }, p)).toEqual({
        x: 10,
        y: null,
        z: 0,
      });
      expect(mapPointToTerrain({ x: 0, y: 10, elevation: null }, p)).toEqual({
        x: 0,
        y: null,
        z: -10,
      });
      expect(mapPointToTerrain({ x: 0, y: 0, elevation: 7 }, p)).toEqual({ x: 0, y: 7, z: 0 });
      expect(validateTerrainPlacement(p)).toEqual({ valid: true, errors: [] });
    });
  });

  describe('B. forward / inverse transform', () => {
    it('origin offset is subtracted map→terrain and added back terrain→map', () => {
      const p = placement({ origin: { x: 100, y: 200, elevation: 50 } });
      const t = mapPointToTerrain({ x: 110, y: 230, elevation: 55 }, p);
      expect(t).toEqual({ x: 10, y: 5, z: -30 });
      expect(terrainPointToMap(t, p)).toEqual({ x: 110, y: 230, elevation: 55 });
    });

    it('rotation is counter-clockwise about the up axis (90°: terrain east = map north)', () => {
      const p = placement({ rotationDegrees: 90 });
      // terrain +x (its own east) points to map north after a 90° CCW rotation
      const m = terrainPointToMap({ x: 1, y: null, z: 0 }, p);
      expectClose(m.x, 0);
      expectClose(m.y, 1);
      const t = mapPointToTerrain({ x: 0, y: 1, elevation: null }, p);
      expectClose(t.x, 1);
      expectClose(t.z, 0);
    });

    it('scale: map meters per terrain meter (2 → terrain coordinates halve), elevation scales too', () => {
      const p = placement({ scale: 2 });
      expect(mapPointToTerrain({ x: 10, y: 4, elevation: 6 }, p)).toEqual({ x: 5, y: 3, z: -2 });
      expect(terrainPointToMap({ x: 5, y: 3, z: -2 }, p)).toEqual({ x: 10, y: 4, elevation: 6 });
    });

    it('a 2D point without elevation keeps elevation null in both directions (no sampling)', () => {
      const p = placement({
        origin: { x: 1, y: 2, elevation: 300 },
        rotationDegrees: 33,
        scale: 3,
      });
      const t = mapPointToTerrain({ x: 5, y: 5, elevation: null }, p);
      expect(t.y).toBeNull();
      expect(terrainPointToMap(t, p).elevation).toBeNull();
    });

    it('round trip map → terrain → map is exact (≤1e-9 relative) for combined transforms', () => {
      const placements = [
        placement({
          origin: { x: -1234.5, y: 987.25, elevation: -20 },
          rotationDegrees: 37.5,
          scale: 0.25,
        }),
        placement({
          origin: { x: 5e5, y: -3e5, elevation: 1200 },
          rotationDegrees: -145,
          scale: 12,
        }),
        placement({ rotationDegrees: 359.999, scale: TERRAIN_PLACEMENT_MIN_SCALE }),
        placement({ rotationDegrees: -359.5, scale: TERRAIN_PLACEMENT_MAX_SCALE }),
      ];
      const points = [
        { x: 0, y: 0, elevation: 0 },
        { x: 1500.125, y: -42.5, elevation: 88.8 },
        { x: -7e4, y: 3.3e4, elevation: null },
      ];
      for (const p of placements) {
        for (const point of points) {
          const back = terrainPointToMap(mapPointToTerrain(point, p), p);
          expectClose(back.x, point.x);
          expectClose(back.y, point.y);
          expectClose(back.elevation, point.elevation);
          const t = { x: point.x, y: point.elevation, z: point.y };
          const tBack = mapPointToTerrain(terrainPointToMap(t, p), p);
          expectClose(tBack.x, t.x);
          expectClose(tBack.y, t.y);
          expectClose(tBack.z, t.z);
        }
      }
    });

    it('terrain bounds → axis-aligned map extent (rotated by 90° swaps the horizontal spans)', () => {
      const bounds = { minX: 0, maxX: 100, minY: -5, maxY: 40, minZ: -20, maxZ: 0 };
      expect(terrainBoundsToMapExtent(bounds, DEFAULT_TERRAIN_PLACEMENT)).toEqual({
        minX: 0,
        minY: 0,
        maxX: 100,
        maxY: 20,
      });
      const rotated = terrainBoundsToMapExtent(bounds, placement({ rotationDegrees: 90 }));
      expectClose(rotated.minX, -20);
      expectClose(rotated.maxX, 0);
      expectClose(rotated.minY, 0);
      expectClose(rotated.maxY, 100);
    });
  });

  describe('C. invalid / non-invertible transforms', () => {
    const invalid: Array<[string, unknown]> = [
      ['not an object', 'x'],
      ['null', null],
      ['array', []],
      ['wrong contract version', { ...placement(), contractVersion: '2.0.0' }],
      ['missing origin', { ...placement(), origin: undefined }],
      ['NaN origin', placement({ origin: { x: Number.NaN, y: 0, elevation: 0 } })],
      ['infinite origin', placement({ origin: { x: 0, y: Infinity, elevation: 0 } })],
      ['origin out of range', placement({ origin: { x: 2e9, y: 0, elevation: 0 } })],
      ['scale 0 (not invertible)', placement({ scale: 0 })],
      ['negative scale (mirrors, flips handedness)', placement({ scale: -1 })],
      ['scale below minimum', placement({ scale: TERRAIN_PLACEMENT_MIN_SCALE / 10 })],
      ['scale above maximum', placement({ scale: TERRAIN_PLACEMENT_MAX_SCALE * 10 })],
      ['infinite scale', placement({ scale: Infinity })],
      ['rotation 360', placement({ rotationDegrees: 360 })],
      ['rotation -360', placement({ rotationDegrees: -360 })],
      ['NaN rotation', placement({ rotationDegrees: Number.NaN })],
      ['unknown field', { ...placement(), skew: 1 }],
      ['unknown origin field', { ...placement(), origin: { x: 0, y: 0, elevation: 0, w: 1 } }],
    ];
    for (const [name, value] of invalid) {
      it(`rejects ${name}`, () => {
        const result = validateTerrainPlacement(value);
        expect(result.valid).toBe(false);
        expect(result.errors.length).toBeGreaterThan(0);
      });
    }
  });

  describe('D. stored placement / legacy maps', () => {
    it('no stored placement (legacy map) → identity placement, flagged as default', () => {
      for (const stored of [null, undefined, '']) {
        expect(parseStoredTerrainPlacement(stored)).toEqual({
          ok: true,
          placement: DEFAULT_TERRAIN_PLACEMENT,
          isDefault: true,
        });
      }
    });

    it('a valid stored placement round-trips and is not default', () => {
      const p = placement({ origin: { x: 3, y: 4, elevation: 5 }, rotationDegrees: 12, scale: 2 });
      expect(parseStoredTerrainPlacement(JSON.stringify(p))).toEqual({
        ok: true,
        placement: p,
        isDefault: false,
      });
    });

    it('corrupt JSON or an invalid stored value is reported, never silently replaced', () => {
      expect(parseStoredTerrainPlacement('{not json').ok).toBe(false);
      expect(parseStoredTerrainPlacement(JSON.stringify(placement({ scale: 0 }))).ok).toBe(false);
    });
  });

  describe('E. terrain validation', () => {
    const HASH = 'a'.repeat(64);
    const OTHER = 'b'.repeat(64);

    function pinned(overrides: Partial<TerrainSourceProvenance> = {}): TerrainSourceProvenance {
      return {
        terrainSourceId: 'src-1',
        terrainId: 't1',
        terrainVersionId: 'tv1',
        assetId: 'a1',
        assetVersionId: 'av1',
        sourceType: 'MODEL',
        format: 'GLB',
        fileHash: HASH,
        fileSize: 10,
        sourceVersion: 1,
        normalizationVersion: '1.0.0',
        createdAt: '2026-10-12T00:00:00.000Z',
        ...overrides,
      };
    }
    const legacy = (o: Partial<TerrainSourceProvenance> = {}): TerrainSourceProvenance =>
      pinned({
        terrainVersionId: null,
        assetVersionId: null,
        fileSize: null,
        sourceVersion: null,
        ...o,
      });

    function input(overrides: Partial<TerrainValidationInput> = {}): TerrainValidationInput {
      return {
        worldMapId: 'm1',
        terrain: { terrainId: 't1', status: 'NORMALIZED' },
        placementValid: true,
        sources: [pinned()],
        assets: new Map([['a1', { exists: true, currentVersionId: 'av1', hashSha256: HASH }]]),
        assetVersions: new Map([['av1', { exists: true, hashSha256: HASH }]]),
        bindings: [{ assetId: 'a1', sourceType: 'MODEL' }],
        contentChecks: null,
        ...overrides,
      };
    }
    const reasons = (i: TerrainValidationInput): string[] =>
      evaluateTerrainIntegration(i).issues.map((x) => `${x.code}/${x.reason}/${x.severity}`);

    it('the supported formats equal the B06 adapter ids', () => {
      expect([...TERRAIN_SOURCE_FORMATS]).toEqual([
        'GLB',
        'GLTF',
        'OBJ',
        'FBX',
        'STL',
        'HEIGHTMAP',
      ]);
    });

    it('no terrain → NOT_CONFIGURED; pending → NOT_CONFIGURED + warning; failed → ERROR', () => {
      expect(evaluateTerrainIntegration(input({ terrain: null, sources: [] }))).toMatchObject({
        state: 'NOT_CONFIGURED',
        terrainId: null,
        sourceProtection: 'NO_SOURCES',
        issues: [],
      });
      expect(
        evaluateTerrainIntegration(input({ terrain: { terrainId: 't1', status: 'PENDING' } }))
          .state,
      ).toBe('NOT_CONFIGURED');
      const failed = evaluateTerrainIntegration(
        input({ terrain: { terrainId: 't1', status: 'FAILED' } }),
      );
      expect(failed.state).toBe('ERROR');
      expect(failed.issues[0]?.reason).toBe('TERRAIN_NORMALIZATION_FAILED');
    });

    it('pinned, intact, current → READY / PINNED with no issues', () => {
      const r = evaluateTerrainIntegration(input({ contentChecks: new Map([['src-1', 'OK']]) }));
      expect(r).toMatchObject({
        state: 'READY',
        sourceProtection: 'PINNED',
        contentVerified: true,
      });
      expect(r.issues).toEqual([]);
    });

    it('asset replaced after pin → still READY (old version valid) + VERSION_CONFLICT warning', () => {
      const i = input({
        assets: new Map([['a1', { exists: true, currentVersionId: 'av2', hashSha256: OTHER }]]),
      });
      expect(evaluateTerrainIntegration(i).state).toBe('READY');
      expect(reasons(i)).toEqual(['VERSION_CONFLICT/ASSET_REPLACED_AFTER_PIN/WARNING']);
    });

    it('missing pinned version / asset / file → MISSING_ASSET errors', () => {
      expect(reasons(input({ assetVersions: new Map() }))).toEqual([
        'MISSING_ASSET/ASSET_VERSION_GONE/ERROR',
      ]);
      expect(reasons(input({ assets: new Map(), assetVersions: new Map() }))).toEqual([
        'MISSING_ASSET/ASSET_GONE/ERROR',
      ]);
      const file = input({ contentChecks: new Map([['src-1', 'MISSING']]) });
      expect(reasons(file)).toEqual(['MISSING_ASSET/ASSET_FILE_MISSING/ERROR']);
      expect(evaluateTerrainIntegration(file).state).toBe('ERROR');
    });

    it('corrupted / overwritten pinned bytes or record mismatch → INVALID_SOURCE errors', () => {
      expect(reasons(input({ contentChecks: new Map([['src-1', 'MISMATCH']]) }))).toEqual([
        'INVALID_SOURCE/PINNED_CONTENT_MISMATCH/ERROR',
      ]);
      expect(
        reasons(input({ assetVersions: new Map([['av1', { exists: true, hashSha256: OTHER }]]) })),
      ).toEqual(['INVALID_SOURCE/PINNED_CONTENT_MISMATCH/ERROR']);
      expect(reasons(input({ sources: [pinned({ format: 'DAE' as never })] }))).toContain(
        'INVALID_SOURCE/UNSUPPORTED_FORMAT/ERROR',
      );
    });

    it('legacy unpinned sources are LEGACY_UNPINNED (never PINNED) with an explicit warning', () => {
      const i = input({ sources: [legacy()], assetVersions: new Map() });
      const r = evaluateTerrainIntegration(i);
      expect(r.sourceProtection).toBe('LEGACY_UNPINNED');
      expect(r.state).toBe('READY');
      expect(reasons(i)).toEqual(['UNSUPPORTED_STATE/SOURCE_NOT_PINNED/WARNING']);
      expect(terrainSourceProtection([pinned(), legacy({ terrainSourceId: 'src-2' })])).toBe(
        'LEGACY_UNPINNED',
      );
    });

    it('legacy source whose Asset content changed → BOUND_SOURCE_CHANGED error (bytes unrecoverable)', () => {
      const i = input({
        sources: [legacy()],
        assets: new Map([['a1', { exists: true, currentVersionId: null, hashSha256: OTHER }]]),
      });
      expect(reasons(i)).toEqual([
        'UNSUPPORTED_STATE/SOURCE_NOT_PINNED/WARNING',
        'VERSION_CONFLICT/BOUND_SOURCE_CHANGED/ERROR',
      ]);
    });

    it('bindings changed after normalization → VERSION_CONFLICT warning', () => {
      expect(reasons(input({ bindings: [] }))).toEqual([
        'VERSION_CONFLICT/BINDING_CHANGED_AFTER_NORMALIZATION/WARNING',
      ]);
      expect(reasons(input({ bindings: [{ assetId: 'a9', sourceType: 'MODEL' }] }))).toEqual([
        'VERSION_CONFLICT/BINDING_CHANGED_AFTER_NORMALIZATION/WARNING',
      ]);
    });

    it('invalid stored placement → UNSUPPORTED_STATE / PLACEMENT_INVALID error', () => {
      expect(reasons(input({ placementValid: false }))).toEqual([
        'UNSUPPORTED_STATE/PLACEMENT_INVALID/ERROR',
      ]);
    });

    it('every issue message is Chinese and every reason is a declared reason', () => {
      const all = [
        input({ terrain: { terrainId: 't1', status: 'FAILED' } }),
        input({ placementValid: false, bindings: [], assetVersions: new Map() }),
        input({ sources: [legacy()], assets: new Map() }),
      ].flatMap((i) => evaluateTerrainIntegration(i).issues);
      for (const issue of all) {
        expect(issue.message).toMatch(/[一-鿿]/);
        expect(TERRAIN_VALIDATION_REASONS).toContain(issue.reason);
      }
    });
  });
});
