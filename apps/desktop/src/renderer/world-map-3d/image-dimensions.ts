/** Read bounded PNG/JPEG dimensions BEFORE invoking a browser decoder. */
export function imageDimensions(
  bytes: ArrayBuffer,
  mime: string,
): { width: number; height: number } {
  const view = new DataView(bytes);
  if (mime === 'image/png') {
    if (
      bytes.byteLength < 33 ||
      view.getUint32(0) !== 0x89504e47 ||
      view.getUint32(4) !== 0x0d0a1a0a ||
      view.getUint32(8) !== 13 ||
      view.getUint32(12) !== 0x49484452
    )
      throw new Error('INVALID_IMAGE: PNG header');
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  let offset = 2;
  while (offset + 4 <= bytes.byteLength) {
    if (view.getUint8(offset) !== 255) throw new Error('INVALID_IMAGE: JPEG marker');
    while (offset < bytes.byteLength && view.getUint8(offset) === 255) offset++;
    if (offset + 3 > bytes.byteLength) break;
    const marker = view.getUint8(offset++);
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.byteLength) break;
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (length < 8) break;
      return { height: view.getUint16(offset + 3), width: view.getUint16(offset + 5) };
    }
    offset += length;
  }
  throw new Error('INVALID_IMAGE: unsupported or missing JPEG dimensions');
}
