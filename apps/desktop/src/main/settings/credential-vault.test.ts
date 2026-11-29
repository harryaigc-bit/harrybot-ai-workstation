import { describe, expect, it } from 'vitest';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { AI_ERROR_CODES } from '@hairuibo/error-codes';
import { createCredentialVault, type SafeStorageLike } from './credential-vault';

const BASE = resolve('../../.tmp/pre-m14-complete/vault-unit', `run-${Date.now().toString(36)}`);
mkdirSync(BASE, { recursive: true });

const scramble = (b: number): number => b ^ 0x5a;
function safeStorage(available = true): SafeStorageLike & { available: boolean } {
  const state = {
    available,
    isEncryptionAvailable: () => state.available,
    encryptString: (text: string) => Buffer.from(Buffer.from(text).map(scramble)),
    decryptString: (buffer: Buffer) => Buffer.from(Buffer.from(buffer).map(scramble)).toString(),
  };
  return state;
}

describe('credential vault (G-03)', () => {
  let count = 0;
  const make = (available = true) => {
    const userData = join(BASE, `u${count++}`);
    mkdirSync(userData, { recursive: true });
    const storage = safeStorage(available);
    return {
      userData,
      storage,
      vault: createCredentialVault({ safeStorage: storage, userDataPath: () => userData }),
    };
  };

  it('stores an encrypted file named by the handle and reads it back', () => {
    const { userData, vault } = make();
    const handle = vault.store('sk-abc-123');
    expect(handle).toMatch(/^hairuibo-safe-storage:[0-9a-f-]{36}$/);
    const files = readdirSync(join(userData, 'credentials'));
    expect(files).toEqual([`${handle.split(':')[1]}.bin`]);
    expect(
      readFileSync(join(userData, 'credentials', files[0]!)).includes(Buffer.from('sk-abc-123')),
    ).toBe(false);
    expect(vault.read(handle)).toBe('sk-abc-123');
    vault.remove(handle);
    expect(readdirSync(join(userData, 'credentials'))).toEqual([]);
    expect(vault.read(handle)).toBeNull();
    vault.remove(handle); // idempotent
  });

  it('refuses to store without OS protection (no plaintext fallback)', () => {
    const { userData, vault } = make(false);
    expect(() => vault.store('sk-abc')).toThrow(
      expect.objectContaining({ code: AI_ERROR_CODES.AI_CREDENTIAL_STORAGE_UNAVAILABLE }),
    );
    expect(existsSync(join(userData, 'credentials'))).toBe(false);
  });

  it('never reads or removes through an unsafe handle', () => {
    const { userData, vault } = make();
    mkdirSync(join(userData, 'credentials'), { recursive: true });
    const outside = join(userData, 'outside.txt');
    writeFileSync(outside, 'x');
    for (const handle of [
      'sk-plain',
      'hairuibo-safe-storage:../outside',
      'hairuibo-safe-storage:..\\outside',
      'hairuibo-safe-storage:not-a-uuid',
      '',
    ]) {
      expect(vault.read(handle)).toBeNull();
      vault.remove(handle);
    }
    expect(existsSync(outside)).toBe(true);
  });

  it('refuses an oversized file and a symbolic link', () => {
    const { userData, vault } = make();
    const folder = join(userData, 'credentials');
    mkdirSync(folder, { recursive: true });
    const big = '11111111-1111-4111-8111-111111111111';
    writeFileSync(join(folder, `${big}.bin`), Buffer.alloc(20_000, 1));
    expect(vault.read(`hairuibo-safe-storage:${big}`)).toBeNull();
    const target = join(userData, 'target.bin');
    writeFileSync(target, Buffer.from('secret'));
    const link = '22222222-2222-4222-8222-222222222222';
    try {
      symlinkSync(target, join(folder, `${link}.bin`));
    } catch {
      return; // no symlink privilege on this machine: the size guard above already ran
    }
    expect(vault.read(`hairuibo-safe-storage:${link}`)).toBeNull();
    vault.remove(`hairuibo-safe-storage:${link}`);
    expect(existsSync(target)).toBe(true);
  });

  it('reports unavailable storage as unreadable', () => {
    const { storage, vault } = make();
    const handle = vault.store('sk-abc');
    storage.available = false;
    expect(vault.isAvailable()).toBe(false);
    expect(vault.read(handle)).toBeNull();
  });
});
