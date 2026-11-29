import { _electron as electron } from 'playwright-core';
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const root = resolve(import.meta.dirname, '..'),
  out = resolve(root, '.tmp/evidence/phase6'),
  profile = randomUUID(),
  errors = [],
  checks = [];
await mkdir(out, { recursive: true });
let app;
const launch = async () => {
  app = await electron.launch({
    executablePath: resolve(root, 'apps/desktop/node_modules/electron/dist/electron.exe'),
    args: [resolve(root, '.tmp/full/standalone/main.cjs')],
    env: { ...process.env, WMV2_PROFILE: profile },
    timeout: 60000,
  });
  const page = await app.firstWindow();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.waitForFunction(() => window.worldMapV2?.state().current, null, { timeout: 60000 });
  return page;
};
try {
  let page = await launch();
  await page.click('#new-project');
  await page.locator('dialog [data-choice="DISCARD"]').click();
  await page.waitForFunction(() => window.worldMapV2.state().current);
  assert.equal(await page.evaluate(() => window.worldMapV2.save()), true);
  await page.locator('#generation-controls summary').click();
  await page.selectOption('#generation-controls [data-id="mode"]', 'NEW_MAP');
  await page.click('#generation-controls [data-id="generate"]');
  await page.waitForFunction(() => window.worldMapV2.generation.status === 'PREVIEW');
  assert.equal(await page.evaluate(() => window.worldMapV2.state().scene?.objects.length ?? 0), 0);
  await page.screenshot({ path: resolve(out, 'offline-preview-not-applied.png'), fullPage: true });
  await page.click('#generation-controls [data-id="reject"]');
  assert.equal(await page.evaluate(() => window.worldMapV2.generation.status), 'REJECTED');
  await page.click('#generation-controls [data-id="generate"]');
  await page.waitForFunction(() => window.worldMapV2.generation.status === 'PREVIEW');
  const depth = await page.evaluate(() => window.worldMapV2.state().session.undoDepth);
  await page.click('#generation-controls [data-id="accept"]');
  await page.waitForFunction(
    () => window.worldMapV2.state().current && window.worldMapV2.generation.status === 'ACCEPTED',
  );
  const generated = await page.evaluate(() => ({
    scene: window.worldMapV2.state().scene,
    height: window.worldMapV2.sample(0, 0).elevation,
  }));
  const kinds = new Set(generated.scene.objects.map((o) => o.kind));
  for (const kind of [
    'ROAD',
    'RIVER',
    'LAKE',
    'BUILDING',
    'FLOOR',
    'ROOM',
    'FURNITURE',
    'TREE',
    'FENCE',
    'OBSTACLE',
    'MODEL',
  ])
    assert.ok(kinds.has(kind), kind);
  assert.equal(generated.scene.generation[0].provider, 'OFFLINE_DETERMINISTIC');
  assert.equal(await page.evaluate(() => window.worldMapV2.state().session.undoDepth), depth + 1);
  await page.click('#undo');
  await page.waitForFunction(() => window.worldMapV2.state().current);
  assert.equal(await page.evaluate(() => window.worldMapV2.state().scene?.objects.length ?? 0), 0);
  await page.click('#redo');
  await page.waitForFunction(() => window.worldMapV2.state().current);
  assert.deepEqual(await page.evaluate(() => window.worldMapV2.state().scene), generated.scene);
  assert.equal(await page.evaluate(() => window.worldMapV2.save()), true);
  checks.push({
    offlineEditableKinds: [...kinds],
    oneUndo: true,
    rejectNoMutation: true,
    acceptedSaveRevision: 2,
  });
  await page.selectOption('#mode', 'contour');
  await page.screenshot({ path: resolve(out, 'fictional-village-contours.png'), fullPage: true });
  await page.selectOption('#mode', 'hillshade');
  await page.locator('#generation-controls summary').click();
  await page.locator('#semantic-controls summary').click();
  const building = generated.scene.objects.find((o) => o.kind === 'BUILDING');
  await page.selectOption('#semantic-controls [data-id="object"]', building.id);
  await page.click('#semantic-controls [data-id="cutaway"]');
  await page.screenshot({ path: resolve(out, 'fictional-village-cutaway.png'), fullPage: true });
  await page.fill('#semantic-controls [data-id="floor-count"]', '4');
  await page.fill('#semantic-controls [data-id="floor-height"]', '4');
  await page.click('#semantic-controls [data-id="apply-floors"]');
  await page.waitForFunction(
    (id) =>
      window.worldMapV2.state().current &&
      window.worldMapV2.state().scene.objects.filter((o) => o.kind === 'FLOOR' && o.parentId === id)
        .length === 4,
    building.id,
  );
  await page.screenshot({ path: resolve(out, 'floor-count-edited.png'), fullPage: true });
  await page.click('#undo');
  await page.waitForFunction(() => window.worldMapV2.state().current);
  assert.deepEqual(await page.evaluate(() => window.worldMapV2.state().scene), generated.scene);
  const room = generated.scene.objects.find((o) => o.kind === 'ROOM');
  await page.selectOption('#semantic-controls [data-id="object"]', room.id);
  await page.fill('#semantic-controls [data-id="height"]', '3.5');
  await page.click('#semantic-controls [data-id="geometry"]');
  await page.waitForFunction(
    (id) =>
      window.worldMapV2.state().current &&
      window.worldMapV2.state().scene.objects.find((o) => o.id === id).geometry.height === 3.5,
    room.id,
  );
  await page.screenshot({ path: resolve(out, 'room-geometry-edited.png'), fullPage: true });
  await page.click('#undo');
  await page.waitForFunction(() => window.worldMapV2.state().current);
  assert.deepEqual(await page.evaluate(() => window.worldMapV2.state().scene), generated.scene);
  checks.push({ floorCountAndRoomUI: 'PASS', exactUndo: true });
  const vegetation = generated.scene.layers.find((l) => l.category === 'VEGETATION');
  await page.selectOption('#semantic-controls [data-id="layer"]', vegetation.id);
  await page.click('#semantic-controls [data-id="visible"]');
  await page.waitForFunction(() => window.worldMapV2.state().current);
  assert.equal(
    await page.evaluate(
      (id) => window.worldMapV2.state().scene.layers.find((l) => l.id === id).visible,
      vegetation.id,
    ),
    false,
  );
  assert.equal(
    await page.evaluate(() => window.worldMapV2.state().scene.objects.length),
    generated.scene.objects.length,
  );
  await page.screenshot({
    path: resolve(out, 'layer-visibility-with-data-retained.png'),
    fullPage: true,
  });
  await page.click('#undo');
  await page.waitForFunction(() => window.worldMapV2.state().current);
  const road = generated.scene.objects.find((o) => o.kind === 'ROAD');
  await page.selectOption('#semantic-controls [data-id="object"]', road.id);
  await page.selectOption('#semantic-controls [data-id="road-template"]', 'STREET');
  await page.click('#semantic-controls [data-id="apply-road-template"]');
  await page.waitForFunction(
    (id) =>
      window.worldMapV2.state().current &&
      window.worldMapV2.state().scene.objects.find((o) => o.id === id).geometry.width === 6,
    road.id,
  );
  await page.click('#undo');
  await page.waitForFunction(() => window.worldMapV2.state().current);
  assert.deepEqual(await page.evaluate(() => window.worldMapV2.state().scene), generated.scene);
  checks.push({
    layerVisibilityPreservesData: true,
    physicalRoadTemplateUI: 'PASS',
    exactUndo: true,
  });
  await page.evaluate(() => window.worldMapV2.numeric({ east: 0, north: 0 }, 99));
  await page.waitForFunction(() => window.worldMapV2.state().current);
  await page.locator('#persistence-controls > details > summary').click();
  const selective = page.locator('#persistence-controls details details');
  await selective.locator('summary').click();
  await selective.locator('[data-id="revision"]').fill('2');
  await selective
    .locator('[data-id="selection"]')
    .fill(
      JSON.stringify({ kind: 'TERRAIN_REGION', region: { minX: 0, minY: 0, maxX: 0, maxY: 0 } }),
    );
  await selective.locator('[data-id="preview"]').click();
  await selective.locator('[data-id="status"]').filter({ hasText: 'Preview only' }).waitFor();
  assert.equal(await page.evaluate(() => window.worldMapV2.sample(0, 0).elevation), 99);
  await selective.locator('[data-id="accept"]').click();
  await page.waitForFunction(
    (h) => window.worldMapV2.state().current && window.worldMapV2.sample(0, 0).elevation === h,
    generated.height,
  );
  assert.deepEqual(await page.evaluate(() => window.worldMapV2.state().scene), generated.scene);
  assert.equal(await page.evaluate(() => window.worldMapV2.save()), true);
  checks.push({ savedSelectiveHistory: 'PASS', unselectedScenePreserved: true });
  const scope = await page.evaluate(() => window.worldMapV2.state().session.token);
  await page.locator('#generation-controls summary').click();
  await page.click('#generation-controls [data-id="live"]');
  await page.waitForFunction(() => window.worldMapV2.generation.error?.includes('NOT_CONFIGURED'));
  await page.selectOption('#generation-controls [data-id="mode"]', 'ADD');
  await page.click('#generation-controls [data-id="generate"]');
  await page.click('#generation-controls [data-id="cancel"]');
  await page.waitForFunction(() => window.worldMapV2.generation.status === 'CANCELLED');
  assert.deepEqual(await page.evaluate(() => window.worldMapV2.state().scene), generated.scene);
  const exit = new Promise((r) => app.process().once('exit', r));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await exit;
  page = await launch();
  const restored = await page.evaluate(async (token) => {
    await window.worldMapV2Storage.connect(token);
    const snapshot = await window.worldMapV2Storage.request({
      kind: 'LOAD',
      sessionEpoch: token.sessionEpoch,
    });
    const history = await window.worldMapV2Storage.request({
      kind: 'LIST',
      sessionEpoch: token.sessionEpoch,
    });
    window.worldMapV2.openSavedSnapshot(snapshot, history.at(-1).revision);
    return history.length;
  }, scope);
  assert.equal(restored, 3);
  await page.waitForFunction(() => window.worldMapV2.state().current);
  assert.deepEqual(await page.evaluate(() => window.worldMapV2.state().scene), generated.scene);
  checks.push({
    realProcessRestart: 'PASS',
    retainedHistory: 3,
    generationProvenancePreserved: true,
    cancelledWorkerNoMutation: true,
    live: 'NOT_CONFIGURED',
  });
  const roundtrip = await page.evaluate(async () => {
    const host = window.worldMapV2Storage,
      t = window.worldMapV2.state().session.token;
    await host.connect(t);
    const bytes = await host.portability({
      kind: 'PACKAGE_EXPORT',
      currentOnly: false,
      sessionEpoch: t.sessionEpoch,
    });
    const result = await host.portability({
      kind: 'PACKAGE_IMPORT',
      bytes,
      sessionEpoch: t.sessionEpoch,
    });
    return {
      generation: result.snapshot.scene.generation,
      history: result.historyCount,
      identity: result.snapshot.terrain.identity,
    };
  });
  assert.deepEqual(roundtrip.generation, generated.scene.generation);
  assert.equal(roundtrip.history, 3);
  assert.notEqual(roundtrip.identity.projectId, scope.projectId);
  checks.push({ generatedPackageRoundtrip: 'PASS', independentProject: true });
  assert.deepEqual(errors, []);
  await writeFile(
    resolve(out, 'results.json'),
    JSON.stringify(
      {
        profile,
        checks,
        errors,
        objectCount: generated.scene.objects.length,
        runtime: 'Actual Electron33.4.11 isolated SQLite profile; no live provider',
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({ checks: checks.length, objects: generated.scene.objects.length, errors, out }),
  );
} finally {
  if (app?.process().exitCode === null)
    try {
      execFileSync('taskkill', ['/pid', String(app.process().pid), '/t', '/f'], {
        stdio: 'ignore',
      });
    } catch {}
}
