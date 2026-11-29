import { describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fs from 'node:fs';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  RegisteredProjectRepository,
} from '@hairuibo/database';
import { ProjectRepository } from './project-repository';
import { ProjectRestoreService } from './project-restore-service';
import { useLifecycleNativeFixture } from './project-lifecycle-native-fixture';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, renameSync: vi.fn(actual.renameSync) };
});
describe('native project lifecycle: restore', () => {
  const fixture = useLifecycleNativeFixture();
  it('restore publishes a fully validated populated project from sibling staging', async () => {
    const target = join(fixture.root, 'restore-target');
    mkdirSync(target);
    writeFileSync(join(target, 'sentinel.txt'), 'old project');
    const result = await new ProjectRestoreService().restore({
      archivePath: await fixture.archive(),
      targetProjectRoot: target,
      createPreRestoreBackup: false,
    });
    expect(existsSync(join(target, 'sentinel.txt'))).toBe(false);
    fixture.assertFacts(result.projectRoot, result.projectId);
    expect(
      new ProjectRepository(fixture.open(target).getDb()).findById(fixture.projectId)?.storagePath,
    ).toBe(target);
  });

  it('restore keeps staging outside a target supplied with a trailing separator', async () => {
    const target = join(fixture.root, 'restore-target');
    mkdirSync(target);
    writeFileSync(join(target, 'sentinel.txt'), 'old project');
    const result = await new ProjectRestoreService().restore({
      archivePath: await fixture.archive(),
      targetProjectRoot: target + '/',
      createPreRestoreBackup: false,
    });
    expect(result.projectRoot).toBe(target);
    fixture.assertFacts(result.projectRoot, result.projectId);
  });

  it('restore rolls back the original root when validated staging cannot be published', async () => {
    const target = join(fixture.root, 'restore-target');
    mkdirSync(target);
    writeFileSync(join(target, 'sentinel.txt'), 'old project');
    const rename = (await vi.importActual<typeof import('node:fs')>('node:fs')).renameSync;
    vi.mocked(fs.renameSync).mockImplementation((from, to) => {
      if (String(from).includes('.restore-staging-') && String(to) === target)
        throw new Error('publication interrupted');
      rename(from, to);
    });
    await expect(
      new ProjectRestoreService().restore({
        archivePath: await fixture.archive(),
        targetProjectRoot: target,
        createPreRestoreBackup: false,
      }),
    ).rejects.toThrow('publication interrupted');
    expect(readFileSync(join(target, 'sentinel.txt'), 'utf8')).toBe('old project');
    expect(readdirSync(fixture.root).filter((name) => name.includes('.restore-'))).toEqual([]);
  });

  it('restore updates an existing registry entry to the actual target root', async () => {
    const registry = new DatabaseClient({
      scope: DATABASE_SCOPES.APP_REGISTRY,
      directoryPath: join(fixture.root, 'registry'),
    });
    registry.connect();
    fixture.clients.push(registry);
    new MigrationRunner().run(
      registry.getDb(),
      getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY),
    );
    const repository = new RegisteredProjectRepository(registry.getDb());
    repository.create({ projectId: fixture.projectId, projectPath: fixture.sourceRoot });
    const target = join(fixture.root, 'restore-target');
    await new ProjectRestoreService().restore({
      archivePath: await fixture.archive(),
      targetProjectRoot: target,
      createPreRestoreBackup: false,
      registryDb: registry.getDb(),
    });
    expect(repository.findByProjectId(fixture.projectId)?.projectPath).toBe(target);
  });

  it('concurrent restore rejection and contributor interruption remove all staging and retain the target', async () => {
    const service = new ProjectRestoreService();
    let enter: (() => void) | undefined;
    let release: (() => void) | undefined;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    service.registerRestoreContributor({
      name: 'interrupted-payload',
      contributeRestore: async () => {
        enter?.();
        await gate;
        throw new Error('interrupted required payload');
      },
    });
    const target = join(fixture.root, 'restore-target');
    mkdirSync(target);
    writeFileSync(join(target, 'sentinel.txt'), 'untouched');
    const input = {
      archivePath: await fixture.archive(),
      targetProjectRoot: target,
      createPreRestoreBackup: false,
    };
    const first = service.restore(input);
    await entered;
    try {
      await expect(service.restore(input)).rejects.toThrow();
    } finally {
      release?.();
    }
    await expect(first).rejects.toThrow('interrupted required payload');
    expect(readFileSync(join(target, 'sentinel.txt'), 'utf8')).toBe('untouched');
    expect(readdirSync(fixture.root).filter((name) => name.includes('.restore-staging-'))).toEqual(
      [],
    );
  });
});
