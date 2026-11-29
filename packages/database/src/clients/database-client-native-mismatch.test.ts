import { describe, expect, it, vi } from 'vitest';
import { DB_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';

const ABI_ERROR =
  'The module was compiled against a different Node.js version using NODE_MODULE_VERSION 137. This version of Node.js requires NODE_MODULE_VERSION 130.';

vi.mock('better-sqlite3', () => ({
  default: class {
    constructor() {
      throw new Error(ABI_ERROR);
    }
  },
}));

const { DatabaseClient, isNativeModuleMismatch } = await import('./database-client');
const { DATABASE_SCOPES } = await import('../contexts/database-scope');

describe('a native addon of the wrong runtime is not reported as a broken database', () => {
  it('connect() fails with NATIVE_MODULE_UNAVAILABLE, not CONNECTION_FAILED, and keeps the real text', () => {
    const client = new DatabaseClient({
      scope: DATABASE_SCOPES.GLOBAL,
      directoryPath: process.cwd(),
      readonly: true,
    });
    let thrown: unknown;
    try {
      client.connect();
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(HairuiboError);
    expect((thrown as HairuiboError).code).toBe(DB_ERROR_CODES.NATIVE_MODULE_UNAVAILABLE);
    expect((thrown as HairuiboError).message).toContain('NODE_MODULE_VERSION 137');
  });

  it('recognises the usual refusals of a wrong-ABI addon and nothing else', () => {
    expect(isNativeModuleMismatch(ABI_ERROR)).toBe(true);
    expect(isNativeModuleMismatch('Module did not self-register')).toBe(true);
    expect(isNativeModuleMismatch('SQLITE_CANTOPEN: unable to open database file')).toBe(false);
    expect(isNativeModuleMismatch('database disk image is malformed')).toBe(false);
  });
});
