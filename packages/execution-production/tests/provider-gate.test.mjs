import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { ExecutionFailureError } from '@hairuibo/execution-domain';
import { admitExecutionPackage, assertCoreTransition, COMFYUI_PROVIDER } from '../src/index.ts';
import { prepareWorkflowSource } from '../../workflow-production/tests/native-fixture.mjs';
import { useExecutionFixture } from './execution-fixture.mjs';

const fixture = useExecutionFixture();
const UNIT = { target: 'COMFYUI', format: 'COMFYUI_UI', adapterVersion: 'hairuibo-h3-ui/1' };
const ONLINE = { available: true, endpoint: 'http://127.0.0.1:8188', runtimeVersion: 'stub-0.0.0' };
const now = () => '2026-10-11T02:00:00.000Z';

async function canonicalPackage() {
  await prepareWorkflowSource(fixture);
  const canonical = await new PromptWorkspaceRepository(fixture.db).load(fixture.projectId);
  assert.ok(canonical.state.executionPackages.length > 0);
  return canonical.state.executionPackages[0];
}

async function failure(work) {
  try {
    await work;
  } catch (error) {
    assert.ok(error instanceof ExecutionFailureError, String(error));
    return error;
  }
  assert.fail('expected an execution failure');
}

test('a real Director Core package is admitted for the active ComfyUI provider', async () => {
  const pkg = await canonicalPackage();
  const admission = await admitExecutionPackage({ pkg, unit: UNIT, runtime: ONLINE, now });
  assert.equal(admission.providerId, COMFYUI_PROVIDER.id);
  assert.equal(admission.capabilityId, 'comfyui:hairuibo-h3-ui/1:minimax_h3:h3');
  assert.equal(admission.coreTask.schemaVersion, 'hairuibo-execution-task/1');
  assert.equal(admission.coreTask.status, 'queued');
  assert.equal(admission.coreTask.packageId, pkg.id);
});

test('an unavailable runtime is PROVIDER_UNAVAILABLE through the public resolver', async () => {
  const pkg = await canonicalPackage();
  const error = await failure(
    admitExecutionPackage({ pkg, unit: UNIT, runtime: { ...ONLINE, available: false }, now }),
  );
  assert.equal(error.code, 'PROVIDER_UNAVAILABLE');
  assert.match(error.detail, /\$\.provider\.status/u);
});

test('capability facts are checked by Core independently of the request', async () => {
  const pkg = await canonicalPackage();
  // Duration beyond the adopted single-clip limit is refused by the CapabilityValidator.
  const tooLong = structuredClone(pkg);
  tooLong.capabilityProfile.maxSingleClipDurationSeconds = 0.5;
  const longError = await failure(
    admitExecutionPackage({ pkg: tooLong, unit: UNIT, runtime: ONLINE, now }),
  );
  assert.ok(['CAPABILITY_MISMATCH', 'PACKAGE_INVALID'].includes(longError.code));
  // A package without explicit AssetContext is not an execution input for Core's adapter.
  const noAssets = structuredClone(pkg);
  delete noAssets.assetContext;
  assert.equal(
    (await failure(admitExecutionPackage({ pkg: noAssets, unit: UNIT, runtime: ONLINE, now })))
      .code,
    'PACKAGE_INVALID',
  );
  // Workflow adapters outside the provider declaration are not executed.
  assert.equal(
    (
      await failure(
        admitExecutionPackage({
          pkg,
          unit: { ...UNIT, adapterVersion: 'other/1' },
          runtime: ONLINE,
          now,
        }),
      )
    ).code,
    'WORKFLOW_INVALID',
  );
  assert.equal(
    (
      await failure(
        admitExecutionPackage({
          pkg,
          unit: { ...UNIT, format: 'COMFYUI_API' },
          runtime: ONLINE,
          now,
        }),
      )
    ).code,
    'WORKFLOW_INVALID',
  );
});

test('recorded transitions are also legal in Core public execution lifecycle', async () => {
  await assertCoreTransition(
    { status: 'READY', phase: 'NOT_SUBMITTED' },
    { status: 'RUNNING', phase: 'QUEUED' },
  );
  await assertCoreTransition(
    { status: 'RUNNING', phase: 'QUEUED' },
    { status: 'PROCESSING_OUTPUT', phase: 'FINISHED' },
  );
  await assertCoreTransition(
    { status: 'PROCESSING_OUTPUT', phase: 'FINISHED' },
    { status: 'COMPLETED', phase: 'FINISHED' },
  );
  await assertCoreTransition(
    { status: 'CREATED', phase: 'NOT_SUBMITTED' },
    { status: 'CANCELLED', phase: 'NOT_SUBMITTED' },
  );
  await assert.rejects(
    assertCoreTransition(
      { status: 'COMPLETED', phase: 'FINISHED' },
      { status: 'FAILED', phase: 'FINISHED' },
    ),
    { code: 'ILLEGAL_TRANSITION' },
  );
});
