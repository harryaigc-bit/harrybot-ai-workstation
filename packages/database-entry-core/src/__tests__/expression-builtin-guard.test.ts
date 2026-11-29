/**
 * Expression Built-in Write Guard Tests (IMPLEMENT-C-HOTFIX)
 *
 * System built-in Expressions (is_built_in=1) are READ-ONLY at the
 * persistence service layer (ExpressionService + DatabaseEntryService).
 *
 * No production built-in Expression seed exists; the built-in fixture is
 * inserted by flipping is_built_in on a test row via raw SQL (test-only).
 */

import { describe, it, expect, beforeEach, beforeAll, afterEach } from 'vitest';
import { initSqlJsOnce, createTestDatabase } from '../test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '../test-helpers/sqlite-adapter';
import { getMigrationsForScope, DATABASE_SCOPES, MigrationRunner } from '@hairuibo/database';
import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { ExpressionService } from '../expression-service';
import { DatabaseEntryService } from '../database-entry-service';

const E = DATABASE_ENTRY_ERROR_CODES;

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(HairuiboError);
    expect((error as HairuiboError).code).toBe(code);
    return;
  }
  throw new Error(`Expected HairuiboError ${code}, but nothing was thrown`);
}

describe('Expression built-in write guard', () => {
  let rawDb: BetterSqlite3Database;
  let db: Database.Database;
  let service: ExpressionService;
  let entryService: DatabaseEntryService;

  function rawRow(id: string): Record<string, unknown> | undefined {
    return db.prepare('SELECT * FROM t_expression WHERE id = ?').get(id) as
      Record<string, unknown> | undefined;
  }

  /** Test-only fixture: a DYNAMIC Expression with AU, 4 phases, phase AU and asset ref, flagged built-in. */
  function createBuiltInFixture(): {
    id: string;
    auId: string;
    phaseId: string;
    phaseAuId: string;
    assetRefId: string;
  } {
    const expr = service.create({ name: 'SystemSmile', mode: 'DYNAMIC' }, [
      { expressionId: '', auNumber: 'AU12', intensity: 0.8 },
    ]);
    const phases = service.setPhases(expr.id, [
      { expressionId: expr.id, phaseType: 'ONSET', orderIndex: 0, duration: 200 },
      { expressionId: expr.id, phaseType: 'PEAK', orderIndex: 1, duration: 300 },
      { expressionId: expr.id, phaseType: 'HOLD', orderIndex: 2, duration: 400 },
      { expressionId: expr.id, phaseType: 'RECOVERY', orderIndex: 3, duration: 500 },
    ]);
    const phaseAu = service.addPhaseAU({
      phaseId: phases[1]!.id,
      auNumber: 'AU06',
      intensity: 0.5,
    });
    const assetRef = service.addAssetReference({
      expressionId: expr.id,
      assetId: 'asset-1',
      role: 'FACE_REFERENCE',
    });
    db.prepare('UPDATE t_expression SET is_built_in = 1 WHERE id = ?').run(expr.id);
    return {
      id: expr.id,
      auId: service.getAUComposition(expr.id)[0]!.id,
      phaseId: phases[0]!.id,
      phaseAuId: phaseAu.id,
      assetRefId: assetRef.id,
    };
  }

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    rawDb = createTestDatabase();
    db = rawDb as unknown as Database.Database;
    new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.GLOBAL));
    service = new ExpressionService(db);
    entryService = new DatabaseEntryService(db);
  });

  afterEach(() => {
    rawDb.close();
  });

  // ---- Custom expressions keep normal behavior ----

  it('custom expression update succeeds', () => {
    const expr = service.create({ name: 'MySmile' });
    expect(expr.isBuiltIn).toBe(0);
    const updated = service.update(expr.id, { name: 'MySmile2', metadata: '{"a":1}' });
    expect(updated.name).toBe('MySmile2');
    expect(updated.metadata).toBe('{"a":1}');
    expect(entryService.updateExpression(expr.id, { name: 'MySmile3' }).name).toBe('MySmile3');
  });

  it('custom expression archive and delete succeed', () => {
    const a = service.create({ name: 'ToArchive' });
    const b = service.create({ name: 'ToDelete' });
    const c = service.create({ name: 'ToSoftDelete' });
    service.archive(a.id);
    service.delete(b.id);
    entryService.softDeleteExpression(c.id);
    expect(rawRow(a.id)!['deleted_at']).not.toBeNull();
    expect(rawRow(b.id)!['deleted_at']).not.toBeNull();
    expect(rawRow(c.id)!['deleted_at']).not.toBeNull();
  });

  it('ONSET / PEAK / HOLD / RECOVERY round-trip preserved for custom DYNAMIC expression', () => {
    const expr = service.create({ name: 'Dyn', mode: 'DYNAMIC' });
    service.setPhases(expr.id, [
      { expressionId: expr.id, phaseType: 'ONSET', orderIndex: 0, duration: 100 },
      { expressionId: expr.id, phaseType: 'PEAK', orderIndex: 1, duration: 200 },
      { expressionId: expr.id, phaseType: 'HOLD', orderIndex: 2, duration: 300 },
      { expressionId: expr.id, phaseType: 'RECOVERY', orderIndex: 3, duration: 400 },
    ]);
    const phases = service.getPhases(expr.id);
    expect(phases.map((p) => p.phaseType)).toEqual(['ONSET', 'PEAK', 'HOLD', 'RECOVERY']);
    expect(phases.map((p) => p.duration)).toEqual([100, 200, 300, 400]);
  });

  // ---- Built-in update ----

  it('built-in expression update is rejected and the row is unchanged', () => {
    const { id } = createBuiltInFixture();
    const before = rawRow(id);

    expectCode(() => service.update(id, { name: 'Hacked' }), E.EXPRESSION_BUILTIN_READ_ONLY);
    expectCode(() => service.update(id, { metadata: '{}' }), E.EXPRESSION_BUILTIN_READ_ONLY);
    expectCode(() => service.update(id, { isBuiltIn: 0 }), E.EXPRESSION_BUILTIN_READ_ONLY);
    expectCode(() => service.update(id, { mode: 'STATIC' }), E.EXPRESSION_BUILTIN_READ_ONLY);
    expectCode(
      () => entryService.updateExpression(id, { name: 'Hacked' }),
      E.EXPRESSION_BUILTIN_READ_ONLY,
    );
    expectCode(
      () => entryService.updateExpression(id, { isBuiltIn: 0 }),
      E.EXPRESSION_BUILTIN_READ_ONLY,
    );

    expect(rawRow(id)).toEqual(before);
  });

  it('built-in AU / phase / timing / asset writes are rejected and content is unchanged', () => {
    const f = createBuiltInFixture();
    const aus = service.getAUComposition(f.id);
    const phases = service.getPhases(f.id);
    const phaseAus = service.getPhaseAUOverrides(phases[1]!.id);
    const refs = service.getAssetReferences(f.id);
    const RO = E.EXPRESSION_BUILTIN_READ_ONLY;

    expectCode(() => service.setAUComposition(f.id, []), RO);
    expectCode(() => service.addAU({ expressionId: f.id, auNumber: 'AU01', intensity: 0.1 }), RO);
    expectCode(() => service.updateAU(f.auId, { intensity: 0.1 }), RO);
    expectCode(() => service.removeAU(f.auId), RO);
    expectCode(() => service.setPhases(f.id, []), RO);
    expectCode(
      () => service.addPhase({ expressionId: f.id, phaseType: 'HOLD', orderIndex: 2, duration: 1 }),
      RO,
    );
    expectCode(() => service.updatePhase(f.phaseId, { duration: 9999 }), RO);
    expectCode(() => service.removePhase(f.phaseId), RO);
    expectCode(() => service.setPhaseAUOverrides(phases[1]!.id, []), RO);
    expectCode(
      () => service.addPhaseAU({ phaseId: f.phaseId, auNumber: 'AU01', intensity: 0.1 }),
      RO,
    );
    expectCode(() => service.updatePhaseAU(f.phaseAuId, { intensity: 0.1 }), RO);
    expectCode(() => service.removePhaseAU(f.phaseAuId), RO);
    expectCode(
      () => service.addAssetReference({ expressionId: f.id, assetId: 'x', role: 'FACE_REFERENCE' }),
      RO,
    );
    expectCode(() => service.updateAssetReference(f.assetRefId, { role: 'OTHER' }), RO);
    expectCode(() => service.removeAssetReference(f.assetRefId), RO);

    expect(service.getAUComposition(f.id)).toEqual(aus);
    expect(service.getPhases(f.id)).toEqual(phases);
    expect(service.getPhases(f.id).map((p) => p.phaseType)).toEqual([
      'ONSET',
      'PEAK',
      'HOLD',
      'RECOVERY',
    ]);
    expect(service.getPhaseAUOverrides(phases[1]!.id)).toEqual(phaseAus);
    expect(service.getAssetReferences(f.id)).toEqual(refs);
  });

  // ---- Built-in delete ----

  it('built-in expression archive / delete / soft delete are rejected and the row is unchanged', () => {
    const { id } = createBuiltInFixture();
    const before = rawRow(id);
    const phases = service.getPhases(id);

    expectCode(() => service.archive(id), E.DELETE_GUARD_BUILTIN_PROTECTED);
    expectCode(() => service.delete(id), E.DELETE_GUARD_BUILTIN_PROTECTED);
    expectCode(() => entryService.softDeleteExpression(id), E.DELETE_GUARD_BUILTIN_PROTECTED);

    expect(rawRow(id)).toEqual(before);
    expect(rawRow(id)!['deleted_at']).toBeNull();
    expect(service.getPhases(id)).toEqual(phases);
  });

  // ---- Create / escalation ----

  it('ordinary create cannot forge isBuiltIn=1', () => {
    expectCode(
      () => service.create({ name: 'Forged', isBuiltIn: 1 }),
      E.EXPRESSION_BUILTIN_READ_ONLY,
    );
    expectCode(
      () => entryService.createExpression({ name: 'Forged2', isBuiltIn: 1 }),
      E.EXPRESSION_BUILTIN_READ_ONLY,
    );
    const count = db
      .prepare("SELECT COUNT(*) AS n FROM t_expression WHERE name LIKE 'Forged%'")
      .get() as { n: number };
    expect(count.n).toBe(0);

    expect(service.create({ name: 'Ok', isBuiltIn: 0 }).isBuiltIn).toBe(0);
    expect(entryService.createExpression({ name: 'Ok2' }).isBuiltIn).toBe(0);
  });

  it('ordinary update cannot escalate a custom expression to built-in', () => {
    const expr = service.create({ name: 'Custom' });
    expectCode(() => service.update(expr.id, { isBuiltIn: 1 }), E.EXPRESSION_BUILTIN_READ_ONLY);
    expectCode(
      () => entryService.updateExpression(expr.id, { isBuiltIn: 1 }),
      E.EXPRESSION_BUILTIN_READ_ONLY,
    );
    expect(rawRow(expr.id)!['is_built_in']).toBe(0);
  });

  it('existing not-found behavior is preserved', () => {
    expectCode(() => service.update('missing', { name: 'x' }), E.EXPRESSION_NOT_FOUND);
    expectCode(() => service.delete('missing'), E.EXPRESSION_NOT_FOUND);
  });
});
