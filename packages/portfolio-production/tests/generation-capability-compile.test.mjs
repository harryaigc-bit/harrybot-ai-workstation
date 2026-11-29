import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PortfolioGenerationService } from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedGenerationPortfolio } from './production-generation-fixture.mjs';
const fixture = useWorkspaceFixture();
test('a new capability version requires recompilation from accepted IR before it can create a READY generation plan', async () => {
  const { saved, target, segmentId, production } = await seedGenerationPortfolio(fixture);
  await assert.rejects(
    new PortfolioGenerationService(fixture.db).create(
      fixture.projectId,
      saved.revision,
      segmentId,
      saved.state.shots[0].shotId,
      saved.state.promptBindings[0].id,
      {
        ...target,
        profile: { ...target.profile, capabilityVersion: 'different-uncompiled-capability/1' },
      },
    ),
  );
  assert.deepEqual(production.repository.load(fixture.projectId), saved);
});
