// Pre-M14 complete remediation — Electron smoke step 1 (plain Node, no native modules): an
// isolated userData folder, the folders the user will "choose" in the native dialog, and a real
// external STL file outside any project. Projects are created BY THE APP.
// Run: node scripts/pre-m14/complete-prepare-runtime.mjs
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '../..');
const base = join(repo, '.tmp/pre-m14-complete/electron-runtime');
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, 'run-'));
const userData = join(root, 'user-data');
const parent = join(root, 'chosen-parent-folder');
const external = join(root, 'external-user-files');
for (const dir of [userData, parent, external]) mkdirSync(dir, { recursive: true });

const bytes = new Uint8Array(134);
const header = 'complete electron terrain';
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
mkdirSync(join(repo, '.tmp/pre-m14-complete/artifacts'), { recursive: true });
writeFileSync(
  join(repo, '.tmp/pre-m14-complete/artifacts/runtime-config.json'),
  JSON.stringify(config, null, 2) + '\n',
);
console.log(JSON.stringify({ root }));
