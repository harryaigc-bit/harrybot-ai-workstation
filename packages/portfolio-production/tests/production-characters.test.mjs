import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CharacterService, CharacterAssetService } from '@hairuibo/character-core';
import { AssetRepository, AssetReferenceService } from '@hairuibo/asset-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedCharacterPortfolio } from './production-character-fixture.mjs';
const api = await import('@hairuibo/portfolio-production');
const fixture = useWorkspaceFixture();
test('real Character and face asset bind to two segments through one narrow versioned work snapshot', () => {
  const { saved, created, face, service } = seedCharacterPortfolio(fixture);
  let next = service.add(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    created.character.id,
    { role: '主演', usage: '出场', selectedAssetIds: [face.id] },
  );
  next = service.add(
    fixture.projectId,
    next.revision,
    saved.state.segments[1].id,
    created.character.id,
    { role: '主演', usage: '追踪', selectedAssetIds: [] },
  );
  assert.equal(
    next.state.characterBindings[0].workCharacterSnapshotId,
    next.state.characterBindings[1].workCharacterSnapshotId,
  );
  const view = service.view(fixture.projectId, saved.state.segments[0].id);
  assert.equal(view.characters[0].snapshot.name, '林澈');
  assert.equal(view.characters[0].snapshot.identity, '调查员');
  assert.equal(view.characters[0].snapshot.portraitAssetId, face.id);
  assert.equal(view.characters[0].sourceGap, false);
  assert.equal(view.characters[0].updateAvailable, false);
  assert.ok(!Object.hasOwn(view.characters[0].snapshot, 'coreBiography'));
  assert.deepEqual(
    new api.PortfolioCharacterBindingService(fixture.db).view(
      fixture.projectId,
      saved.state.segments[0].id,
    ),
    view,
  );
});
test('source library changes show update availability without auto-sync, explicit sync appends snapshot and preserves segment choices', () => {
  const { saved, created, characters, face, production, service } = seedCharacterPortfolio(fixture);
  let next = service.add(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    created.character.id,
    { role: '证人', usage: '保留人工关联', selectedAssetIds: [face.id] },
  );
  const original = service.view(fixture.projectId, saved.state.segments[0].id).characters[0]
    .snapshot;
  characters.updateCharacter(fixture.projectId, created.character.id, {
    name: '林澈更新',
    roleLabel: '刑警',
  });
  const stale = service.view(fixture.projectId, saved.state.segments[0].id).characters[0];
  assert.equal(stale.snapshot.name, '林澈');
  assert.equal(stale.updateAvailable, true);
  assert.deepEqual(production.repository.load(fixture.projectId), next);
  next = service.sync(
    fixture.projectId,
    next.revision,
    next.state.works[0].id,
    created.character.id,
  );
  const synced = service.view(fixture.projectId, saved.state.segments[0].id).characters[0];
  assert.equal(synced.snapshot.name, '林澈更新');
  assert.equal(synced.snapshot.version, 2);
  assert.equal(synced.updateAvailable, false);
  assert.equal(synced.binding.role, '证人');
  assert.deepEqual(synced.binding.selectedAssetIds, [face.id]);
  assert.equal(
    service.snapshotHistory(fixture.projectId, next.state.works[0].id, created.character.id).length,
    2,
  );
  assert.deepEqual(
    service.snapshotHistory(fixture.projectId, next.state.works[0].id, created.character.id)[0],
    original,
  );
});
test('multiple characters remain independent; removing a segment link archives history without deleting library or peer links', () => {
  const { saved, created, characters, production, service } = seedCharacterPortfolio(fixture);
  const second = characters.createCharacter({
    projectId: fixture.projectId,
    collectionId: created.character.collectionId,
    name: '顾宁',
    roleLabel: '同伴',
  });
  let next = service.add(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    created.character.id,
    { role: '主演', usage: '出场', selectedAssetIds: [] },
  );
  next = service.add(
    fixture.projectId,
    next.revision,
    saved.state.segments[0].id,
    second.character.id,
    { role: '配角', usage: '出场', selectedAssetIds: [] },
  );
  next = service.add(
    fixture.projectId,
    next.revision,
    saved.state.segments[1].id,
    created.character.id,
    { role: '主演', usage: '出场', selectedAssetIds: [] },
  );
  next = service.remove(
    fixture.projectId,
    next.revision,
    saved.state.segments[0].id,
    next.state.characterBindings[0].id,
  );
  assert.equal(service.view(fixture.projectId, saved.state.segments[0].id).characters.length, 1);
  assert.equal(service.view(fixture.projectId, saved.state.segments[1].id).characters.length, 1);
  assert.equal(characters.getCharacter(fixture.projectId, created.character.id).name, '林澈');
  assert.equal(next.state.characterBindings[0].state, 'ARCHIVED');
  assert.deepEqual(production.repository.load(fixture.projectId), next);
});
test('manage scoped costumes props state assets and relationships without changing canonical Character facts', () => {
  const { saved, created, characters, face, service } = seedCharacterPortfolio(fixture);
  const original = characters.getCharacterWithStates(fixture.projectId, created.character.id);
  let next = service.add(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    created.character.id,
    { role: '主演', usage: '出场', selectedAssetIds: [] },
  );
  next = service.manage(
    fixture.projectId,
    next.revision,
    saved.state.segments[0].id,
    next.state.characterBindings[0].id,
    {
      stateId: created.defaultState.id,
      costumeAssetIds: [face.id],
      propAssetIds: [face.id],
      relationshipNotes: '与顾宁同行',
    },
  );
  assert.deepEqual(next.state.characterBindings[0].costumeAssetIds, [face.id]);
  assert.equal(next.state.characterBindings[0].relationshipNotes, '与顾宁同行');
  assert.deepEqual(
    characters.getCharacterWithStates(fixture.projectId, created.character.id),
    original,
  );
});
test('deleted canonical Character becomes explicit GAP while preserving snapshot and production history', () => {
  const { saved, created, characters, service } = seedCharacterPortfolio(fixture);
  const next = service.add(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    created.character.id,
    { role: '主演', usage: '出场', selectedAssetIds: [] },
  );
  characters.deleteCharacter(fixture.projectId, created.character.id, true);
  const view = service.view(fixture.projectId, saved.state.segments[0].id).characters[0];
  assert.equal(view.sourceGap, true);
  assert.equal(view.snapshot.name, '林澈');
  assert.throws(() =>
    service.sync(fixture.projectId, next.revision, next.state.works[0].id, created.character.id),
  );
});
test('foreign Character/state/asset and stale revision reject without a partial snapshot or business write', () => {
  const { saved, characters, created, production, service } = seedCharacterPortfolio(fixture);
  const foreignCollection = characters.ensureDefaultCollection(fixture.otherId);
  const foreign = characters.createCharacter({
    projectId: fixture.otherId,
    collectionId: foreignCollection.id,
    name: 'foreign',
  });
  const foreignAsset = new AssetRepository(fixture.db).create({
    projectId: fixture.otherId,
    type: 'IMAGE',
    name: 'foreign',
    mimeType: 'image/png',
    storagePath: 'foreign.png',
    sizeBytes: 1,
    hashSha256: 'b'.repeat(64),
  });
  assert.throws(
    () =>
      service.add(
        fixture.projectId,
        saved.revision,
        saved.state.segments[0].id,
        created.character.id,
        { role: '主演', usage: '出场', selectedAssetIds: [foreignAsset.id] },
      ),
    { code: 'HAIRUIBO_PTF_E_0002' },
  );
  assert.throws(() =>
    service.add(
      fixture.projectId,
      saved.revision,
      saved.state.segments[0].id,
      foreign.character.id,
      { role: '主演', usage: '出场', selectedAssetIds: [] },
    ),
  );
  assert.throws(() =>
    service.add(
      fixture.projectId,
      saved.revision,
      saved.state.segments[0].id,
      created.character.id,
      { role: '主演', usage: '出场', selectedAssetIds: [], stateId: foreign.defaultState.id },
    ),
  );
  assert.throws(
    () =>
      service.add(
        fixture.projectId,
        saved.revision - 1,
        saved.state.segments[0].id,
        created.character.id,
        { role: '主演', usage: '出场', selectedAssetIds: [] },
      ),
    { code: 'HAIRUIBO_PTF_E_0005' },
  );
  assert.equal(
    fixture.db.prepare('SELECT count(*) AS n FROM t_portfolio_character_snapshot').get().n,
    0,
  );
  assert.deepEqual(production.repository.load(fixture.projectId), saved);
});
