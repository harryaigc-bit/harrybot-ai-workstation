/** Diagnostic candidate injection only, using a copy of .tmp/m14/electron-runtime/pd.
 * Never installs a production asset or modifies the production hash gate.
 * The sealed production contract supplies AU rules; only returned model bytes are
 * substituted after the real handler succeeds. This does NOT test trusted installation.
 * Set FACS_REVIEW_GLB to a candidate under D:/hairuibo-3d-assets/facs-head/metahuman-multiview.
 * Usage: node scripts/facs/metahuman/capture-candidate-review.mjs unique-label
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
const app = await _electron.launch({
  executablePath: req('electron'),
  args: [bootstrap],
  env,
  timeout: 90000,
});
let page, cdp;
const asset = readFileSync(process.env.FACS_REVIEW_GLB);
const report = {
  label,
  profile,
  pid: app.process().pid,
  asset: { bytes: asset.length, sha256: createHash('sha256').update(asset).digest('hex') },
  startedAt: new Date().toISOString(),
  steps: [],
};
const v = '#view-database';
async function shot(name) {
  let t;
  try {
    const r = await Promise.race([
      cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }),
      new Promise((_, reject) => {
        t = setTimeout(() => reject(Error('CDP screenshot timeout')), 15000);
      }),
    ]);
    writeFileSync(join(out, name + '.png'), Buffer.from(r.data, 'base64'));
  } finally {
    clearTimeout(t);
  }
}
async function state() {
  return page.evaluate(() => {
    const h = window.__facsHead,
      f = h.facs,
      weights = f.getMorphState(),
      meshes = [];
    // Inspector reads only the runtime's model and public state. No app data, network, credentials, or API inputs.
    h.scene?.updateMatrixWorld(true);
    h.scene?.traverse((o) => {
      if (o.isMesh && o.morphTargetDictionary) {
        const p = o.geometry.attributes.position,
          b = h.camera.position.clone(),
          m = b.clone(),
          min = [Infinity, Infinity, Infinity],
          max = [-Infinity, -Infinity, -Infinity];
        let maxDelta = 0,
          sum = 0,
          moved = 0;
        for (let i = 0; i < p.count; i++) {
          b.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
          o.getVertexPosition(i, m).applyMatrix4(o.matrixWorld);
          const d = b.distanceTo(m);
          maxDelta = Math.max(maxDelta, d);
          sum += d * d;
          if (d > 1e-9) moved++;
          const a = b.toArray();
          for (let j = 0; j < 3; j++) {
            min[j] = Math.min(min[j], a[j]);
            max[j] = Math.max(max[j], a[j]);
          }
        }
        meshes.push({
          name: o.name,
          weights: Object.fromEntries(
            Object.entries(o.morphTargetDictionary)
              .filter(([n, i]) => o.morphTargetInfluences[i] !== 0)
              .map(([n, i]) => [n, o.morphTargetInfluences[i]]),
          ),
          vertices: p.count,
          moved,
          maxDelta,
          rmsDelta: Math.sqrt(sum / p.count),
          baseBounds: { min, max },
          maxDeltaAsBaseMeshWidthPercent: (100 * maxDelta) / (max[0] - min[0]),
        });
      }
    });
    const eyeNodes = [];
    h.scene?.traverse((o) => {
      if (o.name.startsWith('FACS_EyePivot_') || o.name.startsWith('GEO-Eye-')) {
        const center = h.camera.position.clone();
        o.getWorldPosition(center);
        let geometryCenter = null;
        if (o.geometry) {
          o.geometry.computeBoundingBox();
          geometryCenter = o.geometry.boundingBox
            .getCenter(center)
            .applyMatrix4(o.matrixWorld)
            .toArray();
        }
        eyeNodes.push({
          name: o.name,
          parent: o.parent?.name,
          position: o.position.toArray(),
          quaternion: o.quaternion.toArray(),
          worldPosition: o.getWorldPosition(center).toArray(),
          geometryCenter,
        });
      }
    });
    return {
      input: [...document.querySelectorAll('#view-database [data-testid="intensity-number"]')].map(
        (x) => x.value,
      ),
      performanceInputs: Object.fromEntries(
        [
          ...document.querySelectorAll(
            '#view-database [data-testid="performance-coordination"] input, #view-database [data-testid="performance-coordination"] select',
          ),
        ].map((x) => [x.getAttribute('aria-label'), x.value]),
      ),
      readout: document.querySelector('#view-database [data-od-id="binding-readout"]')?.innerText,
      auState: f.getAUState(),
      weights: Object.fromEntries(Object.entries(weights).filter(([, x]) => x !== 0)),
      meshes,
      eyeNodes,
      camera: h.getCameraState(),
      facialState: window.__facsFiber.memoizedProps.facialState,
    };
  });
}
async function add(code) {
  await page.fill(`${v} [aria-label="搜索 AU"]`, code);
  const b = page.locator(`${v} [data-testid="add-${code}"]`);
  if (!(await b.count())) return false;
  await b.click();
  await page.fill(`${v} [aria-label="搜索 AU"]`, '');
  return true;
}
async function set(code, value) {
  const h = page.locator(`${v} [data-testid="active-${code}"] .fa-au-select`);
  if ((await h.getAttribute('aria-expanded')) !== 'true') await h.click();
  await page.fill(`${v} [data-testid="intensity-number"]`, String(value));
  await page.waitForTimeout(220);
}
async function clear() {
  for (const el of await page.locator(`${v} [data-testid^="chip-remove-AU"]`).all())
    await el.click();
}
async function reset() {
  await page.getByRole('button', { name: '重置视角', exact: true }).click();
  await page.waitForTimeout(150);
}
async function capture(name) {
  await reset();
  await shot(name + '-front');
  report.steps.push({ name, ...(await state()) });
  const canvas = page.locator(`${v} .head-preview canvas`),
    box = await canvas.boundingBox();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.wheel(0, -1200);
  await page.waitForTimeout(250);
  await shot(name + '-front-close');
  await reset();
  await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.65 + box.height * 0.25, box.y + box.height * 0.5, {
    steps: 15,
  });
  await page.mouse.up();
  await page.waitForTimeout(250);
  await shot(name + '-side');
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.wheel(0, -1200);
  await page.waitForTimeout(250);
  await shot(name + '-side-close');
  await reset();
  console.log(JSON.stringify({ captured: name, weights: report.steps.at(-1).weights }));
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
}
try {
  await app.firstWindow();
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
  if (process.env.FACS_AUDIT_LINEAR_BASELINE === '1') {
    await page.evaluate(() => {
      const f = window.__facsHead.facs;
      f.surfaceSolver.dispose();
      f.setSimulationOptions({ secondaryCoupling: false, symmetryLocked: true });
    });
    report.linearBaseline =
      'Original GPU morph interpolation, secondary coupling disabled; lighting/materials remain the new studio configuration.';
  }
  report.materials = await page.evaluate(() => {
    const result = [];
    window.__facsHead.scene.traverse((o) => {
      if (o.isMesh)
        for (const m of Array.isArray(o.material) ? o.material : [o.material])
          result.push({
            mesh: o.name,
            material: m.name,
            type: m.type,
            color: m.color?.toArray(),
            roughness: m.roughness,
            metalness: m.metalness,
            opacity: m.opacity,
            normalMap: !!m.normalMap,
            aoMap: !!m.aoMap,
            map: !!m.map,
            clearcoat: m.clearcoat,
            envIntensity: m.envMapIntensity,
          });
    });
    return result;
  });
  const cases = process.env.FACS_AUDIT_CASES ? process.env.FACS_AUDIT_CASES.split(',') : null;
  if (
    process.env.FACS_AUDIT_PORTRAIT === '1' ||
    process.env.FACS_AUDIT_CALIBRATION === '1' ||
    process.env.FACS_AUDIT_EYE_PARTS === '1' ||
    process.env.FACS_AUDIT_HAIR_LIGHT === '1' ||
    process.env.FACS_AUDIT_SKIN_PARTS === '1' ||
    process.env.FACS_AUDIT_HAIR_SURFACE === '1' ||
    process.env.FACS_AUDIT_HAIR_CALIBRATION === '1'
  ) {
    await clear();
    await page.waitForTimeout(600);
    if (process.env.FACS_AUDIT_PORTRAIT_AU) {
      const code = process.env.FACS_AUDIT_PORTRAIT_AU;
      assert.match(code, /^AU\d+$/);
      assert.ok(await add(code));
      await set(code, 100);
    }
    if (process.env.FACS_AUDIT_PORTRAIT_WEIGHTS) {
      const weights = JSON.parse(process.env.FACS_AUDIT_PORTRAIT_WEIGHTS);
      assert.ok(weights && typeof weights === 'object' && !Array.isArray(weights));
      for (const [code, value] of Object.entries(weights)) {
        assert.match(code, /^AU\d+$/);
        assert.ok(Number.isFinite(value) && value >= 0 && value <= 100);
        assert.ok(await add(code));
        await set(code, value);
      }
      report.portraitWeights = weights;
    }
    // Diagnostic-only scene tweak (e.g. toggling shadows) evaluated in the page before the portrait render.
    if (process.env.FACS_AUDIT_EVAL)
      report.auditEval = await page.evaluate(process.env.FACS_AUDIT_EVAL);
    const portrait = await page.evaluate(() => {
      const h = window.__facsHead,
        c = h.camera,
        r = h.renderer;
      r.setPixelRatio(1);
      r.setSize(1312, 1199, false);
      c.aspect = 1312 / 1199;
      c.fov = (2 * Math.atan(((1199 / 1312) * 36) / 170) * 180) / Math.PI;
      c.position.set(-0.00177337148, -0.01547813788, 0.74315798283);
      c.quaternion.set(0, 0, 0, 1);
      c.updateProjectionMatrix();
      c.updateMatrixWorld(true);
      r.render(h.scene, c);
      const image = r.domElement.toDataURL('image/png');
      const gl = r.getContext();
      gl.finish();
      const timings = [];
      for (let i = 0; i < 12; i++) {
        const t = performance.now();
        r.render(h.scene, c);
        gl.finish();
        timings.push(performance.now() - t);
      }
      return {
        image,
        camera: { position: c.position.toArray(), fov: c.fov, aspect: c.aspect },
        renderInfo: r.info.render,
        timingsMs: timings,
      };
    });
    writeFileSync(
      join(out, 'reference-portrait.png'),
      Buffer.from(portrait.image.split(',')[1], 'base64'),
    );
    delete portrait.image;
    report.portrait = portrait;
    report.facialResponse = await page.evaluate(() => {
      const f = window.__facsHead.facs;
      return {
        authored: f.getAUState(),
        effective: f.getEffectiveAUState?.(),
        options: f.getSimulationOptions?.(),
        solver: f.getDeformationDiagnostics?.(),
      };
    });
    if (process.env.FACS_AUDIT_ORAL === '1')
      report.oralGeometry = await page.evaluate(() => {
        const f = window.__facsHead.facs,
          s = f.surfaceSolver.surfaces.find((s) => s.mesh.name === 'Head'),
          head = s.mesh,
          rest = s.rest;
        const part = s.targets.find(([n]) => n === 'AU25_B')[1],
          point = head.position.clone();
        const nearest = (target, predicate = () => true) => {
          let id = -1,
            best = Infinity;
          for (let i = 0; i < rest.count; i++) {
            if (!predicate(i)) continue;
            const d =
              (rest.getX(i) - target[0]) ** 2 +
              (rest.getY(i) - target[1]) ** 2 +
              (rest.getZ(i) - target[2]) ** 2;
            if (d < best) {
              id = i;
              best = d;
            }
          }
          if (id < 0) throw Error('Missing oral landmark');
          return id;
        };
        const ids = {
          upper: nearest([0, -0.0642, 0.0215], (i) => part.getY(i) > 0.001),
          lower: nearest([0, -0.0639, 0.0224], (i) => part.getY(i) < -0.001),
          left: nearest([0.023, -0.064, 0.015]),
          right: nearest([-0.023, -0.064, 0.015]),
          chin: nearest(
            [0, -0.106, 0.012],
            (i) => rest.getZ(i) > 0 && s.source.getAttribute('normal').getZ(i) > 0.3,
          ),
        };
        const posed = {},
          neutral = {};
        for (const [name, i] of Object.entries(ids)) {
          head.getVertexPosition(i, point);
          posed[name] = point.toArray();
          neutral[name] = [
            rest.getX(i) + (s.lipCorrection?.[i * 3] ?? 0),
            rest.getY(i) + (s.lipCorrection?.[i * 3 + 1] ?? 0),
            rest.getZ(i) + (s.neutralCorrection?.[i] ?? 0) + (s.lipCorrection?.[i * 3 + 2] ?? 0),
          ];
        }
        let maxLipForward = -Infinity,
          lipSamples = 0;
        const P = new Float64Array(rest.count * 3);
        for (let i = 0; i < rest.count; i++) {
          head.getVertexPosition(i, point);
          P.set(point.toArray(), i * 3);
          if (
            Math.abs(rest.getX(i)) < 0.028 &&
            rest.getY(i) > -0.085 &&
            rest.getY(i) < -0.053 &&
            rest.getZ(i) > 0.014
          ) {
            maxLipForward = Math.max(maxLipForward, point.z - rest.getZ(i));
            lipSamples++;
          }
        }
        const index = head.geometry.index;
        let neckTriangles = 0,
          reversed = 0,
          flankTriangles = 0,
          reversedFlanks = 0;
        const ratios = [],
          reversedDetails = [];
        const cross = (a, b, c) => [
          (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
          (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
          (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
        ];
        for (let i = 0; i < index.count; i += 3) {
          const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)],
            R = tri.map((j) => [rest.getX(j), rest.getY(j), rest.getZ(j)]),
            center = R.reduce((a, p) => a.map((v, k) => v + p[k] / 3), [0, 0, 0]);
          const neck =
              center[1] >= -0.19 &&
              center[1] <= -0.098 &&
              center[2] >= -0.07 &&
              center[2] <= 0.01 &&
              Math.abs(center[0]) <= 0.075,
            flank =
              center[1] >= -0.13 &&
              center[1] <= -0.07 &&
              Math.abs(center[0]) >= 0.025 &&
              Math.abs(center[0]) <= 0.075 &&
              center[2] >= -0.06 &&
              center[2] <= 0.03;
          if (!neck && !flank) continue;
          const n0 = cross(...R),
            n1 = cross(...tri.map((j) => Array.from(P.slice(j * 3, j * 3 + 3))));
          const flipped = n0.reduce((sum, v, k) => sum + v * n1[k], 0) < 0;
          if (flipped)
            reversedDetails.push({
              ids: tri,
              rest: R,
              posed: tri.map((j) => Array.from(P.slice(j * 3, j * 3 + 3))),
              jaw: tri.map((j) => s.jawMask[j]),
              oral: tri.map((j) => s.oralInterior[j]),
              neutralCorrection: tri.map((j) => s.neutralCorrection[j]),
            });
          if (neck) {
            neckTriangles++;
            if (flipped) reversed++;
            const a0 = Math.hypot(...n0);
            if (a0 > 1e-12) ratios.push(Math.hypot(...n1) / a0);
          }
          if (flank) {
            flankTriangles++;
            if (flipped) reversedFlanks++;
          }
        }
        ratios.sort((a, b) => a - b);
        const width = Math.abs(posed.left[0] - posed.right[0]),
          height = posed.upper[1] - posed.lower[1];
        const chinDelta = posed.chin.map((v, i) => v - neutral.chin[i]);
        const upperMotion = [],
          lowerMotion = [],
          undersideDrop = [],
          exteriorColors = [],
          exteriorCavity = [];
        let openingForward = -Infinity;
        const colors = head.geometry.getAttribute('color'),
          cavity = head.geometry.getAttribute('facsCavity');
        for (let i = 0; i < rest.count; i++) {
          const x = rest.getX(i),
            y = rest.getY(i),
            z = rest.getZ(i),
            dy = (P[i * 3 + 1] - y - (s.lipCorrection?.[i * 3 + 1] ?? 0)) * 1000,
            dz =
              (P[i * 3 + 2] -
                z -
                (s.neutralCorrection?.[i] ?? 0) -
                (s.lipCorrection?.[i * 3 + 2] ?? 0)) *
              1000;
          if (
            Math.abs(x) < 0.01 &&
            y > -0.085 &&
            y < -0.053 &&
            z > -0.02 &&
            s.oralInterior?.[i] > 0.999
          ) {
            if (part.getY(i) > 0.0003) upperMotion.push([dy, dz]);
            if (part.getY(i) < -0.001) lowerMotion.push([dy, dz]);
          }
          if (Math.abs(x) < 0.025 && y < -0.122 && y > -0.14 && z < -0.012 && z > -0.035)
            undersideDrop.push(-dy);
          if (
            Math.abs(x) > 0.018 &&
            Math.abs(x) < 0.05 &&
            y < -0.08 &&
            y > -0.12 &&
            z > 0 &&
            s.source.getAttribute('normal').getZ(i) > 0.3
          ) {
            exteriorColors.push(colors?.getX(i) ?? 1);
            exteriorCavity.push(cavity?.getX(i) ?? 0);
          }
          if (Math.abs(x) < 0.028 && y > -0.085 && y < -0.053 && z > 0.014)
            openingForward = Math.max(openingForward, dz);
        }
        const bounds = (values) =>
          values.length ? [Math.min(...values), Math.max(...values)] : null;
        const motion = (values) => ({
          samples: values.length,
          yMm: bounds(values.map((p) => p[0])),
          zMm: bounds(values.map((p) => p[1])),
        });
        const chinRepair = {
          removedOralTriangles: head.geometry.userData.facsRemovedOralTriangles,
          neutralCorrectionMm: bounds(Array.from(s.neutralCorrection ?? [], (v) => v * 1000)),
          upperMucosa: motion(upperMotion),
          lowerMucosa: motion(lowerMotion),
          underside: { samples: undersideDrop.length, dropMm: bounds(undersideDrop) },
          exterior: {
            samples: exteriorColors.length,
            color: bounds(exteriorColors),
            cavity: bounds(exteriorCavity),
          },
          maxOpeningLipForwardMm: openingForward,
        };
        return {
          reversedDetails,
          chinRepair,
          landmarkIds: ids,
          neutral,
          posed,
          chinDeltaMm: chinDelta.map((v) => v * 1000),
          chinRetreatToDownRatio: Math.abs(chinDelta[2] / chinDelta[1]),
          mouthWidthMm: width * 1000,
          mouthHeightMm: height * 1000,
          widthToHeight: height > 0 ? width / height : null,
          upperIncisorEdgeY: f.surfaceSolver.upperIncisorEdgeY,
          upperIncisorRevealMm:
            ((f.surfaceSolver.upperLipEdgeVertex >= 0
              ? P[f.surfaceSolver.upperLipEdgeVertex * 3 + 1]
              : posed.upper[1]) -
              f.surfaceSolver.upperIncisorEdgeY) *
            1000,
          maxLipForwardMm: maxLipForward * 1000,
          lipSamples,
          neckTriangles,
          reversedNeckTriangles: reversed,
          flankTriangles,
          reversedFlankTriangles: reversedFlanks,
          neckAreaRatioPercentiles: [
            ratios[Math.floor(ratios.length * 0.05)],
            ratios[Math.floor(ratios.length * 0.5)],
            ratios[Math.floor(ratios.length * 0.95)],
          ],
        };
      });
    if (process.env.FACS_AUDIT_PICK_MOUTH === '1')
      report.mouthPicks = await page.evaluate(
        async (moduleUrl) => {
          const T = await import(moduleUrl),
            h = window.__facsHead,
            c = h.camera,
            oldP = c.position.clone(),
            oldQ = c.quaternion.clone();
          const a = (65 * Math.PI) / 180;
          c.position.set(Math.sin(a) * 0.74315798283, -0.01547813788, Math.cos(a) * 0.74315798283);
          c.lookAt(0, -0.01547813788, 0);
          c.updateMatrixWorld(true);
          h.scene.updateMatrixWorld(true);
          const ray = new T.Raycaster(),
            s = h.facs.surfaceSolver.surfaces.find((s) => s.mesh.name === 'Head'),
            out = [];
          for (const py of [805, 820, 835, 850])
            for (const px of [570, 585, 600, 615]) {
              ray.setFromCamera(new T.Vector2((px / 1312) * 2 - 1, 1 - (py / 1199) * 2), c);
              const hit = ray.intersectObject(s.mesh, false)[0];
              if (!hit) continue;
              const ids = [hit.face.a, hit.face.b, hit.face.c],
                part = s.targets.find(([n]) => n === 'AU25_B')[1];
              out.push({
                pixel: [px, py],
                point: hit.point.toArray(),
                ids,
                vertices: ids.map((i) => ({
                  rest: [s.rest.getX(i), s.rest.getY(i), s.rest.getZ(i)],
                  partY: part.getY(i),
                  oral: s.oralInterior?.[i],
                  jaw: s.jawMask[i],
                })),
              });
            }
          c.position.copy(oldP);
          c.quaternion.copy(oldQ);
          c.updateMatrixWorld(true);
          return out;
        },
        pathToFileURL(join(req.resolve('three'), '../three.module.js')).href,
      );
    if (process.env.FACS_AUDIT_TEMPLE === '1') {
      const moduleUrl = pathToFileURL(join(req.resolve('three'), '../three.module.js')).href;
      const angles = process.env.FACS_AUDIT_ANGLES
        ? JSON.parse(process.env.FACS_AUDIT_ANGLES)
        : process.env.FACS_AUDIT_VOLUME === '1'
          ? [-90, -65, -35, 0, 35, 65, 90]
          : [-65, -35, 0, 35, 65];
      const modes = process.env.FACS_AUDIT_MODES
        ? JSON.parse(process.env.FACS_AUDIT_MODES)
        : process.env.FACS_AUDIT_VOLUME_NORMALS === '1'
          ? ['clay', 'clay-recomputed']
          : ['surface', 'without-hair', 'clay'];
      assert.ok(
        Array.isArray(angles) && angles.every((a) => Number.isFinite(a) && Math.abs(a) <= 180),
      );
      assert.ok(
        Array.isArray(modes) &&
          modes.every((m) => ['surface', 'without-hair', 'clay', 'clay-recomputed'].includes(m)),
      );
      for (const angle of angles)
        for (const mode of modes) {
          const data = await page.evaluate(
            async ({ angle, mode, moduleUrl }) => {
              const T = await import(moduleUrl),
                h = window.__facsHead,
                c = h.camera,
                position = c.position.clone(),
                rotation = c.quaternion.clone(),
                head = h.scene.getObjectByName('Head'),
                original = head.material,
                originalGeometry = head.geometry,
                hair =
                  h.scene.getObjectByName('GEO-Reference-Short-Strands') ??
                  h.scene.getObjectByName('GEO-Hair'),
                visible = hair.visible;
              if (angle !== 0) {
                const a = (angle * Math.PI) / 180;
                c.position.set(
                  Math.sin(a) * 0.74315798283,
                  -0.01547813788,
                  Math.cos(a) * 0.74315798283,
                );
                c.lookAt(0, -0.01547813788, 0);
              }
              c.updateMatrixWorld(true);
              if (mode !== 'surface') hair.visible = false;
              if (mode.startsWith('clay')) {
                const clay = new T.MeshStandardMaterial({ color: 0x999999, roughness: 0.8 });
                // Clay removes skin albedo and detail while keeping real oral depth readable.
                // Whitening the mucosa makes the far inner cheek look like a lip bridge.
                const oral = Array.isArray(original)
                  ? original.find((m) => m.name === 'FACS Inner Lip')
                  : null;
                if (oral) {
                  clay.onBeforeCompile = oral.onBeforeCompile;
                  clay.customProgramCacheKey = oral.customProgramCacheKey;
                }
                head.material = clay;
              }
              if (mode === 'clay-recomputed') {
                const geometry = originalGeometry.clone(),
                  position = geometry.attributes.position,
                  p = new T.Vector3();
                for (let i = 0; i < position.count; i++) {
                  head.getVertexPosition(i, p);
                  position.setXYZ(i, p.x, p.y, p.z);
                }
                geometry.morphAttributes = {};
                geometry.deleteAttribute('normal');
                geometry.deleteAttribute('tangent');
                geometry.computeVertexNormals();
                head.geometry = geometry;
              }
              h.renderer.render(h.scene, c);
              const png = h.renderer.domElement.toDataURL('image/png');
              if (head.geometry !== originalGeometry) {
                head.geometry.dispose();
                head.geometry = originalGeometry;
              }
              if (head.material !== original) head.material.dispose();
              head.material = original;
              hair.visible = visible;
              c.position.copy(position);
              c.quaternion.copy(rotation);
              c.updateMatrixWorld(true);
              return png;
            },
            { angle, mode, moduleUrl },
          );
          writeFileSync(
            join(out, `temple-${angle}-${mode}.png`),
            Buffer.from(data.split(',')[1], 'base64'),
          );
        }
      report.templeViews = { angles, modes, fixedRadiusM: 0.74315798283 };
      if (process.env.FACS_AUDIT_VOLUME === '1')
        for (const elevation of [-20, 35])
          for (const mode of ['surface', 'clay']) {
            const data = await page.evaluate(
              async ({ elevation, mode, moduleUrl }) => {
                const T = await import(moduleUrl),
                  h = window.__facsHead,
                  c = h.camera,
                  position = c.position.clone(),
                  rotation = c.quaternion.clone(),
                  head = h.scene.getObjectByName('Head'),
                  material = head.material,
                  hair =
                    h.scene.getObjectByName('GEO-Reference-Short-Strands') ??
                    h.scene.getObjectByName('GEO-Hair'),
                  visible = hair.visible,
                  a = (elevation * Math.PI) / 180;
                c.position.set(
                  0,
                  Math.sin(a) * 0.74315798283 - 0.01547813788,
                  Math.cos(a) * 0.74315798283,
                );
                c.lookAt(0, -0.01547813788, 0);
                c.updateMatrixWorld(true);
                if (mode === 'clay') {
                  hair.visible = false;
                  head.material = new T.MeshStandardMaterial({ color: 0x999999, roughness: 0.8 });
                }
                h.renderer.render(h.scene, c);
                const png = h.renderer.domElement.toDataURL('image/png');
                if (head.material !== material) head.material.dispose();
                head.material = material;
                hair.visible = visible;
                c.position.copy(position);
                c.quaternion.copy(rotation);
                c.updateMatrixWorld(true);
                return png;
              },
              { elevation, mode, moduleUrl },
            );
            writeFileSync(
              join(out, `volume-elevation-${elevation}-${mode}.png`),
              Buffer.from(data.split(',')[1], 'base64'),
            );
          }
    }
    if (process.env.FACS_AUDIT_SKIN_PARTS === '1') {
      const moduleUrl = pathToFileURL(join(req.resolve('three'), '../three.module.js')).href;
      for (const mode of ['without-normal', 'without-ao', 'albedo', 'clay', 'posed-normals']) {
        const data = await page.evaluate(
          async ({ mode, moduleUrl }) => {
            const T = await import(moduleUrl),
              h = window.__facsHead,
              o = h.scene.getObjectByName('Head'),
              original = o.material,
              m = original.clone(),
              originalGeometry = o.geometry;
            o.material = m;
            if (mode === 'without-normal') m.normalMap = null;
            if (mode === 'without-ao') m.aoMap = null;
            if (mode === 'albedo') o.material = new T.MeshBasicMaterial({ map: m.map });
            if (mode === 'clay') {
              m.map = null;
              m.normalMap = null;
              m.aoMap = null;
              m.color.setRGB(0.3, 0.3, 0.3);
              m.roughness = 0.8;
            }
            if (mode === 'posed-normals') {
              const geometry = originalGeometry.clone(),
                position = geometry.attributes.position,
                p = new T.Vector3();
              for (let i = 0; i < position.count; i++) {
                o.getVertexPosition(i, p);
                position.setXYZ(i, p.x, p.y, p.z);
              }
              geometry.morphAttributes = {};
              geometry.deleteAttribute('normal');
              geometry.deleteAttribute('tangent');
              geometry.computeVertexNormals();
              o.geometry = geometry;
              m.normalMap = null;
            }
            m.needsUpdate = true;
            h.renderer.render(h.scene, h.camera);
            const png = h.renderer.domElement.toDataURL('image/png');
            if (o.geometry !== originalGeometry) {
              o.geometry.dispose();
              o.geometry = originalGeometry;
            }
            if (o.material !== m) o.material.dispose();
            m.dispose();
            o.material = original;
            return png;
          },
          { mode, moduleUrl },
        );
        writeFileSync(join(out, mode + '.png'), Buffer.from(data.split(',')[1], 'base64'));
      }
    }
    if (process.env.FACS_AUDIT_HAIR_LIGHT === '1') {
      for (const level of [0.35, 0.7, 1.4]) {
        const data = await page.evaluate((level) => {
          const h = window.__facsHead,
            m = h.scene.getObjectByName('GEO-Reference-Short-Strands').material;
          m.envMap = h.scene.getObjectByName('GEO-Eye-L').material.envMap;
          m.envMapIntensity = level;
          m.roughness = 0.55;
          m.specularIntensity = 0.4;
          m.needsUpdate = true;
          h.renderer.render(h.scene, h.camera);
          return h.renderer.domElement.toDataURL('image/png');
        }, level);
        writeFileSync(
          join(out, 'hair-window-' + level + '.png'),
          Buffer.from(data.split(',')[1], 'base64'),
        );
      }
    }
    if (process.env.FACS_AUDIT_HAIR_SURFACE === '1') {
      for (const [label, specular, roughness, anisotropy] of [
        ['diffuse', 0, 0.85, 0],
        ['soft', 0.15, 0.8, 0.65],
        ['aligned', 0.35, 0.5, 0.95],
      ]) {
        const data = await page.evaluate(
          ({ specular, roughness, anisotropy }) => {
            const h = window.__facsHead,
              m = h.scene.getObjectByName('GEO-Reference-Short-Strands').material;
            m.specularIntensity = specular;
            m.roughness = roughness;
            m.anisotropy = anisotropy;
            m.needsUpdate = true;
            h.renderer.render(h.scene, h.camera);
            return h.renderer.domElement.toDataURL('image/png');
          },
          { specular, roughness, anisotropy },
        );
        writeFileSync(
          join(out, 'hair-' + label + '.png'),
          Buffer.from(data.split(',')[1], 'base64'),
        );
      }
    }
    if (process.env.FACS_AUDIT_EYE_PARTS === '1') {
      for (const name of [
        'GEO-Eyelashes',
        'GEO-Eyebrows',
        'GEO-EyeOcclusion',
        'Head',
        'GEO-Eye-R',
      ]) {
        const data = await page.evaluate((name) => {
          const h = window.__facsHead,
            o = h.scene.getObjectByName(name);
          o.visible = false;
          h.renderer.render(h.scene, h.camera);
          const png = h.renderer.domElement.toDataURL('image/png');
          o.visible = true;
          return png;
        }, name);
        writeFileSync(
          join(out, 'without-' + name + '.png'),
          Buffer.from(data.split(',')[1], 'base64'),
        );
      }
    }
    if (process.env.FACS_AUDIT_CALIBRATION === '1') {
      const moduleUrl = pathToFileURL(join(req.resolve('three'), '../three.module.js')).href;
      const passes = await page.evaluate(async (moduleUrl) => {
        const T = await import(moduleUrl),
          h = window.__facsHead,
          r = h.renderer;
        const head = h.scene.getObjectByName('Head'),
          m = head.material;
        r.toneMapping = T.NoToneMapping;
        r.outputColorSpace = T.LinearSRGBColorSpace;
        h.scene.environmentIntensity *= 0.25;
        h.scene.traverse((o) => {
          if (o.isLight) o.intensity *= 0.25;
        });
        m.map = null;
        m.aoMap = null;
        m.needsUpdate = true;
        // Measure the skin response independently: semi-transparent hair cards can
        // create near-zero denominators and bake bright compensating streaks into UVs.
        for (const name of ['GEO-Eyebrows', 'GEO-Eyelashes', 'GEO-EyeOcclusion'])
          h.scene.getObjectByName(name).visible = false;
        const result = [];
        for (const level of [0, 1, 0.18]) {
          m.color.setRGB(level, level, level);
          r.render(h.scene, h.camera);
          result.push({ level, image: r.domElement.toDataURL('image/png') });
        }
        return result;
      }, moduleUrl);
      for (const pass of passes)
        writeFileSync(
          join(out, 'skin-linear-' + pass.level + '.png'),
          Buffer.from(pass.image.split(',')[1], 'base64'),
        );
      report.skinCalibration = {
        radianceScale: 0.25,
        output: 'LinearSRGBColorSpace, NoToneMapping, raw 8-bit RGB',
        levels: passes.map((p) => p.level),
        normalMapRetained: true,
        excludedContactLayers: ['GEO-Eyebrows', 'GEO-Eyelashes', 'GEO-EyeOcclusion'],
      };
    }
    if (process.env.FACS_AUDIT_HAIR_CALIBRATION === '1') {
      const moduleUrl = pathToFileURL(join(req.resolve('three'), '../three.module.js')).href;
      const passes = await page.evaluate(async (moduleUrl) => {
        const T = await import(moduleUrl),
          h = window.__facsHead,
          r = h.renderer,
          m = h.scene.getObjectByName('GEO-Reference-Short-Strands').material;
        r.toneMapping = T.NoToneMapping;
        r.outputColorSpace = T.LinearSRGBColorSpace;
        h.scene.environmentIntensity *= 0.25;
        h.scene.traverse((o) => {
          if (o.isLight) o.intensity *= 0.25;
        });
        m.map = null;
        m.vertexColors = false;
        m.needsUpdate = true;
        const result = [];
        for (const level of [0, 1, 0.18]) {
          m.color.setRGB(level, level, level);
          r.render(h.scene, h.camera);
          result.push({ level, image: r.domElement.toDataURL('image/png') });
        }
        return result;
      }, moduleUrl);
      for (const pass of passes)
        writeFileSync(
          join(out, 'hair-linear-' + pass.level + '.png'),
          Buffer.from(pass.image.split(',')[1], 'base64'),
        );
      report.hairCalibration = {
        radianceScale: 0.25,
        output: 'LinearSRGBColorSpace, NoToneMapping, raw 8-bit RGB',
        levels: passes.map((p) => p.level),
      };
    }
  } else if (process.env.FACS_AUDIT_LOOKDEV === 'studio') {
    await clear();
    await capture('studio-before');
    const moduleUrl = pathToFileURL(join(req.resolve('three'), '../three.module.js')).href;
    for (const strength of [0.5, 1, 2]) {
      await page.evaluate(
        async ({ moduleUrl, strength }) => {
          const T = await import(moduleUrl);
          const h = window.__facsHead;
          if (!window.__facsStudio) {
            const studio = new T.Scene();
            studio.background = new T.Color(0.025, 0.025, 0.025);
            for (const [pos, size, power] of [
              [[-1, 1, 5], [1, 1.4], 60],
              [[2, 1, 4], [0.6, 1], 8],
            ]) {
              const box = new T.Mesh(
                new T.PlaneGeometry(...size),
                new T.MeshBasicMaterial({
                  color: new T.Color(power, power, power),
                  side: T.DoubleSide,
                }),
              );
              box.position.set(...pos);
              box.lookAt(0, 0, 0);
              studio.add(box);
            }
            const gen = new T.PMREMGenerator(h.renderer);
            window.__facsStudio = gen.fromScene(studio, 0.01);
            gen.dispose();
            studio.traverse((o) => {
              o.geometry?.dispose();
              o.material?.dispose();
            });
          }
          h.scene.traverse((o) => {
            if (o.isMesh)
              for (const m of Array.isArray(o.material) ? o.material : [o.material])
                if (m.name === 'MH_Eye') {
                  m.envMap = window.__facsStudio.texture;
                  m.envMapIntensity = strength;
                  m.clearcoat = 0;
                  m.ior = 1.376;
                  m.roughness = 0.09;
                  m.needsUpdate = true;
                }
          });
          h.requestRender();
        },
        { moduleUrl, strength },
      );
      await page.waitForTimeout(200);
      await capture('studio-eye-' + strength);
    }
    for (const mode of ['all', 'all-soft']) {
      await page.evaluate((mode) => {
        const h = window.__facsHead;
        h.scene.environment = window.__facsStudio.texture;
        h.scene.environmentIntensity = 1;
        h.scene.traverse((o) => {
          if (o.isMesh)
            for (const m of Array.isArray(o.material) ? o.material : [o.material])
              if (m.name === 'MH_Eye') m.envMapIntensity = 1;
          if (mode === 'all-soft' && o.isLight) {
            if (o.isDirectionalLight) {
              o.position.set(-1, 1, 4);
              o.intensity = 0.35;
            }
            if (o.isHemisphereLight) o.intensity = 0.55;
          }
        });
        h.requestRender();
      }, mode);
      await page.waitForTimeout(200);
      await capture('studio-' + mode);
    }
  } else if (process.env.FACS_AUDIT_LOOKDEV) {
    await clear();
    for (const variant of process.env.FACS_AUDIT_LOOKDEV === 'eye'
      ? ['baseline', 'eye-env0', 'eye-coat0', 'eye-rough35', 'eye-noreflection', 'brow-off']
      : process.env.FACS_AUDIT_LOOKDEV === 'hair'
        ? ['baseline', 'hair-20', 'hair-40', 'hair-60']
        : ['baseline', 'no-normal', 'no-ao', 'soft-front', 'eye-shell-off', 'skin-matte']) {
      await page.evaluate((variant) => {
        const h = window.__facsHead;
        h.scene.traverse((o) => {
          if (o.isMesh) {
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            for (const m of mats) {
              m.userData.auditOriginal ??= {
                normalMap: m.normalMap,
                aoMap: m.aoMap,
                roughness: m.roughness,
                metalness: m.metalness,
              };
              Object.assign(m, m.userData.auditOriginal);
              if (m.name === 'MH_Skin') {
                if (variant !== 'baseline') m.normalMap = null;
                if (['no-ao', 'soft-front', 'eye-shell-off', 'skin-matte'].includes(variant))
                  m.aoMap = null;
                if (variant === 'skin-matte') m.roughness = 0.95;
              }
              m.needsUpdate = true;
            }
            if (o.name === 'GEO-EyeOcclusion') o.visible = variant !== 'eye-shell-off';
          }
          if (o.isLight) {
            o.userData.auditOriginal ??= { intensity: o.intensity, position: o.position.toArray() };
            o.intensity = o.userData.auditOriginal.intensity;
            o.position.fromArray(o.userData.auditOriginal.position);
            if (['soft-front', 'eye-shell-off', 'skin-matte'].includes(variant)) {
              if (o.isDirectionalLight) {
                o.position.set(-1, 1, 4);
                o.intensity = 0.35;
              }
              if (o.isHemisphereLight) o.intensity = 0.6;
            }
          }
        });
        h.scene.environmentIntensity = ['soft-front', 'eye-shell-off', 'skin-matte'].includes(
          variant,
        )
          ? 0.4
          : 0.65;
        h.requestRender();
      }, variant);
      if (variant.startsWith('hair-'))
        await page.evaluate((variant) => {
          const h = window.__facsHead;
          h.scene.traverse((o) => {
            if (o.isMesh) {
              for (const m of Array.isArray(o.material) ? o.material : [o.material])
                if (m.name === 'MH_Hair') {
                  m.alphaTest = Number(variant.slice(5)) / 100;
                  m.color.setRGB(0.25, 0.25, 0.25);
                  m.roughness = 0.9;
                  m.needsUpdate = true;
                }
            }
          });
          h.requestRender();
        }, variant);
      if (process.env.FACS_AUDIT_LOOKDEV === 'eye')
        await page.evaluate((variant) => {
          const h = window.__facsHead;
          h.scene.traverse((o) => {
            if (o.isMesh) {
              if (o.name === 'GEO-Eyebrows') o.visible = variant !== 'brow-off';
              for (const m of Array.isArray(o.material) ? o.material : [o.material])
                if (m.name === 'MH_Eye') {
                  m.envMap = h.scene.environment;
                  m.envMapIntensity =
                    variant === 'eye-env0' || variant === 'eye-noreflection' ? 0 : 0.65;
                  m.clearcoat = variant === 'eye-coat0' || variant === 'eye-noreflection' ? 0 : 0.9;
                  m.roughness = variant === 'eye-rough35' ? 0.35 : 0.08;
                  m.specularIntensity = variant === 'eye-noreflection' ? 0 : 1;
                  m.needsUpdate = true;
                }
            }
          });
          h.requestRender();
        }, variant);
      await page.waitForTimeout(250);
      await capture('look-' + variant);
    }
  } else if (process.env.FACS_AUDIT_METADATA === '1') {
    await clear();
    await page.click(`${v} [data-testid="tab-info"]`);
    await page.click(`${v} [data-testid="info-group-performance"]`);
    await capture('metadata-neutral');
    await page.getByLabel('嘴唇强度', { exact: true }).fill('100');
    for (const value of ['SMILING', 'PRESSED']) {
      await page.getByLabel('嘴唇状态', { exact: true }).selectOption(value);
      await page.waitForTimeout(200);
      await capture('metadata-lips-' + value.toLowerCase());
      assert.equal(
        report.steps.at(-1).weights[value === 'SMILING' ? 'AU12_B' : 'AU24_B'],
        1,
        'Metadata lip control reaches the canonical mesh weight',
      );
    }
    await page.getByLabel('嘴唇状态', { exact: true }).selectOption('');
    await page.getByLabel('下颌强度', { exact: true }).fill('100');
    await page.getByLabel('下颌状态', { exact: true }).selectOption('DROPPED');
    await page.waitForTimeout(200);
    await capture('metadata-jaw-dropped');
    assert.equal(report.steps.at(-1).weights.AU26_B, 1, 'Metadata jaw reaches canonical weight');
    await page.getByLabel('下颌状态', { exact: true }).selectOption('');
    await page.getByLabel('视线强度', { exact: true }).fill('100');
    for (const direction of ['LEFT', 'RIGHT', 'UP', 'DOWN']) {
      await page.getByLabel('视线方向', { exact: true }).selectOption(direction);
      await page.waitForTimeout(200);
      await capture('metadata-gaze-' + direction.toLowerCase());
      const pivots = report.steps
        .at(-1)
        .eyeNodes.filter((x) => x.name.startsWith('FACS_EyePivot_'));
      assert.equal(pivots.length, 2);
      const angle =
        ((direction === 'LEFT' ? 25 : direction === 'RIGHT' ? -25 : direction === 'UP' ? -18 : 18) *
          Math.PI) /
        180;
      const expected =
        direction === 'LEFT' || direction === 'RIGHT'
          ? [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)]
          : [Math.sin(angle / 2), 0, 0, Math.cos(angle / 2)];
      for (const pivot of pivots) {
        pivot.quaternion.forEach((n, i) =>
          assert.ok(Math.abs(n - expected[i]) < 1e-6, 'Eye pivot has expected gaze axis'),
        );
        const neutral = report.steps[0].eyeNodes.find((x) => x.name === pivot.name);
        pivot.worldPosition.forEach((n, i) =>
          assert.ok(Math.abs(n - neutral.worldPosition[i]) < 1e-9, 'Eye pivot stays centered'),
        );
      }
    }
    await page.getByRole('button', { name: '重置', exact: true }).click();
    await page.click('[data-testid="discard-confirm"]');
    await page.waitForTimeout(200);
    await capture('metadata-reset');
    assert.deepEqual(report.steps.at(-1).weights, {}, 'UI reset clears all weights');
    for (const eye of report.steps
      .at(-1)
      .eyeNodes.filter((x) => x.name.startsWith('FACS_EyePivot_')))
      assert.deepEqual(eye.quaternion, [0, 0, 0, 1], 'UI reset restores eye orientation');
  } else if (process.env.FACS_AUDIT_NEUTRAL === '1') {
    await clear();
    await capture('neutral');
  } else if (cases) {
    for (const code of cases) {
      assert.match(code, /^AU\d+$/);
      await clear();
      if (!(await add(code))) {
        report.steps.push({ name: code, unavailable: true });
        continue;
      }
      await set(code, 100);
      await capture(code.toLowerCase() + '-100');
    }
  } else {
    await clear();
    await capture('neutral');
    await add('AU12');
    for (const val of [0, 25, 50, 75, 100]) {
      await set('AU12', val);
      await capture('au12-' + val);
    }
    for (const code of ['AU4', 'AU5', 'AU26', 'AU43']) {
      await clear();
      if (!(await add(code))) {
        report.steps.push({ name: code, unavailable: true });
        continue;
      }
      await set(code, 100);
      await capture(code.toLowerCase() + '-100');
    }
    await clear();
    for (const code of ['AU6', 'AU12', 'AU26']) {
      assert.ok(await add(code));
      await set(code, 100);
    }
    await capture('au6-au12-au26-100');
  }
  report.completedAt = new Date().toISOString();
  report.result = 'CAPTURED';
} catch (e) {
  report.error = String(e.stack || e);
  report.result = 'FAILED';
  console.error(report.error);
  if (cdp) await shot('failure').catch(() => {});
  process.exitCode = 1;
} finally {
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}
