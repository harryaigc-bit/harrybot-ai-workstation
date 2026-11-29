// TEST_ONLY fixed allowlist of original fixture files; no production filesystem API.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
export async function runModelSmoke({ page, electron, output, record }) {
  const bytes = async (name) =>
    Array.from(await readFile(new URL(`./fixtures/${name}`, import.meta.url)));
  const glb = await bytes('pyramid.glb'),
    gltf = await bytes('pyramid.gltf');
  const resources = [
    ['geometry.bin', await bytes('geometry.bin')],
    ['color.png', await bytes('color.png')],
  ];
  const load = (data, map = []) =>
    page.evaluate(async ([data, map]) => window.wmR01TestOnly.loadModel(data, map), [data, map]);
  await page.evaluate(() => window.wmR01TestOnly.mountModel());
  await page.waitForFunction(() => window.wmR01TestOnly.diagnostics()?.state === 'running');
  for (const [format, data, map] of [
    ['glb', glb, []],
    ['gltf', gltf, resources],
  ]) {
    const result = await load(data, map);
    assert.equal(result.state, 'ready', JSON.stringify(result));
    result.bounds.size.forEach((n, i) => assert.ok(Math.abs(n - [2, 2, 4][i]) < 1e-9));
    await page.evaluate(() => window.wmR01TestOnly.focusModel());
    const camera = await page.evaluate(() => window.wmR01TestOnly.camera());
    camera.target.forEach((n, i) => assert.ok(Math.abs(n - [3, 3, -2][i]) < 1e-9));
    await page.waitForFunction(() => window.wmR01TestOnly.diagnostics().resources.textures === 1);
    const screenshot = path.join(output, `model-${format}.png`);
    await page.screenshot({ path: screenshot });
    const orange = await electron.evaluate(({ nativeImage }, filename) => {
      const image = nativeImage.createFromPath(filename);
      const bitmap = image.toBitmap();
      let count = 0;
      for (let i = 0; i < bitmap.length; i += 4)
        if (bitmap[i + 2] > 140 && bitmap[i + 2] > bitmap[i] * 1.8 && bitmap[i + 1] > 60) count++;
      return count;
    }, screenshot);
    assert.ok(orange > 500, `Model pixels absent: ${orange}`);
    record(`R02A real ${format} parse, transformed bounds, focus and visible textured mesh`, {
      result,
      camera,
      orange,
    });
  }
  const badJson = Array.from(new TextEncoder().encode('{broken'));
  const unsupported = JSON.parse(new TextDecoder().decode(new Uint8Array(gltf)));
  unsupported.extensionsUsed = ['KHR_draco_mesh_compression'];
  const unsafe = structuredClone(unsupported);
  delete unsafe.extensionsUsed;
  unsafe.buffers[0].uri = 'https://evil.invalid/buffer';
  for (const [name, data, map] of [
    ['corrupt GLB', glb.slice(0, 40), []],
    ['invalid JSON', badJson, []],
    ['missing resource', gltf, []],
    [
      'unsupported extension',
      Array.from(new TextEncoder().encode(JSON.stringify(unsupported))),
      resources,
    ],
    ['unsafe URI', Array.from(new TextEncoder().encode(JSON.stringify(unsafe))), resources],
    ['corrupt texture', gltf, [resources[0], ['color.png', [137, 80, 78, 71, 0, 0, 0, 0]]]],
  ]) {
    const result = await load(data, map);
    assert.equal(result.state, 'failed', name);
    record(`R02A rejects ${name}`, result);
  }
  assert.equal((await load(glb)).state, 'ready');
  record('R02A failure recovery', await page.evaluate(() => window.wmR01TestOnly.model()));
  const cancelled = await page.evaluate(async (data) => {
    const result = window.wmR01TestOnly.loadModel(data);
    window.wmR01TestOnly.cancelModel();
    return result;
  }, glb);
  assert.equal(cancelled.state, 'cancelled');
  record('R02A cancel pending decode', cancelled);
  const race = await page.evaluate(
    async ([glb, gltf, map]) => {
      const old = window.wmR01TestOnly.loadModel(glb);
      const latest = window.wmR01TestOnly.loadModel(gltf, map);
      return Promise.all([old, latest]);
    },
    [glb, gltf, resources],
  );
  assert.equal(race[0].state, 'cancelled');
  assert.equal(race[1].state, 'ready');
  record('R02A latest load wins', race);
  const memories = [];
  for (let i = 0; i < 5; i++) {
    assert.equal((await load(i % 2 ? gltf : glb, i % 2 ? resources : [])).state, 'ready');
    await page.waitForFunction(
      () =>
        window.wmR01TestOnly.diagnostics().resources.geometries === 1 &&
        window.wmR01TestOnly.diagnostics().resources.textures === 1,
    );
    memories.push(await page.evaluate(() => window.wmR01TestOnly.diagnostics().resources));
    await page.evaluate(() => window.wmR01TestOnly.unloadModel());
    await page.waitForFunction(
      () =>
        window.wmR01TestOnly.diagnostics().resources.geometries === 0 &&
        window.wmR01TestOnly.diagnostics().resources.textures === 0,
    );
  }
  record('R02A repeated load/unload GPU counters stable', memories);
  const unmounted = await page.evaluate(async (data) => {
    const pending = window.wmR01TestOnly.loadModel(data);
    window.wmR01TestOnly.unmount();
    return pending;
  }, glb);
  assert.equal(unmounted.state, 'cancelled');
  assert.equal(await page.locator('canvas').count(), 0);
  record('R02A unmount cancels pending load', unmounted);
  await page.evaluate(() => window.wmR01TestOnly.mountModel());
  await page.waitForFunction(() => window.wmR01TestOnly.diagnostics()?.state === 'running');
  const destroyed = await page.evaluate(async (data) => {
    const pending = window.wmR01TestOnly.loadModel(data);
    window.wmR01TestOnly.destroyModel();
    return pending;
  }, glb);
  assert.equal(destroyed.state, 'cancelled');
  assert.equal(await page.locator('canvas').count(), 0);
  record('R02A destroy cancels pending load', destroyed);
}
