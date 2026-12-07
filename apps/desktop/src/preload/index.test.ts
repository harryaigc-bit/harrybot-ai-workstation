/**
 * Preload Security Tests
 *
 * M01 Final Acceptance + M03 Project Core + M04 Asset Engine — verifies preload script security.
 * Tests that:
 * - Only whitelisted methods are exposed via contextBridge
 * - Raw ipcRenderer is NOT exposed to renderer
 * - invokeChannel rejects non-whitelisted channels
 * - The exposed API surface matches the contract
 * - All M03 Project API methods are exposed
 * - All M04 Asset API methods are exposed
 */

import { writeFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  APP_CHANNELS,
  PROMPT_CHANNELS,
  REFERENCE_LIBRARY_CHANNELS,
  PORTFOLIO_CHANNELS,
  FILM_PRODUCTION_CHANNELS,
  WORKFLOW_CHANNELS,
  COMFYUI_CHANNELS,
  COMFYUI_EVENTS,
  EXECUTION_CHANNELS,
  PROJECT_CHANNELS,
  ASSET_CHANNELS,
  CHARACTER_CHANNELS,
  STORY_CHANNELS,
  LOCATION_CHANNELS,
  DATABASE_ENTRY_CHANNELS,
  FACS_KNOWLEDGE_CHANNELS,
  WORLD_MAP_CHANNELS,
  WORLD_MAP_V2_CHANNELS,
  SCREENPLAY_CHANNELS,
  isAllowedChannel,
  SETTINGS_CHANNELS,
  SCREENPLAY_SERVED_CHANNELS,
  SCREENPLAY_UNSERVED_CHANNELS,
  CHARACTER_RELATION_CHANNELS,
  STORY_PROFILE_CHANNELS,
  WORK_CHANNELS,
  WORK_ENTRY_CHANNELS,
  WRITING_CHANNELS,
  WORKSPACE_CHANNELS,
  ASSET_VERSION_BYTES_CHANNELS,
  LIBRARY_CHANNELS,
} from '@hairuibo/ipc-contracts';

/**
 * Channel groups the preload must be able to reach (mirrors the main-process handler
 * contract). Derived from @hairuibo/ipc-contracts so it is not a brittle hardcoded count.
 * SCREENPLAY_CHANNELS are declared but have no main handler yet, so they are excluded.
 */
const HANDLED_CHANNEL_GROUPS = [
  WORKFLOW_CHANNELS,
  EXECUTION_CHANNELS,
  COMFYUI_CHANNELS,
  PROMPT_CHANNELS,
  REFERENCE_LIBRARY_CHANNELS,
  PORTFOLIO_CHANNELS,
  FILM_PRODUCTION_CHANNELS,
  APP_CHANNELS,
  PROJECT_CHANNELS,
  ASSET_CHANNELS,
  CHARACTER_CHANNELS,
  STORY_CHANNELS,
  LOCATION_CHANNELS,
  DATABASE_ENTRY_CHANNELS,
  FACS_KNOWLEDGE_CHANNELS,
  WORLD_MAP_CHANNELS,
  WORLD_MAP_V2_CHANNELS,
  SETTINGS_CHANNELS,
  SCREENPLAY_SERVED_CHANNELS,
  CHARACTER_RELATION_CHANNELS,
  STORY_PROFILE_CHANNELS,
  WORK_CHANNELS,
  WORK_ENTRY_CHANNELS,
  WRITING_CHANNELS,
  WORKSPACE_CHANNELS,
  ASSET_VERSION_BYTES_CHANNELS,
  LIBRARY_CHANNELS,
] as const;

// Track what was exposed via contextBridge
const exposedAPIs: Record<string, unknown> = {};

// Mock electron
const mockInvoke = vi.fn().mockImplementation((channel: string) =>
  Promise.resolve(
    channel.startsWith('hairuibo:workflow:') || channel.startsWith('hairuibo:generation:')
      ? { ok: true, value: {} }
      : {
          version: '0.0.0',
          electronVersion: '33.2.0',
          chromeVersion: '120.0.0',
          nodeVersion: '20.0.0',
        },
  ),
);

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: vi.fn((name: string, api: unknown) => {
      exposedAPIs[name] = api;
    }),
  },
  ipcRenderer: {
    invoke: mockInvoke,
    // These should NEVER be exposed
    send: vi.fn(),
    on: vi.fn(),
    once: vi.fn(),
    removeListener: vi.fn(),
  },
}));

/** All expected M03 Project API method names */
const PROJECT_API_METHODS = [
  'createProject',
  'openProject',
  'closeProject',
  'switchProject',
  'renameProject',
  'archiveProject',
  'unarchiveProject',
  'deleteProject',
  'getCurrentProjectContext',
  'getCurrentProjectId',
  'listRecentProjects',
  'resolveProjectRoot',
  'removeRegistration',
  'batchHealthCheck',
  'healthCheckProject',
  'duplicateProject',
  'rebindProject',
  'relocateProject',
  'backupProject',
  'restoreProject',
  'exportProject',
  'importProject',
  // Pre-M14 G-02 secure project entry (no paths in or out)
  'createProjectWithDialog',
  'listProjects',
  'listProjectWorks',
  'openProjectById',
] as const;

/** All expected M04 Asset API method names */
const ASSET_API_METHODS = [
  // CRUD
  'getAsset',
  'listAssets',
  'updateAsset',
  // Import & Replace
  'importAsset',
  'replaceAsset',
  // Version
  'restoreAssetVersion',
  // Health & Repair
  'getAssetHealth',
  'relinkAsset',
  // Delete & Recycle
  'recycleAsset',
  'restoreAssetFromRecycle',
  'forceDeleteAsset',
  'purgeAsset',
  // Fork
  'forkAsset',
  // Reference
  'listAssetReferences',
  'attachAssetReference',
  'detachAssetReference',
  // Tag
  'listAssetTags',
  'addAssetTag',
  'removeAssetTag',
  // Temporary
  'createAssetTemporary',
  'promoteAssetTemporary',
  'cleanupAssetExpired',
  // Provenance
  'getAssetProvenance',
  // Link
  'createAssetLink',
  'updateAssetLink',
  'disconnectAssetLink',
  'listAssetLinks',
  // F01 Head Preview (read-only model bytes by Asset ID)
  'readModelAsset',
] as const;

/** All expected M05 Character API method names */
const CHARACTER_API_METHODS = [
  // Collection CRUD
  'listCharacterCollections',
  'getCharacterCollection',
  'createCharacterCollection',
  'updateCharacterCollection',
  'deleteCharacterCollection',
  // Character CRUD + lifecycle
  'listCharacters',
  'listCharactersByProject',
  'getCharacter',
  'getCharacterWithStates',
  'createCharacter',
  'updateCharacter',
  'renameCharacter',
  'moveCharacter',
  'archiveCharacter',
  'restoreCharacter',
  'copyCharacter',
  'checkCharacterDeleteGuard',
  'deleteCharacter',
  'searchCharacters',
  'listArchivedCharacters',
  // State CRUD + lifecycle
  'listCharacterStates',
  'getCharacterState',
  'createCharacterState',
  'updateCharacterState',
  'copyCharacterState',
  'setDefaultCharacterState',
  'checkCharacterStateDeleteGuard',
  'deleteCharacterState',
  'getEffectiveProfile',
  // Portrait / Voice resolver
  'resolveCharacterPortrait',
  'resolveCharacterFaceCloseup',
  'resolveCharacterVoice',
  // Timeline
  'listTimelineEvents',
  'getTimelineEvent',
  'createTimelineEvent',
  'updateTimelineEvent',
  'deleteTimelineEvent',
  'addTimelineParticipant',
  'removeTimelineParticipant',
  'reorderTimelineEvent',
  // Asset binding
  'queryCharacterReferences',
  'queryCharacterStateReferences',
  // AI Proposal
  'requestCharacterAIProposal',
  'applyCharacterAIProposal',
  'rejectCharacterAIProposal',
] as const;

/** All expected M06 Story API method names */
const STORY_API_METHODS = [
  // Story CRUD
  'listStories',
  'getStory',
  'createStory',
  'updateStory',
  'deleteStory',
  'checkStoryDeleteGuard',
  // Act CRUD
  'listActs',
  'getAct',
  'createAct',
  'updateAct',
  'deleteAct',
  'getActImpact',
  // Sequence CRUD
  'listSequences',
  'getSequence',
  'createSequence',
  'updateSequence',
  'deleteSequence',
  // Scene CRUD
  'listScenes',
  'getScene',
  'createScene',
  'updateScene',
  'deleteScene',
  // Beat CRUD
  'listBeats',
  'getBeat',
  'createBeat',
  'updateBeat',
  'deleteBeat',
  // Scene-Character binding
  'listSceneCharacterRefs',
  'addCharacterToScene',
  'updateSceneCharacterRef',
  'removeCharacterFromScene',
  // Scene-Asset binding
  'listSceneAssets',
  'bindAssetToScene',
  'unbindAssetFromScene',
] as const;

/** Documented core method names that must stay exposed (not a total count; the contract check covers the rest). */
const ALL_API_METHODS = [
  'getAppVersion',
  ...PROJECT_API_METHODS,
  ...ASSET_API_METHODS,
  ...CHARACTER_API_METHODS,
  ...STORY_API_METHODS,
] as const;

describe('Preload API surface security', () => {
  beforeEach(() => {
    vi.resetModules();
    mockInvoke.mockClear();
    Object.keys(exposedAPIs).forEach((key) => delete exposedAPIs[key]);
  });

  it('exposes only the six documented application, assistant, chrome and preference namespaces', async () => {
    await import('./index');

    expect(exposedAPIs['hairuiboAPI']).toBeDefined();
    expect(Object.keys(exposedAPIs).sort()).toEqual([
      'hairuiboAPI',
      'hairuiboAgent',
      'hairuiboCodex',
      'hairuiboGemini',
      'hairuiboPreferences',
      'hairuiboWindow',
    ]);
  });

  it('keeps hairuiboWindow to the frameless-window commands and never leaks ipcRenderer', async () => {
    await import('./index');

    const chrome = exposedAPIs['hairuiboWindow'] as Record<string, unknown>;
    expect(Object.keys(chrome).sort()).toEqual([
      'close',
      'getState',
      'minimize',
      'onStateChanged',
      'toggleMaximize',
    ]);
    expect(Object.values(chrome).every((member) => typeof member === 'function')).toBe(true);
  });

  it('keeps the M01–M06 App/Project/Asset/Character/Story required surface exposed', async () => {
    await import('./index');
    const api = exposedAPIs['hairuiboAPI'] as Record<string, (...args: unknown[]) => unknown>;
    expect(api).toBeDefined();

    // Required-method allowlist: the legacy surface must never silently disappear.
    for (const method of ALL_API_METHODS) {
      expect(typeof api[method]).toBe('function');
    }
  });

  it('exposes exactly one invoke method per served channel and no raw surface (preload↔handler parity)', async () => {
    await import('./index');

    const api = exposedAPIs['hairuiboAPI'] as Record<string, unknown>;
    expect(api).toBeDefined();
    const namespace = api['promptWorkspace'] as Record<string, unknown>;
    const portfolio = api['portfolio'] as Record<string, unknown>;
    const film = api['film'] as Record<string, unknown>;
    const referenceLibrary = api['referenceLibrary'] as Record<string, unknown>;
    const workflow = api['workflow'] as Record<string, unknown>;
    expect(Object.keys(namespace).sort()).toEqual(Object.keys(PROMPT_CHANNELS).sort());
    expect(Object.keys(portfolio).sort()).toEqual(Object.keys(PORTFOLIO_CHANNELS).sort());
    expect(Object.keys(referenceLibrary).sort()).toEqual(
      Object.keys(REFERENCE_LIBRARY_CHANNELS).sort(),
    );
    expect(Object.keys(workflow).sort()).toEqual(Object.keys(WORKFLOW_CHANNELS).sort());
    // M12 + integrated workflow/colab: invoke channels plus guarded state, import progress and colab subscriptions.
    const comfyui = { ...(api['comfyui'] as Record<string, unknown>) };
    expect(Object.keys(comfyui).sort()).toEqual(
      [...Object.keys(COMFYUI_CHANNELS), 'onStateChanged', 'onProgress', 'onColabChanged'].sort(),
    );
    expect(typeof comfyui['onStateChanged']).toBe('function');
    expect(typeof comfyui['onProgress']).toBe('function');
    expect(typeof comfyui['onColabChanged']).toBe('function');
    delete comfyui['onStateChanged'];
    delete comfyui['onProgress'];
    delete comfyui['onColabChanged'];
    // M13: seven invoke channels plus one guarded change subscription.
    const execution = { ...(api['execution'] as Record<string, unknown>) };
    expect(Object.keys(execution).sort()).toEqual(
      [...Object.keys(EXECUTION_CHANNELS), 'onChanged'].sort(),
    );
    expect(typeof execution['onChanged']).toBe('function');
    delete execution['onChanged'];
    // WorldMap V2: one invoke method per channel plus two guarded push subscriptions.
    const worldMapV2 = { ...(api['worldMapV2'] as Record<string, unknown>) };
    expect(Object.keys(worldMapV2).sort()).toEqual(
      [
        'status',
        'catalogList',
        'catalogCreate',
        'catalogSaved',
        'templateList',
        'templateInstantiate',
        'packageImport',
        'connect',
        'disconnect',
        'request',
        'paging',
        'portability',
        'deliver',
        'setDirty',
        'decideClose',
        'onPortabilityProgress',
        'onExit',
      ].sort(),
    );
    expect(typeof worldMapV2['onPortabilityProgress']).toBe('function');
    expect(typeof worldMapV2['onExit']).toBe('function');
    delete worldMapV2['onPortabilityProgress'];
    delete worldMapV2['onExit'];
    expect(Object.keys(worldMapV2)).toHaveLength(Object.keys(WORLD_MAP_V2_CHANNELS).length);
    const filmMutable = { ...film };
    expect(typeof filmMutable['onRenderProgress']).toBe('function');
    delete filmMutable['onRenderProgress'];
    expect(Object.keys(filmMutable)).toHaveLength(Object.keys(FILM_PRODUCTION_CHANNELS).length);
    const methods = {
      ...Object.fromEntries(
        Object.entries(api).filter(
          ([name]) =>
            ![
              'promptWorkspace',
              'referenceLibrary',
              'portfolio',
              'film',
              'workflow',
              'comfyui',
              'execution',
              'worldMapV2',
            ].includes(name),
        ),
      ),
      ...Object.fromEntries(
        Object.entries(comfyui).map(([key, method]) => ['comfyui.' + key, method]),
      ),
      ...Object.fromEntries(
        Object.entries(execution).map(([key, method]) => ['execution.' + key, method]),
      ),
      ...Object.fromEntries(
        Object.entries(worldMapV2).map(([key, method]) => ['worldMapV2.' + key, method]),
      ),
      ...Object.fromEntries(
        Object.entries(namespace).map(([key, method]) => ['prompt.' + key, method]),
      ),
      ...Object.fromEntries(
        Object.entries(referenceLibrary).map(([key, method]) => [
          'referenceLibrary.' + key,
          method,
        ]),
      ),
      ...Object.fromEntries(
        Object.entries(portfolio).map(([key, method]) => ['portfolio.' + key, method]),
      ),
      ...Object.fromEntries(
        Object.entries(film).map(([key, method]) => ['film.' + key, method]),
      ),
      ...Object.fromEntries(
        Object.entries(workflow).map(([key, method]) => ['workflow.' + key, method]),
      ),
    };
    const methodNames = Object.keys(methods);

    // Evidence hook for the Pre-M14 interface atlas (opt-in; never runs in a normal test run):
    // call every exposed method once and record which channel it invokes.
    const atlasOut = process.env['PRE_M14_ATLAS_PRELOAD_OUT'];
    if (atlasOut !== undefined && atlasOut !== '') {
      const pairs: Array<{ method: string; channels: string[] }> = [];
      for (const name of methodNames) {
        mockInvoke.mockClear();
        try {
          await (methods[name] as (...args: unknown[]) => unknown)({});
        } catch {
          // a method that validates its argument may throw before invoking
        }
        pairs.push({
          method: name,
          channels: mockInvoke.mock.calls.map((call: unknown[]) => String(call[0])),
        });
      }
      writeFileSync(atlasOut, JSON.stringify(pairs, null, 2), 'utf8');
    }

    // Every exposed member is a function — no raw objects, data, or ipcRenderer.
    for (const name of methodNames) {
      expect(typeof methods[name]).toBe('function');
    }

    // Forbidden raw / Node surface must never be exposed.
    for (const forbidden of [
      'send',
      'invoke',
      'on',
      'once',
      'removeListener',
      'ipcRenderer',
      'require',
      'process',
      'fs',
    ]) {
      expect(api).not.toHaveProperty(forbidden);
    }

    // Invoke every method and capture the channel each one routes to.
    mockInvoke.mockClear();
    for (const name of methodNames) {
      await (methods[name] as () => Promise<unknown>)();
    }
    const channels = mockInvoke.mock.calls.map((call: unknown[]) => call[0] as string);
    const channelSet = new Set(channels);

    // 1:1 method ↔ channel: no duplicate channel, every method invoked exactly once.
    expect(channels).toHaveLength(methodNames.length);
    expect(channelSet.size).toBe(methodNames.length);

    // Exact parity with the channel groups the main process serves (renderer can reach
    // every registered handler and cannot reach anything unregistered).
    const expected = new Set<string>(
      HANDLED_CHANNEL_GROUPS.flatMap((group) => Object.values(group) as string[]),
    );
    expect(channelSet).toEqual(expected);

    // Every invoked channel is on the global whitelist; arbitrary channels are rejected.
    for (const channel of channels) {
      expect(isAllowedChannel(channel)).toBe(true);
    }

    // Screenplay: the served subset is invocable; the explicitly unserved names (autosave
    // scheduling is renderer-owned, AI writing has no approved path) are not.
    for (const channel of Object.values(SCREENPLAY_UNSERVED_CHANNELS) as string[]) {
      expect(channelSet.has(channel)).toBe(false);
    }
    expect(
      [
        ...Object.values(SCREENPLAY_SERVED_CHANNELS),
        ...Object.values(SCREENPLAY_UNSERVED_CHANNELS),
      ].sort(),
    ).toEqual((Object.values(SCREENPLAY_CHANNELS) as string[]).sort());
  });

  it('covers every FACS Knowledge channel with a facsKnowledge* method and nothing else', async () => {
    await import('./index');
    const api = exposedAPIs['hairuiboAPI'] as Record<string, (...args: unknown[]) => unknown>;

    const facsChannels: string[] = [];
    for (const [name, method] of Object.entries(api)) {
      if (!name.startsWith('facsKnowledge')) continue;
      mockInvoke.mockClear();
      await Promise.resolve(method({}));
      facsChannels.push(mockInvoke.mock.calls[0]?.[0] as string);
    }
    expect(facsChannels.sort()).toEqual(Object.values(FACS_KNOWLEDGE_CHANNELS).sort());
  });

  it('should NOT expose raw ipcRenderer methods', async () => {
    await import('./index');

    const api = exposedAPIs['hairuiboAPI'] as Record<string, unknown>;
    expect(api).toBeDefined();

    // These must NEVER be present in the exposed API
    expect(api['send']).toBeUndefined();
    expect(api['invoke']).toBeUndefined();
    expect(api['on']).toBeUndefined();
    expect(api['once']).toBeUndefined();
    expect(api['removeListener']).toBeUndefined();
    expect(api['ipcRenderer']).toBeUndefined();
  });

  it('should call ipcRenderer.invoke with the correct channel for getAppVersion', async () => {
    await import('./index');

    const api = exposedAPIs['hairuiboAPI'] as {
      getAppVersion: () => Promise<unknown>;
    };

    await api.getAppVersion();

    expect(mockInvoke).toHaveBeenCalledWith('hairuibo:app:get-version');
  });

  it('should call ipcRenderer.invoke with the correct channel for createProject', async () => {
    await import('./index');

    const api = exposedAPIs['hairuiboAPI'] as {
      createProject: (req: unknown) => Promise<unknown>;
    };

    const request = { name: 'Test', type: 'film' };
    await api.createProject(request);

    expect(mockInvoke).toHaveBeenCalledWith('hairuibo:project:create', request);
  });

  it('routes the G-02 secure project entry methods without any path argument', async () => {
    await import('./index');

    const api = exposedAPIs['hairuiboAPI'] as Record<string, (req?: unknown) => Promise<unknown>>;
    const create = { name: '新片', type: 'MOVIE' };
    await api['createProjectWithDialog']!(create);
    expect(mockInvoke).toHaveBeenCalledWith('hairuibo:project:create-with-dialog', create);
    await api['listProjects']!({ limit: 10 });
    expect(mockInvoke).toHaveBeenCalledWith('hairuibo:project:list', { limit: 10 });
    await api['listProjectWorks']!({});
    expect(mockInvoke).toHaveBeenCalledWith('hairuibo:project:list-works', {});
    await api['openProjectById']!({ projectId: 'p' });
    expect(mockInvoke).toHaveBeenCalledWith('hairuibo:project:open-by-id', { projectId: 'p' });
  });

  it('should call ipcRenderer.invoke with the correct channel for openProject', async () => {
    await import('./index');

    const api = exposedAPIs['hairuiboAPI'] as {
      openProject: (req: unknown) => Promise<unknown>;
    };

    const request = { projectId: 'test-id', projectRoot: '/test/path' };
    await api.openProject(request);

    expect(mockInvoke).toHaveBeenCalledWith('hairuibo:project:open', request);
  });

  it('should call ipcRenderer.invoke with the correct channel for closeProject', async () => {
    await import('./index');

    const api = exposedAPIs['hairuiboAPI'] as {
      closeProject: () => Promise<unknown>;
    };

    await api.closeProject();

    expect(mockInvoke).toHaveBeenCalledWith('hairuibo:project:close');
  });

  it('should forward only the Asset ID to hairuibo:asset:read-model', async () => {
    await import('./index');

    const api = exposedAPIs['hairuiboAPI'] as {
      readModelAsset: (req: unknown) => Promise<unknown>;
    };

    const request = { assetId: '0f8fad5b-d9cb-469f-a165-70867728950e' };
    await api.readModelAsset(request);

    expect(mockInvoke).toHaveBeenCalledWith('hairuibo:asset:read-model', request);
  });

  it('should reject non-whitelisted channels', async () => {
    await import('./index');

    // Verify only whitelisted channels were invoked
    const invokedChannels = mockInvoke.mock.calls.map((call: unknown[]) => call[0] as string);

    const { IPC_CHANNELS } = await import('@hairuibo/ipc-contracts');
    const allowedChannels = Object.values(IPC_CHANNELS);

    invokedChannels.forEach((channel) => {
      expect(allowedChannels).toContain(channel);
    });
  });

  it('should expose all M03 Project API methods as functions', async () => {
    await import('./index');

    const api = exposedAPIs['hairuiboAPI'] as Record<string, unknown>;
    expect(api).toBeDefined();

    for (const method of PROJECT_API_METHODS) {
      expect(typeof api[method]).toBe('function');
    }
  });

  it('should expose all M04 Asset API methods as functions', async () => {
    await import('./index');

    const api = exposedAPIs['hairuiboAPI'] as Record<string, unknown>;
    expect(api).toBeDefined();

    for (const method of ASSET_API_METHODS) {
      expect(typeof api[method]).toBe('function');
    }
  });

  it('should call ipcRenderer.invoke with correct channel for getAsset', async () => {
    await import('./index');

    const api = exposedAPIs['hairuiboAPI'] as {
      getAsset: (req: unknown) => Promise<unknown>;
    };

    const request = { projectId: 'proj-1', assetId: 'asset-1' };
    await api.getAsset(request);

    expect(mockInvoke).toHaveBeenCalledWith('hairuibo:asset:get', request);
  });

  it('should call ipcRenderer.invoke with correct channel for listAssets', async () => {
    await import('./index');

    const api = exposedAPIs['hairuiboAPI'] as {
      listAssets: (req: unknown) => Promise<unknown>;
    };

    const request = { projectId: 'proj-1' };
    await api.listAssets(request);

    expect(mockInvoke).toHaveBeenCalledWith('hairuibo:asset:list', request);
  });

  it('should call ipcRenderer.invoke with correct channel for importAsset', async () => {
    await import('./index');

    const api = exposedAPIs['hairuiboAPI'] as {
      importAsset: (req: unknown) => Promise<unknown>;
    };

    const request = { projectId: 'proj-1', filePath: '/path/to/file.png' };
    await api.importAsset(request);

    expect(mockInvoke).toHaveBeenCalledWith('hairuibo:asset:import', request);
  });
});

describe('Preload type safety', () => {
  beforeEach(() => {
    vi.resetModules();
    mockInvoke.mockClear();
    Object.keys(exposedAPIs).forEach((key) => delete exposedAPIs[key]);
  });

  it('should return AppVersionInfo with all required fields', async () => {
    await import('./index');

    const api = exposedAPIs['hairuiboAPI'] as {
      getAppVersion: () => Promise<{
        version: string;
        electronVersion: string;
        chromeVersion: string;
        nodeVersion: string;
      }>;
    };

    const result = await api.getAppVersion();

    expect(result).toHaveProperty('version');
    expect(result).toHaveProperty('electronVersion');
    expect(result).toHaveProperty('chromeVersion');
    expect(result).toHaveProperty('nodeVersion');

    expect(typeof result.version).toBe('string');
    expect(typeof result.electronVersion).toBe('string');
    expect(typeof result.chromeVersion).toBe('string');
    expect(typeof result.nodeVersion).toBe('string');
  });
});

describe('M12 ComfyUI preload subscription', () => {
  it('subscribes only to the ComfyUI state event and hides the IPC event object', async () => {
    const electron = await import('electron');
    await import('./index');
    const api = exposedAPIs['hairuiboAPI'] as {
      comfyui: { onStateChanged: (l: (v: unknown) => void) => () => void };
    };
    const received: unknown[] = [];
    const off = api.comfyui.onStateChanged((view) => received.push(view));
    const on = vi.mocked(electron.ipcRenderer.on);
    const call = on.mock.calls.find(([channel]) => channel === COMFYUI_EVENTS.STATE_CHANGED);
    expect(call).toBeDefined();
    (call?.[1] as (event: unknown, payload: unknown) => void)(
      { sender: 'raw' },
      { status: 'CONNECTED' },
    );
    expect(received).toEqual([{ status: 'CONNECTED' }]);
    off();
    expect(vi.mocked(electron.ipcRenderer.removeListener)).toHaveBeenCalledWith(
      COMFYUI_EVENTS.STATE_CHANGED,
      call?.[1],
    );
  });
});
