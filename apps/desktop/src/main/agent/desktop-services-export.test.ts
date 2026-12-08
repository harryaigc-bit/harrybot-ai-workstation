import { beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, statSync, truncateSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const mocked = vi.hoisted(() => ({ size: undefined as number | undefined, read: vi.fn() }));
vi.mock('electron', () => ({ app: { isPackaged: true, getAppPath: () => process.cwd() }, BrowserWindow: { getAllWindows: () => [] }, nativeImage: {}, net: {}, powerSaveBlocker: {} }));
vi.mock('../ipc/project-session-access', () => ({ getActiveProjectRef: () => ({ projectId: '11111111-1111-4111-8111-111111111111', projectRoot: '.', sessionId: 'session' }), getSharedProjectSession: () => ({ getDb: () => ({}) }) }));
vi.mock('@hairuibo/asset-core', async (original) => ({ ...await original<typeof import('@hairuibo/asset-core')>(), AssetService: class { get() { return { type: 'AUDIO', currentVersionId: 'version', sizeBytes: mocked.size }; } }, AssetVersionContentService: class { readExactVersion = mocked.read; } }));
import { createDesktopAgentServices } from './desktop-services';
beforeEach(() => { mocked.read.mockReset().mockRejectedValue(new Error('READ_REACHED')); });
it('refuses an actual 40 MiB backing file when the asset has no size metadata', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'voice-export-'));
  try {
    const file = join(dir, 'sample.wav');
    writeFileSync(file, 'RIFF');
    truncateSync(file, 40 * 1024 * 1024);
    expect(statSync(file).size).toBe(41_943_040);
    mocked.size = undefined;
    mocked.read.mockImplementation(() => readFileSync(file));
    await expect(createDesktopAgentServices({} as never).exportVoiceSample({ projectId: '11111111-1111-4111-8111-111111111111', assetId: '22222222-2222-4222-8222-222222222222' }, new AbortController().signal)).rejects.toMatchObject({ code: 'AUDIO_ASSET_TOO_LARGE' });
    expect(mocked.read).not.toHaveBeenCalled();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
it.each([undefined, 40 * 1024 * 1024, NaN, -1])('rejects unsafe audio size %s before reading', async (size) => {
  mocked.size = size;
  await expect(createDesktopAgentServices({} as never).exportVoiceSample({ projectId: '11111111-1111-4111-8111-111111111111', assetId: '22222222-2222-4222-8222-222222222222' }, new AbortController().signal)).rejects.toMatchObject({ code: 'AUDIO_ASSET_TOO_LARGE' });
  expect(mocked.read).not.toHaveBeenCalled();
});
it('allows the 32MB boundary through to the reader', async () => {
  mocked.size = 32 * 1024 * 1024;
  await expect(createDesktopAgentServices({} as never).exportVoiceSample({ projectId: '11111111-1111-4111-8111-111111111111', assetId: '22222222-2222-4222-8222-222222222222' }, new AbortController().signal)).rejects.toThrow('READ_REACHED');
  expect(mocked.read).toHaveBeenCalledOnce();
});
