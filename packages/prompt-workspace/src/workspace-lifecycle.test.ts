import { expect, it } from 'vitest';
import { join } from 'node:path';
import { DatabaseClient, DATABASE_SCOPES } from '@hairuibo/database';
import {
  ProjectDuplicateService,
  ProjectExportService,
  ProjectImportService,
} from '@hairuibo/project-core';
import { useWorkspaceFixture } from './testing/workspace-fixture';
import { PromptWorkspaceRepository, PromptWorkspaceLifecycleContributor } from './index';
import { rebindCopiedWorkspace } from './lifecycle-state';
import { randomUUID } from 'node:crypto';

const Contributor = PromptWorkspaceLifecycleContributor;
const fixture = useWorkspaceFixture();

it('rebinds an active Script scene to the copied native block while keeping source input untouched', () => {
  const documentId = randomUUID(),
    copiedDocumentId = randomUUID();
  const headingId = randomUUID(),
    copiedHeadingId = randomUUID();
  const state = fixture.draft();
  state.selection.scriptId = documentId;
  state.input = { kind: 'SCRIPT', sceneHeadingBlockId: headingId, direction: '保持克制' };
  const before = structuredClone(state);
  const copied = rebindCopiedWorkspace(state, {
    sourceProjectId: fixture.projectId,
    targetProjectId: fixture.otherId,
    rows: new Map(),
    id: (table, value) =>
      table === 't_script_document' && value === documentId
        ? copiedDocumentId
        : table === 't_script_block' && value === headingId
          ? copiedHeadingId
          : value,
  });
  expect(copied.selection.scriptId).toBe(copiedDocumentId);
  expect(copied.input).toEqual({
    kind: 'SCRIPT',
    sceneHeadingBlockId: copiedHeadingId,
    direction: '保持克制',
  });
  expect(state).toEqual(before);
});

it.each(['SCENE', 'EPISODE'] as const)(
  'remaps a %s production destination independently of the script scene',
  (kind) => {
    const state = fixture.draft();
    const sceneId = randomUUID(),
      unitId = randomUUID(),
      copiedScene = randomUUID(),
      copiedUnit = randomUUID();
    state.selection.sceneId = sceneId;
    state.input = { kind: 'SCRIPT', portfolioUnit: { id: unitId, kind } };
    const before = structuredClone(state);
    const copied = rebindCopiedWorkspace(state, {
      sourceProjectId: fixture.projectId,
      targetProjectId: fixture.otherId,
      rows: new Map(),
      id: (table, value) =>
        value === sceneId && table === 't_story_scene'
          ? copiedScene
          : value === unitId && table === (kind === 'SCENE' ? 't_story_scene' : 't_story_act')
            ? copiedUnit
            : value,
    });
    expect(copied.selection.sceneId).toBe(copiedScene);
    expect(copied.input).toEqual({ kind: 'SCRIPT', portfolioUnit: { id: copiedUnit, kind } });
    expect(state).toEqual(before);
  },
);

it.each(['clone', 'import'] as const)(
  'preserves Project workspace through real %s with foreign_key_check=0',
  async (operation) => {
    expect(Contributor).toBeTypeOf('function');
    fixture.db.prepare('DELETE FROM t_project WHERE id=?').run(fixture.otherId);
    const state = fixture.draft();
    state.configuration.creativeProfile = 'SHORT_DRAMA';
    await new PromptWorkspaceRepository(fixture.db).save(fixture.projectId, state, 0);
    const contributor = new Contributor();
    let projectId: string;
    let projectRoot: string;
    if (operation === 'clone') {
      const service = new ProjectDuplicateService();
      service.registerCloneContributor(contributor);
      const result = await service.duplicate({
        sourceProjectId: fixture.projectId,
        sourceProjectRoot: fixture.root,
        targetParent: join(fixture.root, 'clones'),
      });
      projectId = result.projectId;
      projectRoot = result.projectRoot;
    } else {
      const archive = await new ProjectExportService().exportProject({
        projectRoot: fixture.root,
        outputDir: join(fixture.root, 'archives'),
        appVersion: '0.0.0',
      });
      const service = new ProjectImportService();
      service.registerImportContributor(contributor);
      const result = await service.importProject({
        archivePath: archive.exportPath,
        targetParent: join(fixture.root, 'imports'),
      });
      projectId = result.projectId;
      projectRoot = result.projectRoot;
    }
    const target = new DatabaseClient({
      scope: DATABASE_SCOPES.PROJECT,
      directoryPath: projectRoot,
    });
    target.connect();
    try {
      const restored = await new PromptWorkspaceRepository(target.getDb()).load(projectId);
      expect(restored?.state.projectId).toBe(projectId);
      expect(restored?.state.originProjectId).toBe(fixture.projectId);
      expect(restored?.state.input).toEqual(state.input);
      expect(restored?.state.configuration.creativeProfile).toBe('SHORT_DRAMA');
      expect(target.getDb().prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(target.getDb().pragma('integrity_check', { simple: true })).toBe('ok');
      expect(
        (await new PromptWorkspaceRepository(fixture.db).load(fixture.projectId))?.state
          .originProjectId,
      ).toBeUndefined();
    } finally {
      target.disconnect();
    }
  },
);
