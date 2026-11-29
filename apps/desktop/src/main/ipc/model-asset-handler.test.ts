/**
 * F01 Head Preview — read-model handler tests.
 *
 * Verifies that the handler only reads Assets of the current project session and never
 * trusts renderer-supplied paths.
 */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectSessionService } from '@hairuibo/project-core';

const handlerMap = new Map<string, (...args: unknown[]) => unknown>();
const assetGet = vi.fn();

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      handlerMap.set(channel, handler);
    },
  },
}));

vi.mock('@hairuibo/asset-core', () => ({
  AssetService: vi.fn().mockImplementation(() => ({ get: assetGet })),
}));

const ASSET_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

function gltf(): string {
  return JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [] }], scene: 0 });
}

interface FakeContext {
  projectId: string;
  projectRoot: string;
  sessionId: string;
}

function fakeSession(initial: FakeContext | null): {
  session: ProjectSessionService;
  setContext: (next: FakeContext | null) => void;
} {
  let context = initial;
  const session = {
    getCurrentContext: vi.fn(() => context),
    getDb: vi.fn(() => ({})),
  } as unknown as ProjectSessionService;
  return {
    session,
    setContext: (next) => {
      context = next;
    },
  };
}

function activeAsset(storagePath: string): Record<string, unknown> {
  return { storagePath, lifecycleState: 'ACTIVE', deletedAt: null };
}

describe('readModelAsset', () => {
  let root: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    assetGet.mockReset();
    handlerMap.clear();
    root = await mkdtemp(join(tmpdir(), 'hairuibo-f01-handler-'));
    await mkdir(join(root, 'assets'));
    await writeFile(join(root, 'assets', 'head.gltf'), gltf());
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('loads an active asset of the current project by ID', async () => {
    const { readModelAsset } = await import('./model-asset-handler');
    const { session } = fakeSession({ projectId: 'p1', projectRoot: root, sessionId: 's1' });
    assetGet.mockReturnValue(activeAsset(join('assets', 'head.gltf')));
    const result = await readModelAsset(session, { assetId: ASSET_ID });
    expect(result.status).toBe('loaded');
    expect(assetGet).toHaveBeenCalledWith('p1', ASSET_ID);
  });

  it.each([
    undefined,
    null,
    {},
    { assetId: 42 },
    { assetId: 'not-a-uuid' },
    { assetId: join('assets', 'head.gltf') },
  ])('rejects malformed request %j without touching the database', async (request) => {
    const { readModelAsset } = await import('./model-asset-handler');
    const { session } = fakeSession({ projectId: 'p1', projectRoot: root, sessionId: 's1' });
    expect((await readModelAsset(session, request)).status).toBe('missing-asset');
    expect(assetGet).not.toHaveBeenCalled();
  });

  it('reports missing-asset when no project is open', async () => {
    const { readModelAsset } = await import('./model-asset-handler');
    const { session } = fakeSession(null);
    expect((await readModelAsset(session, { assetId: ASSET_ID })).status).toBe('missing-asset');
    expect(assetGet).not.toHaveBeenCalled();
  });

  it('reports missing-asset for assets outside the current project', async () => {
    const { readModelAsset } = await import('./model-asset-handler');
    const { session } = fakeSession({ projectId: 'p1', projectRoot: root, sessionId: 's1' });
    assetGet.mockImplementation(() => {
      throw new Error(`Asset not found in project p1 at ${root}`);
    });
    const result = await readModelAsset(session, { assetId: ASSET_ID });
    expect(result).toEqual({ status: 'missing-asset' });
  });

  it.each([
    { lifecycleState: 'RECYCLED', deletedAt: null },
    { lifecycleState: 'ACTIVE', deletedAt: '2026-09-01T00:00:00.000Z' },
  ])('reports missing-asset for inactive asset %j', async (state) => {
    const { readModelAsset } = await import('./model-asset-handler');
    const { session } = fakeSession({ projectId: 'p1', projectRoot: root, sessionId: 's1' });
    assetGet.mockReturnValue({ storagePath: join('assets', 'head.gltf'), ...state });
    expect((await readModelAsset(session, { assetId: ASSET_ID })).status).toBe('missing-asset');
  });

  it('drops a result when the project session changes during the read', async () => {
    const { readModelAsset } = await import('./model-asset-handler');
    const { session, setContext } = fakeSession({
      projectId: 'p1',
      projectRoot: root,
      sessionId: 's1',
    });
    assetGet.mockImplementation(() => {
      setContext({ projectId: 'p2', projectRoot: root, sessionId: 's2' });
      return activeAsset(join('assets', 'head.gltf'));
    });
    expect((await readModelAsset(session, { assetId: ASSET_ID })).status).toBe('missing-asset');
  });

  it('registers the read-model channel against the provided session', async () => {
    const { registerModelAssetHandler } = await import('./model-asset-handler');
    const { session } = fakeSession({ projectId: 'p1', projectRoot: root, sessionId: 's1' });
    assetGet.mockReturnValue(activeAsset(join('assets', 'head.gltf')));
    registerModelAssetHandler(session);
    const handler = handlerMap.get('hairuibo:asset:read-model');
    expect(handler).toBeDefined();
    const result = (await handler!({}, { assetId: ASSET_ID })) as { status: string };
    expect(result.status).toBe('loaded');
    expect(session.getCurrentContext).toHaveBeenCalled();
  });
});
