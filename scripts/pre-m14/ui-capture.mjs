// PRE-M14 AUDIT: capture the ACTUAL Electron UI (built m13-final code) with isolated data.
// No ComfyUI endpoint, no paid services, no real user project. Electron ABI must be provisioned.
// Usage: node scripts/pre-m14/ui-capture.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';

const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
const config = JSON.parse(
  readFileSync(join(root, '.tmp/pre-m14/artifacts/runtime-config.json'), 'utf8'),
);
const shots = join(root, '.tmp/pre-m14/screens');
mkdirSync(shots, { recursive: true });
const SIZES = [
  [1024, 768],
  [1366, 768],
  [1920, 1080],
];
const evidence = {
  startedAt: new Date().toISOString(),
  pages: [],
  checks: {},
  errors: { page: [], console: [] },
};

const env = {
  ...process.env,
  HAIRUIBO_ELECTRON_DEV_SERVER_URL: '',
  PRE_M14_USER_DATA: config.userData,
};
delete env.HAIRUIBO_COMFYUI_HOST;
delete env.HAIRUIBO_COMFYUI_PORT;
const app = await _electron.launch({
  executablePath: req('electron'),
  args: [join(root, 'scripts/pre-m14/electron-bootstrap.cjs')],
  env,
});
await app.firstWindow();
let page;
for (let i = 0; i < 120 && !page; i += 1) {
  page = app.windows().find((w) => /\/renderer\/index\.html$/u.test(w.url()));
  if (!page) await new Promise((d) => setTimeout(d, 250));
}
page.setDefaultTimeout(30000);
page.on('pageerror', (e) => evidence.errors.page.push(e.message));
page.on(
  'console',
  (m) => m.type() === 'error' && evidence.errors.console.push(m.text().slice(0, 300)),
);
await page.waitForSelector('h1');

const navLabels = await page.$$eval('nav.app-nav button', (bs) =>
  bs.map((b) => b.textContent.trim()),
);
evidence.checks.u1 = navLabels;
const setSize = (w, h) =>
  app.evaluate(
    ({ BrowserWindow }, [w, h]) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.unmaximize();
      win.setContentSize(w, h);
      return win.getContentSize();
    },
    [w, h],
  );

async function visit(phase) {
  for (const [w, h] of SIZES) {
    const actual = await setSize(w, h);
    for (const label of ['首页', ...navLabels]) {
      if (label === '首页') await page.click('h1');
      else await page.click(`nav.app-nav button:text-is("${label}")`);
      await page.waitForTimeout(1200);
      const layout = await page.evaluate(() => {
        const box = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { w: Math.round(r.width), h: Math.round(r.height) };
        };
        const main = document.querySelector('main.app-main');
        return {
          nav: box('nav.app-nav'),
          main: box('main.app-main'),
          header: box('header.app-header'),
          docScrollW: document.documentElement.scrollWidth,
          viewportW: window.innerWidth,
          text: (main?.innerText ?? '').slice(0, 3000),
        };
      });
      const file = `${phase}-${w}x${h}-${label}.png`;
      await page.screenshot({ path: join(shots, file) });
      evidence.pages.push({
        phase,
        size: `${w}x${h}`,
        contentSize: actual,
        label,
        file,
        ...layout,
      });
    }
  }
}

// Phase A: fresh application data, no project open.
await visit('A-no-project');
evidence.checks.createProjectUi = await page.evaluate(() =>
  /新建项目|创建项目/u.test(document.body.innerText),
);

// Runtime check of the M03 error contract: an invalid open from the renderer.
evidence.checks.projectOpenError = await page.evaluate(async () => {
  try {
    await window.hairuiboAPI.openProject({
      projectId: '00000000-0000-4000-8000-000000000000',
      projectRoot: 'Z:/does-not-exist',
    });
    return 'NO_ERROR';
  } catch (error) {
    return String(error && error.message);
  }
});

// Phase B: open the prepared test project through the Portfolio "recent project" picker if present.
await page.click('nav.app-nav button:text-is("作品集")');
await page.waitForTimeout(1500);
const opened = await page.evaluate(async (p) => {
  const select = [...document.querySelectorAll('select')].find((s) =>
    [...s.options].some((o) => o.textContent.includes('PRE-M14')),
  );
  if (select) {
    const option = [...select.options].find((o) => o.textContent.includes('PRE-M14'));
    select.value = option.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return 'PORTFOLIO_RECENT_PICKER';
  }
  await window.hairuiboAPI.openProject({ projectId: p.id, projectRoot: p.root });
  return 'PRELOAD_API (no UI path found)';
}, config.project);
evidence.checks.projectOpenedVia = opened;
await page.waitForTimeout(2500);
evidence.checks.currentProject = await page.evaluate(() =>
  window.hairuiboAPI.getCurrentProjectContext(),
);
await visit('B-project-open');

evidence.finishedAt = new Date().toISOString();
await app.close();
writeFileSync(
  join(root, '.tmp/pre-m14/artifacts/ui-capture-evidence.json'),
  JSON.stringify(evidence, null, 2),
);
console.log(
  JSON.stringify({
    u1: navLabels,
    screenshots: evidence.pages.length,
    checks: { ...evidence.checks, currentProject: !!evidence.checks.currentProject },
    errors: { page: evidence.errors.page.length, console: evidence.errors.console.length },
  }),
);
