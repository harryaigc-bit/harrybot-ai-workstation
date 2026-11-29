// Shared launcher for the M14 Electron runtime scripts: the BUILT app with isolated user data.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';
import { assertRendererSandbox, createRuntimeErrorMonitor } from '../m09/runtime-error-monitor.mjs';

export const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));

export const readRuntimeConfig = () =>
  JSON.parse(readFileSync(resolve(root, '.tmp/m14/artifacts/shell-runtime-config.json'), 'utf8'));

export async function launchApp(config) {
  const monitor = createRuntimeErrorMonitor();
  const application = await _electron.launch({
    executablePath: req('electron'),
    args: [resolve(root, 'scripts/m14/electron-bootstrap.cjs')],
    env: {
      ...process.env,
      HAIRUIBO_ELECTRON_DEV_SERVER_URL: '',
      M14_RUNTIME_USER_DATA: config.userData,
    },
  });
  monitor.watch(application);
  await application.firstWindow();
  let page;
  const deadline = Date.now() + 30000;
  while (!page || !/\/renderer\/index\.html/u.test(page.url())) {
    page = application.windows().find((item) => /\/renderer\/index\.html/u.test(item.url()));
    if (Date.now() > deadline) throw new Error('main window not found');
    await new Promise((done) => setTimeout(done, 250));
  }
  page.setDefaultTimeout(30000);
  await page.waitForSelector('.titlebar');
  await assertRendererSandbox(page);
  return { application, page, monitor };
}
