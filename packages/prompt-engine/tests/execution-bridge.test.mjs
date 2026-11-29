import assert from 'node:assert/strict';
import { test, before } from 'node:test';
import { randomUUID } from 'node:crypto';
import * as core from '@prompt-skills/h3-prompt-director';
import * as engine from '../dist/index.js';
import { createPublicNeutralFixture } from './support/neutral-planning.mjs';

let fixture;
before(async () => {
  if (typeof engine.buildWorkspaceExecutionPackage === 'function')
    fixture = await createPublicNeutralFixture();
});
const generatedAt = '2026-10-09T00:00:00.000Z';

async function prepared() {
  assert.equal(typeof engine.buildWorkspaceExecutionPackage, 'function');
  const platform = core.createDefaultTargetPlatform();
  const original = platform.capabilities.get('minimax_h3');
  const profile = {
    ...original,
    capabilityVersion: 'test-confirmed-h3/1',
    maxSingleClipDurationSeconds: 15,
    supportedGenerationModes: ['t2v'],
    modelSpecific: { ...original.modelSpecific, generationModesVerified: true },
  };
  const compiled = await engine.compileWorkspaceModel({
    director: fixture.director,
    selection: fixture.director.context.configuration,
    createdAt: generatedAt,
    adapterOptions: { targetCapabilityOverride: { profile, source: 'test_override' } },
  });
  const handoff = await engine.createWorkspaceExecutionHandoff(
    compiled.version,
    profile.maxSingleClipDurationSeconds,
  );
  return {
    compiled,
    handoff,
    profile,
    definition: platform.models.get('minimax_h3'),
    projectId: fixture.director.context.coreContext.project.id,
  };
}

test('A09 builds the actual public package from the adopted immutable Version and capability-bounded handoff', async () => {
  const value = await prepared();
  const input = {
    ...value,
    history: value.compiled.history,
    versionId: value.compiled.version.id,
    segmentId: value.handoff.plan.segments[0].id,
    capabilitySource: 'test_override',
    generatedAt,
  };
  const result = await engine.buildWorkspaceExecutionPackage(input);
  assert.equal(result.schemaVersion, core.GENERATION_EXECUTION_PACKAGE_VERSION);
  assert.equal(result.modelVersion, 'h3');
  assert.equal(result.promptVersion.id, value.compiled.version.id);
  assert.equal(core.validateGenerationExecutionPackage(result).valid, true);
  assert.ok(result.handoff.plan.segments.every((segment) => segment.duration <= 15));
  assert.equal(result.handoff.plan.sourceShot.duration, 61);
  assert.equal(result.promptVersion.sourceDirectorIR.scenes[0].shots[0].duration, 61);
});

test('A09 refuses unadopted, stale, borrowed Project and unknown-capability execution', async () => {
  const value = await prepared();
  const input = {
    ...value,
    history: value.compiled.history,
    versionId: value.compiled.version.id,
    segmentId: value.handoff.plan.segments[0].id,
    capabilitySource: 'test_override',
    generatedAt,
  };
  await assert.rejects(
    engine.buildWorkspaceExecutionPackage({ ...input, projectId: randomUUID() }),
    { code: 'HAIRUIBO_PRM_E_0004' },
  );
  await assert.rejects(
    engine.buildWorkspaceExecutionPackage({
      ...input,
      profile: { ...value.profile, maxSingleClipDurationSeconds: null },
    }),
    { code: 'HAIRUIBO_PRM_E_0006' },
  );
  const stale = await engine.evaluateWorkspacePromptStaleness(input.history, {
    ...fixture.director.context,
    sourceFingerprint: 'changed-source',
  });
  await assert.rejects(engine.buildWorkspaceExecutionPackage({ ...input, history: stale }), {
    code: 'HAIRUIBO_PRM_E_0009',
  });
});

test('A09 resolves registered/unavailable/unknown and independently validates Provider capability', async () => {
  const value = await prepared();
  const pkg = await engine.buildWorkspaceExecutionPackage({
    ...value,
    history: value.compiled.history,
    versionId: value.compiled.version.id,
    segmentId: value.handoff.plan.segments[0].id,
    capabilitySource: 'test_override',
    generatedAt,
  });
  assert.equal(typeof engine.createWorkspaceProviderBridge, 'function');
  const capabilityId = randomUUID();
  const providerId = randomUUID();
  const definition = {
    id: providerId,
    name: 'test-only-provider',
    capabilityProfile: capabilityId,
    status: 'active',
  };
  const capability = {
    id: capabilityId,
    profile: value.profile,
    modelDefinition: value.definition,
    source: 'test_override',
    multiSegment: true,
  };
  const bridge = await engine.createWorkspaceProviderBridge([definition], [capability]);
  assert.equal(bridge.resolver.resolveForProvider(pkg, providerId).status, 'compatible');
  assert.equal(bridge.resolver.resolveForProvider(pkg, randomUUID()).status, 'invalid');
  const unknown = await engine.createWorkspaceProviderBridge([definition], []);
  assert.equal(unknown.resolver.resolveForProvider(pkg, providerId).status, 'needs_capability');
  const mismatch = await engine.createWorkspaceProviderBridge(
    [definition],
    [{ ...capability, profile: { ...value.profile, modelVersion: 'incorrect-version' } }],
  );
  assert.notEqual(mismatch.resolver.resolveForProvider(pkg, providerId).status, 'compatible');
  const inactive = await engine.createWorkspaceProviderBridge(
    [{ ...definition, status: 'inactive' }],
    [capability],
  );
  assert.equal(inactive.resolver.resolveForProvider(pkg, providerId).status, 'invalid');
  assert.equal(
    bridge.resolver.resolveForProvider({ ...pkg, generationMode: 'unsupported' }, providerId)
      .status,
    'invalid',
  );
  const unknownMode = await engine.createWorkspaceProviderBridge(
    [definition],
    [
      {
        ...capability,
        profile: {
          ...value.profile,
          modelSpecific: { ...value.profile.modelSpecific, generationModesVerified: false },
        },
      },
    ],
  );
  assert.notEqual(unknownMode.resolver.resolveForProvider(pkg, providerId).status, 'compatible');
});

test('A09 public synchronous ExecutionAdapter always checks ProviderResolver before queued/status/cancel/result', async () => {
  const value = await prepared();
  const pkg = await engine.buildWorkspaceExecutionPackage({
    ...value,
    history: value.compiled.history,
    versionId: value.compiled.version.id,
    segmentId: value.handoff.plan.segments[0].id,
    capabilitySource: 'test_override',
    generatedAt,
  });
  const providerId = randomUUID();
  const capabilityId = randomUUID();
  const bridge = await engine.createWorkspaceProviderBridge(
    [
      {
        id: providerId,
        name: 'test-only-sync-provider',
        capabilityProfile: capabilityId,
        status: 'active',
      },
    ],
    [
      {
        id: capabilityId,
        profile: value.profile,
        modelDefinition: value.definition,
        source: 'test_override',
        multiSegment: true,
      },
    ],
  );
  let stored;
  const provider = {
    id: providerId,
    submit(input) {
      stored = {
        schemaVersion: core.PROVIDER_TASK_VERSION,
        id: randomUUID(),
        providerId,
        packageId: input.id,
        segmentId: input.segmentId,
        status: 'queued',
      };
      return structuredClone(stored);
    },
    query() {
      return structuredClone(stored);
    },
    cancel() {
      stored.status = 'cancelled';
      return structuredClone(stored);
    },
  };
  const adapter = await engine.createWorkspaceExecutionAdapter(
    provider,
    bridge.resolver,
    () => generatedAt,
  );
  const task = adapter.submit(pkg);
  assert.equal(task.status, 'queued');
  assert.equal(adapter.status(task.id), 'queued');
  assert.equal(adapter.cancel(task.id), 'cancelled');
  assert.equal(adapter.result(task.id).status, 'cancelled');
  const unavailable = await engine.createWorkspaceProviderBridge([], []);
  const blocked = await engine.createWorkspaceExecutionAdapter(
    provider,
    unavailable.resolver,
    () => generatedAt,
  );
  assert.throws(() => blocked.submit(pkg));
  await assert.rejects(engine.createWorkspaceExecutionAdapter(provider, undefined), {
    code: 'HAIRUIBO_PRM_E_0005',
  });
});
