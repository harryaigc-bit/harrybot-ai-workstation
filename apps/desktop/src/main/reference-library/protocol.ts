/**
 * The custom protocol the package's images are served through: `hairuibo-reflib://library/images/...`.
 *
 * Read-only and narrow: only files under the package's images/ directory, only picture file types, no path that leaves
 * it. The renderer never gets a file path or a `file:` URL.
 */
import { extname, join, resolve, sep } from 'node:path';
import { statSync } from 'node:fs';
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
  try {
    if (statSync(path).isFile()) return { path, contentType };
  } catch {
    // fallback below
  }
  if (/\.(png|jpe?g)$/i.test(safe)) {
    const webpPath = path.replace(/\.(png|jpe?g)$/i, '.webp');
    if (webpPath.startsWith(images + sep)) {
      try {
        if (statSync(webpPath).isFile()) return { path: webpPath, contentType: 'image/webp' };
      } catch {
        // missing
      }
    }
  }
  return null;
}
