/**
 * M08-B07: Terrain Schema — pure contract tests
 *
 * A. TerrainNormalizationStatus (isTerrainNormalizationStatus)
 * B. TERRAIN_NORMALIZATION_VERSION / DEFAULT_TERRAIN_NORMALIZATION_SETTINGS
 * C. validateTerrainCanonicalBounds (valid + invalid)
 * D. Type identity (TerrainId ≠ AssetId ≠ WorldMapId)
 */

import { describe, it, expect } from 'vitest';
import {
  TERRAIN_NORMALIZATION_STATUSES,
  isTerrainNormalizationStatus,
  TERRAIN_NORMALIZATION_VERSION,
  DEFAULT_TERRAIN_NORMALIZATION_SETTINGS,
  validateTerrainCanonicalBounds,
  type TerrainCanonicalBounds,
} from './schema/terrain-schema';

// ---- A. TerrainNormalizationStatus ----

describe('TerrainNormalizationStatus', () => {
  it('accepts all three valid statuses', () => {
    expect(isTerrainNormalizationStatus('PENDING')).toBe(true);
    expect(isTerrainNormalizationStatus('NORMALIZED')).toBe(true);
    expect(isTerrainNormalizationStatus('FAILED')).toBe(true);
  });

  it('rejects invalid strings', () => {
    expect(isTerrainNormalizationStatus('PROCESSING')).toBe(false);
    expect(isTerrainNormalizationStatus('')).toBe(false);
    expect(isTerrainNormalizationStatus('pending')).toBe(false); // case-sensitive
  });

  it('TERRAIN_NORMALIZATION_STATUSES has exactly 3 entries', () => {
    expect(TERRAIN_NORMALIZATION_STATUSES).toHaveLength(3);
    expect(TERRAIN_NORMALIZATION_STATUSES).toEqual(['PENDING', 'NORMALIZED', 'FAILED']);
  });
});

// ---- B. Version / Settings ----

describe('TERRAIN_NORMALIZATION_VERSION', () => {
  it('is semver string', () => {
    expect(TERRAIN_NORMALIZATION_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('is 1.0.0 for B07', () => {
    expect(TERRAIN_NORMALIZATION_VERSION).toBe('1.0.0');
  });

  it('DEFAULT_TERRAIN_NORMALIZATION_SETTINGS uses current version', () => {
    expect(DEFAULT_TERRAIN_NORMALIZATION_SETTINGS.normalizationVersion).toBe(
      TERRAIN_NORMALIZATION_VERSION,
    );
  });
});

// ---- C. validateTerrainCanonicalBounds ----

describe('validateTerrainCanonicalBounds', () => {
  const validBounds: TerrainCanonicalBounds = {
    minX: -10,
    minY: 0,
    minZ: -5,
    maxX: 10,
    maxY: 20,
    maxZ: 5,
  };

  it('returns null for valid bounds', () => {
    expect(validateTerrainCanonicalBounds(validBounds)).toBeNull();
  });

  it('returns null for zero-size bounds (degenerate but valid)', () => {
    const zeroBounds: TerrainCanonicalBounds = {
      minX: 0,
      minY: 0,
      minZ: 0,
      maxX: 0,
      maxY: 0,
      maxZ: 0,
    };
    expect(validateTerrainCanonicalBounds(zeroBounds)).toBeNull();
  });

  it('rejects non-finite minX', () => {
    expect(validateTerrainCanonicalBounds({ ...validBounds, minX: Infinity })).toMatch(
      /minX.*finite/,
    );
    expect(validateTerrainCanonicalBounds({ ...validBounds, minX: NaN })).toMatch(/minX.*finite/);
  });

  it('rejects non-finite maxY', () => {
    expect(validateTerrainCanonicalBounds({ ...validBounds, maxY: -Infinity })).toMatch(
      /minY.*finite|maxY.*finite/,
    );
  });

  it('rejects minX > maxX', () => {
    expect(validateTerrainCanonicalBounds({ ...validBounds, minX: 10, maxX: -10 })).toMatch(
      /minX.*maxX/,
    );
  });

  it('rejects minY > maxY', () => {
    expect(validateTerrainCanonicalBounds({ ...validBounds, minY: 20, maxY: 0 })).toMatch(
      /minY.*maxY/,
    );
  });

  it('rejects minZ > maxZ', () => {
    expect(validateTerrainCanonicalBounds({ ...validBounds, minZ: 5, maxZ: -5 })).toMatch(
      /minZ.*maxZ/,
    );
  });

  it('accepts equal min/max (point bounds)', () => {
    const point: TerrainCanonicalBounds = { minX: 1, minY: 2, minZ: 3, maxX: 1, maxY: 2, maxZ: 3 };
    expect(validateTerrainCanonicalBounds(point)).toBeNull();
  });
});
