const DATA_URL_PREFIX_RE = /^data:([^;,]+);base64,(.*)$/is;

/**
 * Downscales oversized base64 images via Electron `nativeImage` to reduce vision token cost.
 * Outside Electron (e.g. Node/Vitest tests where `electron` cannot be loaded), returns the input unchanged.
 */
export async function resizeImageBase64(
  data: string,
  mimeType: string,
  maxEdge = 768,
): Promise<{ data: string; mimeType: string }> {
  if (!data) return { data, mimeType };
  let resolvedMime = mimeType;
  let rawBase64 = data;
  const dataUrlMatch = data.match(DATA_URL_PREFIX_RE);
  if (dataUrlMatch) {
    resolvedMime = dataUrlMatch[1] || mimeType;
    rawBase64 = dataUrlMatch[2] || '';
  }
  if (!rawBase64) return { data, mimeType };
  try {
    const electron = await import('electron');
    const nativeImage = electron.nativeImage;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Mocked/non-Electron runtimes may omit nativeImage.
    if (!nativeImage?.createFromBuffer) return { data: rawBase64, mimeType: resolvedMime };
    const img = nativeImage.createFromBuffer(Buffer.from(rawBase64, 'base64'));
    if (img.isEmpty()) return { data: rawBase64, mimeType: resolvedMime };
    const size = img.getSize();
    if (Math.max(size.width, size.height) <= maxEdge) {
      return { data: rawBase64, mimeType: resolvedMime };
    }
    const resized =
      size.width >= size.height
        ? img.resize({ width: maxEdge, quality: 'good' })
        : img.resize({ height: maxEdge, quality: 'good' });
    return {
      data: resized.toJPEG(82).toString('base64'),
      mimeType: 'image/jpeg',
    };
  } catch {
    return { data: rawBase64, mimeType: resolvedMime };
  }
}
