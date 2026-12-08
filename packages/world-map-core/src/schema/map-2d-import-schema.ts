export const SUPPORTED_2D_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type Supported2DImageMimeType = (typeof SUPPORTED_2D_IMAGE_MIME_TYPES)[number];
export const SUPPORTED_2D_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'] as const;
export type Supported2DImageExtension = (typeof SUPPORTED_2D_IMAGE_EXTENSIONS)[number];
export function isSupported2DImageMimeType(mimeType: string): mimeType is Supported2DImageMimeType {
  return (SUPPORTED_2D_IMAGE_MIME_TYPES as readonly string[]).includes(mimeType);
}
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
export const WORLD_MAP_ASSET_ROLES = ['BACKGROUND', 'REFERENCE'] as const;
export type WorldMapAssetRole = (typeof WORLD_MAP_ASSET_ROLES)[number];
export function isWorldMapAssetRole(value: string): value is WorldMapAssetRole {
  return (WORLD_MAP_ASSET_ROLES as readonly string[]).includes(value);
}
export const WORLD_MAP_DOMAIN_TYPE = 'WORLD_MAP' as const;
export const WORLD_MAP_TARGET_TYPE = 'WORLD_MAP' as const;
export const IMAGE_COORDINATE_SYSTEM = 'IMAGE_PIXEL' as const;
export type ImageCoordinateSystem = typeof IMAGE_COORDINATE_SYSTEM;
export const ASSET_REFERENCE_CONTEXT_IMPORT_SOURCE = 'importSource' as const;
export const ASSET_REFERENCE_CONTEXT_IMAGE_DIMENSIONS = 'imageDimensions' as const;
export const SUPPORTED_FILE_2D_FORMATS = ['png', 'jpeg', 'webp'] as const;
export type SupportedFile2DFormat = (typeof SUPPORTED_FILE_2D_FORMATS)[number];
export function isSupportedFile2DFormat(format: string): format is SupportedFile2DFormat {
  return (SUPPORTED_FILE_2D_FORMATS as readonly string[]).includes(format);
}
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
