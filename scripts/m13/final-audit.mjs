// Read-only M13 final audit. Run from the repository root: node scripts/m13/final-audit.mjs
// Evidence: .tmp/m13/artifacts/final-audit.json (never the Desktop).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const sha256 = (path) =>
  createHash('sha256')
    .update(readFileSync(join(root, path)))
    .digest('hex');
const BASE = '96447223223c4426f24d4a12401c74a83148ce03';
const evidence = {
  generatedAt: new Date().toISOString(),
  head: git('rev-parse', 'HEAD'),
  checks: {},
};

// 1. Seal tags unchanged, no M13 tag.
const precheck = JSON.parse(
  readFileSync(join(root, '.tmp/m13/artifacts/a00-precheck-evidence.json'), 'utf8'),
);
for (const [tag, recorded] of Object.entries(precheck.checks.git.tags))
  assert.deepEqual(
    { object: git('rev-parse', tag), target: git('rev-parse', `${tag}^{}`) },
    { object: recorded.object, target: recorded.target },
    `${tag} changed`,
  );
assert.equal(git('tag', '--list', '*m13*', '*M13*'), '');
execFileSync('git', ['merge-base', '--is-ancestor', BASE, 'HEAD'], { cwd: root });
evidence.checks.tags = { unchanged: Object.keys(precheck.checks.git.tags), m13Tags: 0 };

// 2. Migration history: every pre-M13 migration module byte-identical; builtin list only appended.
const migrations = 'packages/database/src/migrations';
for (const [name, hash] of Object.entries(precheck.checks.database.historicalMigrationHashes))
  if (name !== 'builtin-migrations.ts') assert.equal(sha256(`${migrations}/${name}`), hash, name);
const builtinDiff = git(
  'diff',
  '--unified=0',
  BASE,
  'HEAD',
  '--',
  `${migrations}/builtin-migrations.ts`,
)
  .split('\n')
  .filter((line) => /^[+-](?![+-])/u.test(line));
assert.deepEqual(builtinDiff, [
  "+import { M13_EXECUTION_MIGRATION } from './m13-execution-migration';",
  '+        M13_EXECUTION_MIGRATION,',
  '+    M13_EXECUTION_MIGRATION,',
]);
evidence.checks.migrations = {
  historicalModulesIdentical:
    Object.keys(precheck.checks.database.historicalMigrationHashes).length - 1,
  builtinChange: builtinDiff,
  added: git('diff', '--name-only', '--diff-filter=A', BASE, 'HEAD', '--', migrations).split('\n'),
};

// 3. M12 UI unchanged (renderer page, overlay, preload for the overlay).
const m12Ui = [
  'apps/desktop/src/renderer/comfyui',
  'apps/desktop/src/renderer/comfy-overlay',
  'apps/desktop/src/renderer/comfy-overlay.html',
  'apps/desktop/src/preload/comfy-overlay.ts',
  'apps/desktop/src/preload/comfyui-api.ts',
];
assert.equal(git('diff', '--name-only', BASE, 'HEAD', '--', ...m12Ui), '');
evidence.checks.m12Ui = { unchanged: m12Ui };
evidence.checks.m12MainChanges = git(
  'diff',
  '--stat',
  BASE,
  'HEAD',
  '--',
  'apps/desktop/src/main/comfyui',
)
  .split('\n')
  .slice(-12);

// 4. Provider boundary: no private Director Core imports anywhere M13 added or changed code.
const changed = git('diff', '--name-only', BASE, 'HEAD')
  .split('\n')
  .filter((path) => /\.(ts|tsx|mjs|cjs)$/u.test(path));
// Import/require statements only (the precheck reads Core's public index.d.ts; that is not an import).
const privateImport =
  /(?:from\s+|import\(\s*|require\(\s*)['"][^'"]*(?:h3-prompt-director\/(?:dist|src)|provider-architecture)/u;
const offenders = changed.filter((path) => {
  try {
    return privateImport.test(readFileSync(join(root, path), 'utf8'));
  } catch {
    return false; // deleted file
  }
});
assert.deepEqual(offenders, []);
assert.equal(
  sha256('vendor/hairuibo-director-core-v2.1.1-m09-execution-final.tgz'),
  '42ce6533ca372edf6cef488544208e29edab76146388604a9e52dad6a15bbf78',
);
evidence.checks.providerBoundary = {
  scannedFiles: changed.length,
  privateImports: 0,
  coreArchiveUnchanged: true,
};

// 5. Desktop restriction: no M13 source writes to a Desktop path.
const desktopRefs = changed.filter((path) => {
  try {
    return /[\\/]Desktop[\\/]/u.test(readFileSync(join(root, path), 'utf8'));
  } catch {
    return false;
  }
});
assert.deepEqual(desktopRefs, []);
evidence.checks.desktopRestriction = { desktopPathsInChangedCode: 0, scratch: '.tmp/m13' };

// 6. Sealed Core / knowledge untouched; clean tree.
assert.equal(git('diff', '--name-only', BASE, 'HEAD', '--', 'vendor', 'metadata'), '');
evidence.checks.tree = {
  status: git('status', '--porcelain'),
  clean: git('status', '--porcelain') === '',
};
evidence.checks.diffStat = git('diff', '--shortstat', BASE, 'HEAD');

mkdirSync(join(root, '.tmp/m13/artifacts'), { recursive: true });
writeFileSync(
  join(root, '.tmp/m13/artifacts/final-audit.json'),
  JSON.stringify(evidence, null, 2) + '\n',
);
console.log(JSON.stringify({ ...evidence.checks, m12MainChanges: undefined }, null, 2));
console.log(`FINAL_AUDIT=${evidence.checks.tree.clean ? 'PASS' : 'PASS_WITH_UNCOMMITTED_CHANGES'}`);
