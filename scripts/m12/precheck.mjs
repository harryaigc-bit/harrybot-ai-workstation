// Read-only M12 A00 precheck: sealed ancestry, design authority, runtime inventory and M11 packages.
// Run: pnpm --filter @hairuibo/workflow-production exec node --import tsx ../../scripts/m12/precheck.mjs
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { verifyWorkflowPackage } from '../../packages/workflow-production/src/package-verifier.ts';

const root = resolve(import.meta.dirname, '../..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const M11_SEAL = 'a7acea5a5ca25bbdeef2569d6683a4a7fc1aa5f1';
const M10_SEAL = '45f129bb7fbb993a2f934d74db59713ac4910bd2';
const DESIGN_ROOT =
  'C:/Users/MECHREVO/AppData/Roaming/Open Design/namespaces/release-stable-win/data/projects/6bae1512-840e-4d80-b926-c17eeaedd9a4';
const DESIGN = {
  'm12-comfyui-handoff.md': '03bdcd101f1710254227aede2eab44ded16389fbf3b6eb197eb2a84d39760aaa',
  'comfyui.html': 'ae0194c2f5a5fdab77eb61a389ddc75df62fde2df6c955165ee5877a8b8d469e',
};
const SCREENSHOTS = [
  'm12-1-connection.png',
  'm12-2-mirror.png',
  'm12-3-import.png',
  'm12-4-results.png',
  'm12-5-sizes.png',
  'm12-6-button.png',
];
const AUTHORITY = {
  'docs/m12/M12_MASTER_INSTRUCTION_EN.txt':
    '7bf78c0b025c35086f95f335552ce4199578e131f9644494c697b137ee0b0e0a',
  'docs/m12/M12_DESIGN_GATE_SUPPLEMENT_EN.txt':
    '4ae6dc00e07c46fe3d0a666a24ce81e4dcacaf34b38870f83bb2711a1c99c6f1',
};
const M11_PACKAGES = resolve(root, '../hairuibo-m11/.tmp/m11/electron-runtime/run-2lzcOR/exports');

const evidence = { generatedAt: new Date().toISOString(), checks: {} };

// Git ancestry and seal tags
const seals = {
  'm11-final': git('rev-parse', 'm11-final^{}'),
  'M11-FINAL-SEALED': git('rev-parse', 'M11-FINAL-SEALED^{}'),
  'm10-final': git('rev-parse', 'm10-final^{}'),
};
assert.equal(seals['m11-final'], M11_SEAL);
assert.equal(seals['M11-FINAL-SEALED'], M11_SEAL);
assert.equal(seals['m10-final'], M10_SEAL);
execFileSync('git', ['merge-base', '--is-ancestor', M11_SEAL, 'HEAD'], { cwd: root });
execFileSync('git', ['merge-base', '--is-ancestor', M10_SEAL, M11_SEAL], { cwd: root });
evidence.checks.git = {
  branch: git('branch', '--show-current'),
  head: git('rev-parse', 'HEAD'),
  seals,
  m11SealIsAncestorOfHead: true,
  m10SealIsAncestorOfM11: true,
  m12TagsPresent: git('tag', '--list', '*m12*', '*M12*') || null,
};
assert.equal(evidence.checks.git.m12TagsPresent, null);

// Design authority
const design = {};
for (const [name, expected] of Object.entries(DESIGN)) {
  const actual = sha256(join(DESIGN_ROOT, name));
  assert.equal(actual, expected, name);
  design[name] = actual;
}
for (const name of SCREENSHOTS)
  design[`screenshots/${name}`] = sha256(join(DESIGN_ROOT, 'screenshots', name));
const handoffStatus = readFileSync(join(DESIGN_ROOT, 'm12-comfyui-handoff.md'), 'utf8').split(
  '\n',
)[2];
evidence.checks.design = { root: DESIGN_ROOT, files: design, handoffStatusLine: handoffStatus };
const authority = {};
for (const [path, expected] of Object.entries(AUTHORITY)) {
  const actual = sha256(resolve(root, path));
  assert.equal(actual, expected, path);
  authority[path] = actual;
}
evidence.checks.authority = authority;

// Runtime inventory
const electronPackage = JSON.parse(
  readFileSync(resolve(root, 'apps/desktop/node_modules/electron/package.json'), 'utf8'),
);
const electronTypes = readFileSync(
  resolve(root, 'apps/desktop/node_modules/electron/electron.d.ts'),
  'utf8',
);
const browserWindow = readFileSync(
  resolve(root, 'apps/desktop/src/main/browser-window.ts'),
  'utf8',
);
const app = readFileSync(resolve(root, 'apps/desktop/src/renderer/App.tsx'), 'utf8');
const navLabels = [...app.matchAll(/\{ id: '([^']+)', label: '([^']+)' \}/gu)].map((m) => ({
  id: m[1],
  label: m[2],
}));
evidence.checks.runtime = {
  electronVersion: electronPackage.version,
  webContentsViewDeclared: /class WebContentsView extends View/u.test(electronTypes),
  mainWindowSecurity: {
    contextIsolation: /contextIsolation: true/u.test(browserWindow),
    sandbox: /sandbox: true/u.test(browserWindow),
    nodeIntegrationDisabled: /nodeIntegration: false/u.test(browserWindow),
    webviewTagDisabled: /webviewTag: false/u.test(browserWindow),
  },
  minWindow: browserWindow
    .match(/minWidth: (\d+),\s*minHeight: (\d+)/u)
    ?.slice(1)
    .map(Number),
  u1NavItems: navLabels,
  globalSettingsEntryPresent: navLabels.some((item) => item.label === '总设置'),
};
assert.equal(evidence.checks.runtime.webContentsViewDeclared, true);
assert.ok(Object.values(evidence.checks.runtime.mainWindowSecurity).every(Boolean));

// Existing ComfyUI endpoint configuration in production source
const sourceFiles = git('ls-files', 'apps', 'packages')
  .split('\n')
  .filter((path) => /\.(ts|tsx|prisma|sql)$/u.test(path) && !/\.test\./u.test(path));
const endpointHits = sourceFiles.filter((path) =>
  /comfy[\w-]*(url|endpoint|address|host|origin)|set\.comfy|COMFYUI_(URL|ENDPOINT)/iu.test(
    readFileSync(resolve(root, path), 'utf8'),
  ),
);
evidence.checks.existingComfyEndpointConfig = {
  filesScanned: sourceFiles.length,
  hits: endpointHits,
};

// Physical M11 directory packages through the public verifier
const packages = [];
for (const name of readdirSync(M11_PACKAGES)) {
  const location = join(M11_PACKAGES, name);
  const result = await verifyWorkflowPackage(location);
  const manifest = JSON.parse(readFileSync(join(location, 'manifest.json'), 'utf8'));
  const workflows = result.files.filter((file) =>
    /^workflows\/[^/]+\/workflow\.json$/u.test(file.path),
  );
  const graphFormats = workflows.map((file) => {
    const graph = JSON.parse(readFileSync(join(location, file.path), 'utf8'));
    return Array.isArray(graph.nodes) && Array.isArray(graph.links) ? 'COMFYUI_UI' : 'OTHER';
  });
  packages.push({
    name,
    exportId: result.exportId,
    manifestHashSha256: result.manifestHashSha256,
    checksumsHashSha256: result.checksumsHashSha256,
    payloadFiles: result.files.length,
    workflowCount: workflows.length,
    graphFormats: [...new Set(graphFormats)],
    inputMedia: result.files
      .filter((file) => file.path.startsWith('inputs/'))
      .map((file) => file.path),
    liveTargetLoad: manifest.liveTargetLoad ?? manifest.validation?.liveTargetLoad ?? null,
  });
}
evidence.checks.m11Packages = { root: M11_PACKAGES, verifier: 'verifyWorkflowPackage', packages };
assert.equal(packages.length, 5);

// Reachability probe only; never starts or changes a ComfyUI instance
const probes = {};
for (const port of [8188, 8189, 8000]) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/`, {
      signal: AbortSignal.timeout(3000),
    });
    probes[port] = response.status;
  } catch {
    probes[port] = 'UNREACHABLE';
  }
}
evidence.checks.comfyProbe = probes;
evidence.checks.d_comfyword_present = existsSync('D:/comfyword/3.0.0');

evidence.pass = true;
const out = resolve(root, '.tmp/m12/artifacts');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'a00-precheck-evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
console.log(JSON.stringify(evidence, null, 2));
