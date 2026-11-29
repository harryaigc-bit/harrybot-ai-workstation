import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  RegisteredProjectRepository,
} from '@hairuibo/database';
import {
  StoryService,
  StoryCloneContributor,
  StoryImportContributor,
} from '@hairuibo/story-engine';
import {
  ProjectDuplicateService,
  ProjectExportService,
  ProjectImportService,
  ProjectBackupService,
  ProjectRestoreService,
  ProjectRelocateService,
  ProjectService,
} from '@hairuibo/project-core';
import {
  PortfolioProductionRepository,
  PortfolioProductionService,
  PortfolioProductionLifecycleContributor,
  PortfolioWorkspaceRepository,
  PortfolioDraftRepository,
} from '@hairuibo/portfolio-production';
import { createPortfolioWorkspace } from '@hairuibo/portfolio-domain';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';

const fixture = useWorkspaceFixture();
function prepare(kind) {
  fixture.db.prepare('DELETE FROM t_project WHERE id=?').run(fixture.otherId);
  const service = new PortfolioProductionService(fixture.db);
  let saved = service.createWork(fixture.projectId, 0, kind, '生命周期真实作品');
  saved = service.createDivision(
    fixture.projectId,
    saved.revision,
    saved.state.works[0].id,
    '第一幕或集',
  );
  saved = service.createSegment(
    fixture.projectId,
    saved.revision,
    saved.state.divisions[0].id,
    600,
  );
  saved = service.createSegment(
    fixture.projectId,
    saved.revision,
    saved.state.divisions[0].id,
    300,
  );
  const workspace = createPortfolioWorkspace(
    fixture.projectId,
    saved.state.works[0].id,
    saved.state.divisions[0].id,
  );
  Object.assign(workspace, {
    platform: kind,
    route: 'PRODUCTION',
    selectedSegmentId: saved.state.segments[1].id,
    selectedNodeId: saved.state.nodes[1].id,
    managementOpen: true,
    scrollTop: 123,
    timelineScrollLeft: 50,
  });
  new PortfolioWorkspaceRepository(fixture.db).save(fixture.projectId, workspace, 0);
  new PortfolioDraftRepository(fixture.db).save(
    fixture.projectId,
    {
      schemaVersion: 'hairuibo-portfolio-draft/1',
      projectId: fixture.projectId,
      workId: workspace.workId,
      actOrEpisodeId: workspace.actOrEpisodeId,
      segmentId: workspace.selectedSegmentId,
      durationSeconds: 330,
    },
    0,
  );
  return saved;
}
function open(root, scope = DATABASE_SCOPES.PROJECT) {
  const client = new DatabaseClient({ scope, directoryPath: root });
  client.connect();
  return client;
}
function integrity(db) {
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
}
function verifyWorkspace(db, state) {
  const projectId = state.projectId;
  const restored = new PortfolioWorkspaceRepository(db).load(
    projectId,
    state.works[0].id,
    state.divisions[0].id,
  );
  assert.ok(restored);
  assert.equal(restored.state.selectedSegmentId, state.segments[1].id);
  assert.equal(restored.state.selectedNodeId, state.nodes[1].id);
  assert.equal(restored.state.scrollTop, 123);
  assert.equal(restored.state.platform, state.works[0].kind);
  const draft = new PortfolioDraftRepository(db).load(projectId, state.segments[1].id);
  assert.equal(draft.state.workId, state.works[0].id);
  assert.equal(draft.state.durationSeconds, 330);
  for (const table of ['t_portfolio_workspace', 't_portfolio_draft'])
    assert.equal(
      db.prepare(`SELECT count(*) AS n FROM ${table} WHERE project_id<>?`).get(projectId).n,
      0,
    );
}

for (const operation of ['clone', 'import'])
  test(`populated work, division, adjacent nodes and long segments survive real ${operation}`, async () => {
    const saved = prepare(operation === 'clone' ? 'MOVIE' : 'SHORT_DRAMA');
    let result;
    if (operation === 'clone') {
      const service = new ProjectDuplicateService();
      service.registerCloneContributor(new StoryCloneContributor());
      service.registerCloneContributor(new PortfolioProductionLifecycleContributor());
      result = await service.duplicate({
        sourceProjectId: fixture.projectId,
        sourceProjectRoot: fixture.root,
        targetParent: join(fixture.root, 'clones'),
      });
    } else {
      const exported = await new ProjectExportService().exportProject({
        projectRoot: fixture.root,
        outputDir: join(fixture.root, 'exports'),
        appVersion: '0.0.0',
      });
      const service = new ProjectImportService();
      service.registerImportContributor(new StoryImportContributor());
      service.registerImportContributor(new PortfolioProductionLifecycleContributor());
      result = await service.importProject({
        archivePath: exported.exportPath,
        targetParent: join(fixture.root, 'imports'),
      });
    }
    const target = open(result.projectRoot);
    try {
      const copied = new PortfolioProductionRepository(target.getDb()).load(result.projectId);
      assert.notEqual(copied.state.projectId, saved.state.projectId);
      assert.notEqual(copied.state.works[0].id, saved.state.works[0].id);
      assert.notEqual(copied.state.divisions[0].id, saved.state.divisions[0].id);
      assert.ok(
        copied.state.nodes.every(
          (node) => !saved.state.nodes.some((original) => original.id === node.id),
        ),
      );
      assert.deepEqual(
        copied.state.segments.map((segment) => segment.durationSeconds),
        [600, 300],
      );
      assert.equal(
        new StoryService(target.getDb()).getAct(copied.state.divisions[0].id, result.projectId)
          .storyId,
        copied.state.works[0].id,
      );
      assert.equal(new PortfolioProductionRepository(target.getDb()).load(fixture.projectId), null);
      assert.equal(
        target
          .getDb()
          .prepare('SELECT count(*) AS n FROM t_portfolio_production WHERE project_id<>?')
          .get(result.projectId).n,
        0,
      );
      integrity(target.getDb());
      verifyWorkspace(target.getDb(), copied.state);
      assert.deepEqual(
        new PortfolioProductionRepository(fixture.db).load(fixture.projectId),
        saved,
      );
    } finally {
      target.disconnect();
    }
  });

test('live WAL backup restore relocate reopen and delete use existing public services without losing business state', async () => {
  const saved = prepare('MOVIE');
  fixture.db.pragma('wal_autocheckpoint=0');
  const backup = await new ProjectBackupService().createBackup({
    projectId: fixture.projectId,
    projectRoot: fixture.root,
    db: fixture.db,
    outputDir: join(fixture.root, 'backups'),
    appVersion: '0.0.0',
  });
  const restored = await new ProjectRestoreService().restore({
    archivePath: backup.backupPath,
    targetProjectRoot: join(fixture.root, 'restored'),
    expectedProjectId: fixture.projectId,
    createPreRestoreBackup: false,
  });
  const target = open(restored.projectRoot);
  try {
    assert.deepEqual(
      new PortfolioProductionRepository(target.getDb()).load(fixture.projectId),
      saved,
    );
    integrity(target.getDb());
    verifyWorkspace(target.getDb(), saved.state);
  } finally {
    target.disconnect();
  }
  const registry = open(join(fixture.root, 'registry'), DATABASE_SCOPES.APP_REGISTRY);
  try {
    assert.deepEqual(
      new MigrationRunner().run(
        registry.getDb(),
        getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY),
      ).errors,
      [],
    );
    new RegisteredProjectRepository(registry.getDb()).create({
      projectId: fixture.projectId,
      projectPath: restored.projectRoot,
    });
    const relocatedRoot = join(fixture.root, 'relocated');
    await new ProjectRelocateService().relocate({
      projectId: fixture.projectId,
      sourcePath: restored.projectRoot,
      targetPath: relocatedRoot,
      registryDb: registry.getDb(),
      createBackup: false,
      deleteSource: false,
    });
    const relocated = open(relocatedRoot);
    try {
      assert.deepEqual(
        new PortfolioProductionRepository(relocated.getDb()).load(fixture.projectId),
        saved,
      );
      integrity(relocated.getDb());
      verifyWorkspace(relocated.getDb(), saved.state);
      assert.equal(
        new ProjectService().deleteLocalProject(
          fixture.projectId,
          relocatedRoot,
          relocated.getDb(),
          { registryDb: registry.getDb() },
        ).physicalDeleteSucceeded,
        true,
      );
      assert.equal(existsSync(relocatedRoot), false);
    } finally {
      relocated.disconnect();
    }
  } finally {
    registry.disconnect();
  }
  assert.deepEqual(new PortfolioProductionRepository(fixture.db).load(fixture.projectId), saved);
});

test('an interrupted restore leaves the old target and source business snapshot intact', async () => {
  const saved = prepare('SHORT_DRAMA');
  const backup = await new ProjectBackupService().createBackup({
    projectId: fixture.projectId,
    projectRoot: fixture.root,
    db: fixture.db,
    outputDir: join(fixture.root, 'backups'),
    appVersion: '0.0.0',
  });
  const target = join(fixture.root, 'interrupted');
  mkdirSync(target);
  writeFileSync(join(target, 'sentinel.txt'), 'original');
  const service = new ProjectRestoreService();
  service.registerRestoreContributor({
    name: 'm10-test-only-interruption',
    contributeRestore: () => {
      throw new Error('intentional interruption');
    },
  });
  await assert.rejects(
    service.restore({
      archivePath: backup.backupPath,
      targetProjectRoot: target,
      createPreRestoreBackup: false,
    }),
  );
  assert.equal(readFileSync(join(target, 'sentinel.txt'), 'utf8'), 'original');
  assert.deepEqual(new PortfolioProductionRepository(fixture.db).load(fixture.projectId), saved);
});
