// Pre-M14 G-05 Electron runtime smoke — step 3 (Node ABI, after the app closed): verify what the
// real app wrote, then complete the chain on the IPC-imported asset:
//   IPC-imported external file → project-owned file + AssetVersion → B06 binding → B07
//   normalization → TerrainVersion pinned to the IPC import's version 1 → validation READY/PINNED.
// Run: pnpm --filter @hairuibo/execution-production exec node --import tsx ../../scripts/pre-m14/g05-verify-runtime.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  TerrainNormalizationService,
  WorldMap3DImportService,
  WorldMapIntegrationService,
} from '../../packages/database/src/index.ts';

const repo = resolve(import.meta.dirname, '../..');
const config = JSON.parse(
  readFileSync(join(repo, '.tmp/pre-m14-impl/artifacts/g05-runtime-config.json'), 'utf8'),
);
const smoke = JSON.parse(
  readFileSync(join(repo, '.tmp/pre-m14-impl/artifacts/g05-electron-runtime-result.json'), 'utf8'),
);
assert.equal(smoke.status, 'PASS', 'the Electron step must have passed');
const { id: projectId, root: projectRoot } = config.project;
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

const client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: projectRoot });
client.connect();
const out = {};
try {
  const db = client.getDb();
  const { terrainAssetId, terrainV1, terrainV2 } = smoke.imported;
  const versions = db
    .prepare(
      'SELECT id, version_number, storage_path, hash_sha256, size_bytes, created_by_operation FROM t_asset_version WHERE asset_id = ? ORDER BY version_number',
    )
    .all(terrainAssetId);
  assert.deepEqual(
    versions.map((v) => [v.version_number, v.created_by_operation, v.hash_sha256]),
    [
      [1, 'IMPORT', config.external.terrainV1.sha256],
      [2, 'REPLACE', config.external.terrainV2.sha256],
    ],
  );
  for (const v of versions) assert.equal(sha(join(projectRoot, v.storage_path)), v.hash_sha256);
  assert.equal(versions[0].id, terrainV1.versionId);
  assert.equal(versions[1].id, terrainV2.versionId);
  const dump = JSON.stringify(db.prepare('SELECT * FROM t_asset').all()) + JSON.stringify(versions);
  assert.ok(!dump.includes('external-user-files'), 'no external path is stored');

  // Chain: bind the IPC-imported asset (now at version 2) and normalize
  const binder = new WorldMap3DImportService(db, { projectRoot });
  binder.bindSource({ projectId, worldMapId: 'g05-map', assetId: terrainAssetId });
  const normalized = new TerrainNormalizationService(db).normalizeTerrain({
    projectId,
    worldMapId: 'g05-map',
    handoff: binder.getB07Handoff('g05-map', projectId),
  });
  const pinned = normalized.version.sources[0];
  assert.equal(pinned.assetVersionId, terrainV2.versionId); // pins the version the IPC replace created
  assert.equal(pinned.sourceHashSha256, config.external.terrainV2.sha256);
  const report = new WorldMapIntegrationService(db, { projectRoot }).validateTerrain(
    projectId,
    'g05-map',
    {
      verifyContent: true,
    },
  );
  assert.equal(report.state, 'READY');
  assert.equal(report.sourceProtection, 'PINNED');
  assert.equal(report.contentVerified, true);
  assert.deepEqual(report.issues, []);
  // version 1's bytes (from the first IPC import) are still on disk
  assert.equal(sha(join(projectRoot, terrainV1.storagePath)), config.external.terrainV1.sha256);
  out.status = 'PASS';
  out.chain = {
    assetId: terrainAssetId,
    versions: versions.map((v) => ({
      n: v.version_number,
      op: v.created_by_operation,
      sha256: v.hash_sha256,
    })),
    terrainVersion: normalized.version.versionNumber,
    pinnedAssetVersionId: pinned.assetVersionId,
    validation: {
      state: report.state,
      sourceProtection: report.sourceProtection,
      contentVerified: report.contentVerified,
    },
  };
} catch (error) {
  out.status = 'FAIL';
  out.error = String(error?.stack ?? error);
  process.exitCode = 1;
} finally {
  client.disconnect();
  writeFileSync(
    join(repo, '.tmp/pre-m14-impl/artifacts/g05-runtime-verify-result.json'),
    JSON.stringify(out, null, 2) + '\n',
  );
  console.log(JSON.stringify(out));
}
