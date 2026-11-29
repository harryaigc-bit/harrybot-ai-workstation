import { _electron as electron } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '..'),
  out = resolve(root, '.tmp/gap/direct-runtime');
const profile = randomUUID(),
  checks = [],
  errors = [],
  screenshots = [];
await mkdir(out, { recursive: true });
let app, page;
const control = (id) => page.locator(`#direct-tools [data-id="${id}"]`);
const state = () => page.evaluate(() => window.worldMapV2.state());
const current = () =>
  page.waitForFunction(() => window.worldMapV2?.state().current, null, { timeout: 120000 });
const scene = async () => (await state()).scene;
const check = (name, condition) => {
  assert.ok(condition, name);
  checks.push(name);
};
const world = async (view, point) => {
  await page.locator(`#${view}`).scrollIntoViewIfNeeded();
  return page.evaluate(
    ({ view, point }) => {
      if (view === 'three') return window.worldMapV2.project(point.east, point.north);
      const rect = document.querySelector('#two').getBoundingClientRect(),
        d = window.worldMapV2.state().terrain,
        c = d.coordinates,
        b = d.bounds;
      return {
        x:
          rect.left +
          1 +
          ((point.east - c.originEast - b.minX * c.spacingEast) /
            ((b.maxX - b.minX) * c.spacingEast)) *
            (rect.width - 2),
        y:
          rect.top +
          1 +
          ((b.maxY * c.spacingNorth - point.north + c.originNorth) /
            ((b.maxY - b.minY) * c.spacingNorth)) *
            (rect.height - 2),
      };
    },
    { view, point },
  );
};
const clickWorld = async (view, point) => {
  const projected = await world(view, point);
  await page.mouse.click(projected.x, projected.y);
};
const drag = async (view, from, to) => {
  const start = await world(view, from);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  const finish = await world(view, to);
  await page.mouse.move(finish.x, finish.y, { steps: 6 });
  await page.mouse.up();
};
const snap = async (name) => {
  const path = resolve(out, `${name}.png`);
  await page.screenshot({ path, fullPage: true });
  screenshots.push(path);
};
const start = async (kind, construction = 'NONE') => {
  await control('tool').selectOption(kind);
  await control('construction').selectOption(construction);
  await control('start').click();
};
const draw = async (kind, view, points, construction = 'NONE') => {
  const before = await state();
  await start(kind, construction);
  const began = await selectedState();
  assert.equal(began.mode, 'CREATE', `Start ${kind}: ${JSON.stringify(began)}`);
  for (const point of points) await clickWorld(view, point);
  check(
    `${view} ${kind} preview does not mutate revision`,
    (await state()).session.undoDepth === before.session.undoDepth,
  );
  if (kind === 'BUILDING') {
    const moved = { ...points[1], east: points[1].east + 1 };
    await drag(view, points[1], moved);
    check(
      'Unconfirmed building handle moves without mutation',
      (await state()).session.undoDepth === before.session.undoDepth &&
        Math.abs((await selectedState()).handles[1].east - moved.east) < 0.2,
    );
    await snap('direct-building-preview-handles');
  }
  await control('finish').click();
  await current();
  const after = await state();
  check(
    `${view} ${kind} commits one command`,
    after.session.undoDepth === before.session.undoDepth + 1,
  );
  const id = await page.evaluate(() => window.worldMapV2.direct.scene.selected);
  return after.scene.objects.find((object) => object.id === id);
};
const choose = async (id) => {
  await control('object').selectOption(id);
  await control('choose').click();
};
const selectedState = () => page.evaluate(() => window.worldMapV2.direct.scene.state());
async function launch() {
  app = await electron.launch({
    executablePath: resolve(root, 'apps/desktop/node_modules/electron/dist/electron.exe'),
    args: [resolve(root, '.tmp/full/standalone/main.cjs')],
    env: { ...process.env, WMV2_PROFILE: profile },
    timeout: 60000,
  });
  page = await app.firstWindow();
  page.on('pageerror', (error) => errors.push(String(error)));
  await current();
}
function terminate() {
  if (app?.process().exitCode === null) {
    try {
      execFileSync('taskkill', ['/pid', String(app.process().pid), '/t', '/f'], {
        stdio: 'ignore',
      });
    } catch (error) {
      if (app.process().exitCode === null) throw error;
    }
  }
}
try {
  await launch();
  await page.selectOption('#fixture', 'flat');
  await page.click('#remount');
  if (await page.locator('dialog').count())
    await page.locator('dialog [data-choice="DISCARD"]').click();
  await current();
  await page.locator('#semantic-controls summary').first().click();
  await page.click('#semantic-controls [data-id="init"]');
  await current();
  await page.locator('#semantic-controls summary').first().click();
  await page.locator('#direct-tools summary').click();
  const road = await draw('ROAD', 'two', [
    { east: -22, north: 20 },
    { east: -12, north: 23 },
    { east: -4, north: 18 },
  ]);
  const beforeDrag = await state();
  await choose(road.id);
  await drag('two', { east: -12, north: 23 }, { east: -10, north: 25 });
  await current();
  check(
    '2D vertex drag is one command',
    (await state()).session.undoDepth === beforeDrag.session.undoDepth + 1,
  );
  check(
    '2D vertex landed at world point',
    Math.abs((await selectedState()).handles[1].north - 25) < 0.2,
  );
  await control('vertex').fill('0');
  await control('insert').click();
  await current();
  check('UI inserts a vertex', (await selectedState()).handles.length === 4);
  await control('vertex').fill('1');
  await control('remove').click();
  await current();
  check('UI removes a vertex', (await selectedState()).handles.length === 3);
  await control('width').fill('5');
  await control('properties').click();
  await current();
  check(
    'UI width is persistent',
    (await scene()).objects.find((object) => object.id === road.id).geometry.width === 5,
  );
  const beforeGrade = (await state()).session.undoDepth;
  await control('construction').selectOption('GRADE');
  await control('construct').click();
  await current();
  check(
    'Existing road grading commits once',
    (await state()).session.undoDepth === beforeGrade + 1 &&
      (await scene()).objects.find((o) => o.id === road.id).anchor === 'FIXED_WORLD',
  );
  await control('construction').selectOption('NONE');
  await control('construct').click();
  await current();
  check(
    'Existing road returns to terrain-following',
    (await scene()).objects.find((o) => o.id === road.id).anchor === 'FOLLOW_TERRAIN',
  );
  const beforeRiver = await scene(),
    sampleBefore = await page.evaluate(() => window.worldMapV2.sample(10, 10));
  const river = await draw(
    'RIVER',
    'three',
    [
      { east: 5, north: 10 },
      { east: 12, north: 10 },
      { east: 20, north: 15 },
    ],
    'CARVE',
  );
  check(
    '3D river carve changes terrain',
    (await page.evaluate(() => window.worldMapV2.sample(10, 10))).elevation <
      sampleBefore.elevation,
  );
  await page.click('#undo');
  await current();
  check(
    'Carve undo restores terrain and geometry atomically',
    JSON.stringify(await scene()) === JSON.stringify(beforeRiver) &&
      (await page.evaluate(() => window.worldMapV2.sample(10, 10))).elevation ===
        sampleBefore.elevation,
  );
  await page.click('#redo');
  await current();
  await choose(river.id);
  const riverHandle = (await selectedState()).handles[1],
    before3DDrag = (await state()).session.undoDepth;
  await drag('three', riverHandle, { east: 13, north: 12 });
  await current();
  check('3D vertex drag is one command', (await state()).session.undoDepth === before3DDrag + 1);
  await draw(
    'LAKE',
    'two',
    [
      { east: 12, north: -5 },
      { east: 23, north: -5 },
      { east: 22, north: -15 },
      { east: 13, north: -12 },
    ],
    'CARVE',
  );
  const building = await draw('BUILDING', 'three', [
    { east: -15, north: -12 },
    { east: -3, north: -12 },
    { east: -3, north: -2 },
    { east: -15, north: -2 },
  ]);
  check(
    'Custom building generates two floors and rooms',
    (await scene()).objects.filter((object) => object.parentId === building.id).length === 2,
  );
  await snap('direct-world-with-custom-geometry');
  const floor = (await scene()).objects.find(
    (object) => object.kind === 'FLOOR' && object.parentId === building.id,
  );
  await choose(building.id);
  await control('cutaway').click();
  await choose(floor.id);
  await control('cutaway').click();
  const room = await draw('ROOM', 'two', [
    { east: -13, north: -10 },
    { east: -7, north: -10 },
    { east: -7, north: -5 },
    { east: -13, north: -5 },
  ]);
  check(
    'Room stores local floor coordinates',
    room.parentId === floor.id &&
      Math.abs(room.transform.east - 2) < 0.3 &&
      Math.abs(room.transform.north - 2) < 0.3,
  );
  await choose(room.id);
  const furniture = await draw('FURNITURE', 'two', [{ east: -10, north: -7 }]);
  check('Furniture is parented to the room', furniture.parentId === room.id);
  await choose(furniture.id);
  const beforeFurniture = (await state()).session.undoDepth;
  await drag('two', { east: -10, north: -7 }, { east: -9, north: -7 });
  await current();
  check(
    'Furniture direct move commits once',
    (await state()).session.undoDepth === beforeFurniture + 1,
  );
  await snap('direct-room-floor-cutaway');
  await control('full').click();
  const beforeCancel = await scene();
  await start('ROAD');
  await clickWorld('two', { east: 2, north: 1 });
  await clickWorld('two', { east: 8, north: 1 });
  await page.keyboard.press('Escape');
  check(
    'Escape discards pending path',
    JSON.stringify(await scene()) === JSON.stringify(beforeCancel),
  );
  await start('LAKE');
  for (const point of [
    { east: 0, north: 0 },
    { east: 6, north: 6 },
    { east: 0, north: 6 },
    { east: 6, north: 0 },
  ])
    await clickWorld('two', point);
  await control('finish').click();
  check(
    'Invalid crossing polygon rejected',
    JSON.stringify(await scene()) === JSON.stringify(beforeCancel),
  );
  await control('cancel').click();
  await start('ROAD');
  await clickWorld('two', { east: 1, north: 1 });
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  check('Blur discards preview', (await selectedState()).mode === 'IDLE');
  await control('readonly').check();
  await start('ROAD');
  await clickWorld('two', { east: 1, north: 1 });
  await control('finish').click();
  check(
    'Read-only rejects pointer creation',
    JSON.stringify(await scene()) === JSON.stringify(beforeCancel),
  );
  await control('readonly').uncheck();
  await start('EXPORT_RECT');
  await drag('two', { east: -16, north: -13 }, { east: -14, north: -11 });
  const rectangle = await page.evaluate(() => window.worldMapV2.direct.selection.state());
  check(
    'Rectangle includes whole building dependency tree',
    rectangle.retainedBuildingIds.includes(building.id) &&
      rectangle.includedObjectIds.includes(furniture.id),
  );
  await snap('direct-export-rectangle-dependencies');
  await start('EXPORT_POLYGON');
  for (const point of [
    { east: -16, north: -13 },
    { east: 0, north: -13 },
    { east: 0, north: 2 },
    { east: -16, north: 2 },
  ])
    await clickWorld('three', point);
  await control('finish').click();
  const exportSelection = await page.evaluate(() => window.worldMapV2.direct.selection.selection());
  check('3D export polygon has world geometry', exportSelection?.length === 4);
  await page.locator('#portability-controls summary').click();
  await page.selectOption('#portability-controls [data-id="format"]', 'OBJ');
  await page.click('#portability-controls [data-id="geometry"]');
  await page.waitForFunction(
    () =>
      document
        .querySelector('#portability-controls [data-id="status"]')
        .textContent.startsWith('Verified geometry publication:'),
    null,
    { timeout: 120000 },
  );
  const exportStatus = await page.locator('#portability-controls [data-id="status"]').textContent();
  checks.push('Pointer-selected OBJ export published successfully');
  await page.locator('#portability-controls summary').click();
  await page.locator('#persistence-controls summary').first().click();
  await page.click('#persistence-controls > details > [data-id="save"]');
  await page.waitForFunction(
    () =>
      document
        .querySelector('#persistence-controls > details > [data-id="status"]')
        .textContent.startsWith('Saved immutable revision'),
    null,
    { timeout: 120000 },
  );
  const savedScene = await scene();
  await snap('direct-saved-scene');
  terminate();
  await launch();
  await page.locator('#persistence-controls summary').first().click();
  await page.click('#persistence-controls > details > [data-id="open"]');
  await page.locator('dialog [data-choice="DISCARD"]').click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('#persistence-controls > details > [data-id="status"]')
        .textContent.startsWith('Opened saved revision'),
    null,
    { timeout: 120000 },
  );
  await current();
  check(
    'Actual process restart reloads all custom geometry and local interiors',
    JSON.stringify(await scene()) === JSON.stringify(savedScene),
  );
  check('No renderer exceptions', errors.length === 0);
  await snap('direct-restarted-open');
  await writeFile(
    resolve(out, 'results.json'),
    JSON.stringify(
      {
        profile,
        checks,
        screenshots,
        errors,
        objectCount: savedScene.objects.length,
        exportSelection,
        exportStatus,
        limitations: [
          'Engineering harness only; no production/OpenDesign UI approval',
          'Pointer scenarios run on one actual Electron host and machine',
          'Blur event dispatched; OS-level application focus not automated',
        ],
      },
      null,
      2,
    ),
  );
  process.stdout.write(
    JSON.stringify({
      checks: checks.length,
      screenshots: screenshots.length,
      objects: savedScene.objects.length,
      errors,
    }) + '\n',
  );
} catch (error) {
  const directState = page && !page.isClosed() ? await selectedState() : null;
  await writeFile(
    resolve(out, 'failure.json'),
    JSON.stringify({ error: String(error), checks, errors, directState }, null, 2),
  );
  if (page && !page.isClosed()) await snap('failure');
  throw error;
} finally {
  terminate();
}
