import { describe, expect, it, vi } from 'vitest';
import {
  ProjectDuplicateService,
  ProjectBackupService,
  ProjectRestoreService,
  ProjectExportService,
  ProjectImportService,
} from '@hairuibo/project-core';

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, app: { getVersion: () => 'test' } }));

describe('H03 actual main lifecycle composition', () => {
  it('registers all five owners for each lifecycle operation, including Script history', async () => {
    const registrations = new Map<string, string[]>();
    const methods = [
      [ProjectDuplicateService.prototype, 'registerCloneContributor'],
      [ProjectBackupService.prototype, 'registerBackupContributor'],
      [ProjectRestoreService.prototype, 'registerRestoreContributor'],
      [ProjectExportService.prototype, 'registerExportContributor'],
      [ProjectImportService.prototype, 'registerImportContributor'],
    ] as const;
    for (const [prototype, method] of methods) {
      const names: string[] = [];
      registrations.set(method, names);
      vi.spyOn(
        prototype as unknown as { [key: string]: (contributor: { name: string }) => void },
        method,
      ).mockImplementation((contributor) => {
        names.push(contributor.name);
      });
    }
    const { registerProjectHandlers } = await import('./project-handlers');
    registerProjectHandlers();
    for (const [method, names] of registrations) {
      expect(names.map((name) => name.split('-')[0]).sort()).toEqual(
        [
          'asset',
          'character',
          'location',
          'script',
          'story',
          // WorldMap V2 (world-map-v2): saved maps travel with the project
          'world',
          ...(['registerCloneContributor', 'registerImportContributor'].includes(method)
            ? ['m09', 'm10', 'm11', 'm13']
            : []),
        ].sort(),
      );
    }
    vi.restoreAllMocks();
  });
});
