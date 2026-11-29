import { describe, expect, it } from 'vitest';
import type { SamplingRecipe, TerrainVersionHistoricalView } from '@hairuibo/shared-types';
import { assessV1Terrain, type LegacyTerrainAssessmentInput } from './v1-compatibility';
import { identity } from './fixtures.test-support';

function fixture(): LegacyTerrainAssessmentInput {
  const recipe: SamplingRecipe = {
    recipeSchemaVersion: '1.0.0',
    source: {
      assetId: 'legacy-asset',
      assetVersionId: 'exact-old-version',
      sha256: 'a'.repeat(64),
      sizeBytes: 128,
      format: 'PNG',
      bitDepth: 8,
      width: 3,
      height: 3,
    },
    decoder: { id: 'png-gray-lossless', version: '1.0.0', interlace: 'NONE', endianness: 'BIG' },
    grid: {
      sampleSemantics: 'PIXEL_CENTER',
      columns: 3,
      rows: 3,
      spacingX: 2,
      spacingZ: 3,
      horizontalUnit: 'METER',
      origin: { x: 0, z: 0 },
      columnAxis: '+X',
      rowAxis: '-Z',
    },
    elevation: {
      mapping: {
        minElevationMeters: -10,
        maxElevationMeters: 100,
        heightmapMinValue: 0,
        heightmapMaxValue: 255,
      },
      outputFrame: 'TERRAIN_LOCAL_Y',
      verticalDatum: 'TERRAIN_LOCAL_ZERO',
      placementElevationApplied: false,
    },
    noData: { policy: 'NONE' },
  };
  const historical: TerrainVersionHistoricalView = {
    viewMode: 'HISTORICAL_VERSION',
    terrainId: 'legacy-terrain',
    terrainVersion: {
      terrainVersionId: 'exact-terrain-version',
      terrainId: 'legacy-terrain',
      versionNumber: 1,
      normalizationVersion: '1.0.0',
      sourceFingerprint: 'b'.repeat(64),
      canonicalBounds: null,
      createdAt: '2026-10-01',
      sources: [
        {
          terrainSourceId: 'pin',
          terrainId: 'legacy-terrain',
          terrainVersionId: 'exact-terrain-version',
          assetId: recipe.source.assetId,
          assetVersionId: recipe.source.assetVersionId,
          sourceType: 'HEIGHTMAP',
          format: 'HEIGHTMAP',
          fileHash: recipe.source.sha256,
          fileSize: 128,
          sourceVersion: 1,
          normalizationVersion: '1.0.0',
          createdAt: '2026-10-01',
        },
      ],
    },
    sources: [
      {
        assetId: recipe.source.assetId,
        assetVersionId: recipe.source.assetVersionId,
        sha256: recipe.source.sha256,
        sizeBytes: 128,
        format: 'HEIGHTMAP',
        sourceType: 'HEIGHTMAP',
        availability: 'AVAILABLE',
      },
    ],
    placement: {
      status: 'RECORDED',
      snapshot: {
        snapshotId: 'snapshot',
        terrainId: 'legacy-terrain',
        terrainVersionId: 'exact-terrain-version',
        snapshotSchemaVersion: '1.0.0',
        placement: {
          contractVersion: '1.0.0',
          origin: { x: 10, y: 20, elevation: 30 },
          rotationDegrees: 25,
          scale: 2,
        },
        capturedAsDefaultIdentity: false,
        snapshotHash: 'c'.repeat(64),
        capturedAt: '2026-10-01',
      },
    },
    samplingRecipe: {
      status: 'RECORDED',
      recipe,
      recipeId: 'd'.repeat(64),
      parametersId: 'e'.repeat(64),
      recipeSchemaVersion: '1.0.0',
      createdAt: '2026-10-01',
    },
    readiness: {
      geometryInputsReady: true,
      placementReady: true,
      historicalAppearanceReady: true,
      blockers: [],
    },
  };
  return {
    identity,
    sourceProjectId: identity.projectId,
    mapScale: { metersPerUnit: 1, unit: 'METER', label: null },
    elevationUnit: 'METER',
    historical,
    b08Operations: [],
  };
}
function history(input: LegacyTerrainAssessmentInput): TerrainVersionHistoricalView {
  if (!input.historical) throw new Error('Fixture missing history');
  return input.historical;
}

describe('V2 read-only V1 terrain compatibility', () => {
  it('preserves exact old asset/terrain provenance and placement, requiring verified reconstruction', () => {
    const input = fixture(),
      before = structuredClone(input),
      result = assessV1Terrain(input);
    expect(result.status).toBe('METADATA_COMPATIBLE');
    expect(result.reconstructionVerified).toBe(false);
    expect(result.diagnostics).toEqual(['SOURCE_VERIFICATION_REQUIRED']);
    expect(result.historical).toEqual(input.historical);
    expect(result.historical).not.toBe(input.historical);
    Object.assign(result.historical?.terrainVersion ?? {}, { terrainVersionId: 'changed' });
    expect(input).toEqual(before);
  });
  it('reports uncalibrated scale and ambiguous elevation units', () => {
    expect(
      assessV1Terrain({ ...fixture(), mapScale: null, elevationUnit: 'UNKNOWN' }).diagnostics,
    ).toEqual(expect.arrayContaining(['UNCALIBRATED_MAP_SCALE', 'AMBIGUOUS_ELEVATION_UNIT']));
    expect(
      assessV1Terrain({
        ...fixture(),
        mapScale: { metersPerUnit: NaN, unit: 'METER', label: null },
      }).status,
    ).toBe('BLOCKED');
  });
  it('reports missing historical recipe/placement instead of inventing live substitutions', () => {
    const input = fixture();
    const h = {
      ...history(input),
      samplingRecipe: { status: 'MISSING' as const, blocker: 'SAMPLING_RECIPE_MISSING' as const },
      placement: { status: 'MISSING' as const, blocker: 'HISTORICAL_SNAPSHOT_MISSING' as const },
    };
    expect(assessV1Terrain({ ...input, historical: h }).diagnostics).toEqual(
      expect.arrayContaining([
        'SAMPLING_RECIPE_MISSING',
        'HISTORICAL_PLACEMENT_UNAVAILABLE',
        'SOURCE_NOT_RECONSTRUCTABLE',
      ]),
    );
    expect(assessV1Terrain({ ...input, historical: null }).status).toBe('BLOCKED');
  });
  it('blocks missing, mismatched or model source records', () => {
    const input = fixture(),
      h = history(input),
      source = h.sources[0];
    if (!source) throw new Error('Missing fixture source');
    for (const sources of [
      [],
      [{ ...source, availability: 'SOURCE_VERSION_GONE' as const }],
      [{ ...source, assetVersionId: 'new-current-version' }],
      [{ ...source, sourceType: 'MODEL' as const }],
    ]) {
      expect(assessV1Terrain({ ...input, historical: { ...h, sources } }).diagnostics).toContain(
        'SOURCE_NOT_RECONSTRUCTABLE',
      );
    }
  });
  it('blocks unsupported decoders and inconsistent pin identities', () => {
    const input = fixture(),
      h = history(input);
    if (h.samplingRecipe.status !== 'RECORDED') throw new Error('Missing recipe');
    const samplingRecipe = {
      ...h.samplingRecipe,
      recipe: {
        ...h.samplingRecipe.recipe,
        decoder: { ...h.samplingRecipe.recipe.decoder, version: 'unknown' },
      },
    };
    expect(assessV1Terrain({ ...input, historical: { ...h, samplingRecipe } }).status).toBe(
      'BLOCKED',
    );
    expect(
      assessV1Terrain({
        ...input,
        historical: { ...h, terrainVersion: { ...h.terrainVersion, sources: [] } },
      }).status,
    ).toBe('BLOCKED');
  });
  it('reports B08 application as unproven, never mutates/replays operations or source records', () => {
    const input = {
      ...fixture(),
      b08Operations: Object.freeze([Object.freeze({ id: 'legacy-op' })]),
    };
    const before = structuredClone(input);
    Object.freeze(input);
    const result = assessV1Terrain(input);
    expect(result.diagnostics).toContain('B08_APPLICATION_UNPROVEN');
    expect(result.replayedOperationIds).toEqual([]);
    expect(input).toEqual(before);
  });
  it('refuses foreign project data without returning provenance', () => {
    const result = assessV1Terrain({ ...fixture(), sourceProjectId: 'other-project' });
    expect(result).toMatchObject({
      status: 'BLOCKED',
      historical: null,
      diagnostics: ['PROJECT_MISMATCH'],
    });
  });
});
