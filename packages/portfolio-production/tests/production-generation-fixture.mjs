import { loadDirectorCore } from '@hairuibo/prompt-engine';
import { PortfolioDirectorService } from '@hairuibo/portfolio-production';
import { seedPromptPortfolio } from './production-prompt-fixture.mjs';
export async function seedGenerationPortfolio(fixture) {
  const seeded = await seedPromptPortfolio(fixture);
  const segmentId = seeded.saved.state.segments[0].id;
  let saved = await new PortfolioDirectorService(fixture.db).importAccepted(
    fixture.projectId,
    seeded.saved.revision,
    segmentId,
  );
  saved = await seeded.service.bind(
    fixture.projectId,
    saved.revision,
    segmentId,
    seeded.versions[0].id,
  );
  const core = await loadDirectorCore();
  const platform = core.createDefaultTargetPlatform();
  const profile = {
    ...platform.capabilities.get('minimax_h3'),
    capabilityVersion: seeded.versions[0].legacyVersion.capability.capabilityProfileVersion,
    maxSingleClipDurationSeconds: 15,
    supportedGenerationModes: ['t2v'],
  };
  profile.modelSpecific = { ...profile.modelSpecific, generationModesVerified: true };
  return {
    ...seeded,
    saved,
    segmentId,
    core,
    platform,
    target: { profile, source: 'test_override' },
  };
}
