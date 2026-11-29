// WorldMap V2 · real Electron workflows on the BUILT app (real Main / Preload / sandboxed Renderer, real
// project SQLite, real V2 storage). Two launches:
//   1. first launch on EMPTY user data (default workspace, no setup) — the embedded editor in 作品集 and 数据库,
//      editing, Save, history, export, generation, templates, dirty protection, security probes, window close;
//   2. two prepared projects — project switching with unsaved work, read-only, backup / duplicate / import.
// Usage (repository root, Electron ABI, built app, after prepare-runtime.mjs for launch 2):
//   node scripts/worldmap-v2/runtime-smoke.mjs
import { assertNoWorkspaceUi, openWork, workDescription } from '../m14/open-work.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createRun,
  createWorkAndOpenMap,
  ctl,
  launch,
  openWorkMap,
  pickFolder,
  readConfig,
  root,
  sleep,
} from './harness.mjs';

const stamp = Date.now();
const runtimeBase = resolve(root, '.tmp/worldmap-v2/runtime');
const outBase = resolve(root, '.tmp/worldmap-v2/out', String(stamp));
mkdirSync(outBase, { recursive: true });
const BANNED = /M14|电影测试|测试项目|演示数据|演示：|模拟：|打开世界地图/;

// ================================================================== launch 1 · first launch, empty data
async function firstLaunch() {
  const run = createRun('first-launch');
  const userData = resolve(runtimeBase, `first-launch-${stamp}`, 'user-data');
  mkdirSync(userData, { recursive: true });
  const { application, page, monitor } = await launch(userData);
  run.attach(page);
  const { step } = run;
  const text = (selector) => page.locator(selector).first().innerText();
  const status = async () => (await text('.wm-status')).replace(/\n+/g, ' | ');
  const canvas = () => page.locator('[data-wm-canvas="2d"]').boundingBox();
  const undoCount = async () =>
    Number(
      ((await page.locator('.wm-ctx').first().innerText()).match(/可撤销 (\d+)/) ?? [])[1] ?? -1,
    );
  const press = async (key) => page.keyboard.press(key);
  /** The rail buttons toggle their panel: open the terrain brush only when it is not already open. */
  const openTerrain = async () => {
    const shown = await page.locator('.wm-ctx[data-wm-panel="terrain"]').count();
    if (!shown) await page.click(ctl('TOOL-TERRAIN'));
    await page.waitForSelector('.wm-ctx[data-wm-panel="terrain"]');
  };
  const objectCounts = async () => {
    await page.click(ctl('LAYER-TAB'));
    return (await page.locator('.wm-layer').allInnerTexts()).map((t) =>
      t.replace(/\s+/g, ' ').trim(),
    );
  };

  await step(
    'first launch opens straight into the workstation (no setup, no test project)',
    async () => {
      await sleep(2500);
      const title = await text('.titlebar');
      assert.equal(title.replace(/\s+/g, ' ').trim(), 'H 哈睿波特 AI 工作站', 'identity only');
      assert.match(await workDescription(page), /我的工作区/); // internal identity, never painted
      await assertNoWorkspaceUi(page, assert);
      assert.doesNotMatch(title, BANNED);
      assert.equal(await page.locator('.dialog, .backdrop.open').count(), 0, 'no wizard or dialog');
      assert.equal(await page.evaluate(() => location.hash), '#prompts');
      await run.shot('01-first-launch');
    },
  );

  await step('clicking 地图 shows the usable editor inside U3 at once', async () => {
    await createWorkAndOpenMap(page, '潮汐之下');
    await page.waitForSelector('#view-portfolio .u3 [data-od-id="worldmap-surface"] .wm-top', {
      timeout: 30000,
    });
    assert.equal(
      await page.evaluate(() => location.hash),
      '#portfolio',
      'no separate page or route',
    );
    assert.equal(await page.locator('#view-worldmap').count(), 0);
    assert.equal(
      await page.evaluate(() =>
        document.querySelector('#u1 [aria-current=page]')?.getAttribute('data-mod'),
      ),
      'portfolio',
      'U1 context unchanged',
    );
    assert.equal(await page.locator('#view-portfolio .u3 .wm-canvas').count(), 3);
    assert.doesNotMatch(await page.locator('#view-portfolio').innerText(), BANNED);
    await sleep(1500);
    await run.shot('02-embedded-editor-3d');
  });

  await step('2D and 3D are two views of the one document', async () => {
    assert.match(await status(), /二维 \/ 三维已同步/);
    await page.click(ctl('VIEW-2D'));
    await sleep(800);
    await page.click(ctl('VIEW-CONTOUR'));
    await sleep(500);
    await page.click(ctl('VIEW-SHADED'));
    await page.click(ctl('CAM-ZOOM-IN'));
    await page.click(ctl('CAM-ZOOM-OUT'));
    await page.click(ctl('CAM-RESET'));
    await run.shot('03-editor-2d');
  });

  await step('terrain brush: one stroke is one undo entry; undo and redo', async () => {
    await openTerrain();
    await page.waitForSelector('.wm-ctx');
    const b = await canvas();
    await page.mouse.move(b.x + b.width * 0.55, b.y + b.height * 0.55);
    await page.mouse.down();
    for (let i = 0; i <= 12; i++)
      await page.mouse.move(b.x + b.width * (0.55 + i * 0.02), b.y + b.height * 0.55, { steps: 2 });
    await page.mouse.up();
    await page.waitForFunction(
      () => /可撤销 1/.test(document.querySelector('.wm-ctx')?.textContent ?? ''),
      null,
      { timeout: 15000 },
    );
    await page.click(ctl('HIST-UNDO'));
    await page.waitForFunction(
      () => /可撤销 0/.test(document.querySelector('.wm-ctx')?.textContent ?? ''),
      null,
      { timeout: 15000 },
    );
    await page.click(ctl('HIST-REDO'));
    await page.waitForFunction(
      () => /可撤销 1/.test(document.querySelector('.wm-ctx')?.textContent ?? ''),
      null,
      { timeout: 15000 },
    );
  });

  await step('numeric elevation point is applied as one undoable edit', async () => {
    await page.click(ctl('TOOL-PREC'));
    const b = await canvas();
    await page.mouse.click(b.x + b.width * 0.7, b.y + b.height * 0.6);
    await page.waitForSelector(ctl('PREC-POINT-ROW'));
    await page.fill('#wm-ph', '120');
    await page.keyboard.press('Enter');
    await page.click(ctl('PREC-APPLY'));
    await page.waitForFunction(
      () => /数值高程已完成/.test(document.querySelector('.wm-status')?.textContent ?? ''),
      null,
      { timeout: 15000 },
    );
  });

  const draw = async (points) => {
    const b = await canvas();
    for (const [x, y] of points) {
      await page.mouse.click(b.x + b.width * x, b.y + b.height * y);
      await sleep(250);
    }
    await press('Enter');
    await sleep(300);
  };

  await step('river, road and lake are created from drawn drafts', async () => {
    await page.click(ctl('TOOL-WATER'));
    await page.click(ctl('WATER-RIVER'));
    await draw([
      [0.6, 0.2],
      [0.7, 0.4],
      [0.8, 0.35],
      [0.88, 0.6],
    ]);
    await page.click(ctl('WATER-APPLY'));
    await sleep(1200);
    await page.click(ctl('WATER-LAKE'));
    await draw([
      [0.6, 0.7],
      [0.75, 0.7],
      [0.75, 0.85],
      [0.6, 0.85],
    ]);
    await page.click(ctl('WATER-APPLY'));
    await sleep(1200);
    await page.click(ctl('TOOL-ROAD'));
    await page.click(ctl('ROAD-DRAW'));
    await draw([
      [0.55, 0.25],
      [0.65, 0.5],
      [0.75, 0.75],
    ]);
    await page.click(ctl('ROAD-APPLY'));
    await sleep(1200);
    const counts = await objectCounts();
    assert.ok(
      counts.some((t) => /^水系 2/.test(t)),
      `water: ${counts}`,
    );
    assert.ok(
      counts.some((t) => /^道路 1/.test(t)),
      `road: ${counts}`,
    );
  });

  await step('building footprint → mass → floors, and the hierarchy opens', async () => {
    await page.click(ctl('TOOL-BUILD'));
    await page.click(ctl('BLD-RECT'));
    const b = await canvas();
    await page.mouse.move(b.x + b.width * 0.62, b.y + b.height * 0.45);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.52, { steps: 6 });
    await page.mouse.up();
    await sleep(500);
    await page.click(ctl('BLD-GENERATE'));
    await sleep(1500);
    const counts = await objectCounts();
    assert.ok(
      counts.some((t) => /^建筑 [1-9]/.test(t)),
      `building: ${counts}`,
    );
    await page.click(ctl('HIER-TAB'));
    await page.locator(ctl('HIER-NODE')).nth(1).click();
    await page.waitForSelector(ctl('HIER-EXIT'));
    await run.shot('04-interior');
    await page.click(ctl('HIER-EXIT'));
  });

  await step('a placed tree can be selected, renamed in the inspector and duplicated', async () => {
    await page.click(ctl('TOOL-OBJECT'));
    await page.click(ctl('OBJ-TAB'));
    await page.locator(ctl('OBJ-ITEM'), { hasText: '树' }).first().click();
    const b = await canvas();
    await page.mouse.click(b.x + b.width * 0.8, b.y + b.height * 0.88);
    await sleep(1000);
    await page.click(ctl('TOOL-SELECT'));
    await page.mouse.click(b.x + b.width * 0.8, b.y + b.height * 0.88);
    await sleep(800);
    await page.click(ctl('INSP-TAB'));
    await page.fill('#wm-in', '老榕树');
    await page.keyboard.press('Enter');
    await sleep(800);
    assert.match(await status(), /重命名对象已完成/);
    await page.click(ctl('INSP-DUP'));
    await sleep(1000);
    assert.match(await status(), /复制对象已完成/);
  });

  await step('manual Save writes an immutable revision; nothing was saved before', async () => {
    assert.match(await text('.wm-save-state, .wm-status'), /未保存|尚未/);
    await page.click(ctl('SAVE-BTN'));
    await page.waitForFunction(
      () => /已保存/.test(document.querySelector('.wm-status')?.textContent ?? ''),
      null,
      { timeout: 30000 },
    );
    await run.shot('05-saved');
  });

  await step('history lists the saved version and previews it', async () => {
    await page.click(ctl('HIST-OPEN'));
    await page.waitForSelector(ctl('HIST-REV'), { timeout: 15000 });
    await sleep(600);
    assert.match(await page.locator('.dialog').innerText(), /版本 1/);
    await run.shot('06-history');
    await page.click(ctl('HIST-CLOSE'));
  });

  await step('units: display unit change is undoable and does not touch geometry', async () => {
    await page.click(ctl('MENU-MORE'));
    await page.locator('.menu >> text=单位与缩放').click();
    await page.selectOption('#u-u', 'KILOMETER');
    await page.click(ctl('UNIT-CONFIRM'));
    await sleep(900);
    assert.match(await status(), /修改显示单位已完成/);
    await page.click(ctl('HIST-UNDO'));
    await sleep(600);
  });

  await step('GLB export is verified, then delivered to a folder the user picked', async () => {
    const folder = resolve(outBase, 'glb');
    mkdirSync(folder, { recursive: true });
    await page.click(ctl('OUT-OPEN'));
    await page.waitForSelector(ctl('OUT-START'));
    await run.shot('07-export-setup');
    await page.click(ctl('OUT-START'));
    await page.waitForSelector(ctl('OUT-DONE'), { timeout: 60000 });
    await pickFolder(application, folder);
    await page.click(ctl('OUT-DELIVER'));
    await page.waitForFunction(
      () => /已保存到你选择的位置/.test(document.querySelector('.dialog')?.textContent ?? ''),
      null,
      { timeout: 15000 },
    );
    await run.shot('08-export-done');
    const made = readdirSync(folder);
    assert.equal(made.length, 1, 'one new folder inside the chosen one');
    const files = readdirSync(resolve(folder, made[0]));
    assert.ok(files.includes('scene.glb') && files.includes('mapping.json'), files.join(','));
    const glb = readFileSync(resolve(folder, made[0], 'scene.glb'));
    assert.equal(glb.subarray(0, 4).toString('ascii'), 'glTF');
    JSON.parse(readFileSync(resolve(folder, made[0], 'mapping.json'), 'utf8'));
    await page.click(ctl('OUT-DONE'));
  });

  await step('native package export delivers a .wmv2 archive of the saved map', async () => {
    const folder = resolve(outBase, 'package');
    mkdirSync(folder, { recursive: true });
    await page.click(ctl('OUT-OPEN'));
    await page
      .locator(`${ctl('OUT-FORMAT')}`)
      .first()
      .click();
    await page.click(ctl('OUT-START'));
    await page.waitForSelector(ctl('OUT-DELIVER'), { timeout: 60000 });
    await pickFolder(application, folder);
    await page.click(ctl('OUT-DELIVER'));
    await page.waitForFunction(
      () => /已保存到你选择的位置/.test(document.querySelector('.dialog')?.textContent ?? ''),
      null,
      { timeout: 15000 },
    );
    const made = readdirSync(folder);
    const pkg = readFileSync(resolve(folder, made[0], 'map.wmv2'));
    assert.equal(pkg.subarray(0, 2).toString('ascii'), 'PK');
    await page.click(ctl('OUT-DONE'));
  });

  await step('offline scene generation: preview first, then one undoable accept', async () => {
    await page.click(ctl('GEN-OPEN'));
    await page.waitForSelector(ctl('GEN-START'));
    assert.equal(await page.locator(ctl('GEN-SCOPE-NEW')).isDisabled(), true);
    assert.equal(await page.locator(ctl('GEN-LIVE')).isDisabled(), true);
    await run.shot('09-generate');
    await page.click(ctl('GEN-START'));
    await page.waitForSelector(ctl('GEN-ACCEPT'), { timeout: 60000 });
    assert.match(await page.locator('.dialog').innerText(), /离线确定性生成器/);
    await page.click(ctl('GEN-ACCEPT'));
    await sleep(1800);
    assert.match(await status(), /接受生成结果已完成/);
    const counts = await objectCounts();
    assert.ok(
      counts.some((t) => /^植被 [1-9]/.test(t)),
      counts.join(' / '),
    );
    await run.shot('10-generated');
    await page.click(ctl('SAVE-BTN'));
    await page.waitForFunction(
      () => /已保存/.test(document.querySelector('.wm-status')?.textContent ?? ''),
      null,
      { timeout: 30000 },
    );
  });

  await step(
    'save as global template, then add it to the work as an independent copy',
    async () => {
      await page.click(ctl('MENU-MORE'));
      await page.locator('.menu >> text=存为全局模板').click();
      await page.waitForSelector(ctl('ENTRY-LIB-SAVE'));
      await page.click(ctl('ENTRY-LIB-SAVE'));
      await page.waitForFunction(() => !document.querySelector('.dialog'), null, {
        timeout: 30000,
      });
      await page.click(ctl('ENTRY-BACK'));
      await page.waitForSelector(ctl('ENTRY-TAB-LIBRARY'));
      await page.click(ctl('ENTRY-TAB-LIBRARY'));
      await page.waitForSelector(ctl('ENTRY-LIB-ADD'));
      await run.shot('11-library');
      await page.click(ctl('ENTRY-LIB-ADD'));
      await page.locator('.dialog .btn-primary').click();
      await page.waitForSelector('.wm-top', { timeout: 30000 });
      await sleep(1500);
      assert.match(await page.locator('.wm-crumbs').innerText(), /副本/);
    },
  );

  await step(
    'the map library lists both saved maps; opening a card reopens the saved document',
    async () => {
      await page.click(ctl('ENTRY-BACK'));
      await page.waitForSelector('.wm-card');
      // the copy is not saved yet, so the leave dialog may appear: keep nothing of it
      if (await page.locator(ctl('SAVE-DLG-DISCARD')).count()) {
        await page.click(ctl('SAVE-DLG-DISCARD'));
        await page.waitForSelector('.wm-card');
      }
      await run.shot('12-map-library');
      assert.ok((await page.locator('.wm-card').count()) >= 1);
      await page.locator('.wm-card').first().click();
      await page.waitForSelector('.wm-top', { timeout: 30000 });
      await sleep(1500);
    },
  );

  await step(
    'unsaved edits are protected when leaving: cancel stays, 不保存 discards',
    async () => {
      await page.click(ctl('VIEW-2D'));
      await openTerrain();
      const b = await canvas();
      await page.mouse.move(b.x + b.width * 0.55, b.y + b.height * 0.3);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width * 0.75, b.y + b.height * 0.3, { steps: 8 });
      await page.mouse.up();
      await page.waitForFunction(
        () => /有未保存更改/.test(document.querySelector('.wm-status')?.textContent ?? ''),
        null,
        { timeout: 15000 },
      );
      await page.click(ctl('ENTRY-BACK'));
      await page.waitForSelector(ctl('SAVE-DLG-CANCEL'));
      await run.shot('13-leave-dialog');
      await page.click(ctl('SAVE-DLG-CANCEL'));
      await sleep(400);
      assert.equal(await page.locator('.wm-top').count(), 1, 'still in the editor');
      await page.click(ctl('ENTRY-BACK'));
      await page.click(ctl('SAVE-DLG-DISCARD'));
      await page.waitForSelector('.wm-card');
      await page.locator('.wm-card').first().click();
      await page.waitForSelector('.wm-top', { timeout: 30000 });
      await sleep(1200);
      assert.match(await status(), /已保存/);
    },
  );

  await step(
    '数据库 → 场景库 → 作品地图 edits the same map in its own U3 (no intermediate page)',
    async () => {
      await page.click(ctl('VIEW-2D'));
      await openTerrain();
      const b = await canvas();
      await page.mouse.move(b.x + b.width * 0.55, b.y + b.height * 0.8);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width * 0.75, b.y + b.height * 0.8, { steps: 6 });
      await page.mouse.up();
      await page.waitForFunction(
        () => /有未保存更改/.test(document.querySelector('.wm-status')?.textContent ?? ''),
        null,
        { timeout: 15000 },
      );
      const before = await page.locator('.wm-crumbs').innerText();
      await page.click('#u1 a[data-mod="database"]');
      await page.locator('[data-lib="SCENE"]').click();
      await page.locator('[data-od-id="group-project"]').click();
      await page.locator('[data-od-id="fact-world-map"]').click();
      await page.waitForSelector('#view-database .u3 [data-od-id="worldmap-surface"] .wm-top', {
        timeout: 30000,
      });
      assert.equal(await page.locator('#view-worldmap').count(), 0);
      assert.equal(await page.evaluate(() => location.hash), '#database');
      assert.equal(await page.locator('[data-od-id="database-open-worldmap"]').count(), 0);
      assert.equal(await page.locator('#view-portfolio .wm-top').count(), 0, 'one editor DOM only');
      assert.equal(
        await page.locator('.wm-crumbs').innerText(),
        before,
        'same document and session',
      );
      assert.match(await status(), /有未保存更改/, 'the unsaved draft is the same one');
      await run.shot('14-database-map');
      await page.click('#u1 a[data-mod="portfolio"]');
      await page.waitForSelector('#view-portfolio .u3 .wm-top');
      assert.equal(await page.locator('#view-database .wm-top').count(), 0);
      assert.match(await status(), /有未保存更改/);
      await page.click(ctl('SAVE-BTN'));
      await page.waitForFunction(
        () => /已保存/.test(document.querySelector('.wm-status')?.textContent ?? ''),
        null,
        { timeout: 30000 },
      );
    },
  );

  await step(
    'security: the renderer cannot name a path, a project, a grant or an artifact',
    async () => {
      const result = await page.evaluate(async () => {
        const api = window.hairuiboAPI.worldMapV2;
        const attempt = async (fn) => {
          try {
            return { ok: true, value: await fn() };
          } catch (error) {
            return { ok: false, message: String(error).slice(0, 160) };
          }
        };
        const bogus = '66666666-6666-4666-8666-666666666666';
        const ctx = await window.hairuiboAPI.getCurrentProjectContext();
        return {
          keys: Object.keys(api).sort(),
          otherProject: await attempt(() => api.catalogList({ projectId: bogus, workId: bogus })),
          noGrantRequest: await attempt(() => api.request({ kind: 'LIST', sessionEpoch: bogus })),
          noGrantPaging: await attempt(() => api.paging({ kind: 'STATS', sessionEpoch: bogus })),
          noGrantPortability: await attempt(() =>
            api.portability({ kind: 'PUBLISH', sessionEpoch: bogus, files: [] }),
          ),
          pathLikeArtifact: await attempt(() =>
            api.deliver({ projectId: ctx.projectId, artifactId: '..\\..\\secret', label: 'x' }),
          ),
          unknownMap: await attempt(() =>
            api.connect({
              projectId: ctx.projectId,
              worldMapId: bogus,
              documentId: bogus,
              sessionEpoch: bogus,
            }),
          ),
          status: await attempt(() => api.status({ projectId: ctx.projectId })),
        };
      });
      for (const k of [
        'otherProject',
        'noGrantRequest',
        'noGrantPaging',
        'noGrantPortability',
        'pathLikeArtifact',
        'unknownMap',
      ])
        assert.equal(result[k].ok, false, `${k} must be refused`);
      assert.ok(
        !result.keys.some((k) => /path|root|folder|filename/i.test(k)),
        result.keys.join(','),
      );
      assert.doesNotMatch(JSON.stringify(result.status), /[A-Za-z]:\\|\/Users\/|\.sqlite/);
    },
  );

  await step(
    'window close with unsaved work asks first (cancel keeps the app, 不保存 closes it)',
    async () => {
      await page.click(ctl('VIEW-2D'));
      await openTerrain();
      const b = await canvas();
      await page.mouse.move(b.x + b.width * 0.55, b.y + b.height * 0.2);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width * 0.75, b.y + b.height * 0.2, { steps: 6 });
      await page.mouse.up();
      await page.waitForFunction(
        () => /有未保存更改/.test(document.querySelector('.wm-status')?.textContent ?? ''),
        null,
        { timeout: 15000 },
      );
      await sleep(500);
      await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
      await page.waitForSelector(ctl('SAVE-DLG-CANCEL'), { timeout: 10000 });
      await run.shot('15-close-guard');
      await page.click(ctl('SAVE-DLG-CANCEL'));
      await sleep(800);
      assert.equal(
        application.windows().filter((w) => /renderer\/index\.html/.test(w.url())).length,
        1,
        'the window is still open',
      );
      await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
      await page.waitForSelector(ctl('SAVE-DLG-DISCARD'), { timeout: 10000 });
      const closed = new Promise((done) => application.process().once('exit', done));
      await page.click(ctl('SAVE-DLG-DISCARD'));
      await Promise.race([closed, sleep(15000)]);
    },
  );

  const clean = run.finish();
  try {
    monitor.assertClean();
  } catch (error) {
    console.log('runtime errors:', String(error).slice(0, 600));
    run.report.runtimeErrors = String(error).slice(0, 2000);
  }
  await application.close().catch(() => undefined);
  return clean && !run.report.runtimeErrors;
}

// ================================================================== launch 2 · two projects
async function twoProjects() {
  const run = createRun('two-projects');
  const config = readConfig();
  const [first, second] = config.projects;
  const { application, page, monitor } = await launch(config.userData);
  run.attach(page);
  const { step } = run;
  const status = async () =>
    (await page.locator('.wm-status').first().innerText()).replace(/\n+/g, ' | ');
  const canvas = () => page.locator('[data-wm-canvas="2d"]').boundingBox();
  const parent = resolve(outBase, 'lifecycle');
  mkdirSync(parent, { recursive: true });
  const projectName = async () => (await workDescription(page)).replace(/\s+/g, ' ');
  const stroke = async (xFrom, y) => {
    const b = await canvas();
    await page.mouse.move(b.x + b.width * xFrom, b.y + b.height * y);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * (xFrom + 0.15), b.y + b.height * y, { steps: 8 });
    await page.mouse.up();
  };

  await step('start: the app opens a normal workstation with real project names only', async () => {
    await page.evaluate(() => window.localStorage.clear());
    await page.reload();
    await page.waitForSelector('#u1 a[data-mod="portfolio"]');
    const title = await projectName();
    assert.match(title, /我的工作区|第二个工作区/);
    assert.doesNotMatch(await page.locator('.titlebar').innerText(), BANNED);
  });

  await step('open the first project and edit its map', async () => {
    await page.evaluate(
      async ({ id, r }) => {
        await window.hairuiboAPI.closeProject();
        await window.hairuiboAPI.openProject({ projectId: id, projectRoot: r });
      },
      { id: first.id, r: first.root },
    );
    await page.reload();
    await createWorkAndOpenMap(page, '雾港纪事');
    await page.waitForSelector('#view-portfolio .u3 .wm-top', { timeout: 30000 });
    await sleep(1500);
    // merely opening 地图 (an untouched blank map) is not unsaved work: switching project asks nothing
    assert.match(await status(), /尚未保存/);
    // no project selector exists: another registered project is opened through the project IPC (the window reloads)
    await openWork(page, second.id);
    assert.equal(
      await page.locator(ctl('SAVE-DLG-SAVE')).count(),
      0,
      'no save dialog for an untouched map',
    );
    await openWork(page, first.id);
    await sleep(1500);
    await openWorkMap(page, '雾港纪事');
    await page.waitForSelector('#view-portfolio .u3 .wm-top', { timeout: 30000 });
    await sleep(1500);
    await page.click(ctl('VIEW-2D'));
    if (!(await page.locator('.wm-ctx[data-wm-panel="terrain"]').count()))
      await page.click(ctl('TOOL-TERRAIN'));
    await stroke(0.55, 0.5);
    await page.waitForFunction(
      () => /未保存/.test(document.querySelector('.wm-status')?.textContent ?? ''),
      null,
      { timeout: 15000 },
    );
  });

  await step(
    'unsaved map work: 保存 saves it, and another project then opens without the editor',
    async () => {
      // the shell has no project switch of its own any more; unsaved work is protected on window close / quit
      // (first launch, step "window close with unsaved work asks first") and saved here before the session changes
      await page.click(ctl('SAVE-BTN'));
      await page.waitForFunction(
        () => /已保存/.test(document.querySelector('.wm-status')?.textContent ?? ''),
        null,
        { timeout: 30000 },
      );
      await openWork(page, second.id);
      assert.equal(
        await page.locator('.wm-top').count(),
        0,
        'the other project starts without the previous editor',
      );
    },
  );

  await step('switching back finds the saved map', async () => {
    await openWork(page, first.id);
    await sleep(1500);
    await openWorkMap(page, '雾港纪事');
    await page.waitForSelector('#view-portfolio .u3 .wm-top', { timeout: 30000 });
    await sleep(1500);
    assert.match(await status(), /已保存/);
  });

  await step(
    'read-only project: map is visible, every write is disabled and nothing can change',
    async () => {
      await page.evaluate(
        async ({ id }) => {
          await window.hairuiboAPI.openProjectById({ projectId: id, readOnly: true });
        },
        { id: first.id },
      );
      await page.reload();
      await openWorkMap(page, '雾港纪事');
      await page.waitForSelector('#view-portfolio .u3 .wm-top', { timeout: 30000 });
      await sleep(1500);
      assert.match(await page.locator('.wm-banner').innerText(), /只读地图/);
      for (const id of ['TOOL-TERRAIN', 'TOOL-WATER', 'TOOL-BUILD', 'TOOL-OBJECT'])
        assert.equal(await page.locator(ctl(id)).isDisabled(), true, id);
      assert.equal(await page.locator(ctl('SAVE-BTN')).isDisabled(), true);
      assert.equal(await page.locator(ctl('GEN-OPEN')).isDisabled(), true);
      await page.click(ctl('VIEW-2D'));
      await stroke(0.55, 0.5);
      await sleep(500);
      assert.doesNotMatch(await status(), /未保存/);
      await run.shot('21-read-only');
    },
  );

  await step(
    'duplicate, backup and import keep the saved maps (work ids remapped, history carried)',
    async () => {
      await page.evaluate(
        async ({ id, r }) => {
          await window.hairuiboAPI.closeProject();
          await window.hairuiboAPI.openProject({ projectId: id, projectRoot: r });
        },
        { id: first.id, r: first.root },
      );
      const pick = async (purpose, path) => {
        await pickFolder(application, path);
        return (
          await page.evaluate((p) => window.hairuiboAPI.pickProjectPath({ purpose: p }), purpose)
        ).grant;
      };
      const catalog = async (projectId, root) => {
        await page.evaluate(
          async ({ id, r }) => {
            await window.hairuiboAPI.closeProject();
            await window.hairuiboAPI.openProject({ projectId: id, projectRoot: r });
          },
          { id: projectId, r: root },
        );
        const works = await page.evaluate(
          (id) => window.hairuiboAPI.listWorks({ projectId: id }),
          projectId,
        );
        const maps = [];
        for (const w of works.records) {
          const list = await page.evaluate(
            ({ id, wid }) =>
              window.hairuiboAPI.worldMapV2.catalogList({ projectId: id, workId: wid }),
            { id: projectId, wid: w.storyId },
          );
          maps.push(
            ...list.maps.map((m) => ({
              work: w.title,
              name: m.name,
              rev: m.headRevision,
              meta: m.meta,
            })),
          );
        }
        return maps;
      };
      const source = await catalog(first.id, first.root);
      assert.ok(source.length >= 1, 'source has a saved map');
      await page.evaluate(
        async ({ id, r }) => {
          await window.hairuiboAPI.closeProject();
          await window.hairuiboAPI.openProject({ projectId: id, projectRoot: r });
        },
        { id: first.id, r: first.root },
      );
      const dup = await page.evaluate(
        async ({ id, r, grant }) =>
          window.hairuiboAPI.duplicateProject({
            sourceProjectId: id,
            sourceProjectRoot: r,
            newName: '副本工作区',
            targetParent: grant,
          }),
        { id: first.id, r: first.root, grant: await pick('DUPLICATE_PARENT', parent) },
      );
      const copied = await catalog(dup.projectId, dup.projectRoot);
      assert.deepEqual(
        copied.map((m) => `${m.work}|${m.name}|${m.rev}`),
        source.map((m) => `${m.work}|${m.name}|${m.rev}`),
        'duplicate',
      );
      assert.ok(copied[0].meta !== null, 'card facts carried');
      assert.equal(
        existsSync(resolve(dup.projectRoot, 'world-map-v2-pending')),
        false,
        'adopted and cleaned up',
      );

      await page.evaluate(
        async ({ id, r }) => {
          await window.hairuiboAPI.closeProject();
          await window.hairuiboAPI.openProject({ projectId: id, projectRoot: r });
        },
        { id: first.id, r: first.root },
      );
      const backups = resolve(parent, 'backups');
      mkdirSync(backups, { recursive: true });
      const backup = await page.evaluate(
        async ({ id, r, grant }) =>
          window.hairuiboAPI.backupProject({
            projectId: id,
            projectRoot: r,
            outputDir: grant,
            appVersion: '1.0.0',
          }),
        { id: first.id, r: first.root, grant: await pick('BACKUP_DIR', backups) },
      );
      const imported = resolve(parent, 'imported');
      mkdirSync(imported, { recursive: true });
      const imp = await page.evaluate(
        async ({ a, p }) =>
          window.hairuiboAPI.importProject({
            archivePath: a,
            targetParent: p,
            newName: '导入的工作区',
            appVersion: '1.0.0',
          }),
        {
          a: await pick('IMPORT_ARCHIVE', backup.backupPath),
          p: await pick('IMPORT_PARENT', imported),
        },
      );
      const restored = await catalog(imp.projectId, imp.projectRoot);
      assert.deepEqual(
        restored.map((m) => `${m.work}|${m.name}|${m.rev}`),
        source.map((m) => `${m.work}|${m.name}|${m.rev}`),
        'backup → import',
      );
    },
  );

  const clean = run.finish();
  try {
    monitor.assertClean();
  } catch (error) {
    console.log('runtime errors:', String(error).slice(0, 600));
    run.report.runtimeErrors = String(error).slice(0, 2000);
  }
  await application.close().catch(() => undefined);
  return clean && !run.report.runtimeErrors;
}

const a = await firstLaunch();
const b = await twoProjects();
process.exit(a && b ? 0 : 1);
