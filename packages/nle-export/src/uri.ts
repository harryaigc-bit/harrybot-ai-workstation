const RESERVED_WINDOWS_NAMES = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

function encodeRfc3986Segment(segment: string): string {
  return encodeURIComponent(segment).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * [FIX-7c] Converts a Windows, POSIX, or UNC absolute filesystem path into a strict
 * RFC 3986 `file://` URI suitable for DaVinci Resolve / FCP / OTIO import without
 * exposing raw backslashes or unencoded Unicode / spaces.
 */
export function filePathToRfc3986Uri(absPath: string): string {
  const trimmed = absPath.trim();
  if (!trimmed) {
    throw new Error('Cannot convert empty path to file:// URI');
  }
  const normalized = trimmed.replace(/\\/g, '/');

  // UNC path: //server/share/...
  const uncMatch = /^\/\/([^/]+)\/(.*)$/.exec(normalized);
  if (uncMatch) {
    const host = encodeRfc3986Segment(uncMatch[1]!);
    const segments = uncMatch[2]!
      .split('/')
      .filter((s) => s.length > 0)
      .map(encodeRfc3986Segment);
    return `file://${host}/${segments.join('/')}`;
  }

  // Windows drive-letter path: C:/Dir/...
  const winMatch = /^([A-Za-z]):\/(.*)$/.exec(normalized);
  if (winMatch) {
    const drive = `${winMatch[1]!}:`;
    const segments = winMatch[2]!
      .split('/')
      .filter((s) => s.length > 0)
      .map(encodeRfc3986Segment);
    return segments.length > 0 ? `file:///${drive}/${segments.join('/')}` : `file:///${drive}/`;
  }

  // POSIX absolute path: /Users/...
  if (normalized.startsWith('/')) {
    const segments = normalized
      .split('/')
      .filter((s) => s.length > 0)
      .map(encodeRfc3986Segment);
    return `file:///${segments.join('/')}`;
  }

  throw new Error(`NLE export requires an absolute path, received: ${absPath}`);
}

/**
 * Sanitizes scene, beat, and media filenames across Windows/macOS/Linux
 * by stripping illegal characters, trailing spaces/dots, and reserved DOS device names.
 */
export function sanitizeExportSegmentName(raw: string, fallback = 'untitled'): string {
  const cleaned = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/[.\s]+$/g, '')
    .trim();
  const truncated = cleaned.slice(0, 80).replace(/[.\s]+$/g, '').trim();
  if (!truncated || truncated === '.' || truncated === '..') {
    return fallback;
  }
  if (RESERVED_WINDOWS_NAMES.test(truncated)) {
    return `_${truncated}`;
  }
  return truncated;
}
