/**
 * Directory-backed PackFileSource (main process only).
 *
 * The root directory is supplied by main-process configuration (a packaged
 * resource location in production, a fixture directory in tests). It is
 * captured in a closure and never returned, logged or placed in errors.
 */

import { lstatSync, readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
import { assertSafeBundlePath } from './pack-file-source';
import type { PackFileSource } from './pack-file-source';

function resolveInside(root: string, relativePath: string): string {
  assertSafeBundlePath(relativePath);
  const target = resolve(root, ...relativePath.split('/'));
  const rel = relative(root, target);
  if (rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) {
    throw new HairuiboError(
      FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_FILE_ACCESS_DENIED,
      'Bundle path escapes root',
      {
        path: relativePath,
      },
    );
  }
  return target;
}

function isRegularFile(fullPath: string): boolean {
  try {
    const stat = lstatSync(fullPath);
    return stat.isFile() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

/** Create a read-only source over a bundle directory. */
export function createDirectoryPackSource(rootDirectory: string): PackFileSource {
  const root = resolve(rootDirectory);
  return {
    exists(relativePath: string): boolean {
      return isRegularFile(resolveInside(root, relativePath));
    },
    readBytes(relativePath: string): Uint8Array {
      const fullPath = resolveInside(root, relativePath);
      if (!isRegularFile(fullPath)) {
        throw new HairuiboError(
          FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_PACK_NOT_FOUND,
          'Bundle file not found',
          {
            path: relativePath,
          },
        );
      }
      return readFileSync(fullPath);
    },
  };
}
