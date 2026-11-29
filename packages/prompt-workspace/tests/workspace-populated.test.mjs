import assert from 'node:assert/strict';
import { it } from 'node:test';
import { evaluateWorkspacePromptStaleness } from '@hairuibo/prompt-engine';
import { PromptWorkspaceRepository } from '../src/index.ts';
import { useWorkspaceFixture } from './workspace-fixture.mjs';
import { populatedState } from './populated-state.mjs';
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
  ProjectDuplicateService,
  ProjectExportService,
  ProjectImportService,
  ProjectBackupService,
  ProjectRestoreService,
  ProjectRelocateService,
  ProjectService,
} from '@hairuibo/project-core';
import { PromptWorkspaceLifecycleContributor } from '../src/index.ts';

const fixture = useWorkspaceFixture();

it('round trips actual neutral IR, key/2 history, adopted edit, assets and execution provenance', async () => {
  const state = await populatedState(fixture.draft());
  const repository = new PromptWorkspaceRepository(fixture.db);
  await repository.save(fixture.projectId, state, 0);
  const restored = await repository.load(fixture.projectId);
  assert.deepEqual(restored.state, state);
  assert.equal(restored.state.history.core.versions.length, 2);
  assert.equal(
    restored.state.history.core.descriptors[0].identity.keyVersion,
    'hairuibo-prompt-variant-key/2',
  );
  assert.equal(
    restored.state.history.core.descriptors[0].activeVersionId,
    state.history.core.versions[1].id,
  );
  assert.equal(restored.state.history.core.versions[1].legacyVersion.creation.userEdited, true);
  assert.equal(restored.state.executionPackages[0].handoff.plan.sourceShot.duration, 61);
  assert.deepEqual(
    restored.state.context.coreContext.materials,
    state.context.coreContext.materials,
  );
  const changed = structuredClone(state);
  changed.history = await evaluateWorkspacePromptStaleness(state.history, {
    ...state.context,
    sourceFingerprint: 'changed-source',
  });
  await repository.save(fixture.projectId, changed, 1);
  assert.equal((await repository.load(fixture.projectId)).state.history.needsRegeneration, true);
  assert.equal(
    (await repository.load(fixture.projectId)).state.history.core.versions[1].prompt,
    state.history.core.versions[1].prompt,
  );
});

for (const operation of ['clone', 'import']) {
  it(`preserves populated edited history and immutable origin snapshots through ${operation}`, async () => {
    fixture.db.prepare('DELETE FROM t_project WHERE id=?').run(fixture.otherId);
    const state = await populatedState(fixture.draft());
    await new PromptWorkspaceRepository(fixture.db).save(fixture.projectId, state, 0);
    const contributor = new PromptWorkspaceLifecycleContributor();
    let result;
    if (operation === 'clone') {
      const service = new ProjectDuplicateService();
      service.registerCloneContributor(contributor);
      result = await service.duplicate({
        sourceProjectId: fixture.projectId,
        sourceProjectRoot: fixture.root,
        targetParent: join(fixture.root, 'clones'),
      });
    } else {
      const exported = await new ProjectExportService().exportProject({
        projectRoot: fixture.root,
        outputDir: join(fixture.root, 'archives'),
        appVersion: '0.0.0',
      });
      const service = new ProjectImportService();
      service.registerImportContributor(contributor);
      result = await service.importProject({
        archivePath: exported.exportPath,
        targetParent: join(fixture.root, 'imports'),
      });
    }
    const target = new DatabaseClient({
      scope: DATABASE_SCOPES.PROJECT,
      directoryPath: result.projectRoot,
    });
    target.connect();
    try {
      const copied = await new PromptWorkspaceRepository(target.getDb()).load(result.projectId);
      assert.notEqual(copied.projectId, state.projectId);
      assert.equal(copied.state.originProjectId, state.projectId);
      assert.equal(copied.state.history.needsRegeneration, true);
      assert.ok(copied.state.history.core.versions.every((version) => version.stale));
      assert.equal(
        copied.state.history.core.versions[1].prompt,
        state.history.core.versions[1].prompt,
      );
      assert.deepEqual(copied.state.director, state.director);
      assert.deepEqual(copied.state.executionPackages, state.executionPackages);
      assert.deepEqual(
        copied.state.history.core.versions.map((version) => version.legacyVersion),
        state.history.core.versions.map((version) => version.legacyVersion),
      );
      assert.deepEqual(target.getDb().pragma('foreign_key_check'), []);
      assert.equal(target.getDb().pragma('integrity_check', { simple: true }), 'ok');
      assert.equal(await new PromptWorkspaceRepository(target.getDb()).load(state.projectId), null);
      assert.deepEqual(
        (await new PromptWorkspaceRepository(fixture.db).load(state.projectId)).state,
        state,
      );
    } finally {
      target.disconnect();
    }
  });
}

it('backs up live WAL history, restores, relocates, reopens and deletes through public lifecycle services', async () => {
  fixture.db.prepare('DELETE FROM t_project WHERE id=?').run(fixture.otherId);
  const state = await populatedState(fixture.draft());
  const repository = new PromptWorkspaceRepository(fixture.db);
  await repository.save(fixture.projectId, state, 0);
  fixture.db.pragma('wal_autocheckpoint=0');
  const backup = await new ProjectBackupService().createBackup({
    projectId: fixture.projectId,
    projectRoot: fixture.root,
    db: fixture.db,
    outputDir: join(fixture.root, 'backups'),
    appVersion: '0.0.0',
  });
  const targetRoot = join(fixture.root, 'restore');
  const restored = await new ProjectRestoreService().restore({
    archivePath: backup.backupPath,
    targetProjectRoot: targetRoot,
    expectedProjectId: state.projectId,
    createPreRestoreBackup: false,
  });
  const open = (root, scope = DATABASE_SCOPES.PROJECT) => {
    const client = new DatabaseClient({ scope, directoryPath: root });
    client.connect();
    return client;
  };
  const target = open(restored.projectRoot);
  try {
    assert.deepEqual(
      (await new PromptWorkspaceRepository(target.getDb()).load(state.projectId)).state,
      state,
    );
    assert.deepEqual(target.getDb().pragma('foreign_key_check'), []);
    assert.equal(target.getDb().pragma('integrity_check', { simple: true }), 'ok');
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
      projectId: state.projectId,
      projectPath: restored.projectRoot,
    });
    const relocatedRoot = join(fixture.root, 'relocated');
    await new ProjectRelocateService().relocate({
      projectId: state.projectId,
      sourcePath: restored.projectRoot,
      targetPath: relocatedRoot,
      registryDb: registry.getDb(),
      createBackup: false,
      deleteSource: false,
    });
    const relocated = open(relocatedRoot);
    try {
      assert.deepEqual(
        (await new PromptWorkspaceRepository(relocated.getDb()).load(state.projectId)).state,
        state,
      );
      assert.deepEqual(relocated.getDb().pragma('foreign_key_check'), []);
      assert.equal(relocated.getDb().pragma('integrity_check', { simple: true }), 'ok');
      const deleted = new ProjectService().deleteLocalProject(
        state.projectId,
        relocatedRoot,
        relocated.getDb(),
        { registryDb: registry.getDb() },
      );
      assert.equal(deleted.physicalDeleteSucceeded, true);
      assert.equal(existsSync(relocatedRoot), false);
    } finally {
      relocated.disconnect();
    }
  } finally {
    registry.disconnect();
  }
  assert.deepEqual((await repository.load(state.projectId)).state, state);
});

it('failed restore validation preserves the target and the source edited history', async () => {
  fixture.db.prepare('DELETE FROM t_project WHERE id=?').run(fixture.otherId);
  const state = await populatedState(fixture.draft());
  const repository = new PromptWorkspaceRepository(fixture.db);
  await repository.save(fixture.projectId, state, 0);
  const backup = await new ProjectBackupService().createBackup({
    projectId: fixture.projectId,
    projectRoot: fixture.root,
    db: fixture.db,
    outputDir: join(fixture.root, 'backups'),
    appVersion: '0.0.0',
  });
  const targetRoot = join(fixture.root, 'restore');
  mkdirSync(targetRoot);
  writeFileSync(join(targetRoot, 'sentinel.txt'), 'existing target');
  const service = new ProjectRestoreService();
  service.registerRestoreContributor({
    name: 'test-only-interruption',
    contributeRestore: () => {
      throw new Error('validation interrupted');
    },
  });
  await assert.rejects(
    service.restore({
      archivePath: backup.backupPath,
      targetProjectRoot: targetRoot,
      createPreRestoreBackup: false,
    }),
  );
  assert.equal(readFileSync(join(targetRoot, 'sentinel.txt'), 'utf8'), 'existing target');
  assert.deepEqual((await repository.load(state.projectId)).state, state);
});

it('rejects edits to an existing version view and borrowed context atomically', async () => {
  const state = await populatedState(fixture.draft());
  const repository = new PromptWorkspaceRepository(fixture.db);
  await repository.save(fixture.projectId, state, 0);
  const mutated = structuredClone(state);
  mutated.history.core.versions[1].prompt = 'overwritten historical view';
  await assert.rejects(repository.save(fixture.projectId, mutated, 1));
  const duplicate = structuredClone(state);
  duplicate.history.core.descriptors.push(structuredClone(duplicate.history.core.descriptors[0]));
  await assert.rejects(repository.save(fixture.projectId, duplicate, 1));
  const borrowed = structuredClone(state);
  borrowed.context.coreContext.project.id = fixture.otherId;
  await assert.rejects(repository.save(fixture.projectId, borrowed, 1));
  assert.deepEqual((await repository.load(fixture.projectId)).state, state);
});

it('detects corrupted persisted profile without deleting or silently replacing its history', async () => {
  const state = await populatedState(fixture.draft());
  const repository = new PromptWorkspaceRepository(fixture.db);
  await repository.save(fixture.projectId, state, 0);
  fixture.db
    .prepare("UPDATE t_prompt_workspace SET creative_profile='SHORT_DRAMA' WHERE project_id=?")
    .run(fixture.projectId);
  await assert.rejects(repository.load(fixture.projectId), { code: 'HAIRUIBO_PRM_E_0010' });
  assert.equal(
    fixture.db
      .prepare('SELECT workspace_json FROM t_prompt_workspace WHERE project_id=?')
      .get(fixture.projectId).workspace_json,
    JSON.stringify(state),
  );
});
