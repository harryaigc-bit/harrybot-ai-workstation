import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const root = resolve(import.meta.dirname, '..'),
  require = createRequire(import.meta.url);
const desktopRequire = createRequire(resolve(root, 'apps/desktop/package.json'));
const pkg = JSON.parse(readFileSync(desktopRequire.resolve('better-sqlite3/package.json'), 'utf8'));
const electron = JSON.parse(readFileSync(desktopRequire.resolve('electron/package.json'), 'utf8'));
const destination = resolve(root, '.tmp/full/electron-native');
mkdirSync(destination, { recursive: true });
writeFileSync(resolve(destination, 'package.json'), JSON.stringify(pkg));
if (!existsSync(resolve(destination, 'build/Release/better_sqlite3.node'))) {
  const r = spawnSync(
    process.execPath,
    [
      require.resolve('prebuild-install/bin.js'),
      '--runtime',
      'electron',
      '--target',
      electron.version,
      '--force',
    ],
    {
      cwd: destination,
      stdio: 'inherit',
      env: { ...process.env, npm_config_cache: resolve(root, '.tmp/full/npm-cache') },
    },
  );
  if (r.status !== 0) throw new Error('Isolated Electron binding preparation failed: ' + r.status);
}
const moduleRoot = resolve(root, '.tmp/full/standalone/node_modules');
if (!existsSync(moduleRoot)) {
  const { symlinkSync } = await import('node:fs');
  mkdirSync(dirname(moduleRoot), { recursive: true });
  symlinkSync(resolve(root, 'apps/desktop/node_modules'), moduleRoot, 'junction');
}
console.log(
  JSON.stringify({
    nodeABI: process.versions.modules,
    electronVersion: electron.version,
    nativeBinding: resolve(destination, 'build/Release/better_sqlite3.node'),
    nodeBindingUnchanged: true,
  }),
);
