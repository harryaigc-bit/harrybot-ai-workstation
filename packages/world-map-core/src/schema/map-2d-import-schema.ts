/**
 * Map 2D Import Schema — M08-B05
 *
 * Pure schema/contract definitions for 2D map image import.
 * Defines supported MIME types, binding roles, domain constants,
 * and coordinate boundary semantics.
 *
 * BOUNDARY: Schema/Contract ONLY.
 * No repository, no service, no IPC, no Renderer.
 * No 3D/GIS/Terrain/Route/IPC/UI.
 */

// ---- Supported 2D Image MIME Types ----

/**
 * MIME types supported for 2D map image import.
 * PNG, JPEG, WEBP only — no PDF/SVG/PSD/TIFF/video/3D model.
 */
export const SUPPORTED_2D_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export type Supported2DImageMimeType = (typeof SUPPORTED_2D_IMAGE_MIME_TYPES)[number];

/**
 * File extensions corresponding to supported 2D image MIME types.
 */
export const SUPPORTED_2D_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'] as const;

export type Supported2DImageExtension = (typeof SUPPORTED_2D_IMAGE_EXTENSIONS)[number];

/**
 * Check if a MIME type is a supported 2D image format.
 */
export function isSupported2DImageMimeType(mimeType: string): mimeType is Supported2DImageMimeType {
  return (SUPPORTED_2D_IMAGE_MIME_TYPES as readonly string[]).includes(mimeType);
}

/**
 * Map MIME type to file extension (first matching extension).
 */
export function mimeTypeToExtension(mimeType: string): string | null {
  switch (mimeType) {
    case 'image/png':
      return '.png';
    case 'image/jpeg':
      return '.jpg';
    case 'image/webp':
      return '.webp';
    default:
      return null;
  }
}

// ---- WorldMap↔Asset Binding Roles ----

/**
 * Binding roles for AssetReference linking an Asset to a WorldMap.
 *
 * BACKGROUND: The single background image of a WorldMap (at most 1 per WorldMap).
 *   Represents the primary floor plan or map image that defines the visual context.
 *
 * REFERENCE: An additional reference image attached to a WorldMap (0 or more).
 *   Represents supplementary images (e.g., alternate floors, detail views, photos).
 */
export const WORLD_MAP_ASSET_ROLES = ['BACKGROUND', 'REFERENCE'] as const;

export type WorldMapAssetRole = (typeof WORLD_MAP_ASSET_ROLES)[number];

/**
 * Check if a value is a valid WorldMap asset binding role.
 */
export function isWorldMapAssetRole(value: string): value is WorldMapAssetRole {
  return (WORLD_MAP_ASSET_ROLES as readonly string[]).includes(value);
}

// ---- WorldMap Domain Constants for AssetReference ----

/**
 * AssetReference domainType for WorldMap↔Asset bindings.
 * Used when creating AssetReference records to link Assets to WorldMaps.
 */
export const WORLD_MAP_DOMAIN_TYPE = 'WORLD_MAP' as const;

/**
 * AssetReference targetType for WorldMap↔Asset bindings.
 * The target is always a WorldMap entity.
 */
export const WORLD_MAP_TARGET_TYPE = 'WORLD_MAP' as const;

// ---- 2D Image Coordinate Boundary ----

/**
 * Coordinate boundary semantics for 2D map images.
 *
 * A 2D map image exists in IMAGE_PIXEL space (0,0 at top-left).
 * When bound to a WorldMap with coordSystem=LOGICAL_2D:
 * - Image pixels map to LOGICAL_2D coordinates via the WorldMap's scale
 * - Without scale (uncalibrated): pixel coordinates are used directly
 * - With scale: pixels convert to meters via scale.metersPerUnit
 *
 * BOUNDARY: LOGICAL_2D only. No 3D projection, no GIS coordinate systems.
 */
export const IMAGE_COORDINATE_SYSTEM = 'IMAGE_PIXEL' as const;

export type ImageCoordinateSystem = typeof IMAGE_COORDINATE_SYSTEM;

/**
 * Context key for AssetReference storing 2D import source metadata.
 * The context value is a JSON-serialized MapImportSource.
 */
export const ASSET_REFERENCE_CONTEXT_IMPORT_SOURCE = 'importSource' as const;

/**
 * Context key for AssetReference storing image pixel dimensions at bind time.
 * The context value is a JSON-serialized { width: number, height: number }.
 */
export const ASSET_REFERENCE_CONTEXT_IMAGE_DIMENSIONS = 'imageDimensions' as const;

// ---- 2D Import Source Format Validation ----

/**
 * Supported FILE_2D import formats (subset of MapImportSource.format).
 * These correspond to SUPPORTED_2D_IMAGE_MIME_TYPES.
 */
export const SUPPORTED_FILE_2D_FORMATS = ['png', 'jpeg', 'webp'] as const;

export type SupportedFile2DFormat = (typeof SUPPORTED_FILE_2D_FORMATS)[number];

/**
 * Check if a format string is a supported FILE_2D format.
 */
export function isSupportedFile2DFormat(format: string): format is SupportedFile2DFormat {
  return (SUPPORTED_FILE_2D_FORMATS as readonly string[]).includes(format);
}

/**
 * Map MIME type to FILE_2D format string (for MapImportSource.format).
 */
export function mimeTypeToFile2DFormat(mimeType: string): string | null {
  switch (mimeType) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
      return 'jpeg';
    case 'image/webp':
      return 'webp';
    default:
      return null;
  }
}

/**
 * Map FILE_2D format string to MIME type.
 */
export function file2DFormatToMimeType(format: string): string | null {
  switch (format) {
    case 'png':
      return 'image/png';
    case 'jpeg':
    case 'jpg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    default:
      return null;
  }
}
