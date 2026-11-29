import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  ProjectDuplicateService,
  ProjectExportService,
  ProjectImportService,
} from '@hairuibo/project-core';
import {
  AssetCloneContributor,
  AssetImportContributor,
  AssetRepository,
} from '@hairuibo/asset-core';
import { applyExecutionTransition, mapExecutionResultAsset } from '@hairuibo/execution-domain';
import { ExecutionRepository, ExecutionLifecycleContributor } from '../src/index.ts';
import {
  useExecutionFixture,
  newTask,
  generatedAsset,
  openProjectDb,
} from './execution-fixture.mjs';

const fixture = useExecutionFixture();

function advance(repository, task, to, patch) {
  const next = applyExecutionTransition(
    task,
    to,
    new Date().toISOString(),
    repository.nextSeq(task.id),
    patch,
  );
  repository.transition(task, next.task, next.transition);
  return next.task;
}

function seed() {
  const repository = new ExecutionRepository(fixture.db);
  // A completed task with one generated asset.
  const done = newTask(fixture.projectId);
  repository.create(done.task, done.transition);
  let completed = advance(repository, done.task, 'VALIDATING');
  completed = advance(repository, completed, 'READY');
  completed = advance(repository, completed, 'RUNNING', {
    runtime: { executionId: 'prompt-done' },
  });
  completed = advance(repository, completed, 'PROCESSING_OUTPUT');
  const asset = generatedAsset(fixture.db, fixture.root, fixture.projectId);
  const output = {
    nodeId: '9',
    filename: 'a.png',
    subfolder: '',
    storage: 'output',
    kind: 'IMAGE',
    mimeType: 'image/png',
  };
  const result = mapExecutionResultAsset(
    completed,
    output,
    {
      assetId: asset.assetId,
      assetVersionId: asset.assetVersionId,
      storagePath: asset.storagePath,
      mimeType: 'image/png',
      sizeBytes: asset.size,
      hashSha256: asset.hashSha256,
    },
    randomUUID(),
    new Date().toISOString(),
  );
  repository.saveResult(result);
  completed = advance(repository, completed, 'COMPLETED', { outputAssetIds: [asset.assetId] });
  // A retry of it that is still running on the origin's runtime.
  const retry = newTask(fixture.projectId, { attempt: 2, retryOfTaskId: completed.id });
  repository.create(retry.task, retry.transition);
  let running = advance(repository, retry.task, 'VALIDATING');
  running = advance(repository, running, 'READY');
  running = advance(repository, running, 'RUNNING', { runtime: { executionId: 'prompt-live' } });
  return { completed, running, result };
}

test('clone and import rekey history, follow asset remaps and close copied active tasks', async () => {
  const { completed, running, result } = seed();
  fixture.db.prepare('DELETE FROM t_project WHERE id=?').run(fixture.otherId);
  for (const operation of ['clone', 'import']) {
    let copy;
    if (operation === 'clone') {
      const service = new ProjectDuplicateService();
      service.registerCloneContributor(new AssetCloneContributor());
      service.registerCloneContributor(new ExecutionLifecycleContributor());
      copy = await service.duplicate({
        sourceProjectId: fixture.projectId,
        sourceProjectRoot: fixture.root,
        targetParent: join(fixture.root, 'clones'),
      });
    } else {
      const archive = await new ProjectExportService().exportProject({
        projectRoot: fixture.root,
        outputDir: join(fixture.root, 'archives'),
        appVersion: '0.0.0',
      });
      const service = new ProjectImportService();
      service.registerImportContributor(new AssetImportContributor());
      service.registerImportContributor(new ExecutionLifecycleContributor());
      copy = await service.importProject({
        archivePath: archive.exportPath,
        targetParent: join(fixture.root, 'imports'),
      });
    }
    const client = openProjectDb(copy.projectRoot);
    try {
      const db = client.getDb();
      const repository = new ExecutionRepository(db);
      const tasks = repository.list(copy.projectId, { offset: 0, limit: 50 });
      assert.equal(tasks.length, 2, operation);
      assert.ok(tasks.every((task) => task.originProjectId === fixture.projectId));
      assert.ok(tasks.every((task) => task.source.projectId === copy.projectId));
      const copiedDone = tasks.find((task) => task.status === 'COMPLETED');
      const copiedRetry = tasks.find((task) => task.status === 'FAILED');
      assert.notEqual(copiedDone.id, completed.id);
      assert.equal(copiedRetry.retryOfTaskId, copiedDone.id);
      assert.equal(copiedRetry.failure.code, 'INTERRUPTED');
      assert.equal(copiedRetry.failure.stage, 'RUNNING');
      assert.equal(copiedRetry.runtime.executionId, running.runtime.executionId);
      assert.deepEqual(
        repository.transitions(copy.projectId, copiedRetry.id).map((item) => item.to),
        ['CREATED', 'VALIDATING', 'READY', 'RUNNING', 'FAILED'],
      );
      assert.deepEqual(repository.listActive(copy.projectId), []);
      const [copiedResult] = repository.results(copy.projectId, copiedDone.id);
      assert.notEqual(copiedResult.assetId, result.assetId);
      assert.equal(copiedResult.hashSha256, result.hashSha256);
      assert.equal(copiedResult.workflowPackageId, result.workflowPackageId);
      assert.equal(copiedResult.originProjectId, fixture.projectId);
      assert.deepEqual(copiedDone.outputAssetIds, [copiedResult.assetId]);
      const asset = new AssetRepository(db).findByIdAndProject(
        copiedResult.assetId,
        copy.projectId,
      );
      assert.equal(asset?.currentVersionId, copiedResult.assetVersionId);
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    } finally {
      client.disconnect();
    }
  }
  // The origin is untouched: its running task still tracks its own runtime execution.
  assert.equal(
    new ExecutionRepository(fixture.db).get(fixture.projectId, running.id).status,
    'RUNNING',
  );
});
