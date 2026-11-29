// External consumer. Production Core imports are exclusively the package root.
// All model responses below are deterministic fixtures, not a live provider.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as core from '@prompt-skills/h3-prompt-director';

import { context, neutralFixturePlan, DeterministicPlanningModel } from './h04-inputs.mjs';

test('CONTROL: public builder preserves six modes, source IDs, references and constraints from a supplied neutral fixture plan', () => {
  for (const mode of ['t2v', 'i2v', 'fl2v', 'r2v', 'v2v', 'rv2v'])
    for (const intent of mode.endsWith('v2v') ? ['editing', 'continuation'] : ['editing']) {
      const c = context(mode, intent);
      const subjects = new core.SubjectResolver().resolve(c);
      const resolution = new core.H3ModeAdapter().resolve(c, subjects);
      const ir = core.buildDirectorIR({
        context: c,
        plan: neutralFixturePlan(),
        subjects,
        labels: core.h3LabelMap(subjects, resolution.referenceBindings),
        planningSkillId: 'director',
      });
      assert.equal(ir.irVersion, 'hairuibo-director-ir/1');
      assert.equal(ir.segments[0].durationSeconds, 61);
      assert.equal(ir.sourceContext.generationKind, mode);
      assert.equal(ir.sourceContext.taskIntent, intent);
      assert.equal(ir.projectFacts.projectId, 'project-1');
      assert.equal(ir.projectFacts.chapterId, 'scene-1');
      assert.equal(ir.subjects[0].id, 'character-1');
      assert.deepEqual(
        ir.constraints.map((x) => [x.kind, x.text]),
        [
          ['required', '将手机收入口袋'],
          ['forbidden', '哭泣'],
        ],
      );
      assert.equal(ir.references.length, Object.values(c.materials).flat().length);
      assert.ok(ir.references.every((x) => x.subjectIds.includes('character-1')));
      assert.ok(Object.isFrozen(ir));
      assert.deepEqual(core.inspectDirectorIR(ir), []);
      const before = JSON.stringify(ir);
      for (const targetModelId of [
        'minimax_h3',
        'seedance_2_0',
        'seedance_2_5',
        'kling_3_0',
        'veo_3_1',
      ])
        core.compileForTarget({
          directorIR: ir,
          targetModelId,
          outputMode: targetModelId === 'minimax_h3' ? 'hairuibo_native_h3' : 'hairuibo_native',
        });
      assert.equal(JSON.stringify(ir), before);
    }
});

test('CONTROL: public Script -> Drama -> Planning leaves Shot planning absent', () => {
  const document = {
    id: 'script-1',
    characters: [{ id: 'character-1', name: '林岚' }],
    scenes: [
      {
        id: 'scene-1',
        index: 0,
        characters: ['character-1'],
        dialogues: [],
        actions: [{ description: '将手机收入口袋', actor: '林岚', intent: '等待' }],
        beats: [{ id: 'beat-1', type: 'action', event: '收起手机', purpose: '等待' }],
      },
    ],
  };
  const mapped = core.mapScriptDocumentToDirectorIR(document);
  const scene = core.mapDramaToDirectorScene(document.scenes[0], core.understandDrama(document));
  const planned = core.mapDirectorPlanningToScene(scene, {
    creativeStrategy: core.resolveCreativeStrategyContext('MOVIE'),
  });
  assert.equal(mapped.irVersion, 'hairuibo-director-ir/2');
  assert.deepEqual(mapped.scenes[0].shots, []);
  assert.deepEqual(planned.shots, []);
  assert.ok(planned.directorPlanning.decision);
  assert.throws(
    () =>
      core.mapDirectorDecisionToShotDesign(planned.directorPlanning.decision, undefined, planned),
    /./,
  );
});

test('H04 RED: existing generatePrompt must emit the unsplit 61-second neutral plan before family compiler limits', async () => {
  const model = new DeterministicPlanningModel();
  const result = await core.generatePrompt({
    context: context(),
    skillId: 'director',
    apiAdapter: model,
    creativeProfile: 'MOVIE',
  });
  const output = core.toDirectorIntegrationOutput(result);
  const planner = model.requests.find((x) => x.purpose === 'director_plan');
  console.log(
    JSON.stringify({
      fixtureModel: 'deterministic-not-live',
      validationValid: result.validation.valid,
      plannerReceived15SecondLayout: planner.prompt.includes('15 秒硬上限容量布局'),
      emittedDurations: output.directorIR.segments.map((x) => x.durationSeconds),
      totalDuration: output.directorIR.segments.reduce((sum, x) => sum + x.durationSeconds, 0),
      constraints: output.directorIR.constraints,
      sourceKind: output.directorIR.sourceContext.generationKind,
    }),
  );
  assert.deepEqual(
    output.directorIR.segments.map((x) => x.durationSeconds),
    [61],
    'H04 needs target-neutral preplanning; H3 15-second splitting is already baked into emitted canonical /1',
  );
});

test('CONTROL: public request options reject raising generation runtime cap beyond H3 limit', () => {
  assert.throws(() => core.resolveOptions({ maxSegmentDuration: 61 }), /15/);
});
