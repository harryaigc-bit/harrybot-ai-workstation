import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

// Read-only evidence collection over the real sealed repository and local handoffs.
const root = resolve(import.meta.dirname, '../..');
const output = resolve(root, '.tmp/m11/artifacts');
mkdirSync(output, { recursive: true });
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const sealed = '45f129bb7fbb993a2f934d74db59713ac4910bd2';
const tags = git('for-each-ref', 'refs/tags', '--format=%(refname) %(objectname) %(*objectname)');
const migrationRoot = resolve(root, 'packages/database/src/migrations');
const migrations = Object.fromEntries(
  readdirSync(migrationRoot)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => [name, hash(resolve(migrationRoot, name))]),
);
const designRoot =
  'C:/Users/MECHREVO/AppData/Roaming/Open Design/namespaces/release-stable-win/data/projects/6bae1512-840e-4d80-b926-c17eeaedd9a4';
const fixtureRoot = 'D:/minimaxh3/MiniMaxH3模型和工作流-导演台/工作流';
const fixtures = readdirSync(fixtureRoot)
  .filter((name) => name.endsWith('.json'))
  .map((name) => {
    const path = resolve(fixtureRoot, name);
    const text = readFileSync(path, 'utf8');
    const graph = JSON.parse(text);
    assert.ok(Array.isArray(graph.nodes) && Array.isArray(graph.links));
    const ids = graph.nodes.map((node) => node.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const link of graph.links) {
      assert.ok(ids.includes(link[1]) && ids.includes(link[3]), `${name}: dangling graph link`);
    }
    return {
      path,
      bytes: Buffer.byteLength(text),
      sha256: hash(path),
      format: 'COMFYUI_UI',
      nodes: graph.nodes.length,
      links: graph.links.length,
      nodeTypes: [...new Set(graph.nodes.map((node) => node.type))].sort(),
      targetLoad: 'NOT_TESTED',
      execution: 'OUT_OF_SCOPE',
    };
  });
for (const tag of ['m10-final', 'M10-FINAL-SEALED']) {
  assert.equal(git('cat-file', '-t', tag), 'tag');
  assert.equal(git('rev-parse', `${tag}^{}`), sealed);
}
git('merge-base', '--is-ancestor', 'M09-FINAL-SEALED', sealed);
git('merge-base', '--is-ancestor', sealed, 'HEAD');
assert.equal(git('branch', '--show-current'), 'integration/m11');
assert.equal(
  hash(resolve(root, 'vendor/hairuibo-director-core-v2.1.1-m09-execution-final.tgz')),
  '42ce6533ca372edf6cef488544208e29edab76146388604a9e52dad6a15bbf78',
);
assert.equal(
  hash(resolve(root, '.tmp/m09/artifacts/hairuibo-director-core-v2.1.1-m09-execution-final.zip')),
  '2b1ad8d87511d75182c6bd43c6c63a39ef2449ede4d83688e9960c6f9b6dba2d',
);
const requireDesktop = createRequire(resolve(root, 'apps/desktop/package.json'));
const evidence = {
  schemaVersion: 'hairuibo-m11-precheck-evidence/1',
  observedAt: new Date().toISOString(),
  root,
  branch: git('branch', '--show-current'),
  head: git('rev-parse', 'HEAD'),
  sealed,
  tagObjects: tags.split('\n'),
  worktrees: git('worktree', 'list', '--porcelain'),
  node: process.version,
  electron: requireDesktop('electron/package.json').version,
  lockSha256: hash(resolve(root, 'pnpm-lock.yaml')),
  historicalMigrationSha256: migrations,
  specificationSha256: hash(resolve(root, 'docs/m11/M11_MASTER_INSTRUCTION_EN.txt')),
  design: Object.fromEntries(
    [
      'workflow.html',
      'screenshots/m11-ui-01-hotfix-default.png',
      'screenshots/m11-scope-film.png',
      'screenshots/m11-scope-drama.png',
    ].map((name) => [
      name,
      { path: resolve(designRoot, name), sha256: hash(resolve(designRoot, name)) },
    ]),
  ),
  fixtures,
  fixtureGraphAudit: 'LOCAL_JSON_SHAPE_AND_LINK_ENDPOINTS_ONLY',
  liveComfyUiLoadExecution: 'NOT_TESTED',
  finalSealAuthorized: false,
};
writeFileSync(
  resolve(output, 'a00-precheck-evidence.json'),
  JSON.stringify(evidence, null, 2) + '\n',
);
process.stdout.write(
  `PRECHECK structural audit passed: ${fixtures.length} real local UI graphs; sealed tags and pinned archive bytes verified.\n`,
);
