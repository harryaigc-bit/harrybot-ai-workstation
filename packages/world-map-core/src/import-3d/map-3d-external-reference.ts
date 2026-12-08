import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
export type ExternalReferenceClass = 'EMBEDDED' | 'RELATIVE_UNRESOLVED';
const EMBEDDED_DATA_URI_PREFIX = /^data:[a-z0-9.+/-]*(;[a-z0-9=.+-]+)*(;base64)?,/i;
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
