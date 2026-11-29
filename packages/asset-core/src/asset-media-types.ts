/**
 * Asset media types — Pre-M14 G-05 (pure)
 *
 * The import allow-list: file extension → MIME type, Asset type, size limit and an optional
 * content signature. The extension is only a claim: when a signature is defined, the stored
 * bytes must carry it, otherwise the file is refused (a renamed file is not silently accepted
 * under a wrong type). Image dimensions are read from the header where the format allows it.
 *
 * 3D sources (GLB, GLTF, OBJ, FBX, STL, heightmap PNG) are stored as authentic originals:
 * nothing here parses or converts geometry.
 */

import type { AssetType } from '@hairuibo/shared-types';

const MiB = 1024 * 1024;
const GiB = 1024 * MiB;

export interface AssetMediaType {
  readonly extension: string;
  readonly mimeType: string;
  readonly assetType: AssetType;
  readonly maxBytes: number;
  /** Byte signature at offset 0 (or the RIFF/ftyp checks below); null = not sniffable. */
  readonly signature: 'PNG' | 'JPEG' | 'GIF' | 'WEBP' | 'PDF' | 'GLB' | 'MP4' | 'WAV' | null;
  /** Text-based formats that may reference sibling files (dependency inspection). */
  readonly mayReferenceFiles: boolean;
}

const t = (
  extension: string,
  mimeType: string,
  assetType: AssetType,
  maxBytes: number,
  signature: AssetMediaType['signature'] = null,
  mayReferenceFiles = false,
): AssetMediaType => ({ extension, mimeType, assetType, maxBytes, signature, mayReferenceFiles });

/** Every extension the asset import accepts (lower case, without the dot). */
export const ASSET_MEDIA_TYPES: readonly AssetMediaType[] = [
  t('png', 'image/png', 'IMAGE', 256 * MiB, 'PNG'),
  t('jpg', 'image/jpeg', 'IMAGE', 256 * MiB, 'JPEG'),
  t('jpeg', 'image/jpeg', 'IMAGE', 256 * MiB, 'JPEG'),
  t('gif', 'image/gif', 'IMAGE', 256 * MiB, 'GIF'),
  t('webp', 'image/webp', 'IMAGE', 256 * MiB, 'WEBP'),
  t('mp3', 'audio/mpeg', 'AUDIO', 2 * GiB),
  t('wav', 'audio/wav', 'AUDIO', 2 * GiB, 'WAV'),
  t('ogg', 'audio/ogg', 'AUDIO', 2 * GiB),
  t('flac', 'audio/flac', 'AUDIO', 2 * GiB),
  t('m4a', 'audio/mp4', 'AUDIO', 2 * GiB),
  t('mp4', 'video/mp4', 'VIDEO', 8 * GiB, 'MP4'),
  t('mov', 'video/quicktime', 'VIDEO', 8 * GiB),
  t('webm', 'video/webm', 'VIDEO', 8 * GiB),
  t('mkv', 'video/x-matroska', 'VIDEO', 8 * GiB),
  t('pdf', 'application/pdf', 'DOCUMENT', 256 * MiB, 'PDF'),
  t('txt', 'text/plain', 'DOCUMENT', 64 * MiB),
  t('md', 'text/markdown', 'DOCUMENT', 64 * MiB),
  t('json', 'application/json', 'WORKFLOW', 64 * MiB),
  // 3D sources (original files only; B06 adapters validate them when bound to a map)
  t('glb', 'model/gltf-binary', 'OTHER', 2 * GiB, 'GLB', true),
  t('gltf', 'model/gltf+json', 'OTHER', 2 * GiB, null, true),
  t('obj', 'model/obj', 'OTHER', 2 * GiB, null, true),
  t('fbx', 'application/vnd.autodesk.fbx', 'OTHER', 2 * GiB),
  t('stl', 'model/stl', 'OTHER', 2 * GiB),
  // Companion files of multi-file 3D formats (imported as their own Assets)
  t('bin', 'application/octet-stream', 'OTHER', 2 * GiB),
  t('mtl', 'model/mtl', 'OTHER', 64 * MiB),
];

/** Extension of a file name (lower case, no dot), or '' when it has none. */
export function fileExtension(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 && dot < base.length - 1 ? base.slice(dot + 1).toLowerCase() : '';
}

/** The media type for a file name, or null when the extension is not accepted. */
export function resolveAssetMediaType(fileName: string): AssetMediaType | null {
  const ext = fileExtension(fileName);
  return ASSET_MEDIA_TYPES.find((m) => m.extension === ext) ?? null;
}

const ascii = (bytes: Uint8Array, offset: number, text: string): boolean =>
  [...text].every((c, i) => bytes[offset + i] === c.charCodeAt(0));

/** Does the header carry the signature the media type requires? */
export function matchesMediaSignature(media: AssetMediaType, header: Uint8Array): boolean {
  switch (media.signature) {
    case null:
      return true;
    case 'PNG':
      return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => header[i] === b);
    case 'JPEG':
      return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    case 'GIF':
      return ascii(header, 0, 'GIF87a') || ascii(header, 0, 'GIF89a');
    case 'WEBP':
      return ascii(header, 0, 'RIFF') && ascii(header, 8, 'WEBP');
    case 'WAV':
      return ascii(header, 0, 'RIFF') && ascii(header, 8, 'WAVE');
    case 'PDF':
      return ascii(header, 0, '%PDF-');
    case 'GLB':
      return ascii(header, 0, 'glTF');
    case 'MP4':
      return ascii(header, 4, 'ftyp');
  }
}

/** Image dimensions from the header (PNG, GIF, JPEG); null when not determinable. */
export function readImageDimensions(
  media: AssetMediaType,
  header: Uint8Array,
): { readonly width: number; readonly height: number } | null {
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (media.signature === 'PNG' && header.length >= 24 && ascii(header, 12, 'IHDR')) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (media.signature === 'GIF' && header.length >= 10) {
    return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
  }
  if (media.signature === 'JPEG') {
    let offset = 2;
    while (offset + 9 < header.length) {
      if (header[offset] !== 0xff) return null;
      const marker = header[offset + 1] ?? 0;
      const length = view.getUint16(offset + 2);
      const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
      if (isFrame) return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
      offset += 2 + length;
    }
  }
  return null;
}
