import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync, realpathSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';
const root = resolve(import.meta.dirname, '../..'),
  baseline = '45f129bb7fbb993a2f934d74db59713ac4910bd2';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const bytes = (path) => readFileSync(resolve(root, path)),
  hash = (content) => createHash('sha256').update(content).digest('hex');
const precheck = JSON.parse(bytes('.tmp/m11/artifacts/a00-precheck-evidence.json'));
assert.equal(git('branch', '--show-current'), 'integration/m11');
git('merge-base', '--is-ancestor', baseline, 'HEAD');
assert.equal(git('rev-parse', 'm10-final^{}'), baseline);
assert.equal(git('rev-parse', 'M10-FINAL-SEALED^{}'), baseline);
const tags = git('for-each-ref', 'refs/tags', '--format=%(refname) %(objectname) %(*objectname)')
  .split('\n')
  .map((line) => line.trimEnd());
assert.deepEqual(
  tags,
  precheck.tagObjects.map((line) => line.trimEnd()),
);
assert.ok(tags.every((line) => !/^refs\/tags\/.*m11/iu.test(line)));
assert.equal(
  hash(bytes('vendor/hairuibo-director-core-v2.1.1-m09-execution-final.tgz')),
  '42ce6533ca372edf6cef488544208e29edab76146388604a9e52dad6a15bbf78',
);
assert.equal(
  hash(bytes('.tmp/m09/artifacts/hairuibo-director-core-v2.1.1-m09-execution-final.zip')),
  '2b1ad8d87511d75182c6bd43c6c63a39ef2449ede4d83688e9960c6f9b6dba2d',
);
assert.equal(hash(bytes('docs/m11/M11_MASTER_INSTRUCTION_EN.txt')), precheck.specificationSha256);
git('diff', '--exit-code', baseline, '--', 'vendor', 'metadata/M09_CORE_DEPENDENCY.json');
const originalLock = execFileSync('git', ['show', `${baseline}:pnpm-lock.yaml`], {
    cwd: root,
    encoding: 'utf8',
  }),
  currentLock = bytes('pnpm-lock.yaml').toString();
// pnpm 12 stores package-manager and workspace locks as two YAML documents.
// Compare both package/snapshot tails independently, excluding workspace importer additions.
const pinnedSections = (lock) =>
  lock
    .replaceAll('\r\n', '\n')
    .split(/^---$/mu)
    .filter((document) => document.includes('\npackages:\n'))
    .map((document) => document.slice(document.indexOf('\npackages:\n')));
assert.equal(pinnedSections(originalLock).length, 2);
assert.deepEqual(pinnedSections(currentLock), pinnedSections(originalLock));
const historicalFiles = [];
for (const [name, expected] of Object.entries(precheck.historicalMigrationSha256)) {
  if (name === 'builtin-migrations.ts' || name === 'index.ts') continue; // additive owner registration; definition equality separately audited
  assert.equal(hash(bytes(`packages/database/src/migrations/${name}`)), expected);
  historicalFiles.push(name);
}
const migrationProof = JSON.parse(bytes('.tmp/m11/artifacts/a07-migration-audit.json'));
assert.ok(migrationProof.scopes.every((scope) => scope.historicalDefinitionsByteIdentical));
const fixtures = [];
for (const fixture of precheck.fixtures) {
  assert.equal(hash(readFileSync(fixture.path)), fixture.sha256);
  const copy = `packages/workflow-production/tests/fixtures/${basename(fixture.path)}.txt`;
  assert.equal(hash(bytes(copy)), fixture.sha256);
  fixtures.push({ name: basename(fixture.path), hashSha256: fixture.sha256 });
}
function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)],
  );
}
const rendererFiles = files(resolve(root, 'apps/desktop/src/renderer/workflow')).filter(
  (path) => /\.tsx?$/u.test(path) && !/\.test\./u.test(path),
);
for (const path of rendererFiles) {
  const text = readFileSync(path, 'utf8');
  assert.doesNotMatch(
    text,
    /(?:from\s*['"](?:node:|electron|better-sqlite3|@hairuibo\/(?:database|workflow-production)|@prompt-skills\/h3-prompt-director)|(?:localStorage|sessionStorage)\.|<iframe|dangerouslySetInnerHTML)/u,
  );
}
const productionFiles = [
  ...files(resolve(root, 'packages/workflow-production/src')),
  ...files(resolve(root, 'packages/workflow-domain/src')),
  ...files(resolve(root, 'apps/desktop/src/main/ipc')).filter(
    (path) => /workflow[^/\\]*\.ts$/u.test(path) && !/\.test\./u.test(path),
  ),
];
for (const path of productionFiles)
  assert.doesNotMatch(
    readFileSync(path, 'utf8'),
    /(?:from|import\s*\()\s*['"]@prompt-skills\/h3-prompt-director\//u,
  );
const sealedTrees = [];
for (const directory of [
  'D:/hairuibo-worktrees/hairuibo-m09',
  'D:/hairuibo-worktrees/hairuibo-m10',
  'D:/hairuibo-worktrees/hairuibo-director-core-m09-pacing',
]) {
  assert.equal(
    execFileSync('git', ['status', '--porcelain'], { cwd: directory, encoding: 'utf8' }).trim(),
    '',
  );
  sealedTrees.push({
    root: realpathSync(directory),
    head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim(),
    clean: true,
  });
}
assert.equal(sealedTrees[0].head, '60c6a4e9e6383fe2755058f3de5276f7d20b3710');
assert.equal(sealedTrees[1].head, baseline);
assert.equal(
  sealedTrees[2].head,
  JSON.parse(bytes('metadata/M09_CORE_DEPENDENCY.json')).sourceCommit,
);
const result = {
  pass: true,
  observedAt: new Date().toISOString(),
  branch: git('branch', '--show-current'),
  head: git('rev-parse', 'HEAD'),
  baseline,
  baselineAncestor: true,
  unchangedTagObjects: tags.length,
  noM11Tags: true,
  tgzUnchanged: true,
  zipUnchanged: true,
  pinnedDependencyPackagesAndSnapshotsUnchanged: true,
  lockHashSha256: hash(bytes('pnpm-lock.yaml')),
  historicalMigrationFilesUnchanged: historicalFiles.length,
  historicalDefinitions: migrationProof.scopes,
  genuineFixtureHashes: fixtures,
  rendererAuthorityAudit: true,
  privateCoreImports: 0,
  sealedTrees,
  finalSealAuthorized: false,
};
writeFileSync(
  resolve(root, '.tmp/m11/artifacts/a11-final-audit.json'),
  JSON.stringify(result, null, 2) + '\n',
);
console.log(JSON.stringify(result));
