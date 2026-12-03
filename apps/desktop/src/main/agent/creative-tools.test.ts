import { describe, expect, it, vi } from 'vitest';
import { GENERAL_LIBRARY_PROJECT_ID } from '@hairuibo/ipc-contracts';

vi.mock('electron', () => ({ app: {}, BrowserWindow: {} }));
import { invokeCreative } from './creative-tools';

describe('creative action catalog authorization', () => {
  const neverOpen = vi.fn(() => { throw new Error('Catalog reads require no open project'); });
  const signal = new AbortController().signal;
  const find = (action: string, projectId: string) =>
    invokeCreative('list_creative_actions', { action }, projectId, signal, neverOpen);

  it('exposes real general-library channels for the character library', async () => {
    expect(await find('createCharacter', GENERAL_LIBRARY_PROJECT_ID)).toMatchObject({ total: 1 });
    expect(await find('workScopeGetEntryWithAssetRefs', GENERAL_LIBRARY_PROJECT_ID)).toMatchObject({ total: 0 });
    expect(neverOpen).not.toHaveBeenCalled();
  });

  it('excludes app-wide project listing and shared-library destructive or global-promotion actions from a project token', async () => {
    for (const action of ['listProjectWorks', 'deleteDbEntry', 'deleteLibraryEntry', 'deleteGlobalSceneTemplate', 'copyLocationToGlobal', 'copyWorldMapPlaceToGlobal']) {
      expect(await find(action, 'scoped-project')).toMatchObject({ total: 0 });
    }
    for (const action of ['bindDbEntryToProject', 'copyDbEntryToProject', 'copyGlobalSceneTemplateToProject', 'dbEntryDeleteGuard']) {
      expect(await find(action, 'scoped-project')).toMatchObject({ total: 1 });
    }
    expect(neverOpen).not.toHaveBeenCalled();
  });
});
