import { expect, it } from 'vitest';
import { updatePromptConfiguration, type PromptConfiguration } from '@hairuibo/prompt-domain';
import {
  buildPromptContext,
  readPromptFacts,
  projectPromptControls,
  loadDirectorCore,
} from './index';
import { usePromptFactFixture } from './testing/fact-fixture';

const fixture = usePromptFactFixture();
const legacy: PromptConfiguration = {
  professionalLevel: 'director',
  tokenMode: 'balanced',
  generationMode: 't2v',
  targetModel: 'h3',
  modelVersion: 'version-1',
  outputMode: 'hairuibo_native_h3',
};

it.each([
  ['MOVIE', 'quick', 'quality'],
  ['MOVIE', 'precision', 'balanced'],
  ['SHORT_DRAMA', 'professional', 'balanced'],
  ['SHORT_DRAMA', 'director', 'economy'],
] as const)(
  'passes %s/%s/%s to the official Core profile resolver with invariant facts',
  async (creativeProfile, professionalLevel, tokenMode) => {
    const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
    const configured = updatePromptConfiguration(legacy, {
      creativeProfile,
      professionalLevel,
      tokenMode,
    });
    const context = await buildPromptContext(facts, { kind: 'SCRIPT' }, configured);
    const controls = projectPromptControls(context.configuration);
    expect(controls.planning).toEqual({ creativeProfile, skillId: professionalLevel, tokenMode });
    const core = await loadDirectorCore();
    const strategy = core.resolveCreativeStrategyContext(controls.planning.creativeProfile);
    expect(strategy?.profile).toBe(creativeProfile);
    const baseline = await buildPromptContext(facts, { kind: 'SCRIPT' }, legacy);
    expect(context.sourceFingerprint).toBe(baseline.sourceFingerprint);
    expect(context.script?.parsed).toEqual(baseline.script?.parsed);
    expect(context.coreContext.characters).toEqual(baseline.coreContext.characters);
  },
);

it('uses the Core legacy path for an existing MOVIE-type project with no explicitly selected profile', async () => {
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  expect(facts.project.value.type).toBe('MOVIE');
  const context = await buildPromptContext(
    facts,
    { kind: 'SCRIPT' },
    updatePromptConfiguration(legacy, {}),
  );
  const controls = projectPromptControls(context.configuration);
  expect(controls.planning).not.toHaveProperty('creativeProfile');
  expect(
    (await loadDirectorCore()).resolveCreativeStrategyContext(controls.planning.creativeProfile),
  ).toBeUndefined();
});
