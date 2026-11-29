/** r84 actual Electron capture on an isolated profile copy.
 * Default: inject FACS_REVIEW_GLB after the workspace's real asset gate succeeds.
 * FACS_R84_INSTALLED_EXE: launch the installed app with its own trusted resources,
 * without asset interception. This mode also verifies the actual userData path.
 * Usage: node scripts/facs/metahuman/capture-r84-review.mjs unique-label
 */
import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { join, resolve, sep, basename } from 'node:path';
import { cpSync, existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const root = resolve(import.meta.dirname, '../../..');
const req = createRequire(join(root, 'apps/desktop/package.json'));
const dbReq = createRequire(join(root, 'packages/database/package.json'));
const label = process.argv[2] || 'baseline';
assert.match(label, /^[a-z0-9-]+$/);
const reviewAngles = process.env.FACS_R84_ANGLES
  ? process.env.FACS_R84_ANGLES.split(',').map(Number)
  : [0, 35];
assert.ok(
  reviewAngles.length > 0 && reviewAngles.every((a) => Number.isFinite(a) && Math.abs(a) <= 90),
);
const out = join(root, '.tmp/m14/facs-diagnosis/visual-baseline', label);
mkdirSync(out, { recursive: true });
const source = join(root, '.tmp/m14/electron-runtime/pd');
const profile = join(root, '.tmp/m14/electron-runtime', `facs-audit-${label}-${Date.now()}`);
const excluded = new Set([
  'Cache',
  'Code Cache',
  'GPUCache',
  'logs',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'blob_storage',
  'credentials',
]);
cpSync(source, profile, {
  recursive: true,
  filter: (p) => !p.split(sep).some((x) => excluded.has(x)),
});
const DB = dbReq('better-sqlite3'),
  db = new DB(join(profile, 'registry/app-registry.db'));
for (const row of db.prepare('select id,project_path from t_registered_project').all()) {
  const original = resolve(row.project_path);
  assert.ok(original.startsWith(source + sep));
  db.prepare('update t_registered_project set project_path=? where id=?').run(
    profile + original.slice(source.length),
    row.id,
  );
}
db.close();
const bootstrap = join(out, 'candidate-bootstrap.cjs');
writeFileSync(
  bootstrap,
  `const {app,BrowserWindow}=require('electron');const path=require('node:path');const root=${JSON.stringify(root)};const profile=path.resolve(process.env.M14_RUNTIME_USER_DATA||'');if(!profile.startsWith(path.join(root,'.tmp/m14/electron-runtime')+path.sep))throw Error('Isolated profile required');app.setPath('userData',profile);app.setPath('logs',path.join(profile,'logs'));app.setAppPath(path.join(root,'apps/desktop'));app.commandLine.appendSwitch('disable-renderer-backgrounding');BrowserWindow.prototype.show=function(){this.setOpacity(0);this.showInactive();};
const {ipcMain}=require('electron');
const fs=require('node:fs');
const crypto=require('node:crypto');
const candidate=path.resolve(process.env.FACS_REVIEW_GLB||'');
if(candidate!==path.join(root,'apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb')&&!candidate.startsWith(path.resolve('D:/hairuibo-3d-assets/facs-head/metahuman-multiview')+path.sep))throw Error('Review candidate path required');
const bytes=fs.readFileSync(candidate), sha=crypto.createHash('sha256').update(bytes).digest('hex');
const handle=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(channel,listener)=>handle(channel,async(...args)=>{
 const response=await listener(...args);
 if(channel==='hairuibo:asset:read-model' && response?.status==='loaded' && response.facsRuntime && response.bytes){
  return {...response,bytes:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),facsRuntime:response.facsRuntime};
 }
 return response;
});
require(path.join(root,'apps/desktop/dist/main/index.cjs'));`,
);
const env = { ...process.env, M14_RUNTIME_USER_DATA: profile };
for (const key of ['NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE', 'HAIRUIBO_ELECTRON_DEV_SERVER_URL'])
  delete env[key];
const installedExe = process.env.FACS_R84_INSTALLED_EXE;
const app = await _electron.launch({
  executablePath: installedExe ? resolve(installedExe) : req('electron'),
  args: installedExe ? ['--user-data-dir=' + profile] : [bootstrap],
  env,
  timeout: 90000,
});
let page, cdp;
const asset = readFileSync(process.env.FACS_REVIEW_GLB);
const report = {
  label,
  runtimeSource: installedExe ? resolve(installedExe) : 'workspace-candidate',
  profile,
  pid: app.process().pid,
  asset: { bytes: asset.length, sha256: createHash('sha256').update(asset).digest('hex') },
  startedAt: new Date().toISOString(),
  steps: [],
};
const v = '#view-database';
try {
  await app.firstWindow();
  const actualProfile = await app.evaluate(({ app }) => app.getPath('userData'));
  assert.equal(resolve(actualProfile).toLowerCase(), resolve(profile).toLowerCase());
  report.isolatedProfileVerified = true;
  for (let i = 0; i < 150; i++) {
    page = app.windows().find((w) => w.url().includes('/renderer/index.html'));
    if (page) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(page);
  report.browserErrors = [];
  page.on('pageerror', (error) => report.browserErrors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') report.browserErrors.push(message.text());
  });
  page.setDefaultTimeout(45000);
  await page.setViewportSize({ width: 1700, height: 1100 });
  cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod="database"]');
  await page.click('#u1 a[data-mod="database"]');
  await page.waitForSelector(`${v} .u2 .nav-row, ${v} .u2 [data-od-id="facs-3d"]`);
  const entry = page.locator(`${v} .u2 [data-od-id="facs-3d"]`);
  if (!(await entry.count()))
    await page.locator(`${v} .u2 .nav-row`, { hasText: '表情库' }).first().click();
  await entry.click();
  await page.waitForSelector(`${v} .head-preview-viewport[data-status="loaded"]`, {
    timeout: 90000,
  });
  const inspector = await page.evaluate(() => {
    const el = document.querySelector('.head-preview');
    let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber$'))];
    while (f) {
      let h = f.memoizedState;
      while (h) {
        const c = h.memoizedState?.current;
        if (c?.facs?.getMorphState && c?.getCameraState) {
          window.__facsHead = c;
          window.__facsFiber = f;
          return { available: true, capabilities: c.facs.getCapabilities() };
        }
        h = h.next;
      }
      f = f.return;
    }
    return { available: false };
  });
  report.inspector = inspector;
  assert.ok(inspector.available, 'Read-only head controller inspector found');
  if (process.env.FACS_R84_ISOLATE)
    await page.evaluate(() =>
      window.__facsHead.facs.setSimulationOptions({
        secondaryCoupling: false,
        symmetryLocked: true,
      }),
    );
  assert.equal(inspector.capabilities.aus.length, 58, 'r84 executable AU inventory');
  assert.equal(inspector.capabilities.aus.filter((a) => a.driver === 'PROCEDURAL').length, 27);
  report.simulation = await page.evaluate(() => window.__facsHead.facs.getSimulationOptions());

  if (process.env.FACS_R84_ORAL_COMPONENTS) {
    const components = await page.evaluate(() => {
      const h = window.__facsHead,
        mesh = h.scene.getObjectByName('GEO-Teeth'),
        g = mesh.geometry;
      h.facs.resetAll();
      const p = g.getAttribute('position'),
        idx = g.index,
        parent = Array.from({ length: p.count }, (_, i) => i);
      const root = (i) => {
        while (parent[i] !== i) i = parent[i];
        return i;
      };
      for (let k = 0; k < idx.count; k += 3) {
        const a = root(idx.getX(k));
        for (let j = 1; j < 3; j++) parent[root(idx.getX(k + j))] = a;
      }
      const groups = new Map();
      for (let k = 0; k < idx.count; k++) {
        const i = idx.getX(k),
          r = root(i);
        if (!groups.has(r)) groups.set(r, []);
        groups.get(r).push(i);
      }
      const hidden = [];
      h.scene.traverse((o) => {
        if (o.isMesh && o !== mesh) {
          hidden.push([o, o.visible]);
          o.visible = false;
        }
      });
      const old = mesh.material,
        mat = old.clone();
      mat.roughness = 0.8;
      mesh.material = mat;
      const camera = h.camera;
      camera.fov = 14;
      camera.aspect = 1;
      camera.position.set(0, -0.065, 0.4);
      camera.lookAt(0, -0.065, 0);
      camera.updateProjectionMatrix();
      h.renderer.setPixelRatio(1);
      h.renderer.setSize(720, 720, false);
      const images = [];
      for (const indices of groups.values()) {
        const count = new Set(indices).size;
        if (count < 100) continue;
        g.setIndex(indices);
        h.renderer.render(h.scene, camera);
        images.push({ count, image: h.renderer.domElement.toDataURL('image/jpeg', 0.95) });
      }
      g.setIndex(idx);
      mesh.material = old;
      mat.dispose();
      for (const [o, v] of hidden) o.visible = v;
      return images;
    });
    for (const { count, image } of components)
      writeFileSync(
        join(out, `oral-component-${count}.jpg`),
        Buffer.from(image.split(',')[1], 'base64'),
      );
  }

  const cases = [
    ...(process.env.FACS_R84_LID_PROBE
      ? [
          ['AU42-75', { AU42: 0.75 }],
          ['AU42-85', { AU42: 0.85 }],
        ]
      : []),
    ['neutral', {}],
    ['AU25', { AU25: 1 }],
    ...['AU26', 'AU27'].flatMap((id) =>
      [0.25, 0.5, 0.75, 1].map((v) => [`${id}-${v * 100}`, { [id]: v }]),
    ),
    ['required', { AU27: 1, AU39: 1, AU28: 0 }],
    ['smile', { AU6: 1, AU12: 1 }],
    ['openSmile', { AU6: 1, AU12: 1, AU25: 1, AU26: 1 }],
    ['jawSmile', { AU6: 1, AU12: 1, AU26: 1 }],
    ...inspector.capabilities.aus
      .filter((a) => a.driver === 'PROCEDURAL')
      .map((a) => [a.id, { [a.id]: 1 }]),
  ].filter(
    ([name]) => !process.env.FACS_R84_CASES || process.env.FACS_R84_CASES.split(',').includes(name),
  );
  await page.evaluate(() => {
    const h = window.__facsHead;
    h.facs.resetAll();
    const s = h.facs.surfaceSolver.surfaces.find((s) => s.mesh.name === 'Head');
    window.__r84Rest = Array.from(s.scratch.attributes.position.array);
  });
  for (const [name, levels] of cases) {
    const metrics = await page.evaluate((levels) => {
      const h = window.__facsHead,
        f = h.facs;
      f.resetAll();
      for (const [id, v] of Object.entries(levels)) {
        if (f.getCapabilities().aus.find((a) => a.id === id)?.sideSupport === 'UNILATERAL_ONLY')
          f.setAUSide(id, v, 0);
        else f.setAU(id, v);
      }
      const s = f.surfaceSolver.surfaces.find((s) => s.mesh.name === 'Head');
      const p = s.scratch.attributes.position.array,
        r = window.__r84Rest,
        idx = s.mesh.geometry.index;
      const hidden = (i) => s.dynamics.hidden[s.dynamics.graph.canon[i]] === 1;
      let visible = 0,
        inside = 0;
      for (let k = 0; k < idx.count; k += 3)
        for (let e = 0; e < 3; e++) {
          const a = idx.getX(k + e),
            b = idx.getX(k + ((e + 1) % 3));
          const length = (v) =>
            Math.hypot(
              v[3 * a] - v[3 * b],
              v[3 * a + 1] - v[3 * b + 1],
              v[3 * a + 2] - v[3 * b + 2],
            );
          const l = length(r);
          if (l < 1e-6 || length(p) / l >= 0.45) continue;
          if (hidden(a) && hidden(b)) inside++;
          else visible++;
        }
      return {
        visible,
        inside,
        inverted: f.getDeformationDiagnostics().invertedTriangles,
        effective: f.getEffectiveAUState(),
      };
    }, levels);
    const jaw =
      name === 'neutral' ||
      name.startsWith('AU26') ||
      name.startsWith('AU27') ||
      name === 'openSmile' ||
      name === 'jawSmile' ||
      name === 'required';
    for (const angle of jaw ? reviewAngles : [0])
      for (const clay of jaw ? [false, true] : [false]) {
        const image = await page.evaluate(
          ({ angle, clay }) => {
            const h = window.__facsHead,
              c = h.camera,
              r = h.renderer;
            r.setPixelRatio(1);
            r.setSize(720, 720, false);
            c.aspect = 1;
            c.fov = 14;
            const rad = (angle * Math.PI) / 180;
            c.position.set(Math.sin(rad) * 0.8, -0.015, Math.cos(rad) * 0.8);
            c.lookAt(0, -0.025, 0);
            c.updateProjectionMatrix();
            c.updateMatrixWorld(true);
            const head = h.scene.getObjectByName('Head'),
              old = head.material;
            const temp = clay
              ? (Array.isArray(old) ? old : [old]).map((m) => {
                  const n = m.clone();
                  n.color.setRGB(0.55, 0.55, 0.55);
                  n.roughness = 0.8;
                  n.clearcoat = 0;
                  n.metalness = 0;
                  for (const k of [
                    'map',
                    'normalMap',
                    'roughnessMap',
                    'metalnessMap',
                    'aoMap',
                    'bumpMap',
                  ])
                    n[k] = null;
                  n.vertexColors = false;
                  return n;
                })
              : [];
            if (clay) head.material = Array.isArray(old) ? temp : temp[0];
            r.render(h.scene, c);
            const image = r.domElement.toDataURL('image/jpeg', 0.9);
            head.material = old;
            temp.forEach((m) => m.dispose());
            return image;
          },
          { angle, clay },
        );
        writeFileSync(
          join(out, `${name}-${angle}-${clay ? 'clay' : 'skin'}.jpg`),
          Buffer.from(image.split(',')[1], 'base64'),
        );
      }
    report.steps.push({ name, levels, ...metrics });
    console.log(
      JSON.stringify({
        name,
        visible: metrics.visible,
        inside: metrics.inside,
        inverted: metrics.inverted,
      }),
    );
  }
  if (process.env.FACS_R84_ROUNDTRIP) {
    report.roundTrip = await page.evaluate(async () => {
      const f = window.__facsHead.facs,
        api = window.hairuiboAPI;
      const aus = f
        .getCapabilities()
        .aus.filter((a) => a.driver === 'PROCEDURAL')
        .map((a, i) => ({
          auNumber: a.id,
          intensity: (i + 1) / 28,
          laterality: 'left',
          weight: null,
          notes: null,
        }));
      aus.push({ auNumber: 'AU28', intensity: 0, laterality: 'left', weight: null, notes: null });
      const content = {
        name: 'r84 隔离测试：新增动作保存回放',
        description: null,
        category: null,
        mode: 'STATIC',
        emotionContext: null,
        narrativeContext: null,
        performanceDescription: null,
        promptDescription: null,
        metadata: null,
        aus,
        phases: [],
        performance: Object.fromEntries(
          [
            'gazeDirection',
            'gazeIntensity',
            'gazeNotes',
            'blinkMode',
            'blinkRate',
            'blinkNotes',
            'lipsState',
            'lipsIntensity',
            'lipsNotes',
            'jawState',
            'jawIntensity',
            'jawNotes',
          ].map((k) => [k, null]),
        ),
      };
      const saved = await api.expressionAuthoringSave({ expressionId: null, content });
      if (!saved.ok) throw Error(JSON.stringify(saved.error));
      const loaded = await api.expressionAuthoringLoad({ expressionId: saved.data.id });
      if (!loaded.ok) throw Error(JSON.stringify(loaded.error));
      for (const au of aus) {
        const found = loaded.data.content.aus.find((a) => a.auNumber === au.auNumber);
        if (!found || found.intensity !== au.intensity || found.laterality !== au.laterality)
          throw Error('Round-trip mismatch ' + au.auNumber);
      }
      f.applyFacialState({
        activeAUs: loaded.data.content.aus.map((a) => ({
          code: a.auNumber,
          intensity: a.intensity,
          laterality: a.laterality,
        })),
        phase: null,
        gaze: null,
        blink: null,
        head: null,
        jaw: null,
      });
      const raw = f.getAUState();
      for (const au of aus)
        if (raw[au.auNumber].left !== au.intensity || raw[au.auNumber].right !== 0)
          throw Error('Replay mismatch ' + au.auNumber);
      f.resetAll();
      return {
        saved: aus.length,
        loaded: loaded.data.content.aus.length,
        replayed: aus.length,
        explicitZero: raw.AU28.left === 0 && raw.AU28.right === 0,
      };
    });
  }
  if (process.env.FACS_R84_UI) {
    await page.getByTestId('facs-new').click();
    assert.equal(await page.getByTestId('au-source-note').count(), 0);
    assert.equal(
      await page
        .getByText('动作与说明来自 FACS 知识包及资料库；时序和评分记录不作为静态肌肉滑块。', {
          exact: true,
        })
        .count(),
      0,
    );
    report.auSourceNoteAbsent = true;
    await page.getByTestId('expression-name').fill('r84 张嘴复核');
    for (const [id, value] of [
      ['AU27', 100],
      ['AU39', 100],
      ['AU28', 0],
    ]) {
      await page.getByRole('searchbox', { name: '搜索 AU' }).fill(id);
      await page.getByTestId(`add-${id}`).click();
      await page.getByTestId('intensity-number').fill(String(value));
    }
    await page.getByRole('searchbox', { name: '搜索 AU' }).fill('');
    await page.getByTestId('save-expression').click();
    await page.getByTestId('save-ok').waitFor();
    await page.screenshot({ path: join(out, 'authoring-ui.jpg'), type: 'jpeg', quality: 90 });
    report.uiSave = true;
  }
  report.completedAt = new Date().toISOString();
  report.result = 'CAPTURED';
} catch (e) {
  report.error = String(e.stack || e);
  report.result = 'FAILED';
  console.error(report.error);
  if (page) await page.screenshot({ path: join(out, 'failure.png') }).catch(() => {});
  process.exitCode = 1;
} finally {
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}
