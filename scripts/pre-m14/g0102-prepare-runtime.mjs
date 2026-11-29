// Pre-M14 G-01 + G-02 — Electron smoke step 1 (plain Node, no native modules): an isolated
// userData folder, the folder the user will "choose" in the native dialog, and a real
// external STL file outside any project. The project itself is created BY THE APP.
// Run: node scripts/pre-m14/g0102-prepare-runtime.mjs
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '../..');
const base = join(repo, '.tmp/pre-m14-impl/electron-runtime');
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, 'g0102-run-'));
const userData = join(root, 'user-data');
const parent = join(root, 'chosen-parent-folder');
const external = join(root, 'external-user-files');
for (const dir of [userData, parent, external]) mkdirSync(dir, { recursive: true });

const bytes = new Uint8Array(134);
const header = 'g0102 electron terrain';
for (let i = 0; i < header.length; i++) bytes[i] = header.charCodeAt(i);
const view = new DataView(bytes.buffer);
view.setUint32(80, 1, true);
[0, 1, 0, 0, 0, 0, 10, 0, 0, 0, 0, 10].forEach((f, i) => view.setFloat32(84 + i * 4, f, true));
const stl = join(external, 'terrain.stl');
writeFileSync(stl, bytes);

const config = {
  root,
  userData,
  parent,
  stl,
  stlSha256: createHash('sha256').update(bytes).digest('hex'),
};
mkdirSync(join(repo, '.tmp/pre-m14-impl/artifacts'), { recursive: true });
writeFileSync(
  join(repo, '.tmp/pre-m14-impl/artifacts/g0102-runtime-config.json'),
  JSON.stringify(config, null, 2) + '\n',
);
console.log(JSON.stringify({ root }));
