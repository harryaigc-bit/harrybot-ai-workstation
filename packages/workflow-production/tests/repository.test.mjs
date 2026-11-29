import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import {
  ProjectDuplicateService,
  ProjectExportService,
  ProjectImportService,
  ProjectBackupService,
  ProjectRestoreService,
} from '@hairuibo/project-core';
import { StoryCloneContributor, StoryImportContributor } from '@hairuibo/story-engine';
import { PromptWorkspaceLifecycleContributor } from '@hairuibo/prompt-workspace';
import { PortfolioProductionLifecycleContributor } from '@hairuibo/portfolio-production';
import * as api from '../src/index.ts';
import { useWorkflowFixture, prepareWorkflowSource } from './native-fixture.mjs';
const fixture = useWorkflowFixture();
const template = () =>
  api.approveTemplateMapping(
    api.createImportedTemplate(
      fixture.projectId,
      readFileSync(new URL('./fixtures/video_minimax_h3_t2v.json.txt', import.meta.url), 'utf8'),
      '真实模板.json',
    ),
    [],
  );
function open(root) {
  const c = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
  c.connect();
  return c;
}
function integrity(db) {
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
}
test('versioned native template persistence is project-only, append-only and rejects stale saves', () => {
  assert.equal(typeof api.WorkflowRepository, 'function');
  const repo = new api.WorkflowRepository(fixture.db),
    original = template();
  repo.saveTemplate(fixture.projectId, original, 0);
  const next = api.approveTemplateMapping(original, []);
  repo.saveTemplate(fixture.projectId, next, original.version);
  assert.equal(repo.getTemplate(fixture.projectId, original.id).version, next.version);
  assert.equal(
    repo.getTemplate(fixture.projectId, original.id, original.version).analysis.originalJson,
    original.analysis.originalJson,
  );
  assert.throws(() => repo.saveTemplate(fixture.projectId, next, original.version), {
    code: 'TEMPLATE_CONFLICT',
  });
  assert.throws(() => repo.saveTemplate(fixture.otherId, original, 0), {
    code: 'WORKFLOW_OWNERSHIP',
  });
  assert.deepEqual(repo.listTemplates(fixture.otherId), []);
  assert.equal(repo.getTemplate(fixture.otherId, original.id), null);
  const global = new DatabaseClient({
    scope: DATABASE_SCOPES.GLOBAL,
    directoryPath: join(fixture.root, 'global'),
  });
  global.connect();
  try {
    assert.deepEqual(
      new MigrationRunner().run(global.getDb(), getMigrationsForScope(DATABASE_SCOPES.GLOBAL))
        .errors,
      [],
    );
    assert.equal(
      global
        .getDb()
        .prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE 't_workflow_%'")
        .get().n,
      0,
    );
  } finally {
    global.disconnect();
  }
  integrity(fixture.db);
});
test('actual package records reopen, clone/import rekey ownership and preserve immutable origin; live WAL backup restores', async () => {
  assert.equal(typeof api.WorkflowRepository, 'function');
  assert.equal(typeof api.WorkflowLifecycleContributor, 'function');
  const seeded = await prepareWorkflowSource(fixture),
    source = await new api.WorkflowSourceResolver(fixture.db, fixture.root, () => {}).resolve(
      seeded.selection,
    );
  const repo = new api.WorkflowRepository(fixture.db),
    imported = template();
  repo.saveTemplate(fixture.projectId, imported, 0);
  const plan = api.compileWorkflowPlan(source.snapshot, [imported], { kind: 'INHERIT' });
  const destination = join(fixture.root, 'workflow-exports');
  mkdirSync(destination);
  let completed;
  await api.writeWorkflowPackage(plan, destination, source, (result) => {
    completed = api.createWorkflowRecord(plan, result);
    repo.saveRecord(fixture.projectId, completed);
  });
  let failure;
  await assert.rejects(
    api.writeWorkflowPackage(plan, destination, source, () => {}),
    (error) => {
      failure = error;
      return error.code === 'OUTPUT_EXISTS';
    },
  );
  const failed = api.createWorkflowRecord(plan, null, failure.message);
  repo.saveRecord(fixture.projectId, failed);
  assert.equal(repo.listRecords(fixture.projectId).length, 2);
  assert.deepEqual(repo.listRecords(fixture.otherId), []);
  const reopened = open(fixture.root);
  try {
    assert.equal(
      new api.WorkflowRepository(reopened.getDb()).listRecords(fixture.projectId).length,
      2,
    );
    integrity(reopened.getDb());
  } finally {
    reopened.disconnect();
  }
  fixture.db.prepare('DELETE FROM t_project WHERE id=?').run(fixture.otherId);
  for (const operation of ['clone', 'import']) {
    let result;
    if (operation === 'clone') {
      const service = new ProjectDuplicateService();
      for (const contributor of [
        new StoryCloneContributor(),
        new PromptWorkspaceLifecycleContributor(),
        new PortfolioProductionLifecycleContributor(),
        new api.WorkflowLifecycleContributor(),
      ])
        service.registerCloneContributor(contributor);
      result = await service.duplicate({
        sourceProjectId: fixture.projectId,
        sourceProjectRoot: fixture.root,
        targetParent: join(fixture.root, 'clones'),
      });
    } else {
      const archive = await new ProjectExportService().exportProject({
        projectRoot: fixture.root,
        outputDir: join(fixture.root, 'archives'),
        appVersion: '0.0.0',
      });
      const service = new ProjectImportService();
      for (const contributor of [
        new StoryImportContributor(),
        new PromptWorkspaceLifecycleContributor(),
        new PortfolioProductionLifecycleContributor(),
        new api.WorkflowLifecycleContributor(),
      ])
        service.registerImportContributor(contributor);
      result = await service.importProject({
        archivePath: archive.exportPath,
        targetParent: join(fixture.root, 'imports'),
      });
    }
    const client = open(result.projectRoot);
    try {
      const copied = new api.WorkflowRepository(client.getDb());
      const templates = copied.listTemplates(result.projectId),
        records = copied.listRecords(result.projectId);
      assert.equal(templates.length, 1);
      assert.notEqual(templates[0].id, imported.id);
      assert.equal(templates[0].analysis.originalJson, imported.analysis.originalJson);
      assert.equal(records.length, 2);
      assert.ok(
        records.every(
          (r) => r.projectId === result.projectId && r.locationAuthority === 'HISTORICAL_ORIGIN',
        ),
      );
      const history = records.find((r) => r.status === 'COMPLETED');
      assert.notEqual(history.id, completed.id);
      assert.deepEqual(history.sourceSnapshot, completed.sourceSnapshot);
      assert.equal(history.result.manifestHashSha256, completed.result.manifestHashSha256);
      assert.equal(history.originProjectId, fixture.projectId);
      assert.throws(() => copied.listRecords(fixture.projectId), { code: 'WORKFLOW_OWNERSHIP' });
      integrity(client.getDb());
    } finally {
      client.disconnect();
    }
  }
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
  const client = open(restored.projectRoot);
  try {
    assert.deepEqual(
      new api.WorkflowRepository(client.getDb()).listRecords(fixture.projectId),
      repo.listRecords(fixture.projectId),
    );
    integrity(client.getDb());
  } finally {
    client.disconnect();
  }
  assert.equal(repo.getTemplate(fixture.projectId, imported.id).id, imported.id);
  source.assertCurrent();
});
