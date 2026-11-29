import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const base = '60c6a4e9e6383fe2755058f3de5276f7d20b3710';
const coreHead = '2df804412b0e81545490d063aab87f96df449896';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true }).trim();
const hash = (value) => createHash('sha256').update(value).digest('hex');
const sha = (path) => hash(readFileSync(path));
assert.equal(git('branch', '--show-current'), 'integration/m10');
assert.equal(git('rev-parse', 'm09-final^{}'), base);
assert.equal(git('rev-parse', 'M09-FINAL-SEALED^{}'), base);
assert.equal(git('rev-parse', 'm08-final^{}'), '9b5b0a1f242eae2d24ed529880a96aaf71c48970');
git('merge-base', '--is-ancestor', base, 'HEAD');
const initial = JSON.parse(readFileSync('.tmp/m10/artifacts/initial-baseline.json', 'utf8'));
for (const [tag, expected] of Object.entries(initial.tags)) {
  assert.equal(git('rev-parse', tag), expected.object);
  assert.equal(git('rev-parse', `${tag}^{}`), expected.commit);
}
assert.equal(git('tag', '--list', 'm10-final', 'M10-FINAL-SEALED'), '');
const pinPath = 'metadata/M09_CORE_DEPENDENCY.json';
assert.equal(git('diff', base, '--', pinPath), '');
const pin = JSON.parse(readFileSync(pinPath, 'utf8'));
assert.equal(pin.sourceCommit, coreHead);
assert.equal(
  sha(pin.sourceArchive.file),
  '2b1ad8d87511d75182c6bd43c6c63a39ef2449ede4d83688e9960c6f9b6dba2d',
);
assert.equal(
  sha(pin.npmArchive.path),
  '42ce6533ca372edf6cef488544208e29edab76146388604a9e52dad6a15bbf78',
);
assert.equal(git('-C', pin.compatibility.worktree, 'rev-parse', 'HEAD'), coreHead);
assert.equal(git('-C', pin.compatibility.worktree, 'status', '--porcelain'), '');
for (const path of [
  'apps/desktop/package.json',
  'packages/prompt-engine/package.json',
  'packages/prompt-domain/package.json',
]) {
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  assert.ok(
    manifest.dependencies['@prompt-skills/h3-prompt-director'].endsWith(
      '/hairuibo-director-core-v2.1.1-m09-execution-final.tgz',
    ),
  );
}
assert.equal(
  JSON.parse(readFileSync('packages/prompt-workspace/package.json', 'utf8')).dependencies[
    '@hairuibo/prompt-engine'
  ],
  'workspace:*',
);
const migrationRoot = 'packages/database/src/migrations/';
const oldMigrations = git('ls-tree', '-r', '--name-only', base, '--', migrationRoot)
  .split('\n')
  .filter((path) => path && !path.endsWith('builtin-migrations.ts'));
for (const path of oldMigrations)
  assert.equal(
    hash(readFileSync(path)),
    hash(execFileSync('git', ['show', `${base}:${path}`], { windowsHide: true })),
  );
const builtin = migrationRoot + 'builtin-migrations.ts';
const withoutAdditions = readFileSync(builtin, 'utf8')
  .split(/\r?\n/)
  .filter((line) => !line.includes('M10_PORTFOLIO_'))
  .join('\n')
  .replace(
    /return \[\s*\.\.\.PROJECT_MIGRATIONS,\s*M09_PROMPT_WORKSPACE_MIGRATION,\s*\];/,
    'return [...PROJECT_MIGRATIONS, M09_PROMPT_WORKSPACE_MIGRATION];',
  );
assert.equal(
  withoutAdditions,
  execFileSync('git', ['show', `${base}:${builtin}`], {
    encoding: 'utf8',
    windowsHide: true,
  }).replaceAll('\r\n', '\n'),
);
const files = [
  ...new Set(
    git(
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      'apps',
      'packages',
      'scripts',
    ).split('\n'),
  ),
].filter(Boolean);
const source = files.filter((path) => /\.(ts|tsx|mjs|cjs)$/.test(path));
const privateImports = source.flatMap((path) =>
  [
    ...readFileSync(path, 'utf8').matchAll(/['"]@prompt-skills\/h3-prompt-director\/[^'"]+['"]/g),
  ].map((match) => ({ path, import: match[0] })),
);
assert.deepEqual(privateImports, []);
const added = [
  ...new Set([
    ...git('diff', '--diff-filter=A', '--name-only', base).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ]),
].filter((path) => /^(apps|packages|scripts)\/.*\.(ts|tsx|mjs|cjs|css|ps1)$/.test(path));
for (const path of added)
  assert.ok(
    readFileSync(path, 'utf8').trimEnd().split('\n').length < 300,
    `${path} must stay below300 lines`,
  );
const renderer = files.filter(
  (path) =>
    path.startsWith('apps/desktop/src/renderer/portfolio/') &&
    !/test|fixture/.test(path) &&
    /\.(ts|tsx|css)$/.test(path),
);
for (const path of renderer) {
  const text = readFileSync(path, 'utf8');
  assert.ok(
    !/localStorage|sessionStorage|window\.name|window\.OdPF|postMessage|<iframe|PROTOTYPE ONLY/.test(
      text,
    ),
    `Prototype mechanism: ${path}`,
  );
  assert.ok(
    !/from ['"](?:node:|better-sqlite3|@prompt-skills)/.test(text),
    `Renderer runtime boundary: ${path}`,
  );
  assert.ok(!/超过15秒|max=['"]15['"]/.test(text), `Business duration hard cap: ${path}`);
}
const changed = git('diff', '--name-only', base).split('\n');
assert.deepEqual(
  changed.filter((path) => /^(apps|packages)\/.*(?:m11|m14|comfyui|cloud-gpu)/i.test(path)),
  [],
);
assert.deepEqual(
  changed.filter((path) => /knowledge|h3-prompt-director.*\.tgz|M09_CORE_DEPENDENCY/.test(path)),
  [],
);
const production = files.filter(
  (path) => path.startsWith('packages/portfolio-production/src/') && /\.(ts|mts)$/.test(path),
);
assert.ok(
  production.every(
    (path) =>
      !/new (?:PromptSkillEngine|DirectorPlanner)|function (?:planDirector|translatePrompt)/.test(
        readFileSync(path, 'utf8'),
      ),
  ),
);
git('diff', '--check');
const runtime = JSON.parse(
  readFileSync('.tmp/m10/artifacts/a14-electron-runtime-proof.json', 'utf8'),
);
const native = JSON.parse(readFileSync('.tmp/m10/artifacts/a14-native-proof.json', 'utf8'));
assert.equal(runtime.pass, true);
assert.equal(native.pass, true);
assert.equal(
  runtime.projectId,
  JSON.parse(readFileSync('.tmp/m10/artifacts/a14-runtime-config.json', 'utf8')).project.id,
);
for (const name of ['pageErrors', 'consoleErrors', 'fatalErrors']) assert.equal(runtime[name], 0);
assert.equal(runtime.liveProviderExecution, 'NOT_EXECUTED_CREDENTIALS_UNAVAILABLE');
assert.ok(
  runtime.canonicalPrompt.history.core.versions.some(
    (version) => version.legacyVersion.creation.userEdited && version.prompt.includes('人工保留'),
  ),
);
const result = {
  pass: true,
  sourceHead: git('rev-parse', 'HEAD'),
  baseline: base,
  historicalTagsUnchanged: Object.keys(initial.tags).length,
  oldMigrationFilesUnchanged: oldMigrations.length,
  appendOnlyMigrations: true,
  coreSourceHead: coreHead,
  coreZipSha256: pin.sourceArchive.sha256,
  coreTgzSha256: pin.npmArchive.sha256,
  privateCoreImports: 0,
  duplicateDirectorLogic: false,
  promptToPromptTranslation: false,
  prototypeStorage: false,
  m11ScopeLeak: false,
  m14ScopeLeak: false,
  liveProviderExecution: runtime.liveProviderExecution,
};
writeFileSync('.tmp/m10/artifacts/a14-final-audit.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
