import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseClient, DATABASE_SCOPES } from '@hairuibo/database';
import { StoryCloneContributor, StoryImportContributor } from '@hairuibo/story-engine';
import {
  ProjectDuplicateService,
  ProjectExportService,
  ProjectImportService,
} from '@hairuibo/project-core';
import { PromptWorkspaceLifecycleContributor } from '@hairuibo/prompt-workspace';
import {
  PortfolioDirectorService,
  PortfolioProductionLifecycleContributor,
  PortfolioProductionRepository,
} from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedPromptPortfolio } from './production-prompt-fixture.mjs';
const fixture = useWorkspaceFixture();
for (const operation of ['clone', 'import'])
  test(`real ${operation} remaps Director revision ownership and Shot references while retaining immutable Core origin`, async () => {
    const { saved } = await seedPromptPortfolio(fixture);
    fixture.db.prepare('DELETE FROM t_project WHERE id=?').run(fixture.otherId);
    const director = new PortfolioDirectorService(fixture.db);
    const next = await director.importAccepted(
      fixture.projectId,
      saved.revision,
      saved.state.segments[0].id,
    );
    const history = await director.history(fixture.projectId, next.state.segments[0].id);
    let result;
    if (operation === 'clone') {
      const lifecycle = new ProjectDuplicateService();
      for (const owner of [
        new StoryCloneContributor(),
        new PromptWorkspaceLifecycleContributor(),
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
        new PromptWorkspaceLifecycleContributor(),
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
      const revisions = await new PortfolioDirectorService(target.getDb()).history(
        result.projectId,
        copied.state.segments[0].id,
      );
      assert.equal(revisions.length, 1);
      assert.notEqual(revisions[0].id, history[0].id);
      assert.equal(revisions[0].projectId, result.projectId);
      assert.equal(revisions[0].originProjectId, fixture.projectId);
      assert.equal(revisions[0].segmentId, copied.state.segments[0].id);
      assert.equal(copied.state.shots[0].directorRevisionId, revisions[0].id);
      assert.deepEqual(revisions[0].director, history[0].director);
      assert.equal(revisions[0].fingerprint, history[0].fingerprint);
      assert.equal(
        target
          .getDb()
          .prepare('SELECT count(*) AS n FROM t_portfolio_director_revision WHERE project_id<>?')
          .get(result.projectId).n,
        0,
      );
      assert.deepEqual(target.getDb().pragma('foreign_key_check'), []);
      assert.equal(target.getDb().pragma('integrity_check', { simple: true }), 'ok');
    } finally {
      target.disconnect();
    }
  });
test('persisted Shot cannot point at a missing or differently scoped Director revision', async () => {
  const { saved, production } = await seedPromptPortfolio(fixture);
  const state = structuredClone(saved.state);
  state.shots.push({
    shotId: randomUUID(),
    projectId: fixture.projectId,
    workId: state.works[0].id,
    actOrEpisodeId: state.divisions[0].id,
    segmentId: state.segments[0].id,
    order: 0,
    label: '伪造来源',
    notes: '',
    linkedAssetIds: [],
    manualConfirmed: false,
    state: 'ACTIVE',
    directorRevisionId: randomUUID(),
    coreShotId: 'missing-core-shot',
    provenance: {
      sourceId: 'missing-core-shot',
      sourceRevision: 'missing-hash',
      createdAt: '2026-10-10T00:00:00.000Z',
      confirmed: false,
    },
  });
  assert.throws(() => production.repository.save(fixture.projectId, state, saved.revision));
  assert.deepEqual(production.repository.load(fixture.projectId), saved);
});
