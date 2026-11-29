// Pre-M14 G-01 + G-02 — Electron smoke step 3 (Node ABI, after the app closed): verify what
// the real app persisted — the project it created in the Main-chosen folder (production
// migrations, name), its App Registry row, and the imported asset / pinned terrain.
// Run: pnpm --filter @hairuibo/execution-production exec node --import tsx ../../scripts/pre-m14/g0102-verify-runtime.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  getMigrationsForScope,
} from '../../packages/database/src/index.ts';

const repo = resolve(import.meta.dirname, '../..');
const artifacts = join(repo, '.tmp/pre-m14-impl/artifacts');
const config = JSON.parse(readFileSync(join(artifacts, 'g0102-runtime-config.json'), 'utf8'));
const smoke = JSON.parse(
  readFileSync(join(artifacts, 'g0102-electron-runtime-result.json'), 'utf8'),
);
assert.equal(smoke.status, 'PASS', 'the Electron step must have passed');
const { projectId, folder, worldMapId, assetId, assetVersionId } = smoke.ids;

const open = (scope, directoryPath) => {
  const client = new DatabaseClient({ scope, directoryPath, readonly: true });
  client.connect();
  return client;
};

// The project folder is the only entry of the folder chosen in the dialog; no staging left.
assert.deepEqual(readdirSync(config.parent), [folder]);
const projectRoot = join(config.parent, folder);
assert.ok(existsSync(join(projectRoot, 'project.db')));
const manifest = JSON.parse(readFileSync(join(projectRoot, 'project.manifest.json'), 'utf8'));
assert.equal(manifest.projectId, projectId);
assert.equal(manifest.projectName, '电子运行项目');

const project = open(DATABASE_SCOPES.PROJECT, projectRoot);
const db = project.getDb();
const applied = db
  .prepare('SELECT id FROM _migrations')
  .all()
  .map((r) => r.id)
  .sort();
const expected = getMigrationsForScope(DATABASE_SCOPES.PROJECT)
  .map((m) => m.id)
  .sort();
assert.deepEqual(applied, expected, 'every production PROJECT migration applied');
assert.deepEqual(db.prepare('SELECT name, type FROM t_project WHERE id = ?').get(projectId), {
  name: '电子运行项目',
  type: 'SERIES',
});
assert.equal(
  db
    .prepare('SELECT COUNT(*) AS n FROM t_story WHERE project_id = ? AND deleted_at IS NULL')
    .get(projectId).n,
  1,
  'the read-only write was refused (exactly one story)',
);
assert.deepEqual(db.prepare('SELECT project_id FROM t_world_map WHERE id = ?').get(worldMapId), {
  project_id: projectId,
});
const version = db
  .prepare('SELECT asset_id, hash_sha256 FROM t_asset_version WHERE id = ?')
  .get(assetVersionId);
assert.deepEqual(version, { asset_id: assetId, hash_sha256: config.stlSha256 });
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
project.dispose();

const registry = open(DATABASE_SCOPES.APP_REGISTRY, join(config.userData, 'registry'));
const row = registry
  .getDb()
  .prepare(
    'SELECT project_id, project_path, last_known_status FROM t_registered_project WHERE deleted_at IS NULL',
  )
  .all();
registry.dispose();
assert.equal(row.length, 1);
assert.equal(row[0].project_id, projectId);
assert.equal(resolve(row[0].project_path).toLowerCase(), resolve(projectRoot).toLowerCase());

const fileHash = createHash('sha256').update(readFileSync(config.stl)).digest('hex');
assert.equal(fileHash, config.stlSha256);

const verdict = {
  status: 'PASS',
  projectId,
  migrationsApplied: applied.length,
  registryRows: row.length,
  assetVersionHash: version.hash_sha256,
};
writeFileSync(
  join(artifacts, 'g0102-runtime-verify.json'),
  JSON.stringify(verdict, null, 2) + '\n',
);
console.log(JSON.stringify(verdict));
