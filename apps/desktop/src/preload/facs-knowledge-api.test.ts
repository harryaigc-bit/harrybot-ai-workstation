/**
 * Preload — FACS Knowledge read-only bridge (IMPLEMENT-E).
 *
 * Verifies the exposed methods, their channel mapping against the shared IPC
 * contract, name uniqueness, and that the bridge adds no raw Electron access.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FACS_KNOWLEDGE_CHANNELS, IPC_CHANNELS, isAllowedChannel } from '@hairuibo/ipc-contracts';

const exposedAPIs: Record<string, unknown> = {};
const mockInvoke = vi.fn().mockResolvedValue({ ok: true, data: null });

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: vi.fn((name: string, api: unknown) => {
      exposedAPIs[name] = api;
    }),
  },
  ipcRenderer: {
    invoke: mockInvoke,
    send: vi.fn(),
    on: vi.fn(),
    once: vi.fn(),
    removeListener: vi.fn(),
  },
}));

/** method name → [channel, takes a request argument] */
const FACS_METHODS: Readonly<Record<string, readonly [string, boolean]>> = {
  facsKnowledgeGetStatus: [FACS_KNOWLEDGE_CHANNELS.GET_STATUS, false],
  facsKnowledgeSearch: [FACS_KNOWLEDGE_CHANNELS.SEARCH, true],
  facsKnowledgeGetFacial: [FACS_KNOWLEDGE_CHANNELS.GET_FACIAL_KNOWLEDGE, true],
  facsKnowledgeGetAnatomy: [FACS_KNOWLEDGE_CHANNELS.GET_ANATOMY, true],
  facsKnowledgeGetBuiltInExpression: [FACS_KNOWLEDGE_CHANNELS.GET_BUILTIN_EXPRESSION, true],
  facsKnowledgeListBuiltInExpressions: [FACS_KNOWLEDGE_CHANNELS.LIST_BUILTIN_EXPRESSIONS, true],
  facsKnowledgeGetPerformanceProfile: [FACS_KNOWLEDGE_CHANNELS.GET_PERFORMANCE_PROFILE, true],
  facsKnowledgeResolvePerformance: [FACS_KNOWLEDGE_CHANNELS.RESOLVE_PERFORMANCE, true],
  facsKnowledgeGetRuntimeCapability: [FACS_KNOWLEDGE_CHANNELS.GET_RUNTIME_CAPABILITY, true],
  facsKnowledgeGetProvenanceSummary: [FACS_KNOWLEDGE_CHANNELS.GET_PROVENANCE_SUMMARY, true],
};

async function loadApi(): Promise<Record<string, (...args: unknown[]) => Promise<unknown>>> {
  await import('./index');
  return exposedAPIs['hairuiboAPI'] as Record<string, (...args: unknown[]) => Promise<unknown>>;
}

describe('Preload FACS Knowledge bridge', () => {
  beforeEach(() => {
    vi.resetModules();
    mockInvoke.mockClear();
    Object.keys(exposedAPIs).forEach((key) => delete exposedAPIs[key]);
  });

  it('exposes every read-only FACS Knowledge method on the existing hairuiboAPI', async () => {
    const api = await loadApi();
    // FACS stays on hairuiboAPI; the assistant bridges have their own bounded namespaces.
    expect(Object.keys(exposedAPIs).sort()).toEqual([
      'hairuiboAPI',
      'hairuiboAgent',
      'hairuiboCodex',
      'hairuiboGemini',
      'hairuiboOllama',
      'hairuiboPreferences',
      'hairuiboWindow',
    ]);
    for (const name of Object.keys(FACS_METHODS)) expect(typeof api[name]).toBe('function');
  });

  it('the FACS method set matches the contract: one method per channel, nothing extra', async () => {
    const api = await loadApi();
    const facsNames = Object.keys(api).filter((name) => name.startsWith('facsKnowledge'));
    expect(facsNames.sort()).toEqual(Object.keys(FACS_METHODS).sort());
    const mapped = Object.values(FACS_METHODS).map(([channel]) => channel);
    expect(new Set(mapped).size).toBe(mapped.length);
    expect(mapped.sort()).toEqual(Object.values(FACS_KNOWLEDGE_CHANNELS).sort());
  });

  it('has no duplicate method names across the whole API surface', async () => {
    const api = await loadApi();
    const names = Object.keys(api);
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);
  });

  it('each method invokes exactly its whitelisted channel', async () => {
    const api = await loadApi();
    for (const [name, [channel, takesRequest]] of Object.entries(FACS_METHODS)) {
      mockInvoke.mockClear();
      const fn = api[name];
      if (fn === undefined) throw new Error(`missing ${name}`);
      await (takesRequest ? fn({ probe: true }) : fn());
      expect(isAllowedChannel(channel)).toBe(true);
      expect(Object.values(IPC_CHANNELS)).toContain(channel);
      expect(mockInvoke).toHaveBeenCalledTimes(1);
      expect(mockInvoke.mock.calls[0]?.[0]).toBe(channel);
    }
  });

  it('exposes no write, path, F02, license or provider-execution methods', async () => {
    const api = await loadApi();
    const facsNames = Object.keys(api).filter((name) => name.startsWith('facsKnowledge'));
    for (const name of facsNames)
      expect(name).not.toMatch(
        /create|update|delete|save|write|load|reload|import|execute|start|download|f02|mapping|license|manifest|path/i,
      );
  });

  it('does not expose raw ipcRenderer or undocumented top-level globals', async () => {
    const api = await loadApi();
    for (const key of ['send', 'invoke', 'on', 'once', 'removeListener', 'ipcRenderer'])
      expect(api[key]).toBeUndefined();
    // Keep the exact allowlist; FACS does not add a separate global.
    expect(Object.keys(exposedAPIs).sort()).toEqual([
      'hairuiboAPI',
      'hairuiboAgent',
      'hairuiboCodex',
      'hairuiboGemini',
      'hairuiboOllama',
      'hairuiboPreferences',
      'hairuiboWindow',
    ]);
  });
});
