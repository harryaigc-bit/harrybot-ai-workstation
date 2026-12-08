import type { TerrainId, MapScale } from '@hairuibo/shared-types';
import type {
  Map3DSourceFormat,
  Map3DAdapterId,
  HeightmapBitDepth,
  Map3DValidationWarning,
} from './map-3d-import-schema';
export const TERRAIN_NORMALIZATION_STATUSES = ['PENDING', 'NORMALIZED', 'FAILED'] as const;
export type TerrainNormalizationStatus = (typeof TERRAIN_NORMALIZATION_STATUSES)[number];
export function isTerrainNormalizationStatus(value: string): value is TerrainNormalizationStatus {
  return (TERRAIN_NORMALIZATION_STATUSES as readonly string[]).includes(value);
}
export const TERRAIN_NORMALIZATION_VERSION = '1.0.0' as const;
export interface TerrainCanonicalBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}
export interface NormalizedModelTerrain {
  readonly sourceAssetId: string;
  readonly sourceFormat: Map3DSourceFormat;
  readonly metersPerSourceUnit: number;
  readonly canonicalUpAxis: 'Y';
  readonly bounds: TerrainCanonicalBounds;
  readonly vertexCount: number | null;
  readonly triangleCount: number | null;
  readonly meshCount: number | null;
}
export interface NormalizedHeightmapTerrain {
  readonly sourceAssetId: string;
  readonly width: number;
  readonly height: number;
  readonly bitDepth: HeightmapBitDepth;
  readonly sampleCount: number;
  readonly minHeightValue: number;
  readonly maxHeightValue: number;
}
export interface NormalizedTerrain {
  readonly terrainId: TerrainId;
  readonly worldMapId: string;
  readonly projectId: string;
  readonly status: TerrainNormalizationStatus;
  readonly normalizationVersion: string;
  readonly model: NormalizedModelTerrain | null;
  readonly heightmap: NormalizedHeightmapTerrain | null;
  readonly canonicalBounds: TerrainCanonicalBounds | null;
  readonly worldMapScale: MapScale | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface TerrainNormalizationSettings {
  readonly normalizationVersion: string;
}
export const DEFAULT_TERRAIN_NORMALIZATION_SETTINGS: Readonly<TerrainNormalizationSettings> = {
  normalizationVersion: TERRAIN_NORMALIZATION_VERSION,
};
export interface TerrainNormalizationResult {
  readonly terrain: NormalizedTerrain;
  readonly warnings: readonly Map3DValidationWarning[];
}
export interface TerrainSourceRecord {
  readonly id: string;
  readonly projectId: string;
  readonly terrainId: string;
  readonly sourceAssetId: string;
  readonly sourceType: 'MODEL' | 'HEIGHTMAP';
  readonly adapterId: Map3DAdapterId;
  readonly sourceHashSha256: string;
  readonly normalizationVersion: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface CreateTerrainInput {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly normalizationVersion: string;
  readonly modelJson: string | null;
  readonly heightmapJson: string | null;
  readonly canonicalBoundsJson: string | null;
  readonly worldMapScaleJson: string | null;
}
export interface UpdateTerrainInput {
  readonly status?: TerrainNormalizationStatus;
  readonly modelJson?: string | null;
  readonly heightmapJson?: string | null;
  readonly canonicalBoundsJson?: string | null;
  readonly worldMapScaleJson?: string | null;
  readonly elevationMappingJson?: string | null;
}
export function validateTerrainCanonicalBounds(bounds: TerrainCanonicalBounds): string | null {
  if (!isFinite(bounds.minX) || !isFinite(bounds.maxX)) return 'minX/maxX must be finite';
  if (!isFinite(bounds.minY) || !isFinite(bounds.maxY)) return 'minY/maxY must be finite';
  if (!isFinite(bounds.minZ) || !isFinite(bounds.maxZ)) return 'minZ/maxZ must be finite';
  if (bounds.minX > bounds.maxX) return 'minX must be <= maxX';
  if (bounds.minY > bounds.maxY) return 'minY must be <= maxY';
  if (bounds.minZ > bounds.maxZ) return 'minZ must be <= maxZ';
  return null;
}
