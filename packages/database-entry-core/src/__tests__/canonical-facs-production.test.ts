import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { DATABASE_SCOPES, getMigrationsForScope, MigrationRunner } from '@hairuibo/database';
import { createTestDatabase, initSqlJsOnce } from '../test-helpers/sqlite-adapter';
import { initializeGlobalDatabase } from '../canonical-facs/global-database-initializer';
import { seedCanonicalFacsPackage } from '../canonical-facs/canonical-facs-seed';
import {
  parseCanonicalRowSourceMetadata,
  validateCanonicalFacsDatabase,
  validateCanonicalFacsPackage,
} from '../canonical-facs/canonical-facs-validator';
import {
  FACS_2002_ACTION_UNITS,
  PRODUCTION_CANONICAL_FACS_PACKAGE,
} from '../canonical-facs/production-dataset';
import type { CanonicalFACSDataPackage } from '../canonical-facs/canonical-facs-types';
import { FACSStandardService } from '../facs-standard-service';
import { DatabaseEntryService } from '../database-entry-service';
import { ExpressionService } from '../expression-service';
import { ExpressionResolverService } from '../expression-resolver-service';

let db: Database.Database;
beforeAll(initSqlJsOnce);
beforeEach(() => {
  db = createTestDatabase() as unknown as Database.Database;
});
afterEach(() => {
  db.close();
});

function productionPackage(): CanonicalFACSDataPackage {
  expect(PRODUCTION_CANONICAL_FACS_PACKAGE).not.toBeNull();
  return PRODUCTION_CANONICAL_FACS_PACKAGE;
}

describe('CF01 production Canonical database', () => {
  it('installs all 31 official AUs through the default initializer and both read services', () => {
    const result = initializeGlobalDatabase(db);
    expect(result.canonicalFacs).toMatchObject({
      status: 'SEEDED',
      result: { action: 'INSTALLED' },
    });
    const pkg = productionPackage();
    expect(validateCanonicalFacsPackage(pkg)).toEqual({ valid: true, issues: [] });
    const standard = new FACSStandardService(db);
    const rows = standard.findAllCanonical();
    expect(rows).toHaveLength(31);
    expect(rows.map((row) => row.auNumber)).toEqual(
      FACS_2002_ACTION_UNITS.map((au) => au.officialCode),
    );
    expect(new DatabaseEntryService(db).listFACSUnits()).toEqual(rows);
    for (const au of FACS_2002_ACTION_UNITS) {
      const row = standard.findByAuNumber(au.officialCode);
      if (!row) throw new Error(`Missing ${au.officialCode}`);
      expect(row).toMatchObject({
        name: au.officialName,
        description: au.summary,
        laterality: null,
        isBuiltIn: 1,
      });
      expect(row.id).toMatch(/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i);
      const source = parseCanonicalRowSourceMetadata(row.sourceMetadata);
      expect(source?.unitSource).toMatchObject({
        canonicalId: au.canonicalId,
        sideSupport: au.sideSupport,
        sourceId: au.sourceDocument,
        sourcePage: au.sourcePage,
      });
      expect(() => standard.update(row.id, { name: 'changed' })).toThrow(/Cannot update canonical/);
      expect(() => standard.softDelete(row.id)).toThrow(/Cannot delete canonical/);
    }
    expect(validateCanonicalFacsDatabase(db, pkg)).toEqual({ valid: true, issues: [] });
  });

  it('preserves UUIDs, timestamps, bindings and row count on repeated seed', () => {
    initializeGlobalDatabase(db);
    const before = new FACSStandardService(db).findAllCanonical();
    expect(before).toHaveLength(31);
    for (let i = 0; i < 3; i++) {
      expect(initializeGlobalDatabase(db)).toMatchObject({
        appliedMigrations: [],
        canonicalFacs: { status: 'SEEDED', result: { action: 'NOOP' } },
      });
    }
    expect(new FACSStandardService(db).findAllCanonical()).toEqual(before);
  });

  it('keeps scoring semantics separate from morph weights and preserves eye side bindings', () => {
    initializeGlobalDatabase(db);
    const rows = new FACSStandardService(db);
    const source = (code: string): Readonly<Record<string, unknown>> | null | undefined =>
      parseCanonicalRowSourceMetadata(rows.findByAuNumber(code)?.sourceMetadata ?? null)
        ?.unitSource;
    expect(source('AU12')).toMatchObject({
      shapeKeyNames: ['AU12_L', 'AU12_R', 'AU12_B'],
      morphWeightContract: { minIntensity: 0, maxIntensity: 1 },
    });
    expect(source('AU46')).toMatchObject({
      sideSupport: 'UNILATERAL_ONLY',
      intensitySupport: 'NO_INTENSITY_SCORE',
      shapeKeyNames: [],
      eyeClosureMappings: [
        { side: 'LEFT', coreMorphId: 'CORE_EYE_CLOSE_LEFT' },
        { side: 'RIGHT', coreMorphId: 'CORE_EYE_CLOSE_RIGHT' },
      ],
    });
    expect(source('AU43')?.['eyeClosureMappings']).toHaveLength(3);
    expect(source('AU45')?.['eyeClosureMappings']).toHaveLength(3);
  });

  it('migrates an older GLOBAL schema and preserves custom records', () => {
    const migrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
    const initial = new MigrationRunner().run(db, migrations.slice(0, 1));
    expect(initial.errors).toEqual([]);
    expect(initializeGlobalDatabase(db, { canonicalPackage: null }).canonicalFacs.status).toBe(
      'NO_VERIFIED_DATASET',
    );
    const standard = new FACSStandardService(db);
    const custom = standard.create({ auNumber: 'CUSTOM_OWN', name: 'User control' });
    expect(initializeGlobalDatabase(db).canonicalFacs.status).toBe('SEEDED');
    expect(standard.findById(custom.id)).toEqual(custom);
    expect(standard.findAllCanonical()).toHaveLength(31);
  });

  it('upgrades an older dataset in place without changing referenced row identities', () => {
    initializeGlobalDatabase(db, { canonicalPackage: null });
    const pkg = productionPackage();
    seedCanonicalFacsPackage(db, pkg);
    const standard = new FACSStandardService(db);
    const before = standard.findAllCanonical().map((row) => row.id);
    const expression = new ExpressionService(db).create({ name: 'Bound smile', mode: 'STATIC' }, [
      { expressionId: '', auNumber: 'AU12', intensity: 0.7, lateralityOverride: 'left' },
    ]);
    const next = {
      ...pkg,
      datasetVersion: pkg.datasetVersion + 1,
      provenance: { ...pkg.provenance, internalDatasetVersion: pkg.datasetVersion + 1 },
    };
    expect(seedCanonicalFacsPackage(db, next).action).toBe('UPGRADED');
    expect(standard.findAllCanonical().map((row) => row.id)).toEqual(before);
    expect(new ExpressionResolverService(db).resolve(expression.id).auComposition).toMatchObject([
      { auNumber: 'AU12', canonicalName: 'Lip Corner Puller', intensity: 0.7, laterality: 'left' },
    ]);
    expect(validateCanonicalFacsDatabase(db, next).valid).toBe(true);
  });

  it('fills an existing unversioned canonical row without replacing its UUID', () => {
    initializeGlobalDatabase(db, { canonicalPackage: null });
    const standard = new FACSStandardService(db);
    const legacy = standard.seedCanonical({ auNumber: 'AU12', name: 'Legacy label' });
    expect(initializeGlobalDatabase(db).canonicalFacs.status).toBe('SEEDED');
    expect(standard.findById(legacy.id)).toMatchObject({
      auNumber: 'AU12',
      name: 'Lip Corner Puller',
      isBuiltIn: 1,
    });
    expect(standard.findAllCanonical()).toHaveLength(31);
  });

  it('accepts equivalent source JSON with reordered properties', () => {
    initializeGlobalDatabase(db);
    const row = new FACSStandardService(db).findByAuNumber('AU12');
    const metadata = parseCanonicalRowSourceMetadata(row?.sourceMetadata ?? null);
    if (!metadata) throw new Error('Source metadata missing');
    db.prepare("UPDATE t_facs_unit SET source_metadata = ? WHERE au_number = 'AU12'").run(
      JSON.stringify(Object.fromEntries(Object.entries(metadata).reverse())),
    );
    expect(initializeGlobalDatabase(db).canonicalFacs).toMatchObject({
      status: 'SEEDED',
      result: { action: 'NOOP' },
    });
  });

  it('reports a custom code collision without overwriting user data or partially seeding', () => {
    initializeGlobalDatabase(db, { canonicalPackage: null });
    const standard = new FACSStandardService(db);
    const custom = standard.create({ auNumber: 'AU12', name: 'Existing custom' });
    expect(initializeGlobalDatabase(db).canonicalFacs.status).toBe('SEED_FAILED');
    expect(standard.findById(custom.id)).toEqual(custom);
    expect(standard.findAllCanonical()).toEqual([]);
  });

  it.each(['description', 'facial_region', 'notes', 'sort_order', 'source_metadata'])(
    'rejects same-version drift in %s instead of silently accepting stale bindings',
    (column) => {
      initializeGlobalDatabase(db);
      const pkg = productionPackage();
      const value =
        column === 'sort_order'
          ? 999
          : column === 'source_metadata'
            ? JSON.stringify({
                ...parseCanonicalRowSourceMetadata(
                  new FACSStandardService(db).findByAuNumber('AU12')?.sourceMetadata ?? null,
                ),
                unitSource: { canonicalId: 'AU1' },
              })
            : 'drift';
      db.prepare(`UPDATE t_facs_unit SET ${column} = ? WHERE au_number = 'AU12'`).run(value);
      expect(validateCanonicalFacsDatabase(db, pkg).valid).toBe(false);
      expect(initializeGlobalDatabase(db).canonicalFacs.status).toBe('SEED_FAILED');
    },
  );
});
