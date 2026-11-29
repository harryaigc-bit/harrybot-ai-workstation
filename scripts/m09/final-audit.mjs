import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const baseline = '9b5b0a1f242eae2d24ed529880a96aaf71c48970';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true }).trim();
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
assert.equal(git('rev-parse', 'm08-final^{}'), baseline);
assert.equal(git('branch', '--show-current'), 'integration/m09');
assert.equal(git('tag', '--list', '*m09*'), '');
git('merge-base', '--is-ancestor', baseline, 'HEAD');
const pin = JSON.parse(readFileSync('metadata/M09_CORE_DEPENDENCY.json', 'utf8'));
assert.equal(sha(pin.npmArchive.path), pin.npmArchive.sha256);
assert.equal(sha(pin.sourceArchive.file), pin.sourceArchive.sha256);
const coreBaseline = 'D:/hairuibo-worktrees/hairuibo-director-core-h04';
assert.equal(git('-C', coreBaseline, 'rev-parse', 'HEAD'), pin.baseline.sourceCommit);
assert.equal(git('-C', coreBaseline, 'status', '--porcelain'), '');
assert.equal(
  sha(resolve(coreBaseline, '.tmp/h04/hairuibo-director-core-v2.1.1.zip')),
  pin.baseline.sourceArchive.sha256,
);
assert.equal(git('-C', pin.compatibility.worktree, 'rev-parse', 'HEAD'), pin.sourceCommit);
assert.equal(git('-C', pin.compatibility.worktree, 'status', '--porcelain'), '');
const files = git(
  'ls-files',
  '--cached',
  '--others',
  '--exclude-standard',
  'apps',
  'packages',
  'scripts',
).split('\n');
const production = files.filter(
  (file) => /\.(ts|tsx|mjs|cjs)$/.test(file) && !/(?:\.test\.|\/tests\/|\/testing\/)/.test(file),
);
const privateImports = production.flatMap((file) => {
  const text = readFileSync(file, 'utf8');
  return [...text.matchAll(/['"]@prompt-skills\/h3-prompt-director\/[^'"]+['"]/g)].map((match) => ({
    file,
    import: match[0],
  }));
});
assert.deepEqual(privateImports, []);
const changes = git('diff', '--name-only', baseline).split('\n');
const migrations = changes.filter(
  (file) =>
    /packages\/database\/src\/migrations\//.test(file) && !/\.test\.|\.native\.test\./.test(file),
);
assert.deepEqual(migrations.sort(), [
  'packages/database/src/migrations/builtin-migrations.ts',
  'packages/database/src/migrations/m09-prompt-workspace-migration.ts',
]);
const newFiles = [
  ...new Set([
    ...git('diff', '--diff-filter=A', '--name-only', baseline).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ]),
].filter((file) => /^(apps|packages|scripts)\/.*\.(ts|tsx|mjs|cjs)$/.test(file));
for (const file of newFiles)
  assert.ok(
    readFileSync(file, 'utf8').trimEnd().split('\n').length < 300,
    `${file} must stay under 300 lines`,
  );
assert.deepEqual(
  changes.filter((file) => /^(apps|packages)\/.*(?:m10|m14)/i.test(file)),
  [],
);
git('diff', '--check');
const proof = {
  pass: true,
  branch: 'integration/m09',
  m08Final: baseline,
  sealedCoreBaseline: pin.baseline.sourceCommit,
  installedCoreCommit: pin.sourceCommit,
  installedZipSha256: pin.sourceArchive.sha256,
  installedNpmSha256: pin.npmArchive.sha256,
  privateCoreImports: 0,
  historicalMigrationDefinitionsChanged: false,
  appendedMigration: 'm09_a10_prompt_workspace',
  newSourceFilesChecked: newFiles.length,
  m09FinalTagsCreated: false,
  m10ScopeLeak: false,
  m14ScopeLeak: false,
};
writeFileSync(resolve('.tmp/m09/artifacts/a14-final-audit.json'), JSON.stringify(proof, null, 2));
console.log(JSON.stringify(proof));
