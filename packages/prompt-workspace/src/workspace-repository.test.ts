import { expect, it } from 'vitest';
import { useWorkspaceFixture } from './testing/workspace-fixture';
import { PromptWorkspaceRepository } from './index';

const Repository = PromptWorkspaceRepository;
const fixture = useWorkspaceFixture();

it('persists nullable legacy state and explicit orthogonal configuration in Project DB', async () => {
  expect(Repository).toBeTypeOf('function');
  const repo = new Repository(fixture.db);
  expect(await repo.load(fixture.projectId)).toBeNull();
  const original = fixture.draft();
  const first = await repo.save(fixture.projectId, original, 0);
  expect(first.revision).toBe(1);
  expect(first.state).toEqual(original);
  expect(
    fixture.db
      .prepare('SELECT creative_profile FROM t_prompt_workspace WHERE project_id=?')
      .get(fixture.projectId),
  ).toEqual({ creative_profile: null });
  const second = await repo.save(
    fixture.projectId,
    {
      ...original,
      configuration: {
        ...original.configuration,
        creativeProfile: 'SHORT_DRAMA',
        professionalLevel: 'quick',
        tokenMode: 'economy',
      },
    },
    first.revision,
  );
  expect(second.revision).toBe(2);
  expect((await repo.load(fixture.projectId))?.state.configuration).toMatchObject({
    creativeProfile: 'SHORT_DRAMA',
    professionalLevel: 'quick',
    tokenMode: 'economy',
    modelVersion: 'h3',
  });
  expect(await repo.load(fixture.otherId)).toBeNull();
  expect(fixture.db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  expect(fixture.db.pragma('integrity_check', { simple: true })).toBe('ok');
});

it('rejects stale writes, borrowed project state and malformed persisted contracts atomically', async () => {
  expect(Repository).toBeTypeOf('function');
  const repo = new Repository(fixture.db);
  const saved = await repo.save(fixture.projectId, fixture.draft(), 0);
  await expect(repo.save(fixture.projectId, saved.state, 0)).rejects.toMatchObject({
    code: 'HAIRUIBO_PRM_E_0007',
  });
  await expect(repo.save(fixture.otherId, saved.state, 0)).rejects.toMatchObject({
    code: 'HAIRUIBO_PRM_E_0004',
  });
  await expect(
    repo.save(
      fixture.projectId,
      { ...saved.state, schemaVersion: 'future-schema' },
      saved.revision,
    ),
  ).rejects.toHaveProperty('code');
  expect((await repo.load(fixture.projectId))?.revision).toBe(1);
  await repo.delete(fixture.projectId, saved.revision);
  expect(await repo.load(fixture.projectId)).toBeNull();
});
