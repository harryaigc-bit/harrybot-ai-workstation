import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useWorkspaceFixture } from './workspace-fixture.mjs';
import { createPublicNeutralFixture } from '../../prompt-engine/tests/support/neutral-planning.mjs';
import {
  loadDirectorCore,
  compileWorkspaceModel,
  activateWorkspacePromptVersion,
  createWorkspaceExecutionHandoff,
  buildWorkspaceExecutionPackage,
} from '@hairuibo/prompt-engine';
import { PromptWorkspaceRepository } from '../src/index.ts';

const fixture = useWorkspaceFixture();
test('real Seedance i2v reference syntax survives repository history, execution and reload without credential exemptions elsewhere', async () => {
  const core = await loadDirectorCore();
  const { director } = await createPublicNeutralFixture('i2v', fixture.projectId);
  const profile = core.createSeedanceCapabilityProfile('seedance_2_0', {
    capabilityVersion: 'a14-test-declared-seedance/1',
    maxSingleClipDurationSeconds: 15,
    supportedGenerationModes: ['i2v'],
    referenceImage: { supported: true, maxCount: 1 },
    modelSpecific: { generationModesVerified: true },
  });
  const selection = {
    ...director.context.configuration,
    targetModel: 'seedance_2_0',
    modelVersion: '2.0',
    outputMode: 'hairuibo_native',
  };
  const createdAt = '2026-10-09T00:00:00.000Z';
  const compiled = await compileWorkspaceModel({
    director,
    selection,
    createdAt,
    adapterOptions: { targetCapabilityOverride: { profile, source: 'test_override' } },
  });
  assert.equal(
    compiled.version.legacyVersion.content.structuredOutput.value.references[0].token,
    '@Image1',
  );
  const history = await activateWorkspacePromptVersion(compiled.history, compiled.version.id);
  const state = JSON.parse(
    JSON.stringify({
      ...fixture.draft(),
      configuration: selection,
      input: director.context.input,
      context: { ...director.context, configuration: selection },
      director,
      history,
    }),
  );
  const repository = new PromptWorkspaceRepository(fixture.db);
  assert.equal(core.validatePromptVersionHistory(history.core).valid, true);
  assert.ok(
    core
      .findCredentialKeys(state)
      .some((path) => path.startsWith('history.core.versions[0].') && path.endsWith('.token')),
  );
  await repository.save(fixture.projectId, state, 0);
  assert.deepEqual((await repository.load(fixture.projectId)).state, state);
  const handoff = await createWorkspaceExecutionHandoff(compiled.version, 15);
  const pkg = await buildWorkspaceExecutionPackage({
    history,
    projectId: fixture.projectId,
    versionId: compiled.version.id,
    handoff,
    segmentId: handoff.plan.segments[0].id,
    profile,
    definition: core.createDefaultTargetPlatform().models.get('seedance_2_0'),
    capabilitySource: 'test_override',
    generatedAt: createdAt,
  });
  const complete = JSON.parse(JSON.stringify({ ...state, executionPackages: [pkg] }));
  const referencePath = core
    .findCredentialKeys(history.core.versions[0])
    .find((path) => path.endsWith('.token'));
  await repository.save(fixture.projectId, complete, 1);
  assert.deepEqual(
    (await new PromptWorkspaceRepository(fixture.db).load(fixture.projectId)).state,
    complete,
  );
  for (const [field, key, token] of [
    ['controls', 'token', '@Image1'],
    ['controls', 'token', 'actual-secret'],
    ['controls', 'apiKey', 'actual-secret'],
    ['configuration', 'bearer', 'actual-secret'],
  ]) {
    const bad = { ...complete, [field]: { ...complete[field], [key]: token } };
    await assert.rejects(repository.save(fixture.projectId, bad, 2), {
      code: field === 'configuration' ? 'HAIRUIBO_PRM_E_0005' : 'HAIRUIBO_PRM_E_0010',
    });
  }
  await assert.rejects(
    repository.save(
      fixture.projectId,
      {
        ...complete,
        [`history.core.versions[0].${referencePath.slice(0, -6)}`]: { token: 'actual-secret' },
      },
      2,
    ),
    { code: 'HAIRUIBO_PRM_E_0010' },
  );
  assert.equal((await repository.load(fixture.projectId)).revision, 2);
  assert.deepEqual(fixture.db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.deepEqual(fixture.db.prepare('PRAGMA integrity_check').get(), { integrity_check: 'ok' });
});
