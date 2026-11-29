/**
 * Terrain Schema — M08-B07 Terrain Normalization
 *
 * Pure schema/contract definitions for Terrain normalization.
 * B07 converts B06 NormalizedSourceDescriptor → unified Terrain facts
 * that B08 (Terrain Editing) will consume.
 *
 * Design Principles:
 * - TerrainId ≠ AssetId ≠ WorldMapId ≠ filename ≠ path
 * - Source immutability: B06 original source is read-only
 * - Canonical unit: meter (internal base unit)
 * - Canonical axis: Y-up
 * - Determinism: sourceAssetId + source content hash + normalization settings + version → same result
 * - No mesh/vertex/texture storage (B08 owns terrain mesh data)
 * - No GIS lat/lon
 * - No elevation scale guessing for heightmaps
 *
 * BOUNDARY: Schema/Contract ONLY.
 * No repository, no service, no IPC, no Renderer, no file system.
 * No terrain mesh generation, no terrain editing, no LOD/chunking,
 * no passability, no MapScale mutation (B04 owns scale).
 */

import type { TerrainId, MapScale } from '@hairuibo/shared-types';
import type {
  Map3DSourceFormat,
  Map3DAdapterId,
  HeightmapBitDepth,
  Map3DValidationWarning,
} from './map-3d-import-schema';

// ---- Terrain Normalization Status ----

/**
 * Status of terrain normalization for a WorldMap.
 * PENDING: terrain record created but not yet normalized
 * NORMALIZED: successfully normalized (B07 output)
 * FAILED: normalization failed (error details in terrain record)
 */
export const TERRAIN_NORMALIZATION_STATUSES = ['PENDING', 'NORMALIZED', 'FAILED'] as const;

export type TerrainNormalizationStatus = (typeof TERRAIN_NORMALIZATION_STATUSES)[number];

export function isTerrainNormalizationStatus(value: string): value is TerrainNormalizationStatus {
  return (TERRAIN_NORMALIZATION_STATUSES as readonly string[]).includes(value);
}

// ---- Normalization Version ----

/**
 * Current normalization version. Incremented when the normalization
 * algorithm changes in a way that produces different output for
 * the same input. This is part of the determinism contract:
 * same source + same settings + same version → same result.
 */
export const TERRAIN_NORMALIZATION_VERSION = '1.0.0' as const;

// ---- Canonical Bounds ----

/**
 * Axis-aligned bounds in canonical Y-up meters.
 * All source coordinates are transformed to this canonical space
 * during normalization:
 * - Unit: meters (source units converted via metersPerSourceUnit)
 * - Axis: Y-up (source up-axis remapped if different)
 *
 * null when no source provides reliable bounds.
 */
export interface TerrainCanonicalBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

// ---- Normalized Model Source ----

/**
 * Normalized model terrain source.
 * Produced from a MODEL-type (GLB/GLTF/OBJ/FBX/STL) B06 descriptor.
 * Bounds are in canonical Y-up meters.
 */
export interface NormalizedModelTerrain {
  readonly sourceAssetId: string;
  readonly sourceFormat: Map3DSourceFormat;
  /** Conversion factor used: source units → meters */
  readonly metersPerSourceUnit: number;
  /** Canonical up-axis after conversion (always Y after normalization) */
  readonly canonicalUpAxis: 'Y';
  /** Bounds in canonical Y-up meters */
  readonly bounds: TerrainCanonicalBounds;
  /** Structural metadata (read-only, no mesh data) */
  readonly vertexCount: number | null;
  readonly triangleCount: number | null;
  readonly meshCount: number | null;
}

// ---- Normalized Heightmap Source ----

/**
 * Normalized heightmap terrain source.
 * Produced from a HEIGHTMAP-type (PNG grayscale) B06 descriptor.
 *
 * B07 does NOT store pixel data or guess elevation scale.
 * B08 will apply elevation scale when converting to terrain mesh.
 * minHeightValue/maxHeightValue are the raw pixel value range
 * (0-255 for 8-bit, 0-65535 for 16-bit) for B08 consumption.
 */
export interface NormalizedHeightmapTerrain {
  readonly sourceAssetId: string;
  /** Raster dimensions */
  readonly width: number;
  readonly height: number;
  readonly bitDepth: HeightmapBitDepth;
  readonly sampleCount: number;
  /** Raw pixel value range (not elevation — B08 applies scale) */
  readonly minHeightValue: number;
  readonly maxHeightValue: number;
}

// ---- Normalized Terrain (B07 Output) ----

/**
 * Normalized Terrain — the stable B07 → B08 contract.
 *
 * This is the unified terrain fact produced by B07 normalization.
 * B08 consumes this to create editable terrain.
 *
 * Identity: terrainId (TerrainId), distinct from AssetId/WorldMapId.
 * Scope: project-scoped (projectId + worldMapId).
 * Determinism: same source + same settings + same version → same terrain.
 */
export interface NormalizedTerrain {
  readonly terrainId: TerrainId;
  readonly worldMapId: string;
  readonly projectId: string;
  readonly status: TerrainNormalizationStatus;
  readonly normalizationVersion: string;
  /** Normalized model source (null if no MODEL source bound) */
  readonly model: NormalizedModelTerrain | null;
  /** Normalized heightmap source (null if no HEIGHTMAP source bound) */
  readonly heightmap: NormalizedHeightmapTerrain | null;
  /**
   * Union bounds of all sources in canonical Y-up meters.
   * null when no source provides bounds (should not happen for MODEL sources).
   */
  readonly canonicalBounds: TerrainCanonicalBounds | null;
  /** B04 WorldMap scale, passed through read-only; B07 never modifies it */
  readonly worldMapScale: MapScale | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

// ---- Normalization Settings ----

/**
 * Settings that affect normalization output.
 * Part of the determinism contract: same source + same settings → same result.
 */
export interface TerrainNormalizationSettings {
  readonly normalizationVersion: string;
}

/** Default normalization settings using current version */
export const DEFAULT_TERRAIN_NORMALIZATION_SETTINGS: Readonly<TerrainNormalizationSettings> = {
  normalizationVersion: TERRAIN_NORMALIZATION_VERSION,
};

// ---- Normalization Result ----

/** Result of a terrain normalization operation */
export interface TerrainNormalizationResult {
  readonly terrain: NormalizedTerrain;
  /** Warnings collected during normalization (non-fatal) */
  readonly warnings: readonly Map3DValidationWarning[];
}

// ---- Terrain Source Record (persistence) ----

/**
 * Tracks which source assets contributed to a terrain.
 * Persisted in t_terrain_source for provenance and lifecycle remapping.
 */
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

// ---- Create Terrain Input ----

export interface CreateTerrainInput {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly normalizationVersion: string;
  readonly modelJson: string | null;
  readonly heightmapJson: string | null;
  readonly canonicalBoundsJson: string | null;
  readonly worldMapScaleJson: string | null;
}

// ---- Update Terrain Input ----

export interface UpdateTerrainInput {
  readonly status?: TerrainNormalizationStatus;
  readonly modelJson?: string | null;
  readonly heightmapJson?: string | null;
  readonly canonicalBoundsJson?: string | null;
  readonly worldMapScaleJson?: string | null;
  /** B08: Elevation mapping JSON (null = remove mapping) */
  readonly elevationMappingJson?: string | null;
}

// ---- Validation ----

/**
 * Validate TerrainCanonicalBounds.
 * Returns null if valid, or an error message if invalid.
 */
export function validateTerrainCanonicalBounds(bounds: TerrainCanonicalBounds): string | null {
  if (!isFinite(bounds.minX) || !isFinite(bounds.maxX)) return 'minX/maxX must be finite';
  if (!isFinite(bounds.minY) || !isFinite(bounds.maxY)) return 'minY/maxY must be finite';
  if (!isFinite(bounds.minZ) || !isFinite(bounds.maxZ)) return 'minZ/maxZ must be finite';
  if (bounds.minX > bounds.maxX) return 'minX must be <= maxX';
  if (bounds.minY > bounds.maxY) return 'minY must be <= maxY';
  if (bounds.minZ > bounds.maxZ) return 'minZ must be <= maxZ';
  return null;
}
