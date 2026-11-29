import { expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import {
  PortfolioExecutionService,
  PortfolioGenerationService,
} from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { seedGenerationPortfolio } from '../../../../../packages/portfolio-production/tests/production-generation-fixture.mjs';
import { PromptWorkspaceService } from './prompt-workspace-service';
import { PromptSessionGuard } from './prompt-session-guard';
import { createPromptFactReaders } from './prompt-fact-readers';
const fixture = useWorkspaceFixture();
it('public Prompt LOAD refreshes a newer canonical Portfolio publication and preserves its immutable Version/package history', async () => {
  const seeded = await seedGenerationPortfolio(fixture);
  const repository = new PromptWorkspaceRepository(fixture.db);
  const scope = {
    projectId: fixture.projectId,
    sessionId: 'public-refresh-test',
    requestId: randomUUID(),
    revision: 0,
  };
  const service = new PromptWorkspaceService({
    repository,
    guard: new PromptSessionGuard(() => ({ ...scope, readOnly: false })),
    readers: createPromptFactReaders(fixture.db, fixture.db),
    planning: async () => {
      throw new Error('Not invoked');
    },
    execution: async () => {
      throw new Error('Not invoked');
    },
    media: async () => {
      throw new Error('Not invoked');
    },
    modelOptions: async () => ({ targets: [], planning: [] }),
  });
  const old = await service.load(scope);
  const shot = seeded.saved.state.shots[0],
    binding = seeded.saved.state.promptBindings[0];
  if (!shot || !binding) throw new Error('Missing populated fixture');
  let saved = await new PortfolioGenerationService(fixture.db).create(
    fixture.projectId,
    seeded.saved.revision,
    shot.segmentId,
    shot.shotId,
    binding.id,
    seeded.target,
  );
  const generation = saved.state.generationSegments[0];
  if (!generation) throw new Error('Missing real generation');
  saved = await new PortfolioExecutionService(fixture.db).create(
    fixture.projectId,
    saved.revision,
    shot.segmentId,
    shot.shotId,
    generation.generationSegmentId,
  );
  const canonical = await repository.load(fixture.projectId);
  expect(canonical?.revision).toBeGreaterThan(old.revision);
  const refreshed = await service.load({ ...scope, requestId: randomUUID() });
  expect(refreshed.revision).toBe(canonical?.revision);
  expect(refreshed.state).toEqual(canonical?.state);
  expect(refreshed.state.history.core.versions).toEqual(old.state.history.core.versions);
  expect(refreshed.state.executionPackages.at(-1)?.id).toBe(
    saved.state.packageBindings.at(-1)?.executionPackageId,
  );
  service.dispose();
}, 120000);
