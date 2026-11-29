/**
 * GLB / glTF envelope parser.
 *
 * Parses only the container: GLB header + JSON chunk, or a raw .gltf JSON
 * document. Does not interpret meshes/materials/morphs — that is
 * glb-checks.ts. Mirrors the container-validation approach already used by
 * F01's renderer loader, but stays entirely independent of it (Node-only,
 * no three.js, no DOM).
 */

const GLB_MAGIC = 0x46546c67; // 'glTF'
const GLB_JSON_CHUNK_TYPE = 0x4e4f534a; // 'JSON'

export type GlbParseErrorKind = 'invalid-container' | 'invalid-json' | 'invalid-document';

/**
 * Which stage of container parsing failed, so callers can report distinct
 * FORMAT_VALID / GLB_HEADER_VALID / GLTF_PARSEABLE checks from one parse
 * attempt instead of re-deriving them independently:
 * - 'format': the bytes are not recognizable as GLB or JSON at all.
 * - 'header': GLB magic matched but the binary header/chunk layout is broken.
 * - 'content': the container was fine but its glTF JSON content is not.
 */
export type GlbParseStage = 'format' | 'header' | 'content';

export class GlbParseError extends Error {
  constructor(
    readonly kind: GlbParseErrorKind,
    readonly stage: GlbParseStage,
    message: string,
  ) {
    super(message);
    this.name = 'GlbParseError';
  }
}

export interface GlbEnvelope {
  readonly format: 'GLB' | 'GLTF';
  readonly assetVersion: string;
  readonly fileSizeBytes: number;
  readonly json: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toDataView(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function parseJsonChunkText(bytes: Uint8Array, stage: GlbParseStage): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new GlbParseError('invalid-json', stage, 'The document is not valid JSON.');
  }
  if (!isRecord(parsed)) {
    throw new GlbParseError('invalid-document', stage, 'The glTF document root must be an object.');
  }
  return parsed;
}

function assertGltfAsset(json: Record<string, unknown>, stage: GlbParseStage): string {
  const asset = json['asset'];
  if (!isRecord(asset) || typeof asset['version'] !== 'string') {
    throw new GlbParseError(
      'invalid-document',
      stage,
      'The document is missing a valid asset.version.',
    );
  }
  return asset['version'];
}

function parseGlbContainer(bytes: Uint8Array): GlbEnvelope {
  if (bytes.byteLength < 12) {
    throw new GlbParseError('invalid-container', 'header', 'The GLB header is truncated.');
  }
  const view = toDataView(bytes);
  const version = view.getUint32(4, true);
  const declaredLength = view.getUint32(8, true);
  if (version !== 2) {
    throw new GlbParseError('invalid-container', 'header', `Unsupported GLB version: ${version}.`);
  }
  if (declaredLength !== bytes.byteLength) {
    throw new GlbParseError(
      'invalid-container',
      'header',
      'The GLB length field does not match the file size.',
    );
  }
  if (bytes.byteLength < 20) {
    throw new GlbParseError('invalid-container', 'header', 'The GLB is missing its JSON chunk.');
  }
  const jsonChunkLength = view.getUint32(12, true);
  const jsonChunkType = view.getUint32(16, true);
  if (jsonChunkType !== GLB_JSON_CHUNK_TYPE) {
    throw new GlbParseError(
      'invalid-container',
      'header',
      "The GLB's first chunk is not a JSON chunk.",
    );
  }
  if (jsonChunkLength > bytes.byteLength - 20) {
    throw new GlbParseError(
      'invalid-container',
      'header',
      'The GLB JSON chunk length is out of bounds.',
    );
  }
  const jsonBytes = bytes.subarray(20, 20 + jsonChunkLength);
  const json = parseJsonChunkText(jsonBytes, 'content');
  const assetVersion = assertGltfAsset(json, 'content');
  return { format: 'GLB', assetVersion, fileSizeBytes: bytes.byteLength, json };
}

function parseGltfJson(bytes: Uint8Array): GlbEnvelope {
  const json = parseJsonChunkText(bytes, 'format');
  const assetVersion = assertGltfAsset(json, 'content');
  return { format: 'GLTF', assetVersion, fileSizeBytes: bytes.byteLength, json };
}

/** Parse GLB or raw .gltf JSON bytes into their container envelope. Throws GlbParseError. */
export function parseGlbEnvelope(bytes: Uint8Array): GlbEnvelope {
  if (bytes.byteLength >= 4 && toDataView(bytes).getUint32(0, true) === GLB_MAGIC) {
    return parseGlbContainer(bytes);
  }
  return parseGltfJson(bytes);
}
