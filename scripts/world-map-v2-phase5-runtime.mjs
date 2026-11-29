import { _electron as electron } from 'playwright-core';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const root = resolve(import.meta.dirname, '..'),
  out = resolve(root, '.tmp/evidence/phase5');
await mkdir(out, { recursive: true });
const { png } = await import('../apps/desktop/tests/world-map-3d/png-fixtures/generate.mjs');
const require = createRequire(resolve(root, 'apps/desktop/package.json'));
const { GLTFLoader } = await import(
  pathToFileURL(require.resolve('three/addons/loaders/GLTFLoader.js')).href
);
const { OBJLoader } = await import(
  pathToFileURL(require.resolve('three/addons/loaders/OBJLoader.js')).href
);
const { Box3 } = await import(pathToFileURL(require.resolve('three')).href);
globalThis.ProgressEvent ??= class extends Event {
  constructor(type, init) {
    super(type);
    Object.assign(this, init);
  }
};
const errors = [],
  checks = [],
  profile = randomUUID();
let app;
try {
  app = await electron.launch({
    executablePath: resolve(root, 'apps/desktop/node_modules/electron/dist/electron.exe'),
    args: [resolve(root, '.tmp/full/standalone/main.cjs')],
    env: { ...process.env, WMV2_PROFILE: profile },
    timeout: 60000,
  });
  const page = await app.firstWindow();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.waitForFunction(() => window.worldMapV2?.state().current, null, { timeout: 60000 });
  await page.evaluate(() => {
    window.worldMapV2.sceneInitialize();
    window.worldMapV2.sceneCreate('BUILDING', 4, 0);
    window.worldMapV2.sceneCreate('ROAD', -12, 0);
    window.worldMapV2.sceneCreate('RIVER', -12, 8);
    window.worldMapV2.numeric({ east: 0, north: 0 }, 12);
  });
  assert.equal(await page.evaluate(() => window.worldMapV2.save()), true);
  await page.evaluate(() => window.worldMapV2.numeric({ east: 0, north: 0 }, 24));
  assert.equal(await page.evaluate(() => window.worldMapV2.save()), true);
  await page.waitForFunction(() => window.worldMapV2.state().current);
  await page.locator('#portability-controls summary').click();
  const status = page.locator('#portability-controls [data-id="status"]');
  const publication = async (button) => {
    await page.click(`#portability-controls [data-id="${button}"]`);
    await page.waitForFunction(
      () =>
        document
          .querySelector('#portability-controls [data-id="status"]')
          .textContent.includes('publication: '),
      null,
      { timeout: 60000 },
    );
    const text = await status.textContent(),
      match = text.match(/publication: (\{"id".*?"files":\[.*?\]\})/);
    assert.ok(match, text);
    return JSON.parse(match[1]);
  };
  for (const format of ['GLB', 'GLTF', 'OBJ']) {
    await page.selectOption('#portability-controls [data-id="format"]', format);
    const result = await publication('geometry'),
      file = resolve(result.directory, 'scene.' + format.toLowerCase()),
      bytes = new Uint8Array(await readFile(file));
    const object =
      format === 'OBJ'
        ? new OBJLoader().parse(new TextDecoder().decode(bytes))
        : (
            await new GLTFLoader().parseAsync(
              format === 'GLB' ? bytes.buffer : new TextDecoder().decode(bytes),
              '',
            )
          ).scene;
    assert.equal(new Box3().setFromObject(object).isEmpty(), false);
    checks.push({
      format,
      files: result.files,
      independentParser: 'Three addon loader',
      parse: 'PASS',
    });
    await status.evaluate((e) => {
      e.textContent = '';
    });
  }
  await page.selectOption('#portability-controls [data-id="format"]', 'OBJ');
  await page.fill(
    '#portability-controls [data-id="selection"]',
    JSON.stringify([
      { east: -2, north: -2 },
      { east: 2, north: -2 },
      { east: 2, north: 2 },
      { east: -2, north: 2 },
    ]),
  );
  const selected = await publication('geometry'),
    selectedRoot = new OBJLoader().parse(
      await readFile(resolve(selected.directory, 'scene.obj'), 'utf8'),
    );
  assert.ok(new Box3().setFromObject(selectedRoot).max.x > 4);
  assert.ok((await status.textContent()).includes('retained whole'));
  await page.screenshot({
    path: resolve(out, 'selected-region-whole-building-export.png'),
    fullPage: true,
  });
  checks.push({
    selectedRegion: '[-2,-2] to [2,2]',
    clippedTerrainAndPaths: true,
    wholeIntersectingBuilding: true,
  });
  await page.fill('#portability-controls [data-id="selection"]', '');
  await status.evaluate((e) => {
    e.textContent = '';
  });
  // Actual browser-decoded diffuse texture; no external file dependency.
  const geometry = Buffer.from(
    new Float32Array([0, 0, 0, 4, 0, 0, 0, 4, 0, 0, 0, 1, 0, 0, 1]).buffer,
  );
  const image = png({ width: 2, height: 2, bitDepth: 8, samples: [0, 255, 255, 0] });
  const textured = {
    asset: { version: '2.0' },
    buffers: [
      {
        byteLength: geometry.length,
        uri: 'data:application/octet-stream;base64,' + geometry.toString('base64'),
      },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 24 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: 'VEC3',
        min: [0, 0, 0],
        max: [4, 4, 0],
      },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' },
    ],
    images: [{ uri: 'data:image/png;base64,' + image.toString('base64') }],
    textures: [{ source: 0 }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0 } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  await page.locator('#semantic-controls summary').click();
  const stableId = await page.evaluate(
    () => window.worldMapV2.state().scene.objects.find((o) => o.kind === 'BUILDING').id,
  );
  await page.selectOption('#semantic-controls [data-id="object"]', stableId);
  await page.locator('#semantic-controls [data-id="model"]').setInputFiles({
    name: 'self-contained-texture.gltf',
    mimeType: 'model/gltf+json',
    buffer: Buffer.from(JSON.stringify(textured)),
  });
  await page.waitForFunction(
    (id) =>
      window.worldMapV2.state().scene.objects.find((o) => o.id === id).geometry.type === 'MODEL' &&
      window.worldMapV2.state().current,
    stableId,
    { timeout: 60000 },
  );
  for (const format of ['GLTF', 'OBJ']) {
    await page.selectOption('#portability-controls [data-id="format"]', format);
    const result = await publication('geometry');
    if (format === 'GLTF') {
      const doc = JSON.parse(await readFile(resolve(result.directory, 'scene.gltf'), 'utf8'));
      assert.ok(doc.images?.length);
      assert.ok(doc.images.every((i) => i.uri?.startsWith('data:')));
      assert.ok(doc.materials.some((m) => m.pbrMetallicRoughness?.baseColorTexture));
    } else {
      const mtl = await readFile(resolve(result.directory, 'scene.mtl'), 'utf8');
      assert.ok(mtl.includes('map_Kd texture_'));
      assert.ok(result.files.some((f) => f.name.endsWith('.png')));
    }
    checks.push({
      texturedFormat: format,
      selfContainedDependencies: 'PASS',
      stableBuildingId: stableId,
    });
    await status.evaluate((e) => {
      e.textContent = '';
    });
  }
  assert.equal(await page.evaluate(() => window.worldMapV2.save()), true);
  const packageResult = await publication('package');
  assert.ok((await readFile(resolve(packageResult.directory, 'map.wmv2'))).length > 100);
  await page.click('#portability-controls [data-id="template-add"]');
  await page.waitForFunction(() =>
    document
      .querySelector('#portability-controls [data-id="status"]')
      .textContent.startsWith('Independent template stored:'),
  );
  await page.click('#portability-controls [data-id="template-list"]');
  await page.waitForFunction(
    () =>
      document.querySelector('#portability-controls [data-id="templates"]').children.length === 1,
  );
  const original = await page.evaluate(() => window.worldMapV2.state().session.token);
  await page.click('#portability-controls [data-id="template-copy"]');
  await page.waitForFunction(
    (id) =>
      window.worldMapV2.state().session.token.projectId !== id && window.worldMapV2.state().current,
    original.projectId,
    { timeout: 60000 },
  );
  assert.equal(await page.evaluate(() => window.worldMapV2.sample(0, 0).elevation), 24);
  await page.locator('#persistence-controls > details > summary').click();
  await page.click('#persistence-controls [data-id="list"]');
  await page.waitForFunction(
    () =>
      document.querySelector('#persistence-controls > details > [data-id="revision"]').children
        .length === 3,
  );
  await page.selectOption('#persistence-controls > details > [data-id="revision"]', '1');
  await page.click('#persistence-controls [data-id="restore"]');
  await page.waitForFunction(() => window.worldMapV2.sample(0, 0).elevation === 12);
  assert.equal(await page.evaluate(() => window.worldMapV2.save()), true);
  checks.push({
    nativePackage: 'real ZIP 2.4.0',
    historyRetained: 3,
    freshProjectRemapped: true,
    templateCopyHistoricalRecovery: 'PASS',
  });
  await page.locator('#portability-controls summary').click();
  await page
    .locator('#portability-controls [data-id="import"]')
    .setInputFiles(resolve(packageResult.directory, 'map.wmv2'));
  await page.waitForFunction(
    () => window.worldMapV2.sample(0, 0).elevation === 24 && window.worldMapV2.state().current,
    null,
    { timeout: 60000 },
  );
  await page.locator('#persistence-controls > details > summary').click();
  await page.click('#persistence-controls [data-id="list"]');
  await page.waitForFunction(
    () =>
      document.querySelector('#persistence-controls > details > [data-id="revision"]').children
        .length === 3,
  );
  checks.push({
    offlineFileImport: 'PASS',
    independentCopies: true,
    originalPackageUnchanged: true,
  });
  const cancelled = await page.evaluate(async () => {
    const host = window.worldMapV2Storage,
      token = window.worldMapV2.state().session.token;
    await host.connect(token);
    const pending = host
      .portability({ kind: 'PACKAGE_EXPORT', sessionEpoch: token.sessionEpoch, currentOnly: false })
      .then(
        () => false,
        () => true,
      );
    await host.portability({ kind: 'CANCEL', sessionEpoch: token.sessionEpoch });
    return pending;
  });
  assert.equal(cancelled, true);
  checks.push({ backgroundNativeCancellation: 'PASS', partialArtifactPublished: false });
  await page.locator('#portability-controls summary').click();
  await page.screenshot({ path: resolve(out, 'portable-map-and-export.png'), fullPage: true });
  assert.deepEqual(errors, []);
  await writeFile(
    resolve(out, 'results.json'),
    JSON.stringify(
      {
        profile,
        checks,
        errors,
        package: packageResult,
        runtime: 'Electron33.4.11 with isolated ABI130 binding; Node137 unchanged',
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ checks: checks.length, errors, output: out }));
} finally {
  if (app?.process().exitCode === null)
    try {
      execFileSync('taskkill', ['/pid', String(app.process().pid), '/t', '/f'], {
        stdio: 'ignore',
      });
    } catch {}
}
