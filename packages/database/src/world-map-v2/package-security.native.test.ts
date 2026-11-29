import { describe, expect, it } from 'vitest';
import AdmZip from 'adm-zip';
import { fixture, authority, request } from './fixtures.test-support';
import { exportNativePackage } from './native-package';
import { inspectNativePackage } from './package-validation';
function central(bytes: Buffer): number[] {
  let offset = bytes.readUInt32LE(bytes.length - 6);
  const result: number[] = [];
  const count = bytes.readUInt16LE(bytes.length - 12);
  for (let i = 0; i < count; i++) {
    result.push(offset);
    offset +=
      46 +
      bytes.readUInt16LE(offset + 28) +
      bytes.readUInt16LE(offset + 30) +
      bytes.readUInt16LE(offset + 32);
  }
  return result;
}
function rename(bytes: Buffer, offset: number, name: string): void {
  const length = bytes.readUInt16LE(offset + 28),
    local = bytes.readUInt32LE(offset + 42);
  if (Buffer.byteLength(name) !== length) throw Error('fixture name length');
  bytes.write(name, offset + 46, length, 'ascii');
  bytes.write(name, local + 30, length, 'ascii');
}
describe('hostile native package ZIP preflight', () => {
  it.each(['../secret.bin', 'Manifest.json'])(
    'rejects unsafe or case-colliding path %s',
    (name) => {
      const zip = new AdmZip();
      zip.addFile('manifest.json', Buffer.from('{}'));
      const bytes = zip.toBuffer();
      rename(bytes, central(bytes)[0]!, name);
      expect(() => inspectNativePackage(bytes)).toThrow(/PATH/);
    },
  );
  it('rejects duplicate raw local/central names without relying on a ZIP name map', () => {
    const zip = new AdmZip();
    zip.addFile('manifest.json', Buffer.from('{}'));
    zip.addFile('manifesz.json', Buffer.from('{}'));
    const bytes = zip.toBuffer(),
      offsets = central(bytes);
    rename(bytes, offsets[1]!, 'manifest.json');
    expect(() => inspectNativePackage(bytes)).toThrow(/DUPLICATE/);
  });
  it('rejects oversized claimed entries before reading compressed data', () => {
    const zip = new AdmZip();
    zip.addFile('manifest.json', Buffer.from('{}'));
    const bytes = zip.toBuffer(),
      c = central(bytes)[0]!,
      l = bytes.readUInt32LE(c + 42);
    bytes.writeUInt32LE(0x10000000, c + 24);
    bytes.writeUInt32LE(0x10000000, l + 22);
    expect(() => inspectNativePackage(bytes)).toThrow(/BUDGET/);
  });
  it('bounds actual inflation when a hostile header underclaims output', () => {
    const zip = new AdmZip();
    zip.addFile('manifest.json', Buffer.alloc(4 * 1024 * 1024, 32));
    const bytes = zip.toBuffer(),
      c = central(bytes)[0]!,
      l = bytes.readUInt32LE(c + 42);
    bytes.writeUInt32LE(16, c + 24);
    bytes.writeUInt32LE(16, l + 22);
    expect(() => inspectNativePackage(bytes)).toThrow();
  });
  it('rejects local/central mismatches, overlaps, encryption, zip64 and trailing hidden data', () => {
    const zip = new AdmZip();
    zip.addFile('manifest.json', Buffer.from('{}'));
    const valid = zip.toBuffer();
    for (const mode of ['size', 'encrypted', 'zip64', 'overlap', 'hidden']) {
      const bytes = Buffer.from(valid),
        c = central(bytes)[0]!,
        l = bytes.readUInt32LE(c + 42);
      if (mode === 'size') bytes.writeUInt32LE(9, l + 22);
      if (mode === 'encrypted') {
        bytes.writeUInt16LE(1, c + 8);
        bytes.writeUInt16LE(1, l + 6);
      }
      if (mode === 'zip64') bytes.writeUInt16LE(45, c + 6);
      if (mode === 'overlap') bytes.writeUInt32LE(1, c + 42);
      expect(() =>
        inspectNativePackage(mode === 'hidden' ? Buffer.concat([bytes, Buffer.from([1])]) : bytes),
      ).toThrow();
    }
  });
  it('accepts a legitimate highly compressible flat terrain instead of a ratio false positive', () => {
    const f = fixture();
    try {
      const r = request();
      const bytes = new Uint8Array(256 * 256 * 5);
      for (let i = 4; i < bytes.length; i += 5) bytes[i] = 1;
      const snapshot = {
        ...r.snapshot,
        terrain: { ...r.snapshot.terrain, bounds: { minX: 0, minY: 0, maxX: 255, maxY: 255 } },
        samples: bytes,
      };
      f.store.save(authority, { ...r, snapshot });
      const archive = exportNativePackage(authority, f.store);
      expect(snapshot.samples.length / archive.length).toBeGreaterThan(200);
      expect(inspectNativePackage(archive).snapshots[0]?.samples).toEqual(snapshot.samples);
    } finally {
      f.close();
    }
  });
});
