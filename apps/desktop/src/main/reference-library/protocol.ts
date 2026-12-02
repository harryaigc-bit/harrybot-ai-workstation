/**
 * The custom protocol the package's images are served through: `hairuibo-reflib://library/images/...`.
 *
 * Read-only and narrow: only files under the package's images/ directory, only picture file types, no path that leaves
 * it. The renderer never gets a file path or a `file:` URL.
 */
import { extname, join, resolve, sep } from 'node:path';
import { realpathSync, statSync } from 'node:fs';
import { REFERENCE_LIBRARY_PROTOCOL } from '@hairuibo/ipc-contracts';
import { IMAGES_DIRECTORY, safeImagePath } from './reference-library';

export const IMAGE_TYPES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

/** The package file a protocol URL names, or null when the URL is not a package image. */
export function resolveReferenceImage(
  url: string,
  directory: string,
): { path: string; contentType: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${REFERENCE_LIBRARY_PROTOCOL}:` || parsed.host !== 'library')
    return null;
  let relative: string;
  try {
    relative = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  } catch {
    return null;
  }
  const safe = safeImagePath(relative);
  if (safe === null) return null;
  const contentType = IMAGE_TYPES[extname(safe).toLowerCase()];
  if (contentType === undefined) return null;
  const images = resolve(directory, IMAGES_DIRECTORY);
  const path = resolve(join(directory, ...safe.split('/')));
  if (!path.startsWith(images + sep)) return null;
  const candidates = [path];
  if (/\.(png|jpe?g)$/i.test(path)) candidates.push(path.replace(/\.(png|jpe?g)$/i, '.webp'));
  for (const candidate of candidates) {
    try {
      const root = realpathSync(images);
      const file = realpathSync(candidate);
      const type = IMAGE_TYPES[extname(file).toLowerCase()];
      if (file.startsWith(root + sep) && type && statSync(file).isFile()) {
        return { path: file, contentType: type };
      }
    } catch {
      // An older package may have a WebP replacement for the named image.
    }
  }
  return null;
}
