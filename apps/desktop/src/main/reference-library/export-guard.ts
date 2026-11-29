/**
 * The package asks that the face reference pictures are not distributed further (MANIFEST §2 item 12): they are for use
 * inside the app only. Anything that exports, shares or copies pictures of the reference library out of the app must
 * leave these out — go through `exportableImagePaths` / `assertExportableImage`.
 *
 * The package itself is never part of a project (it is read from its own directory), so the project export, backup and
 * duplicate services do not see it; this guard is for the day a feature copies a library picture somewhere.
 */
import { ReferenceLibraryError } from './reference-library';

/** Package-relative prefixes of the pictures that may not leave the app (the originals and their thumbnails). */
export const RESTRICTED_IMAGE_PREFIXES: readonly string[] = [
  'images/face_refs/',
  'images/thumbs/face_refs/',
];

export function isRestrictedImagePath(path: string): boolean {
  const normalized = path
    .split(String.fromCharCode(92))
    .join('/')
    .replace(/^\.?\/+/, '');
  return RESTRICTED_IMAGE_PREFIXES.some((prefix) => normalized.toLowerCase().startsWith(prefix));
}

export function assertExportableImage(path: string): void {
  if (isRestrictedImagePath(path))
    throw new ReferenceLibraryError(
      'invalid',
      '人物脸参考图仅限在软件内自用：站方请求不二次分发，不能导出或分享。',
    );
}

/** The paths that may be exported (the restricted ones are dropped). */
export function exportableImagePaths(paths: readonly string[]): string[] {
  return paths.filter((path) => !isRestrictedImagePath(path));
}
