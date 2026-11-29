import { inflateRawSync } from 'node:zlib';
import { MAX_CHUNK_BYTES } from './contracts';
export const NATIVE_PACKAGE_LIMITS = Object.freeze({
  compressedBytes: 64 * 1024 * 1024,
  uncompressedBytes: 128 * 1024 * 1024,
  manifestBytes: 4 * 1024 * 1024,
  entries: 2048,
});
// Electron 33 embeds Node 20, which lacks node:zlib.crc32.
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ (CRC_TABLE[(crc ^ byte) & 255] ?? 0);
  return (crc ^ 0xffffffff) >>> 0;
}
interface Entry {
  name: string;
  size: number;
  compressed: number;
  method: number;
  crc: number;
  start: number;
  end: number;
  data: number;
}

/** Restricted ZIP32 preflight completes for ALL headers before any inflation. */
export function checkedZip(
  input: Uint8Array,
  cancelled: () => void,
): { names: readonly string[]; read(name: string): Buffer } {
  if (
    !(input instanceof Uint8Array) ||
    input.byteLength < 22 ||
    input.byteLength > NATIVE_PACKAGE_LIMITS.compressedBytes
  )
    throw new Error('PACKAGE_ARCHIVE_BUDGET');
  const bytes = Buffer.from(input),
    end = bytes.length - 22;
  if (
    bytes.readUInt32LE(end) !== 0x06054b50 ||
    bytes.readUInt16LE(end + 20) !== 0 ||
    bytes.readUInt16LE(end + 4) !== 0 ||
    bytes.readUInt16LE(end + 6) !== 0
  )
    throw new Error('INVALID_ZIP_END');
  const count = bytes.readUInt16LE(end + 10),
    centralSize = bytes.readUInt32LE(end + 12),
    centralStart = bytes.readUInt32LE(end + 16);
  if (
    !count ||
    count > NATIVE_PACKAGE_LIMITS.entries ||
    bytes.readUInt16LE(end + 8) !== count ||
    centralStart + centralSize !== end
  )
    throw new Error('PACKAGE_ENTRY_BUDGET_OR_DIRECTORY');
  const entries = new Map<string, Entry>(),
    names = new Set<string>();
  let cursor = centralStart,
    total = 0;
  for (let i = 0; i < count; i++) {
    cancelled();
    if (cursor + 46 > end || bytes.readUInt32LE(cursor) !== 0x02014b50)
      throw new Error('INVALID_ZIP_CENTRAL');
    const flags = bytes.readUInt16LE(cursor + 8),
      method = bytes.readUInt16LE(cursor + 10),
      crc = bytes.readUInt32LE(cursor + 16);
    const compressed = bytes.readUInt32LE(cursor + 20),
      size = bytes.readUInt32LE(cursor + 24),
      length = bytes.readUInt16LE(cursor + 28);
    const extra = bytes.readUInt16LE(cursor + 30),
      comment = bytes.readUInt16LE(cursor + 32),
      start = bytes.readUInt32LE(cursor + 42);
    if (
      cursor + 46 + length + extra + comment > end ||
      extra ||
      comment ||
      bytes.readUInt16LE(cursor + 34) ||
      bytes.readUInt16LE(cursor + 6) > 20 ||
      flags & ~0x800 ||
      (method !== 0 && method !== 8)
    )
      throw new Error('UNSUPPORTED_ZIP_FEATURE');
    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + length),
      name = nameBytes.toString('ascii');
    if (
      nameBytes.some((b) => b > 127) ||
      !/^(?:manifest\.json|resources\/[0-9a-f]{64}\.bin)$/.test(name) ||
      names.has(name.toLowerCase())
    )
      throw new Error('UNSAFE_OR_DUPLICATE_PACKAGE_PATH');
    const mode = bytes.readUInt32LE(cursor + 38) >>> 16;
    if ((mode & 0xf000) === 0xa000 || (mode & 0xf000) === 0x4000)
      throw new Error('UNSAFE_ZIP_LINK');
    names.add(name.toLowerCase());
    const limit = name === 'manifest.json' ? NATIVE_PACKAGE_LIMITS.manifestBytes : MAX_CHUNK_BYTES;
    total += size;
    if (
      !size ||
      size > limit ||
      total > NATIVE_PACKAGE_LIMITS.uncompressedBytes ||
      !compressed ||
      start + 30 > centralStart ||
      bytes.readUInt32LE(start) !== 0x04034b50
    )
      throw new Error('PACKAGE_UNCOMPRESSED_BUDGET_OR_LOCAL_HEADER');
    const localLength = bytes.readUInt16LE(start + 26),
      localExtra = bytes.readUInt16LE(start + 28),
      data = start + 30 + localLength + localExtra;
    if (
      localExtra ||
      localLength !== length ||
      data + compressed > centralStart ||
      bytes.readUInt16LE(start + 4) > 20 ||
      bytes.readUInt16LE(start + 6) !== flags ||
      bytes.readUInt16LE(start + 8) !== method ||
      bytes.readUInt32LE(start + 14) !== crc ||
      bytes.readUInt32LE(start + 18) !== compressed ||
      bytes.readUInt32LE(start + 22) !== size ||
      !bytes.subarray(start + 30, start + 30 + localLength).equals(nameBytes)
    )
      throw new Error('ZIP_HEADER_MISMATCH');
    entries.set(name, { name, size, compressed, method, crc, start, data, end: data + compressed });
    cursor += 46 + length + extra + comment;
  }
  if (cursor !== end || !entries.has('manifest.json')) throw new Error('INVALID_ZIP_DIRECTORY');
  let position = 0;
  for (const entry of [...entries.values()].sort((a, b) => a.start - b.start)) {
    if (entry.start !== position) throw new Error('ZIP_OVERLAPPING_OR_HIDDEN_ENTRIES');
    position = entry.end;
  }
  if (position !== centralStart) throw new Error('ZIP_HIDDEN_DATA');
  return {
    names: [...entries.keys()],
    read(name) {
      cancelled();
      const entry = entries.get(name);
      if (!entry) throw new Error('MISSING_PACKAGE_RESOURCE');
      const compressed = bytes.subarray(entry.data, entry.end);
      const output =
        entry.method === 0
          ? Buffer.from(compressed)
          : inflateRawSync(compressed, { maxOutputLength: entry.size });
      if (output.length !== entry.size || crc32(output) !== entry.crc)
        throw new Error('PACKAGE_SIZE_OR_CRC_MISMATCH');
      cancelled();
      return output;
    },
  };
}
