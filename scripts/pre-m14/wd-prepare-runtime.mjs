// Pre-M14 Writing Desk — Electron smoke step 1 (plain Node, no native modules): an isolated
// userData folder and the folder the user will "choose" in the native dialog, plus a real external
// file to import as an Asset. Projects are created BY THE APP.
// Run: node scripts/pre-m14/wd-prepare-runtime.mjs
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '../..');
const base = join(repo, '.tmp/pre-m14-writing-desk/electron-runtime');
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, 'run-'));
const userData = join(root, 'user-data');
const parent = join(root, 'chosen-parent-folder');
const external = join(root, 'external-user-files');
const exports = join(root, 'exports');
for (const dir of [userData, parent, external, exports]) mkdirSync(dir, { recursive: true });

const bytes = new Uint8Array(134);
const header = 'writing desk reference';
for (let i = 0; i < header.length; i++) bytes[i] = header.charCodeAt(i);
const view = new DataView(bytes.buffer);
view.setUint32(80, 1, true);
[0, 1, 0, 0, 0, 0, 10, 0, 0, 0, 0, 10].forEach((f, i) => view.setFloat32(84 + i * 4, f, true));
const reference = join(external, 'reference.stl');
writeFileSync(reference, bytes);

mkdirSync(join(repo, '.tmp/pre-m14-writing-desk/artifacts'), { recursive: true });
writeFileSync(
  join(repo, '.tmp/pre-m14-writing-desk/artifacts/runtime-config.json'),
  JSON.stringify({ root, userData, parent, reference, exports }, null, 2) + '\n',
);
console.log(JSON.stringify({ root }));
