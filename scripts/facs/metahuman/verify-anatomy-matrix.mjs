/** Uses the installed GLB in isolated Electron profiles; never installs assets. */
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync, cpSync } from 'node:fs';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
const root = resolve(import.meta.dirname, '../../..');
const req = createRequire(join(root, 'apps/desktop/package.json'));
const out = resolve(root, process.env.FACS_REVIEW_OUT ?? 'docs/m14/facs-anatomy-refactor-20261106');
mkdirSync(out, { recursive: true });
const cases = [];
for (const au of ['AU25', 'AU26', 'AU27'])
  for (const value of [0, 25, 50, 75, 100])
    cases.push({ name: `${au.toLowerCase()}-${value}`, weights: { [au]: value } });
cases.push(
  { name: 'smile-open', weights: { AU12: 60, AU26: 60, AU25: 20 } },
  { name: 'smile-depress', weights: { AU12: 100, AU15: 100 } },
  { name: 'pucker-open', weights: { AU18: 100, AU22: 100, AU26: 100 } },
  { name: 'stretch-pucker', weights: { AU27: 100, AU18: 100, AU22: 100 } },
  { name: 'closed-wide-eyes', weights: { AU43: 100, AU45: 100, AU5: 100 } },
  { name: 'full-smile-open', weights: { AU12: 100, AU26: 100 } },
);
const selected = process.argv[2]
  ? cases.filter((c) => c.name === process.argv[2] || c.name.startsWith(process.argv[2] + '-'))
  : cases;
assert.ok(selected.length);
const reports = [];
for (const item of selected) {
  const label = `anatomy-final-${item.name}`;
  const result = spawnSync(
    req('electron'),
    [join(root, 'scripts/facs/metahuman/capture-candidate-review.mjs'), label],
    {
      cwd: root,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 180000,
      maxBuffer: 4 * 1024 * 1024,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        FACS_REVIEW_GLB: join(
          root,
          'apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb',
        ),
        FACS_AUDIT_PORTRAIT: '1',
        FACS_AUDIT_TEMPLE: '1',
        FACS_AUDIT_ORAL: '1',
        FACS_AUDIT_ANGLES: '[0,65]',
        FACS_AUDIT_MODES: '["surface","clay"]',
        FACS_AUDIT_PORTRAIT_WEIGHTS: JSON.stringify(item.weights),
      },
    },
  );
  writeFileSync(join(out, `${item.name}.log`), (result.stdout ?? '') + (result.stderr ?? ''));
  assert.equal(result.status, 0, `${item.name}: ${result.error ?? result.stderr}`);
  const source = join(root, '.tmp/m14/facs-diagnosis/visual-baseline', label);
  const report = JSON.parse(readFileSync(join(source, 'report.json'), 'utf8'));
  assert.equal(report.result, 'CAPTURED');
  assert.deepEqual(report.browserErrors, []);
  for (const angle of [0, 65])
    for (const mode of ['surface', 'clay'])
      cpSync(
        join(source, `temple-${angle}-${mode}.png`),
        join(out, `${item.name}-${angle}-${mode}.png`),
      );
  cpSync(join(source, 'report.json'), join(out, `${item.name}.json`));
  const g = report.oralGeometry;
  const corners = ['left', 'right'].map((side) => (g.posed[side][1] - g.neutral[side][1]) * 1000);
  reports.push({
    name: item.name,
    weights: item.weights,
    asset: report.asset,
    browserErrors: report.browserErrors,
    chinDeltaMm: g.chinDeltaMm,
    chinRetreatToDownRatio: g.chinRetreatToDownRatio,
    cornerDropMm: corners,
    cornerFollow: corners.map((y) => (g.chinDeltaMm[1] ? y / g.chinDeltaMm[1] : null)),
    upperIncisorRevealMm: g.upperIncisorRevealMm,
    mouthHeightMm: g.mouthHeightMm,
    reversedNeckTriangles: g.reversedNeckTriangles,
    reversedFlankTriangles: g.reversedFlankTriangles,
    chinRepair: g.chinRepair,
    solver: report.facialResponse.solver,
    effective: report.facialResponse.effective,
  });
  writeFileSync(
    join(out, selected.length === 1 ? `${item.name}-summary.json` : 'visual-matrix.json'),
    JSON.stringify(reports, null, 2),
  );
  console.log(
    JSON.stringify({
      name: item.name,
      chin: g.chinDeltaMm,
      corners,
      flips: [g.reversedNeckTriangles, g.reversedFlankTriangles],
    }),
  );
  assert.equal(g.reversedNeckTriangles, 0, `${item.name}: neck orientation`);
  assert.equal(g.reversedFlankTriangles, 0, `${item.name}: mandibular flank orientation`);
  if (/^au(?:25|26|27)-/.test(item.name))
    assert.ok(Math.abs(g.upperIncisorRevealMm - 1.8) < 0.02, `${item.name}: upper incisor reveal`);
  if (/^au(?:26|27)-/.test(item.name) && !item.name.endsWith('-0')) {
    assert.ok(g.chinRetreatToDownRatio <= 0.12, `${item.name}: chin travel`);
    for (const y of corners)
      assert.ok(
        y / g.chinDeltaMm[1] >= 0.4 && y / g.chinDeltaMm[1] <= 0.45,
        `${item.name}: corner follow`,
      );
  }
}
