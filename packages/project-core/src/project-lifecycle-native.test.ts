import { describe, expect, it, vi } from 'vitest';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATABASE_SCOPES } from '@hairuibo/database';
import { ProjectDuplicateService } from './project-duplicate-service';
import { ProjectImportService } from './project-import-service';
import { ProjectRestoreService } from './project-restore-service';
import { useLifecycleNativeFixture } from './project-lifecycle-native-fixture';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, renameSync: vi.fn(actual.renameSync) };
});
describe('native project lifecycle: native', () => {
  const fixture = useLifecycleNativeFixture();
  it('clone preserves cascade-owned facts, full settings and live WAL commits', async () => {
    const result = await fixture.cloneService().duplicate({
      sourceProjectId: fixture.projectId,
      sourceProjectRoot: fixture.sourceRoot,
      targetParent: join(fixture.root, 'clones'),
    });
    fixture.assertFacts(result.projectRoot, result.projectId);
  });

  it.each(['clone', 'import', 'restore'] as const)(
    '%s rejects a failed staged migration without publishing or replacing a project',
    async (operation) => {
      const archivePath = operation === 'clone' ? '' : await fixture.archive();
      const database = await import('@hairuibo/database');
      const migrations = database.getMigrationsForScope(DATABASE_SCOPES.PROJECT);
      vi.spyOn(database, 'getMigrationsForScope').mockReturnValue([
        ...migrations,
        {
          id: 'z_collision',
          description: 'real SQL collision',
          scope: DATABASE_SCOPES.PROJECT,
          up: 'CREATE TABLE t_project (id TEXT)',
          down: '',
        },
      ]);
      const parent = join(fixture.root, 'migration-target');
      mkdirSync(parent);
      writeFileSync(join(parent, 'sentinel.txt'), 'original target');
      const result =
        operation === 'clone'
          ? fixture.cloneService().duplicate({
              sourceProjectId: fixture.projectId,
              sourceProjectRoot: fixture.sourceRoot,
              targetParent: parent,
            })
          : operation === 'import'
            ? fixture.importService().importProject({ archivePath, targetParent: parent })
            : new ProjectRestoreService().restore({
                archivePath,
                targetProjectRoot: parent,
                createPreRestoreBackup: false,
              });
      await expect(result).rejects.toThrow(/migration/i);
      expect(readdirSync(parent)).toEqual(['sentinel.txt']);
      expect(readFileSync(join(parent, 'sentinel.txt'), 'utf8')).toBe('original target');
      expect(fixture.source.getDb().prepare('SELECT name FROM t_asset').get()).toEqual({
        name: 'authored asset',
      });
    },
  );

  it('export/import preserves populated facts and payload in an independent project', async () => {
    const result = await fixture.importService().importProject({
      archivePath: await fixture.archive(),
      targetParent: join(fixture.root, 'imports'),
    });
    fixture.assertFacts(result.projectRoot, result.projectId);
  });

  it('clone aborts when a populated project owner is unregistered', async () => {
    const parent = join(fixture.root, 'clones');
    await expect(
      new ProjectDuplicateService().duplicate({
        sourceProjectId: fixture.projectId,
        sourceProjectRoot: fixture.sourceRoot,
        targetParent: parent,
      }),
    ).rejects.toThrow();
    expect(readdirSync(parent)).toEqual([]);
    expect(fixture.source.getDb().prepare('SELECT COUNT(*) AS count FROM t_asset').get()).toEqual({
      count: 1,
    });
  });

  it('import aborts when a populated project owner is unregistered', async () => {
    const parent = join(fixture.root, 'imports');
    await expect(
      new ProjectImportService().importProject({
        archivePath: await fixture.archive(),
        targetParent: parent,
      }),
    ).rejects.toThrow();
    expect(readdirSync(parent)).toEqual([]);
  });
});
