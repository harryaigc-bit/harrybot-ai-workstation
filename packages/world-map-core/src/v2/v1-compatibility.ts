import {
  validateElevationMapping,
  validateMapScale,
  type MapScale,
  type TerrainEditOperation,
  type TerrainIdentity,
  type TerrainVersionHistoricalView,
} from '@hairuibo/shared-types';
import { validateTerrainPlacement } from '../integration/terrain-placement';
import { validIdentity } from './terrain-validation';

export interface LegacyTerrainAssessmentInput {
  readonly identity: TerrainIdentity;
  /** Supplied by the existing authorized project reader, not inferred from asset ids. */
  readonly sourceProjectId: string;
  readonly mapScale: MapScale | null;
  readonly elevationUnit: 'METER' | 'UNKNOWN';
  readonly historical: TerrainVersionHistoricalView | null;
  readonly b08Operations: readonly Pick<TerrainEditOperation, 'id'>[];
}
export type LegacyTerrainDiagnostic =
  | 'PROJECT_MISMATCH'
  | 'UNCALIBRATED_MAP_SCALE'
  | 'AMBIGUOUS_ELEVATION_UNIT'
  | 'SAMPLING_RECIPE_MISSING'
  | 'HISTORICAL_PLACEMENT_UNAVAILABLE'
  | 'SOURCE_NOT_RECONSTRUCTABLE'
  | 'B08_APPLICATION_UNPROVEN'
  | 'SOURCE_VERIFICATION_REQUIRED';
export interface LegacyTerrainAssessment {
  readonly status: 'BLOCKED' | 'METADATA_COMPATIBLE';
  readonly diagnostics: readonly LegacyTerrainDiagnostic[];
  /** Detached original provenance, never a substituted live/current version. */
  readonly historical: TerrainVersionHistoricalView | null;
  readonly reconstructionVerified: false;
  readonly replayedOperationIds: readonly string[];
}

function literal(value: unknown, expected: unknown): boolean {
  return value === expected;
}

/** Read-only metadata assessment. Does not claim source bytes/hash or decoder verification. */
export function assessV1Terrain(input: LegacyTerrainAssessmentInput): LegacyTerrainAssessment {
  const diagnostics: LegacyTerrainDiagnostic[] = [];
  if (!validIdentity(input.identity) || input.sourceProjectId !== input.identity.projectId)
    return {
      status: 'BLOCKED',
      diagnostics: ['PROJECT_MISMATCH'],
      historical: null,
      reconstructionVerified: false,
      replayedOperationIds: [],
    };
  if (input.mapScale === null || !validateMapScale(input.mapScale).valid)
    diagnostics.push('UNCALIBRATED_MAP_SCALE');
  if (input.elevationUnit !== 'METER') diagnostics.push('AMBIGUOUS_ELEVATION_UNIT');
  const h = input.historical;
  if (!h || h.samplingRecipe.status === 'MISSING') diagnostics.push('SAMPLING_RECIPE_MISSING');
  if (
    !h ||
    h.placement.status !== 'RECORDED' ||
    !validateTerrainPlacement(h.placement.snapshot.placement).valid ||
    h.placement.snapshot.terrainId !== h.terrainId ||
    h.placement.snapshot.terrainVersionId !== h.terrainVersion.terrainVersionId ||
    !literal(h.placement.snapshot.snapshotSchemaVersion, '1.0.0')
  )
    diagnostics.push('HISTORICAL_PLACEMENT_UNAVAILABLE');
  let reconstructable = false;
  if (h && h.samplingRecipe.status === 'RECORDED') {
    const r = h.samplingRecipe.recipe,
      s = r.source,
      g = r.grid;
    const source = h.sources.find(
      (p) =>
        p.assetId === s.assetId &&
        p.assetVersionId === s.assetVersionId &&
        p.sha256 === s.sha256 &&
        p.sizeBytes === s.sizeBytes &&
        p.sourceType === 'HEIGHTMAP' &&
        p.availability === 'AVAILABLE',
    );
    const pin = h.terrainVersion.sources.find(
      (p) =>
        p.assetId === s.assetId &&
        p.assetVersionId === s.assetVersionId &&
        p.terrainVersionId === h.terrainVersion.terrainVersionId &&
        p.terrainId === h.terrainId &&
        p.fileHash === s.sha256 &&
        p.fileSize === s.sizeBytes,
    );
    reconstructable =
      !!source &&
      !!pin &&
      h.terrainVersion.terrainId === h.terrainId &&
      h.readiness.geometryInputsReady &&
      h.readiness.placementReady &&
      h.readiness.blockers.length === 0 &&
      h.samplingRecipe.recipeSchemaVersion === '1.0.0' &&
      literal(r.recipeSchemaVersion, '1.0.0') &&
      literal(r.decoder.id, 'png-gray-lossless') &&
      literal(r.decoder.version, '1.0.0') &&
      literal(r.decoder.interlace, 'NONE') &&
      literal(r.decoder.endianness, 'BIG') &&
      literal(s.format, 'PNG') &&
      [8, 16].includes(s.bitDepth) &&
      Number.isInteger(s.width) &&
      Number.isInteger(s.height) &&
      s.width >= 2 &&
      s.height >= 2 &&
      s.width <= 257 &&
      s.height <= 257 &&
      g.columns === s.width &&
      g.rows === s.height &&
      literal(g.horizontalUnit, 'METER') &&
      literal(g.columnAxis, '+X') &&
      ['+Z', '-Z'].includes(g.rowAxis) &&
      ['PIXEL_CENTER', 'PIXEL_EDGE'].includes(g.sampleSemantics) &&
      [g.spacingX, g.spacingZ].every((v) => Number.isFinite(v) && v > 0) &&
      [g.origin.x, g.origin.z].every(Number.isFinite) &&
      literal(r.elevation.outputFrame, 'TERRAIN_LOCAL_Y') &&
      literal(r.elevation.verticalDatum, 'TERRAIN_LOCAL_ZERO') &&
      literal(r.elevation.placementElevationApplied, false) &&
      validateElevationMapping(r.elevation.mapping).valid &&
      r.elevation.mapping.heightmapMinValue === 0 &&
      r.elevation.mapping.heightmapMaxValue === 2 ** s.bitDepth - 1 &&
      literal(r.noData.policy, 'NONE') &&
      /^[0-9a-f]{64}$/.test(s.sha256) &&
      Number.isSafeInteger(s.sizeBytes) &&
      s.sizeBytes > 0;
  }
  if (!reconstructable) diagnostics.push('SOURCE_NOT_RECONSTRUCTABLE');
  if (input.b08Operations.length) diagnostics.push('B08_APPLICATION_UNPROVEN');
  const blocked = diagnostics.length > 0;
  diagnostics.push('SOURCE_VERIFICATION_REQUIRED');
  return {
    status: blocked ? 'BLOCKED' : 'METADATA_COMPATIBLE',
    diagnostics,
    historical: h === null ? null : globalThis.structuredClone(h),
    reconstructionVerified: false,
    replayedOperationIds: [],
  };
}
