/**
 * OS-backed credential vault — Pre-M14 G-03.
 *
 * Writes the exact artifact the Prompt credential reader consumes: an Electron
 * `safeStorage`-encrypted file `<userData>/credentials/<uuid>.bin`, referenced from
 * t_credential_reference as `hairuibo-safe-storage:<uuid>`.
 *
 * - No plaintext fallback: when `safeStorage` is unavailable `store` refuses.
 * - The secret never appears in a path, a log or an error.
 * - Files are written atomically (temporary file, then rename).
 * - Every handle is validated (prefix, UUID) and every file is checked (regular file, no
 *   symbolic link, small, inside the credentials folder) before it is read or removed.
 */

import { randomUUID } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { HairuiboError, AI_ERROR_CODES } from '@hairuibo/error-codes';
import { credentialHandleFor, type CredentialVault } from '@hairuibo/database';

const PREFIX = 'hairuibo-safe-storage:';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_FILE_BYTES = 16_384;

/** The part of Electron's safeStorage the vault needs (injectable for tests). */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export function createCredentialVault(options: {
  safeStorage: SafeStorageLike;
  userDataPath: () => string;
}): CredentialVault {
  const root = (): string => resolve(options.userDataPath(), 'credentials');

  const idOf = (handle: string): string | null => {
    if (typeof handle !== 'string' || !handle.startsWith(PREFIX)) return null;
    const id = handle.slice(PREFIX.length);
    return UUID.test(id) ? id : null;
  };

  /** The credential file for a handle, or null when it is missing or unsafe. */
  const safeFile = (handle: string): string | null => {
    const id = idOf(handle);
    if (id === null) return null;
    const folder = root();
    const file = join(folder, `${id}.bin`);
    try {
      const info = lstatSync(file);
      if (info.isSymbolicLink() || !info.isFile() || info.size > MAX_FILE_BYTES) return null;
      return realpathSync(file).startsWith(realpathSync(folder) + sep) ? file : null;
    } catch {
      return null;
    }
  };

  const available = (): boolean => {
    try {
      return options.safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  };

  return {
    isAvailable: available,

    store(secret: string): string {
      if (!available()) {
        throw new HairuiboError(
          AI_ERROR_CODES.AI_CREDENTIAL_STORAGE_UNAVAILABLE,
          '系统安全存储不可用，无法保存 API Key',
        );
      }
      const id = randomUUID();
      const folder = root();
      mkdirSync(folder, { recursive: true });
      const file = join(folder, `${id}.bin`);
      const temporary = `${file}.tmp`;
      try {
        writeFileSync(temporary, options.safeStorage.encryptString(secret), { mode: 0o600 });
        renameSync(temporary, file);
      } catch {
        try {
          if (existsSync(temporary)) unlinkSync(temporary);
        } catch {
          /* best effort */
        }
        throw new HairuiboError(
          AI_ERROR_CODES.AI_CREDENTIAL_STORAGE_UNAVAILABLE,
          '保存 API Key 失败，请重试',
        );
      }
      return credentialHandleFor(id);
    },

    read(handle: string): string | null {
      const file = safeFile(handle);
      if (file === null || !available()) return null;
      try {
        const secret = options.safeStorage.decryptString(readFileSync(file));
        return secret.trim().length > 0 && !/[\r\n]/.test(secret) ? secret : null;
      } catch {
        return null;
      }
    },

    remove(handle: string): void {
      const file = safeFile(handle);
      if (file === null) return;
      try {
        unlinkSync(file);
      } catch {
        /* already gone */
      }
    },
  };
}
