/**
 * M13-A09: running/queued cancellation never affects other executions (authored ComfyUI stub that
 * models server.py's `/interrupt` semantics, not live ComfyUI).
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { RuntimeWorkflowUnit } from '@hairuibo/execution-domain';
import { startComfyStub } from '../../../../../scripts/m13/comfy-stub-server.mjs';
import type { ComfyStub } from '../../../../../scripts/m13/comfy-stub-server.mjs';
import { ComfyRuntimeAdapter } from './comfy-runtime-adapter';
import { supportsTargetedInterrupt } from './comfy-runtime-api';
import { writeFixturePackage } from './testing/comfy-fixtures';
import {
  connectedTo,
  createStubFrontend,
  runtimeFixtureRoot,
} from './testing/comfy-runtime-fixtures';

const H3 = ['MiniMaxH3ImageToVideo', 'LoadImage'];
const signal = (): AbortSignal => new AbortController().signal;
let stub: ComfyStub | null = null;
afterEach(async () => {
  await stub?.close();
  stub = null;
});

async function setup(
  options: { version?: string; legacyInterrupt?: boolean; beforeInterrupt?: () => void } = {},
): Promise<{ adapter: ComfyRuntimeAdapter; unit: RuntimeWorkflowUnit; stub: ComfyStub }> {
  const started = await startComfyStub({ nodes: H3, ...options });
  stub = started;
  const frontend = createStubFrontend(started.baseUrl, H3);
  const adapter = new ComfyRuntimeAdapter({
    connection: connectedTo(started.port),
    executeInMirror: frontend.execute,
    mirrorUrl: () => started.baseUrl,
    fetcher: (url, init) => fetch(url, init),
  });
  const pkg = writeFixturePackage(runtimeFixtureRoot('cancel'), { mode: 't2v', units: 1 });
  const unit: RuntimeWorkflowUnit = {
    taskId: '11111111-1111-4111-8111-111111111111',
    workflowPackageId: pkg.exportId,
    packageLocation: pkg.directory,
    generationSegmentId: pkg.unitIds[0] as string,
    promptText: pkg.prompts[0] as string,
    label: '测试单元',
  };
  return { adapter, unit, stub: started };
}

const interruptRequests = (target: ComfyStub): number =>
  target.state.requests.filter((request) => request === 'POST /api/interrupt').length;

describe('targeted cancellation (authored stub)', () => {
  it('only servers verified to honour prompt_id get an interrupt', () => {
    expect(supportsTargetedInterrupt('0.33.0')).toBe(true);
    expect(supportsTargetedInterrupt('0.33.4')).toBe(true);
    expect(supportsTargetedInterrupt('v0.34.1')).toBe(true);
    expect(supportsTargetedInterrupt('1.0.0')).toBe(true);
    expect(supportsTargetedInterrupt('0.3.67')).toBe(false);
    expect(supportsTargetedInterrupt('0.32.9')).toBe(false);
    expect(supportsTargetedInterrupt('stub')).toBe(false);
    expect(supportsTargetedInterrupt(null)).toBe(false);
  });

  it('cancelling queued task A does not remove task B', async () => {
    const { adapter, unit, stub } = await setup();
    const a = await adapter.submit(unit, signal());
    const b = await adapter.submit(
      { ...unit, taskId: '22222222-2222-4222-8222-222222222222' },
      signal(),
    );
    expect(await adapter.cancel(a.executionId, signal())).toBe('CANCELLED');
    expect(stub.state.pending.map((entry) => entry.id)).toEqual([b.executionId]);
    expect(interruptRequests(stub)).toBe(0);
  });

  it('cancelling running task A does not interrupt task B', async () => {
    const { adapter, unit, stub } = await setup();
    const a = await adapter.submit(unit, signal());
    const b = await adapter.submit(
      { ...unit, taskId: '22222222-2222-4222-8222-222222222222' },
      signal(),
    );
    stub.advance(); // A runs, B queued
    expect(await adapter.cancel(a.executionId, signal())).toBe('CANCELLED');
    expect(stub.state.interrupted).toEqual([a.executionId]);
    expect((await adapter.queryStatus(b.executionId, signal())).state).toBe('QUEUED');
    stub.advance(); // B runs
    expect((await adapter.queryStatus(b.executionId, signal())).state).toBe('EXECUTING');
    // A is no longer active: a second cancel neither interrupts B nor reports a false cancel.
    expect(await adapter.cancel(a.executionId, signal())).toBe('NOT_ACTIVE');
    expect(stub.state.interrupted).toEqual([a.executionId]);
    stub.advance();
    expect((await adapter.queryStatus(b.executionId, signal())).state).toBe('SUCCEEDED');
  });

  it('a completed execution is never reported as cancelled', async () => {
    const { adapter, unit, stub } = await setup();
    const a = await adapter.submit(unit, signal());
    stub.advance();
    stub.advance(); // A succeeded
    expect(await adapter.cancel(a.executionId, signal())).toBe('NOT_ACTIVE');
    expect(interruptRequests(stub)).toBe(0);
    expect((await adapter.queryStatus(a.executionId, signal())).state).toBe('SUCCEEDED');
  });

  it('completion racing the interrupt: A completes, B starts, nothing is interrupted', async () => {
    let race: (() => void) | null = null;
    const { adapter, unit, stub } = await setup({ beforeInterrupt: () => race?.() });
    const a = await adapter.submit(unit, signal());
    const b = await adapter.submit(
      { ...unit, taskId: '22222222-2222-4222-8222-222222222222' },
      signal(),
    );
    stub.advance(); // A running
    race = () => {
      race = null;
      stub.advance(); // A finishes successfully
      stub.advance(); // B starts
    };
    expect(await adapter.cancel(a.executionId, signal())).toBe('NOT_ACTIVE');
    expect(stub.state.interrupted).toEqual([]);
    expect((await adapter.queryStatus(a.executionId, signal())).state).toBe('SUCCEEDED');
    expect((await adapter.queryStatus(b.executionId, signal())).state).toBe('EXECUTING');
  });

  it('a server without targeted interrupt gets nothing: NOT_SUPPORTED, unrelated work untouched', async () => {
    for (const version of ['0.3.67', 'unknown-build']) {
      const { adapter, unit, stub } = await setup({ version, legacyInterrupt: true });
      const a = await adapter.submit(unit, signal());
      const b = await adapter.submit(
        { ...unit, taskId: '22222222-2222-4222-8222-222222222222' },
        signal(),
      );
      stub.advance(); // A running, B queued
      expect(await adapter.cancel(a.executionId, signal())).toBe('NOT_SUPPORTED');
      expect(interruptRequests(stub)).toBe(0);
      expect((await adapter.queryStatus(a.executionId, signal())).state).toBe('EXECUTING');
      expect((await adapter.queryStatus(b.executionId, signal())).state).toBe('QUEUED');
      // Queued work is still cancelled precisely on such servers (delete by prompt id).
      expect(await adapter.cancel(b.executionId, signal())).toBe('CANCELLED');
      expect(stub.state.running?.id).toBe(a.executionId);
      await stub.close();
    }
    stub = null;
  });
});
