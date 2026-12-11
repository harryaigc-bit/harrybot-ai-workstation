import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { IPC_CHANNELS, TELA_CHANNELS, TELA_WRITE_CHANNELS } from '@hairuibo/ipc-contracts';
import { compareWithContract, domainOf } from '../../ipc-contract-test-support';
import type { ColabCliService } from '../colab/colab-cli-service';
import { configureLegacyIpcGuard } from '../ipc/legacy-ipc-boundary';
import { notifyProjectClosed, notifyProjectOpened } from '../ipc/project-close-hooks';
import { registerTelaHandlers } from './tela-handlers';

type Listener = (event: unknown, input: unknown) => Promise<unknown>;
const mock = vi.hoisted(() => ({
  registered: [] as string[],
  active: new Map<string, Listener>(),
  enqueue: vi.fn(() => ({ jobId: 'job-1', status: 'QUEUED' })),
  delete: vi.fn(() => ({ deleted: true, jobId: 'job-1' })),
  pauseProject: vi.fn(),
  resume: vi.fn(),
  dispose: vi.fn(),
}));

vi.mock('electron', () => ({
  app: { once: vi.fn(), removeListener: vi.fn(), getPath: () => '/profiles/test' },
  ipcMain: {
    handle: (channel: string, handler: Listener) => {
      mock.registered.push(channel);
      mock.active.set(channel, handler);
    },
    removeHandler: (channel: string) => mock.active.delete(channel),
  },
}));

vi.mock('./tela-runtime-manager', () => ({
  TelaRuntimeManager: class {
    ready(): Promise<void> {
      return Promise.resolve();
    }
    state() {
      return { config: { localBinaryPath: '' }, stage: 'IDLE' };
    }
    dispose() {
      mock.dispose();
    }
  },
}));
vi.mock('./tela-video-runner', () => ({
  TelaVideoRunner: class {
    enqueue = mock.enqueue;
    delete = mock.delete;
    pauseProject = mock.pauseProject;
    resume = mock.resume;
    dispose() {
      mock.dispose();
    }
  },
}));

describe('Tela IPC contract and guards', () => {
  it('registers each declared handler once, enforces the project boundary and removes handlers on close', async () => {
    const frame = {};
    const sender = { mainFrame: frame, send: vi.fn() };
    const window = Object.assign(new EventEmitter(), {
      webContents: sender,
      isDestroyed: () => false,
    });
    let readOnly = true;
    configureLegacyIpcGuard({
      isTrustedSender: (candidate) => candidate === sender,
      getActiveProjectId: () => 'test-project',
      isActiveProjectReadOnly: () => readOnly,
      isWriteChannel: (channel) => TELA_WRITE_CHANNELS.includes(channel),
    });
    const dispose = registerTelaHandlers(window as unknown as BrowserWindow, {} as ColabCliService);
    try {
      const coverage = compareWithContract(
        Object.values(IPC_CHANNELS).filter((channel) => domainOf(channel) === 'tela'),
        mock.registered,
      );
      expect(coverage.missing).toEqual([]);
      expect(coverage.undeclared).toEqual([]);
      expect(coverage.duplicates).toEqual([]);
      const request = {
        projectId: 'test-project',
        label: '测试镜头',
        prompt: 'Clouds drifting over a mountain.',
        mode: 't2v',
        durationSeconds: 3,
      };
      const event = { sender, senderFrame: frame };
      const enqueue = mock.active.get(TELA_CHANNELS.ENQUEUE_JOB)!;
      await expect(enqueue(event, request)).rejects.toThrow('只读');
      await expect(enqueue(event, { ...request, projectId: 'other-project' })).rejects.toThrow(
        '不一致',
      );
      await expect(enqueue({ sender, senderFrame: {} }, request)).rejects.toThrow('来源无效');
      expect(mock.enqueue).not.toHaveBeenCalled();
      readOnly = false;
      await expect(
        enqueue(event, { ...request, audioPolicy: 'C:/file.wav' }),
      ).resolves.toMatchObject({ ok: false });
      await expect(enqueue(event, request)).resolves.toEqual({
        ok: true,
        value: { jobId: 'job-1', status: 'QUEUED' },
      });
      expect(mock.enqueue).toHaveBeenCalledTimes(1);
      const del = mock.active.get(TELA_CHANNELS.DELETE_JOB)!;
      readOnly = true;
      await expect(del(event, { projectId: 'test-project', jobId: 'job-1' })).rejects.toThrow(
        '只读',
      );
      readOnly = false;
      await expect(del(event, { projectId: 'test-project', jobId: 'job-1' })).resolves.toEqual({
        ok: true,
        value: { deleted: true, jobId: 'job-1' },
      });
      expect(mock.delete).toHaveBeenCalledWith({ projectId: 'test-project', jobId: 'job-1' });
      notifyProjectOpened('test-project');
      await vi.waitFor(() => expect(mock.resume).toHaveBeenCalledWith('test-project'));
      notifyProjectClosed();
      expect(mock.pauseProject).toHaveBeenCalledOnce();
      window.emit('closed');
      expect(mock.active.size).toBe(0);
      expect(mock.dispose).toHaveBeenCalledTimes(2);
    } finally {
      dispose();
      configureLegacyIpcGuard(null);
    }
  });
});
