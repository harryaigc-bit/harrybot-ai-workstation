import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { useWorkflowFixture } from './native-fixture.mjs';
const fixture = useWorkflowFixture();
test('public synchronous Prompt revision witness detects owner saves and remains read-only', async () => {
  const repository = new PromptWorkspaceRepository(fixture.db);
  assert.equal(typeof repository.readRevision, 'function');
  assert.equal(repository.readRevision(fixture.projectId), 0);
  const first = await repository.save(fixture.projectId, fixture.draft(), 0);
  assert.equal(repository.readRevision(fixture.projectId), first.revision);
  const nextState = { ...first.state, input: { kind: 'NATURAL_LANGUAGE', text: '修订见证测试' } };
  const next = await repository.save(fixture.projectId, nextState, first.revision);
  assert.equal(repository.readRevision(fixture.projectId), next.revision);
  assert.equal(repository.readRevision(fixture.otherId), 0);
  assert.deepEqual(await repository.load(fixture.projectId), next);
  assert.throws(() => repository.readRevision('invalid-project'));
});
