import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app, ipcMain } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { afterEach, expect, it, vi } from 'vitest';
import { APP_UPDATE_CHANNELS } from '../shared/app-update';
import { registerAppUpdates } from './app-update';

vi.mock('electron', () => ({
  app: {
    getVersion: () => '0.1.122',
    getPath: vi.fn(),
    get runningUnderARM64Translation() {
      return false;
    },
    isPackaged: true,
    on: vi.fn(),
  },
  BrowserWindow: { fromWebContents: (sender: unknown) => ({ isDestroyed: () => false, webContents: sender }) },
  ipcMain: { handle: vi.fn() },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it.each([
  { arch: 'x64', translated: true, available: ['x64', 'arm64'], expected: 'arm64' },
  { arch: 'arm64', translated: false, available: ['x64', 'arm64'], expected: 'arm64' },
  { arch: 'x64', translated: false, available: ['arm64', 'x64'], expected: 'x64' },
  { arch: 'x64', translated: true, available: ['x64'], expected: null },
])(
  'checks the macOS installer for $arch with translation $translated and assets $available',
  async ({ arch, translated, available, expected }) => {
    vi.mocked(app.getPath).mockReturnValue(join(tmpdir(), randomUUID()));
    vi.spyOn(app, 'runningUnderARM64Translation', 'get').mockReturnValue(translated);
    vi.stubGlobal(
      'process',
      Object.create(process, {
        platform: { value: 'darwin' },
        arch: { value: arch },
      }),
    );
    try {
      registerAppUpdates();
    } finally {
      vi.unstubAllGlobals();
    }

    const request = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json([
        {
          tag_name: 'v0.1.123',
          draft: false,
          prerelease: false,
          assets: available.map((assetArch, index) => ({
            name: `Harrybot-AI-Workstation-0.1.123-${assetArch}.dmg`,
            id: index + 1,
            state: 'uploaded',
            size: 123,
            digest: 'sha256:' + 'a'.repeat(64),
          })),
        },
      ]),
    );
    vi.stubGlobal('fetch', request);

    const registration = vi
      .mocked(ipcMain.handle)
      .mock.calls.find(([channel]) => channel === APP_UPDATE_CHANNELS.check);
    expect(registration).toBeDefined();
    const mainFrame = {};
    const result = await registration?.[1]({
      sender: { mainFrame },
      senderFrame: mainFrame,
    } as IpcMainInvokeEvent);

    expect(request).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      phase: expected ? 'available' : 'current',
      releaseUrl: expected
        ? `https://github.com/harryaigc-bit/harrybot-ai-workstation/releases/download/v0.1.123/Harrybot-AI-Workstation-0.1.123-${expected}.dmg`
        : null,
    });
  },
);
