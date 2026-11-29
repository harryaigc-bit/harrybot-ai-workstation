import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import * as core from '@prompt-skills/h3-prompt-director';
import * as engine from '../dist/index.js';
import {
  context,
  DeterministicPlanningModel,
} from '../../../docs/m09/precheck/fixtures/h04-inputs.mjs';

// Real Core/normalizer/validator/native compiler. Only the planning transport is deterministic.
for (const profile of ['MOVIE', 'SHORT_DRAMA']) {
  for (const skillId of ['quick', 'director', 'professional', 'precision']) {
    for (const tokenMode of ['quality', 'balanced', 'economy']) {
      test(`H3 full chain ${profile}/${skillId}/${tokenMode}`, async () => {
        const c = context();
        c.platformId = 'hairuibo-workstation';
        c.project.id = randomUUID();
        c.chapter.id = randomUUID();
        c.targetDuration = 60;
        c.skillId = skillId;
        c.characters[0].characterId = randomUUID();
        const subjectId = c.characters[0].characterId;
        const arcs = [
          {
            subjectId,
            stages: [
              {
                timeStart: 0,
                timeEnd: 60,
                emotion: '克制',
                intensity: 3,
                trigger: '阅读消息',
                externalExpression: '眉间收紧后舒展，缓慢呼气，目光看向水面',
              },
            ],
          },
        ];
        class Transport extends DeterministicPlanningModel {
          async parsePlanningRequest(input) {
            const parsed = await super.parsePlanningRequest(input);
            parsed.characterContexts[0].characterId = subjectId;
            parsed.observableEvidence[0].characterId = subjectId;
            return parsed;
          }
          async generate(request) {
            assert.equal(request.metadata.tokenMode, tokenMode);
            assert.equal(request.metadata.professionalLevel, skillId);
            const response = await super.generate(request);
            if (request.purpose === 'emotion_direct') return { data: { emotionArcs: arcs } };
            const plan = response.data.plan ?? response.data;
            if (plan.segments) {
              Object.assign(
                plan,
                JSON.parse(JSON.stringify(plan).replaceAll('<Subject 1>', subjectId)),
              );
              plan.segments[0].duration = 60;
              plan.segments[0].shots[0].endTime = 60;
              plan.storyBeats[0].estimatedDuration = 60;
              plan.emotionArcs = arcs;
            }
            return response;
          }
        }
        const configuration = {
          creativeProfile: profile,
          professionalLevel: skillId,
          tokenMode,
          generationMode: 't2v',
          targetModel: 'minimax_h3',
          modelVersion: 'h3',
          outputMode: 'hairuibo_native_h3',
          outputLanguages: { final: 'zh', dimensions: 'zh', emotion: 'zh' },
        };
        const workspace = {
          schemaVersion: 'hairuibo-workstation-prompt-context/1',
          sourceFingerprint: core.createContextFingerprint(c),
          sourceIds: [c.project.id, c.chapter.id, subjectId],
          sourceProvenance: [],
          gaps: [],
          input: { kind: 'NATURAL_LANGUAGE', text: c.creationText },
          coreContext: c,
          configuration,
        };
        const before = JSON.stringify(workspace);
        const transport = new Transport();
        const director = await engine.generateWorkspaceDirector(workspace, transport, {
          maxRepairAttempts: 0,
        });
        assert.equal(director.planning.validation.valid, true);
        assert.equal(director.planning.tokenMode, tokenMode);
        assert.equal(director.planning.creativeStrategy.profile, profile);
        assert.deepEqual(
          transport.requests.map((r) => r.purpose),
          core.getPromptSkillExecutionPolicy(skillId).expectedPlanningStages,
        );
        assert.equal(director.planning.repairAttempts, 0);
        const compiled = await engine.compileWorkspaceModel({
          director,
          selection: configuration,
          createdAt: '2026-11-03T08:00:00Z',
        });
        assert.ok(compiled.version.prompt.includes('详细描述:'));
        assert.ok(compiled.version.prompt.includes('手机'));
        assert.equal(compiled.version.modelId, 'minimax_h3');
        console.info(
          JSON.stringify({
            profile,
            skillId,
            tokenMode,
            calls: transport.requests.length,
            inputChars: transport.requests.reduce(
              (sum, r) => sum + r.prompt.length + r.systemPrompt.length,
              0,
            ),
            contextChars: director.planning.executionMetrics.stages.reduce(
              (sum, s) => sum + s.contextChars,
              0,
            ),
            finalChars: compiled.version.prompt.length,
          }),
        );
        assert.equal(JSON.stringify(workspace), before);
      });
    }
  }
}
