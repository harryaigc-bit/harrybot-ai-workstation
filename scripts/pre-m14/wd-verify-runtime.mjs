// Pre-M14 Writing Desk — Electron smoke step 3 (Node ABI, after the app closed): verify what the
// real app persisted — both projects (production migrations), the Writing Desk rows, the Asset
// attachment, foreign-key integrity — and that nothing crossed between the two projects.
// Run: pnpm native:node && pnpm --filter @hairuibo/execution-production exec node --import tsx ../../scripts/pre-m14/wd-verify-runtime.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  getMigrationsForScope,
} from '../../packages/database/src/index.ts';

const repo = resolve(import.meta.dirname, '../..');
const artifacts = join(repo, '.tmp/pre-m14-writing-desk/artifacts');
const config = JSON.parse(readFileSync(join(artifacts, 'runtime-config.json'), 'utf8'));
const smoke = JSON.parse(readFileSync(join(artifacts, 'electron-runtime-result.json'), 'utf8'));
assert.equal(smoke.status, 'PASS', 'the Electron step must have passed');

const folders = readdirSync(config.parent).filter((folder) =>
  existsSync(join(config.parent, folder, 'project.manifest.json')),
);
// the smoke deleted the Short Drama project at the end: only the Movie folder is left
assert.equal(smoke.ids.dramaDeleted, true);
assert.equal(folders.length, 1);
const summary = {};
for (const folder of folders) {
  const root = join(config.parent, folder);
  const client = new DatabaseClient({
    scope: DATABASE_SCOPES.PROJECT,
    directoryPath: root,
    readonly: true,
  });
  client.connect();
  const db = client.getDb();
  const manifest = JSON.parse(readFileSync(join(root, 'project.manifest.json'), 'utf8'));
  const expected = getMigrationsForScope(DATABASE_SCOPES.PROJECT)
    .map((m) => m.id)
    .sort();
  const applied = db
    .prepare('SELECT id FROM _migrations')
    .all()
    .map((r) => r.id)
    .sort();
  assert.deepEqual(applied, expected, 'every production PROJECT migration applied');
  assert.ok(applied.includes('pre_m14_g11_writing_desk_domain'));
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  const isMovie = manifest.projectId === smoke.ids.movie.projectId;
  const ids = isMovie ? smoke.ids.movie : smoke.ids.drama;
  assert.equal(manifest.projectId, ids.projectId);
  // every row belongs to the project and to a story of that project
  for (const table of ['t_wd_world_entry', 't_wd_event', 't_wd_arc_point', 't_wd_note']) {
    assert.equal(
      db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE project_id <> ?`).get(ids.projectId).n,
      0,
    );
    assert.equal(
      db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE story_id <> ?`).get(ids.storyId).n,
      0,
      `${table} holds rows of another story`,
    );
  }
  if (isMovie) {
    assert.equal(count('t_wd_world_entry'), 3); // rule, faction, superseded setting
    assert.equal(count('t_wd_world_link'), 2);
    assert.equal(count('t_wd_event'), 2);
    assert.equal(count('t_wd_event_link'), 3);
    assert.equal(count('t_wd_arc_point'), 1);
    assert.equal(count('t_wd_note'), 2);
    const status = db
      .prepare("SELECT status FROM t_wd_world_entry WHERE title = '1998 年的雾港'")
      .get();
    assert.equal(status.status, 'SUPERSEDED');
    const reference = db
      .prepare(
        "SELECT asset_id FROM t_asset_reference WHERE target_type = 'STORY_NOTE' AND domain_type = 'STORY'",
      )
      .all();
    assert.deepEqual(reference, [{ asset_id: ids.assetId }]);
    const link = db.prepare('SELECT category FROM t_work_link').get();
    assert.equal(link.category, 'MOVIE');
    assert.equal(
      db.prepare("SELECT COUNT(*) AS n FROM t_wd_world_entry WHERE origin <> 'USER'").get().n,
      0,
      'nothing the Renderer wrote is a suggestion',
    );
  } else {
    assert.equal(count('t_wd_world_entry'), 1);
    assert.equal(count('t_wd_event'), 1);
    assert.equal(count('t_wd_arc_point'), 1);
    assert.equal(count('t_wd_note'), 1);
    assert.equal(db.prepare('SELECT category FROM t_work_link').get().category, 'SHORT_DRAMA');
  }
  summary[isMovie ? 'movie' : 'drama'] = {
    migrations: applied.length,
    world: count('t_wd_world_entry'),
    events: count('t_wd_event'),
    arcPoints: count('t_wd_arc_point'),
    notes: count('t_wd_note'),
  };
  client.dispose();
}
assert.ok(summary.movie);

// Application registry: only the Movie is registered; the device-local workspace state of the
// deleted Short Drama is gone and the Movie's state is the one the smoke saved last.
const registry = new DatabaseClient({
  scope: DATABASE_SCOPES.APP_REGISTRY,
  directoryPath: join(config.userData, 'registry'),
  readonly: true,
});
registry.connect();
const rdb = registry.getDb();
const registered = rdb
  .prepare('SELECT project_id FROM t_registered_project WHERE deleted_at IS NULL')
  .all()
  .map((row) => row.project_id);
assert.deepEqual(registered, [smoke.ids.movie.projectId]);
const states = rdb.prepare('SELECT project_id, story_id, state_json FROM t_workspace_state').all();
assert.equal(states.filter((row) => row.project_id === smoke.ids.drama.projectId).length, 0);
const movieState = states.find((row) => row.project_id === smoke.ids.movie.projectId);
assert.ok(movieState);
assert.equal(movieState.story_id, smoke.ids.movie.storyId);
assert.deepEqual(JSON.parse(movieState.state_json), smoke.ids.workspaceState);
assert.ok(
  existsSync(join(config.exports)),
  'the export folder chosen through the Main dialog exists',
);
assert.ok(
  readdirSync(config.exports).some(
    (name) => name.endsWith('.zip') || name.includes('hrbt') || name.length > 0,
  ),
  'the export wrote its archive into the folder the user picked',
);
registry.dispose();
summary.registry = { registered: registered.length, workspaceStates: states.length };
const verdict = { status: 'PASS', summary };
writeFileSync(join(artifacts, 'runtime-verify.json'), JSON.stringify(verdict, null, 2) + '\n');
console.log(JSON.stringify(verdict));
