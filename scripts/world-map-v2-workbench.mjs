import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..'),
  desktop = resolve(root, 'apps/desktop'),
  logs = resolve(root, '.tmp/full/launcher');
mkdirSync(logs, { recursive: true });
const run = (name, args, cwd = root) => {
  const result = spawnSync(process.execPath, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_CACHE: resolve(root, '.tmp/full/electron-cache') },
  });
  writeFileSync(resolve(logs, name + '.log'), (result.stdout ?? '') + (result.stderr ?? ''));
  if (result.status !== 0)
    throw new Error(`${name} failed (${result.status}); read ${resolve(logs, name + '.log')}`);
};
run('native', ['scripts/world-map-v2-prepare-electron.mjs']);
for (const config of ['world-map-v2', 'world-map-v2-main', 'world-map-v2-preload'])
  run(
    config,
    ['node_modules/vite/bin/vite.js', 'build', '--config', `vite.config.${config}.ts`],
    desktop,
  );
console.log(
  'Built isolated V2 workbench. Production entry points and Node SQLite binding are unchanged.',
);
if (!process.argv.includes('--build-only')) {
  const electron = resolve(desktop, 'node_modules/electron/dist/electron.exe'),
    entry = resolve(root, '.tmp/full/standalone/main.cjs');
  const child = spawn(electron, [entry], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, WMV2_PROFILE: process.env.WMV2_PROFILE ?? 'workbench' },
  });
  child.on('error', (error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
  child.on('exit', (code) => {
    process.exitCode = code ?? 1;
  });
}
