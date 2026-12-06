import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CharacterService } from '@hairuibo/character-core';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { ScriptService } from '@hairuibo/screenplay-engine';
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

  it('requires a story for remote Gemini state writes and rejects another work’s same-name character and state', async () => {
    const { db, projectId, root } = fixture;
    const works = new WorkLinkService(db);
    const first = works.createWithCategory(projectId, '第一部', 'MOVIE');
    const second = works.createWithCategory(projectId, '第二部', 'MOVIE');
    const service = new CharacterService(db);
    const original = service.createCharacter({ projectId, collectionId: first.collectionId!, name: '阿舟' });
    const local = service.createCharacter({ projectId, collectionId: second.collectionId!, name: '阿舟' });
    const archived = service.createState({ projectId, characterId: local.character.id, name: '保留造型' });
    service.updateState(projectId, archived.id, {
      metadata: JSON.stringify({ geminiExchangeLook: { lookKey: 'saved', pendingSceneRefs: [randomUUID()] } }),
    });
    const timelineLook = service.createState({ projectId, characterId: local.character.id, name: '时间线造型' });
    const event = service.createTimelineEvent({ projectId, eventType: 'STORY', title: '第二部时间点' });
    service.addTimelineParticipant({ projectId, eventId: event.id, characterId: local.character.id, resultingStateId: timelineLook.id });
    const safeLook = service.createState({ projectId, characterId: local.character.id, name: '未使用样稿' });
    const project = { db, projectId, projectRoot: root, sessionId: randomUUID(), readOnly: false, check: () => {} };
    const signal = new AbortController().signal;
    const open = () => project;
    const call = (action: string, parameters: Record<string, unknown>, storyId?: string) =>
      invokeCreative('execute_creative_action', { projectId, ...(storyId ? { storyId } : {}), action, parameters },
        projectId, signal, open, geminiCreativeAction, true);
    const preview = await invokeCreative('list_creative_actions', { action: 'createCharacterState' },
      projectId, signal, open, geminiCreativeAction, true);
    expect(preview).toMatchObject({ actions: [{ requiresStoryId: true }] });
    await expect(call('createCharacterState', { characterId: original.character.id, name: '续作造型' }))
      .rejects.toMatchObject({ code: 'CREATIVE_WORK_SCOPE_REQUIRED' });
    await expect(call('createCharacterState', { characterId: original.character.id, name: '续作造型' }, second.storyId))
      .rejects.toMatchObject({ code: 'CREATIVE_CHARACTER_SCOPE', message: expect.stringContaining('阿舟') });
    for (const action of ['updateCharacterState', 'deleteCharacterState', 'setDefaultCharacterState', 'copyCharacterState']) {
      const parameters = action === 'copyCharacterState' ? { sourceStateId: original.defaultState.id } :
        { characterId: local.character.id, stateId: original.defaultState.id };
      await expect(call(action, parameters, second.storyId)).rejects.toMatchObject({ code: 'CREATIVE_CHARACTER_SCOPE' });
    }
    const scripts = new ScriptService(db);
    const script = scripts.createDocument({ projectId, storyId: first.storyId, title: '前作', documentType: 'MAIN' });
    const heading = scripts.addBlock(projectId, { documentId: script.id, index: 0, type: 'SCENE_HEADING', text: '渡口夜外' });
    await expect(call('updateCharacterState', {
      stateId: local.defaultState.id, metadata: JSON.stringify({ sceneLooks: [{ scriptId: script.id, headingBlockId: heading.id }] }),
    }, second.storyId)).rejects.toMatchObject({ code: 'CREATIVE_SCENE_SCOPE' });
    await expect(call('deleteCharacterState', { stateId: local.defaultState.id }, second.storyId))
      .rejects.toMatchObject({ code: 'CREATIVE_CHARACTER_STATE_REFERENCED', message: expect.stringContaining('默认状态') });
    await expect(call('deleteCharacterState', { stateId: archived.id }, second.storyId))
      .rejects.toMatchObject({ code: 'CREATIVE_CHARACTER_STATE_REFERENCED', message: expect.stringContaining('待绑定场次') });
    await expect(call('deleteCharacterState', { stateId: timelineLook.id }, second.storyId))
      .rejects.toMatchObject({ code: 'CREATIVE_CHARACTER_STATE_REFERENCED', message: expect.stringContaining('角色时间线') });
    const update = vi.fn((request: { projectId: string; stateId: string; name: string }) =>
      ({ state: service.updateState(request.projectId, request.stateId, { name: request.name }) }));
    const deletion = vi.fn((request: { projectId: string; stateId: string }) =>
      ({ deleted: service.deleteState(request.projectId, request.stateId) }));
    const renderer = { dispatchEvent: () => true, hairuiboAPI: {
      getCurrentProjectContext: async () => ({ projectId, sessionId: project.sessionId }),
      updateCharacterState: update, deleteCharacterState: deletion,
    } };
    const executeJavaScript = vi.fn(async (js: string) =>
      new Function('window', 'CustomEvent', 'return ' + js)(renderer, class {}));
    vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([{
      isDestroyed: () => false,
      webContents: { getURL: () => pathToFileURL(join(process.cwd(), 'dist/renderer/index.html')).href,
        executeJavaScript, send: vi.fn() },
    } as unknown as BrowserWindow]);
    try {
      await expect(call('updateCharacterState', { stateId: local.defaultState.id, name: '续作独立造型' }, second.storyId))
        .resolves.toMatchObject({ completed: true });
      expect(update).toHaveBeenCalledWith(expect.objectContaining({ storyId: second.storyId, stateId: local.defaultState.id }));
      expect(service.getState(projectId, original.defaultState.id).name).toBe(original.defaultState.name);
      await expect(call('deleteCharacterState', { stateId: safeLook.id }, second.storyId))
        .resolves.toMatchObject({ completed: true, result: { deleted: true } });
      expect(service.listStates(projectId, local.character.id).map(({ name }) => name))
        .toEqual(expect.arrayContaining(['续作独立造型', '保留造型']));
    } finally {
      vi.mocked(BrowserWindow.getAllWindows).mockReturnValue([]);
    }
  });

  it('names the role and exact unsupported field, then stores only valid fields from the returned schema', async () => {
    const { db, projectId, root } = fixture;
    const service = new CharacterService(db);
    const collection = service.createCollection({ projectId, name: '临时角色库', platform: 'MOVIE' });
    const wu = service.createCharacter({ projectId, collectionId: collection.id, name: '无妄' });
    const feng = service.createCharacter({ projectId, collectionId: collection.id, name: '冯坤' });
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
        .rejects.toThrow(/角色「无妄」.*profileFields\.hairstyle.*profileFields\.hairStyle/u);
      await expect(write({ characterId: feng.character.id, name: '雨夜造型', profileFields: { carriedItems: '腰牌' } },
        'createCharacterState')).rejects.toThrow(/角色「冯坤」.*profileFields\.carriedItems.*profileFields\.props/u);
      expect(update).not.toHaveBeenCalled();
      expect(service.getState(projectId, wu.defaultState.id).profileFields).toEqual({ identity: '值守执秤人' });
      expect(service.listStates(projectId, feng.character.id)).toHaveLength(1);
      expect(activity.entries(db, projectId, owner.id)).toEqual(expect.arrayContaining([
        expect.objectContaining({ status: 'failed', details: [expect.stringMatching(/无妄.*profileFields\.hairstyle/u)] }),
        expect.objectContaining({ status: 'failed', details: [expect.stringMatching(/冯坤.*profileFields\.carriedItems/u)] }),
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
