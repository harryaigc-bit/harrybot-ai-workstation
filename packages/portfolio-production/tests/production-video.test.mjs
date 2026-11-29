import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { AssetRepository, AssetVersionRepository } from '@hairuibo/asset-core';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedGenerationPortfolio } from './production-generation-fixture.mjs';
const api = await import('@hairuibo/portfolio-production');
const fixture = useWorkspaceFixture();
async function prepare() {
  const seeded = await seedGenerationPortfolio(fixture);
  const shot = seeded.saved.state.shots[0];
  let saved = await new api.PortfolioGenerationService(fixture.db).create(
    fixture.projectId,
    seeded.saved.revision,
    shot.segmentId,
    shot.shotId,
    seeded.saved.state.promptBindings[0].id,
    seeded.target,
  );
  const generation = saved.state.generationSegments[0];
  saved = await new api.PortfolioExecutionService(fixture.db).create(
    fixture.projectId,
    saved.revision,
    shot.segmentId,
    shot.shotId,
    generation.generationSegmentId,
  );
  return { saved, shot, generation, pkg: saved.state.packageBindings[0] };
}
function video(projectId = fixture.projectId, path = 'assets/local-result.webm') {
  // File-source tests use local bytes; decoded video playback is checked separately by A13.
  const bytes = Buffer.from('local test result asset bytes');
  mkdirSync(join(fixture.root, 'assets'), { recursive: true });
  writeFileSync(join(fixture.root, path), bytes);
  const asset = new AssetRepository(fixture.db).create({
    projectId,
    type: 'VIDEO',
    name: '本地测试结果',
    mimeType: 'video/webm',
    storagePath: path,
    sizeBytes: bytes.length,
    hashSha256: createHash('sha256').update(bytes).digest('hex'),
    durationMs: 2500,
  });
  const version = new AssetVersionRepository(fixture.db).create({
    assetId: asset.id,
    versionNumber: 1,
    storagePath: path,
    sizeBytes: bytes.length,
    hashSha256: asset.hashSha256,
    mimeType: asset.mimeType,
    durationMs: 2500,
    createdByOperation: 'LOCAL_TEST',
  });
  new AssetRepository(fixture.db).update(asset.id, { currentVersionId: version.id });
  return { assetId: asset.id, assetVersionId: version.id, path };
}
function scope(prepared) {
  return [
    fixture.projectId,
    prepared.saved.revision,
    prepared.shot.segmentId,
    prepared.shot.shotId,
    prepared.generation.generationSegmentId,
    prepared.pkg.id,
  ];
}
test('video result history and explicit adoption survive reload; unavailable file is a GAP without erasing manual adoption', async () => {
  const prepared = await prepare();
  const source = video();
  const service = new api.PortfolioVideoService(fixture.db, fixture.root);
  prepared.saved = await service.attach(...scope(prepared), {
    status: 'SUCCEEDED',
    assetId: source.assetId,
    assetVersionId: source.assetVersionId,
  });
  const first = prepared.saved.state.results[0];
  assert.equal(first.durationSeconds, 2.5);
  assert.equal(first.executionPackageId, prepared.pkg.executionPackageId);
  prepared.saved = await service.adopt(...scope(prepared).slice(0, 5), first.resultId);
  prepared.saved = await service.attach(...scope(prepared), {
    status: 'SUCCEEDED',
    assetId: source.assetId,
    assetVersionId: source.assetVersionId,
  });
  const second = prepared.saved.state.results[1];
  assert.notEqual(second.resultId, first.resultId);
  await assert.rejects(service.adopt(...scope(prepared).slice(0, 5), second.resultId));
  const results = await new api.PortfolioVideoService(fixture.db, fixture.root).view(
    fixture.projectId,
    prepared.shot.segmentId,
  );
  assert.equal(results.results.length, 2);
  assert.equal(results.results[0].adopted, true);
  assert.equal(results.results[0].status, 'SUCCEEDED');
  const changed = globalThis.structuredClone(prepared.saved.state);
  changed.results[0].durationSeconds = 99;
  assert.throws(() =>
    new api.PortfolioProductionRepository(fixture.db).save(
      fixture.projectId,
      changed,
      prepared.saved.revision,
    ),
  );
  unlinkSync(join(fixture.root, source.path));
  const missing = await service.view(fixture.projectId, prepared.shot.segmentId);
  assert.equal(missing.results[0].status, 'MISSING');
  assert.equal(missing.results[0].sourceGap, true);
  assert.equal(missing.results[0].adopted, true);
  assert.equal(
    new api.PortfolioProductionRepository(fixture.db).load(fixture.projectId).state.results[0]
      .status,
    'SUCCEEDED',
  );
  await assert.rejects(service.adopt(...scope(prepared).slice(0, 5), second.resultId, true));
});
test('failed results retain sanitized failure metadata but cannot invent an asset or become adopted', async () => {
  const prepared = await prepare();
  const service = new api.PortfolioVideoService(fixture.db, fixture.root);
  prepared.saved = await service.attach(...scope(prepared), {
    status: 'FAILED',
    failure: '本地测试执行失败',
  });
  const failed = prepared.saved.state.results[0];
  assert.equal(failed.durationSeconds, null);
  assert.equal(failed.assetId, undefined);
  await assert.rejects(service.adopt(...scope(prepared).slice(0, 5), failed.resultId));
  await assert.rejects(
    service.attach(...scope(prepared), {
      status: 'FAILED',
      assetId: randomUUID(),
      failure: '失败',
    }),
  );
  assert.equal(
    (await service.view(fixture.projectId, prepared.shot.segmentId)).results[0].status,
    'FAILED',
  );
});
test('foreign assets, versions, package/generation parents, tampered files and late guard cannot publish results', async () => {
  const prepared = await prepare();
  const service = new api.PortfolioVideoService(fixture.db, fixture.root);
  const source = video();
  const foreign = video(fixture.otherId, 'assets/foreign.webm');
  for (const input of [foreign, { ...source, assetVersionId: foreign.assetVersionId }]) {
    await assert.rejects(
      service.attach(...scope(prepared), {
        status: 'SUCCEEDED',
        assetId: input.assetId,
        assetVersionId: input.assetVersionId,
      }),
    );
  }
  const wrong = scope(prepared);
  wrong[5] = randomUUID();
  await assert.rejects(
    service.attach(...wrong, {
      status: 'SUCCEEDED',
      assetId: source.assetId,
      assetVersionId: source.assetVersionId,
    }),
  );
  writeFileSync(join(fixture.root, source.path), 'tampered');
  await assert.rejects(
    service.attach(...scope(prepared), {
      status: 'SUCCEEDED',
      assetId: source.assetId,
      assetVersionId: source.assetVersionId,
    }),
  );
  const valid = video();
  const guarded = new api.PortfolioVideoService(fixture.db, fixture.root, () => {
    throw new Error('late session rejection');
  });
  await assert.rejects(
    guarded.attach(...scope(prepared), {
      status: 'SUCCEEDED',
      assetId: valid.assetId,
      assetVersionId: valid.assetVersionId,
    }),
  );
  assert.equal(
    new api.PortfolioProductionRepository(fixture.db).load(fixture.projectId).state.results.length,
    0,
  );
  assert.deepEqual(fixture.db.pragma('foreign_key_check'), []);
  assert.equal(fixture.db.pragma('integrity_check', { simple: true }), 'ok');
});
