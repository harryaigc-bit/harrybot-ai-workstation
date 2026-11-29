import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { seedRuntime } from '../m09/runtime-seed.mjs';
const requireDesktop = createRequire(resolve('apps/desktop/package.json'));
const { DatabaseClient, DATABASE_SCOPES, AIModelProfileRepository } =
  requireDesktop('@hairuibo/database');
const config = await seedRuntime();
const client = new DatabaseClient({
  scope: DATABASE_SCOPES.APP_REGISTRY,
  directoryPath: join(config.userData, 'registry'),
});
client.connect();
try {
  const repo = new AIModelProfileRepository(client.getDb());
  for (const [id, limit] of [
    ['minimax_h3', 8],
    ['seedance_2_0', 24],
  ]) {
    const model = repo.findById(config.execution[id]);
    assert.ok(model);
    const limits = JSON.parse(model.limits);
    limits.videoCapabilityProfile.maxSingleClipDurationSeconds = limit;
    limits.videoCapabilityProfile.capabilityVersion = `m10-a13-test-only-${id}/1`;
    repo.update(model.id, { limits: JSON.stringify(limits) });
  }
} finally {
  client.disconnect();
}
config.testOnly = true;
const sourceClient = new DatabaseClient({
  scope: DATABASE_SCOPES.PROJECT,
  directoryPath: config.project.root,
});
sourceClient.connect();
try {
  config.authoredRows = Object.fromEntries(
    [
      't_character',
      't_character_state',
      't_story_scene',
      't_script_document',
      't_script_block',
      't_location',
      't_asset',
      't_asset_version',
    ].map((table) => [
      table,
      sourceClient.getDb().prepare(`SELECT * FROM ${table} ORDER BY id`).all(),
    ]),
  );
} finally {
  sourceClient.disconnect();
}
config.liveProviderExecution = 'NOT_EXECUTED_CREDENTIALS_UNAVAILABLE';
writeFileSync(
  resolve('.tmp/m10/artifacts/a13-runtime-config.json'),
  JSON.stringify(config, null, 2),
);
console.log(JSON.stringify({ stage: 'm10-a13-seed', root: config.root, testOnly: true }));
