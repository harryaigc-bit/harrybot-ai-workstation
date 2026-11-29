import { _electron as electron } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
const root = resolve(import.meta.dirname, '..'),
  out = resolve(root, '.tmp/gap/paging-runtime'),
  profile = randomUUID();
await mkdir(out, { recursive: true });
let app, page;
const checks = [],
  errors = [],
  timings = {};
async function launch() {
  app = await electron.launch({
    executablePath: resolve(root, 'apps/desktop/node_modules/electron/dist/electron.exe'),
    args: [resolve(root, '.tmp/full/standalone/main.cjs')],
    env: { ...process.env, WMV2_PROFILE: profile },
  });
  page = await app.firstWindow();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.waitForFunction(() => window.worldMapV2?.state().current);
}
function terminate() {
  if (app?.process().exitCode === null)
    try {
      execFileSync('taskkill', ['/pid', String(app.process().pid), '/t', '/f'], {
        stdio: 'ignore',
      });
    } catch {}
}
async function current() {
  await page.waitForFunction(() => window.worldMapV2Paged?.state().current, null, {
    timeout: 120000,
  });
}
const check = (name, condition) => {
  assert.ok(condition, name);
  checks.push(name);
};
try {
  await launch();
  const began = performance.now();
  await page.click('#paged-project');
  if (await page.locator('dialog [data-choice="DISCARD"]').isVisible())
    await page.locator('dialog [data-choice="DISCARD"]').click();
  await current();
  timings.createAndFirstViewsMs = performance.now() - began;
  let state = await page.evaluate(() => window.worldMapV2Paged.state());
  check(
    'Larger world exceeds earlier dense sample guard',
    state.terrain.sampleCount === 1537 * 1025 && state.terrain.sampleCount > 1048576,
  );
  check(
    '35 backing pages with at most eight resident',
    state.session.backingPages === 35 && state.session.residentPages <= 8,
  );
  const recovery = await page.evaluate(() => ({
    input: window.worldMapV2Paged.input(),
    scope: window.worldMapV2Paged.scope(),
  }));
  const loadStart = performance.now();
  await page.evaluate(() => window.worldMapV2Paged.loadTile('0,0'));
  await current();
  timings.pageAndDerivedTileMs = performance.now() - loadStart;
  await page.fill('#paging-tools [data-id="height"]', '23');
  const beforePointerRevision = (await page.evaluate(() => window.worldMapV2Paged.state())).target
    .draftRevision;
  await page.locator('#two').scrollIntoViewIfNeeded();
  const rect = await page.locator('#two').boundingBox();
  const p = {
    x: rect.x + ((128 + 256) / 1536) * rect.width,
    y: rect.y + ((768 - 128) / 1024) * rect.height,
  };
  await page.mouse.click(p.x, p.y);
  await page.waitForFunction(
    (r) =>
      window.worldMapV2Paged.state().current &&
      window.worldMapV2Paged.state().target.draftRevision > r,
    beforePointerRevision,
    { timeout: 120000 },
  );
  check(
    '2D pointer edits shared paged document',
    (await page.evaluate(() => window.worldMapV2Paged.sample(128, 128))).elevation === 23,
  );
  const epoch = recovery.scope.sessionEpoch;
  check(
    'No manual Save caused by paging/edit',
    (
      await page.evaluate(
        async (epoch) => window.worldMapV2Storage.request({ kind: 'LIST', sessionEpoch: epoch }),
        epoch,
      )
    ).length === 0,
  );
  await page.evaluate(() => window.worldMapV2Paged.release());
  check(
    'Released sample explicitly PENDING',
    (await page.evaluate(() => window.worldMapV2Paged.sample(128, 128))).status === 'PENDING',
  );
  await page.evaluate(() => window.worldMapV2Paged.loadTile('0,0'));
  await current();
  check(
    'Dirty eviction preserves edit exactly',
    (await page.evaluate(() => window.worldMapV2Paged.sample(128, 128))).elevation === 23,
  );
  await page.click('#paging-tools [data-id="undo"]');
  await current();
  check(
    'Undo after page release is exact',
    (await page.evaluate(() => window.worldMapV2Paged.sample(128, 128))).elevation === 12,
  );
  await page.click('#paging-tools [data-id="redo"]');
  await current();
  check(
    'Redo after page release is exact',
    (await page.evaluate(() => window.worldMapV2Paged.sample(128, 128))).elevation === 23,
  );
  const revision = (await page.evaluate(() => window.worldMapV2Paged.state())).target.draftRevision;
  await page.fill('#paging-tools [data-id="height"]', '26');
  await page.locator('#three').scrollIntoViewIfNeeded();
  const hit = await page.evaluate(() => window.worldMapV2Paged.project(130, 130, 12));
  await page.mouse.click(hit.x, hit.y);
  await page.waitForFunction(
    (r) =>
      window.worldMapV2Paged.state().current &&
      window.worldMapV2Paged.state().target.draftRevision > r,
    revision,
    { timeout: 120000 },
  );
  check(
    '3D pointer ray streams authoritative pages before editing',
    (await page.evaluate(() => window.worldMapV2Paged.sample(130, 130))).elevation === 26,
  );
  const saveStart = performance.now();
  assert.equal(await page.evaluate(() => window.worldMapV2Paged.save()), 1);
  timings.saveMs = performance.now() - saveStart;
  await page.evaluate(() => window.worldMapV2Paged.numeric(1280, 768, -7.125));
  await current();
  const before = await page.evaluate(async () => {
    const s = await window.worldMapV2Paged.loadSaved();
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', s.samples)))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return { hash, bytes: s.samples.length };
  });
  await page.evaluate(() => window.worldMapV2Paged.release());
  await page.evaluate(() => window.worldMapV2Paged.loadTile('4,2'));
  await current();
  check(
    'Positive exterior owner survives paging',
    (await page.evaluate(() => window.worldMapV2Paged.sample(1280, 768))).elevation === -7.125,
  );
  await page.evaluate(() => window.worldMapV2Paged.loadTile('-1,-1'));
  await current();
  check(
    'Negative tile owner is exact',
    (await page.evaluate(() => window.worldMapV2Paged.sample(-256, -256))).elevation === 12,
  );
  await page.screenshot({
    path: resolve(out, 'larger-world-paged-two-projections.png'),
    fullPage: true,
  });
  await page.evaluate(() => window.worldMapV2Paged.flush());
  terminate();
  await launch();
  await page.evaluate((r) => {
    void window.worldMapV2OpenPaged(r.input, r.scope.sessionEpoch, true);
  }, recovery);
  if (await page.locator('dialog [data-choice="DISCARD"]').isVisible())
    await page.locator('dialog [data-choice="DISCARD"]').click();
  await current();
  check(
    'Process restart opens exact unsaved disk draft',
    (await page.evaluate(() => window.worldMapV2Paged.state())).terrain.draftRevision > 0,
  );
  await page.evaluate(() => window.worldMapV2Paged.loadTile('4,2'));
  await current();
  check(
    'Restart recovered unsaved exterior edit',
    (await page.evaluate(() => window.worldMapV2Paged.sample(1280, 768))).elevation === -7.125,
  );
  const after = await page.evaluate(async () => {
    const s = await window.worldMapV2Paged.loadSaved();
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', s.samples)))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return { hash, bytes: s.samples.length };
  });
  assert.deepEqual(after, before);
  checks.push('Saved revision bytes unchanged after eviction, unsaved edits and restart');
  const wrong = await page.evaluate(async (epoch) => {
    try {
      await window.worldMapV2Storage.paging({
        kind: 'READ_MANIFEST',
        sessionEpoch: epoch,
        path: 'C:/arbitrary',
      });
      return false;
    } catch {
      return true;
    }
  }, epoch);
  check('Renderer arbitrary filesystem path rejected', wrong);
  check(
    'Wrong session rejected',
    await page.evaluate(async () => {
      try {
        await window.worldMapV2Storage.paging({
          kind: 'READ_MANIFEST',
          sessionEpoch: crypto.randomUUID(),
        });
        return false;
      } catch {
        return true;
      }
    }),
  );
  state = await page.evaluate(() => window.worldMapV2Paged.state());
  check(
    'Two view revisions converge on same identity',
    state.current &&
      state.two.draftRevision === state.three.draftRevision &&
      state.two.documentId === state.three.documentId,
  );
  await page.screenshot({ path: resolve(out, 'recovered-unsaved-draft.png'), fullPage: true });
  check('No renderer exceptions', errors.length === 0);
  await writeFile(
    resolve(out, 'results.json'),
    JSON.stringify(
      {
        profile,
        checks,
        errors,
        timings,
        state,
        savedResource: after,
        recovery,
        limitations: [
          'Single displayed tile, explicit contour range; global unpaged terrain is labelled incomplete',
          'Paging is temporary unsaved recovery, never an implicit MapRevision',
          'Undo stacks are session-local; saved revision history remains in RevisionStore',
        ],
      },
      null,
      2,
    ),
  );
  process.stdout.write(
    JSON.stringify({
      checks: checks.length,
      timings,
      resident: state.session.residentPages,
      backing: state.session.backingPages,
      errors,
    }) + '\n',
  );
} catch (error) {
  await writeFile(
    resolve(out, 'failure.json'),
    JSON.stringify({ error: String(error), checks, errors }, null, 2),
  );
  throw error;
} finally {
  terminate();
}
