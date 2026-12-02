/**
 * Map 3D Binary Helpers — M08-B06
 *
 * Bounds-checked byte readers and text helpers used by the B06 format adapters.
 * Pure: operates on Uint8Array only. No file system, no Node-only APIs.
 */

import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';

/** Throw a WORLD_MAP_3D_SOURCE_INVALID error for malformed content */
export function invalidSource(format: string, reason: string): never {
  throw new HairuiboError(
    WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_SOURCE_INVALID,
    `Invalid ${format} source: ${reason}`,
    { format, reason },
  );
}

/** Little/big-endian bounds-checked reader over a byte array */
export class ByteReader {
  private readonly view: DataView;

  constructor(
    readonly bytes: Uint8Array,
    private readonly format: string,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get length(): number {
    return this.bytes.byteLength;
  }

  private ensure(offset: number, size: number): void {
    if (!Number.isInteger(offset) || offset < 0 || offset + size > this.bytes.byteLength) {
      invalidSource(this.format, `unexpected end of data at offset ${offset}`);
    }
  }

  u8(offset: number): number {
    this.ensure(offset, 1);
    return this.view.getUint8(offset);
  }

  u16le(offset: number): number {
    this.ensure(offset, 2);
    return this.view.getUint16(offset, true);
  }

  i16le(offset: number): number {
    this.ensure(offset, 2);
    return this.view.getInt16(offset, true);
  }

  u32le(offset: number): number {
    this.ensure(offset, 4);
    return this.view.getUint32(offset, true);
  }

  i32le(offset: number): number {
    this.ensure(offset, 4);
    return this.view.getInt32(offset, true);
  }

  u32be(offset: number): number {
    this.ensure(offset, 4);
    return this.view.getUint32(offset, false);
  }

  f32le(offset: number): number {
    this.ensure(offset, 4);
    return this.view.getFloat32(offset, true);
  }

  f64le(offset: number): number {
    this.ensure(offset, 8);
    return this.view.getFloat64(offset, true);
  }

  /** Unsigned 64-bit little-endian; rejects values beyond Number.MAX_SAFE_INTEGER */
  u64le(offset: number): number {
    this.ensure(offset, 8);
    const value = this.view.getBigUint64(offset, true);
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
      invalidSource(this.format, `64-bit value out of range at offset ${offset}`);
    }
    return Number(value);
  }

  i64le(offset: number): number {
    this.ensure(offset, 8);
    return Number(this.view.getBigInt64(offset, true));
  }

  slice(offset: number, size: number): Uint8Array {
    this.ensure(offset, size);
    return this.bytes.subarray(offset, offset + size);
  }

  ascii(offset: number, size: number): string {
    return latin1(this.slice(offset, size));
  }
}

/** Decode bytes as Latin-1 (1 byte → 1 char), never throws */
export function latin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i] as number);
  }
  return out;
}

/** Decode bytes as UTF-8; invalid sequences are rejected when `fatal` */
export function decodeUtf8(bytes: Uint8Array, format: string, fatal = true): string {
  if (bytes.byteLength > 256 * 1024 * 1024) return invalidSource(format, 'text exceeds size limit');
  try {
    return new globalThis.TextDecoder('utf-8', { fatal }).decode(bytes);
  } catch {
    return invalidSource(format, 'content is not valid UTF-8 text');
  }
}

/** Compare a byte prefix with an expected signature */
export function startsWithBytes(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    if (bytes[i] !== signature[i]) return false;
  }
  return true;
}

/** Heuristic: first `window` bytes contain no NUL and mostly printable ASCII/UTF-8 */
export function looksLikeText(bytes: Uint8Array, window = 4096): boolean {
  const n = Math.min(bytes.length, window);
  if (n === 0) return false;
  let control = 0;
  for (let i = 0; i < n; i++) {
    const b = bytes[i] as number;
    if (b === 0) return false;
    if (b < 0x09 || (b > 0x0d && b < 0x20)) control++;
  }
  return control / n < 0.01;
}

/** Leading text of a buffer (Latin-1), bounded — for cheap signature checks */
export function headText(bytes: Uint8Array, size = 1024): string {
  return latin1(bytes.subarray(0, Math.min(bytes.length, size)));
}

/** Remove a leading byte-order mark (U+FEFF, or its Latin-1 view EF BB BF) */
export function stripBom(text: string): string {
  if (text.charCodeAt(0) === 0xfeff) return text.slice(1);
  if (text.startsWith('ï»¿')) return text.slice(3);
  return text;
}

// ---- CRC32 (PNG chunk verification) ----

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

/** Standard CRC-32 (ISO-HDLC), as used by PNG */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = (CRC_TABLE[(crc ^ (bytes[i] as number)) & 0xff] as number) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// ---- Bounds accumulator ----

/** Accumulates an axis-aligned bounding box over 3D points */
export class BoundsAccumulator {
  private readonly min: [number, number, number] = [Infinity, Infinity, Infinity];
  private readonly max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  private count = 0;

  add(x: number, y: number, z: number): void {
    this.count++;
    if (x < this.min[0]) this.min[0] = x;
    if (y < this.min[1]) this.min[1] = y;
    if (z < this.min[2]) this.min[2] = z;
    if (x > this.max[0]) this.max[0] = x;
    if (y > this.max[1]) this.max[1] = y;
    if (z > this.max[2]) this.max[2] = z;
  }

  get isEmpty(): boolean {
    return this.count === 0;
  }

  result(): {
    min: readonly [number, number, number];
    max: readonly [number, number, number];
  } | null {
    if (this.count === 0) return null;
    return { min: [...this.min], max: [...this.max] };
  }
}
