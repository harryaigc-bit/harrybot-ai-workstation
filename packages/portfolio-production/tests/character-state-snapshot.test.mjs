import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedCharacterPortfolio } from './production-character-fixture.mjs';
const f = useWorkspaceFixture();
test('different looks keep separate work snapshots and syncing a work never replaces every look with the default', () => {
  const { saved, created, service, production, characters } = seedCharacterPortfolio(f),
    first = saved.state.segments[0];
  const look = characters.createState({
    projectId: f.projectId,
    characterId: created.character.id,
    name: '夜戏外套',
  });
  characters.updateState(f.projectId, look.id, { profileFields: { topWear: '黑色外套' } });
  let state = service.add(f.projectId, saved.revision, first.id, created.character.id, {
    role: '主角',
    usage: '昼景',
    stateId: created.defaultState.id,
    selectedAssetIds: [],
  });
  state = production.createSegment(f.projectId, state.revision, first.actOrEpisodeId, 5);
  const second = state.state.segments.at(-1);
  state = service.add(f.projectId, state.revision, second.id, created.character.id, {
    role: '主角',
    usage: '夜景',
    stateId: look.id,
    selectedAssetIds: [],
  });
  const day = service.view(f.projectId, first.id).characters[0].snapshot,
    night = service.view(f.projectId, second.id).characters[0].snapshot;
  assert.equal(day.stateId, created.defaultState.id);
  assert.equal(night.stateId, look.id);
  assert.equal(night.stateName, '夜戏外套');
  assert.notEqual(day.id, night.id);
  state = service.sync(f.projectId, state.revision, first.workId, created.character.id);
  assert.equal(
    service.view(f.projectId, first.id).characters[0].snapshot.stateId,
    created.defaultState.id,
  );
  assert.equal(service.view(f.projectId, second.id).characters[0].snapshot.stateId, look.id);
  assert.equal(service.view(f.projectId, second.id).characters[0].updateAvailable, false);
});
