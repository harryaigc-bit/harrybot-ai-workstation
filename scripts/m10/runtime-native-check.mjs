import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import { databaseSnapshot, digest } from '../m09/runtime-seed.mjs';
const req = createRequire(resolve('apps/desktop/package.json'));
const { DatabaseClient, DATABASE_SCOPES } = req('@hairuibo/database');
const config = JSON.parse(
  readFileSync(resolve('.tmp/m10/artifacts/a13-runtime-config.json'), 'utf8'),
);
const proof = JSON.parse(
  readFileSync(resolve('.tmp/m10/artifacts/a13-electron-runtime-proof.json'), 'utf8'),
);
assert.equal(proof.pass, true);
assert.equal(proof.projectId, config.project.id);
assert.equal(process.versions.modules, '137');
const clients = [];
function connect(scope, directoryPath) {
  const client = new DatabaseClient({ scope, directoryPath });
  client.connect();
  clients.push(client);
  return client.getDb();
}
try {
  const project = connect(DATABASE_SCOPES.PROJECT, config.project.root),
    other = connect(DATABASE_SCOPES.PROJECT, config.other.root),
    global = connect(DATABASE_SCOPES.GLOBAL, join(config.userData, 'data')),
    registry = connect(DATABASE_SCOPES.APP_REGISTRY, join(config.userData, 'registry'));
  for (const db of [project, other, global, registry]) {
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.deepEqual(db.prepare('PRAGMA integrity_check').get(), { integrity_check: 'ok' });
  }
  assert.equal(digest(databaseSnapshot(global)), config.globalDigest);
  for (const table of [
    't_prompt_workspace',
    't_portfolio_production',
    't_portfolio_workspace',
    't_portfolio_draft',
  ]) {
    assert.equal(other.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 0);
    assert.equal(
      project
        .prepare(`SELECT count(*) AS n FROM ${table} WHERE project_id <> ?`)
        .get(config.project.id).n,
      0,
    );
  }
  for (const [table, rows] of Object.entries(config.authoredRows))
    for (const expected of rows) {
      const actual = project.prepare(`SELECT * FROM ${table} WHERE id=?`).get(expected.id);
      if (table === 't_character' && expected.id === config.characterId) {
        assert.equal(actual.name, '林岚 · 角色库更新');
        assert.deepEqual(
          { ...actual, name: expected.name, updated_at: expected.updated_at },
          expected,
        );
      } else assert.deepEqual(actual, expected);
    }
  const productionRow = project
    .prepare('SELECT * FROM t_portfolio_production WHERE project_id=?')
    .get(config.project.id);
  assert.deepEqual(JSON.parse(productionRow.production_json), proof.business.state);
  const canonicalRow = project
    .prepare('SELECT * FROM t_prompt_workspace WHERE project_id=?')
    .get(config.project.id);
  assert.deepEqual(JSON.parse(canonicalRow.workspace_json), proof.canonicalPrompt);
  const source = project
    .prepare('SELECT * FROM t_asset_version WHERE id=?')
    .get(proof.video.versionId);
  assert.equal(source.asset_id, proof.video.assetId);
  assert.equal(source.mime_type, 'video/webm');
  assert.equal(source.duration_ms, proof.video.durationMs);
  assert.equal(proof.productions.length, 2);
  assert.ok(
    proof.productions.every(
      (item) => item.generations > 1 && item.duration > 15 && item.decodedVideo,
    ),
  );
  const output = {
    pass: true,
    databasesChecked: 4,
    foreignKeyCheck: 0,
    integrityCheck: 'ok',
    crossProjectLeak: 0,
    globalPollution: 0,
    originalScriptSceneAssetStateFactsUnchanged: true,
    explicitCharacterLibraryUpdate: true,
    nodeAbiRestored: process.versions.modules,
    productionRevision: productionRow.revision,
    promptRevision: canonicalRow.revision,
    liveProviderExecution: proof.liveProviderExecution,
  };
  writeFileSync(
    resolve('.tmp/m10/artifacts/a13-native-proof.json'),
    JSON.stringify(output, null, 2),
  );
  console.log(JSON.stringify(output));
} finally {
  for (const client of clients.reverse()) client.disconnect();
}
