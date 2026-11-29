// Pre-M14 terrain binding bridge — Electron smoke step 3 (Node ABI, after the app closed):
// verify what the real app persisted (terrain versions → exact asset versions → bytes on disk).
// Run: pnpm --filter @hairuibo/execution-production exec node --import tsx ../../scripts/pre-m14/bridge-verify-runtime.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseClient, DATABASE_SCOPES } from '../../packages/database/src/index.ts';

const repo = resolve(import.meta.dirname, '../..');
const config = JSON.parse(
  readFileSync(join(repo, '.tmp/pre-m14-impl/artifacts/bridge-runtime-config.json'), 'utf8'),
);
const smoke = JSON.parse(
  readFileSync(
    join(repo, '.tmp/pre-m14-impl/artifacts/bridge-electron-runtime-result.json'),
    'utf8',
  ),
);
assert.equal(smoke.status, 'PASS', 'the Electron step must have passed');
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const client = new DatabaseClient({
  scope: DATABASE_SCOPES.PROJECT,
  directoryPath: config.project.root,
});
client.connect();
const out = {};
try {
  const db = client.getDb();
  const rows = db
    .prepare(
      `SELECT v.version_number AS terrainVersion, s.asset_version_id AS assetVersion, s.source_hash_sha256 AS hash, a.storage_path AS path, a.hash_sha256 AS assetHash
       FROM t_terrain_version v JOIN t_terrain_version_source s ON s.terrain_version_id = v.id
       JOIN t_asset_version a ON a.id = s.asset_version_id WHERE v.terrain_id = ? ORDER BY v.version_number`,
    )
    .all(smoke.ids.terrainId);
  assert.deepEqual(
    rows.map((r) => [r.terrainVersion, r.assetVersion]),
    [
      [1, smoke.ids.v1AssetVersion],
      [2, smoke.ids.v2AssetVersion],
    ],
  );
  assert.deepEqual(
    rows.map((r) => r.hash),
    [config.external.v1.sha256, config.external.v2.sha256],
  );
  for (const r of rows) {
    assert.equal(r.assetHash, r.hash);
    assert.equal(sha(join(config.project.root, r.path)), r.hash); // exact bytes still on disk
  }
  const bindings = db
    .prepare(
      `SELECT COUNT(*) AS n FROM t_asset_reference WHERE target_id = 'bridge-map' AND role = 'MODEL_3D_SOURCE'`,
    )
    .get();
  assert.deepEqual(bindings, { n: 1 });
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  out.status = 'PASS';
  out.pins = rows.map((r) => ({
    terrainVersion: r.terrainVersion,
    assetVersion: r.assetVersion,
    sha256: r.hash,
  }));
} catch (error) {
  out.status = 'FAIL';
  out.error = String(error?.stack ?? error);
  process.exitCode = 1;
} finally {
  client.disconnect();
  writeFileSync(
    join(repo, '.tmp/pre-m14-impl/artifacts/bridge-runtime-verify-result.json'),
    JSON.stringify(out, null, 2) + '\n',
  );
  console.log(JSON.stringify(out));
}
