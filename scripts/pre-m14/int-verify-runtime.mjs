// Pre-M14 integration acceptance — Electron smoke step 3 (Node ABI, after the app closed): verify
// what the real app persisted — registry, project databases (production migrations, integrity,
// foreign keys), the replaced Asset, and that deleted / moved projects left nothing behind.
// Run: pnpm native:node && pnpm --filter @hairuibo/execution-production exec node --import tsx ../../scripts/pre-m14/int-verify-runtime.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  getMigrationsForScope,
} from '../../packages/database/src/index.ts';

const repo = resolve(import.meta.dirname, '../..');
const artifacts = join(repo, '.tmp/pre-m14-integration/artifacts');
const config = JSON.parse(readFileSync(join(artifacts, 'runtime-config.json'), 'utf8'));
const smoke = JSON.parse(readFileSync(join(artifacts, 'runtime-result.json'), 'utf8'));
assert.equal(smoke.status, 'PASS', 'the Electron step must have passed');
const { movie, drama, duplicate, imported } = smoke.ids;

const open = (directoryPath, scope = DATABASE_SCOPES.PROJECT) => {
  const client = new DatabaseClient({ scope, directoryPath, readonly: true });
  client.connect();
  return client;
};

// ---- registry ----
const registry = open(join(config.userData, 'registry'), DATABASE_SCOPES.APP_REGISTRY);
const rdb = registry.getDb();
const rows = rdb
  .prepare('SELECT project_id, project_path, deleted_at FROM t_registered_project')
  .all();
const live = rows.filter((row) => row.deleted_at === null);
assert.deepEqual(
  live.map((row) => row.project_id).sort(),
  [movie.P, drama.P, duplicate].sort(),
  'registered: Movie, Short Drama and the relocated duplicate',
);
const importedRow = rows.find((row) => row.project_id === imported);
assert.ok(importedRow && importedRow.deleted_at !== null, 'the deleted import is soft-deleted');
const states = rdb.prepare('SELECT project_id FROM t_workspace_state').all();
assert.deepEqual(
  states.map((row) => row.project_id).sort(),
  [movie.P, drama.P].sort(),
  'workspace state only for the projects whose state was saved; deleted / copied ones have none',
);
registry.dispose();

// ---- disk ----
const manifestFolders = (parent) =>
  existsSync(parent)
    ? readdirSync(parent).filter((name) => existsSync(join(parent, name, 'project.manifest.json')))
    : [];
assert.equal(manifestFolders(config.parent).length, 2, 'Movie and Short Drama folders');
assert.equal(manifestFolders(config.imports).length, 0, 'the deleted import left no folder');
assert.equal(
  manifestFolders(config.copies).length,
  0,
  'the relocated copy left its first location',
);
for (const parent of [config.parent, config.imports, config.copies, config.moved]) {
  const leftovers = existsSync(parent)
    ? readdirSync(parent).filter((name) => name.startsWith('.hairuibo-'))
    : [];
  assert.deepEqual(leftovers, [], 'no quarantine or staging residue in ' + parent);
}
const movedRoot = live.find((row) => row.project_id === duplicate).project_path;
assert.ok(existsSync(join(movedRoot, 'project.manifest.json')), 'relocated copy exists');
assert.ok(readdirSync(config.exports).length >= 1 && readdirSync(config.backups).length >= 1);

// ---- project databases ----
const expectedMigrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT)
  .map((m) => m.id)
  .sort();
const summary = {};
for (const row of live) {
  const client = open(row.project_path);
  const db = client.getDb();
  const applied = db
    .prepare('SELECT id FROM _migrations ORDER BY id')
    .all()
    .map((r) => r.id);
  assert.deepEqual(applied, expectedMigrations, row.project_id + ': production migrations applied');
  assert.deepEqual(db.prepare('PRAGMA integrity_check').all(), [{ integrity_check: 'ok' }]);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [], 'foreign keys intact');
  const live = (table) => {
    const soft = db
      .prepare('PRAGMA table_info(' + table + ')')
      .all()
      .some((c) => c.name === 'deleted_at');
    return db
      .prepare('SELECT COUNT(*) AS n FROM ' + table + (soft ? ' WHERE deleted_at IS NULL' : ''))
      .get().n;
  };
  summary[row.project_id === movie.P ? 'movie' : row.project_id === drama.P ? 'drama' : 'copy'] = {
    stories: live('t_story'),
    characters: live('t_character'),
    worldEntries: live('t_wd_world_entry'),
    assetVersions: live('t_asset_version'),
    worldMaps: live('t_world_map'),
  };
  client.dispose();
}
assert.equal(
  summary.movie.assetVersions,
  2,
  'the Movie Asset has the imported and the replaced version',
);
assert.equal(summary.drama.assetVersions, 0, 'the Short Drama project owns no Movie Asset');
assert.equal(summary.drama.worldMaps, 0);
assert.equal(summary.copy.assetVersions, 2, 'the relocated copy carries its own Asset versions');
assert.equal(summary.copy.worldMaps, 1);

const verdict = { status: 'PASS', summary };
writeFileSync(join(artifacts, 'runtime-verify.json'), JSON.stringify(verdict, null, 2) + '\n');
console.log(JSON.stringify(verdict));
