// Pre-M14 integration acceptance — Electron smoke step 1 (plain Node, no native modules): an
// isolated userData folder, the folders the user will "choose" in native dialogs, and two real
// external files (reference.stl, replacement.stl). Projects are created BY THE APP.
// Run: node scripts/pre-m14/int-prepare-runtime.mjs
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '../..');
const base = join(repo, '.tmp/pre-m14-integration/electron-runtime');
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, 'run-'));
const folders = {
  userData: join(root, 'user-data'),
  parent: join(root, 'chosen-parent-folder'),
  external: join(root, 'external-user-files'),
  exports: join(root, 'exports'),
  backups: join(root, 'backups'),
  copies: join(root, 'duplicate-parent'),
  imports: join(root, 'import-parent'),
  moved: join(root, 'relocate-parent'),
};
for (const dir of Object.values(folders)) mkdirSync(dir, { recursive: true });

function stl(label, height) {
  const bytes = new Uint8Array(134);
  for (let i = 0; i < label.length; i++) bytes[i] = label.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, 1, true);
  [0, 1, 0, 0, 0, 0, 10, 0, 0, 0, 0, height].forEach((f, i) =>
    view.setFloat32(84 + i * 4, f, true),
  );
  return bytes;
}
const reference = join(folders.external, 'reference.stl');
const replacement = join(folders.external, 'replacement.stl');
writeFileSync(reference, stl('integration reference', 10));
writeFileSync(replacement, stl('integration replacement', 25));

mkdirSync(join(repo, '.tmp/pre-m14-integration/artifacts'), { recursive: true });
writeFileSync(
  join(repo, '.tmp/pre-m14-integration/artifacts/runtime-config.json'),
  JSON.stringify({ root, ...folders, reference, replacement }, null, 2) + '\n',
);
console.log(JSON.stringify({ root }));
