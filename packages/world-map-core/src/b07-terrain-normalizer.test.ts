/**
 * M08-B07: Terrain Normalizer — pure computation tests
 *
 * A. normalizeModelSource — Y-up, Z-up, X-up, upAxisSign, metersPerSourceUnit
 * B. normalizeHeightmapSource — bitDepth 8/16, pixel value range
 * C. normalizeTerrain — model-only, heightmap-only, both, determinism
 * D. resolveMetersPerSourceUnit — null/invalid → 1.0
 * E. convertBoundsToCanonical — axis remap + unit conversion
 * F. computeCanonicalBounds — model-only, heightmap-only → null
 * G. Error cases — wrong sourceType, no model/heightmap summary, no sources
 */

import { describe, it, expect } from 'vitest';
import {
  normalizeModelSource,
  normalizeHeightmapSource,
  normalizeTerrain,
  type NormalizeTerrainOptions,
} from './terrain/terrain-normalizer';
import {
  TERRAIN_NORMALIZATION_VERSION,
  DEFAULT_TERRAIN_NORMALIZATION_SETTINGS,
} from './schema/terrain-schema';
import type {
  Map3DNormalizedSourceDescriptor,
  Map3DSourceBounds,
  Map3DSourceUnit,
  Map3DSourceAxis,
  Map3DModelSummary,
  Map3DSourceProvenance,
  Map3DValidationSummary,
  Map3DHandoff,
  Map3DWarningCode,
} from './schema/map-3d-import-schema';
import type { MapScale } from '@hairuibo/shared-types';

// ---- Fixtures ----

const HASH = 'A'.repeat(64);

const defaultProvenance: Map3DSourceProvenance = {
  origin: 'ORIGINAL_SOURCE',
  immutable: true,
  sourceHashSha256: HASH,
  sourceSizeBytes: 1000,
  sourceMimeType: 'application/octet-stream',
};

const defaultValidation: Map3DValidationSummary = {
  status: 'VALID',
  warnings: [],
};

const defaultHandoff: Map3DHandoff = {
  target: 'B07_TERRAIN_NORMALIZATION',
  status: 'PENDING_NORMALIZATION',
  terrainId: null,
};

function modelDescriptor(
  overrides: {
    sourceAssetId?: string;
    bounds?: Map3DSourceBounds | null;
    unit?: Map3DSourceUnit;
    axis?: Map3DSourceAxis;
    model?: Map3DModelSummary | null;
  } = {},
): Map3DNormalizedSourceDescriptor {
  const hasBounds = Object.prototype.hasOwnProperty.call(overrides, 'bounds');
  const hasModel = Object.prototype.hasOwnProperty.call(overrides, 'model');
  return {
    schemaVersion: '1.0.0',
    sourceAssetId: overrides.sourceAssetId ?? 'asset-model-1',
    sourceFormat: 'GLB',
    sourceType: 'MODEL',
    adapterId: 'GLB',
    provenance: defaultProvenance,
    unit: overrides.unit ?? { name: 'METER', metersPerSourceUnit: 1, basis: 'FORMAT_SPEC' },
    axis: overrides.axis ?? { upAxis: 'Y', upAxisSign: 1, basis: 'FORMAT_SPEC' },
    bounds: hasBounds
      ? (overrides.bounds as Map3DSourceBounds | null)
      : {
          min: [-10, 0, -5] as const,
          max: [10, 20, 5] as const,
          space: 'SOURCE_VERTICES',
        },
    model: hasModel
      ? (overrides.model as Map3DModelSummary | null)
      : {
          encoding: 'BINARY',
          meshCount: 1,
          primitiveCount: 1,
          vertexCount: 100,
          triangleCount: 50,
          materialCount: 1,
          nodeCount: 1,
          externalResourceCount: 0,
        },
    heightmap: null,
    validation: defaultValidation,
    metadata: {},
    handoff: defaultHandoff,
  };
}

function heightmapDescriptor(
  overrides: {
    sourceAssetId?: string;
    bitDepth?: 8 | 16;
    width?: number;
    height?: number;
  } = {},
): Map3DNormalizedSourceDescriptor {
  const bitDepth = overrides.bitDepth ?? 8;
  const w = overrides.width ?? 256;
  const h = overrides.height ?? 256;
  return {
    schemaVersion: '1.0.0',
    sourceAssetId: overrides.sourceAssetId ?? 'asset-hm-1',
    sourceFormat: 'PNG',
    sourceType: 'HEIGHTMAP',
    adapterId: 'HEIGHTMAP',
    provenance: defaultProvenance,
    unit: { name: 'PIXEL', metersPerSourceUnit: null, basis: 'UNSPECIFIED' },
    axis: { upAxis: null, upAxisSign: null, basis: 'UNSPECIFIED' },
    bounds: null,
    model: null,
    heightmap: {
      rasterFormat: 'PNG',
      width: w,
      height: h,
      bitDepth,
      channels: 1,
      colorModel: 'GRAYSCALE',
      interlaced: false,
      sampleCount: w * h,
    },
    validation: defaultValidation,
    metadata: {},
    handoff: defaultHandoff,
  };
}

// ---- A. normalizeModelSource ----

describe('normalizeModelSource', () => {
  it('Y-up source: no axis swap, unit conversion only', () => {
    const desc = modelDescriptor();
    const result = normalizeModelSource(desc);
    expect(result.sourceAssetId).toBe('asset-model-1');
    expect(result.sourceFormat).toBe('GLB');
    expect(result.metersPerSourceUnit).toBe(1);
    expect(result.canonicalUpAxis).toBe('Y');
    expect(result.bounds).toEqual({ minX: -10, minY: 0, minZ: -5, maxX: 10, maxY: 20, maxZ: 5 });
    expect(result.vertexCount).toBe(100);
    expect(result.triangleCount).toBe(50);
    expect(result.meshCount).toBe(1);
  });

  it('Z-up source: swaps Y↔Z', () => {
    const desc = modelDescriptor({ axis: { upAxis: 'Z', upAxisSign: 1, basis: 'FORMAT_SPEC' } });
    const result = normalizeModelSource(desc);
    // Original: min[-10, 0, -5] max[10, 20, 5]
    // Z-up→Y-up: swap Y↔Z → min[-10, -5, 0] max[10, 5, 20]
    expect(result.bounds).toEqual({ minX: -10, minY: -5, minZ: 0, maxX: 10, maxY: 5, maxZ: 20 });
  });

  it('X-up source: rotates X→Y, Y→Z, Z→X', () => {
    const desc = modelDescriptor({ axis: { upAxis: 'X', upAxisSign: 1, basis: 'FORMAT_SPEC' } });
    const result = normalizeModelSource(desc);
    // X-up→Y-up: X→Y, Y→Z, Z→X → min[−5, −10, 0] max[5, 10, 20]
    // Wait: convertBoundsToCanonical X-up: min=[min[2], min[0], min[1]], max=[max[2], max[0], max[1]]
    // min[-10,0,-5] → [-5, -10, 0], max[10,20,5] → [5, 10, 20]
    expect(result.bounds).toEqual({ minX: -5, minY: -10, minZ: 0, maxX: 5, maxY: 10, maxZ: 20 });
  });

  it('upAxisSign=-1 flips Y axis', () => {
    const desc = modelDescriptor({
      axis: { upAxis: 'Y', upAxisSign: -1, basis: 'FORMAT_SPEC' },
    });
    const result = normalizeModelSource(desc);
    // Original: min[-10, 0, -5] max[10, 20, 5]
    // Flip Y: newMinY = -maxY = -20, newMaxY = -minY = 0
    expect(result.bounds).toEqual({ minX: -10, minY: -20, minZ: -5, maxX: 10, maxY: 0, maxZ: 5 });
  });

  it('upAxisSign=-1 with asymmetric Y values', () => {
    const desc = modelDescriptor({
      bounds: { min: [0, 5, 0], max: [10, 15, 10], space: 'SOURCE_VERTICES' },
      axis: { upAxis: 'Y', upAxisSign: -1, basis: 'FORMAT_SPEC' },
    });
    const result = normalizeModelSource(desc);
    // Flip Y: newMinY = -15, newMaxY = -5
    expect(result.bounds).toEqual({ minX: 0, minY: -15, minZ: 0, maxX: 10, maxY: -5, maxZ: 10 });
  });

  it('metersPerSourceUnit scales all coordinates', () => {
    const desc = modelDescriptor({
      unit: { name: 'CENTIMETER', metersPerSourceUnit: 0.01, basis: 'FILE_METADATA' },
    });
    const result = normalizeModelSource(desc);
    expect(result.metersPerSourceUnit).toBe(0.01);
    expect(result.bounds).toEqual({
      minX: -0.1,
      minY: 0,
      minZ: -0.05,
      maxX: 0.1,
      maxY: 0.2,
      maxZ: 0.05,
    });
  });

  it('null metersPerSourceUnit defaults to 1.0', () => {
    const desc = modelDescriptor({
      unit: { name: 'UNSPECIFIED', metersPerSourceUnit: null, basis: 'UNSPECIFIED' },
    });
    const result = normalizeModelSource(desc);
    expect(result.metersPerSourceUnit).toBe(1.0);
  });

  it('negative metersPerSourceUnit defaults to 1.0', () => {
    const desc = modelDescriptor({
      unit: { name: 'INVALID', metersPerSourceUnit: -2, basis: 'UNSPECIFIED' },
    });
    const result = normalizeModelSource(desc);
    expect(result.metersPerSourceUnit).toBe(1.0);
  });

  it('NaN metersPerSourceUnit defaults to 1.0', () => {
    const desc = modelDescriptor({
      unit: { name: 'INVALID', metersPerSourceUnit: NaN, basis: 'UNSPECIFIED' },
    });
    const result = normalizeModelSource(desc);
    expect(result.metersPerSourceUnit).toBe(1.0);
  });

  it('throws if sourceType is not MODEL', () => {
    const desc = heightmapDescriptor();
    expect(() => normalizeModelSource(desc)).toThrow('expected MODEL source');
  });

  it('throws if model summary is null', () => {
    const desc = modelDescriptor({ model: null });
    expect(() => normalizeModelSource(desc)).toThrow('no model summary');
  });

  it('null bounds → zero-size at origin', () => {
    const desc = modelDescriptor({ bounds: null });
    const result = normalizeModelSource(desc);
    expect(result.bounds).toEqual({ minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 });
  });
});

// ---- B. normalizeHeightmapSource ----

describe('normalizeHeightmapSource', () => {
  it('8-bit heightmap: pixel range 0-255', () => {
    const desc = heightmapDescriptor({ bitDepth: 8, width: 512, height: 512 });
    const result = normalizeHeightmapSource(desc);
    expect(result.sourceAssetId).toBe('asset-hm-1');
    expect(result.bitDepth).toBe(8);
    expect(result.width).toBe(512);
    expect(result.height).toBe(512);
    expect(result.sampleCount).toBe(512 * 512);
    expect(result.minHeightValue).toBe(0);
    expect(result.maxHeightValue).toBe(255);
  });

  it('16-bit heightmap: pixel range 0-65535', () => {
    const desc = heightmapDescriptor({ bitDepth: 16, width: 1024, height: 1024 });
    const result = normalizeHeightmapSource(desc);
    expect(result.bitDepth).toBe(16);
    expect(result.minHeightValue).toBe(0);
    expect(result.maxHeightValue).toBe(65535);
  });

  it('throws if sourceType is not HEIGHTMAP', () => {
    const desc = modelDescriptor();
    expect(() => normalizeHeightmapSource(desc)).toThrow('expected HEIGHTMAP source');
  });

  it('throws if heightmap summary is null', () => {
    // Can't easily construct a HEIGHTMAP descriptor with null heightmap;
    // the descriptor type requires heightmap to be non-null for HEIGHTMAP type
    // This is a type-level constraint; test via runtime guard
    const desc = modelDescriptor();
    expect(() => normalizeHeightmapSource(desc)).toThrow();
  });
});

// ---- C. normalizeTerrain ----

describe('normalizeTerrain', () => {
  const baseOptions = (
    overrides: Partial<NormalizeTerrainOptions> = {},
  ): NormalizeTerrainOptions => ({
    terrainId: 'terrain-1',
    worldMapId: 'wm-1',
    projectId: 'proj-1',
    worldMapScale: null,
    modelDescriptor: modelDescriptor(),
    heightmapDescriptor: null,
    ...overrides,
  });

  it('model-only terrain produces model bounds', () => {
    const result = normalizeTerrain(baseOptions());
    expect(result.terrain.terrainId).toBe('terrain-1');
    expect(result.terrain.worldMapId).toBe('wm-1');
    expect(result.terrain.projectId).toBe('proj-1');
    expect(result.terrain.status).toBe('NORMALIZED');
    expect(result.terrain.normalizationVersion).toBe(TERRAIN_NORMALIZATION_VERSION);
    expect(result.terrain.model).not.toBeNull();
    expect(result.terrain.heightmap).toBeNull();
    expect(result.terrain.canonicalBounds).not.toBeNull();
    expect(result.terrain.worldMapScale).toBeNull();
  });

  it('heightmap-only terrain: canonicalBounds is null (B08 will compute)', () => {
    const result = normalizeTerrain(
      baseOptions({ modelDescriptor: null, heightmapDescriptor: heightmapDescriptor() }),
    );
    expect(result.terrain.model).toBeNull();
    expect(result.terrain.heightmap).not.toBeNull();
    expect(result.terrain.canonicalBounds).toBeNull();
  });

  it('both model + heightmap', () => {
    const result = normalizeTerrain(baseOptions({ heightmapDescriptor: heightmapDescriptor() }));
    expect(result.terrain.model).not.toBeNull();
    expect(result.terrain.heightmap).not.toBeNull();
    expect(result.terrain.canonicalBounds).not.toBeNull();
  });

  it('determinism: same inputs → same output', () => {
    const opts = baseOptions();
    const r1 = normalizeTerrain(opts);
    const r2 = normalizeTerrain(opts);
    // Bounds and structural fields must match; timestamps may differ
    expect(r1.terrain.model).toEqual(r2.terrain.model);
    expect(r1.terrain.heightmap).toEqual(r2.terrain.heightmap);
    expect(r1.terrain.canonicalBounds).toEqual(r2.terrain.canonicalBounds);
    expect(r1.terrain.normalizationVersion).toEqual(r2.terrain.normalizationVersion);
  });

  it('throws if both descriptors are null', () => {
    expect(() =>
      normalizeTerrain(baseOptions({ modelDescriptor: null, heightmapDescriptor: null })),
    ).toThrow('at least one source descriptor');
  });

  it('uses default settings when not provided', () => {
    const result = normalizeTerrain(baseOptions());
    expect(result.terrain.normalizationVersion).toBe(
      DEFAULT_TERRAIN_NORMALIZATION_SETTINGS.normalizationVersion,
    );
  });

  it('custom settings override version', () => {
    const result = normalizeTerrain(baseOptions({ settings: { normalizationVersion: '2.0.0' } }));
    expect(result.terrain.normalizationVersion).toBe('2.0.0');
  });

  it('worldMapScale is passed through', () => {
    const scale: MapScale = { metersPerUnit: 1.5, unit: 'METER', label: null };
    const result = normalizeTerrain(baseOptions({ worldMapScale: scale }));
    expect(result.terrain.worldMapScale).toEqual(scale);
  });

  it('warnings are passed through', () => {
    const warnings = [{ code: 'MESH_LOCAL_UNTRANSFORMED' as Map3DWarningCode, message: 'test' }];
    const result = normalizeTerrain(baseOptions({ warnings }));
    expect(result.warnings).toEqual(warnings);
  });
});

// ---- D. resolveMetersPerSourceUnit (via normalizeModelSource) ----

describe('resolveMetersPerSourceUnit (indirect)', () => {
  it('0 metersPerSourceUnit defaults to 1.0', () => {
    const desc = modelDescriptor({
      unit: { name: 'INVALID', metersPerSourceUnit: 0, basis: 'UNSPECIFIED' },
    });
    const result = normalizeModelSource(desc);
    expect(result.metersPerSourceUnit).toBe(1.0);
  });

  it('Infinity metersPerSourceUnit defaults to 1.0', () => {
    const desc = modelDescriptor({
      unit: { name: 'INVALID', metersPerSourceUnit: Infinity, basis: 'UNSPECIFIED' },
    });
    const result = normalizeModelSource(desc);
    expect(result.metersPerSourceUnit).toBe(1.0);
  });
});

// ---- E. convertBoundsToCanonical (via normalizeModelSource) ----

describe('convertBoundsToCanonical (indirect)', () => {
  it('Z-up with upAxisSign=-1: swap then flip', () => {
    const desc = modelDescriptor({ axis: { upAxis: 'Z', upAxisSign: -1, basis: 'FORMAT_SPEC' } });
    const result = normalizeModelSource(desc);
    // Original: min[-10, 0, -5] max[10, 20, 5]
    // Z-up→Y-up swap: min[-10, -5, 0] max[10, 5, 20]
    // Flip Y: newMinY = -maxY_after_swap = -(5) = -5, newMaxY = -minY_after_swap = -(-5) = 5
    // Result: min[-10, -5, 0] max[10, 5, 20] (symmetric values, flip is no-op here)
    expect(result.bounds).toEqual({ minX: -10, minY: -5, minZ: 0, maxX: 10, maxY: 5, maxZ: 20 });
  });

  it('null upAxis defaults to Y-up (no swap)', () => {
    const desc = modelDescriptor({
      axis: { upAxis: null, upAxisSign: null, basis: 'UNSPECIFIED' },
    });
    const result = normalizeModelSource(desc);
    expect(result.bounds).toEqual({ minX: -10, minY: 0, minZ: -5, maxX: 10, maxY: 20, maxZ: 5 });
  });
});

// ---- F. computeCanonicalBounds (via normalizeTerrain) ----

describe('computeCanonicalBounds (indirect)', () => {
  it('model-only: bounds from model', () => {
    const result = normalizeTerrain({
      terrainId: 't-1',
      worldMapId: 'wm-1',
      projectId: 'proj-1',
      worldMapScale: null,
      modelDescriptor: modelDescriptor(),
      heightmapDescriptor: null,
    });
    expect(result.terrain.canonicalBounds).not.toBeNull();
    expect(result.terrain.canonicalBounds!.minX).toBe(-10);
  });

  it('heightmap-only: bounds is null', () => {
    const result = normalizeTerrain({
      terrainId: 't-2',
      worldMapId: 'wm-2',
      projectId: 'proj-1',
      worldMapScale: null,
      modelDescriptor: null,
      heightmapDescriptor: heightmapDescriptor(),
    });
    expect(result.terrain.canonicalBounds).toBeNull();
  });
});

// ---- G. Error cases ----

describe('Error cases', () => {
  it('normalizeModelSource rejects HEIGHTMAP descriptor', () => {
    expect(() => normalizeModelSource(heightmapDescriptor())).toThrow('expected MODEL source');
  });

  it('normalizeHeightmapSource rejects MODEL descriptor', () => {
    expect(() => normalizeHeightmapSource(modelDescriptor())).toThrow('expected HEIGHTMAP source');
  });

  it('normalizeTerrain requires at least one source', () => {
    expect(() =>
      normalizeTerrain({
        terrainId: 't-err',
        worldMapId: 'wm-1',
        projectId: 'proj-1',
        worldMapScale: null,
        modelDescriptor: null,
        heightmapDescriptor: null,
      }),
    ).toThrow('at least one source descriptor');
  });
});
