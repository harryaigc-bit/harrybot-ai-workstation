import { expect, it, vi, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { CredentialReference } from '@hairuibo/database';
const env = vi.hoisted(() => ({ root: '', encrypted: true, decrypt: vi.fn() }));
vi.mock('electron', () => ({
  app: { getPath: () => env.root },
  safeStorage: { isEncryptionAvailable: () => env.encrypted, decryptString: env.decrypt },
}));
import { readPromptCredential } from './prompt-credential-reader';

const base = resolve('../../.tmp/m09/credential-reader-tests');
afterEach(() => {
  if (env.root.startsWith(base + sep)) rmSync(env.root, { recursive: true, force: true });
  env.encrypted = true;
  env.decrypt.mockReset();
});
function reference(): CredentialReference {
  mkdirSync(base, { recursive: true });
  env.root = mkdtempSync(join(base, 'case-'));
  const id = randomUUID();
  mkdirSync(join(env.root, 'credentials'));
  writeFileSync(
    join(env.root, 'credentials', `${id}.bin`),
    Buffer.from('test-only-encrypted-payload'),
  );
  return {
    id: randomUUID(),
    providerId: randomUUID(),
    credentialType: 'API_KEY',
    credentialRef: `hairuibo-safe-storage:${id}`,
    status: 'VERIFIED',
    createdAt: '2026-10-09T00:00:00Z',
    updatedAt: '2026-10-09T00:00:00Z',
    deletedAt: null,
  };
}
it('reads only a verified encrypted handle and never derives a secret from ordinary profile fields', async () => {
  const ref = reference();
  env.decrypt.mockReturnValue('test-only-secret');
  expect(await readPromptCredential(ref)).toBe('test-only-secret');
  expect(env.decrypt).toHaveBeenCalledWith(Buffer.from('test-only-encrypted-payload'));
  expect(await readPromptCredential(null)).toBeNull();
});
it('reads a saved key that has not been tested yet (a test is not a precondition for using a key)', async () => {
  env.decrypt.mockReturnValue('test-only-secret');
  expect(await readPromptCredential({ ...reference(), status: 'PENDING' })).toBe(
    'test-only-secret',
  );
});
it('rejects unavailable encryption, unsafe handles, a rejected key and injected header text', async () => {
  const ref = reference();
  for (const status of ['INVALID', 'EXPIRED'] as const) {
    await expect(readPromptCredential({ ...ref, status })).rejects.toMatchObject({
      code: 'HAIRUIBO_PRM_E_0012',
    });
  }
  await expect(
    readPromptCredential({ ...ref, credentialRef: 'ordinary-plaintext-profile-secret' }),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0012' });
  await expect(
    readPromptCredential({ ...ref, credentialRef: 'hairuibo-safe-storage:../../escape' }),
  ).rejects.toThrow();
  env.encrypted = false;
  await expect(readPromptCredential(ref)).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0012' });
  env.encrypted = true;
  env.decrypt.mockReturnValue('secret\r\nInjected: header');
  await expect(readPromptCredential(ref)).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0012' });
});
