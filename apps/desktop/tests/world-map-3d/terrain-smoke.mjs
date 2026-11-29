// TEST_ONLY: real encoded elevation bytes -> BufferGeometry -> actual WebGL2 drawing.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
export async function runTerrainSmoke({ page, electron, output, record }) {
  const read = async (name) => readFile(new URL(name, import.meta.url));
  const metadata = JSON.parse(await read('./terrain-fixtures/hills-basin.json'));
  const bytes = Array.from(await read('./terrain-fixtures/hills-basin.r16'));
  const reference = JSON.parse(await read('./terrain-fixtures/reference-grids.json'));
  const glb = Array.from(await read('./fixtures/pyramid.glb'));
  const gltf = Array.from(await read('./fixtures/pyramid.gltf'));
  const resourceMap = [
    ['geometry.bin', Array.from(await read('./fixtures/geometry.bin'))],
    ['color.png', Array.from(await read('./fixtures/color.png'))],
  ];
  const diagnostics = () => page.evaluate(() => window.wmR01TestOnly.diagnostics());
  const camera = () => page.evaluate(() => window.wmR01TestOnly.camera());
  const set = () =>
    page.evaluate(
      ([metadata, bytes]) => window.wmR01TestOnly.setTerrainR16(metadata, bytes),
      [metadata, bytes],
    );
  const mount = async () => {
    await page.evaluate(() => window.wmR01TestOnly.mountModel());
    await page.waitForFunction(() => window.wmR01TestOnly.diagnostics()?.state === 'running');
  };
  const focus = () => page.evaluate(() => window.wmR01TestOnly.focusTerrain());
  await mount();
  const status = await set();
  assert.equal(status.state, 'ready');
  assert.equal(status.bounds.vertexCount, 49 * 33);
  assert.equal(status.bounds.triangleCount, 48 * 32 * 2);
  assert.ok(status.bounds.minElevation < 0 && status.bounds.maxElevation > 5);
  assert.ok(status.bounds.size[1] > 8);
  assert.ok(
    Math.abs(status.bounds.size[0] - 24) < 1e-5 && Math.abs(status.bounds.size[2] - 19.2) < 1e-5,
  );
  await focus();
  await page.waitForFunction(() => window.wmR01TestOnly.diagnostics().resources.geometries === 1);
  const focused = await camera();
  focused.target.forEach((v, i) => assert.ok(Math.abs(v - status.bounds.center[i]) < 1e-8));
  const screenshot = path.join(output, 'terrain-elevation.png');
  await page.screenshot({ path: screenshot });
  const pixels = await electron.evaluate(({ nativeImage }, filename) => {
    const image = nativeImage.createFromPath(filename),
      buffer = image.toBitmap();
    let green = 0;
    const shades = new Set();
    for (let i = 0; i < buffer.length; i += 4) {
      const [b, g, r] = buffer.subarray(i, i + 3);
      if (g > 60 && g > r * 1.12 && g > b * 1.08) {
        green++;
        shades.add(g);
      }
    }
    return { green, shades: shades.size };
  }, screenshot);
  assert.ok(pixels.green > 5000 && pixels.shades > 20, JSON.stringify(pixels));
  record('R02B1 R16 terrain real draw, elevation bounds, lighting and focus', {
    status,
    focused,
    pixels,
  });
  const cameraDistance = Math.hypot(...focused.position.map((v, i) => v - focused.target[i]));
  await page.evaluate(
    ([bounds, distance]) => {
      const direction = [0.3, 0.92, 0.25],
        length = Math.hypot(...direction);
      window.wmR01TestOnly.restoreCamera({
        position: bounds.center.map((v, i) => v + (direction[i] / length) * distance),
        target: bounds.center,
      });
    },
    [status.bounds, cameraDistance],
  );
  await page.screenshot({ path: path.join(output, 'terrain-overview.png') });
  await focus();
  const rect = await page.locator('canvas').boundingBox();
  assert.ok(rect);
  const x = rect.x + rect.width * 0.55,
    y = rect.y + rect.height * 0.55;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 85, y + 35, { steps: 8 });
  await page.mouse.up();
  const orbit = await camera();
  assert.notDeepEqual(orbit.position, focused.position);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(x + 35, y + 10, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  const pan = await camera();
  assert.notDeepEqual(pan.target, orbit.target);
  const distance = (c) => Math.hypot(...c.position.map((v, i) => v - c.target[i]));
  await page.mouse.wheel(0, -240);
  await page.waitForFunction((before) => {
    const c = window.wmR01TestOnly.camera();
    return Math.hypot(...c.position.map((v, i) => v - c.target[i])) < before;
  }, distance(pan));
  await focus();
  record('R02B1 terrain Orbit Pan Zoom and independent focus', {
    orbit,
    pan,
    focus: await camera(),
  });
  for (const [format, data, map] of [
    ['glb', glb, []],
    ['gltf', gltf, resourceMap],
  ]) {
    const model = await page.evaluate(
      ([data, map]) => window.wmR01TestOnly.loadModel(data, map),
      [data, map],
    );
    assert.equal(model.state, 'ready');
    await page.waitForFunction(
      () =>
        window.wmR01TestOnly.diagnostics().resources.geometries === 2 &&
        window.wmR01TestOnly.diagnostics().resources.textures === 1,
    );
    await focus();
    const coexistScreenshot = path.join(output, `terrain-with-${format}.png`);
    await page.screenshot({ path: coexistScreenshot });
    const visible = await electron.evaluate(({ nativeImage }, filename) => {
      const b = nativeImage.createFromPath(filename).toBitmap();
      let orange = 0,
        green = 0;
      for (let i = 0; i < b.length; i += 4) {
        if (b[i + 2] > 140 && b[i + 2] > b[i] * 1.8 && b[i + 1] > 60) orange++;
        if (b[i + 1] > 60 && b[i + 1] > b[i + 2] * 1.12 && b[i + 1] > b[i] * 1.08) green++;
      }
      return { orange, green };
    }, coexistScreenshot);
    assert.ok(visible.orange > 100 && visible.green > 5000, JSON.stringify(visible));
    const coexist = await page.evaluate(() => ({
      terrain: window.wmR01TestOnly.terrain(),
      model: window.wmR01TestOnly.model(),
      canvasCount: document.querySelectorAll('canvas').length,
    }));
    assert.equal(coexist.terrain.state, 'ready');
    assert.equal(coexist.model.state, 'ready');
    assert.equal(coexist.canvasCount, 1);
    await page.evaluate(() => window.wmR01TestOnly.focusModel());
    const modelCamera = await camera();
    modelCamera.target.forEach((v, i) => assert.ok(Math.abs(v - model.bounds.center[i]) < 1e-8));
    await focus();
    record(`R02B1 terrain and actual ${format} coexist in one Scene`, {
      coexist,
      modelCamera,
      visible,
    });
  }
  const before = await page.evaluate(() => window.wmR01TestOnly.terrain());
  const failed = await page.evaluate(() =>
    window.wmR01TestOnly.setTerrain({
      width: 2,
      height: 2,
      samples: [0, NaN, 0, 0],
      spacingX: 1,
      spacingZ: 1,
      origin: [0, 0, 0],
      unit: 'local-display-unit',
    }),
  );
  assert.equal(failed.state, 'failed');
  assert.deepEqual(failed.bounds, before.bounds);
  assert.equal((await diagnostics()).state, 'running');
  const truncated = await page.evaluate(
    ([metadata, bytes]) => {
      try {
        window.wmR01TestOnly.setTerrainR16(metadata, bytes.slice(1));
        return 'accepted';
      } catch (error) {
        return String(error);
      }
    },
    [metadata, bytes],
  );
  assert.match(truncated, /TERRAIN_BYTES/);
  record('R02B1 bad grid and truncated R16 safely retain previous terrain', { failed, truncated });
  const memories = [];
  for (let i = 0; i < 5; i++) {
    const replacement =
      i % 2
        ? await set()
        : await page.evaluate(
            (grid) => window.wmR01TestOnly.setTerrain({ ...grid, unit: 'local-display-unit' }),
            reference.rectangular,
          );
    assert.equal(replacement.state, 'ready');
    await page.waitForFunction(() => window.wmR01TestOnly.diagnostics().resources.geometries === 2);
    memories.push((await diagnostics()).resources);
    await page.evaluate(() => window.wmR01TestOnly.unloadTerrain());
    await page.waitForFunction(() => window.wmR01TestOnly.diagnostics().resources.geometries === 1);
    assert.equal((await page.evaluate(() => window.wmR01TestOnly.model())).state, 'ready');
  }
  assert.ok(memories.every((m) => m.geometries === 2 && m.textures === 1));
  record('R02B1 replacement unload and model resource isolation', memories);
  await set();
  await focus();
  await page.evaluate(() => window.wmR01TestOnly.lose());
  await page.waitForFunction(() => window.wmR01TestOnly.diagnostics().state === 'context-lost');
  await page.evaluate(() => window.wmR01TestOnly.restore());
  await page.waitForFunction(
    () =>
      window.wmR01TestOnly.diagnostics().state === 'running' &&
      window.wmR01TestOnly.diagnostics().resources.geometries === 2,
  );
  await page.screenshot({ path: path.join(output, 'terrain-context-restored.png') });
  record('R02B1 terrain and model survive real context restore', await diagnostics());
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => window.wmR01TestOnly.unmount());
    assert.equal(await page.locator('canvas').count(), 0);
    await mount();
    assert.equal((await set()).state, 'ready');
    await page.waitForFunction(() => window.wmR01TestOnly.diagnostics().resources.geometries === 1);
  }
  await page.evaluate(() => window.wmR01TestOnly.unmount());
  const retired = await page.evaluate(() => window.wmR01TestOnly.retired());
  assert.ok(
    retired.every(
      (r) =>
        r.state === 'destroyed' &&
        !r.pendingFrame &&
        r.resources.geometries === 0 &&
        r.resources.textures === 0,
    ),
  );
  await page.waitForTimeout(100);
  assert.deepEqual(await page.evaluate(() => window.wmR01TestOnly.retired()), retired);
  record('R02B1 repeated React terrain Mount Unmount disposal', { retiredCount: retired.length });
}
