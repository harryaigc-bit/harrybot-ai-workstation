import { beforeEach, expect, it, vi } from 'vitest';
const fs = vi.hoisted(() => ({ lstat: vi.fn(), rm: vi.fn() }));
vi.mock('node:fs/promises', () => ({ ...fs, readdir: async () => ['h3-knowledge-ABC123'] }));
import { sweepDirectorCoreTemp } from './director-core-temp';
const original = { isDirectory: () => true, isSymbolicLink: () => false, dev: 1, ino: 2, birthtimeMs: 1, mtimeMs: 2, ctimeMs: 3, size: 0 };
beforeEach(() => { fs.lstat.mockReset(); fs.rm.mockReset().mockResolvedValue(undefined); });
it.each(['ino', 'dev', 'mtimeMs', 'ctimeMs', 'birthtimeMs', 'size'])('preserves a directory whose %s changed before removal', async (field) => {
  fs.lstat.mockResolvedValueOnce(original).mockResolvedValueOnce({ ...original, [field]: 99 });
  expect(await sweepDirectorCoreTemp({ directory: 'root', now: 1000, maxAgeMs: 1, processStartedAt: 1000 })).toEqual({ kept: 1, removed: 0 });
  expect(fs.rm).not.toHaveBeenCalled();
});
it('removes an unchanged stale directory after two stats', async () => {
  fs.lstat.mockResolvedValue(original);
  expect(await sweepDirectorCoreTemp({ directory: 'root', now: 1000, maxAgeMs: 1, processStartedAt: 1000 })).toEqual({ kept: 0, removed: 1 });
  expect(fs.lstat).toHaveBeenCalledTimes(2); expect(fs.rm).toHaveBeenCalledOnce();
});
