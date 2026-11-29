// Workstation-owned test transport; all implementation comes from Core public root.
import { randomUUID } from 'node:crypto';
import * as core from '@prompt-skills/h3-prompt-director';
import {
  context,
  DeterministicPlanningModel,
} from '../../../../docs/m09/precheck/fixtures/h04-inputs.mjs';

export async function createPublicNeutralFixture(mode = 't2v', projectId = randomUUID()) {
  const c = context(mode);
  c.platformId = 'hairuibo-workstation';
  c.project.id = projectId;
  c.chapter.id = randomUUID();
  const characterId = randomUUID();
  c.characters[0].characterId = characterId;
  for (const material of Object.values(c.materials).flat()) {
    material.materialId = randomUUID();
    material.subjectBindings = [characterId];
  }
  class NeutralTransport extends DeterministicPlanningModel {
    async parsePlanningRequest(input) {
      const parsed = await super.parsePlanningRequest(input);
      parsed.characterContexts[0].characterId = characterId;
      parsed.observableEvidence[0].characterId = characterId;
      return parsed;
    }
    async generate(request) {
      const response = await super.generate(request);
      return {
        ...response,
        data: JSON.parse(JSON.stringify(response.data).replaceAll('<Subject 1>', characterId)),
      };
    }
  }
  const transport = new NeutralTransport();
  const planning = await core.generateDirectorPlan({
    context: c,
    skillId: 'director',
    tokenMode: 'balanced',
    apiAdapter: transport,
    creativeProfile: 'MOVIE',
  });
  const definition = core
    .defaultTargetModelDefinitions()
    .find((entry) => entry.id === new core.H3Adapter().modelId);
  const envelope = {
    schemaVersion: 'hairuibo-workstation-prompt-context/1',
    sourceFingerprint: core.createContextFingerprint(c),
    sourceIds: [c.project.id, c.chapter.id, characterId],
    sourceProvenance: [],
    gaps: [],
    input: { kind: 'NATURAL_LANGUAGE', text: c.creationText },
    coreContext: c,
    configuration: {
      creativeProfile: 'MOVIE',
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: mode,
      targetModel: definition.id,
      modelVersion: definition.version,
      outputMode: definition.defaultOutputMode,
    },
  };
  return {
    director: { planning, context: envelope, sourceFingerprint: envelope.sourceFingerprint },
    transport,
  };
}
