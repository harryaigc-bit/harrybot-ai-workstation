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
