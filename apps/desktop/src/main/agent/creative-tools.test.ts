import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CharacterService } from '@hairuibo/character-core';
import { GENERAL_LIBRARY_PROJECT_ID } from '@hairuibo/ipc-contracts';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';

vi.mock('electron', () => ({
  app: { isPackaged: true, getAppPath: () => process.cwd() },
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
}));
import { BrowserWindow } from 'electron';
import { cleanCreativeErrorMessage, invokeCreative } from './creative-tools';
import { geminiCreativeAction } from './creative-action-scope';
import { GeminiMcpActivityLog } from './gemini-mcp-activity';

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

  it('offers character creation for Gemini under the same action scope as AGY', async () => {
    expect(await invokeCreative('list_creative_actions', { action: 'createCharacter' },
      'scoped-project', signal, neverOpen, geminiCreativeAction)).toMatchObject({ total: 1 });
    expect(await invokeCreative('list_creative_actions', { module: 'execution' },
      'scoped-project', signal, neverOpen, geminiCreativeAction)).toMatchObject({ total: 0 });
    await expect(invokeCreative('execute_creative_action', {
      projectId: randomUUID(), action: 'createCharacter',
    }, randomUUID(), signal, neverOpen, geminiCreativeAction)).rejects.toMatchObject({ code: 'PROJECT_FORBIDDEN' });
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

  it('extracts human-readable Chinese messages from wrapped IpcRejectionError JSON payloads', () => {
    const raw =
      "Error invoking remote method 'hairuibo:writing:world-create': IpcRejectionError: " +
      '{"code":"HAIRUIBO_PROJECT_E_0016","message":"请求参数无效：status 不符合要求","context":{"field":"status"}}';
    const cleaned = cleanCreativeErrorMessage('CREATIVE_ACTION_FAILED', raw);
    expect(cleaned).toBe('请求参数无效：status 不符合要求');
    expect(cleaned).not.toContain('IpcRejectionError');
    expect(cleaned).not.toContain('{');
  });

  it('guides a model to reuse an existing state after a failed state copy', () => {
    const raw = "Error invoking remote method 'hairuibo:character:state-copy': IpcRejectionError: " +
      JSON.stringify({ code: 'HAIRUIBO_CHARACTER_E_0202', message: 'State name "雨夜造型" already exists for this character' });
    expect(cleanCreativeErrorMessage('CREATIVE_ACTION_FAILED', raw))
      .toMatch(/已有同名造型「雨夜造型」.*listCharacterStates.*stateId.*updateCharacterState/u);
  });
});

describe('creative action character profile field guidance', () => {
  const fixture = useWorkspaceFixture();

  it('names the role and exact unsupported field, then stores only valid fields from the returned schema', async () => {
    const { db, projectId, root } = fixture;
    const service = new CharacterService(db);
    const collection = service.createCollection({ projectId, name: '临时角色库', platform: 'MOVIE' });
    const wu = service.createCharacter({ projectId, collectionId: collection.id, name: '值守甲' });
    const feng = service.createCharacter({ projectId, collectionId: collection.id, name: '值守乙' });
    service.updateState(projectId, wu.defaultState.id, { profileFields: { identity: '值守执秤人' } });
    const project = { db, projectId, projectRoot: root, sessionId: randomUUID(), readOnly: false, check: () => {} };
    const signal = new AbortController().signal;
    const open = () => project;
    const profileKeys = await invokeCreative('list_creative_actions', { action: 'updateCharacterState' }, projectId, signal, open);
    expect(profileKeys).toMatchObject({ actions: [{ requestSchema: { properties: { profileFields: {
      additionalProperties: false, properties: {
        bodyType: { description: '体型' },
        hairStyle: { description: '发型' },
        props: { description: '道具' },
      },
    } } } }] });
    const update = vi.fn(async (request: { projectId: string; stateId: string; profileFields: Record<string, string> }) => {
      const { projectId: targetProject, stateId, profileFields } = request;
      return { state: service.updateState(targetProject, stateId, { profileFields }) };
    });
    const renderer = {
      dispatchEvent: () => true,
      hairuiboAPI: {
        getCurrentProjectContext: async () => ({ projectId, sessionId: project.sessionId }),
        updateCharacterState: update,
      },
    };
    const executeJavaScript = vi.fn(async (js: string) =>
      new Function('window', 'CustomEvent', 'return ' + js)(renderer, class {}));
    vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([{
      isDestroyed: () => false,
      webContents: {
        getURL: () => pathToFileURL(join(process.cwd(), 'dist/renderer/index.html')).href,
        executeJavaScript, send: vi.fn(),
      },
    } as unknown as BrowserWindow]);
    const activity = new GeminiMcpActivityLog(() => {});
    const invoke = activity.track((_principal, tool, input, abort) =>
      invokeCreative(tool, input, projectId, abort, open, geminiCreativeAction));
    const owner = { id: randomUUID(), projectId, tools: ['execute_creative_action' as const] };
    const write = (parameters: Record<string, unknown>, action = 'updateCharacterState') =>
      invoke(owner, 'execute_creative_action', { projectId, action, parameters }, signal);
    try {
      await expect(write({ stateId: wu.defaultState.id, profileFields: { hairstyle: '束发', identity: '不会覆盖' } }))
        .rejects.toThrow(/角色「值守甲」.*profileFields\.hairstyle.*profileFields\.hairStyle/u);
      await expect(write({ characterId: feng.character.id, name: '雨夜造型', profileFields: { carriedItems: '腰牌' } },
        'createCharacterState')).rejects.toThrow(/角色「值守乙」.*profileFields\.carriedItems.*profileFields\.props/u);
      expect(update).not.toHaveBeenCalled();
      expect(service.getState(projectId, wu.defaultState.id).profileFields).toEqual({ identity: '值守执秤人' });
      expect(service.listStates(projectId, feng.character.id)).toHaveLength(1);
      expect(activity.entries(db, projectId, owner.id)).toEqual(expect.arrayContaining([
        expect.objectContaining({ status: 'failed', details: [expect.stringMatching(/值守甲.*profileFields\.hairstyle/u)] }),
        expect.objectContaining({ status: 'failed', details: [expect.stringMatching(/值守乙.*profileFields\.carriedItems/u)] }),
      ]));
      await expect(write({ stateId: wu.defaultState.id, profileFields: { hairStyle: '束发', bodyType: '高瘦' } }))
        .resolves.toMatchObject({ completed: true });
      await expect(write({ stateId: feng.defaultState.id, profileFields: { props: '腰牌' } }))
        .resolves.toMatchObject({ completed: true });
      expect(service.getState(projectId, wu.defaultState.id).profileFields)
        .toEqual({ identity: '值守执秤人', hairStyle: '束发', bodyType: '高瘦' });
      expect(service.getState(projectId, feng.defaultState.id).profileFields).toEqual({ props: '腰牌' });
    } finally {
      vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([]);
    }
  });
});
