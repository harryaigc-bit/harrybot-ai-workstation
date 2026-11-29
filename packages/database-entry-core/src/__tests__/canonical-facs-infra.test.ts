/**
 * Canonical FACS production infrastructure (Phase A).
 *
 * Database seeding remains TEST_ONLY here. The official CF01 inventory is
 * separately verified without installing it into the database.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import type Database from 'better-sqlite3';
import { getMigrationsForScope, DATABASE_SCOPES } from '@hairuibo/database';
import { DATABASE_ENTRY_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { initSqlJsOnce, createTestDatabase } from '../test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '../test-helpers/sqlite-adapter';
import {
  buildTestOnlyCanonicalFacsPackage,
  testOnlyUnit,
  TEST_ONLY_FIXTURE_CODES,
} from '../test-helpers/canonical-facs-test-fixture';
import { initializeGlobalDatabase } from '../canonical-facs/global-database-initializer';
import {
  readCanonicalFacsStatus,
  seedCanonicalFacsPackage,
} from '../canonical-facs/canonical-facs-seed';
import {
  readInstalledCanonicalFacsVersion,
  validateCanonicalFacsDatabase,
  validateCanonicalFacsPackage,
} from '../canonical-facs/canonical-facs-validator';
import {
  CF01_CANONICAL_FACS_CONTROL_DATASET,
  PRODUCTION_CANONICAL_FACS_PACKAGE,
} from '../canonical-facs/production-dataset';
import { validateOfficialFACS2002Dataset } from '../canonical-facs/official-dataset-validator';
import { DatabaseEntryService } from '../database-entry-service';
import { ExpressionResolverService } from '../expression-resolver-service';
import { ExpressionService } from '../expression-service';
import { FACSStandardService } from '../facs-standard-service';

const TEST_ONLY = { allowTestOnly: true } as const;

let rawDb: BetterSqlite3Database;
let db: Database.Database;

function errorCode(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (error) {
    return error instanceof HairuiboError ? error.code : `NON_HAIRUIBO: ${String(error)}`;
  }
}

function errorContext(fn: () => unknown): Record<string, unknown> | undefined {
  try {
    fn();
  } catch (error) {
    if (error instanceof HairuiboError) {
      return error.context;
    }
  }
  return undefined;
}

function must<TValue>(value: TValue | null | undefined): TValue {
  if (value === null || value === undefined) {
    throw new Error('expected a value');
  }
  return value;
}

function builtInCodes(): string[] {
  return new FACSStandardService(db)
    .findAllCanonical()
    .map((u) => u.auNumber)
    .sort();
}

function tableExists(name: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name);
  return row !== undefined;
}

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  rawDb = createTestDatabase();
  db = rawDb as unknown as Database.Database;
});

afterEach(() => {
  rawDb.close();
});

describe('A/B/O: GLOBAL database production initialization', () => {
  it('A: applies every GLOBAL migration to a fresh database', () => {
    const result = initializeGlobalDatabase(db, { canonicalPackage: null });
    expect(result.appliedMigrations).toEqual(
      [...getMigrationsForScope(DATABASE_SCOPES.GLOBAL)].map((m) => m.id).sort(),
    );
  });

  it('B: a fresh database has t_facs_unit and t_schema_version', () => {
    initializeGlobalDatabase(db, { canonicalPackage: null });
    expect(tableExists('t_facs_unit')).toBe(true);
    expect(tableExists('t_schema_version')).toBe(true);
    expect(tableExists('t_facs_extension_set')).toBe(true);
  });

  it('verifies the local official inventory without installing or writing canonical rows', () => {
    expect(PRODUCTION_CANONICAL_FACS_PACKAGE.units).toHaveLength(31);
    expect(CF01_CANONICAL_FACS_CONTROL_DATASET).toMatchObject({
      status: 'VERIFIED',
      productionPackage: { classification: 'PRODUCTION' },
      databaseInstallPerformed: false,
      auditCounts: {
        verifiedActionUnits: 31,
        verifiedActionDescriptors: 9,
        officialActionUnitCombinationsRecorded: 1,
        headEyePositions: 14,
        headEyeMovementAndInteractionCodes: 11,
        scoringSupportCodes: 15,
        knowledgeOnlyAUBrowserEntries: 32,
        auxiliaryControlFamilies: 4,
        productionCustomControlDefinitions: 0,
      },
      assetBaseline: {
        assetName: '6.fbx',
        status: 'SEALED',
        purpose: 'CF01 Production FACS Base Head',
      },
    });
    expect(validateOfficialFACS2002Dataset(CF01_CANONICAL_FACS_CONTROL_DATASET)).toEqual({
      valid: true,
      issues: [],
    });
    const result = initializeGlobalDatabase(db, { canonicalPackage: null });
    expect(result.canonicalFacs).toEqual({ status: 'NO_VERIFIED_DATASET', installedVersion: null });
    expect(builtInCodes()).toEqual([]);
  });

  it('O: re-running initialization is idempotent', () => {
    initializeGlobalDatabase(db, { canonicalPackage: null });
    const second = initializeGlobalDatabase(db, { canonicalPackage: null });
    expect(second.appliedMigrations).toEqual([]);
    expect(second.canonicalFacs.status).toBe('NO_VERIFIED_DATASET');
  });

  it('production initialization refuses a TEST_ONLY package', () => {
    const result = initializeGlobalDatabase(db, {
      canonicalPackage: buildTestOnlyCanonicalFacsPackage(),
    });
    expect(result.canonicalFacs).toMatchObject({
      status: 'SEED_FAILED',
      code: DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_TEST_ONLY_REJECTED,
    });
    expect(builtInCodes()).toEqual([]);
  });

  it('the seed engine refuses TEST_ONLY unless explicitly allowed', () => {
    initializeGlobalDatabase(db, { canonicalPackage: null });
    expect(errorCode(() => seedCanonicalFacsPackage(db, buildTestOnlyCanonicalFacsPackage()))).toBe(
      DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_TEST_ONLY_REJECTED,
    );
  });
});

describe('C/D/E: seed, repeat, upgrade', () => {
  beforeEach(() => {
    initializeGlobalDatabase(db, { canonicalPackage: null });
  });

  it('C: first seed installs the fixture with provenance and version', () => {
    const result = seedCanonicalFacsPackage(db, buildTestOnlyCanonicalFacsPackage(), TEST_ONLY);
    expect(result).toEqual({
      action: 'INSTALLED',
      fromVersion: null,
      toVersion: 1,
      inserted: [...TEST_ONLY_FIXTURE_CODES],
      updated: [],
    });
    expect(builtInCodes()).toEqual([...TEST_ONLY_FIXTURE_CODES]);
    expect(validateCanonicalFacsDatabase(db, buildTestOnlyCanonicalFacsPackage()).valid).toBe(true);

    const status = readCanonicalFacsStatus(db);
    expect(status.installedVersion).toBe(1);
    expect(status.builtInCount).toBe(3);
    expect(status.provenance).toHaveLength(1);
    expect(status.provenance[0]).toMatchObject({
      classification: 'TEST_ONLY',
      datasetVersion: 1,
      provenance: { verificationStatus: 'UNVERIFIED', verifiedBy: null, verifiedAt: null },
    });

    for (const unit of new FACSStandardService(db).findAllCanonical()) {
      expect(unit.isBuiltIn).toBe(1);
      expect(unit.laterality).toBeNull();
    }
  });

  it('D: repeating the same version is a no-op with no duplicates', () => {
    const pkg = buildTestOnlyCanonicalFacsPackage();
    seedCanonicalFacsPackage(db, pkg, TEST_ONLY);
    const idsBefore = new FACSStandardService(db).findAllCanonical().map((u) => u.id);

    const again = seedCanonicalFacsPackage(db, pkg, TEST_ONLY);
    expect(again).toMatchObject({
      action: 'NOOP',
      fromVersion: 1,
      toVersion: 1,
      inserted: [],
      updated: [],
    });
    expect(new FACSStandardService(db).findAllCanonical().map((u) => u.id)).toEqual(idsBefore);
    const rows = db.prepare('SELECT COUNT(*) AS n FROM t_facs_unit').get() as { n: number };
    expect(rows.n).toBe(3);
  });

  it('E: a higher version upgrades in place, preserving row identity', () => {
    seedCanonicalFacsPackage(db, buildTestOnlyCanonicalFacsPackage(1), TEST_ONLY);
    const std = new FACSStandardService(db);
    const idBefore = must(std.findByAuNumber('AU901')).id;

    const v2 = buildTestOnlyCanonicalFacsPackage(2, [
      testOnlyUnit('AU901', 'TEST_ONLY renamed in v2'),
      testOnlyUnit('AU902'),
      testOnlyUnit('AU903'),
      testOnlyUnit('AU904'),
    ]);
    const result = seedCanonicalFacsPackage(db, v2, TEST_ONLY);
    expect(result).toMatchObject({
      action: 'UPGRADED',
      fromVersion: 1,
      toVersion: 2,
      inserted: ['AU904'],
      updated: ['AU901', 'AU902', 'AU903'],
    });
    const renamed = must(std.findByAuNumber('AU901'));
    expect(renamed.id).toBe(idBefore);
    expect(renamed.name).toBe('TEST_ONLY renamed in v2');
    expect(readInstalledCanonicalFacsVersion(db)).toBe(2);
    expect(validateCanonicalFacsDatabase(db, v2).valid).toBe(true);
  });

  it('refuses a downgrade and changes nothing', () => {
    seedCanonicalFacsPackage(db, buildTestOnlyCanonicalFacsPackage(2), TEST_ONLY);
    expect(
      errorCode(() =>
        seedCanonicalFacsPackage(db, buildTestOnlyCanonicalFacsPackage(1), TEST_ONLY),
      ),
    ).toBe(DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_DOWNGRADE_REFUSED);
    expect(readInstalledCanonicalFacsVersion(db)).toBe(2);
  });

  it('refuses an upgrade that would remove a canonical code, and rolls back', () => {
    seedCanonicalFacsPackage(db, buildTestOnlyCanonicalFacsPackage(1), TEST_ONLY);
    const v2 = buildTestOnlyCanonicalFacsPackage(2, [testOnlyUnit('AU902'), testOnlyUnit('AU903')]);
    expect(errorCode(() => seedCanonicalFacsPackage(db, v2, TEST_ONLY))).toBe(
      DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_REMOVAL_NOT_SUPPORTED,
    );
    expect(readInstalledCanonicalFacsVersion(db)).toBe(1);
    expect(builtInCodes()).toEqual([...TEST_ONLY_FIXTURE_CODES]);
  });

  it('same version with drifted database is reported, not silently accepted', () => {
    const pkg = buildTestOnlyCanonicalFacsPackage();
    seedCanonicalFacsPackage(db, pkg, TEST_ONLY);
    db.prepare("UPDATE t_facs_unit SET name = 'drifted' WHERE au_number = 'AU901'").run();
    expect(errorCode(() => seedCanonicalFacsPackage(db, pkg, TEST_ONLY))).toBe(
      DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_DATABASE_INVALID,
    );
  });
});

describe('F/G: conflicts with custom FACS rows fail and roll back', () => {
  beforeEach(() => {
    initializeGlobalDatabase(db, { canonicalPackage: null });
  });

  it('F: an active custom row with a canonical code fails the whole seed', () => {
    const std = new FACSStandardService(db);
    const custom = std.create({ auNumber: 'AU902', name: 'user custom' });

    const fn = (): unknown =>
      seedCanonicalFacsPackage(db, buildTestOnlyCanonicalFacsPackage(), TEST_ONLY);
    expect(errorCode(fn)).toBe(DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_SEED_CONFLICT);
    expect(errorContext(fn)).toEqual({
      conflicts: [{ auNumber: 'AU902', kind: 'ACTIVE_CUSTOM', existingId: custom.id }],
    });

    expect(builtInCodes()).toEqual([]);
    expect(readInstalledCanonicalFacsVersion(db)).toBeNull();
    const kept = must(std.findById(custom.id));
    expect(kept.name).toBe('user custom');
    expect(kept.isBuiltIn).toBe(0);
  });

  it('G: a soft-deleted custom row is neither revived nor overwritten', () => {
    const std = new FACSStandardService(db);
    const custom = std.create({ auNumber: 'AU903', name: 'deleted custom' });
    std.softDelete(custom.id);

    const fn = (): unknown =>
      seedCanonicalFacsPackage(db, buildTestOnlyCanonicalFacsPackage(), TEST_ONLY);
    expect(errorContext(fn)).toEqual({
      conflicts: [{ auNumber: 'AU903', kind: 'DELETED_CUSTOM', existingId: custom.id }],
    });

    const row = db
      .prepare('SELECT name, is_built_in, deleted_at FROM t_facs_unit WHERE id = ?')
      .get(custom.id) as { name: string; is_built_in: number; deleted_at: string | null };
    expect(row).toMatchObject({ name: 'deleted custom', is_built_in: 0 });
    expect(row.deleted_at).not.toBeNull();
    expect(builtInCodes()).toEqual([]);
    expect(readInstalledCanonicalFacsVersion(db)).toBeNull();
  });
});

describe('H/I/J/K: canonical write protection on the IPC service path', () => {
  let ipcService: DatabaseEntryService;

  beforeEach(() => {
    initializeGlobalDatabase(db, { canonicalPackage: null });
    seedCanonicalFacsPackage(db, buildTestOnlyCanonicalFacsPackage(), TEST_ONLY);
    ipcService = new DatabaseEntryService(db);
  });

  it('H: canonical rows cannot be updated', () => {
    const canonical = must(ipcService.getFACSUnitByAuNumber('AU901'));
    expect(errorCode(() => ipcService.updateFACSUnit(canonical.id, { name: 'tampered' }))).toBe(
      DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_READ_ONLY,
    );
    expect(ipcService.getFACSUnit(canonical.id).name).toBe(canonical.name);
  });

  it('I: canonical rows cannot be deleted', () => {
    const canonical = must(ipcService.getFACSUnitByAuNumber('AU901'));
    expect(errorCode(() => ipcService.softDeleteFACSUnit(canonical.id))).toBe(
      DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_READ_ONLY,
    );
    expect(builtInCodes()).toEqual([...TEST_ONLY_FIXTURE_CODES]);
  });

  it('J: a renderer-supplied isBuiltIn=1 cannot create or promote canonical rows', () => {
    const created = ipcService.createFACSUnit({
      auNumber: 'AU_USER_X',
      name: 'user',
      isBuiltIn: 1,
    });
    expect(created.isBuiltIn).toBe(0);
    expect(builtInCodes()).toEqual([...TEST_ONLY_FIXTURE_CODES]);

    expect(errorCode(() => ipcService.updateFACSUnit(created.id, { isBuiltIn: 1 }))).toBe(
      DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_READ_ONLY,
    );
    expect(ipcService.getFACSUnit(created.id).isBuiltIn).toBe(0);
    expect(validateCanonicalFacsDatabase(db, buildTestOnlyCanonicalFacsPackage()).valid).toBe(true);
  });

  it('K: custom CRUD is unaffected', () => {
    const custom = ipcService.createFACSUnit({ auNumber: 'AU_USER_K', name: 'custom' });
    expect(ipcService.updateFACSUnit(custom.id, { name: 'renamed' }).name).toBe('renamed');
    expect(ipcService.updateFACSUnit(custom.id, { isBuiltIn: 0 }).isBuiltIn).toBe(0);
    ipcService.softDeleteFACSUnit(custom.id);
    expect(ipcService.getFACSUnitByAuNumber('AU_USER_K')).toBeNull();
    expect(
      ipcService
        .listFACSUnits()
        .map((u) => u.auNumber)
        .sort(),
    ).toEqual([...TEST_ONLY_FIXTURE_CODES]);
  });
});

describe('L: ExpressionResolver canonical fallback', () => {
  it('resolves canonicalName from Canonical FACS when no extension set is attached', () => {
    initializeGlobalDatabase(db, { canonicalPackage: null });
    seedCanonicalFacsPackage(db, buildTestOnlyCanonicalFacsPackage(), TEST_ONLY);
    new FACSStandardService(db).create({ auNumber: 'AU_CUSTOM_L', name: 'custom only' });

    const expr = new ExpressionService(db).create({ name: 'fixture expression', mode: 'STATIC' }, [
      { expressionId: '', auNumber: 'AU901', intensity: 0.5 },
      { expressionId: '', auNumber: 'AU_CUSTOM_L', intensity: 0.2 },
      { expressionId: '', auNumber: 'AU999999', intensity: 0.1 },
    ]);
    const resolved = new ExpressionResolverService(db).resolve(expr.id);
    const byCode = new Map(resolved.auComposition.map((au) => [au.auNumber, au]));

    expect(byCode.get('AU901')).toMatchObject({
      canonicalName: testOnlyUnit('AU901').name,
      canonicalMuscleGroup: 'test-only',
      laterality: null,
    });
    expect(byCode.get('AU_CUSTOM_L')?.canonicalName).toBeNull();
    expect(byCode.get('AU999999')?.canonicalName).toBeNull();
  });
});

describe('N: invalid datasets are rejected and roll back', () => {
  beforeEach(() => {
    initializeGlobalDatabase(db, { canonicalPackage: null });
  });

  const base = buildTestOnlyCanonicalFacsPackage();
  const cases: [string, unknown][] = [
    ['zero-padded code', { ...base, units: [testOnlyUnit('AU01')] }],
    ['bare numeric code', { ...base, units: [testOnlyUnit('1')] }],
    ['duplicate code', { ...base, units: [testOnlyUnit('AU901'), testOnlyUnit('AU901')] }],
    ['empty name', { ...base, units: [{ ...testOnlyUnit('AU901'), name: ' ' }] }],
    [
      'non-null laterality',
      { ...base, units: [{ ...testOnlyUnit('AU901'), laterality: 'bilateral' }] },
    ],
    [
      'invalid facial region',
      { ...base, units: [{ ...testOnlyUnit('AU901'), facialRegion: 'ear' }] },
    ],
    ['empty units', { ...base, units: [] }],
    ['non-integer version', { ...base, datasetVersion: 1.5 }],
    ['provenance version mismatch', { ...base, datasetVersion: 2 }],
    [
      'fabricated verifier on UNVERIFIED',
      { ...base, provenance: { ...base.provenance, verifiedBy: 'someone' } },
    ],
    ['PRODUCTION without verification', { ...base, classification: 'PRODUCTION' }],
    [
      'unverified per-unit source data',
      { ...base, units: [{ ...testOnlyUnit('AU901'), unitSource: { supportsUnilateral: true } }] },
    ],
  ];

  it.each(cases)('rejects %s before touching the database', (_label, pkg) => {
    expect(validateCanonicalFacsPackage(pkg).valid).toBe(false);
    expect(errorCode(() => seedCanonicalFacsPackage(db, pkg, TEST_ONLY))).toBe(
      DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_PACKAGE_INVALID,
    );
    expect(builtInCodes()).toEqual([]);
    expect(readInstalledCanonicalFacsVersion(db)).toBeNull();
  });

  it('accepts a VERIFIED provenance shape (structure only)', () => {
    const verified = {
      ...base,
      provenance: {
        ...base.provenance,
        verificationStatus: 'VERIFIED',
        verifiedBy: 'TEST_ONLY reviewer',
        verifiedAt: '2026-01-01',
      },
    };
    expect(validateCanonicalFacsPackage(verified)).toEqual({ valid: true, issues: [] });
  });

  it('requires a non-empty description and per-unit source reference for production records', () => {
    const productionFixture = {
      ...base,
      classification: 'PRODUCTION',
      provenance: {
        ...base.provenance,
        verificationStatus: 'VERIFIED',
        verifiedBy: 'TEST_ONLY reviewer',
        verifiedAt: '2026-01-01',
      },
      units: [
        {
          ...testOnlyUnit('AU901'),
          description: 'TEST_ONLY authored description.',
          unitSource: {
            sourceId: 'TEST_ONLY_SOURCE',
            reference: 'TEST FIXTURE ONLY',
          },
        },
      ],
    };
    const missingDescription = {
      ...productionFixture,
      units: [{ ...productionFixture.units[0], description: ' ' }],
    };
    const missingUnitSource = {
      ...productionFixture,
      units: [{ ...productionFixture.units[0], unitSource: null }],
    };

    expect(validateCanonicalFacsPackage(productionFixture).valid).toBe(true);
    expect(
      validateCanonicalFacsPackage(missingDescription).issues.map((item) => item.path),
    ).toContain('units[0].description');
    expect(
      validateCanonicalFacsPackage(missingUnitSource).issues.map((item) => item.path),
    ).toContain('units[0].unitSource');
  });

  it('a mid-transaction write failure rolls back every row and the version record', () => {
    db.exec(`CREATE TRIGGER fail_on_au903 BEFORE INSERT ON t_facs_unit
             WHEN NEW.au_number = 'AU903' BEGIN SELECT RAISE(ABORT, 'injected failure'); END;`);
    expect(() =>
      seedCanonicalFacsPackage(db, buildTestOnlyCanonicalFacsPackage(), TEST_ONLY),
    ).toThrow('injected failure');
    const rows = db.prepare('SELECT COUNT(*) AS n FROM t_facs_unit').get() as { n: number };
    expect(rows.n).toBe(0);
    expect(readInstalledCanonicalFacsVersion(db)).toBeNull();
  });
});
