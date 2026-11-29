// Read-only reconciliation of final documents, process witnesses and actual package bytes.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, lstatSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve, join, sep } from 'node:path';
const root = resolve(import.meta.dirname, '../..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const json = (path) => JSON.parse(read(path));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const final = process.argv.includes('--final');
const regression = json('.tmp/m11/artifacts/a11-regression-results.json');
const runtime = json('.tmp/m11/artifacts/a10-runtime-proof.json');
const native = json('.tmp/m11/artifacts/a10-native-runtime-audit.json');
const historical = json('.tmp/m11/artifacts/a11-final-audit.json');
const visual = json('.tmp/m11/artifacts/a11-visual-runtime-proof.json');
const manual = json('.tmp/m11/artifacts/a11-manual-ui-inspection.json');
for (const evidence of [regression, runtime, native, historical, visual])
  assert.equal(evidence.pass, true);
for (const name of [
  'a11-workspace-final',
  'a11-core-tests',
  'a11-core-types',
  'a11-core-lint',
  'a11-format-final',
  'a12-native-reinspection',
  'a12-preservation',
  'a12-format',
])
  assert.equal(Number(read(`.tmp/m11/logs/${name}.exit.txt`).trim()), 0, name);
assert.equal(regression.workspace.total, regression.workspace.passed);
assert.equal(regression.workspace.cached, 0);
assert.equal(regression.core.failed, 0);
assert.equal(runtime.nativeDialogSubstitution, false);
assert.equal(runtime.actualProductionMainPreloadRenderer, true);
assert.equal(runtime.testOnly, true);
assert.equal(runtime.liveComfyUI, 'NOT_TESTED');
assert.equal(native.projects.length, 3);
for (const project of native.projects) {
  assert.equal(project.integrity, 'ok');
  assert.equal(project.foreignKeyErrors, 0);
  assert.equal(project.portfolioUnchanged, true);
  assert.equal(project.promptUnchanged, true);
}
assert.equal(native.appDatabases.length, 2);
assert.ok(
  native.appDatabases.every(
    (db) => db.integrity === 'ok' && db.foreignKeyErrors === 0 && db.workflowTables === 0,
  ),
);
assert.equal(historical.unchangedTagObjects, 36);
assert.equal(historical.noM11Tags, true);
assert.equal(visual.views.length, 6);
assert.equal(manual.inspected.length, 6);
assert.equal(manual.formalDesignApproval, 'UNVERIFIED');
const documents = [
  'M11_COMPLETION_REPORT.md',
  'M11_FINAL_REGRESSION_REPORT.md',
  'M11_EXPORT_PACKAGE_CONTRACT.md',
  'M11_OPEN_DESIGN_UI_ACCEPTANCE.md',
  'M11_STAGE_LEDGER.md',
  'A12_REPORT.md',
];
const contents = Object.fromEntries(documents.map((name) => [name, read(`docs/m11/${name}`)]));
const completion = contents['M11_COMPLETION_REPORT.md'];
assert.ok(completion.includes(`${regression.workspace.passed}/${regression.workspace.total}`));
assert.ok(completion.includes(`${regression.core.passed}/${regression.core.total}`));
for (let n = 1; n <= 18; n++)
  assert.match(completion, new RegExp(`\\|\\s*${String(n).padStart(2, '0')}\\s*\\|`));
const yes = [
  'PRECHECK_PASS',
  'TEMPLATE_IMPORT_PASS',
  'TEMPLATE_MAPPING_REUSE_PASS',
  'PORTFOLIO_SCOPE_PASS',
  'MOVIE_ACT_PASS',
  'SHORT_DRAMA_EPISODE_PASS',
  'LONG_BUSINESS_SEGMENT_PASS',
  'PARTIAL_EXPORT_PASS',
  'MODEL_OVERRIDE_ISOLATION_PASS',
  'CAPABILITY_VALIDATION_PASS',
  'PACKAGE_REAL_ASSETS_PASS',
  'PACKAGE_HASH_PASS',
  'COMFYUI_FORMAT_VALIDATED',
  'EXPORT_RECORDS_PASS',
  'PROJECT_SCOPE_PASS',
  'IPC_SECURITY_PASS',
  'CHINESE_UI_PASS',
  'ELECTRON_RUNTIME_PASS',
  'FULL_TEST_PASS',
  'TYPECHECK_PASS',
  'BUILD_PASS',
  'PRETTIER_PASS',
  'DB_INTEGRITY_PASS',
  'HISTORICAL_TAGS_UNCHANGED',
  'HISTORICAL_MIGRATIONS_UNCHANGED',
];
const flags = Object.fromEntries(yes.map((name) => [`M11_${name}`, 'YES']));
Object.assign(flags, {
  M11_LINT_ERRORS: '0',
  M11_LINT_WARNINGS: '0',
  M11_M09_M10_REGRESSION: '0',
  M11_CLOUD_EXECUTION_IMPLEMENTED: 'NO',
  M11_FINAL_SEAL_AUTHORIZED: 'NO',
  LIVE_COMFYUI_LOAD_EXECUTION: 'NOT_TESTED',
  LIVE_VENDOR_GENERATION: 'NOT_EXECUTED',
  OPEN_DESIGN_FORMAL_APPROVAL: 'UNVERIFIED',
});
for (const [name, value] of Object.entries(flags))
  assert.match(completion, new RegExp(`^${name}=${value}$`, 'm'));
assert.ok(contents['M11_OPEN_DESIGN_UI_ACCEPTANCE.md'].includes('Not all 24 screenshots'));
assert.ok(completion.includes('61s Shot'));
assert.ok(contents['M11_EXPORT_PACKAGE_CONTRACT.md'].includes('directory package'));
const isolated = realpathSync(resolve(root, '.tmp/m11/electron-runtime'));
const packages = [];
function inspect(location, expected) {
  const directory = realpathSync(location);
  assert.ok(directory.startsWith(isolated + sep));
  assert.equal(hash(readFileSync(join(directory, 'manifest.json'))), expected.manifestHashSha256);
  assert.equal(hash(readFileSync(join(directory, 'checksums.json'))), expected.checksumsHashSha256);
  const checksums = JSON.parse(readFileSync(join(directory, 'checksums.json'), 'utf8'));
  const found = new Set();
  function walk(path, prefix = '') {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const file = join(path, entry.name),
        relative = prefix + entry.name;
      assert.equal(lstatSync(file).isSymbolicLink(), false);
      assert.ok(realpathSync(file).startsWith(directory + sep));
      if (entry.isDirectory()) walk(file, relative + '/');
      else {
        assert.ok(entry.isFile());
        found.add(relative);
      }
    }
  }
  walk(directory);
  assert.ok(found.delete('checksums.json'));
  for (const file of checksums.files) {
    assert.ok(
      !file.path.includes('\\') &&
        !file.path.split('/').some((part) => !part || part === '.' || part === '..'),
    );
    const path = resolve(directory, file.path);
    assert.ok(path.startsWith(directory + sep));
    assert.ok(found.delete(file.path));
    const bytes = readFileSync(path);
    assert.equal(bytes.length, file.sizeBytes);
    assert.equal(hash(bytes), file.hashSha256);
  }
  assert.equal(found.size, 0);
  assert.equal(checksums.files.length + 1, expected.fileCount);
  const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
  assert.equal(manifest.exportId, expected.exportId);
  assert.equal(manifest.liveTargetLoad, 'NOT_TESTED');
  assert.equal(manifest.cloudExecutionImplemented, false);
  return {
    location: directory,
    fileCount: expected.fileCount,
    manifestHashSha256: expected.manifestHashSha256,
    checksumsHashSha256: expected.checksumsHashSha256,
  };
}
assert.equal(runtime.packages.length, 5);
for (const example of runtime.packages) {
  const report = contents['M11_EXPORT_PACKAGE_CONTRACT.md'];
  for (const value of [example.exportId, example.manifestHashSha256, example.checksumsHashSha256])
    assert.ok(report.includes(value));
  packages.push({
    exportId: example.exportId,
    original: inspect(example.location, example),
    cleanCopy: inspect(example.cleanCopy, example),
  });
}
assert.equal(git('branch', '--show-current'), 'integration/m11');
git('merge-base', '--is-ancestor', historical.baseline, 'HEAD');
git('diff', '--check');
const status = git('status', '--porcelain');
if (final) {
  assert.equal(status, '');
  assert.equal(git('log', '-1', '--format=%s'), 'docs(m11-a12): final audit and handoff');
  assert.equal(historical.head, git('rev-parse', 'HEAD'));
}
const result = {
  pass: true,
  observedAt: new Date().toISOString(),
  final,
  branch: git('branch', '--show-current'),
  head: git('rev-parse', 'HEAD'),
  clean: status === '',
  baseline: historical.baseline,
  workspaceTests: regression.workspace.total,
  coreTests: regression.core.total,
  documents: Object.fromEntries(Object.entries(contents).map(([name, text]) => [name, hash(text)])),
  flags,
  packages,
  finalSealAuthorized: false,
};
writeFileSync(
  resolve(root, `.tmp/m11/artifacts/a12-handoff-${final ? 'final' : 'precommit'}.json`),
  JSON.stringify(result, null, 2) + '\n',
);
console.log(
  JSON.stringify({
    pass: result.pass,
    final,
    head: result.head,
    clean: result.clean,
    packages: packages.length,
    workspaceTests: result.workspaceTests,
    coreTests: result.coreTests,
  }),
);
