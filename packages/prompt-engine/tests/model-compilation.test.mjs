import assert from 'node:assert/strict';
import { test, before } from 'node:test';
import * as core from '@prompt-skills/h3-prompt-director';
import * as engine from '../dist/index.js';
import { createPublicNeutralFixture } from './support/neutral-planning.mjs';

let fixture;
before(async () => {
  fixture = await createPublicNeutralFixture();
});
const createdAt = '2026-10-09T00:00:00.000Z';

for (const modelId of ['minimax_h3', 'seedance_2_0', 'seedance_2_5', 'kling_3_0', 'veo_3_1', 'google_omni_flash_1_2']) {
  test(`A08 ${modelId} compiles its own real native representation from the same accepted IR`, async () => {
    const definition = core.defaultTargetModelDefinitions().find((entry) => entry.id === modelId);
    const snapshot = JSON.stringify(fixture.director);
    const calls = fixture.transport.requests.length;
    const result = await engine.compileWorkspaceModel({
      director: fixture.director,
      selection: {
        targetModel: definition.id,
        modelVersion: definition.version,
        outputMode: definition.defaultOutputMode,
        generationMode: 't2v',
      },
      createdAt,
    });
    assert.equal(result.version.modelId, modelId);
    assert.equal(result.version.legacyVersion.target.targetModelVersion, definition.version);
    assert.ok(result.version.prompt.length);
    assert.equal(JSON.stringify(fixture.director), snapshot);
    assert.equal(fixture.transport.requests.length, calls);
    assert.deepEqual(result.version.sourceDirectorIR, fixture.director.planning.directorIR);
    assert.notEqual(
      result.version.legacyVersion.capability.capabilityVerificationState,
      'host_verified',
    );
  });
}

for (const outputMode of [
  'hairuibo_native_h3',
  'aimixer_director',
  'imbutus_minimax_director',
  'eaglering_refdirector',
]) {
  test(`A08 H3 ${outputMode} uses its real output renderer and retains frozen identity`, async () => {
    const selection = { ...fixture.director.context.configuration, outputMode };
    const result = await engine.compileWorkspaceModel({
      director: fixture.director,
      selection: {
        targetModel: selection.targetModel,
        modelVersion: selection.modelVersion,
        outputMode,
        generationMode: selection.generationMode,
      },
      createdAt,
    });
    assert.equal(result.version.legacyVersion.target.outputMode, outputMode);
    assert.equal(result.version.legacyVersion.content.renderedOutput.outputMode, outputMode);
    assert.ok(result.version.prompt.length);
  });
}

for (const generationMode of ['i2v', 'fl2v', 'r2v', 'v2v', 'rv2v']) {
  test(`A08 H3 ${generationMode} recompiles official neutral facts through the model boundary`, async () => {
    const modeFixture = await createPublicNeutralFixture(generationMode);
    const selection = modeFixture.director.context.configuration;
    const before = JSON.stringify(modeFixture.director);
    const result = await engine.compileWorkspaceModel({
      director: modeFixture.director,
      selection: {
        targetModel: selection.targetModel,
        modelVersion: selection.modelVersion,
        outputMode: selection.outputMode,
        generationMode,
      },
      createdAt,
    });
    assert.equal(result.version.legacyVersion.target.generationMode, generationMode);
    assert.equal(JSON.stringify(modeFixture.director), before);
    assert.ok(result.version.prompt.length);
  });
}
