import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const state = vi.hoisted(() => ({ root: '', reads: [] as unknown[], closes: 0 }));
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return { ...fs, readFileSync: (...args: Parameters<typeof fs.readFileSync>) => { state.reads.push(args[0]); return fs.readFileSync(...args); }, closeSync: (fd: number) => { state.closes++; return fs.closeSync(fd); } };
});
vi.mock('electron', () => ({ app: { getPath: () => state.root }, safeStorage: { isEncryptionAvailable: () => true, decryptString: (b: Buffer) => b.toString() } }));
import { createCredentialVault } from './credential-vault';
import { readPromptCredential } from '../ipc/prompt-credential-reader';
afterEach(() => { if (state.root) rmSync(state.root, { recursive: true, force: true }); state.reads = []; state.closes = 0; });
it.each(['vault', 'prompt'])('reads %s credentials from an opened descriptor and closes it', async (kind) => {
  state.root = mkdtempSync(join(tmpdir(), 'credential-fd-'));
  const vault = createCredentialVault({ userDataPath: () => state.root, safeStorage: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() } });
  const handle = vault.store('test-secret');
  const result = kind === 'vault' ? vault.read(handle) : await readPromptCredential({ status: 'VERIFIED', deletedAt: null, credentialType: 'API_KEY', credentialRef: handle } as never);
  expect(result).toBe('test-secret');
  expect(state.reads.filter((value) => typeof value === 'string')).toEqual([]);
  expect(state.closes).toBe(1);
});
