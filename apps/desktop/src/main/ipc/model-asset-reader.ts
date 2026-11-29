/**
 * Model Asset Reader (F01 Head Preview)
 *
 * Main-process only. Reads an existing project Asset's glTF/GLB file plus the relative
 * resources it references, and returns bytes only — never filesystem paths.
 *
 * Boundaries:
 * - the model file must resolve (after symlink/junction resolution) inside the project root
 * - relative resources must resolve inside the model's own directory
 * - external URLs, absolute paths, drive letters, UNC paths and `..` traversal are rejected
 * - total bytes are capped so a preview cannot exhaust main-process memory
 */

import { open, realpath } from 'node:fs/promises';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import type { AssetReadModelFailure, AssetReadModelResponse } from '@hairuibo/ipc-contracts';

/** Upper bound for model + resources in one preview read. */
export const MODEL_PREVIEW_MAX_BYTES = 64 * 1024 * 1024;

/** Maximum number of buffers/images a preview document may declare. */
const MAX_DECLARED_RESOURCES = 256;

/** Embedded data URIs that GLTFLoader can consume without touching the filesystem. */
const EMBEDDED_DATA_URI =
  /^data:(application\/(octet-stream|gltf-buffer)|image\/(png|jpeg|webp|ktx2));base64,/i;

/** Internal failure carrying a response status; never serialized with its message. */
class ModelReadFailure extends Error {
  constructor(readonly status: AssetReadModelFailure) {
    super(status);
    this.name = 'ModelReadFailure';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isContained(root: string, path: string): boolean {
  const child = relative(root, path);
  return child !== '' && child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child);
}

function isMissingFileError(error: unknown): boolean {
  if (!isRecord(error)) {
    return false;
  }
  const code = error['code'];
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/** An allowed directory, both as addressed (lexical) and after link resolution (real). */
interface AllowedRoot {
  readonly lexical: string;
  readonly real: string;
}

/**
 * Read a file that must stay inside `root`: lexically (no `..` escape) and after
 * symlink/junction resolution (no link escape).
 */
async function readContained(
  path: string,
  root: AllowedRoot,
  budget: number,
  missingStatus: AssetReadModelFailure,
): Promise<ArrayBuffer> {
  if (!isContained(root.lexical, resolve(path))) {
    throw new ModelReadFailure('rejected-resource');
  }
  let actual: string;
  try {
    actual = await realpath(path);
  } catch (error) {
    throw new ModelReadFailure(isMissingFileError(error) ? missingStatus : 'invalid-model');
  }
  if (!isContained(root.real, actual)) {
    throw new ModelReadFailure('rejected-resource');
  }
  const file = await open(actual, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size === 0 || stat.size > budget) {
      throw new ModelReadFailure('invalid-model');
    }
    // Read exactly stat.size bytes; a file that grows after stat() is still capped.
    const bytes = new Uint8Array(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const result = await file.read(bytes, offset, bytes.length - offset, offset);
      if (result.bytesRead === 0) {
        throw new ModelReadFailure('invalid-model');
      }
      offset += result.bytesRead;
    }
    return bytes.buffer;
  } finally {
    await file.close();
  }
}

/** Parse the glTF JSON document from a .gltf file or the JSON chunk of a .glb file. */
function readModelDocument(bytes: ArrayBuffer, extension: string): Record<string, unknown> {
  let json = new Uint8Array(bytes);
  if (extension === '.glb') {
    const header = new DataView(bytes);
    if (
      bytes.byteLength < 20 ||
      header.getUint32(0, true) !== 0x46546c67 || // 'glTF'
      header.getUint32(4, true) !== 2 ||
      header.getUint32(8, true) !== bytes.byteLength ||
      header.getUint32(16, true) !== 0x4e4f534a || // 'JSON'
      header.getUint32(12, true) > bytes.byteLength - 20
    ) {
      throw new ModelReadFailure('invalid-model');
    }
    json = new Uint8Array(bytes, 20, header.getUint32(12, true));
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  } catch {
    throw new ModelReadFailure('invalid-model');
  }
  if (!isRecord(parsed) || !isRecord(parsed['asset']) || parsed['asset']['version'] !== '2.0') {
    throw new ModelReadFailure('invalid-model');
  }
  return parsed;
}

/** Decode and validate a relative resource URI; returns null when it is an embedded data URI. */
function resolveResourceUri(uri: string): string | null {
  if (EMBEDDED_DATA_URI.test(uri)) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(uri);
  } catch {
    throw new ModelReadFailure('invalid-model');
  }
  // Any scheme (http:, file:, data: with other types, C:), backslashes, query/fragment,
  // NUL, absolute or UNC paths and parent segments are outside the preview boundary.
  if (
    /[:\\?#\0]/.test(decoded) ||
    decoded.startsWith('/') ||
    decoded.split('/').some((segment) => segment === '..')
  ) {
    throw new ModelReadFailure('rejected-resource');
  }
  return decoded;
}

/**
 * Main-only file reading. Renderer cannot supply paths to this function: callers pass the
 * storage path of an Asset record resolved from the current project session.
 */
export async function readModelFiles(
  storagePath: string,
  projectRoot: string,
): Promise<AssetReadModelResponse> {
  const extension = extname(storagePath).toLowerCase();
  if (extension !== '.glb' && extension !== '.gltf') {
    return { status: 'unsupported-asset' };
  }
  try {
    const lexicalRoot = resolve(projectRoot);
    let realRoot: string;
    try {
      realRoot = await realpath(lexicalRoot);
    } catch {
      return { status: 'missing-asset' };
    }
    const modelPath = resolve(lexicalRoot, storagePath);
    const bytes = await readContained(
      modelPath,
      { lexical: lexicalRoot, real: realRoot },
      MODEL_PREVIEW_MAX_BYTES,
      'missing-asset',
    );
    const document = readModelDocument(bytes, extension);
    // Relative resources may only come from the model's own directory (or below it).
    const lexicalFolder = dirname(modelPath);
    const folder: AllowedRoot = { lexical: lexicalFolder, real: await realpath(lexicalFolder) };

    const resources: { uri: string; bytes: ArrayBuffer }[] = [];
    let budget = MODEL_PREVIEW_MAX_BYTES - bytes.byteLength;
    let declared = 0;
    for (const key of ['buffers', 'images']) {
      const entries: unknown = document[key];
      if (entries === undefined) {
        continue;
      }
      if (!Array.isArray(entries)) {
        return { status: 'invalid-model' };
      }
      declared += entries.length;
      if (declared > MAX_DECLARED_RESOURCES) {
        return { status: 'invalid-model' };
      }
      for (const entry of entries as unknown[]) {
        if (!isRecord(entry)) {
          return { status: 'invalid-model' };
        }
        const uri = entry['uri'];
        if (uri === undefined) {
          continue; // GLB BIN chunk or bufferView-backed image
        }
        if (typeof uri !== 'string') {
          return { status: 'invalid-model' };
        }
        const decoded = resolveResourceUri(uri);
        if (decoded === null || resources.some((resource) => resource.uri === uri)) {
          continue;
        }
        const resourceBytes = await readContained(
          resolve(folder.lexical, decoded),
          folder,
          budget,
          'missing-resource',
        );
        budget -= resourceBytes.byteLength;
        resources.push({ uri, bytes: resourceBytes });
      }
    }
    return { status: 'loaded', bytes, resources };
  } catch (error) {
    if (error instanceof ModelReadFailure) {
      return { status: error.status };
    }
    // Unexpected I/O failure: report without leaking paths or system error text.
    return { status: isMissingFileError(error) ? 'missing-asset' : 'invalid-model' };
  }
}
