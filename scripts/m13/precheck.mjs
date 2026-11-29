// Read-only M13 A00 precheck: sealed tags, baseline ancestry, public contracts, package structure
// and database migration state. Run from the repository root:
//   node scripts/m13/precheck.mjs
// Evidence is written to .tmp/m13/artifacts/a00-precheck-evidence.json (never the Desktop).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const evidence = { generatedAt: new Date().toISOString(), checks: {} };

// 1. Seal tags: tag objects and targets must equal the recorded seal evidence.
const SEALS = {
  'm09-final': [
    '3e48b3740442b3eb56837806336dc3022cc42576',
    '60c6a4e9e6383fe2755058f3de5276f7d20b3710',
  ],
  'M09-FINAL-SEALED': [
    '6c0c79de7a416a560baa6892451336730cb9b94d',
    '60c6a4e9e6383fe2755058f3de5276f7d20b3710',
  ],
  'm10-final': [
    'a98b1e9e4ff3ad233719ec5bc475a57bfe4726de',
    '45f129bb7fbb993a2f934d74db59713ac4910bd2',
  ],
  'M10-FINAL-SEALED': [
    'cef3c393fa574d245e9dd091a700398431f02bff',
    '45f129bb7fbb993a2f934d74db59713ac4910bd2',
  ],
  'm11-final': [
    '54dd3afaf3524f4d3a0b3d9d0dabfb413b40d43b',
    'a7acea5a5ca25bbdeef2569d6683a4a7fc1aa5f1',
  ],
  'M11-FINAL-SEALED': [
    'afcf2a3f5e4b3ac08a18e3abc9d3f1c00627f056',
    'a7acea5a5ca25bbdeef2569d6683a4a7fc1aa5f1',
  ],
  'm12-final': [
    '8f85023a2e4eed35f67aef15414c9fafd315e076',
    '96447223223c4426f24d4a12401c74a83148ce03',
  ],
  'M12-FINAL-SEALED': [
    '74f5a614ab1618046cb9221ebef120c7878d32cb',
    '96447223223c4426f24d4a12401c74a83148ce03',
  ],
};
const tags = {};
for (const [tag, [object, target]] of Object.entries(SEALS)) {
  const observed = {
    type: git('cat-file', '-t', tag),
    object: git('rev-parse', tag),
    target: git('rev-parse', `${tag}^{}`),
  };
  assert.deepEqual(observed, { type: 'tag', object, target }, `${tag} changed`);
  tags[tag] = observed;
}
const M12 = SEALS['m12-final'][1];
execFileSync('git', ['merge-base', '--is-ancestor', M12, 'HEAD'], { cwd: root });
for (const older of ['m11-final', 'm10-final', 'm09-final'])
  execFileSync('git', ['merge-base', '--is-ancestor', SEALS[older][1], M12], { cwd: root });
const m13Tags = git('tag', '--list', '*m13*', '*M13*');
assert.equal(m13Tags, '', 'M13 tags must not exist before final review');
evidence.checks.git = {
  branch: git('branch', '--show-current'),
  head: git('rev-parse', 'HEAD'),
  m12SealIsAncestorOfHead: true,
  sealChainAncestry: true,
  tags,
  m13TagsPresent: false,
  trackedChanges: git('status', '--porcelain', '--untracked-files=no'),
};

// 2. Authority.
evidence.checks.authority = {
  'docs/m13/M13_MASTER_INSTRUCTION_EN.txt': sha256(
    join(root, 'docs/m13/M13_MASTER_INSTRUCTION_EN.txt'),
  ),
};

// 3. Existing public contracts M13 must reuse (root exports only, no private Core paths).
const coreIndex = readFileSync(
  join(
    root,
    'packages/prompt-engine/node_modules/@prompt-skills/h3-prompt-director/dist/index.d.ts',
  ),
  'utf8',
);
const required = [
  'ProviderRegistry',
  'CapabilityRegistry',
  'ProviderResolver',
  'CapabilityValidator',
  'DefaultExecutionAdapter',
  'validateExecutionPackageForAdapter',
  'validateExecutionTransition',
  'GenerationExecutionPackage',
  'ExecutionProvider',
  'ExecutionAdapter',
];
const missing = required.filter((name) => !new RegExp(`\\b${name}\\b`).test(coreIndex));
assert.deepEqual(missing, [], `Core root exports missing: ${missing.join(', ')}`);
const engineIndex = readFileSync(join(root, 'packages/prompt-engine/src/index.ts'), 'utf8');
for (const name of [
  'createWorkspaceProviderBridge',
  'createWorkspaceExecutionAdapter',
  'resolveWorkspaceProvider',
  'buildWorkspaceExecutionPackage',
])
  assert.match(engineIndex, new RegExp(`\\b${name}\\b`));
const corePin = JSON.parse(readFileSync(join(root, 'packages/prompt-engine/package.json'), 'utf8'))
  .dependencies['@prompt-skills/h3-prompt-director'];
const coreArchive = join(root, 'vendor/hairuibo-director-core-v2.1.1-m09-execution-final.tgz');
assert.equal(
  sha256(coreArchive),
  '42ce6533ca372edf6cef488544208e29edab76146388604a9e52dad6a15bbf78',
);
evidence.checks.contracts = {
  coreRootExports: required,
  promptEngineBridges: true,
  corePin,
  coreArchiveSha256: sha256(coreArchive),
  m12RuntimeBridge: [
    'apps/desktop/src/main/comfyui/comfy-connection.ts',
    'apps/desktop/src/main/comfyui/comfy-frontend-bridge.ts',
    'apps/desktop/src/main/comfyui/comfy-package.ts',
    'apps/desktop/src/main/comfyui/comfy-uploader.ts',
  ].map((path) => ({ path, exists: existsSync(join(root, path)) })),
  m10Services: ['PortfolioExecutionService', 'PortfolioVideoService'].map((name) => ({
    name,
    exported: readFileSync(
      join(root, 'packages/portfolio-production/src/index.ts'),
      'utf8',
    ).includes(name),
  })),
  m11Services: ['WorkflowRepository', 'verifyWorkflowPackage'].map((name) => ({
    name,
    exported: readFileSync(
      join(root, 'packages/workflow-production/src/index.ts'),
      'utf8',
    ).includes(name),
  })),
};
for (const item of [...evidence.checks.contracts.m12RuntimeBridge])
  assert.ok(item.exists, item.path);
for (const item of [
  ...evidence.checks.contracts.m10Services,
  ...evidence.checks.contracts.m11Services,
])
  assert.ok(item.exported, item.name);

// 4. Package structure: no execution package exists yet.
const packages = readdirSync(join(root, 'packages')).sort();
assert.ok(!packages.includes('execution-domain') && !packages.includes('execution-production'));
evidence.checks.packages = { packages, executionPackagesPresent: false };

// 5. Database state: Project migrations end at M11 (31); no execution tables exist yet.
const migrationsDir = join(root, 'packages/database/src/migrations');
const builtin = readFileSync(join(migrationsDir, 'builtin-migrations.ts'), 'utf8');
const migrationFiles = readdirSync(migrationsDir).filter((name) =>
  /^m\d+.*-migration\.ts$/u.test(name),
);
assert.ok(!migrationFiles.some((name) => name.startsWith('m13')), 'no M13 migration yet');
assert.ok(
  !/t_execution_/u.test(
    builtin +
      migrationFiles.map((name) => readFileSync(join(migrationsDir, name), 'utf8')).join(''),
  ),
);
evidence.checks.database = {
  lastProjectMigration: 'm11_a07_workflow',
  migrationModules: migrationFiles,
  historicalMigrationHashes: Object.fromEntries(
    ['builtin-migrations.ts', ...migrationFiles].map((name) => [
      name,
      sha256(join(migrationsDir, name)),
    ]),
  ),
  executionTablesPresent: false,
};

mkdirSync(join(root, '.tmp/m13/artifacts'), { recursive: true });
writeFileSync(
  join(root, '.tmp/m13/artifacts/a00-precheck-evidence.json'),
  JSON.stringify(evidence, null, 2),
);
console.log(JSON.stringify(evidence.checks.git, null, 2));
console.log('M13_BASELINE_VERIFIED=YES');
