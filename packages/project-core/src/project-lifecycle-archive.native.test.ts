import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ArchiveService,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { ProjectRepository } from './project-repository';
import { ProjectExportService } from './project-export-service';
import { ProjectBackupService } from './project-backup-service';
import { useLifecycleNativeFixture } from './project-lifecycle-native-fixture';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, renameSync: vi.fn(actual.renameSync) };
});
describe('native project lifecycle: archive', () => {
  const fixture = useLifecycleNativeFixture();
  it('export includes the latest committed WAL rows with the source writer open', async () => {
    const extracted = join(fixture.root, 'extracted');
    await new ArchiveService().extractArchive(await fixture.archive(), extracted, {
      verifyHashes: true,
    });
    fixture.assertFacts(extracted, fixture.projectId);
  });

  it('backup without a supplied db still includes committed WAL rows and contributor payload', async () => {
    const service = new ProjectBackupService();
    service.registerBackupContributor({
      name: 'required-payload',
      contributeBackup: (_id, _source, staging, db) => {
        expect(db.prepare('SELECT description FROM t_asset').get()).toEqual({
          description: 'latest committed WAL fact',
        });
        writeFileSync(join(staging, 'required.txt'), 'required bytes');
      },
    });
    const result = await service.createBackup({
      projectId: fixture.projectId,
      projectRoot: fixture.sourceRoot,
      outputDir: join(fixture.root, 'backups'),
      appVersion: '0.0.0',
    });
    const extracted = join(fixture.root, 'extracted');
    await new ArchiveService().extractArchive(result.backupPath, extracted, { verifyHashes: true });
    fixture.assertFacts(extracted, fixture.projectId);
    expect(readFileSync(join(extracted, 'required.txt'), 'utf8')).toBe('required bytes');
  });

  it('backup aborts required contributor failure instead of publishing an incomplete archive', async () => {
    const service = new ProjectBackupService();
    service.registerBackupContributor({
      name: 'required-payload',
      contributeBackup: () => {
        throw new Error('required payload missing');
      },
    });
    const outputDir = join(fixture.root, 'backups');
    await expect(
      service.createBackup({
        projectId: fixture.projectId,
        projectRoot: fixture.sourceRoot,
        outputDir,
        db: fixture.source.getDb(),
        appVersion: '0.0.0',
      }),
    ).rejects.toThrow();
    expect(readdirSync(outputDir)).toEqual([]);
  });

  it('backup contributors observe archived facts while a source writer commits newer facts', async () => {
    const service = new ProjectBackupService();
    service.registerBackupContributor({
      name: 'concurrent-inventory',
      contributeBackup: (_id, _source, staging, db) => {
        fixture.source.getDb().prepare('UPDATE t_asset SET description = ?').run('newer live fact');
        const row = db.prepare('SELECT description FROM t_asset').get();
        writeFileSync(join(staging, 'inventory.json'), JSON.stringify(row));
      },
    });
    const result = await service.createBackup({
      projectId: fixture.projectId,
      projectRoot: fixture.sourceRoot,
      outputDir: join(fixture.root, 'backups'),
      db: fixture.source.getDb(),
      appVersion: '0.0.0',
    });
    const extracted = join(fixture.root, 'extracted');
    await new ArchiveService().extractArchive(result.backupPath, extracted, { verifyHashes: true });
    expect(
      fixture.open(extracted).getDb().prepare('SELECT description FROM t_asset').get(),
    ).toEqual({
      description: 'latest committed WAL fact',
    });
    expect(JSON.parse(readFileSync(join(extracted, 'inventory.json'), 'utf8'))).toEqual({
      description: 'latest committed WAL fact',
    });
    expect(fixture.source.getDb().prepare('SELECT description FROM t_asset').get()).toEqual({
      description: 'newer live fact',
    });
  });

  it('backup rejects a supplied connection from a different project', async () => {
    const wrong = fixture.open(join(fixture.root, 'wrong-project'));
    new MigrationRunner().run(wrong.getDb(), getMigrationsForScope(DATABASE_SCOPES.PROJECT));
    new ProjectRepository(wrong.getDb()).create({
      name: 'Wrong project',
      type: 'MOVIE',
      storagePath: join(fixture.root, 'wrong-project'),
    });
    const outputDir = join(fixture.root, 'backups');
    await expect(
      new ProjectBackupService().createBackup({
        projectId: fixture.projectId,
        projectRoot: fixture.sourceRoot,
        outputDir,
        db: wrong.getDb(),
        appVersion: '0.0.0',
      }),
    ).rejects.toThrow();
    expect(readdirSync(outputDir)).toEqual([]);
  });

  it('backup rejects another database file even when it contains the same project UUID', async () => {
    const wrongRoot = join(fixture.root, 'wrong-project');
    const wrong = fixture.open(wrongRoot);
    new MigrationRunner().run(wrong.getDb(), getMigrationsForScope(DATABASE_SCOPES.PROJECT));
    const project = new ProjectRepository(wrong.getDb()).create({
      name: 'Same UUID, different facts',
      type: 'MOVIE',
      storagePath: wrongRoot,
    });
    wrong
      .getDb()
      .prepare('UPDATE t_project SET id = ? WHERE id = ?')
      .run(fixture.projectId, project.id);
    const outputDir = join(fixture.root, 'backups');
    await expect(
      new ProjectBackupService().createBackup({
        projectId: fixture.projectId,
        projectRoot: fixture.sourceRoot,
        outputDir,
        db: wrong.getDb(),
        appVersion: '0.0.0',
      }),
    ).rejects.toThrow();
    expect(readdirSync(outputDir)).toEqual([]);
  });

  it('concurrent exports use independent staging even when the clock is identical', async () => {
    const service = new ProjectExportService();
    const stagingRoots: string[] = [];
    service.registerExportContributor({
      name: 'concurrent-payload',
      contributeExport: (_id, _source, staging) => {
        stagingRoots.push(staging);
        writeFileSync(join(staging, 'required.txt'), 'required bytes');
      },
    });
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1234);
    try {
      const results = await Promise.all([
        service.exportProject({
          projectRoot: fixture.sourceRoot,
          outputDir: join(fixture.root, 'exports'),
          appVersion: '0.0.0',
        }),
        service.exportProject({
          projectRoot: fixture.sourceRoot,
          outputDir: join(fixture.root, 'exports'),
          appVersion: '0.0.0',
        }),
      ]);
      expect(new Set(stagingRoots).size).toBe(2);
      expect(new Set(results.map((result) => result.exportPath)).size).toBe(2);
      for (const [index, result] of results.entries()) {
        const extracted = join(fixture.root, `concurrent-${index}`);
        await new ArchiveService().extractArchive(result.exportPath, extracted, {
          verifyHashes: true,
        });
        expect(readFileSync(join(extracted, 'required.txt'), 'utf8')).toBe('required bytes');
      }
    } finally {
      clock.mockRestore();
    }
  });
});
