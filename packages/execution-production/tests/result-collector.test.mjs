import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AssetRepository,
  AssetVersionRepository,
  GenerationProvenanceRepository,
} from '@hairuibo/asset-core';
import { applyExecutionTransition, ExecutionFailureError } from '@hairuibo/execution-domain';
import {
  ExecutionAssetCollector,
  ExecutionRepository,
  matchesMediaSignature,
} from '../src/index.ts';
import { useExecutionFixture, newTask, generatedAsset } from './execution-fixture.mjs';
import { IMAGE_OUTPUT } from './fake-runtime.mjs';

const fixture = useExecutionFixture();
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
const MP4 = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from('ftypisom'),
  Buffer.alloc(16),
]);
const VIDEO_OUTPUT = {
  nodeId: '12',
  filename: 'hairuibo_00002_.mp4',
  subfolder: 'video',
  storage: 'output',
  kind: 'VIDEO',
  mimeType: 'video/mp4',
};

function processingTask() {
  const repository = new ExecutionRepository(fixture.db);
  const created = newTask(fixture.projectId);
  repository.create(created.task, created.transition);
  let task = created.task;
  for (const [to, patch] of [
    ['VALIDATING'],
    ['READY'],
    ['RUNNING', { runtime: { executionId: 'prompt-collect', phase: 'QUEUED' } }],
    ['PROCESSING_OUTPUT', { runtime: { phase: 'FINISHED' } }],
  ]) {
    const next = applyExecutionTransition(
      task,
      to,
      new Date().toISOString(),
      repository.nextSeq(task.id),
      patch,
    );
    repository.transition(task, next.task, next.transition);
    task = next.task;
  }
  return task;
}

const runtimeReturning = (map) => ({
  reads: 0,
  async readOutput(output) {
    this.reads += 1;
    return map[output.filename];
  },
});

test('each output becomes a NEW asset with version, provenance and the full source chain', async () => {
  const task = processingTask();
  const original = generatedAsset(fixture.db, fixture.root, fixture.projectId, PNG);
  const before = new AssetRepository(fixture.db).findByIdAndProject(
    original.assetId,
    fixture.projectId,
  );
  const collector = new ExecutionAssetCollector({ db: fixture.db, projectRoot: fixture.root });
  const runtime = runtimeReturning({ [IMAGE_OUTPUT.filename]: PNG, [VIDEO_OUTPUT.filename]: MP4 });
  const ids = await collector.collect(
    task,
    [IMAGE_OUTPUT, VIDEO_OUTPUT],
    runtime,
    AbortSignal.timeout(5000),
  );
  assert.equal(ids.length, 2);
  const results = new ExecutionRepository(fixture.db).results(fixture.projectId, task.id);
  assert.deepEqual(
    results.map((result) => result.assetId),
    ids,
  );
  for (const [index, result] of results.entries()) {
    const bytes = index === 0 ? PNG : MP4;
    const asset = new AssetRepository(fixture.db).findByIdAndProject(
      result.assetId,
      fixture.projectId,
    );
    const version = new AssetVersionRepository(fixture.db).findById(result.assetVersionId);
    assert.equal(asset.type, index === 0 ? 'IMAGE' : 'VIDEO');
    assert.equal(asset.currentVersionId, version.id);
    assert.equal(version.versionNumber, 1);
    assert.equal(version.createdByOperation, 'GENERATE');
    assert.match(
      version.storagePath,
      new RegExp(`^assets/generated/${task.id}/[0-9a-f-]{36}\\.(png|mp4)$`, 'u'),
    );
    const file = readFileSync(join(fixture.root, ...version.storagePath.split('/')));
    assert.ok(file.equals(bytes));
    assert.equal(result.hashSha256, createHash('sha256').update(bytes).digest('hex'));
    assert.equal(result.sizeBytes, bytes.length);
    assert.deepEqual(
      {
        projectId: result.projectId,
        workId: result.workId,
        segmentId: result.segmentId,
        sceneId: result.sceneId,
        shotId: result.shotId,
        taskId: result.taskId,
        generationPackageId: result.generationPackageId,
        workflowPackageId: result.workflowPackageId,
        promptVersionId: result.promptVersionId,
        targetModel: result.targetModel,
        modelVersion: result.modelVersion,
        runtimeExecutionId: result.runtimeExecutionId,
      },
      {
        projectId: task.source.projectId,
        workId: task.source.workId,
        segmentId: task.source.segmentId,
        sceneId: task.source.sceneId,
        shotId: task.source.shotId,
        taskId: task.id,
        generationPackageId: task.source.generationPackageId,
        workflowPackageId: task.source.workflowPackageId,
        promptVersionId: task.source.promptVersionId,
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
        runtimeExecutionId: 'prompt-collect',
      },
    );
    const provenance = new GenerationProvenanceRepository(fixture.db).findByAssetId(result.assetId);
    assert.equal(provenance.generationTaskId, task.id);
    assert.equal(provenance.providerId, 'comfyui');
    assert.equal(provenance.providerRequestId, 'prompt-collect');
    assert.equal(
      JSON.parse(provenance.parameters).workflowPackageId,
      task.source.workflowPackageId,
    );
  }
  // Idempotent: collecting again reuses the stored results and reads nothing.
  const reads = runtime.reads;
  assert.deepEqual(
    await collector.collect(task, [IMAGE_OUTPUT, VIDEO_OUTPUT], runtime, AbortSignal.timeout(5000)),
    ids,
  );
  assert.equal(runtime.reads, reads);
  assert.equal(readdirSync(join(fixture.root, 'assets', 'generated', task.id)).length, 2);
  // The pre-existing asset with identical bytes is untouched; collection created new assets.
  assert.ok(!ids.includes(original.assetId));
  assert.deepEqual(
    new AssetRepository(fixture.db).findByIdAndProject(original.assetId, fixture.projectId),
    before,
  );
  assert.ok(readFileSync(join(fixture.root, ...original.storagePath.split('/'))).equals(PNG));
});

test('wrong bytes, unknown media and existing files are refused without partial records', async () => {
  const task = processingTask();
  const collector = new ExecutionAssetCollector({ db: fixture.db, projectRoot: fixture.root });
  await assert.rejects(
    collector.collect(
      task,
      [IMAGE_OUTPUT],
      runtimeReturning({ [IMAGE_OUTPUT.filename]: MP4 }),
      AbortSignal.timeout(5000),
    ),
    (error) => error instanceof ExecutionFailureError && error.code === 'OUTPUT_INVALID',
  );
  await assert.rejects(
    collector.collect(
      task,
      [{ ...IMAGE_OUTPUT, filename: 'latent.bin' }],
      runtimeReturning({}),
      AbortSignal.timeout(5000),
    ),
    (error) => error.code === 'OUTPUT_INVALID',
  );
  // A file already at the target path is never overwritten.
  const fixedId = randomUUID();
  const existing = join(fixture.root, 'assets', 'generated', task.id, `${fixedId}.png`);
  mkdirSync(join(existing, '..'), { recursive: true });
  writeFileSync(existing, 'original bytes');
  const pinned = new ExecutionAssetCollector({
    db: fixture.db,
    projectRoot: fixture.root,
    newId: () => fixedId,
  });
  await assert.rejects(
    pinned.collect(
      task,
      [IMAGE_OUTPUT],
      runtimeReturning({ [IMAGE_OUTPUT.filename]: PNG }),
      AbortSignal.timeout(5000),
    ),
    (error) => error.code === 'OUTPUT_INVALID',
  );
  assert.equal(readFileSync(existing, 'utf8'), 'original bytes');
  assert.deepEqual(new ExecutionRepository(fixture.db).results(fixture.projectId, task.id), []);
  // A database failure removes the written file again.
  fixture.db.exec('DROP TABLE t_generation_provenance');
  await assert.rejects(
    collector.collect(
      task,
      [IMAGE_OUTPUT],
      runtimeReturning({ [IMAGE_OUTPUT.filename]: PNG }),
      AbortSignal.timeout(5000),
    ),
    (error) => error.code === 'OUTPUT_INVALID',
  );
  assert.deepEqual(readdirSync(join(fixture.root, 'assets', 'generated', task.id)), [
    `${fixedId}.png`,
  ]);
  assert.equal(existsSync(existing), true);
});

test('media signatures', () => {
  assert.equal(matchesMediaSignature(PNG, 'png'), true);
  assert.equal(matchesMediaSignature(MP4, 'mp4'), true);
  assert.equal(matchesMediaSignature(PNG, 'mp4'), false);
  assert.equal(matchesMediaSignature(Buffer.from('RIFF\0\0\0\0WAVEfmt '), 'wav'), true);
  assert.equal(matchesMediaSignature(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), 'webm'), true);
  assert.equal(matchesMediaSignature(Buffer.from('nope'), 'gif'), false);
});
