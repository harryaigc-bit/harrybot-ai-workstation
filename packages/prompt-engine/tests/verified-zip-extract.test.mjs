import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const coreEntry = fileURLToPath(import.meta.resolve('@prompt-skills/h3-prompt-director'));
const coreRoot = path.resolve(path.dirname(coreEntry), '..');
const { extractVerifiedZip } = await import(
  pathToFileURL(path.join(coreRoot, 'runtime/verified-zip-extract.mjs'))
);

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0);
  return (crc ^ 0xffffffff) >>> 0;
}

function makeStoredZip(entries) {
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = Buffer.from(entry.data ?? '');
    const checksum = crc32(data);
    const flags = 0x800;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((entry.mode ?? 0o100644) << 16) >>> 0, 38);
    central.writeUInt32LE(localOffset, 42);
    centralParts.push(central, name);
    localOffset += local.length + name.length + data.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

async function makeTemp(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'verified-zip-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('extracts verified stored ZIP entries under a new destination', async (t) => {
  const root = await makeTemp(t);
  const destination = path.join(root, 'extracted');
  const archive = makeStoredZip([
    { name: 'sample/package.json', data: '{"name":"sample"}' },
    { name: 'sample/nested/readme.txt', data: 'bounded content' },
  ]);

  const result = await extractVerifiedZip(archive, destination);
  assert.deepEqual(result, { fileCount: 2, totalBytes: 32 });
  assert.equal(
    await readFile(path.join(destination, 'sample/nested/readme.txt'), 'utf8'),
    'bounded content',
  );
});

test('rejects traversal before creating the extraction destination', async (t) => {
  const root = await makeTemp(t);
  const destination = path.join(root, 'extracted');
  const archive = makeStoredZip([{ name: 'sample/../outside.txt', data: 'not written' }]);

  await assert.rejects(extractVerifiedZip(archive, destination), /unsafe ZIP path/u);
  await assert.rejects(stat(destination), { code: 'ENOENT' });
});

test('rejects case-insensitive duplicates and symlink entries before extraction', async (t) => {
  const root = await makeTemp(t);
  const duplicateDestination = path.join(root, 'duplicate');
  const duplicateArchive = makeStoredZip([
    { name: 'sample/Item.txt', data: 'one' },
    { name: 'sample/item.txt', data: 'two' },
  ]);
  await assert.rejects(extractVerifiedZip(duplicateArchive, duplicateDestination), /duplicate ZIP destination/u);
  await assert.rejects(stat(duplicateDestination), { code: 'ENOENT' });

  const linkDestination = path.join(root, 'link');
  const linkArchive = makeStoredZip([
    { name: 'sample/link', data: 'target', mode: 0o120777 },
  ]);
  await assert.rejects(extractVerifiedZip(linkArchive, linkDestination), /non-regular ZIP entry/u);
  await assert.rejects(stat(linkDestination), { code: 'ENOENT' });
});
