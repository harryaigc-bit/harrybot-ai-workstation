// Workstation-owned deterministic transport; all Core consumption uses its package root.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as core from '@prompt-skills/h3-prompt-director';
import { context, DeterministicPlanningModel } from './h04-inputs.mjs';

class NeutralTransport extends DeterministicPlanningModel {
  async generate(request) {
    const response = await super.generate(request);
    return {
      ...response,
      data: JSON.parse(JSON.stringify(response.data).replaceAll('<Subject 1>', 'character-1')),
    };
  }
}

const forbidden =
  /ref2va|<(?:Subject|Picture|Video|Audio) \d+>|15\s*秒硬上限|"(?:grammar|taskRelationships|retentionAnalysis)"/i;

test('H04 GREEN: workstation root consumer accepts full neutral planning before choosing targets', async () => {
  for (const mode of ['t2v', 'i2v', 'fl2v', 'r2v', 'v2v', 'rv2v']) {
    const c = context(mode, mode.endsWith('v2v') ? 'continuation' : 'editing');
    const model = new NeutralTransport();
    const before = structuredClone(c);
    const result = await core.generateDirectorPlan({
      context: c,
      skillId: 'director',
      apiAdapter: model,
      creativeProfile: mode === 't2v' ? 'MOVIE' : 'SHORT_DRAMA',
    });
    assert.equal(result.validation.valid, true);
    assert.deepEqual(c, before);
    assert.equal(result.directorIR.scenes[0].id, c.chapter.id);
    assert.equal(result.directorIR.scenes[0].shots[0].duration, 61);
    assert.deepEqual(
      result.directorIR.legacy.segments.map((segment) => segment.durationSeconds),
      [61],
    );
    assert.deepEqual(core.inspectDirectorIR(result.directorIR.legacy), []);
    assert.equal(result.directorIR.legacy.sourceContext.generationKind, mode);
    assert.equal(result.directorIR.legacy.sourceContext.taskIntent, c.taskIntent);
    assert.ok(result.directorIR.legacy.subjects.some((subject) => subject.id === 'character-1'));
    assert.equal(
      result.directorIR.legacy.references.length,
      Object.values(c.materials).flat().length,
    );
    assert.ok(Object.isFrozen(result.directorIR.scenes[0].shots[0]));
    assert.ok(result.directorIR.legacy.metadata.knowledge.selectedDecisionIds.length);
    for (const request of model.requests) assert.doesNotMatch(request.prompt, forbidden);
    const snapshot = JSON.stringify(result);
    const calls = model.requests.length;
    const shot = result.directorIR.scenes[0].shots[0];
    const generationPlan = core.createGenerationPlanFromShot(shot);
    for (const adapter of [new core.H3Adapter(), new core.SeedanceAdapter('seedance_2_0')]) {
      const output = adapter.compile({
        directorIR: result.directorIR,
        generationPlan,
        segment: generationPlan.segments[0],
      });
      assert.equal(output.modelId, adapter.modelId);
      assert.ok(output.prompt.length);
    }
    assert.equal(JSON.stringify(result), snapshot);
    assert.equal(model.requests.length, calls);
  }
});

test('H04 public boundary rejects private imports', async () => {
  await assert.rejects(import('@prompt-skills/h3-prompt-director/src/engine.js'), {
    code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
  });
  await assert.rejects(import('@prompt-skills/h3-prompt-director/internal/planning.js'), {
    code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
  });
});
