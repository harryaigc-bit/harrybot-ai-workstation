// Pre-M14 CR-01 integration — Electron smoke step 1 (plain Node, no native modules): an isolated
// userData folder, the folder the user will "choose" in the native dialog, and two real external
// files (version 1 and version 2 of one Asset). Projects and assets are created BY THE APP.
// Run: node scripts/pre-m14/cr01-prepare-runtime.mjs
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '../..');
const base = join(repo, '.tmp/cr01-integration/electron-runtime');
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, 'run-'));
const userData = join(root, 'user-data');
const parent = join(root, 'chosen-parent-folder');
const external = join(root, 'external-user-files');
for (const dir of [userData, parent, external]) mkdirSync(dir, { recursive: true });

const v1 = Buffer.from('CR-01 smoke exact version one ' + 'a'.repeat(5000));
const v2 = Buffer.from('CR-01 smoke exact version two ' + 'b'.repeat(7000));
const file1 = join(external, 'reference.txt');
const file2 = join(external, 'reference-v2.txt');
writeFileSync(file1, v1);
writeFileSync(file2, v2);

mkdirSync(join(repo, '.tmp/cr01-integration/artifacts'), { recursive: true });
writeFileSync(
  join(repo, '.tmp/cr01-integration/artifacts/runtime-config.json'),
  JSON.stringify({ root, userData, parent, file1, file2 }, null, 2) + '\n',
);
console.log(JSON.stringify({ root }));
