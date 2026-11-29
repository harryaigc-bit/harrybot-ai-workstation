import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { DatabaseClient, DATABASE_SCOPES } from '@hairuibo/database';
import { StoryCloneContributor, StoryImportContributor } from '@hairuibo/story-engine';
import {
  ProjectDuplicateService,
  ProjectExportService,
  ProjectImportService,
} from '@hairuibo/project-core';
import { PromptWorkspaceLifecycleContributor } from '@hairuibo/prompt-workspace';
import {
  PortfolioGenerationService,
  PortfolioProductionLifecycleContributor,
  PortfolioProductionRepository,
} from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedGenerationPortfolio } from './production-generation-fixture.mjs';
const fixture = useWorkspaceFixture();
for (const operation of ['clone', 'import'])
  test(`actual ${operation} remaps generation plan parent UUIDs and retains immutable handoff capability and origin`, async () => {
    const { saved, segmentId, target } = await seedGenerationPortfolio(fixture);
    fixture.db.prepare('DELETE FROM t_project WHERE id=?').run(fixture.otherId);
    const service = new PortfolioGenerationService(fixture.db);
    const next = await service.create(
      fixture.projectId,
      saved.revision,
      segmentId,
      saved.state.shots[0].shotId,
      saved.state.promptBindings[0].id,
      target,
    );
    const plan = (await service.plans(fixture.projectId, next.state.shots[0].shotId))[0];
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
    const client = new DatabaseClient({
      scope: DATABASE_SCOPES.PROJECT,
      directoryPath: result.projectRoot,
    });
    client.connect();
    try {
      const copied = new PortfolioProductionRepository(client.getDb()).load(result.projectId);
      const imported = (
        await new PortfolioGenerationService(client.getDb()).plans(
          result.projectId,
          copied.state.shots[0].shotId,
        )
      )[0];
      assert.notEqual(imported.id, plan.id);
      assert.equal(imported.projectId, result.projectId);
      assert.equal(imported.originProjectId, fixture.projectId);
      assert.equal(imported.segmentId, copied.state.segments[0].id);
      assert.equal(imported.promptBindingId, copied.state.promptBindings[0].id);
      assert.equal(copied.state.generationSegments[0].generationPlanId, imported.id);
      assert.deepEqual(imported.target, plan.target);
      assert.deepEqual(imported.handoff, plan.handoff);
      assert.equal(imported.fingerprint, plan.fingerprint);
      assert.ok(copied.state.generationSegments.every((item) => item.status === 'STALE'));
      assert.equal(
        client
          .getDb()
          .prepare('SELECT count(*) AS n FROM t_portfolio_generation_plan WHERE project_id<>?')
          .get(result.projectId).n,
        0,
      );
      assert.deepEqual(client.getDb().pragma('foreign_key_check'), []);
      assert.equal(client.getDb().pragma('integrity_check', { simple: true }), 'ok');
    } finally {
      client.disconnect();
    }
  });
