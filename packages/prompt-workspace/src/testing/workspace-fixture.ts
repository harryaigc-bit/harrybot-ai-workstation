import { beforeEach, afterEach, expect } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { ProjectRepository, ProjectManifestService } from '@hairuibo/project-core';
import type { PromptWorkspaceState } from '../workspace-state';

export function useWorkspaceFixture(): {
  readonly root: string;
  readonly projectId: string;
  readonly otherId: string;
  readonly db: ReturnType<DatabaseClient['getDb']>;
  draft(): PromptWorkspaceState;
} {
  const base = resolve('../../.tmp/m09/prompt-workspace-fixtures');
  let root: string;
  let client: DatabaseClient;
  let projectId: string;
  let otherId: string;
  beforeEach(() => {
    mkdirSync(base, { recursive: true });
    root = mkdtempSync(join(base, 'case-'));
    client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    expect(
      new MigrationRunner().run(client.getDb(), getMigrationsForScope(DATABASE_SCOPES.PROJECT))
        .errors,
    ).toEqual([]);
    const projects = new ProjectRepository(client.getDb());
    const project = projects.create({ name: 'M09状态项目', type: 'MOVIE', storagePath: root });
    projectId = project.id;
    otherId = projects.create({ name: 'other scope', type: 'SHORT_DRAMA', storagePath: root }).id;
    const manifests = new ProjectManifestService();
    manifests.writeManifest(root, manifests.createManifestFromProject(project));
  });
  afterEach(() => {
    client.disconnect();
    if (root.startsWith(base + sep)) rmSync(root, { recursive: true, force: true });
  });
  return {
    get root() {
      return root;
    },
    get projectId() {
      return projectId;
    },
    get otherId() {
      return otherId;
    },
    get db() {
      return client.getDb();
    },
    draft(): PromptWorkspaceState {
      return {
        schemaVersion: 'hairuibo-prompt-workspace/1',
        projectId,
        configuration: {
          professionalLevel: 'director',
          tokenMode: 'balanced',
          generationMode: 't2v',
          targetModel: 'minimax_h3',
          modelVersion: 'h3',
          outputMode: 'hairuibo_native_h3',
        },
        input: { kind: 'NATURAL_LANGUAGE', text: '等待消息后收起手机' },
        controls: {},
        selection: { characters: [], assets: [] },
        context: null,
        director: null,
        history: { core: { versions: [], descriptors: [] }, origins: {}, needsRegeneration: false },
        executionPackages: [],
      };
    },
  };
}
