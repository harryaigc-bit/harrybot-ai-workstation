/**
 * Pack File Source — the only way the loader reads bundle bytes.
 *
 * The loader never receives an absolute path. A source is created by
 * main-process code (directory source) or by tests (memory source) and only
 * answers requests for validated, relative, allow-listed paths.
 */

import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
import { ALLOWED_BUNDLE_FILE_EXTENSIONS } from './facs-knowledge.constants';

/** Read-only access to bundle files by relative path. */
export interface PackFileSource {
  /** True when the file exists. The path must pass assertSafeBundlePath. */
  exists(relativePath: string): boolean;
  /** Raw bytes of the file. Throws KNOWLEDGE_PACK_NOT_FOUND when absent. */
  readBytes(relativePath: string): Uint8Array;
}

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * Validate a bundle-relative path: forward slashes only, no absolute paths,
 * no drive letters, no "." / ".." segments, allow-listed extension only.
 */
export function assertSafeBundlePath(relativePath: string): void {
  const deny = (reason: string): never => {
    throw new HairuiboError(
      FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_FILE_ACCESS_DENIED,
      `Bundle path rejected: ${reason}`,
      { path: relativePath.length > 120 ? relativePath.slice(0, 120) : relativePath },
    );
  };
  if (relativePath.length === 0 || relativePath.length > 200) deny('length');
  if (relativePath.includes('\\') || relativePath.startsWith('/'))
    deny('not a relative posix path');
  if (/^[A-Za-z]:/.test(relativePath)) deny('drive letter');
  const segments = relativePath.split('/');
  if (segments.length > 3) deny('too deep');
  for (const segment of segments) {
    if (!SAFE_SEGMENT.test(segment) || segment === '.' || segment === '..') deny('unsafe segment');
  }
  const lower = relativePath.toLowerCase();
  if (!ALLOWED_BUNDLE_FILE_EXTENSIONS.some((ext) => lower.endsWith(ext)))
    deny('file type not allowed');
}

/** In-memory source (tests, and building bundles from already-read bytes). */
export function createMemoryPackSource(
  files: Readonly<Record<string, Uint8Array | string>>,
): PackFileSource {
  const encoder = new TextEncoder();
  const table = new Map<string, Uint8Array>();
  for (const [path, content] of Object.entries(files)) {
    table.set(path, typeof content === 'string' ? encoder.encode(content) : content);
  }
  return {
    exists(relativePath: string): boolean {
      assertSafeBundlePath(relativePath);
      return table.has(relativePath);
    },
    readBytes(relativePath: string): Uint8Array {
      assertSafeBundlePath(relativePath);
      const bytes = table.get(relativePath);
      if (!bytes) {
        throw new HairuiboError(
          FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_NOT_FOUND,
          'Bundle file not found',
          {
            path: relativePath,
          },
        );
      }
      return bytes;
    },
  };
}
