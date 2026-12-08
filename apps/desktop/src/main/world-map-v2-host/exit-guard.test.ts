import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { WorldMapV2ExitGuard } from './exit-guard';

afterEach(() => vi.restoreAllMocks());
it('report-02: repeats the visible confirmation within 30 seconds and permits closing afterward', () => {
  const app = Object.assign(new EventEmitter(), { quit: vi.fn() });
  const contents = Object.assign(new EventEmitter(), { id: 1 });
  const window = Object.assign(new EventEmitter(), {
    webContents: contents, isDestroyed: () => false, close: vi.fn(),
  });
  const prompts: string[] = [];
  const guard = new WorldMapV2ExitGuard(app, (_contents, reason) => prompts.push(reason));
  guard.attach(window as never);
  guard.setDirty(1, true);
  const now = vi.spyOn(Date, 'now').mockReturnValue(0);
  window.emit('close', { preventDefault: vi.fn() });
  now.mockReturnValue(1000);
  window.emit('close', { preventDefault: vi.fn() });
  expect(prompts).toEqual(['WINDOW_CLOSE', 'WINDOW_CLOSE']);
  now.mockReturnValue(31_001);
  window.emit('close', { preventDefault: vi.fn() });
  expect(prompts).toHaveLength(3);
  expect(guard.decide(1, true)).toBe(true);
  expect(window.close).toHaveBeenCalledOnce();
});
