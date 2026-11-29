import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseClient, DATABASE_SCOPES } from '../../packages/database/src/index.ts';
import { PromptWorkspaceRepository } from '../../packages/prompt-workspace/src/index.ts';
import { databaseSnapshot, digest } from './runtime-seed.mjs';

const config = JSON.parse(
  readFileSync(resolve('.tmp/m09/artifacts/a14-runtime-config.json'), 'utf8'),
);
const runtime = JSON.parse(
  readFileSync(resolve('.tmp/m09/artifacts/a14-electron-runtime-proof.json'), 'utf8'),
);
assert.equal(runtime.pass, true);
assert.equal(runtime.projectId, config.project.id);
const clients = [];
function connect(scope, directoryPath) {
  const client = new DatabaseClient({ scope, directoryPath });
  client.connect();
  clients.push(client);
  return client.getDb();
}
try {
  assert.equal(process.versions.modules, '137');
  const db = connect(DATABASE_SCOPES.PROJECT, config.project.root);
  const other = connect(DATABASE_SCOPES.PROJECT, config.other.root);
  const globalDb = connect(DATABASE_SCOPES.GLOBAL, join(config.userData, 'data'));
  const registry = connect(DATABASE_SCOPES.APP_REGISTRY, join(config.userData, 'registry'));
  for (const database of [db, other, globalDb, registry]) {
    assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
    assert.deepEqual(database.prepare('PRAGMA integrity_check').get(), { integrity_check: 'ok' });
  }
  const authored = [
    't_character',
    't_character_state',
    't_story_scene',
    't_script_document',
    't_script_block',
    't_location',
    't_asset',
    't_asset_version',
  ].map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all());
  assert.equal(digest(authored), config.authoredDigest);
  assert.equal(digest(databaseSnapshot(globalDb)), config.globalDigest);
  assert.equal(other.prepare('SELECT count(*) AS n FROM t_prompt_workspace').get().n, 0);
  assert.equal(
    db
      .prepare('SELECT count(*) AS n FROM t_prompt_workspace WHERE project_id <> ?')
      .get(config.project.id).n,
    0,
  );
  const saved = await new PromptWorkspaceRepository(db).load(config.project.id);
  assert.equal(saved.revision, runtime.revision);
  assert.equal(saved.state.configuration.creativeProfile, undefined);
  assert.equal(saved.state.history.core.versions.length, runtime.versions.length);
  assert.equal(saved.state.executionPackages.length, runtime.executionPackages.length);
  assert.equal(
    db.prepare('SELECT creative_profile FROM t_prompt_workspace').get().creative_profile,
    null,
  );
  const proof = {
    pass: true,
    projectId: config.project.id,
    nodeAbiRestored: process.versions.modules,
    databasesChecked: 4,
    foreignKeyCheck: 0,
    integrityCheck: 'ok',
    globalWrites: 0,
    crossProjectWrites: 0,
    authoredFactsUnchanged: true,
    legacyProfileNull: true,
    revision: saved.revision,
    versions: runtime.versions.length,
    executionPackages: runtime.executionPackages.length,
  };
  writeFileSync(
    resolve('.tmp/m09/artifacts/a14-native-proof.json'),
    JSON.stringify(proof, null, 2),
  );
  console.log(JSON.stringify(proof));
} finally {
  for (const client of clients.reverse()) client.disconnect();
}
