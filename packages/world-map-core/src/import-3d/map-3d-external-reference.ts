/**
 * Map 3D External Reference Policy — M08-B06
 *
 * Classifies resource references found inside source files
 * (glTF buffer/image URIs, OBJ mtllib entries).
 *
 * Security boundary: B06 never follows any external reference.
 * - Embedded data URIs are allowed (content is inside the Asset).
 * - Relative sibling names are recorded as unresolved (warning); a later
 *   stage must import those files through the Asset Engine as separate Assets.
 * - Anything that could escape the Asset boundary is rejected outright:
 *   URL schemes (http, https, file, ...), absolute paths, drive letters,
 *   UNC paths, `..` traversal (including percent-encoded), NUL bytes.
 */

import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';

export type ExternalReferenceClass = 'EMBEDDED' | 'RELATIVE_UNRESOLVED';

/** Allowed embedded data-URI media types for binary buffers and images */
const EMBEDDED_DATA_URI_PREFIX = /^data:[a-z0-9.+/-]*(;[a-z0-9=.+-]+)*(;base64)?,/i;

/**
 * Classify a resource reference or throw WORLD_MAP_3D_EXTERNAL_REFERENCE_REJECTED.
 *
 * @param format - source format (for error context)
 * @param reference - raw reference string from the file
 */
export function classifyExternalReference(
  format: string,
  reference: string,
): ExternalReferenceClass {
  const reject = (reason: string): never => {
    throw new HairuiboError(
      WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_EXTERNAL_REFERENCE_REJECTED,
      `${format} source references a resource outside the Asset boundary: ${reason}`,
      { format, reason },
    );
  };

  if (reference.length === 0) return reject('empty reference');
  if (reference.includes('\0')) return reject('NUL byte in reference');

  if (reference.startsWith('data:')) {
    if (!EMBEDDED_DATA_URI_PREFIX.test(reference)) return reject('malformed data URI');
    return 'EMBEDDED';
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(reference);
  } catch {
    return reject('malformed percent-encoding');
  }

  for (const candidate of [reference, decoded]) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
      // Covers http:, https:, file:, ftp:, and Windows drive letters (C:)
      return reject('URL scheme or drive-letter path');
    }
    if (candidate.startsWith('/') || candidate.startsWith('\\')) {
      return reject('absolute or UNC path');
    }
    if (candidate.split(/[/\\]/).includes('..')) {
      return reject('path traversal (..)');
    }
    if (candidate.includes('\0')) return reject('NUL byte in reference');
  }

  return 'RELATIVE_UNRESOLVED';
}
