import { expect, it } from 'vitest';
import { useWorkspaceFixture } from './testing/workspace-fixture';
import { PromptWorkspaceRepository } from './index';

const fixture = useWorkspaceFixture();

it('captures the requested state before asynchronous validation', async () => {
  const repository = new PromptWorkspaceRepository(fixture.db);
  const draft = fixture.draft();
  const snapshot = structuredClone(draft);
  const pending = repository.save(fixture.projectId, draft, 0);
  draft.input = { kind: 'NATURAL_LANGUAGE', text: 'mutation after save began' };
  expect((await pending).state).toEqual(snapshot);
  expect((await repository.load(fixture.projectId))?.state).toEqual(snapshot);
});

it('accepts one simultaneous save and rejects the competing stale revision', async () => {
  const repository = new PromptWorkspaceRepository(fixture.db);
  await repository.save(fixture.projectId, fixture.draft(), 0);
  const outcomes = await Promise.allSettled([
    repository.save(fixture.projectId, fixture.draft(), 1),
    repository.save(fixture.projectId, fixture.draft(), 1),
  ]);
  expect(outcomes.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
  expect(outcomes.filter((item) => item.status === 'rejected')).toHaveLength(1);
  expect((await repository.load(fixture.projectId))?.revision).toBe(2);
});

it('rejects forged clone provenance through the ordinary save API', async () => {
  const state = fixture.draft();
  state.originProjectId = fixture.otherId;
  await expect(
    new PromptWorkspaceRepository(fixture.db).save(fixture.projectId, state, 0),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0004' });
});
