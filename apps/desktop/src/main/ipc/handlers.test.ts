/**
 * IPC Handlers Security Tests
 *
 * M01 Final Acceptance + M03 Project Core + M04 Asset Engine — verifies IPC channel registration security.
 * Tests that:
 * - Only whitelisted IPC channels are registered
 * - Unregistered channels are rejected
 * - The GET_VERSION handler returns the correct type
 * - All M03 Project handlers are registered
 * - All M04 Asset handlers are registered
 * - No raw ipcRenderer is exposed to renderer
 */

import { writeFileSync } from 'node:fs';
import { env as nodeEnv } from 'node:process';
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import {
  APP_CHANNELS,
  PROMPT_CHANNELS,
  REFERENCE_LIBRARY_CHANNELS,
  PORTFOLIO_CHANNELS,
  FILM_PRODUCTION_CHANNELS,
  WORKFLOW_CHANNELS,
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
  SCREENPLAY_CHANNELS,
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
  isAllowedChannel,
} from '@hairuibo/ipc-contracts';
import { EXCHANGE_CHANNELS } from '../../shared/gemini-exchange';

// Mock electron module
const mockHandle = vi.fn();
const mockOn = vi.fn();

vi.mock('electron', () => ({
  ipcMain: {
    handle: mockHandle,
    removeHandler: vi.fn(),
    on: mockOn,
  },
  app: {
    getVersion: vi.fn().mockReturnValue('0.0.0'),
    getPath: vi.fn().mockReturnValue('/mock/userData'),
    on: vi.fn(),
  },
}));

// Mock process.versions for the handler
vi.stubGlobal('process', {
  versions: {
    electron: '33.2.0',
    chrome: '120.0.0',
    node: '20.0.0',
  },
});

// Mock @hairuibo/project-core (native module dependencies)
vi.mock('@hairuibo/project-core', () => ({
  ProjectService: vi.fn().mockImplementation(() => ({})),
  ProjectSessionService: vi.fn().mockImplementation(() => ({
    open: vi.fn(),
    close: vi.fn(),
    switch: vi.fn(),
    getCurrentContext: vi.fn().mockReturnValue(null),
    getDb: vi.fn(),
  })),
  ProjectRegistryService: vi.fn().mockImplementation(() => ({
    registerProject: vi.fn(),
    updateRecentMetadata: vi.fn(),
    listRecentProjects: vi.fn().mockReturnValue([]),
    resolveProjectRoot: vi.fn().mockReturnValue(null),
    removeRegistration: vi.fn(),
    batchHealthCheck: vi.fn().mockReturnValue(new Map()),
  })),
  ProjectHealthService: vi.fn().mockImplementation(() => ({
    check: vi.fn(),
  })),
  ProjectRebindService: vi.fn().mockImplementation(() => ({
    rebind: vi.fn(),
  })),
  ProjectRelocateService: vi.fn().mockImplementation(() => ({
    relocate: vi.fn(),
  })),
  ProjectDuplicateService: vi.fn().mockImplementation(() => ({
    duplicate: vi.fn(),
    registerCloneContributor: vi.fn(),
  })),
  ProjectBackupService: vi.fn().mockImplementation(() => ({
    createBackup: vi.fn(),
    registerBackupContributor: vi.fn(),
  })),
  ProjectRestoreService: vi.fn().mockImplementation(() => ({
    restore: vi.fn(),
    registerRestoreContributor: vi.fn(),
  })),
  ProjectExportService: vi.fn().mockImplementation(() => ({
    exportProject: vi.fn(),
    registerExportContributor: vi.fn(),
  })),
  ProjectImportService: vi.fn().mockImplementation(() => ({
    importProject: vi.fn(),
    registerImportContributor: vi.fn(),
  })),
}));

// Mock @hairuibo/database (native module dependencies)
vi.mock('@hairuibo/database', () => ({
  DatabaseClientFactory: vi.fn().mockImplementation(() => ({
    getClient: vi.fn().mockReturnValue(null),
    createClient: vi.fn().mockResolvedValue({
      getDb: vi.fn().mockReturnValue({}),
    }),
  })),
  SceneDpLockRepository: vi.fn().mockImplementation(() => ({})),
  DailiesTakeRepository: vi.fn().mockImplementation(() => ({})),
  DATABASE_SCOPES: {
    APP_REGISTRY: 'app-registry',
    GLOBAL: 'global',
    PROJECT: 'project',
  },
}));

// Mock @hairuibo/error-codes
vi.mock('@hairuibo/error-codes', () => ({
  HairuiboError: class HairuiboError extends Error {
    code: string;
    context?: Record<string, unknown>;
    constructor(code: string, message: string, context?: Record<string, unknown>) {
      super(message);
      this.code = code;
      this.context = context;
    }
  },
  PROJECT_ERROR_CODES: {},
  ASSET_ERROR_CODES: {},
  CHARACTER_ERROR_CODES: {},
  DATABASE_ENTRY_ERROR_CODES: {},
  FACS_KNOWLEDGE_ERROR_CODES: {},
  DB_ERROR_CODES: {},
  PORTFOLIO_ERROR_CODES: {},
  STORY_ERROR_CODES: {},
}));

// Mock @hairuibo/asset-core services
vi.mock('@hairuibo/asset-core', () => ({
  AssetService: vi.fn().mockImplementation(() => ({})),
  AssetHealthService: vi.fn().mockImplementation(() => ({})),
  AssetReferenceService: vi.fn().mockImplementation(() => ({})),
  AssetTagService: vi.fn().mockImplementation(() => ({})),
  TemporaryAssetService: vi.fn().mockImplementation(() => ({})),
  GenerationProvenanceService: vi.fn().mockImplementation(() => ({})),
  ExternalAssetLinkService: vi.fn().mockImplementation(() => ({})),
  AssetVersionContentService: vi.fn().mockImplementation(() => ({})),
  AssetVersionReadBudget: vi.fn().mockImplementation(() => ({})),
  assetVersionBytesSessionExpired: vi.fn(),
  registerAssetContributors: vi.fn(),
}));

// Mock @hairuibo/character-core services
vi.mock('@hairuibo/character-core', () => ({
  CharacterService: vi.fn().mockImplementation(() => ({})),
  CharacterAssetService: vi.fn().mockImplementation(() => ({})),
  CharacterAIProposalService: vi.fn().mockImplementation(() => ({})),
  registerCharacterContributors: vi.fn(),
}));

// Mock @hairuibo/story-engine services
vi.mock('@hairuibo/story-engine', () => ({
  registerStoryContributors: vi.fn(),
}));

// Mock @hairuibo/logger
vi.mock('@hairuibo/logger', () => ({
  createLogger: vi.fn().mockReturnValue({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

/** Expected M03 Project channels (from PROJECT_CHANNELS) */
const PROJECT_CHANNEL_NAMES = [
  'hairuibo:project:create',
  'hairuibo:project:open',
  'hairuibo:project:close',
  'hairuibo:project:switch',
  'hairuibo:project:rename',
  'hairuibo:project:archive',
  'hairuibo:project:unarchive',
  'hairuibo:project:delete',
  'hairuibo:project:get-current-context',
  'hairuibo:project:get-current-project-id',
  'hairuibo:project:list-recent',
  'hairuibo:project:resolve-root',
  'hairuibo:project:remove-registration',
  'hairuibo:project:batch-health-check',
  'hairuibo:project:health-check',
  'hairuibo:project:duplicate',
  'hairuibo:project:rebind',
  'hairuibo:project:relocate',
  'hairuibo:project:backup',
  'hairuibo:project:restore',
  'hairuibo:project:export',
  'hairuibo:project:import',
] as const;

/** Expected M04 Asset channels (from ASSET_CHANNELS) */
const ASSET_CHANNEL_NAMES = [
  'hairuibo:asset:get',
  'hairuibo:asset:list',
  'hairuibo:asset:update',
  'hairuibo:asset:import',
  'hairuibo:asset:replace',
  'hairuibo:asset:restore-version',
  'hairuibo:asset:get-health',
  'hairuibo:asset:relink',
  'hairuibo:asset:recycle',
  'hairuibo:asset:restore-from-recycle',
  'hairuibo:asset:force-delete',
  'hairuibo:asset:purge',
  'hairuibo:asset:fork',
  'hairuibo:asset:list-references',
  'hairuibo:asset:attach-reference',
  'hairuibo:asset:detach-reference',
  'hairuibo:asset:list-tags',
  'hairuibo:asset:add-tag',
  'hairuibo:asset:remove-tag',
  'hairuibo:asset:create-temporary',
  'hairuibo:asset:promote-temporary',
  'hairuibo:asset:cleanup-expired',
  'hairuibo:asset:get-provenance',
  'hairuibo:asset:create-link',
  'hairuibo:asset:update-link',
  'hairuibo:asset:disconnect-link',
  'hairuibo:asset:list-links',
] as const;

/** Expected M05 Character channels (from CHARACTER_CHANNELS) */
const CHARACTER_CHANNEL_NAMES = [
  // Collection CRUD
  'hairuibo:character:collection-list',
  'hairuibo:character:collection-get',
  'hairuibo:character:collection-create',
  'hairuibo:character:collection-update',
  'hairuibo:character:collection-delete',
  // Character CRUD + lifecycle
  'hairuibo:character:list',
  'hairuibo:character:list-by-project',
  'hairuibo:character:get',
  'hairuibo:character:get-with-states',
  'hairuibo:character:create',
  'hairuibo:character:update',
  'hairuibo:character:rename',
  'hairuibo:character:move',
  'hairuibo:character:archive',
  'hairuibo:character:restore',
  'hairuibo:character:copy',
  'hairuibo:character:delete-guard',
  'hairuibo:character:delete',
  'hairuibo:character:search',
  'hairuibo:character:list-archived',
  // State CRUD + lifecycle
  'hairuibo:character:state-list',
  'hairuibo:character:state-get',
  'hairuibo:character:state-create',
  'hairuibo:character:state-update',
  'hairuibo:character:state-copy',
  'hairuibo:character:look-reuse-options',
  'hairuibo:character:look-reuse',
  'hairuibo:character:state-set-default',
  'hairuibo:character:state-delete-guard',
  'hairuibo:character:state-delete',
  'hairuibo:character:effective-profile',
  // Portrait / Voice resolver
  'hairuibo:character:resolve-portrait',
  'hairuibo:character:resolve-face-closeup',
  'hairuibo:character:resolve-voice',
  // Timeline
  'hairuibo:character:timeline-list',
  'hairuibo:character:timeline-get',
  'hairuibo:character:timeline-create',
  'hairuibo:character:timeline-update',
  'hairuibo:character:timeline-delete',
  'hairuibo:character:timeline-add-participant',
  'hairuibo:character:timeline-remove-participant',
  'hairuibo:character:timeline-reorder',
  // Asset binding
  'hairuibo:character:query-character-references',
  'hairuibo:character:query-state-references',
  // AI Proposal
  'hairuibo:character:ai-proposal-request',
  'hairuibo:character:ai-proposal-apply',
  'hairuibo:character:ai-proposal-reject',
] as const;

/** Expected M06 Story channels (from STORY_CHANNELS) */
const STORY_CHANNEL_NAMES = [
  // Story CRUD
  'hairuibo:story:story-list',
  'hairuibo:story:story-get',
  'hairuibo:story:story-create',
  'hairuibo:story:story-update',
  'hairuibo:story:story-delete',
  'hairuibo:story:story-delete-guard',
  // Act CRUD
  'hairuibo:story:act-list',
  'hairuibo:story:act-get',
  'hairuibo:story:act-create',
  'hairuibo:story:act-update',
  'hairuibo:story:act-delete',
  // Sequence CRUD
  'hairuibo:story:sequence-list',
  'hairuibo:story:sequence-get',
  'hairuibo:story:sequence-create',
  'hairuibo:story:sequence-update',
  'hairuibo:story:sequence-delete',
  // Scene CRUD
  'hairuibo:story:scene-list',
  'hairuibo:story:scene-get',
  'hairuibo:story:scene-create',
  'hairuibo:story:scene-update',
  'hairuibo:story:scene-delete',
  // Beat CRUD
  'hairuibo:story:beat-list',
  'hairuibo:story:beat-get',
  'hairuibo:story:beat-create',
  'hairuibo:story:beat-update',
  'hairuibo:story:beat-delete',
  // Scene-Character binding
  'hairuibo:story:scene-character-list',
  'hairuibo:story:scene-character-add',
  'hairuibo:story:scene-character-update',
  'hairuibo:story:scene-character-remove',
  // Scene-Asset binding
  'hairuibo:story:scene-asset-list',
  'hairuibo:story:scene-asset-bind',
  'hairuibo:story:scene-asset-unbind',
] as const;

/**
 * Channel groups the desktop MAIN process is expected to serve in M08. The expected
 * handler surface is DERIVED from the contract (not a hand-maintained number), so it
 * grows automatically when a channel is added and fails loudly if a handler is missing
 * or an undeclared channel is registered.
 *
 * SCREENPLAY_SERVED_CHANNELS (G-06) are served; SCREENPLAY_UNSERVED_CHANNELS (autosave
 * scheduling is renderer-owned, AI writing has no approved path) are declared but
 * intentionally unhandled, and are explicitly asserted unregistered below.
 */
const HANDLED_CHANNEL_GROUPS = [
  EXCHANGE_CHANNELS,
  WORKFLOW_CHANNELS,
  PORTFOLIO_CHANNELS,
  FILM_PRODUCTION_CHANNELS,
  PROMPT_CHANNELS,
  REFERENCE_LIBRARY_CHANNELS,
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
  PROMPT_CHANNELS,
] as const;

function collectRegisteredChannels(): string[] {
  return mockHandle.mock.calls.map((call: unknown[]) => call[0] as string);
}

/**
 * Snapshot of the channels registered by a single real registerIpcHandlers() call.
 * The first dynamic import pulls in the large handler graph (database-entry handlers
 * alone are several thousand lines), so it is performed once here with a bounded,
 * scoped timeout; assertions below run against the snapshot and stay fast.
 */
let parityChannels: string[] = [];

beforeAll(async () => {
  mockHandle.mockReset();
  const { registerIpcHandlers } = await import('./handlers');
  registerIpcHandlers();
  parityChannels = collectRegisteredChannels();
  // Evidence hook for the Pre-M14 interface atlas (opt-in; never runs in a normal test run).
  const atlasOut = nodeEnv['PRE_M14_ATLAS_HANDLERS_OUT'];
  if (atlasOut !== undefined && atlasOut !== '') {
    writeFileSync(atlasOut, JSON.stringify(parityChannels, null, 2), 'utf8');
  }
}, 20000);

describe('IPC handlers registration', () => {
  beforeEach(() => {
    mockHandle.mockReset();
    mockOn.mockReset();
  });

  it('registers each served contract channel exactly once and nothing undeclared (parity contract)', () => {
    const registered = parityChannels;
    const registeredSet = new Set(registered);
    const expected = new Set<string>(
      HANDLED_CHANNEL_GROUPS.flatMap((group) => Object.values(group) as string[]),
    );

    // No channel is registered twice (duplicate-free).
    expect(registered).toHaveLength(registeredSet.size);
    // Exact parity: every served channel has exactly one handler; no undeclared handler.
    expect(registeredSet).toEqual(expected);
    // The creative-pack bridge validates its own explicit channel contract.
    const exchangeChannels = new Set<string>(Object.values(EXCHANGE_CHANNELS));
    for (const channel of registered) {
      expect(isAllowedChannel(channel) || exchangeChannels.has(channel)).toBe(true);
    }
    // Renderer-internal / arbitrary channels are never registered.
    for (const forbidden of [
      'ipcRenderer.invoke',
      'ipcRenderer.send',
      'ipcRenderer.on',
      'node:fs:readFile',
      'child_process:exec',
    ]) {
      expect(registeredSet.has(forbidden)).toBe(false);
    }
    // Declared-but-unserved screenplay names must not silently appear without a real handler.
    for (const channel of Object.values(SCREENPLAY_UNSERVED_CHANNELS) as string[]) {
      expect(registeredSet.has(channel)).toBe(false);
    }
    expect(
      [
        ...Object.values(SCREENPLAY_SERVED_CHANNELS),
        ...Object.values(SCREENPLAY_UNSERVED_CHANNELS),
      ].sort(),
    ).toEqual((Object.values(SCREENPLAY_CHANNELS) as string[]).sort());
  });

  it('registers every FACS Knowledge channel from the contract', () => {
    const registered = new Set(parityChannels);
    for (const channel of Object.values(FACS_KNOWLEDGE_CHANNELS)) {
      expect(registered.has(channel)).toBe(true);
    }
  });

  it('registers the security-critical project lifecycle handlers', () => {
    const registered = new Set(parityChannels);
    for (const channel of [
      PROJECT_CHANNELS.OPEN,
      PROJECT_CHANNELS.CLOSE,
      PROJECT_CHANNELS.SWITCH,
    ]) {
      expect(registered.has(channel)).toBe(true);
    }
  });

  it('should register the GET_VERSION handler', async () => {
    const { registerIpcHandlers } = await import('./handlers');
    registerIpcHandlers();

    expect(mockHandle).toHaveBeenCalledWith('hairuibo:app:get-version', expect.any(Function));
  });

  it('should register all M03 Project handlers', async () => {
    const { registerIpcHandlers } = await import('./handlers');
    registerIpcHandlers();

    for (const channel of PROJECT_CHANNEL_NAMES) {
      expect(mockHandle).toHaveBeenCalledWith(channel, expect.any(Function));
    }
  });

  it('should register all M04 Asset handlers', async () => {
    const { registerIpcHandlers } = await import('./handlers');
    registerIpcHandlers();

    for (const channel of ASSET_CHANNEL_NAMES) {
      expect(mockHandle).toHaveBeenCalledWith(channel, expect.any(Function));
    }
  });

  it('should register all M05 Character handlers', async () => {
    const { registerIpcHandlers } = await import('./handlers');
    registerIpcHandlers();

    for (const channel of CHARACTER_CHANNEL_NAMES) {
      expect(mockHandle).toHaveBeenCalledWith(channel, expect.any(Function));
    }
  });

  it('should register all M06 Story handlers', async () => {
    const { registerIpcHandlers } = await import('./handlers');
    registerIpcHandlers();

    for (const channel of STORY_CHANNEL_NAMES) {
      expect(mockHandle).toHaveBeenCalledWith(channel, expect.any(Function));
    }
  });

  it('should register a security listener for unregistered channels', async () => {
    const { registerIpcHandlers } = await import('./handlers');
    registerIpcHandlers();

    expect(mockOn).toHaveBeenCalledWith('ipc-message', expect.any(Function));
  });

  it('should return AppVersionInfo from GET_VERSION handler', async () => {
    const { registerIpcHandlers } = await import('./handlers');
    registerIpcHandlers();

    // Get the handler function passed to ipcMain.handle for GET_VERSION
    const getVersionCall = mockHandle.mock.calls.find(
      (call: unknown[]) => call[0] === 'hairuibo:app:get-version',
    );
    const handler = getVersionCall?.[1] as () => {
      version: string;
      electronVersion: string;
      chromeVersion: string;
      nodeVersion: string;
    };
    expect(handler).toBeDefined();

    const result = handler();

    expect(result).toEqual({
      version: '0.0.0',
      electronVersion: '33.2.0',
      chromeVersion: '120.0.0',
      nodeVersion: '20.0.0',
    });

    // Verify all required fields are strings
    expect(typeof result.version).toBe('string');
    expect(typeof result.electronVersion).toBe('string');
    expect(typeof result.chromeVersion).toBe('string');
    expect(typeof result.nodeVersion).toBe('string');
  });
});

describe('IPC channel whitelist enforcement', () => {
  it('should only register channels declared by the desktop IPC contracts', async () => {
    const { IPC_CHANNELS } = await import('@hairuibo/ipc-contracts');
    const contractChannels = [...Object.values(IPC_CHANNELS), ...Object.values(EXCHANGE_CHANNELS)];
    parityChannels.forEach((channel) => {
      expect(contractChannels).toContain(channel);
    });
  });

  it('should reject channels not in the whitelist', async () => {
    const { isAllowedChannel } = await import('@hairuibo/ipc-contracts');

    // These channels must be rejected
    expect(isAllowedChannel('ipcRenderer.send')).toBe(false);
    expect(isAllowedChannel('ipcRenderer.invoke')).toBe(false);
    expect(isAllowedChannel('ipcRenderer.on')).toBe(false);
    expect(isAllowedChannel('electron:shell:openExternal')).toBe(false);
    expect(isAllowedChannel('node:fs:readFile')).toBe(false);
    expect(isAllowedChannel('child_process:exec')).toBe(false);
  });
});
