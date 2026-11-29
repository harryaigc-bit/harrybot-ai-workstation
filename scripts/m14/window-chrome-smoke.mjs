// M14 window-chrome runtime smoke: the BUILT app must show only the approved M14 shell at the top of
// the window — no native title bar, no native menu bar, no blank strip — and the shell's own
// minimise / maximise-restore / close buttons must drive the real window.
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/window-chrome-smoke.mjs
import { assertNoWorkspaceUi } from './open-work.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchApp, readRuntimeConfig, root } from './launch-app.mjs';

const config = readRuntimeConfig();
const shots = resolve(root, '.tmp/m14/screenshots');
mkdirSync(shots, { recursive: true });
const report = { run: config.root, startedAt: new Date().toISOString(), steps: [] };
const step = (name, detail = {}) => {
  report.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const { application, page, monitor } = await launchApp(config);
const inMain = (fn, arg) => application.evaluate(fn, arg);
const windowState = () =>
  inMain(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows()[0];
    return {
      workArea: screen.getDisplayMatching(win.getBounds()).workArea,
      maximized: win.isMaximized(),
      minimized: win.isMinimized(),
      visible: win.isVisible(),
      bounds: win.getBounds(),
      content: win.getContentBounds(),
      menuBarVisible: win.isMenuBarVisible(),
    };
  });
const waitFor = async (predicate, what) => {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
};
const maxButtonLabel = () => page.getAttribute('[data-window-max]', 'aria-label');

try {
  step('app-launched');

  // ---- no native chrome: no application menu, no menu bar, no frame (content area == window area)
  const menu = await inMain(({ Menu }) => Menu.getApplicationMenu());
  assert.equal(menu, null, 'the application menu must be removed');
  const initial = await windowState();
  assert.equal(initial.menuBarVisible, false, 'menu bar must not be visible');
  // A native title bar plus menu would add 50+ px; a frameless Windows window only keeps its 1 px
  // resize border.
  const extra = [
    initial.bounds.width - initial.content.width,
    initial.bounds.height - initial.content.height,
  ];
  assert.ok(
    extra.every((value) => value >= 0 && value <= 2),
    `no native frame: extra ${extra}`,
  );
  // The taskbar / Alt+Tab title follows the shell (`<module> · 哈睿波特 AI 工作站`); nothing renders it.
  const title = await inMain(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle());
  assert.ok(title.endsWith('哈睿波特 AI 工作站'), `window title: ${title}`);
  step('no-native-chrome', { bounds: initial.bounds, content: initial.content, extra });

  // ---- the approved shell starts at the very top edge of the window
  const top = await page.evaluate(() => {
    const bar = document.querySelector('.titlebar').getBoundingClientRect();
    const hit = document.elementFromPoint(8, 2);
    return {
      bar: { x: bar.x, y: bar.y, w: bar.width, h: bar.height },
      viewport: [innerWidth, innerHeight],
      outer: [outerWidth, outerHeight],
      hit: hit?.closest('.titlebar') ? 'titlebar' : (hit?.tagName ?? null),
      bodyMargin: getComputedStyle(document.body).margin,
      scrollTop: document.scrollingElement.scrollTop,
      menubar: document.querySelectorAll('[role="menubar"]').length,
      titlebars: document.querySelectorAll('.titlebar, header[role="banner"]').length,
    };
  });
  assert.deepEqual(
    top.bar,
    { x: 0, y: 0, w: top.viewport[0], h: 36 },
    'title bar fills the top edge',
  );
  assert.equal(top.hit, 'titlebar', 'the first pixel row belongs to the shell');
  assert.ok(top.outer[1] - top.viewport[1] <= 2, 'no native chrome height above the page');
  assert.equal(top.scrollTop, 0);
  assert.equal(top.menubar, 0);
  assert.equal(top.titlebars, 1, 'exactly one top bar');
  step('shell-at-top-edge', top);

  // ---- drag region: the bar drags, its controls and the layers drawn over it do not
  const regions = await page.evaluate(() => {
    const region = (selector) => {
      const el = document.querySelector(selector);
      return el ? getComputedStyle(el).getPropertyValue('-webkit-app-region') : null;
    };
    return {
      bar: region('.titlebar'),
      brand: region('.titlebar .brand'),
      controls: region('.titlebar .ctl'),
      project: region('.titlebar .proj'),
      button: region('.titlebar .ctl button'),
    };
  });
  assert.equal(regions.bar, 'drag');
  assert.equal(regions.controls, 'no-drag');
  assert.equal(regions.project, null, 'the title bar carries no work / project control');
  step('drag-regions', regions);

  // ---- the shell's own buttons
  const labels = await page.$$eval('.titlebar .ctl button', (items) =>
    items.map((item) => item.getAttribute('aria-label')),
  );
  assert.deepEqual(labels, ['最小化', '最大化', '关闭']);
  const buttonBoxes = await page.$$eval('.titlebar .ctl button', (items) =>
    items.map((item) => {
      const b = item.getBoundingClientRect();
      return [Math.round(b.width), Math.round(b.height), Math.round(b.right)];
    }),
  );
  assert.deepEqual(
    buttonBoxes.map(([w, h]) => [w, h]),
    [
      [46, 36],
      [46, 36],
      [46, 36],
    ],
  );
  assert.equal(
    buttonBoxes[2][2],
    top.viewport[0],
    'close button sits flush against the right edge',
  );
  const bridge = await page.evaluate(() => ({
    keys: Object.keys(window.hairuiboWindow).sort(),
    leaksIpc: 'ipcRenderer' in window || 'require' in window,
  }));
  assert.deepEqual(bridge.keys, [
    'close',
    'getState',
    'minimize',
    'onStateChanged',
    'toggleMaximize',
  ]);
  assert.equal(bridge.leaksIpc, false);
  await page.screenshot({ path: resolve(shots, 'window-chrome-normal.png') });
  step('shell-buttons', { labels, boxes: buttonBoxes });

  // ---- maximise / restore through the shell button
  assert.equal(await maxButtonLabel(), '最大化');
  await page.click('[data-window-max]');
  await waitFor(async () => (await windowState()).maximized, 'window to maximise');
  await waitFor(async () => (await maxButtonLabel()) === '还原', 'button to show 还原');
  const maximised = await windowState();
  const barMax = await page.evaluate(() => {
    const b = document.querySelector('.titlebar').getBoundingClientRect();
    return { y: b.y, h: b.height, w: Math.round(b.width), viewport: innerWidth };
  });
  // A maximised frameless window must stay inside the display work area (taskbar not covered,
  // 36 px bar not pushed off the top edge).
  const { content, workArea } = maximised;
  assert.ok(
    content.x >= workArea.x &&
      content.y >= workArea.y &&
      content.x + content.width <= workArea.x + workArea.width &&
      content.y + content.height <= workArea.y + workArea.height,
    `maximised content ${JSON.stringify(content)} must lie in work area ${JSON.stringify(workArea)}`,
  );
  assert.equal(barMax.y, 0);
  assert.equal(barMax.h, 36);
  assert.equal(barMax.w, barMax.viewport);
  await page.screenshot({ path: resolve(shots, 'window-chrome-maximized.png') });
  step('maximize-via-button', { bounds: maximised.bounds, content, workArea });

  await page.click('[data-window-max]');
  await waitFor(async () => !(await windowState()).maximized, 'window to restore');
  await waitFor(async () => (await maxButtonLabel()) === '最大化', 'button to show 最大化');
  step('restore-via-button');

  // ---- state changes that did not start from the button (drag to the edge, Win+Up, double-click)
  await inMain(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].maximize());
  await waitFor(
    async () => (await maxButtonLabel()) === '还原',
    'button to follow a native maximise',
  );
  await inMain(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].unmaximize());
  await waitFor(
    async () => (await maxButtonLabel()) === '最大化',
    'button to follow a native restore',
  );
  step('follows-native-state');

  // ---- minimise through the shell button, then bring the window back
  await page.click('[data-window-min]');
  await waitFor(async () => (await windowState()).minimized, 'window to minimise');
  await inMain(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore());
  await waitFor(async () => !(await windowState()).minimized, 'window to restore from minimise');
  step('minimize-via-button');

  // the title bar carries no work / project label (the work is internal identity)
  await assertNoWorkspaceUi(page, assert);
  step('no-workspace-ui');

  const counts = monitor.assertClean();
  report.errors = counts;
  step('runtime-errors', counts);

  // ---- close through the shell button ends the window (and with it the app)
  const closed = new Promise((done) => application.once('close', done));
  await page.click('[data-window-close]');
  await Promise.race([
    closed,
    sleep(10000).then(() => Promise.reject(new Error('app did not close'))),
  ]);
  step('close-via-button');

  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.failure = String(error?.stack ?? error);
  console.error(report.failure);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(
    resolve(root, '.tmp/m14/artifacts/window-chrome-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  await application.close().catch(() => undefined);
  process.exit(process.exitCode ?? 0);
}
