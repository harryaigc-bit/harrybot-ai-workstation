import { loadDirectorCore } from '@hairuibo/prompt-engine';
import {
  context,
  DeterministicPlanningModel,
} from '../../../docs/m09/precheck/fixtures/h04-inputs.mjs';

// Test-only transport supplies structured model responses; Core owns all planning.
export async function portfolioDirectorFixture(projectId, duration, revision = 1) {
  const core = await loadDirectorCore();
  const c = context();
  c.platformId = 'hairuibo-workstation';
  c.project.id = projectId;
  c.targetDuration = duration;
  c.creationText += ` 方案${revision}`;
  class Transport extends DeterministicPlanningModel {
    async generate(request) {
      const response = await super.generate(request);
      const plan = response.data?.segments ? response.data : response.data?.plan;
      if (plan) {
        plan.storyBeats[0].estimatedDuration = duration;
        const segment = plan.segments[0];
        segment.duration = duration;
        const shot = segment.shots[0];
        shot.id = `shot-${revision}-1`;
        shot.endTime = duration / 2;
        segment.shots.push({
          ...structuredClone(shot),
          id: `shot-${revision}-2`,
          startTime: duration / 2,
          endTime: duration,
        });
      }
      return response;
    }
  }
  const planning = await core.generateDirectorPlan({
    context: c,
    skillId: 'director',
    tokenMode: 'balanced',
    apiAdapter: new Transport(),
    creativeProfile: 'MOVIE',
  });
  const definition = core.defaultTargetModelDefinitions().find((item) => item.id === 'minimax_h3');
  const envelope = {
    schemaVersion: 'hairuibo-workstation-prompt-context/1',
    sourceFingerprint: core.createContextFingerprint(c),
    sourceIds: [projectId],
    sourceProvenance: [],
    gaps: [],
    input: { kind: 'NATURAL_LANGUAGE', text: c.creationText },
    coreContext: c,
    configuration: {
      creativeProfile: 'MOVIE',
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: definition.id,
      modelVersion: definition.version,
      outputMode: definition.defaultOutputMode,
    },
  };
  return { planning, context: envelope, sourceFingerprint: envelope.sourceFingerprint };
}
