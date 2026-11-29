// TEST_ONLY: actual files -> native PNG decode -> calibrated grid -> placed WebGL2 terrain.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { png } from './png-fixtures/generate.mjs';
import { deflateSync } from 'node:zlib';
export async function runPngPlacementSmoke({ page, electron, output, record }) {
  const read = async (name) => readFile(new URL(name, import.meta.url));
  const truth = JSON.parse(await read('./png-fixtures/truth.json'));
  const images = {
    8: Array.from(await read('./png-fixtures/hills-8.png')),
    16: Array.from(await read('./png-fixtures/hills-16.png')),
  };
  const glb = Array.from(await read('./fixtures/pyramid.glb'));
  const config = JSON.parse(await read('./png-fixtures/preview-16.json'));
  const diagnostics = () => page.evaluate(() => window.wmR01TestOnly.diagnostics());
  const mount = async () => {
    await page.evaluate(() => window.wmR01TestOnly.mountModel());
    await page.waitForFunction(() => window.wmR01TestOnly.diagnostics()?.state === 'running');
  };
  const set = async (depth = 16, options = config) =>
    page.evaluate(
      ([bytes, c]) => window.wmR01TestOnly.setPngTerrain(bytes, c.calibration, c.placement),
      [images[depth], options],
    );
  const focus = async () => {
    await page.evaluate(() => window.wmR01TestOnly.focusTerrain());
    const frame = (await diagnostics()).frames;
    await page.waitForFunction((n) => window.wmR01TestOnly.diagnostics().frames > n + 1, frame);
  };
  const checkBounds = (status, options, depth = 16) => {
    assert.equal(status.state, 'ready');
    const {
        calibration: c,
        placement: { placement: p, displayOrigin: o },
      } = options,
      theta = (p.rotationDegrees * Math.PI) / 180;
    const points = truth[`png${depth}`].map((q, i) => {
      const x = Math.fround(c.origin[0] + (i % truth.width) * c.spacingX),
        z = Math.fround(c.origin[2] + Math.floor(i / truth.width) * c.spacingZ),
        y = Math.fround(c.origin[1] + Math.fround(q * c.heightScale + c.heightOffset));
      return [
        p.origin.x - o.east + p.scale * (Math.cos(theta) * x + Math.sin(theta) * z),
        p.origin.elevation - o.elevation + p.scale * y,
        o.north - p.origin.y + p.scale * (-Math.sin(theta) * x + Math.cos(theta) * z),
      ];
    });
    for (let axis = 0; axis < 3; axis++) {
      const values = points.map((p) => p[axis]);
      assert.ok(Math.abs(status.bounds.min[axis] - Math.min(...values)) < 1e-8);
      assert.ok(Math.abs(status.bounds.max[axis] - Math.max(...values)) < 1e-8);
    }
    assert.equal(status.bounds.vertexCount, truth.width * truth.height);
    assert.equal(status.bounds.triangleCount, (truth.width - 1) * (truth.height - 1) * 2);
  };
  const screenshotPixels = async (name) => {
    const filename = path.join(output, name);
    await page.screenshot({ path: filename });
    return electron.evaluate(({ nativeImage }, file) => {
      const bitmap = nativeImage.createFromPath(file).toBitmap();
      let green = 0,
        orange = 0;
      const shades = new Set();
      for (let i = 0; i < bitmap.length; i += 4) {
        const [b, g, r] = bitmap.subarray(i, i + 3);
        if (g > 60 && g > r * 1.12 && g > b * 1.08) {
          green++;
          shades.add(g);
        }
        if (r > b * 2 && r > 140 && g > 60) orange++;
      }
      return { green, orange, shades: shades.size };
    }, filename);
  };
  await mount();
  for (const depth of [8, 16]) {
    const decoded = await page.evaluate(
      (bytes) => window.wmR01TestOnly.decodePng(bytes),
      images[depth],
    );
    assert.deepEqual(decoded.samples, truth[`png${depth}`]);
    assert.equal(decoded.bitDepth, depth);
  }
  record(
    'PNG8/16 every native Electron decoded sample equals file truth, including 16-bit low bytes',
    {
      width: truth.width,
      height: truth.height,
      png16First: truth.png16.slice(0, 9),
      pixelsEach: truth.width * truth.height,
    },
  );
  const config8 = JSON.parse(await read('./png-fixtures/preview-8.json'));
  const status8 = await set(8, config8);
  checkBounds(status8, config8, 8);
  await focus();
  const pixels8 = await screenshotPixels('png8-terrain.png');
  assert.ok(pixels8.green > 3000 && pixels8.shades > 20, JSON.stringify(pixels8));
  record('PNG8 actual terrain drawing with explicit sampling and placement', {
    status: status8,
    pixels: pixels8,
  });
  const placed = await set();
  checkBounds(placed, config);
  await focus();
  const camera = await page.evaluate(() => window.wmR01TestOnly.camera());
  camera.target.forEach((v, i) => assert.ok(Math.abs(v - placed.bounds.center[i]) < 1e-8));
  const pixels = await screenshotPixels('png16-placed-terrain.png');
  assert.ok(pixels.green > 3000 && pixels.shades > 20, JSON.stringify(pixels));
  record('PNG16 actual placed terrain, transformed vertex bounds and camera focus', {
    placed,
    camera,
    pixels,
    config,
  });
  const model = await page.evaluate((bytes) => window.wmR01TestOnly.loadModel(bytes), glb);
  assert.equal(model.state, 'ready');
  const modelStatus = await page.evaluate(() => window.wmR01TestOnly.model());
  assert.deepEqual(modelStatus, { ...model, error: null });
  await focus();
  const both = await screenshotPixels('png16-terrain-glb-coexist.png');
  assert.ok(both.green > 3000 && both.orange > 50, JSON.stringify(both));
  assert.deepEqual((await diagnostics()).resources, { geometries: 2, textures: 1 });
  assert.equal(await page.locator('canvas').count(), 1);
  record('PNG16 terrain and actual GLB coexist in one WebGLRenderer', {
    pixels: both,
    diagnostics: await diagnostics(),
  });
  for (const rotationDegrees of [90, -90, 37.5])
    for (const scale of [0.25, 2]) {
      const options = structuredClone(config);
      Object.assign(options.placement.placement, { rotationDegrees, scale });
      const status = await set(16, options);
      checkBounds(status, options);
      await focus();
      assert.deepEqual(await page.evaluate(() => window.wmR01TestOnly.model()), modelStatus);
    }
  await set();
  await focus();
  assert.deepEqual(await set(), placed);
  record(
    'Placement scale .25/2, rotations +90/-90/37.5, rebasing and repeated replacement have stable bounds',
    { bounds: placed.bounds, resources: (await diagnostics()).resources },
  );
  const errors = [];
  const compressed = deflateSync(new Uint8Array(10)),
    badAdler = Buffer.from(compressed);
  badAdler[badAdler.length - 1] ^= 1;
  for (const bytes of [
    png({ width: 2, height: 2, samples: [0, 1, 2, 3], colorType: 2 }),
    png({ width: 2, height: 2, samples: [0, 1, 2, 3], interlace: 1 }),
    png({ width: 2, height: 2, compressed: Buffer.from([1, 2, 3]) }),
    png({ width: 2, height: 2, compressed: badAdler }),
    png({ width: 2, height: 2, compressed: Buffer.concat([compressed, Buffer.from([0])]) }),
    Buffer.from(images[16]).subarray(0, 60),
  ]) {
    errors.push(
      await page.evaluate(async (bytes) => {
        try {
          await window.wmR01TestOnly.decodePng(bytes);
          return 'unexpected success';
        } catch (error) {
          return String(error);
        }
      }, Array.from(bytes)),
    );
  }
  assert.ok(errors.every((e) => e.includes('PNG_')));
  assert.deepEqual(await page.evaluate(() => window.wmR01TestOnly.terrain()), placed);
  record(
    'Unsupported color/Adam7, corrupt deflate and truncated PNG fail safely and retain terrain',
    errors,
  );
  const rect = await page.locator('canvas').boundingBox();
  await page.mouse.move(rect.x + rect.width * 0.5, rect.y + rect.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * 0.6, rect.y + rect.height * 0.55, { steps: 8 });
  await page.mouse.up();
  const orbit = await page.evaluate(() => window.wmR01TestOnly.camera());
  assert.notDeepEqual(orbit.position, camera.position);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(rect.x + rect.width * 0.55, rect.y + rect.height * 0.5, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  const pan = await page.evaluate(() => window.wmR01TestOnly.camera());
  assert.notDeepEqual(pan.target, orbit.target);
  const distance = (c) => Math.hypot(...c.position.map((v, i) => v - c.target[i]));
  await page.mouse.wheel(0, -200);
  await page.waitForFunction((d) => {
    const c = window.wmR01TestOnly.camera();
    return Math.hypot(...c.position.map((v, i) => v - c.target[i])) < d;
  }, distance(pan));
  await focus();
  record(
    'Placed PNG terrain actual mouse Orbit Pan Zoom and refocus',
    await page.evaluate(() => window.wmR01TestOnly.camera()),
  );
  for (let i = 0; i < 5; i++) {
    await set();
    await focus();
    assert.deepEqual((await diagnostics()).resources, { geometries: 2, textures: 1 });
    await page.evaluate(() => window.wmR01TestOnly.unloadTerrain());
    const n = (await diagnostics()).frames;
    await page.waitForFunction((n) => window.wmR01TestOnly.diagnostics().frames > n, n);
    assert.deepEqual((await diagnostics()).resources, { geometries: 1, textures: 1 });
  }
  await page.evaluate(() => window.wmR01TestOnly.unloadModel());
  assert.deepEqual((await diagnostics()).resources, { geometries: 0, textures: 0 });
  for (let i = 0; i < 3; i++) {
    await mount();
    await set();
    await focus();
    await page.evaluate(() => window.wmR01TestOnly.unmount());
    assert.equal(await page.locator('canvas').count(), 0);
  }
  const retired = await page.evaluate(() => window.wmR01TestOnly.retired());
  assert.ok(
    retired.every(
      (d) =>
        d.state === 'destroyed' &&
        !d.pendingFrame &&
        d.resources.geometries === 0 &&
        d.resources.textures === 0,
    ),
  );
  await page.waitForTimeout(100);
  assert.deepEqual(await page.evaluate(() => window.wmR01TestOnly.retired()), retired);
  record(
    'PNG placed terrain replace/unload and repeated React mount/unmount release resources independently',
    { cycles: 5, remounts: 3, retired },
  );
}
