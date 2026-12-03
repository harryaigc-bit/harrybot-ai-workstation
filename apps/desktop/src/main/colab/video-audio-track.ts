/** Inspect only container metadata. Never decode frames or search the media payload. */
export function videoHasAudio(data: Uint8Array, mime: string): boolean {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  let budget = 100_000;
  const mp4Path = ['moov', 'trak', 'mdia', 'hdlr'];
  const webmPath = [0x18538067, 0x1654ae6b, 0xae, 0x83];

  function mp4(start: number, end: number, depth: number): boolean {
    let pos = start;
    while (pos + 8 <= end && --budget > 0) {
      let size = bytes.readUInt32BE(pos);
      const type = bytes.toString('latin1', pos + 4, pos + 8);
      let header = 8;
      if (size === 1) {
        if (end - pos < 16) return false;
        size = Number(bytes.readBigUInt64BE(pos + 8));
        header = 16;
      } else if (!size) size = end - pos;
      if (!Number.isSafeInteger(size) || size < header || size > end - pos) return false;
      const body = pos + header;
      const next = pos + size;
      if (type === mp4Path[depth]) {
        if (depth === 3) {
          if (body + 12 <= next && bytes.toString('latin1', body + 8, body + 12) === 'soun') return true;
        } else if (mp4(body, next, depth + 1)) return true;
      }
      pos = next;
    }
    return false;
  }

  function webm(start: number, end: number, depth: number): boolean {
    let pos = start;
    while (pos < end && --budget > 0) {
      const idLength = Math.clz32(bytes[pos]!) - 23;
      if (idLength > 4 || pos + idLength >= end) return false;
      const id = bytes.readUIntBE(pos, idLength);
      pos += idLength;
      const first = bytes[pos]!;
      const sizeLength = Math.clz32(first) - 23;
      if (sizeLength > 8 || pos + sizeLength > end) return false;
      const mask = 0xff >> sizeLength;
      let size = first & mask;
      let unknown = size === mask;
      for (let i = 1; i < sizeLength; i++) {
        size = size * 256 + bytes[pos + i]!;
        unknown = unknown && bytes[pos + i] === 0xff;
      }
      pos += sizeLength;
      if (unknown) {
        if (id !== webmPath[0]) return false;
        size = end - pos;
      }
      if (!Number.isSafeInteger(size) || size > end - pos) return false;
      if (id === webmPath[depth]) {
        if (depth === 3) {
          if (size >= 1 && size <= 8 && bytes[pos + size - 1] === 2 &&
              bytes.subarray(pos, pos + size - 1).every((b) => b === 0)) return true;
        } else if (webm(pos, pos + size, depth + 1)) return true;
      }
      pos += size;
    }
    return false;
  }

  return mime === 'video/webm' ? webm(0, bytes.length, 0) : mp4(0, bytes.length, 0);
}
