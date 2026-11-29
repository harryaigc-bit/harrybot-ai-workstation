// Read-only M12 persistence/history audit: what changed since the sealed M11 baseline.
// Run from the repository root: node scripts/m12/persistence-audit.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const seal = git('rev-parse', 'm11-final^{}');
assert.equal(seal, 'a7acea5a5ca25bbdeef2569d6683a4a7fc1aa5f1');
assert.equal(git('rev-parse', 'M11-FINAL-SEALED^{}'), seal);
assert.equal(git('rev-parse', 'm10-final^{}'), '45f129bb7fbb993a2f934d74db59713ac4910bd2');
execFileSync('git', ['merge-base', '--is-ancestor', seal, 'HEAD'], { cwd: root });
const changed = git('diff', '--name-status', `${seal}..HEAD`).split('\n').filter(Boolean);
const paths = changed.map((line) => line.split('\t').at(-1));
const forbidden = paths.filter((path) =>
  /^(?:packages\/database\/|packages\/(?:prompt-|portfolio-|project-core|asset-core|story-engine|character-core)|packages\/workflow-production\/|vendor\/|docs\/m(?:0\d|1[01])\/)|migration|\.prisma$|schema\.sql$/u.test(
    path,
  ),
);
const modifiedExisting = changed
  .filter((line) => line.startsWith('M\t'))
  .map((line) => line.split('\t')[1]);
const evidence = {
  generatedAt: new Date().toISOString(),
  head: git('rev-parse', 'HEAD'),
  seal,
  changedFiles: paths.length,
  forbiddenChanges: forbidden,
  modifiedExistingFiles: modifiedExisting,
  m12TagsPresent: git('tag', '--list', '*m12*', '*M12*') || null,
};
assert.deepEqual(
  forbidden,
  [],
  'M12 must not change DB, migrations, M09–M11 owners, vendor Core or sealed docs',
);
assert.equal(evidence.m12TagsPresent, null);
evidence.pass = true;
mkdirSync(join(root, '.tmp/m12/artifacts'), { recursive: true });
writeFileSync(
  join(root, '.tmp/m12/artifacts/a09-persistence-audit.json'),
  JSON.stringify(evidence, null, 2) + '\n',
);
console.log(JSON.stringify(evidence, null, 2));
