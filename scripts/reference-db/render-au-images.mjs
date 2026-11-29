/**
 * Renders the 2D reference picture of every Action Unit the production FACS runtime (CF01 head, the 3D 编辑 page of 表情库)
 * can drive: the real app is started, the AU is switched on at 100 %, the camera is the same close-up portrait for all,
 * and the 3D canvas is captured (the page's own overlays are hidden). Head-pose units (AU51–AU54, AU57, AU58) are the
 * same head seen from the matching camera angle. Raw captures go to <out>/<code>.png; process-au-renders.py turns them
 * into the package's WebP pictures.
 *
 *   node scripts/reference-db/render-au-images.mjs <out-dir> [AU1,AU2,…]
 *
 * Runs the app from this checkout (apps/desktop/dist must be built); no network, no write to the package.
 */
import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
const out = resolve(process.argv[2] ?? '.tmp/au-raw');
const only = process.argv[3] ? new Set(process.argv[3].split(',')) : null;
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const userData = mkdtempSync(resolve(tmpdir(), 'hairuibo-au-'));
const app = await _electron.launch({
  executablePath: req('electron'),
  args: [resolve(root, 'apps/desktop'), '--user-data-dir=' + userData],
  env: { ...process.env, HAIRUIBO_ELECTRON_DEV_SERVER_URL: '' },
});
let page;
const deadline = Date.now() + 60000;
while (!page || !/\/renderer\/index\.html/u.test(page.url())) {
  page = app.windows().find((w) => /\/renderer\/index\.html/u.test(w.url()));
  if (Date.now() > deadline) throw new Error('main window not found');
  await sleep(300);
}
page.setDefaultTimeout(20000);
const report = { rendered: [], failed: [] };
try {
  await page.setViewportSize({ width: 2200, height: 1400 });
  await page.click('#u1 a[data-mod="database"]');
  await page.waitForSelector('#view-database [data-od-id="lib-expression"]');
  await page.click('#view-database [data-od-id="lib-expression"]');
  await sleep(600);
  await page.click('[data-od-id="facs-3d"]');
  await page.waitForSelector('canvas');
  await sleep(7000);
  // the pictures show the face only: hide the page's own overlays on the viewport
  await page.addStyleTag({
    content:
      '[aria-label="3D 面部预览"] > *:not(:has(canvas)):not(canvas) { visibility: hidden !important; }',
  });

  // every AU the runtime offers (the selector pages 8 at a time)
  const codes = [];
  for (let guard = 0; guard < 8; guard += 1) {
    const labels = await page
      .locator('[data-od-id="au-list"] button')
      .evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()));
    for (const label of labels) {
      const match = /^(AU\d+)/u.exec(label);
      if (match && !codes.includes(match[1])) codes.push(match[1]);
    }
    const next = page.getByRole('button', { name: '下一页' });
    if ((await next.count()) === 0 || (await next.isDisabled())) break;
    await next.click();
    await sleep(250);
  }
  console.log('runtime AUs:', codes.join(' '));
  writeFileSync(resolve(out, 'runtime-aus.json'), JSON.stringify(codes));

  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const zoom = async (clicks) => {
    await page.mouse.move(center.x, center.y);
    for (let i = 0; i < Math.abs(clicks); i += 1) {
      await page.mouse.wheel(0, clicks < 0 ? -300 : 300);
      await sleep(110);
    }
    await sleep(500);
  };
  await page.locator('button:has-text("重置视角")').click({ force: true });
  await sleep(600);
  await zoom(-6);
  const capture = async (name) => {
    await sleep(900);
    await page.screenshot({
      path: resolve(out, `${name}.png`),
      clip: { x: box.x, y: box.y, width: box.width, height: box.height },
    });
    report.rendered.push(name);
  };

  // AU0: the neutral face (no unit switched on)
  if (!only || only.has('AU0')) await capture('AU0');

  const search = page.locator('input[aria-label="搜索 AU"]');
  for (const code of codes) {
    if (only && !only.has(code)) continue;
    try {
      await search.fill(code);
      await sleep(350);
      const item = page
        .locator('[data-od-id="au-list"] button')
        .filter({ hasText: new RegExp(`^${code}(?!\\d)`) })
        .first();
      await item.click();
      await sleep(500);
      const strength = page.locator('input[aria-label="强度百分比"]').first();
      await strength.fill('100');
      await strength.press('Tab');
      await capture(code);
      await item.click(); // off again
      await sleep(400);
    } catch (error) {
      report.failed.push({ code, error: String(error?.message ?? error).slice(0, 200) });
      await page.keyboard.press('Escape').catch(() => undefined);
    }
  }
  await search.fill('');

  // head-pose units: the neutral head from the matching camera angle (orbit drag / dolly)
  const pose = async (name, dx, dy, dolly = 0) => {
    if (only && !only.has(name)) return;
    await page.locator('button:has-text("重置视角")').click({ force: true });
    await sleep(500);
    await zoom(-6);
    if (dolly !== 0) await zoom(dolly);
    await page.mouse.move(center.x, center.y);
    await page.mouse.down();
    await page.mouse.move(center.x + dx, center.y + dy, { steps: 12 });
    await page.mouse.up();
    await capture(name);
  };
  await pose('AU51', 60, 0);
  await pose('AU52', -60, 0);
  await pose('AU53', 0, -36);
  await pose('AU54', 0, 36);
  await pose('AU57', 0, 0, -1);
  await pose('AU58', 0, 0, 1);
} finally {
  writeFileSync(resolve(out, 'render-report.json'), JSON.stringify(report, null, 1));
  console.log(JSON.stringify({ rendered: report.rendered.length, failed: report.failed }));
  await app.close().catch(() => undefined);
  try {
    rmSync(userData, { recursive: true, force: true });
  } catch {}
}
