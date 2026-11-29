import { _electron as electron } from 'playwright-core';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, '.tmp/safety/runtime');
await mkdir(out, { recursive: true });
const results = [];
let app, page, child;
const errors = [];
function terminate() {
  if (child?.exitCode === null) {
    try {
      execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
        stdio: 'ignore',
      });
    } catch {
      /* Process already terminated at the actual fault point. */
    }
  }
}
async function launch(profile, crashAt) {
  app = await electron.launch({
    executablePath: resolve(root, 'apps/desktop/node_modules/electron/dist/electron.exe'),
    args: [resolve(root, '.tmp/full/standalone/main.cjs')],
    env: { ...process.env, WMV2_PROFILE: profile, WMV2_SAFETY_CRASH_AT: crashAt ?? '' },
  });
  child = app.process();
  page = await app.firstWindow();
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.waitForFunction(() => window.worldMapV2?.state().current, null, {
    timeout: 120000,
  });
}
async function current() {
  await page.waitForFunction(
    () =>
      window.worldMapV2Unified?.state().current && !window.worldMapV2Unified.state().session.busy,
    null,
    { timeout: 120000 },
  );
}
/** Exact logical terrain bytes let dense source and sparse owner layout compare equally. */
async function fingerprint(mode) {
  return page.evaluate(async (mode) => {
    const hash = async (bytes) =>
      Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('');
    const normalize = async (value) => {
      if (value instanceof Uint8Array)
        return { bytes: value.byteLength, sha256: await hash(value) };
      if (Array.isArray(value)) return Promise.all(value.map(normalize));
      if (value && typeof value === 'object') {
        const object = {};
        for (const key of Object.keys(value).sort()) object[key] = await normalize(value[key]);
        return object;
      }
      return Object.is(value, -0) ? { float32NegativeZero: true } : value;
    };
    let snapshot, transfer;
    if (mode === 'checkpoint') {
      transfer = await window.worldMapV2InspectPromotionRecovery();
      snapshot = transfer.current;
    } else if (mode === 'source') {
      const session = window.worldMapV2.direct.scene.session;
      const exported = session.exportTransfer(session.state().token);
      if (!exported.ok) throw new Error(exported.error.message);
      transfer = exported.value;
      snapshot = transfer.current;
    } else if (mode === 'saved1') snapshot = await window.worldMapV2Unified.loadSaved(1);
    else if (mode === 'saved2') snapshot = await window.worldMapV2Unified.loadSaved(2);
    else snapshot = await window.worldMapV2Unified.snapshot();
    const bounds = snapshot.terrain.bounds;
    const width = bounds.maxX - bounds.minX + 1;
    const bytes = new Uint8Array(width * (bounds.maxY - bounds.minY + 1) * 5);
    const pages = new Map(snapshot.sparse?.pageIds.map((id, index) => [id, index]));
    let dest = 0;
    for (let y = bounds.minY; y <= bounds.maxY; y++)
      for (let x = bounds.minX; x <= bounds.maxX; x++) {
        const tx = Math.floor(x / 256),
          ty = Math.floor(y / 256);
        const offset = snapshot.sparse
          ? (pages.get(`${tx},${ty}`) * 65536 + (y - ty * 256) * 256 + x - tx * 256) * 5
          : dest;
        bytes.set(snapshot.samples.subarray(offset, offset + 5), dest);
        dest += 5;
      }
    return {
      content: {
        identity: snapshot.terrain.identity,
        coordinates: snapshot.terrain.coordinates,
        bounds,
        terrainHash: await hash(bytes),
        scene: await normalize(snapshot.scene),
      },
      ...(transfer
        ? {
            transferHash: await hash(
              new TextEncoder().encode(JSON.stringify(await normalize(transfer))),
            ),
            sessionId: transfer.sessionId,
            epoch: transfer.sessionEpoch,
            revision: transfer.currentDraftRevision,
            savedRevision: transfer.savedRevision,
            dirty: transfer.dirty,
            undo: transfer.undo.length,
            redo: transfer.redo.length,
          }
        : {}),
    };
  }, mode);
}
try {
  for (const crashAt of ['checkpointReady', 'firstSeedPage', 'seedCommitted']) {
    const profile = randomUUID(),
      checks = [];
    const check = (name, value) => {
      assert.ok(value, name);
      checks.push(name);
      console.log(`PASS ${crashAt}: ${name}`);
    };
    await launch(profile, crashAt);
    await page.evaluate(() => {
      const api = window.worldMapV2;
      if (!api.generate(256, 'final-safety-source').ok) throw new Error('Fixture creation failed');
      if (!api.sceneInitialize().ok) throw new Error('Scene initialization failed');
      for (const [kind, east, north] of [
        ['ROAD', 60, 100],
        ['RIVER', 150, 110],
        ['BUILDING', 125, 125],
        ['TREE', 80, 80],
      ])
        if (!api.sceneCreate(kind, east, north).ok) throw new Error(`Creation failed: ${kind}`);
      const session = api.direct.scene.session,
        snapshot = session.snapshot();
      const object = snapshot.scene.objects.find((o) => o.kind === 'TREE');
      const versionId = crypto.randomUUID();
      object.geometry = { ...object.geometry, type: 'MODEL', assetVersionId: versionId };
      // Genuine valid OBJ with bounded simple geometry and substantial imported comment data.
      const model =
        '# Supported imported OBJ asset\n' +
        '# exact asset safety payload\n'.repeat(30000) +
        'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n';
      snapshot.scene.assets = [
        { versionId, format: 'OBJ', bytes: new TextEncoder().encode(model) },
      ];
      const restored = session.restore(session.state().token, snapshot);
      if (!restored.ok) throw new Error(restored.error.message);
      api.visible(null);
    });
    await page.waitForFunction(() => window.worldMapV2.state().current);
    check(
      'Original immutable saved revision created explicitly',
      await page.evaluate(() => window.worldMapV2.save()),
    );
    await page.evaluate(() => {
      const api = window.worldMapV2;
      api.numeric({ east: 128, north: 128 }, 43.125);
      const session = api.direct.scene.session,
        snapshot = session.snapshot();
      snapshot.scene.objects.find((o) => o.kind === 'ROAD').name = 'Unsaved exact road';
      const restored = session.restore(session.state().token, snapshot);
      if (!restored.ok) throw new Error(restored.error.message);
      api.numeric({ east: 129, north: 128 }, 57);
    });
    // Retain a real redo entry in the checkpoint, in addition to mixed structural undo.
    await page.locator('#undo').click();
    await page.waitForFunction(() => window.worldMapV2.state().current);
    const expected = await fingerprint('source');
    check(
      'Unsaved terrain/scene and saved head captured with undo and redo',
      expected.dirty && expected.savedRevision === 1 && expected.undo > 0 && expected.redo > 0,
    );
    check(
      'Imported exact AssetVersion exceeds former 512 KiB inline limit',
      expected.content.scene.assets[0].bytes.bytes > 512 * 1024,
    );
    await page.screenshot({ path: resolve(out, `${crashAt}-unsaved-source.png`), fullPage: true });
    const exited = new Promise((resolveExit) => child.once('exit', resolveExit));
    const interrupted = page
      .evaluate(() => window.worldMapV2PromoteUnified())
      .catch(() => undefined);
    const code = await Promise.race([
      exited,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`Fault ${crashAt} did not terminate`)), 120000).unref(),
      ),
    ]);
    await interrupted;
    assert.equal(code, 86);
    const fault = JSON.parse(await readFile(resolve(out, profile, 'fault.json'), 'utf8'));
    check(
      'Actual Main process exited after native durable IO before acknowledgment',
      fault.exitCode === 86 && fault.point === crashAt,
    );
    terminate();
    await launch(profile);
    const recovered = await fingerprint('checkpoint');
    assert.deepEqual(recovered, expected);
    check(
      'Restart validates exact complete source checkpoint including saved baseline/history/assets',
      true,
    );
    const resuming = page.evaluate(() => window.worldMapV2ResumeUnified());
    await page.locator('dialog [data-choice="DISCARD"]').click();
    await resuming;
    await current();
    assert.deepEqual((await fingerprint('current')).content, expected.content);
    const state = await page.evaluate(() => window.worldMapV2Unified.state());
    check(
      'Recovery resumes or idempotently adopts identical scene-bearing paged draft',
      state.session.token.sessionId === expected.sessionId &&
        state.session.token.sessionEpoch === expected.epoch,
    );
    check(
      'Checkpointed supported undo and redo survive recovery',
      state.session.undoDepth === expected.undo && state.session.redoDepth === expected.redo,
    );
    check(
      'Recovered draft is unsaved and did not create a MapRevision',
      state.session.savedRevision === 1 && state.session.dirty,
    );
    await page.screenshot({
      path: resolve(out, `${crashAt}-recovered-paged-world.png`),
      fullPage: true,
    });
    check(
      'Explicit Save publishes the complete recovered world',
      (await page.evaluate(() => window.worldMapV2Unified.save())) === 2,
    );
    assert.deepEqual((await fingerprint('saved2')).content, expected.content);
    const historical = await fingerprint('saved1');
    check(
      'Original historical revision remains distinct and available',
      historical.content.terrainHash !== expected.content.terrainHash,
    );
    terminate();
    await launch(profile);
    const reopening = page.evaluate(() => window.worldMapV2ResumeUnified());
    await page.locator('dialog [data-choice="DISCARD"]').click();
    await reopening;
    await current();
    assert.deepEqual((await fingerprint('current')).content, expected.content);
    assert.deepEqual((await fingerprint('saved2')).content, expected.content);
    check('Second process restart reopens exact saved terrain, hierarchy and large assets', true);
    await page.evaluate(() => window.worldMapV2Unified.cleanupTemporary());
    assert.deepEqual((await fingerprint('saved1')).content, historical.content);
    assert.deepEqual((await fingerprint('saved2')).content, expected.content);
    check('Explicit temporary cleanup preserves both immutable saved revisions', true);
    results.push({ crashAt, profile, checks, expected, fault, state });
    terminate();
  }
  assert.deepEqual(errors, []);
  await writeFile(
    resolve(out, 'results.json'),
    JSON.stringify(
      { runtime: 'Actual isolated Electron with native IO', results, errors },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      scenarios: results.length,
      checks: results.reduce((n, r) => n + r.checks.length, 0),
      out,
    }),
  );
} catch (error) {
  await writeFile(
    resolve(out, 'failure.json'),
    JSON.stringify({ error: String(error), results, errors }, null, 2),
  );
  if (page && !page.isClosed())
    await page.screenshot({ path: resolve(out, 'failure.png'), fullPage: true }).catch(() => {});
  throw error;
} finally {
  terminate();
}
