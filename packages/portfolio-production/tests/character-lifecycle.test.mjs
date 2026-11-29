import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { DatabaseClient, DATABASE_SCOPES } from '@hairuibo/database';
import { StoryCloneContributor, StoryImportContributor } from '@hairuibo/story-engine';
import { CharacterCloneContributor, CharacterImportContributor } from '@hairuibo/character-core';
import { AssetCloneContributor, AssetImportContributor } from '@hairuibo/asset-core';
import {
  ProjectDuplicateService,
  ProjectExportService,
  ProjectImportService,
} from '@hairuibo/project-core';
import {
  PortfolioProductionLifecycleContributor,
  PortfolioProductionRepository,
  PortfolioCharacterBindingService,
} from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedCharacterPortfolio } from './production-character-fixture.mjs';
const fixture = useWorkspaceFixture();
for (const operation of ['clone', 'import'])
  test(`populated character snapshots and active/archived associations remap safely through real ${operation}`, async () => {
    const { saved, created, face, service, characters } = seedCharacterPortfolio(fixture);
    fixture.db.prepare('DELETE FROM t_project WHERE id=?').run(fixture.otherId);
    let next = service.add(
      fixture.projectId,
      saved.revision,
      saved.state.segments[0].id,
      created.character.id,
      { role: '主演', usage: '出场', selectedAssetIds: [face.id] },
    );
    characters.updateCharacter(fixture.projectId, created.character.id, { name: '更新姓名' });
    next = service.sync(
      fixture.projectId,
      next.revision,
      saved.state.works[0].id,
      created.character.id,
    );
    let result;
    if (operation === 'clone') {
      const lifecycle = new ProjectDuplicateService();
      for (const owner of [
        new StoryCloneContributor(),
        new CharacterCloneContributor(),
        new AssetCloneContributor(),
        new PortfolioProductionLifecycleContributor(),
      ])
        lifecycle.registerCloneContributor(owner);
      result = await lifecycle.duplicate({
        sourceProjectId: fixture.projectId,
        sourceProjectRoot: fixture.root,
        targetParent: join(fixture.root, 'clones'),
      });
    } else {
      const archive = await new ProjectExportService().exportProject({
        projectRoot: fixture.root,
        outputDir: join(fixture.root, 'exports'),
        appVersion: '0.0.0',
      });
      const lifecycle = new ProjectImportService();
      for (const owner of [
        new StoryImportContributor(),
        new CharacterImportContributor(),
        new AssetImportContributor(),
        new PortfolioProductionLifecycleContributor(),
      ])
        lifecycle.registerImportContributor(owner);
      result = await lifecycle.importProject({
        archivePath: archive.exportPath,
        targetParent: join(fixture.root, 'imports'),
      });
    }
    const target = new DatabaseClient({
      scope: DATABASE_SCOPES.PROJECT,
      directoryPath: result.projectRoot,
    });
    target.connect();
    try {
      const copied = new PortfolioProductionRepository(target.getDb()).load(result.projectId);
      const reader = new PortfolioCharacterBindingService(target.getDb());
      const view = reader.view(result.projectId, copied.state.segments[0].id).characters[0];
      assert.equal(view.snapshot.name, '更新姓名');
      assert.equal(view.snapshot.version, 2);
      assert.equal(view.sourceGap, false);
      assert.equal(view.updateAvailable, false);
      assert.notEqual(view.binding.characterId, created.character.id);
      assert.notEqual(view.snapshot.id, next.state.characterBindings[0].workCharacterSnapshotId);
      assert.equal(view.snapshot.workId, copied.state.works[0].id);
      assert.notEqual(view.snapshot.portraitAssetId, face.id);
      assert.equal(
        reader.snapshotHistory(result.projectId, view.snapshot.workId, view.binding.characterId)
          .length,
        2,
      );
      assert.deepEqual(target.getDb().pragma('foreign_key_check'), []);
      assert.equal(target.getDb().pragma('integrity_check', { simple: true }), 'ok');
      assert.equal(
        target
          .getDb()
          .prepare('SELECT count(*) AS n FROM t_portfolio_character_snapshot WHERE project_id<>?')
          .get(result.projectId).n,
        0,
      );
    } finally {
      target.disconnect();
    }
  });
test('character association rejects a valid snapshot belonging to another work/character', () => {
  const { saved, created, service, production } = seedCharacterPortfolio(fixture);
  const bound = service.add(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    created.character.id,
    { role: '主演', usage: '出场', selectedAssetIds: [] },
  );
  const changed = structuredClone(bound.state);
  changed.characterBindings[0].workCharacterSnapshotId = changed.nodes[0].id;
  assert.throws(() => production.repository.save(fixture.projectId, changed, bound.revision), {
    code: 'HAIRUIBO_PTF_E_0003',
  });
});
