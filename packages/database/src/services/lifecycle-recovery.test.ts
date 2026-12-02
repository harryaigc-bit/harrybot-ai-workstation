import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InstallRestoreService } from './install-restore-service';
import { PathMigrationService } from './path-migration-service';

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return { ...fs, existsSync: vi.fn(fs.existsSync), renameSync: vi.fn(fs.renameSync) };
});

let root: string;
let source: string;
let target: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'workstation-recovery-'));
  source = join(root, 'source');
  target = join(root, 'existing');
  for (const dir of [source, target]) mkdirSync(dir);
  writeFileSync(join(source, 'scene.txt'), 'new');
  writeFileSync(join(target, 'scene.txt'), 'original');
});
afterEach(() => {
  vi.mocked(renameSync).mockReset();
  vi.mocked(existsSync).mockReset();
  rmSync(root, { recursive: true, force: true });
});

it('restores the previous installation when publishing the staging directory fails', async () => {
  const fs = await vi.importActual<typeof import('node:fs')>('node:fs');
  vi.mocked(renameSync).mockImplementation((from, to) => {
    if (String(from).includes('.staging-') && !String(from).endsWith('.previous') && to === target)
      throw new Error('simulated install error');
    fs.renameSync(from, to);
  });
  await expect(
    new InstallRestoreService().install(source, target, { createBackup: false }),
  ).rejects.toThrow();
  expect(readFileSync(join(target, 'scene.txt'), 'utf8')).toBe('original');
  expect(readFileSync(join(source, 'scene.txt'), 'utf8')).toBe('new');
});

it('stops at an unavailable destination volume before copying anything', async () => {
  const fs = await vi.importActual<typeof import('node:fs')>('node:fs');
  const missing = join(root, 'missing-volume', 'copy');
  const seen = new Set<string>();
  vi.mocked(existsSync).mockImplementation((path) => {
    if (path === source) return fs.existsSync(source);
    if (seen.has(String(path))) throw new Error('repeated ancestor');
    seen.add(String(path));
    return false;
  });
  await expect(new PathMigrationService().migrate(source, missing)).rejects.toThrow('目标卷不存在或无法访问');
  expect(readFileSync(join(source, 'scene.txt'), 'utf8')).toBe('new');
});

it('preserves the source and existing destination when a migration overlaps or collides', async () => {
  const migration = new PathMigrationService();
  for (const destination of [source, join(source, 'nested'), target]) {
    await expect(migration.migrate(source, destination, { createBackup: false })).rejects.toThrow();
  }
  expect(readFileSync(join(source, 'scene.txt'), 'utf8')).toBe('new');
  expect(readFileSync(join(target, 'scene.txt'), 'utf8')).toBe('original');
});
