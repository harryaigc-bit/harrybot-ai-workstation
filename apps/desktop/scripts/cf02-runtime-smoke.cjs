/**
 * Packaged Electron verification of the CF02 FACS runtime and of the authoring flow, through the current entry
 * point (数据库 → 表情库 → FACS 系统 → 3D 编辑, which opens the integrated editor directly). All inspection hooks live in this test, never in the product.
 *
 *   node apps/desktop/scripts/cf02-runtime-smoke.cjs <Hairuibo.exe> [output dir] [production-reference module]
 *
 * Part 1 drives the head preview's FACS runtime (31 AUs, sides, correctives, memory, preview lifecycle).
 * Part 2 (the successor of the pre-M14 "workspace business contract" check) drives the real authoring
 * workspace through its UI: STATIC and DYNAMIC expressions roundtrip with the actual head morphs, the system
 * seed copy, the unsaved-draft session across module switches, and the saved expression after an application
 * restart. The knowledge bundle comes from the packaged resources (no override variable).
 */
const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const { resolve, join } = require('node:path');
const { mkdirSync, writeFileSync } = require('node:fs');
const { pathToFileURL } = require('node:url');
let oracle;
const rules = require('../resources/facs-head/correctives.json');
// The sweep renders hundreds of frames and takes element screenshots: a window that Windows reports as occluded
// must not stop rendering (the check would then wait for frames that never come).
const RENDER_FLAGS = [
  '--disable-features=CalculateNativeWinOcclusion',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
];
const output = resolve(process.argv[3] || '.tmp/cf02/smoke');
const executablePath = resolve(process.argv[2] || '.tmp/cf02/package/Hairuibo.exe');
mkdirSync(output, { recursive: true });
const report = { executablePath, samples: [], errors: [] };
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
const workspaceSelector = `${view} [data-testid="authoring-workspace"]`;
/** 数据库 → 表情库 → FACS 系统 → 3D 编辑: the integrated editor opens directly (no landing page). */
async function openFacsPage(page) {
  await page.waitForSelector('#u1 a[data-mod="database"]');
  await page.click('#u1 a[data-mod="database"]');
  await page.waitForSelector(`${view} .u2 .nav-row, ${view} .u2 [data-od-id="facs-3d"]`);
  if (!(await page.locator(`${view} .u2 [data-od-id="facs-3d"]`).count()))
    await page.locator(`${view} .u2 .nav-row`, { hasText: '表情库' }).first().click();
  await page.locator(`${view} .u2 [data-od-id="facs-3d"]`).click();
  await page.waitForSelector(workspaceSelector);
}
async function attach(page) {
  await page.locator('.head-preview-viewport[data-status="loaded"]').waitFor({ timeout: 60000 });
  return attachController(page);
}
function attachController(page) {
  return page.evaluate(() => {
    const element = document.querySelector('.head-preview-canvas-host');
    let fiber = element[Object.keys(element).find((key) => key.startsWith('__reactFiber$'))];
    for (; fiber; fiber = fiber.return) {
      for (let hook = fiber.memoizedState; hook; hook = hook.next) {
        const controller = hook.memoizedState?.current;
        if (controller?.facs && controller?.setAsset) {
          window.cf02 = controller;
          window.cf02Identity = [controller.scene, controller.model, controller.renderer];
          window.cf02ReadCount = 0;
          const read = controller.deps.readModel;
          controller.deps.readModel = (...args) => {
            window.cf02ReadCount++;
            return read(...args);
          };
          // Zoom for visual inspection; the ordinary reset-view framing remains unchanged.
          controller.camera.position.lerp(controller.controls.target, 0.35);
          controller.controls.update();
          controller.requestRender();
          return controller.facs.getCapabilities();
        }
      }
    }
    throw new Error('HeadPreview controller not found');
  });
}
/**
 * Clip the page screenshot to the viewport instead of waiting for Playwright's element-stability check (the
 * shell scrolls its U3 smoothly). A screenshot is evidence, not an assertion: when the compositor does not answer
 * (for example while the desktop session is locked) it is retried, then counted in the report - the morph, memory
 * and identity assertions of the sample do not depend on it.
 */
async function shoot(page, file) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const box = await page.evaluate(() => {
        const element = document.querySelector('.head-preview-viewport');
        element.scrollIntoView({ block: 'center', behavior: 'instant' });
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
      });
      await page.screenshot({ path: file, clip: box, timeout: 10000 });
      return true;
    } catch {
      await page.bringToFront().catch(() => undefined);
    }
  }
  report.screenshotFailures = (report.screenshotFailures ?? 0) + 1;
  return false;
}
async function sample(page, label, actions, screenshot = true) {
  const bilateral = label.includes('bilateral') || label.startsWith('eye-AU');
  const result = await page.evaluate(
    ({ label, actions, bilateral }) => {
      const c = window.cf02;
      c.facs.resetAll();
      for (const [id, left, right] of actions) {
        if (bilateral && left === right) c.facs.setAU(id, left);
        else c.facs.setAUSide(id, left, right);
      }
      const weights = c.facs.getMorphState();
      let finite = true;
      let bindingMismatch = 0;
      c.model.scene.traverse((mesh) => {
        if (!mesh.morphTargetDictionary) return;
        for (const [name, index] of Object.entries(mesh.morphTargetDictionary)) {
          if (mesh.morphTargetInfluences[index] !== weights[name]) bindingMismatch++;
        }
        const v = c.camera.position.clone();
        for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
          mesh.getVertexPosition(i, v);
          if (![v.x, v.y, v.z].every(Number.isFinite)) finite = false;
        }
      });
      c.renderer.render(c.scene, c.camera);
      return {
        label,
        actions,
        weights,
        finite,
        bindingMismatch,
        sameResources: window.cf02Identity.every((x, i) => x === [c.scene, c.model, c.renderer][i]),
        extraReads: window.cf02ReadCount,
        memory: { ...c.renderer.info.memory },
      };
    },
    { label, actions, bilateral },
  );
  assert.equal(result.finite, true, label);
  assert.equal(result.bindingMismatch, 0, label);
  assert.equal(result.sameResources, true, label);
  assert.equal(result.extraReads, 0, label);
  if (oracle) {
    const inputs = actions.flatMap(([au, left, right]) =>
      bilateral && left === right
        ? [{ au, side: 'B', value: left }]
        : [
            { au, side: 'L', value: left },
            { au, side: 'R', value: right },
          ],
    );
    const expected = oracle.correctiveWeights(oracle.canonicalWeights(inputs), rules);
    for (const [name, value] of Object.entries(result.weights))
      assert.equal(value, expected[name] ?? 0, `${label}/${name}`);
    result.productionReferenceMatch = true;
  }
  if (screenshot) await shoot(page, join(output, `${label}.png`));
  report.samples.push(result);
}
const morph = (page) => page.evaluate(() => window.cf02.facs.getMorphState());
async function loadedHead(page) {
  await page
    .locator(`${view} [data-testid="face-preview"] .head-preview-viewport[data-status="loaded"]`)
    .waitFor({ timeout: 60000 });
  await attachController(page);
}
/** The AU parameter editor edits the selected AU: open AU12 in the Active AU panel first. */
async function selectAu12(page) {
  const header = page.locator(`${view} [data-testid="active-AU12"] .fa-au-select`);
  if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
}
async function setIntensity(page, value) {
  await selectAu12(page);
  await page.getByTestId('intensity-number').fill(String(value));
}
async function addAu(page, code) {
  await page.fill(`${view} [aria-label="搜索 AU"]`, code);
  await page.click(`${view} [data-testid="add-${code}"]`);
  await page.fill(`${view} [aria-label="搜索 AU"]`, '');
}
/** Opens a saved expression through the editor's own 打开表情 menu. */
async function openFromMenu(page, id) {
  await page.click(`${view} [data-testid="facs-open-menu"]`);
  await page.click(`${view} [data-od-id="facs-3d-open-${id}"]`);
  await loadedHead(page);
}
async function newExpression(page) {
  await page.click(`${view} [data-testid="facs-new"]`);
  await loadedHead(page);
}
/** The real authoring UI: STATIC + DYNAMIC roundtrip with the head's actual morphs, seed copy, session. */
async function verifyAuthoring(page) {
  const result = {};
  // STATIC: AU12 on the left side at 60 %
  await loadedHead(page);
  await page.getByTestId('expression-name').fill('Final STATIC smoke');
  await addAu(page, 'AU12');
  await setIntensity(page, 60);
  await page.getByTestId('laterality-select').selectOption('left');
  await page.waitForFunction(() => window.cf02.facs.getMorphState().AU12_L === 0.6);
  const staticMorph = await morph(page);
  assert.equal(staticMorph.AU12_L, 0.6, 'preview applies the left side');
  assert.equal(staticMorph.AU12_R, 0, 'preview leaves the right side');
  await page.getByTestId('save-expression').click();
  await page.getByTestId('save-ok').waitFor();
  const staticId = await page.evaluate(
    async () =>
      (await window.hairuiboAPI.listExpressions({})).find((e) => e.name === 'Final STATIC smoke')
        ?.id,
  );
  assert.ok(staticId, 'STATIC persisted');
  await newExpression(page);
  await openFromMenu(page, staticId);
  await selectAu12(page);
  assert.equal(await page.getByTestId('intensity-number').inputValue(), '60');
  await page.waitForFunction(() => window.cf02.facs.getMorphState().AU12_L === 0.6);
  result.staticId = staticId;

  // DYNAMIC: four phases with milliseconds, per-phase AU12
  await newExpression(page);
  await page.getByTestId('expression-name').fill('Final DYNAMIC smoke');
  await addAu(page, 'AU12');
  await page.getByTestId('mode-dynamic').click();
  const phases = ['ONSET', 'PEAK', 'HOLD', 'RECOVERY'];
  for (const [i, phase] of phases.entries()) {
    await page.getByTestId(`phase-add-${phase}`).click();
    await page.getByTestId(`phase-duration-${phase}`).fill(String(Math.round((i + 0.125) * 1000)));
    await selectAu12(page);
    await page.getByTestId('intensity-number').fill(String((i + 1) * 20));
  }
  await page.getByTestId('save-expression').click();
  await page.getByTestId('save-ok').waitFor();
  const dynamicId = await page.evaluate(
    async () =>
      (await window.hairuiboAPI.listExpressions({})).find((e) => e.name === 'Final DYNAMIC smoke')
        ?.id,
  );
  assert.ok(dynamicId, 'DYNAMIC persisted');
  await newExpression(page);
  await openFromMenu(page, dynamicId);
  const durations = [];
  for (const phase of phases)
    durations.push(Number(await page.getByTestId(`phase-duration-${phase}`).inputValue()) / 1000);
  assert.deepEqual(durations, [0.125, 1.125, 2.125, 3.125], 'seconds roundtrip');
  // every phase drives the head with its own AU12 value (bilateral: the strongest AU12 morph)
  for (const [i, phase] of phases.entries()) {
    await page.getByTestId(`phase-tab-${phase}`).click();
    const expected = ((i + 1) * 20) / 100;
    try {
      await page.waitForFunction(
        (want) => {
          const m = window.cf02.facs.getMorphState();
          const peak = Math.max(
            ...Object.entries(m)
              .filter(([name]) => name.startsWith('AU12'))
              .map(([, value]) => value),
          );
          return Math.abs(peak - want) < 1e-9;
        },
        expected,
        { timeout: 10000 },
      );
    } catch (error) {
      const m = await page.evaluate(() => window.cf02.facs.getMorphState());
      const au12 = Object.entries(m).filter(([name]) => name.startsWith('AU12') && m[name] > 0);
      throw new Error(`${phase} morphs ${JSON.stringify(au12)}, wanted ${expected}`, {
        cause: error,
      });
    }
  }
  result.dynamicId = dynamicId;
  result.durations = durations;

  // system seed: read-only reference → editable user copy
  await page.click(`${view} [data-testid="facs-open-menu"]`);
  await page.locator(`${view} [data-od-id^="facs-3d-builtin-"]`).first().click();
  await page.getByTestId('create-user-copy').waitFor();
  assert.equal(await page.getByTestId('save-expression').count(), 0, 'system expression read-only');
  await page.getByTestId('create-user-copy').click();
  assert.equal(await page.getByTestId('expression-name').isEnabled(), true, 'copy editable');
  await page.getByTestId('save-expression').click();
  await page.getByTestId('save-ok').waitFor();
  const copy = await page.evaluate(
    async () => (await window.hairuiboAPI.listExpressions({})).filter((e) => !e.isBuiltIn).length,
  );
  assert.equal(copy, 3, 'the copy is a new user expression');
  result.systemCopy = true;

  // unsaved draft survives a module switch (the editor stays mounted) and is asked about on 返回
  await openFromMenu(page, staticId);
  await setIntensity(page, 33);
  await page.click('#u1 a[data-mod="prompts"]');
  await page.waitForSelector('#view-prompts', { state: 'visible' });
  await page.click('#u1 a[data-mod="database"]');
  await page.waitForSelector(workspaceSelector);
  await selectAu12(page);
  assert.equal(await page.getByTestId('intensity-number').inputValue(), '33');
  assert.match(await page.getByTestId('authoring-status').textContent(), /未保存/);
  await page.getByTestId('authoring-back').click();
  await page.getByTestId('leave-discard').click();
  await page.waitForSelector(`${view} .u3-top`);
  result.sessionRestore = true;
  result.pass = true;
  return result;
}

(async () => {
  if (process.argv[4]) oracle = await import(pathToFileURL(resolve(process.argv[4])).href);
  const env = { ...process.env };
  delete env.HAIRUIBO_ELECTRON_DEV_SERVER_URL;
  delete env.HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR;
  const app = await _electron.launch({
    executablePath,
    args: ['--user-data-dir=' + join(output, 'userData'), ...RENDER_FLAGS],
    env,
    timeout: 60000,
  });
  try {
    const page = await mainWindow(app);
    page.on('pageerror', (error) => report.errors.push(error.message));
    await openFacsPage(page);
    const caps = await attach(page);
    assert.equal(caps.shapeKeyCount, 132);
    assert.equal(caps.aus.length, 31);
    assert.equal(caps.manifest.filter((row) => row.isCorrective).length, 46);
    writeFileSync(join(output, 'manifest.json'), JSON.stringify(caps, null, 2));
    await sample(page, 'neutral', []);
    for (const au of caps.aus) {
      await sample(page, au.id + '-left', [[au.id, 1, 0]]);
      await sample(page, au.id + '-right', [[au.id, 0, 1]]);
      if (au.sideSupport !== 'UNILATERAL_ONLY')
        await sample(page, au.id + '-bilateral', [[au.id, 1, 1]]);
    }
    for (const side of ['left', 'right', 'bilateral']) {
      for (const value of [0, 0.25, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1]) {
        await sample(page, `eye-${side}-${value}`, [
          ['AU43', side === 'right' ? 0 : value, side === 'left' ? 0 : value],
        ]);
      }
    }
    for (const id of ['AU1', 'AU6', 'AU9', 'AU12']) {
      for (const value of [0, 0.25, 0.5, 0.75, 1])
        await sample(page, `eye-${id}-${value}`, [
          ['AU43', value, value],
          [id, 0.8, 0.8],
        ]);
    }
    await sample(page, 'asymmetric-combination', [
      ['AU43', 0.7, 0.9],
      ['AU1', 0.25, 0.8],
      ['AU6', 0.2, 0.6],
      ['AU9', 0.3, 0.1],
      ['AU12', 0.5, 0.8],
    ]);
    for (const rule of rules.mappings) {
      const [eye, action] = rule.multiply;
      const [au, side] = action.split('_');
      for (const value of [0, 0.25, 0.5, 0.75, 1]) {
        await sample(
          page,
          `corrective-${side === 'B' ? 'bilateral-' : ''}${rule.target}-${value}`,
          [
            ['AU43', eye.endsWith('_L') ? value : 0, eye.endsWith('_R') ? value : 0],
            [au, side === 'R' ? 0 : 0.8, side === 'L' ? 0 : 0.8],
          ],
          value === 1,
        );
      }
    }
    // The runtime has no on-screen test sliders in the product any more: drive the same side-by-side edits through
    // the runtime API (five canonical AUs, a continuous sweep, an external expression update, a neutral reset).
    for (const id of ['AU1', 'AU6', 'AU9', 'AU12', 'AU26']) {
      const state = await page.evaluate((id) => {
        const f = window.cf02.facs;
        const au = f.getCapabilities().aus.find((entry) => entry.id === id);
        const right = () => (au.sideSupport === 'UNILATERAL_ONLY' ? 0 : f.getAUState()[id].right);
        for (const value of [0, 0.25, 0.5, 0.8, 1]) f.setAUSide(id, value, right());
        f.setAUSide(id, f.getAUState()[id].left, 0.8);
        return f.getAUState()[id];
      }, id);
      assert.deepEqual(state, { left: 1, right: 0.8 }, id);
    }
    await page.evaluate(() =>
      window.cf02.facs.applyFacialState({
        activeAUs: [{ code: 'AU12', intensity: 0.8, laterality: 'right' }],
        phase: null,
        gaze: null,
        blink: null,
        head: null,
        jaw: null,
      }),
    );
    assert.deepEqual(await page.evaluate(() => window.cf02.facs.getAUState()['AU12']), {
      left: 0,
      right: 0.8,
    });
    await page.evaluate(() => window.cf02.facs.setAUSide('AU12', 0.25, 0.8));
    assert.deepEqual(await page.evaluate(() => window.cf02.facs.getAUState()['AU12']), {
      left: 0.25,
      right: 0.8,
    });
    await page.evaluate(() => window.cf02.facs.resetAll());
    assert.equal(
      await page.evaluate(() =>
        Object.values(window.cf02.facs.getMorphState()).every((x) => x === 0),
      ),
      true,
    );
    report.rapidUpdates = await page.evaluate(() => {
      const c = window.cf02;
      const start = performance.now();
      for (let i = 0; i < 1000; i++) c.facs.setAUSide('AU12', (i % 101) / 100, 0.8);
      c.facs.resetAll();
      return { milliseconds: performance.now() - start, extraReads: window.cf02ReadCount };
    });
    await sample(page, 'reset', []);
    report.lifecycle = [];
    for (let i = 0; i < 3; i++) {
      // 返回 unmounts the editor (nothing unsaved): the head, its renderer and the runtime are released
      await page.getByTestId('authoring-back').click();
      await page.waitForSelector(`${view} .u3-top`);
      const disposed = await page.evaluate(() => ({
        renderer: window.cf02.hasRenderer(),
        models: window.cf02.attachedModelCount(),
        loaded: window.cf02.facs.getCapabilities().loaded,
      }));
      assert.deepEqual(disposed, { renderer: false, models: 0, loaded: false });
      report.lifecycle.push(disposed);
      await openFacsPage(page);
      await attach(page);
      await sample(page, `reopen-${i}`, [], false);
    }
    const memory = report.samples[0].memory;
    for (const entry of report.samples) assert.deepEqual(entry.memory, memory, entry.label);
    // part 2: the real authoring UI on the same (re-opened) editor
    report.uiContract = await verifyAuthoring(page);
    assert.deepEqual(report.errors, []);
  } finally {
    writeFileSync(join(output, 'report.json'), JSON.stringify(report, null, 2));
    await app.close();
  }
  const restarted = await _electron.launch({
    executablePath,
    args: ['--user-data-dir=' + join(output, 'userData'), ...RENDER_FLAGS],
    env,
    timeout: 60000,
  });
  try {
    const page = await mainWindow(restarted);
    page.setDefaultTimeout(30000);
    await openFacsPage(page);
    await openFromMenu(page, report.uiContract.staticId);
    await selectAu12(page);
    await page.waitForFunction(() => window.cf02.facs.getMorphState().AU12_L === 0.6);
    assert.equal(await page.getByTestId('intensity-number').inputValue(), '60');
    assert.equal(await page.getByTestId('leave-save').count(), 0);
    report.applicationRestart = true;
    report.pass = true;
  } finally {
    writeFileSync(join(output, 'report.json'), JSON.stringify(report, null, 2));
    await restarted.close();
  }
  console.log(
    JSON.stringify({
      pass: report.pass,
      samples: report.samples.length,
      rapidUpdates: report.rapidUpdates,
    }),
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
