import { describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectManifestService } from './project-manifest-service';
import { ProjectExportService } from './project-export-service';
import { ProjectBackupService } from './project-backup-service';
import { ProjectRestoreService } from './project-restore-service';
import { useLifecycleNativeFixture } from './project-lifecycle-native-fixture';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, renameSync: vi.fn(actual.renameSync) };
});
describe('native project lifecycle: validation', () => {
  const fixture = useLifecycleNativeFixture();
  for (const rejection of ['false', 'throw'] as const) {
    const validate = (): boolean => {
      if (rejection === 'throw') throw new Error('required payload invalid');
      return false;
    };
    it(`clone fails closed when declared validator returns ${rejection}`, async () => {
      const service = fixture.cloneService();
      service.registerCloneContributor({
        name: 'required-validator',
        contributeClone: () => {},
        validateClone: validate,
      });
      const parent = join(fixture.root, 'clones');
      await expect(
        service.duplicate({
          sourceProjectId: fixture.projectId,
          sourceProjectRoot: fixture.sourceRoot,
          targetParent: parent,
        }),
      ).rejects.toThrow();
      expect(readdirSync(parent)).toEqual([]);
    });
    it(`import fails closed when declared validator returns ${rejection}`, async () => {
      const service = fixture.importService();
      service.registerImportContributor({
        name: 'required-validator',
        contributeImport: () => {},
        validateImport: validate,
      });
      const parent = join(fixture.root, 'imports');
      await expect(
        service.importProject({ archivePath: await fixture.archive(), targetParent: parent }),
      ).rejects.toThrow();
      expect(readdirSync(parent)).toEqual([]);
    });
    it(`export fails closed when declared validator returns ${rejection}`, async () => {
      const service = new ProjectExportService();
      service.registerExportContributor({
        name: 'required-validator',
        contributeExport: () => {},
        validateExport: validate,
      });
      const outputDir = join(fixture.root, 'exports');
      await expect(
        service.exportProject({ projectRoot: fixture.sourceRoot, outputDir, appVersion: '0.0.0' }),
      ).rejects.toThrow();
      expect(readdirSync(outputDir)).toEqual([]);
    });
    it(`backup fails closed when declared validator returns ${rejection}`, async () => {
      const service = new ProjectBackupService();
      service.registerBackupContributor({
        name: 'required-validator',
        contributeBackup: () => {},
        validateBackup: validate,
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
    it(`restore fails closed when declared validator returns ${rejection} and leaves live project untouched`, async () => {
      const service = new ProjectRestoreService();
      service.registerRestoreContributor({
        name: 'required-validator',
        contributeRestore: () => {},
        validateRestore: validate,
      });
      const target = join(fixture.root, 'restore-target');
      mkdirSync(target);
      writeFileSync(join(target, 'sentinel.txt'), 'untouched');
      await expect(
        service.restore({
          archivePath: await fixture.archive(),
          targetProjectRoot: target,
          createPreRestoreBackup: false,
        }),
      ).rejects.toThrow();
      expect(readFileSync(join(target, 'sentinel.txt'), 'utf8')).toBe('untouched');
    });
  }

  it('backup rejects an omitted required contributor payload before publication', async () => {
    const service = new ProjectBackupService();
    service.registerBackupContributor({
      name: 'required-file',
      contributeBackup: () => {},
      validateBackup: (_id, staging) => existsSync(join(staging, 'required.txt')),
    });
    const outputDir = join(fixture.root, 'backups');
    await expect(
      service.createBackup({
        projectId: fixture.projectId,
        projectRoot: fixture.sourceRoot,
        outputDir,
        appVersion: '0.0.0',
      }),
    ).rejects.toThrow();
    expect(readdirSync(outputDir)).toEqual([]);
  });

  it('export rejects a manifest whose project is absent from the snapshot', async () => {
    const manifests = new ProjectManifestService();
    const manifest = manifests.readManifest(fixture.sourceRoot);
    if (manifest === null) throw new Error('Fixture manifest missing');
    manifests.writeManifest(fixture.sourceRoot, {
      ...manifest,
      projectId: '11111111-1111-4111-8111-111111111111',
    });
    const outputDir = join(fixture.root, 'exports');
    await expect(
      new ProjectExportService().exportProject({
        projectRoot: fixture.sourceRoot,
        outputDir,
        appVersion: '0.0.0',
      }),
    ).rejects.toThrow();
    expect(readdirSync(outputDir)).toEqual([]);
  });

  for (const operation of ['backup', 'export'] as const) {
    it(`${operation} rejects a missing core manifest without publishing an archive`, async () => {
      rmSync(join(fixture.sourceRoot, 'project.manifest.json'));
      const outputDir = join(fixture.root, 'archives');
      const result =
        operation === 'backup'
          ? new ProjectBackupService().createBackup({
              projectId: fixture.projectId,
              projectRoot: fixture.sourceRoot,
              outputDir,
              appVersion: '0.0.0',
            })
          : new ProjectExportService().exportProject({
              projectRoot: fixture.sourceRoot,
              outputDir,
              appVersion: '0.0.0',
            });
      await expect(result).rejects.toThrow();
      expect(readdirSync(outputDir)).toEqual([]);
    });
  }
});
