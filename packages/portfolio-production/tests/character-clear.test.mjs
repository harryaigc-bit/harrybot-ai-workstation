import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedCharacterPortfolio } from './production-character-fixture.mjs';
const fixture = useWorkspaceFixture();
test('public character management clears an optional state association without deleting the canonical state or immutable snapshot', () => {
  const { saved, created, service, production, characters } = seedCharacterPortfolio(fixture);
  const segmentId = saved.state.segments[0].id;
  let next = service.add(fixture.projectId, saved.revision, segmentId, created.character.id, {
    role: '主角',
    usage: '手动关联',
    selectedAssetIds: [],
    stateId: created.defaultState.id,
  });
  const binding = next.state.characterBindings[0];
  next = service.manage(fixture.projectId, next.revision, segmentId, binding.id, {
    relationshipNotes: '原有手动关系',
  });
  next = service.manage(fixture.projectId, next.revision, segmentId, binding.id, {
    role: binding.role,
    usage: binding.usage,
    selectedAssetIds: [],
    costumeAssetIds: [],
    propAssetIds: [],
    relationshipNotes: undefined,
    stateId: undefined,
  });
  assert.equal(next.state.characterBindings[0].stateId, undefined);
  assert.equal(next.state.characterBindings[0].relationshipNotes, undefined);
  assert.equal(
    production.repository.load(fixture.projectId).state.characterBindings[0].stateId,
    undefined,
  );
  assert.equal(
    next.state.characterBindings[0].workCharacterSnapshotId,
    binding.workCharacterSnapshotId,
  );
  assert.deepEqual(next.state.characterBindings[0].provenance, binding.provenance);
  assert.equal(
    characters.getState(fixture.projectId, created.defaultState.id).id,
    created.defaultState.id,
  );
});
