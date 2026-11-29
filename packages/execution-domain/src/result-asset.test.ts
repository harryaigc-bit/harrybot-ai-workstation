import { describe, expect, it } from 'vitest';
import { classifyOutputFile, mapExecutionResultAsset, runtimeOutputKey } from './result-asset';
import type { RuntimeOutputDescriptor } from './result-asset';
import { applyExecutionTransition, createExecutionTask } from './execution-task';
import { ExecutionContractError } from './execution-contract-error';
import { fixtureTaskInput } from './testing/execution-fixtures';

const HASH = 'a'.repeat(64);
const output: RuntimeOutputDescriptor = {
  nodeId: '9',
  filename: 'hairuibo_00001_.mp4',
  subfolder: 'video',
  storage: 'output',
  kind: 'VIDEO',
  mimeType: 'video/mp4',
};

function submittedTask(): ReturnType<typeof createExecutionTask>['task'] {
  let task = createExecutionTask(fixtureTaskInput()).task;
  task = applyExecutionTransition(task, 'VALIDATING', task.createdAt, 2).task;
  task = applyExecutionTransition(task, 'READY', task.createdAt, 3).task;
  return applyExecutionTransition(task, 'RUNNING', task.createdAt, 4, {
    runtime: { executionId: 'prompt-1', phase: 'QUEUED' },
  }).task;
}

describe('result mapping', () => {
  it('classifies image, video and audio outputs and ignores everything else', () => {
    expect(classifyOutputFile('a.PNG')).toEqual({
      kind: 'IMAGE',
      mimeType: 'image/png',
      extension: 'png',
    });
    expect(classifyOutputFile('clip.webm')?.kind).toBe('VIDEO');
    expect(classifyOutputFile('clip.mp4')?.mimeType).toBe('video/mp4');
    expect(classifyOutputFile('voice.wav')).toEqual({
      kind: 'AUDIO',
      mimeType: 'audio/wav',
      extension: 'wav',
    });
    expect(classifyOutputFile('latent.latent')).toBeNull();
    expect(classifyOutputFile('no-extension')).toBeNull();
  });

  it('preserves the complete source chain on each result', () => {
    const task = submittedTask();
    const result = mapExecutionResultAsset(
      task,
      output,
      {
        assetId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        assetVersionId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        storagePath: 'assets/generated/x/out.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 10,
        hashSha256: HASH,
      },
      'ffffffff-ffff-4fff-8fff-ffffffffffff',
      '2026-10-11T00:10:00.000Z',
    );
    expect(result).toMatchObject({
      taskId: task.id,
      projectId: task.source.projectId,
      workId: task.source.workId,
      segmentId: task.source.segmentId,
      sceneId: task.source.sceneId,
      shotId: task.source.shotId,
      generationSegmentId: task.source.generationSegmentId,
      generationPackageId: task.source.generationPackageId,
      workflowPackageId: task.source.workflowPackageId,
      promptVersionId: task.source.promptVersionId,
      targetModel: 'minimax_h3',
      modelVersion: 'h3',
      providerId: 'comfyui',
      runtimeExecutionId: 'prompt-1',
      kind: 'VIDEO',
      hashSha256: HASH,
    });
    expect(result.runtimeOutput).toEqual(output);
    expect(result.runtimeOutput).not.toBe(output);
  });

  it('refuses results for unsubmitted tasks or inconsistent files', () => {
    const fresh = createExecutionTask(fixtureTaskInput()).task;
    const stored = {
      assetId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      assetVersionId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      storagePath: 'x',
      mimeType: 'video/mp4',
      sizeBytes: 10,
      hashSha256: HASH,
    };
    expect(() => mapExecutionResultAsset(fresh, output, stored, 'id', 'at')).toThrow(
      ExecutionContractError,
    );
    const task = submittedTask();
    expect(() =>
      mapExecutionResultAsset(task, output, { ...stored, hashSha256: 'bad' }, 'id', 'at'),
    ).toThrow(ExecutionContractError);
    expect(() =>
      mapExecutionResultAsset(task, output, { ...stored, mimeType: 'image/png' }, 'id', 'at'),
    ).toThrow(ExecutionContractError);
  });

  it('identifies runtime outputs stably for idempotent collection', () => {
    expect(runtimeOutputKey(output)).toBe(runtimeOutputKey({ ...output }));
    expect(runtimeOutputKey(output)).not.toBe(
      runtimeOutputKey({ ...output, filename: 'other.mp4' }),
    );
  });
});
