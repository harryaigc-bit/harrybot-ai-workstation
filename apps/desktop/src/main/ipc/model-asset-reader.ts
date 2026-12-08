import { open, realpath } from 'node:fs/promises';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import type { AssetReadModelFailure, AssetReadModelResponse } from '@hairuibo/ipc-contracts';
export const MODEL_PREVIEW_MAX_BYTES = 64 * 1024 * 1024;
const MAX_DECLARED_RESOURCES = 256;
const EMBEDDED_DATA_URI =
  /^data:(application\/(octet-stream|gltf-buffer)|image\/(png|jpeg|webp|ktx2));base64,/i;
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
interface AllowedRoot {
  readonly lexical: string;
  readonly real: string;
}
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
function readModelDocument(bytes: ArrayBuffer, extension: string): Record<string, unknown> {
  let json = new Uint8Array(bytes);
  if (extension === '.glb') {
    const header = new DataView(bytes);
    if (
      bytes.byteLength < 20 ||
      header.getUint32(0, true) !== 0x46546c67 ||
      header.getUint32(4, true) !== 2 ||
      header.getUint32(8, true) !== bytes.byteLength ||
      header.getUint32(16, true) !== 0x4e4f534a ||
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
  if (
    /[:\\?#\0]/.test(decoded) ||
    decoded.startsWith('/') ||
    decoded.split('/').some((segment) => segment === '..')
  ) {
    throw new ModelReadFailure('rejected-resource');
  }
  return decoded;
}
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
          continue;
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
    return { status: isMissingFileError(error) ? 'missing-asset' : 'invalid-model' };
  }
}
