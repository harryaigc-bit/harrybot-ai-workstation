import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import type { ThreeViewInput } from '../../shared/agent';
import type { CodexSessionPorts } from './codex-session';
import { registerCodexAssistant } from './codex-runtime';
import { ThreeViewService, type ThreeViewJob } from './three-view';

const fixture = vi.hoisted(() => ({
  ports: null as CodexSessionPorts | null,
  turnId: '',
  images: [] as string[],
}));
vi.mock('electron', () => ({
  app: { getPath: () => 'mock' },
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
  nativeImage: {
    createFromDataURL: () => ({ isEmpty: () => false, toPNG: () => Buffer.from('master') }),
  },
}));
vi.mock('./codex-session', () => ({
  CodexSession: class {
    constructor(ports: CodexSessionPorts) {
      fixture.ports = ports;
    }
    snapshot() {
      return {
        messages: [
          { id: fixture.turnId, role: 'user' },
          ...fixture.images.map((imageId) => ({ role: 'assistant', imageId })),
        ],
      };
    }
    async disconnect() {}
  },
}));
vi.mock('./codex-images', () => ({
  CodexImages: class {
    read() {
      return 'data:image/png;base64,mock';
    }
    readBytes() {
      return { bytes: Buffer.from('master'), extension: 'png' };
    }
  },
}));
vi.mock('./desktop-services', () => ({ agentProject: vi.fn() }));
vi.mock('../ipc/project-session-access', () => ({ getActiveProjectRef: vi.fn() }));

it('saves seven character sheets in one assistant message and replays an identical save without rebinding', async () => {
  const projectId = randomUUID();
  const characters = Array.from({ length: 7 }, () => ({
    stateId: randomUUID(),
    sheetImageId: randomUUID(),
  }));
  fixture.turnId = randomUUID();
  fixture.images = characters.map(({ sheetImageId }) => sheetImageId);
  const service = new ThreeViewService();
  const jobs = new Map<string, ThreeViewJob>();
  const binds = vi.fn();
  const saveGeneratedSheet = vi.fn((input: ThreeViewInput, bytes: Buffer) =>
    service.generate(input, {
      check: () => undefined,
      readJob: (id) => jobs.get(id) ?? null,
      writeJob: (id, job) => {
        jobs.set(id, job);
      },
      reference: () => Promise.reject(new Error('unexpected reference')),
      generate: async () => bytes,
      prepare: async () => ({ images: [], upscale: { status: 'pending' } }),
      save: async (request) => {
        binds(request.stateId);
        return {
          requestId: request.requestId,
          stateId: request.stateId,
          sheetAssetId: randomUUID(),
          views: [],
        };
      },
    }),
  );
  const close = registerCodexAssistant(vi.fn(), {
    readReference: vi.fn(),
    readProjectImage: vi.fn(),
    saveGeneratedSheet,
    processExistingSheet: vi.fn(),
    saveGeneratedImage: vi.fn(),
  });
  const tools = await fixture.ports!.tools({ projectId, cwd: 'mock', check: () => undefined });
  const signal = new AbortController().signal;
  try {
    const first = await tools.call('save_character_sheet', characters[0]!, signal);
    expect(first.isError).not.toBe(true);
    const rest = await Promise.all(
      characters.slice(1).map((character) => tools.call('save_character_sheet', character, signal)),
    );
    expect(rest.map((result) => result.isError ?? false)).toEqual(Array(6).fill(false));
    expect(new Set(saveGeneratedSheet.mock.calls.map(([input]) => input.requestId)).size).toBe(7);
    expect(binds.mock.calls.flat()).toEqual(characters.map(({ stateId }) => stateId));
    const replay = await tools.call('save_character_sheet', characters[0]!, signal);
    expect(replay.content).toEqual(first.content);
    expect(binds).toHaveBeenCalledTimes(7);
  } finally {
    await tools.close();
    await close();
  }
});

it('lets the assistant set the work cover from a generated image without a file dialog', async () => {
  const projectId = randomUUID();
  const storyId = randomUUID();
  const imageId = randomUUID();
  const assetId = randomUUID();
  fixture.images = [imageId];
  const saveGeneratedImage = vi.fn(async () => ({ storyId, assetId, saved: true as const }));
  const close = registerCodexAssistant(vi.fn(), {
    readReference: vi.fn(),
    readProjectImage: vi.fn(async () => Buffer.from('project-image')),
    saveGeneratedSheet: vi.fn(),
    processExistingSheet: vi.fn(),
    saveGeneratedImage,
  });
  const tools = await fixture.ports!.tools({ projectId, cwd: 'mock', check: () => undefined });
  const signal = new AbortController().signal;
  try {
    const rejected = await tools.call(
      'save_generated_image',
      { storyId, source: { imageId: randomUUID() } },
      signal,
    );
    expect(rejected.isError).toBe(true);
    expect(saveGeneratedImage).not.toHaveBeenCalled();
    const result = await tools.call(
      'save_generated_image',
      { storyId, source: { imageId } },
      signal,
    );
    expect(result.isError).not.toBe(true);
    expect(saveGeneratedImage).toHaveBeenCalledExactlyOnceWith(
      projectId,
      { bytes: Buffer.from('master'), extension: 'png' },
      { name: undefined, storyId },
      expect.any(AbortSignal),
    );
    const preview = await tools.call('read_project_image', { assetId }, signal);
    expect(preview.content).toMatchObject([{ type: 'image', mimeType: 'image/png' }]);

    const workEntryId = randomUUID();
    saveGeneratedImage.mockClear();
    const bound = await tools.call(
      'save_generated_image',
      { workEntryId, name: '银色怀表主图', source: { imageId } },
      signal,
    );
    expect(bound.isError).not.toBe(true);
    expect(saveGeneratedImage).toHaveBeenCalledExactlyOnceWith(
      projectId,
      { bytes: Buffer.from('master'), extension: 'png' },
      { name: '银色怀表主图', storyId: undefined, workEntryId },
      expect.any(AbortSignal),
    );
  } finally {
    await tools.close();
    await close();
  }
});
