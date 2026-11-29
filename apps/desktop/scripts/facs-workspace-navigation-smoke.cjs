/**
 * Packaged Electron verification of the FACS authoring workspace's navigation and draft boundary, through the
 * current entry point (数据库 → 表情库 → FACS 系统 → 3D 编辑). Successor of the pre-M14 script that drove the
 * removed "Expressions" button; the behaviour it protected is kept:
 *   - an unsaved draft survives switching to another module and back;
 *   - after a save a new expression starts blank;
 *   - a system expression is a read-only reference that can be turned into an editable user copy, also when it is
 *     opened again after returning;
 * and the M14 draft rules are asserted on the packaged app: 返回 with edits asks 保存 / 不保存 / 取消.
 *
 * Usage: node apps/desktop/scripts/facs-workspace-navigation-smoke.cjs <path to Hairuibo.exe> [output dir]
 * The knowledge bundle is read from the packaged resources: no development override variable is used.
 */
const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const { resolve, join } = require('node:path');
const { mkdirSync, writeFileSync } = require('node:fs');
const output = resolve(process.argv[3] || '.tmp/facs-final/navigation');
mkdirSync(output, { recursive: true });
/** The M14 shell also owns hidden helper windows (ComfyUI overlay): pick the main renderer window. */
async function mainWindow(app) {
  await app.firstWindow();
  const deadline = Date.now() + 30000;
  for (;;) {
    const page = app.windows().find((w) => /\/renderer\/index\.html/u.test(w.url()));
    if (page) return page;
    if (Date.now() > deadline) throw new Error('main window not found');
    await new Promise((done) => setTimeout(done, 250));
  }
}
const view = '#view-database';
const workspace = `${view} [data-testid="authoring-workspace"]`;

(async () => {
  const env = { ...process.env };
  delete env.HAIRUIBO_ELECTRON_DEV_SERVER_URL;
  delete env.HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR;
  const app = await _electron.launch({
    executablePath: resolve(process.argv[2]),
    args: ['--user-data-dir=' + join(output, 'userData')],
    env,
    timeout: 60000,
  });
  const report = { errors: [] };
  try {
    const page = await mainWindow(app);
    page.setDefaultTimeout(30000);
    page.on('pageerror', (e) => report.errors.push(e.message));
    await page.waitForSelector('#u1 a[data-mod="database"]');
    const openEntry = async () => {
      await page.click('#u1 a[data-mod="database"]');
      await page.waitForSelector(`${view} .u2 .nav-row`);
      const entry = page.locator(`${view} .u2 [data-od-id="facs-3d"]`);
      if (!(await entry.count())) {
        await page.locator(`${view} .u2 .nav-row`, { hasText: '表情库' }).first().click();
      }
      await page.locator(`${view} .u2 [data-od-id="facs-3d"]`).click();
      await page.waitForSelector(workspace);
    };
    const loaded = () =>
      page
        .locator(
          `${view} [data-testid="face-preview"] .head-preview-viewport[data-status="loaded"]`,
        )
        .waitFor({ timeout: 60000 });

    await openEntry();
    const status = await page.evaluate(() => window.hairuiboAPI.facsKnowledgeGetStatus({}));
    assert.equal(status.ok && status.data.state, 'READY', JSON.stringify(status));
    report.knowledgeReadyWithoutOverride = true;
    await loaded();
    const addAu = async (code) => {
      await page.fill(`${view} [aria-label="搜索 AU"]`, code);
      await page.getByTestId(`add-${code}`).click();
      await page.fill(`${view} [aria-label="搜索 AU"]`, '');
    };
    const intensity = async () => {
      const header = page.locator(`${view} [data-testid="active-AU12"] .fa-au-select`);
      if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
      return page.getByTestId('intensity-number');
    };

    // ---- a draft survives switching to another module and back
    await page.getByTestId('expression-name').fill('Navigation retained draft');
    await addAu('AU12');
    await (await intensity()).fill('60');
    await page.click('#u1 a[data-mod="prompts"]');
    await page.waitForSelector('#view-prompts', { state: 'visible' });
    await page.click('#u1 a[data-mod="database"]');
    await page.waitForSelector(workspace);
    assert.equal(
      await page.getByTestId('expression-name').inputValue(),
      'Navigation retained draft',
    );
    assert.equal(await (await intensity()).inputValue(), '60');
    report.draftSurvivesModuleSwitch = true;

    // ---- 返回 with edits asks; 取消 keeps the draft
    await page.getByTestId('authoring-back').click();
    await page.getByTestId('leave-cancel').click();
    assert.equal(
      await page.getByTestId('expression-name').inputValue(),
      'Navigation retained draft',
    );
    report.leaveCancelKeepsDraft = true;

    // ---- save, then a new expression starts blank
    await page.getByTestId('save-expression').click();
    await page.getByTestId('save-ok').waitFor();
    await page.getByTestId('facs-new').click(); // saved: no question
    await loaded();
    assert.equal(await page.getByTestId('expression-name').inputValue(), '');
    assert.equal(await page.getByTestId('chip-AU12').count(), 0);
    report.newAfterSave = true;

    // ---- a system expression is a reference that can become a user copy, also after returning
    const openSeed = async () => {
      await page.getByTestId('facs-open-menu').click();
      await page.locator(`${view} [data-od-id^="facs-3d-builtin-"]`).first().click();
      await page.getByTestId('create-user-copy').waitFor();
    };
    await openSeed();
    await page.getByTestId('facs-new').click();
    await page.getByTestId('expression-name').waitFor();
    await openSeed();
    await page.getByTestId('create-user-copy').click();
    assert.match(await page.getByTestId('authoring-status').textContent(), /未保存/);
    // 不保存 leaves (to a new expression) and the copy is gone
    await page.getByTestId('facs-new').click();
    await page.getByTestId('leave-discard').click();
    await page.waitForFunction(
      (selector) => document.querySelector(selector)?.value === '',
      `${view} [data-testid="expression-name"]`,
    );
    await openSeed();
    report.systemCopyAfterReturn = true;

    assert.deepEqual(report.errors, []);
    report.pass = true;
  } finally {
    writeFileSync(join(output, 'report.json'), JSON.stringify(report, null, 2));
    await app.close();
  }
  console.log(JSON.stringify(report));
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
