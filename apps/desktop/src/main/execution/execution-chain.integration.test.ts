/**
 * M13 complete chain (native SQLite, real sealed M10/M11 services, real Director Core, real
 * ExecutionService, real ComfyRuntimeAdapter over HTTP, real result collector):
 *
 *   Generation Segment → Execution Package → Workflow package → Execution Task
 *     → Runtime Adapter → (authored ComfyUI stub) → Result Asset
 *
 * The ComfyUI side is the authored stub server and VM-hosted fake frontend, never live ComfyUI.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AssetRepository } from '@hairuibo/asset-core';
import { ExecutionAssetCollector, ExecutionService } from '@hairuibo/execution-production';
import type { ExecutionTask } from '@hairuibo/execution-domain';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { exportWorkflow } from '../../../../../packages/execution-production/tests/source-fixture.mjs';
import { STUB_OUTPUT_PNG, startComfyStub } from '../../../../../scripts/m13/comfy-stub-server.mjs';
import type { ComfyStub } from '../../../../../scripts/m13/comfy-stub-server.mjs';
import { ComfyRuntimeAdapter } from '../comfyui/comfy-runtime-adapter';
import { preparePackage } from '../comfyui/comfy-package';
import { connectedTo, createStubFrontend } from '../comfyui/testing/comfy-runtime-fixtures';

const fixture = useWorkspaceFixture();
let stub: ComfyStub | null = null;
afterEach(async () => {
  await stub?.close();
  stub = null;
});

async function runChain(kind: 'MOVIE' | 'SHORT_DRAMA'): Promise<void> {
  const exported = await exportWorkflow(fixture, { kind });
  const prepared = await preparePackage(exported.record.result.location);
  const nodeTypes = [...new Set(prepared.units.flatMap((unit) => unit.nodeTypes))];
  stub = await startComfyStub({ nodes: nodeTypes });
  const frontend = createStubFrontend(stub.baseUrl, nodeTypes);
  const baseUrl = stub.baseUrl;
  const runtime = new ComfyRuntimeAdapter({
    connection: connectedTo(stub.port),
    executeInMirror: frontend.execute,
    mirrorUrl: () => baseUrl,
    fetcher: (url, init) => fetch(url, init),
  });
  const service = new ExecutionService({
    db: fixture.db,
    runtime,
    collector: new ExecutionAssetCollector({ db: fixture.db, projectRoot: fixture.root }),
  });
  const unit = exported.units[0];
  if (!unit) throw new Error('fixture has no unit');

  // "Generate"
  const created = await service.create(fixture.projectId, {
    workflowRecordId: exported.record.id,
    generationSegmentId: unit.generationSegmentId,
  });
  expect(created.status).toBe('CREATED');
  expect(created.source.workKind).toBe(kind);
  const started = (await service.start(fixture.projectId, created.id)) as ExecutionTask;
  expect(started.failure).toBeNull();
  expect(started.status).toBe('RUNNING');
  const queued = stub.state.prompts[0];
  expect(started.runtime.executionId).toBe(queued?.id);
  // ComfyUI received exactly the adopted Prompt Version text through its own conversion.
  expect(
    Object.values(queued?.prompt ?? {}).some((node) =>
      Object.values(node.inputs).includes(unit.prompt),
    ),
  ).toBe(true);

  stub.advance();
  await service.tick(fixture.projectId);
  expect(service.repository.get(fixture.projectId, created.id)?.runtime.phase).toBe('EXECUTING');
  stub.advance();
  await service.tick(fixture.projectId);
  const done = service.detail(fixture.projectId, created.id);
  expect(done.task.status).toBe('COMPLETED');
  expect(done.transitions.map((item) => item.to)).toEqual([
    'CREATED',
    'VALIDATING',
    'READY',
    'RUNNING',
    'PROCESSING_OUTPUT',
    'COMPLETED',
  ]);
  expect(done.results).toHaveLength(1);
  const [result] = done.results;
  expect(result).toMatchObject({
    projectId: fixture.projectId,
    workKind: kind,
    workId: unit.workId,
    segmentId: unit.segmentId,
    sceneId: unit.package.sceneId,
    shotId: unit.shotId,
    generationSegmentId: unit.generationSegmentId,
    generationPackageId: unit.executionPackageId,
    workflowPackageId: exported.record.result.exportId,
    promptVersionId: unit.promptVersionId,
    targetModel: unit.package.targetModel,
    modelVersion: unit.package.modelVersion,
    providerId: 'comfyui',
    runtimeExecutionId: queued?.id,
    kind: 'IMAGE',
  });
  const asset = new AssetRepository(fixture.db).findByIdAndProject(
    result?.assetId ?? '',
    fixture.projectId,
  );
  expect(asset?.currentVersionId).toBe(result?.assetVersionId);
  const bytes = readFileSync(join(fixture.root, ...(result?.storagePath ?? '').split('/')));
  expect(bytes.equals(STUB_OUTPUT_PNG)).toBe(true);
  expect(done.task.outputAssetIds).toEqual([result?.assetId]);
}

describe('M13 execution chain (authored ComfyUI stub, not live ComfyUI)', () => {
  it('movie: generation segment to result asset', async () => {
    await runChain('MOVIE');
  }, 180_000);

  it('short drama: the same pipeline', async () => {
    await runChain('SHORT_DRAMA');
  }, 180_000);
});
