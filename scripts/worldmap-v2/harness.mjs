// Shared helpers of the WorldMap V2 real-Electron checks: launch the BUILT app with isolated user data,
// run named steps (a failed step is recorded and the run continues), collect the controls that were seen.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { _electron } from 'playwright-core';
import { assertRendererSandbox, createRuntimeErrorMonitor } from '../m09/runtime-error-monitor.mjs';

export const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
export const shotsDir = resolve(root, '.tmp/worldmap-v2/screenshots');
mkdirSync(shotsDir, { recursive: true });

export const readConfig = () =>
  JSON.parse(readFileSync(resolve(root, '.tmp/worldmap-v2/artifacts/runtime-config.json'), 'utf8'));
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
export const ctl = (id) => `[data-wm-ctl="${id}"]`;

export async function launch(userData) {
  const monitor = createRuntimeErrorMonitor();
  const application = await _electron.launch({
    executablePath: req('electron'),
    args: [resolve(root, 'scripts/worldmap-v2/electron-bootstrap.cjs')],
    env: {
      ...process.env,
      HAIRUIBO_ELECTRON_DEV_SERVER_URL: '',
      WORLDMAP_RUNTIME_USER_DATA: userData,
    },
  });
  monitor.watch(application);
  await application.firstWindow();
  let page;
  const deadline = Date.now() + 30000;
  while (!page || !/\/renderer\/index\.html/u.test(page.url())) {
    page = application.windows().find((item) => /\/renderer\/index\.html/u.test(item.url()));
    if (Date.now() > deadline) throw new Error('main window not found');
    await sleep(250);
  }
  page.setDefaultTimeout(30000);
  await page.waitForSelector('.titlebar');
  await assertRendererSandbox(page);
  return { application, page, monitor };
}

export function createRun(name) {
  const report = { name, startedAt: new Date().toISOString(), steps: [], observedControls: [] };
  const seen = new Set();
  let page = null;
  const run = {
    report,
    attach(p) {
      page = p;
    },
    async observe() {
      if (!page) return;
      const ids = await page
        .evaluate(() =>
          [...document.querySelectorAll('[data-wm-ctl]')].map((e) => e.getAttribute('data-wm-ctl')),
        )
        .catch(() => []);
      for (const id of ids) seen.add(id);
    },
    async step(label, fn) {
      const started = Date.now();
      try {
        await fn();
        await run.observe();
        report.steps.push({ label, ok: true, ms: Date.now() - started });
        console.log('PASS', label);
      } catch (error) {
        const message = String(error?.stack ?? error)
          .split('\n')
          .slice(0, 4)
          .join(' | ');
        report.steps.push({ label, ok: false, ms: Date.now() - started, message });
        console.log('FAIL', label, '-', message);
        if (page)
          await page
            .screenshot({
              path: resolve(shotsDir, `fail-${label.replace(/\W+/g, '_').slice(0, 60)}.png`),
            })
            .catch(() => undefined);
      }
    },
    shot(label) {
      return page?.screenshot({ path: resolve(shotsDir, `${label}.png`) });
    },
    finish() {
      report.observedControls = [...seen].sort();
      report.failed = report.steps.filter((s) => !s.ok).length;
      mkdirSync(resolve(root, '.tmp/worldmap-v2/artifacts'), { recursive: true });
      writeFileSync(
        resolve(root, `.tmp/worldmap-v2/artifacts/${report.name}-report.json`),
        JSON.stringify(report, null, 2),
      );
      console.log(
        `${report.name}: ${report.steps.length - report.failed}/${report.steps.length} steps passed`,
      );
      return report.failed === 0;
    },
  };
  return run;
}

/** The native folder dialog is the only thing replaced: a user who picks `path` in it. */
export const pickFolder = (application, path) =>
  application.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
  }, path);

/** Creates a work through the real 作品集 UI and opens its 地图 tab. */
export async function createWorkAndOpenMap(page, title) {
  await page.click('#u1 a[data-mod="portfolio"]');
  const view = '#view-portfolio';
  await page.waitForSelector(`${view} .u2 .nav-row`);
  await page.locator(`${view} .u2 .nav-row`, { hasText: '电影台' }).first().click();
  await page.click(`${view} [data-od-id="add-work"]`);
  await page.fill('.dialog #text-prompt-input', title);
  await page.click('.dialog .foot .btn-primary');
  await sleep(900);
  await page.click(`${view} .tab[data-v="map"]`);
}

/** Opens an existing work's 地图 tab, whatever place 作品集 was left in (it remembers its own navigation). */
export async function openWorkMap(page, title) {
  const view = '#view-portfolio';
  await page.click('#u1 a[data-mod="portfolio"]');
  await sleep(1000);
  if (await page.locator(`${view} .wm-top`).count()) return;
  if (!(await page.locator(`${view} .tab[data-v="map"]`).count())) {
    const platform = page.locator(`${view} .u2 .nav-row`, { hasText: '电影台' }).first();
    if (await platform.count()) await platform.click();
    const work = page.locator(`${view} .u2 .nav-row`, { hasText: title }).first();
    await work.waitFor({ timeout: 15000 });
    await work.click();
  }
  await page.click(`${view} .tab[data-v="map"]`);
}
