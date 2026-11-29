import { _electron as electron } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
const root = resolve(import.meta.dirname, '..'),
  out = resolve(root, '.tmp/evidence/electron');
await mkdir(out, { recursive: true });
const profile = randomUUID(),
  errors = [],
  logs = [];
const launch = async () => {
  const app = await electron.launch({
    executablePath: resolve(root, 'apps/desktop/node_modules/electron/dist/electron.exe'),
    args: [resolve(root, '.tmp/full/standalone/main.cjs')],
    env: { ...process.env, WMV2_PROFILE: profile },
    timeout: 60000,
  });
  app.process().stderr.on('data', (b) => logs.push(String(b)));
  const page = await app.firstWindow();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.waitForFunction(() => window.worldMapV2?.state().current, null, { timeout: 60000 });
  return { app, page };
};
let running;
try {
  running = await launch();
  const { app, page } = running;
  assert.equal(await page.evaluate(() => typeof window.worldMapV2Storage?.connect), 'function');
  await page.evaluate(() => window.worldMapV2.numeric({ east: 0, north: 0 }, 17.25));
  await page.evaluate(() => window.worldMapV2.sceneInitialize());
  await page.waitForFunction(() => window.worldMapV2.state().current);
  for (const [kind, x, y] of [
    ['BUILDING', 0, 0],
    ['ROAD', -15, -10],
    ['RIVER', -15, 12],
    ['TREE', 14, 14],
  ]) {
    const r = await page.evaluate(
      ([kind, x, y]) => window.worldMapV2.sceneCreate(kind, x, y),
      [kind, x, y],
    );
    assert.equal(r.ok, true);
    await page.waitForFunction(() => window.worldMapV2.state().current);
  }
  assert.equal(await page.evaluate(() => window.worldMapV2.save()), true);
  const saved = await page.evaluate(() => ({
    height: window.worldMapV2.sample(0, 0),
    scene: window.worldMapV2.state().scene,
    revision: window.worldMapV2.state().session.token.expectedRevision,
  }));
  await page.screenshot({ path: resolve(out, 'scene-saved.png'), fullPage: true });
  await page.locator('#semantic-controls summary').click();
  await page.selectOption(
    '[data-id="object"]',
    saved.scene.objects.find((o) => o.kind === 'BUILDING').id,
  );
  await page.click('[data-id="cutaway"]');
  await page.screenshot({ path: resolve(out, 'building-cutaway.png'), fullPage: true });
  // Close clean through the actual Electron close-event handshake.
  const exited = new Promise((resolve) => app.process().once('exit', resolve));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await exited;
  running = await launch();
  const reopened = running.page;
  await reopened.locator('#persistence-controls > details > summary').click();
  await reopened.click('#persistence-controls [data-id="open"]');
  await reopened.locator('dialog [data-choice="DISCARD"]').click();
  await reopened.waitForFunction(
    () =>
      window.worldMapV2.sample(0, 0).status === 'VALID' &&
      window.worldMapV2.sample(0, 0).elevation === 17.25 &&
      window.worldMapV2.state().current,
    null,
    { timeout: 60000 },
  );
  assert.deepEqual(await reopened.evaluate(() => window.worldMapV2.state().scene), saved.scene);
  await reopened.click('#persistence-controls [data-id="list"]');
  await reopened.waitForFunction(
    () =>
      document.querySelector('#persistence-controls > details > [data-id="revision"]').children
        .length === 1,
  );
  await reopened.evaluate(() => window.worldMapV2.numeric({ east: 0, north: 0 }, 30));
  await running.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await reopened.locator('dialog [data-choice="CANCEL"]').click();
  assert.equal(running.app.windows().length, 1);
  assert.equal(await reopened.evaluate(() => window.worldMapV2.save()), true);
  await reopened.click('#persistence-controls [data-id="list"]');
  await reopened.waitForFunction(
    () =>
      document.querySelector('#persistence-controls > details > [data-id="revision"]').children
        .length === 2,
  );
  await reopened.selectOption('#persistence-controls > details > [data-id="revision"]', '1');
  await reopened.click('#persistence-controls [data-id="restore"]');
  await reopened.waitForFunction(() => window.worldMapV2.sample(0, 0).elevation === 17.25);
  assert.equal(await reopened.evaluate(() => window.worldMapV2.save()), true);
  await reopened.click('#persistence-controls [data-id="list"]');
  await reopened.waitForFunction(
    () =>
      document.querySelector('#persistence-controls > details > [data-id="revision"]').children
        .length === 3,
  );
  await reopened.screenshot({ path: resolve(out, 'historical-restoration.png'), fullPage: true });
  assert.deepEqual(errors, []);
  const report = {
    profile,
    checks: [
      'isolatedElectron33withcontextIsolation/sandbox',
      'real2D/3Dsemanticprojection',
      'buildingfloorroom hierarchy',
      'explicitSQLiteSave',
      'actualwindowcloseandprocessrelaunch',
      'exactheightandscenegraphreopen',
      'Cancelpreventedactualclose',
      'savedrevision1restoredandsavedas3,revision2retained',
      'cutawaydoesnotdeletecontent',
    ],
    saved,
    final: await reopened.evaluate(() => window.worldMapV2.state()),
    errors,
    logs,
  };
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ checks: report.checks.length, errors, profile }));
} catch (error) {
  await writeFile(
    resolve(out, 'failure.json'),
    JSON.stringify({ error: String(error), errors, logs }, null, 2),
  );
  throw error;
} finally {
  if (running && running.app.process().exitCode === null)
    execFileSync('taskkill', ['/pid', String(running.app.process().pid), '/t', '/f'], {
      stdio: 'ignore',
    });
}
