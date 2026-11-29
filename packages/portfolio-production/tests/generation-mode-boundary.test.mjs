import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PortfolioGenerationService } from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedGenerationPortfolio } from './production-generation-fixture.mjs';
const fixture = useWorkspaceFixture();
test('a host-supplied capability limit cannot falsely claim the bundled-default source', async () => {
  const { saved, target, segmentId, production } = await seedGenerationPortfolio(fixture);
  await assert.rejects(
    new PortfolioGenerationService(fixture.db).create(
      fixture.projectId,
      saved.revision,
      segmentId,
      saved.state.shots[0].shotId,
      saved.state.promptBindings[0].id,
      { profile: target.profile, source: 'bundled_default' },
    ),
  );
  assert.deepEqual(production.repository.load(fixture.projectId), saved);
});
test('persistent generation mode cannot be changed away from the exact compiled Prompt Version and handoff snapshot', async () => {
  const { saved, target, segmentId, production } = await seedGenerationPortfolio(fixture);
  const next = await new PortfolioGenerationService(fixture.db).create(
    fixture.projectId,
    saved.revision,
    segmentId,
    saved.state.shots[0].shotId,
    saved.state.promptBindings[0].id,
    target,
  );
  const changed = structuredClone(next.state);
  changed.generationSegments[0].generationMode = 'r2v';
  assert.throws(() => production.repository.save(fixture.projectId, changed, next.revision));
  assert.deepEqual(production.repository.load(fixture.projectId), next);
});
