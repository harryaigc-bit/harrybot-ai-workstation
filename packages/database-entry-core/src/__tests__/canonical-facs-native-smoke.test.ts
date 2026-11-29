/** Production native on-disk seed/reopen smoke. Missing native bindings fail this gate. */
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { DatabaseClientFactory, DATABASE_SCOPES } from '@hairuibo/database';
import { initializeGlobalDatabase } from '../canonical-facs/global-database-initializer';
import { validateCanonicalFacsDatabase } from '../canonical-facs/canonical-facs-validator';
import { PRODUCTION_CANONICAL_FACS_PACKAGE } from '../canonical-facs/production-dataset';
import { FACSStandardService } from '../facs-standard-service';

it('production database persists all 31 AUs and stable UUIDs across a restart', async () => {
  const userDataPath = mkdtempSync(join(tmpdir(), 'facs-production-smoke-'));
  const first = new DatabaseClientFactory({ userDataPath });
  const second = new DatabaseClientFactory({ userDataPath });
  try {
    const db1 = (await first.createClient(DATABASE_SCOPES.GLOBAL)).getDb();
    expect(initializeGlobalDatabase(db1).canonicalFacs).toMatchObject({
      status: 'SEEDED',
      result: { action: 'INSTALLED' },
    });
    const before = new FACSStandardService(db1).findAllCanonical();
    expect(before).toHaveLength(31);
    await first.disposeAll();
    expect(
      [join(userDataPath, 'data', 'database.db'), join(userDataPath, 'database.db')].some(
        existsSync,
      ),
    ).toBe(true);
    const db2 = (await second.createClient(DATABASE_SCOPES.GLOBAL)).getDb();
    expect(initializeGlobalDatabase(db2)).toMatchObject({
      appliedMigrations: [],
      canonicalFacs: { status: 'SEEDED', result: { action: 'NOOP' } },
    });
    expect(new FACSStandardService(db2).findAllCanonical()).toEqual(before);
    expect(validateCanonicalFacsDatabase(db2, PRODUCTION_CANONICAL_FACS_PACKAGE)).toEqual({
      valid: true,
      issues: [],
    });
  } finally {
    await first.disposeAll();
    await second.disposeAll();
    rmSync(userDataPath, { recursive: true, force: true });
  }
});
