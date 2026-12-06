import { beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { AgentSettings } from './settings';
const f = vi.hoisted(() => ({
  projectId: '754c4c2a-18e5-4f6c-a8e1-2a174004d6bb',
  readOnly: false,
  generate: vi.fn(),
  load: vi.fn(),
  cancel: vi.fn(),
  compile: vi.fn(),
  prepare: vi.fn(),
}));
vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] }, nativeImage: {}, net: {} }));
vi.mock('../ipc/project-session-access', () => ({
  getActiveProjectRef: () => ({
    projectId: f.projectId,
    sessionId: 'active-session',
    projectRoot: 'unused',
    readOnly: f.readOnly,
  }),
  getSharedProjectSession: () => ({ getDb: () => ({ prepare: f.prepare }) }),
}));
vi.mock('../ipc/general-library', () => ({
  getGeneralLibrary: vi.fn(),
  runInGeneralScope: (fn: () => unknown) => fn(),
}));
vi.mock('../ipc/reference-library-handlers', () => ({ getReferenceLibraryHost: vi.fn() }));
vi.mock('../ipc/prompt-service-factory', () => ({
  getPromptWorkspaceService: async () => ({
    load: f.load,
    generate: f.generate,
    cancel: f.cancel,
    compile: f.compile,
  }),
}));
vi.mock('../ipc/prompt-source-options', () => ({ readPromptSourceOptions: vi.fn() }));
import { createDesktopAgentServices } from './desktop-services';
describe('agent work reference adapter', () => {
  it('reuses the existing image on the correct work without requesting a configured generator', async () => {
    f.readOnly = false;
    const assetId = randomUUID();
    const workId = randomUUID();
    const workEntryId = randomUUID();
    const connection = vi.fn();
    const entry = vi.fn<() => { name: string; kind: string } | undefined>(() => ({
      name: '旧钥匙',
      kind: 'PROP',
    }));
    f.prepare.mockImplementation((sql: string) => ({
      get: sql.includes('FROM t_work_entry') ? entry : () => ({ id: assetId }),
    }));
    const service = createDesktopAgentServices({
      imageConnection: connection,
    } as unknown as AgentSettings);
    const call = (target: string) =>
      service.invoke(
        { id: 'test', projectId: f.projectId, tools: ['generate_work_reference'] },
        'generate_work_reference',
        { projectId: f.projectId, workId: target, workEntryId, description: '一把黄铜旧钥匙' },
        new AbortController().signal,
      );
    expect(await call(workId)).toEqual({ saved: true, reused: true, workEntryId, assetId });
    expect(entry).toHaveBeenCalledWith(f.projectId, workId, workEntryId);
    entry.mockImplementationOnce(() => undefined);
    await expect(call(randomUUID())).rejects.toMatchObject({ code: 'WORK_ENTRY_NOT_FOUND' });
    expect(connection).not.toHaveBeenCalled();
  });
});

describe('agent Director adapter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    f.readOnly = false;
    f.load.mockResolvedValue({ revision: 7 });
    f.generate.mockResolvedValue({
      revision: 8,
      state: {
        configuration: draft().configuration,
        director: {
          planning: {
            directorIR: {
              scenes: [
                { shots: [{ id: 'shot-1' }, { id: 'shot-2' }] },
                { shots: [{ id: 'shot-3' }] },
              ],
            },
          },
        },
      },
    });
    f.compile.mockImplementation(async (request: { revision: number }) => ({
      revision: request.revision + 1,
      state: { prompt: 'compiled prompt' },
    }));
  });
  const draft = () => ({
    configuration: {
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: 'minimax_h3',
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3',
    },
    input: { kind: 'NATURAL_LANGUAGE', text: '等待消息后收起手机' },
    selection: { characters: [], assets: [] },
    controls: {},
    assetSelections: [],
    materialPlacements: [],
  });
  it('validates and forwards one request with the real active session/revision to existing generate', async () => {
    const service = createDesktopAgentServices({} as AgentSettings);
    const model = randomUUID();
    const output = await service.invoke(
      { id: 'test', projectId: f.projectId, tools: ['generate_prompt'] },
      'generate_prompt',
      { projectId: f.projectId, planningModelProfileId: model, draft: draft() },
      new AbortController().signal,
    );
    expect(output).toEqual({ revision: 11, state: { prompt: 'compiled prompt' } });
    expect(f.compile.mock.calls.map(([request]) => [request.revision, request.shotId])).toEqual([
      [8, 'shot-1'],
      [9, 'shot-2'],
      [10, 'shot-3'],
    ]);
    expect(f.compile).toHaveBeenCalledWith(
      expect.objectContaining({ configuration: draft().configuration }),
    );
    expect(f.generate).toHaveBeenCalledTimes(1);
    expect(f.generate.mock.calls[0]?.[0]).toMatchObject({
      sessionId: 'active-session',
      revision: 7,
      planningModelProfileId: model,
      draft: draft(),
    });
  });
  it('cancellation after project closure does not throw outside the pending call', async () => {
    const controller = new AbortController();
    f.cancel.mockImplementation(() => {
      throw new Error('stale session');
    });
    f.generate.mockImplementation(async () => {
      controller.abort();
      throw new Error('cancelled');
    });
    await expect(
      createDesktopAgentServices({} as AgentSettings).invoke(
        { id: 'test', projectId: f.projectId, tools: ['generate_prompt'] },
        'generate_prompt',
        { projectId: f.projectId, planningModelProfileId: randomUUID(), draft: draft() },
        controller.signal,
      ),
    ).rejects.toThrow('cancelled');
    expect(f.cancel).toHaveBeenCalledOnce();
    expect(f.compile).not.toHaveBeenCalled();
  });
  it('cross-project and invalid drafts never reach generation', async () => {
    const service = createDesktopAgentServices({} as AgentSettings);
    const principal = { id: 'test', projectId: f.projectId, tools: ['generate_prompt'] as const };
    const owner = { ...principal, tools: [...principal.tools] };
    await expect(
      service.invoke(
        owner,
        'generate_prompt',
        { projectId: randomUUID() },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'PROJECT_FORBIDDEN' });
    await expect(
      service.invoke(
        owner,
        'generate_prompt',
        {
          projectId: f.projectId,
          planningModelProfileId: randomUUID(),
          draft: { ...draft(), credential: 'disallowed' },
        },
        new AbortController().signal,
      ),
    ).rejects.toThrow();
    expect(f.generate).not.toHaveBeenCalled();
  });
});
