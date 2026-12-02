import { expect, it, vi } from 'vitest';
import { OLLAMA_IMAGE_CHANNEL } from '../../shared/codex';
import { registerOllamaAssistant } from './ollama-runtime';

const ipc = vi.hoisted(() => ({ handle: vi.fn(), removeHandler: vi.fn() }));
const imageId = '11111111-1111-4111-8111-111111111111';

vi.mock('electron', () => ({
  app: { getPath: () => '.' },
  BrowserWindow: {
    fromWebContents: (sender: unknown) => ({ isDestroyed: () => false, webContents: sender }),
  },
  ipcMain: ipc,
}));

vi.mock('./ollama-session', () => ({
  OllamaSession: class {
    disconnect = vi.fn();

    snapshot() {
      return { projectId: 'general-character-library', messages: [{ imageId }] };
    }
  },
}));

it('returns a safe IPC error when reading an Ollama conversation image fails', async () => {
  const read = vi.fn().mockRejectedValue(new Error('internal storage details'));
  const dispose = registerOllamaAssistant(async () => null, {
    readProjectImage: read,
    saveGeneratedImage: vi.fn(),
    saveLocalCharacterSheet: vi.fn(),
  });
  try {
    const handler = ipc.handle.mock.calls.find(([channel]) => channel === OLLAMA_IMAGE_CHANNEL)?.[1];
    expect(handler).toBeTypeOf('function');
    const mainFrame = {};
    await expect(handler({ sender: { mainFrame }, senderFrame: mainFrame }, { id: imageId }))
      .rejects.toThrow(/^AGENT_OPERATION_FAILED：操作未完成；请在应用内检查项目与接口配置。$/);
    expect(read).toHaveBeenCalledWith('general-character-library', imageId, expect.any(AbortSignal));
  } finally {
    dispose();
  }
});
