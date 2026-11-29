// TEST_ONLY context-loss regression (CR-06c-B2). Builds ./context-loss-probe with Vite and runs every
// scenario in a fresh real Electron window with real WebGL2. Nothing is suppressed: every console
// warning/error of the page is counted and must be absent.
//
// Usage: node context-loss-probe.mjs [--cycles 20] [--stress 100] [--record-only] [--only <name-prefix>]
//   --record-only: print/record the numbers without asserting (used to document the pre-hardening engine).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const desktop = join(root, 'apps/desktop');
const args = process.argv.slice(2);
const opt = (name, fallback) =>
  args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback;
const CYCLES = opt('--cycles', 20);
const STRESS = opt('--stress', 100);
const RECORD_ONLY = args.includes('--record-only');
const STRESS_KIND = args.includes('--stress-kind')
  ? args[args.indexOf('--stress-kind') + 1]
  : 'both';
// Back-to-back WEBGL_lose_context cycles (~10/s for 50+ cycles) make Chromium kill the page (render process
// exit 143) with or without the hardening and with flat memory; the same 100 cycles paced at 250 ms pass.
// Cycle scenarios are paced (250 ms; the 100-cycle stress 700 ms). `--pause 0 --stress-pause 0` reproduces
// the Chromium behaviour.
const PAUSE_MS = opt('--pause', 250);
const STRESS_PAUSE_MS = opt('--stress-pause', 700);
const SHOT_EVERY = opt('--shot-every', 10);
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const req = createRequire(join(desktop, 'package.json'));
const { build } = req('vite');
const { _electron } = req('playwright-core');
const out = join(root, '.tmp', 'cr06c-complete', 'b2', RECORD_ONLY ? 'baseline' : 'hardened');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const dist = join(out, 'dist');
await build({
  configFile: false,
  root: join(here, 'context-loss-probe'),
  base: './',
  logLevel: 'warn',
  resolve: {
    alias: [
      { find: /^three$/, replacement: join(desktop, 'node_modules/three/build/three.module.js') },
    ],
  },
  build: {
    outDir: dist,
    emptyOutDir: true,
    rollupOptions: { input: join(here, 'context-loss-probe/index.html') },
  },
});
const userData = join(out, 'user-data');
mkdirSync(userData, { recursive: true });
const mainFile = join(out, 'main.cjs');
writeFileSync(
  mainFile,
  `const { app, BrowserWindow } = require('electron');
app.commandLine.appendSwitch('js-flags', '--expose-gc');
app.commandLine.appendSwitch('enable-precise-memory-info');
app.setPath('userData', ${JSON.stringify(userData)});
app.on('child-process-gone', (_e, d) => require('node:fs').appendFileSync(${JSON.stringify(join(out, 'process-gone.log'))}, 'child ' + JSON.stringify(d) + ' | '));
app.on('render-process-gone', (_e, _wc, d) => require('node:fs').appendFileSync(${JSON.stringify(join(out, 'process-gone.log'))}, 'render ' + JSON.stringify(d) + ' | '));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 900, height: 700, show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  await win.loadFile(${JSON.stringify(join(dist, 'index.html'))});
});
app.on('window-all-closed', () => app.quit());
`,
);
const glb = Array.from(readFileSync(join(here, 'fixtures/pyramid.glb')));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const results = [];
const failures = [];
const check = (scenario, fn) => {
  try {
    fn();
  } catch (error) {
    failures.push(`${scenario}: ${error.message.split('\n')[0]}`);
  }
};

async function scenario(name, run) {
  if (ONLY && !name.startsWith(ONLY)) return null;
  const app = await _electron.launch({ executablePath: req('electron'), args: [mainFile], env });
  await app.firstWindow();
  let page;
  const until = Date.now() + 20000;
  while (!(page = app.windows().find((w) => w.url().startsWith('file:')))) {
    if (Date.now() > until) throw new Error('window missing');
    await new Promise((r) => setTimeout(r, 100));
  }
  const consoleLines = [];
  page.on('console', (m) => consoleLines.push({ type: m.type(), text: m.text() }));
  await page.waitForFunction(() => document.title === 'ready');
  const call = (fn, ...a) => page.evaluate(([fn, a]) => window.probe[fn](...a), [fn, a]);
  const shotFile = (tag) => join(out, `${name}-${tag}.png`);
  const shot = async (tag) => {
    const file = shotFile(tag);
    await page.locator('canvas').first().screenshot({ path: file });
    const sha = createHash('sha256').update(readFileSync(file)).digest('hex');
    const orange = await app.evaluate(({ nativeImage }, f) => {
      const bitmap = nativeImage.createFromPath(f).toBitmap();
      let n = 0;
      for (let i = 0; i < bitmap.length; i += 4)
        if (bitmap[i + 2] > 140 && bitmap[i + 2] > bitmap[i] * 1.8 && bitmap[i + 1] > 60) n++;
      return n;
    }, file);
    return { sha, orange };
  };
  const metrics = () =>
    app.evaluate(({ app: a }) =>
      a.getAppMetrics().map((m) => ({
        type: m.type,
        workingSetMB: Math.round(m.memory.workingSetSize / 1024),
        privateMB: Math.round((m.memory.privateBytes ?? 0) / 1024),
      })),
    );
  const record = { name, cycles: [] };
  try {
    await run({ call, shot, record, metrics });
  } catch (error) {
    record.error = String(error?.stack ?? error);
    failures.push(`${name}: ${String(error).split('\n')[0]}`);
  }
  const bad = consoleLines.filter((c) => c.type === 'warning' || c.type === 'error');
  record.consoleWarnings = bad.length;
  const grouped = {};
  for (const w of bad) grouped[w.text.slice(0, 90)] = (grouped[w.text.slice(0, 90)] || 0) + 1;
  record.consoleWarningKinds = grouped;
  results.push(record);
  console.log(name, 'warnings', bad.length, JSON.stringify(record.final?.staleDeletes ?? ''));
  await app.close().catch(() => {});
  return record;
}

/** One long scenario: n cycles with per-cycle hash / listener / resource / stale-delete checks. */
async function cycles(name, kind, n, { call, shot, record, metrics }, pause = PAUSE_MS) {
  const first = await call('start', kind, kind === 'terrain' ? [] : glb);
  const h0 = await shot('start');
  record.baseline = {
    listeners: first.listeners,
    resources: first.resources,
    hash: h0.sha,
    orange: h0.orange,
  };
  if (kind !== 'terrain')
    assert.ok(h0.orange > 500 || RECORD_ONLY, 'model visible before the loss');
  for (let i = 1; i <= n; i++) {
    const s = await call('cycle');
    if (pause > 0) await new Promise((r) => setTimeout(r, pause));
    const h = i <= 10 || i % SHOT_EVERY === 0 ? await shot(`c${i}`) : null; // every cycle up to 10, then every SHOT_EVERY-th
    const entry = {
      cycle: i,
      stale: s.staleDeletes,
      listeners: s.listeners.total,
      maxListeners: s.listeners.max,
      resources: s.resources,
      heapMB: s.heapMB,
      sameHash: h ? h.sha === h0.sha : null,
      orange: h?.orange ?? null,
    };
    if (i % 10 === 0) entry.processes = await metrics();
    record.cycles.push(entry);
    if (!RECORD_ONLY) {
      check(name, () => {
        assert.equal(s.staleDeletes, 0, `cycle ${i}: stale deletes`);
        assert.equal(
          s.listeners.total,
          first.listeners.total,
          `cycle ${i}: dispose listeners constant`,
        );
        assert.ok(s.listeners.max <= 1, `cycle ${i}: max listeners per object ${s.listeners.max}`);
        assert.deepEqual(s.resources, first.resources, `cycle ${i}: resources constant`);
        assert.equal(s.canvases, 1, `cycle ${i}: one canvas`);
        if (h) assert.equal(h.sha, h0.sha, `cycle ${i}: pixel-identical restoration`);
        if (h && kind !== 'terrain')
          assert.ok(h.orange > 500, `cycle ${i}: textured model visible`);
      });
    }
  }
  record.final = await call('finish');
  if (!RECORD_ONLY) {
    check(name, () => {
      assert.equal(record.final.afterDestroy.staleDeletes, 0, 'stale deletes after destroy');
      assert.equal(record.final.state, 'destroyed');
      assert.equal(record.final.canvases, 0, 'no canvas left');
      // Three's own per-context internals (4 empty textures per epoch, 3 framebuffers in epoch 0) are
      // never deleted by renderer.dispose(); the browser frees them with the context. They exist in the
      // no-loss control too. Everything else (buffers, VAOs, programs, shaders, model textures) must be gone.
      const live = record.final.afterDestroy.liveByEpoch;
      for (const [key, count] of Object.entries(live)) {
        const [epoch, kind] = key.split(':');
        if (kind === 'createTexture')
          assert.equal(count, 4, `epoch ${epoch}: only Three's 4 internal textures`);
        else if (kind === 'createFramebuffer')
          assert.ok(epoch === '0' && count <= 3, `unexpected live framebuffers ${key}=${count}`);
        else assert.fail(`live GL object left after destroy: ${key}=${count}`);
      }
      assert.equal(record.final.afterDestroy.listeners.total, 0, 'no dispose listener left');
    });
  }
}

await scenario('control-no-loss', async (ctx) => {
  await ctx.call('start', 'terrain', []);
  ctx.record.final = await ctx.call('finish');
  if (!RECORD_ONLY)
    check('control-no-loss', () => {
      assert.equal(ctx.record.final.afterDestroy.staleDeletes, 0);
      assert.equal(ctx.record.final.canvases, 0);
    });
});
await scenario('terrain', (ctx) => cycles('terrain', 'terrain', CYCLES, ctx));
await scenario('model-glb', (ctx) => cycles('model-glb', 'model', CYCLES, ctx));
await scenario('terrain-and-model', (ctx) => cycles('terrain-and-model', 'both', CYCLES, ctx));
await scenario('replace-after-restore', async (ctx) => {
  await ctx.call('start', 'terrain', []);
  await ctx.call('cycle');
  const a = await ctx.call('replaceTerrain', 5);
  const b = await ctx.call('replaceTerrain', 9);
  ctx.record.final = await ctx.call('finish');
  ctx.record.mid = { afterFirstReplace: a.staleDeletes, afterSecondReplace: b.staleDeletes };
  if (!RECORD_ONLY)
    check('replace-after-restore', () => {
      assert.equal(a.staleDeletes, 0);
      assert.equal(b.staleDeletes, 0);
      assert.equal(ctx.record.final.afterDestroy.staleDeletes, 0);
    });
});
await scenario('set-terrain-during-loss', async (ctx) => {
  await ctx.call('start', 'terrain', []);
  const s = await ctx.call('setTerrainDuringLoss');
  ctx.record.final = await ctx.call('finish');
  if (!RECORD_ONLY)
    check('set-terrain-during-loss', () => {
      assert.equal(s.staleDeletes, 0);
      assert.equal(ctx.record.final.afterDestroy.staleDeletes, 0);
      assert.equal(ctx.record.final.canvases, 0);
    });
});
if (STRESS > 0) {
  // Chromium kills the page ("Target crashed", render process exit 143) at random points of long
  // WEBGL_lose_context runs, with or without the hardening and with flat memory. Every crashed attempt is
  // recorded; the stress passes only if one attempt completes all cycles with every assertion green.
  const attempts = [];
  let passed = false;
  for (let attempt = 1; attempt <= 3 && !passed; attempt++) {
    const before = failures.length;
    const record = await scenario(`stress-terrain-and-model-${STRESS}-attempt${attempt}`, (ctx) =>
      cycles(`stress-${STRESS}`, STRESS_KIND, STRESS, ctx, STRESS_PAUSE_MS),
    );
    if (!record) break;
    const crashed = /Target crashed/.test(record.error ?? '');
    attempts.push({
      attempt,
      cyclesCompleted: record.cycles.length,
      crashed,
      assertionsGreenBeforeCrash: failures.slice(before).every((f) => /Target crashed/.test(f)),
    });
    if (crashed) {
      failures.splice(before); // environment crash: recorded in `attempts`, not an engine assertion
    } else if (failures.length === before) passed = true;
    else break; // a real assertion failure is not retried
  }
  results.push({ name: 'stress-attempts', attempts, completed: passed });
  if (!passed && !RECORD_ONLY && attempts.length)
    failures.push(`stress: no complete ${STRESS}-cycle run in ${attempts.length} attempts`);
}
for (const r of results)
  if (!RECORD_ONLY && r.name !== 'stress-attempts' && r.consoleWarnings !== 0)
    failures.push(
      `${r.name}: ${r.consoleWarnings} console warning/error messages ${JSON.stringify(r.consoleWarningKinds)}`,
    );
writeFileSync(
  join(out, 'context-loss-probe-results.json'),
  JSON.stringify({ CYCLES, STRESS, RECORD_ONLY, failures, results }, null, 2),
);
if (failures.length) {
  console.error(RECORD_ONLY ? 'RECORDED (not asserted); would fail:' : 'FAIL');
  for (const f of failures) console.error(' -', f);
  process.exit(RECORD_ONLY ? 0 : 1);
}
console.log('CONTEXT LOSS PROBE PASS');
