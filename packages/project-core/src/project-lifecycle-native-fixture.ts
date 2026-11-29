import { afterEach, beforeEach, expect, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import * as fs from 'node:fs';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { ProjectRepository } from './project-repository';
import { ProjectAISettingsRepository } from './project-ai-settings-repository';
import { ProjectManifestService } from './project-manifest-service';
import { ProjectDuplicateService } from './project-duplicate-service';
import { ProjectImportService } from './project-import-service';
import { ProjectExportService } from './project-export-service';

export interface LifecycleNativeFixture {
  readonly root: string;
  readonly sourceRoot: string;
  readonly source: DatabaseClient;
  readonly projectId: string;
  readonly clients: DatabaseClient[];
  open(directoryPath: string): DatabaseClient;
  assertFacts(targetRoot: string, targetId: string): void;
  cloneService(): ProjectDuplicateService;
  importService(): ProjectImportService;
  archive(): Promise<string>;
}
export function useLifecycleNativeFixture(): LifecycleNativeFixture {
  let root: string;

  let sourceRoot: string;

  let source: DatabaseClient;

  let projectId: string;

  const clients: DatabaseClient[] = [];

  function open(directoryPath: string): DatabaseClient {
    const client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath });
    client.connect();
    clients.push(client);
    return client;
  }

  beforeEach(() => {
    const temp = resolve('../../.tmp/m09/lifecycle-native');
    mkdirSync(temp, { recursive: true });
    root = mkdtempSync(join(temp, 'case-'));
    sourceRoot = join(root, 'source');
    source = open(sourceRoot);
    const db = source.getDb();
    new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT));
    const project = new ProjectRepository(db).create({
      name: 'Populated',
      type: 'MOVIE',
      storagePath: sourceRoot,
      metadata: '{"authored":"project"}',
    });
    projectId = project.id;
    new ProjectAISettingsRepository(db).create({
      projectId,
      defaultTextModelProfileId: 'text-profile',
      routingMode: 'MANUAL',
      metadata: '{"authored":"settings"}',
    });
    mkdirSync(join(sourceRoot, 'assets'), { recursive: true });
    writeFileSync(join(sourceRoot, 'assets', 'image.txt'), 'original asset bytes');
    db.prepare(
      'INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, metadata) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      'asset-source',
      projectId,
      'IMAGE',
      'authored asset',
      'text/plain',
      'assets/image.txt',
      20,
      'fixture-hash',
      '{"authored":"asset"}',
    );
    new ProjectManifestService().writeManifest(
      sourceRoot,
      new ProjectManifestService().createManifestFromProject(project),
    );
    // Leave the latest authored fact committed only in WAL while the writer stays open.
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.pragma('wal_autocheckpoint = 0');
    db.prepare('UPDATE t_asset SET description = ? WHERE id = ?').run(
      'latest committed WAL fact',
      'asset-source',
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(fs.renameSync).mockReset();
    for (const client of clients.splice(0)) client.dispose();
    if (!root.startsWith(resolve('../../.tmp/m09/lifecycle-native')))
      throw new Error('Unsafe cleanup path');
    rmSync(root, { recursive: true, force: true });
  });

  function assertFacts(targetRoot: string, targetId: string): void {
    const db = open(targetRoot).getDb();
    expect(
      db
        .prepare('SELECT name, description, metadata FROM t_asset WHERE project_id = ?')
        .get(targetId),
    ).toEqual({
      name: 'authored asset',
      description: 'latest committed WAL fact',
      metadata: '{"authored":"asset"}',
    });
    expect(new ProjectAISettingsRepository(db).getByProjectId(targetId)).toMatchObject({
      defaultTextModelProfileId: 'text-profile',
      routingMode: 'MANUAL',
      metadata: '{"authored":"settings"}',
    });
    expect(new ProjectRepository(db).findById(targetId)?.metadata).toBe('{"authored":"project"}');
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(readFileSync(join(targetRoot, 'assets/image.txt'), 'utf8')).toBe('original asset bytes');
    expect(
      source
        .getDb()
        .prepare('SELECT project_id, description FROM t_asset WHERE id = ?')
        .get('asset-source'),
    ).toEqual({ project_id: projectId, description: 'latest committed WAL fact' });
  }

  function cloneService(): ProjectDuplicateService {
    const service = new ProjectDuplicateService();
    service.registerCloneContributor({
      name: 'native-asset-owner',
      contributeClone: () => {},
      remapProjectReferences: (oldId, newId, db) => {
        db.prepare('UPDATE t_asset SET id = ?, project_id = ? WHERE project_id = ?').run(
          'asset-clone',
          newId,
          oldId,
        );
      },
    });
    return service;
  }

  function importService(): ProjectImportService {
    const service = new ProjectImportService();
    service.registerImportContributor({
      name: 'native-asset-owner',
      contributeImport: (oldId, newId, _root, db) => {
        db.prepare('UPDATE t_asset SET id = ?, project_id = ? WHERE project_id = ?').run(
          'asset-import',
          newId,
          oldId,
        );
      },
    });
    return service;
  }

  async function archive(): Promise<string> {
    return (
      await new ProjectExportService().exportProject({
        projectRoot: sourceRoot,
        outputDir: join(root, 'archives'),
        appVersion: '0.0.0',
      })
    ).exportPath;
  }
  return {
    get root() {
      return root;
    },
    get sourceRoot() {
      return sourceRoot;
    },
    get source() {
      return source;
    },
    get projectId() {
      return projectId;
    },
    clients,
    open,
    assertFacts,
    cloneService,
    importService,
    archive,
  };
}
