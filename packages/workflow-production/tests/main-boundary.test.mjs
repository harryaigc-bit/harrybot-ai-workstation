import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  renameSync,
  symlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ProjectSessionService } from '@hairuibo/project-core';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
// Same Vite bundling used by Main; real source, no mocked owner. Refresh on every run.
execFileSync(
  process.execPath,
  [fileURLToPath(new URL('../../../scripts/m11/build-main-proof.mjs', import.meta.url))],
  { stdio: 'pipe' },
);
const { WorkflowMainService, workflowIpcError } =
  await import('../../../.tmp/m11/artifacts/main-proof/workflow-main.mjs');
import { useWorkflowFixture, prepareWorkflowSource } from './native-fixture.mjs';
import { WorkflowRepository } from '../src/index.ts';
const fixture = useWorkflowFixture();

test('actual Main pages scoped native history without losing the 51st row or opening foreign records', async () => {
  const repo = new WorkflowRepository(fixture.db),
    owner = new ProjectSessionService();
  const saved = [];
  for (let index = 0; index < 55; index++) {
    // Explicit failed-record pagination fixtures, never completed exports or execution claims.
    const selection = {
      projectId: fixture.projectId,
      workId: randomUUID(),
      actOrEpisodeId: randomUUID(),
      mode: 'DIVISION',
    };
    const record = {
      id: randomUUID(),
      projectId: fixture.projectId,
      selection,
      createdAt: new Date(Date.UTC(2026, 9, 10, 0, 0, index)).toISOString(),
      status: 'FAILED',
      strategy: { kind: 'INHERIT' },
      includedSegmentCount: 0,
      skipped: [],
      generationCount: 0,
      sourceSnapshot: {
        schemaVersion: 'hairuibo-workflow-snapshot/1',
        id: randomUUID(),
        selection,
        workKind: 'MOVIE',
        portfolioRevision: 0,
        promptRevision: 0,
        createdAt: '2026-10-10T00:00:00Z',
        segments: [],
        skipped: [],
      },
      templates: [],
      result: null,
      issues: [],
      failureReason: '明确标记的 Main 分页测试记录',
      locationAuthority: 'CURRENT_PROJECT',
    };
    repo.saveRecord(fixture.projectId, record);
    saved.unshift(record.id);
  }
  await owner.open({
    projectId: fixture.projectId,
    projectRoot: fixture.root,
    skipHealthCheck: true,
  });
  const service = new WorkflowMainService({
    db: owner.getDb(),
    projectRoot: fixture.root,
    current: () => owner.getCurrentContext(),
    chooseFile: async () => null,
    chooseDirectory: async () => null,
    openPath: async () => {
      throw new Error('Failed records must never open a path');
    },
  });
  const scope = () => ({
    projectId: fixture.projectId,
    sessionId: owner.getCurrentContext().sessionId,
    requestId: randomUUID(),
  });
  try {
    const first = await service.run('hairuibo:workflow:records', scope()),
      second = await service.run('hairuibo:workflow:records', { ...scope(), offset: 50 });
    assert.equal(first.records.length, 50);
    assert.equal(first.hasMore, true);
    assert.equal(second.records.length, 5);
    assert.equal(second.hasMore, false);
    assert.deepEqual(
      [...first.records, ...second.records].map((record) => record.id),
      saved,
    );
    assert.ok(
      [...first.records, ...second.records].every((record) => record.locationState === 'FAILED'),
    );
    await assert.rejects(
      service.run('hairuibo:workflow:open-record', {
        ...scope(),
        recordId: saved[54],
        action: 'FOLDER',
      }),
      { code: 'OUTPUT_UNAVAILABLE' },
    );
    await assert.rejects(
      service.run('hairuibo:workflow:records', { ...scope(), projectId: fixture.otherId }),
      { code: 'WORKFLOW_STALE_SESSION' },
    );
  } finally {
    service.dispose();
    await owner.close();
  }
});
test('actual session Main import/map/save/check/export/records uses real files and rejects scope races', async () => {
  const seeded = await prepareWorkflowSource(fixture),
    owner = new ProjectSessionService();
  await owner.open({
    projectId: fixture.projectId,
    projectRoot: fixture.root,
    skipHealthCheck: true,
  });
  let selectedFile = join(fixture.root, '实际外部工作流.json'),
    directory = join(fixture.root, 'workflow-output');
  writeFileSync(
    selectedFile,
    readFileSync(new URL('./fixtures/video_minimax_h3_t2v.json.txt', import.meta.url)),
  );
  mkdirSync(directory);
  const opened = [];
  let afterFile = async () => {},
    afterDirectory = async () => {};
  const service = new WorkflowMainService({
    db: owner.getDb(),
    projectRoot: fixture.root,
    current: () => owner.getCurrentContext(),
    chooseFile: async () => {
      await afterFile();
      return selectedFile;
    },
    chooseDirectory: async () => {
      await afterDirectory();
      return directory;
    },
    openPath: async (path) => {
      opened.push(path);
      return '';
    },
  });
  const scope = () => ({
    projectId: fixture.projectId,
    sessionId: owner.getCurrentContext().sessionId,
    requestId: randomUUID(),
  });
  try {
    const context = await service.run('hairuibo:workflow:context', scope());
    assert.equal(context.catalog.works.length, 1);
    assert.equal(context.templates.length, 0);
    await assert.rejects(
      service.run('hairuibo:workflow:import', { ...scope(), path: selectedFile }),
      { code: 'WORKFLOW_INVALID_REQUEST' },
    );
    const analysis = await service.run('hairuibo:workflow:import', scope());
    assert.equal(analysis.cancelled, false);
    assert.equal(analysis.format, 'COMFYUI_UI');
    assert.equal(JSON.stringify(analysis).includes(fixture.root), false);
    assert.equal(JSON.stringify(analysis).includes('originalJson'), false);
    const template = await service.run('hairuibo:workflow:save-template', {
      ...scope(),
      importToken: analysis.importToken,
      choices: [],
    });
    const inspected = await service.run('hairuibo:workflow:inspect-template', {
      ...scope(),
      templateId: template.id,
    });
    assert.equal(inspected.capabilityVerified, true);
    assert.equal(inspected.targetLoadVerified, false);
    const source = await service.run('hairuibo:workflow:source', {
      ...scope(),
      selection: seeded.selection,
    });
    assert.equal(source.segments[0].durationSeconds, 600);
    assert.equal(source.skipped.length, 1);
    const check = () =>
      service.run('hairuibo:workflow:check', {
        ...scope(),
        sourceToken: source.sourceToken,
        templateIds: [template.id],
        strategy: { kind: 'INHERIT' },
      });
    const plan = await check();
    assert.equal(plan.readiness.canExport, true);
    const olderCheck = check();
    const latestCheck = service.run('hairuibo:workflow:check', {
      ...scope(),
      sourceToken: source.sourceToken,
      templateIds: [template.id],
      strategy: { kind: 'UNIFORM', modelId: 'veo' },
    });
    await assert.rejects(olderCheck, { code: 'WORKFLOW_TOKEN_EXPIRED' });
    const override = await latestCheck;
    assert.equal(override.readiness.canExport, false);
    await assert.rejects(
      service.run('hairuibo:workflow:export', { ...scope(), planToken: plan.planToken }),
      { code: 'WORKFLOW_TOKEN_EXPIRED' },
    );
    await assert.rejects(
      service.run('hairuibo:workflow:export', { ...scope(), planToken: override.planToken }),
      { code: 'EXPORT_BLOCKED' },
    );
    let fresh = await check();
    const actualDirectory = directory;
    directory = null;
    assert.deepEqual(
      await service.run('hairuibo:workflow:export', { ...scope(), planToken: fresh.planToken }),
      { cancelled: true },
    );
    directory = actualDirectory;
    const exported = await service.run('hairuibo:workflow:export', {
      ...scope(),
      planToken: fresh.planToken,
    });
    assert.equal(exported.record.status, 'COMPLETED');
    assert.equal(exported.record.locationState, 'AVAILABLE');
    await service.run('hairuibo:workflow:open-record', {
      ...scope(),
      recordId: exported.record.id,
      action: 'MANIFEST',
    });
    assert.ok(opened[0].endsWith('manifest.json'));
    const location = join(directory, readdirSync(directory)[0]);
    renameSync(location, location + '-moved');
    const records = await service.run('hairuibo:workflow:records', scope());
    assert.equal(records.records[0].locationState, 'MISSING');
    await assert.rejects(
      service.run('hairuibo:workflow:open-record', {
        ...scope(),
        recordId: exported.record.id,
        action: 'FOLDER',
      }),
    );
    fresh = await check();
    const updating = await service.run('hairuibo:workflow:import', {
      ...scope(),
      templateId: template.id,
    });
    await service.run('hairuibo:workflow:save-template', {
      ...scope(),
      importToken: updating.importToken,
      choices: [],
    });
    await assert.rejects(
      service.run('hairuibo:workflow:export', { ...scope(), planToken: fresh.planToken }),
      { code: 'WORKFLOW_TOKEN_EXPIRED' },
    );
    const valid = selectedFile;
    selectedFile = join(fixture.root, 'bad.json');
    writeFileSync(selectedFile, Buffer.from([255, 254, 0]));
    await assert.rejects(service.run('hairuibo:workflow:import', scope()));
    selectedFile = valid;
    const target = join(fixture.root, 'linked');
    symlinkSync(fixture.root, target, 'junction');
    selectedFile = join(target, '实际外部工作流.json');
    await assert.rejects(service.run('hairuibo:workflow:import', scope()), {
      code: 'UNSAFE_OUTPUT',
    });
    selectedFile = valid;
    let release;
    afterFile = () =>
      new Promise((resolve) => {
        release = resolve;
      });
    const request = scope(),
      pending = service.run('hairuibo:workflow:import', request);
    await new Promise((resolve) => setImmediate(resolve));
    await service.run('hairuibo:workflow:cancel', {
      ...scope(),
      cancelRequestId: request.requestId,
    });
    release();
    await assert.rejects(pending, { code: 'WORKFLOW_CANCELLED' });
    afterFile = async () => {
      await owner.close();
    };
    const old = scope();
    await assert.rejects(service.run('hairuibo:workflow:import', old), {
      code: 'WORKFLOW_STALE_SESSION',
    });
    await owner.open({
      projectId: fixture.projectId,
      projectRoot: fixture.root,
      skipHealthCheck: true,
      readOnly: true,
    });
    const readonly = new WorkflowMainService({
      db: owner.getDb(),
      projectRoot: fixture.root,
      current: () => owner.getCurrentContext(),
      chooseFile: async () => valid,
      chooseDirectory: async () => directory,
      openPath: async () => '',
    });
    await assert.rejects(readonly.run('hairuibo:workflow:import', scope()), {
      code: 'WORKFLOW_READ_ONLY',
    });
    await assert.rejects(readonly.run('hairuibo:workflow:context', old), {
      code: 'WORKFLOW_STALE_SESSION',
    });
    const privateError = workflowIpcError(
      new Error('SELECT * FROM private C:/secret.sqlite token=private'),
    );
    assert.equal(JSON.stringify(privateError).includes('secret'), false);
    assert.match(privateError.message, /工作流/u);
  } finally {
    service.dispose();
    await owner.close();
  }
});
