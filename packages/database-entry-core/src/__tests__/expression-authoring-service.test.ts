/**
 * ExpressionAuthoringService (FACS AUTHORING-A): atomic whole-draft load / save on the real
 * migrated sql.js GLOBAL database, through the existing ExpressionService guards.
 */

import { describe, it, expect, beforeEach, beforeAll, afterEach } from 'vitest';
import { initSqlJsOnce, createTestDatabase } from '../test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '../test-helpers/sqlite-adapter';
import { getMigrationsForScope, DATABASE_SCOPES, MigrationRunner } from '@hairuibo/database';
import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { ExpressionService } from '../expression-service';
import { ExpressionResolverService } from '../expression-resolver-service';
import { ExpressionAuthoringService } from '../expression-authoring-service';
import type {
  AuthoringContent,
  AuthoringPerformance,
  AuthoringAu,
} from '../expression-authoring-service';

const E = DATABASE_ENTRY_ERROR_CODES;

const NO_PERFORMANCE: AuthoringPerformance = {
  gazeDirection: null,
  gazeIntensity: null,
  gazeNotes: null,
  blinkMode: null,
  blinkRate: null,
  blinkNotes: null,
  lipsState: null,
  lipsIntensity: null,
  lipsNotes: null,
  jawState: null,
  jawIntensity: null,
  jawNotes: null,
};

function content(overrides: Partial<AuthoringContent> = {}): AuthoringContent {
  return {
    name: 'Authoring test',
    description: null,
    category: null,
    mode: 'STATIC',
    emotionContext: null,
    narrativeContext: null,
    performanceDescription: null,
    promptDescription: null,
    metadata: null,
    performance: NO_PERFORMANCE,
    aus: [],
    phases: [],
    ...overrides,
  };
}

const au = (
  auNumber: string,
  intensity: number,
  laterality: string | null = null,
): AuthoringAu => ({ auNumber, intensity, laterality, weight: null, notes: null });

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

describe('ExpressionAuthoringService', () => {
  let rawDb: BetterSqlite3Database;
  let db: Database.Database;
  let service: ExpressionAuthoringService;
  let store: ExpressionService;

  const row = (id: string): Record<string, unknown> | undefined =>
    db.prepare('SELECT * FROM t_expression WHERE id = ?').get(id) as
      Record<string, unknown> | undefined;
  const snapshot = (id: string): string =>
    JSON.stringify([
      row(id),
      db
        .prepare('SELECT * FROM t_expression_au WHERE expression_id = ? ORDER BY au_number')
        .all(id),
      db
        .prepare(
          'SELECT phase_type, duration, performance_note FROM t_expression_phase WHERE expression_id = ? ORDER BY order_index',
        )
        .all(id),
    ]);

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    rawDb = createTestDatabase();
    db = rawDb as unknown as Database.Database;
    new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.GLOBAL));
    service = new ExpressionAuthoringService(db);
    store = new ExpressionService(db);
  });

  it('roundtrips independent sides and fractional seconds through the existing Expression tables', () => {
    const asymmetric = { ...au('AU12', 0.8, 'bilateral'), leftValue: 0.25, rightValue: 0.8 };
    const saved = service.save(
      null,
      content({
        mode: 'DYNAMIC',
        aus: [asymmetric],
        phases: ['ONSET', 'PEAK', 'HOLD', 'RECOVERY'].map((phaseType, i) => ({
          phaseType: phaseType as 'ONSET',
          duration: 0.125 + i,
          performanceNote: 'timed',
          aus: [asymmetric],
        })),
      }),
    );
    const loaded = service.load(saved.id);
    const resolved = new ExpressionResolverService(db).resolve(saved.id);
    expect(resolved.auComposition[0]).toMatchObject({ leftValue: 0.25, rightValue: 0.8 });
    expect(
      resolved.phases.every(
        (p) => p.auComposition[0]?.leftValue === 0.25 && p.auComposition[0].rightValue === 0.8,
      ),
    ).toBe(true);
    expect(loaded.content.aus[0]).toMatchObject({ leftValue: 0.25, rightValue: 0.8 });
    expect(loaded.content.phases.map((p) => p.duration)).toEqual([0.125, 1.125, 2.125, 3.125]);
    expect(
      loaded.content.phases.every(
        (p) => p.aus[0]?.leftValue === 0.25 && p.aus[0].rightValue === 0.8,
      ),
    ).toBe(true);
    expect(
      db
        .prepare('SELECT left_value, right_value FROM t_expression_au WHERE expression_id = ?')
        .get(saved.id),
    ).toEqual({ left_value: 0.25, right_value: 0.8 });
  });

  it('preserves detail fields, library tags and Asset references on save and reload', () => {
    const saved = service.save(
      null,
      content({
        facialRegion: 'MOUTH',
        tags: [{ tag: 'dialogue', namespace: 'default' }],
        references: [
          { assetId: 'reference-image-id', role: 'FACE_REFERENCE', notes: 'front' },
          { assetId: 'reference-video-id', role: 'PERFORMANCE_VIDEO', notes: null },
        ],
      }),
    );
    expect(service.load(saved.id).content).toMatchObject({
      facialRegion: 'MOUTH',
      tags: [{ tag: 'dialogue', namespace: 'default' }],
      references: [
        { assetId: 'reference-image-id', role: 'FACE_REFERENCE', notes: 'front' },
        { assetId: 'reference-video-id', role: 'PERFORMANCE_VIDEO', notes: null },
      ],
    });
    expect(
      db
        .prepare(
          'SELECT entry_type FROM t_database_entry WHERE id=(SELECT entry_id FROM t_expression WHERE id=?)',
        )
        .get(saved.id),
    ).toEqual({ entry_type: 'EXPRESSION' });
    const updated = service.save(saved.id, {
      ...saved.content,
      name: 'Edited user',
      tags: [],
      references: [],
    });
    expect(updated.content.tags).toEqual([]);
    expect(updated.content.references).toEqual([]);
  });

  afterEach(() => {
    rawDb.close();
  });

  it('creates an empty named draft as a user expression (is_built_in = 0) and reads it back', () => {
    const saved = service.save(null, content({ name: '  First draft  ' }));
    expect(saved.content.name).toBe('First draft');
    expect(saved.isBuiltIn).toBe(false);
    expect(saved.editable).toBe(true);
    expect(saved.content.aus).toEqual([]);
    expect(row(saved.id)?.['is_built_in']).toBe(0);
    expect(service.load(saved.id)).toEqual(saved);
    expect(store.list().map((e) => e.id)).toContain(saved.id); // library (list API) sees it
  });

  it('saves multi-AU with intensity and laterality and reproduces them on load', () => {
    const saved = service.save(
      null,
      content({
        aus: [au('AU15', 1, 'bilateral'), au('AU1', 0.4), au('AU4', 0.7, 'left')],
      }),
    );
    expect(saved.content.aus.map((a) => [a.auNumber, a.intensity, a.laterality])).toEqual([
      ['AU1', 0.4, null],
      ['AU4', 0.7, 'left'],
      ['AU15', 1, 'bilateral'],
    ]);
    expect(service.load(saved.id).content.aus).toEqual(saved.content.aus);
  });

  it('saves DYNAMIC phases in canonical order (regardless of input order) with durations and phase AUs', () => {
    const saved = service.save(
      null,
      content({
        mode: 'DYNAMIC',
        aus: [au('AU12', 0.6)],
        phases: [
          { phaseType: 'RECOVERY', duration: 0.8, performanceNote: null, aus: [] },
          { phaseType: 'ONSET', duration: 0.3, performanceNote: 'quick', aus: [au('AU12', 0.2)] },
          { phaseType: 'HOLD', duration: null, performanceNote: null, aus: [] },
          {
            phaseType: 'PEAK',
            duration: 0.2,
            performanceNote: null,
            aus: [au('AU12', 0.9, 'left')],
          },
        ],
      }),
    );
    expect(saved.content.phases.map((p) => [p.phaseType, p.duration])).toEqual([
      ['ONSET', 0.3],
      ['PEAK', 0.2],
      ['HOLD', null],
      ['RECOVERY', 0.8],
    ]);
    expect(saved.content.phases[0]).toMatchObject({ performanceNote: 'quick' });
    expect(saved.content.phases[0]?.aus.map((a) => [a.auNumber, a.intensity])).toEqual([
      ['AU12', 0.2],
    ]);
    expect(saved.content.phases[1]?.aus[0]).toMatchObject({ intensity: 0.9, laterality: 'left' });
    expect(service.load(saved.id)).toEqual(saved);
  });

  it('saves the persisted performance fields and text fields', () => {
    const saved = service.save(
      null,
      content({
        description: 'desc',
        category: 'test',
        emotionContext: 'hiding sadness',
        narrativeContext: 'scene 3',
        performanceDescription: 'hold the smile',
        metadata: '{"derivedFromBuiltinId":"EXP-C01"}',
        performance: {
          ...NO_PERFORMANCE,
          gazeDirection: 'AVERTED',
          gazeIntensity: 0.4,
          blinkMode: 'INCREASED',
          blinkRate: 25,
          jawState: 'TIGHT',
          jawIntensity: 0.3,
          jawNotes: 'clenched',
        },
      }),
    );
    expect(saved.content).toMatchObject({
      description: 'desc',
      category: 'test',
      emotionContext: 'hiding sadness',
      narrativeContext: 'scene 3',
      performanceDescription: 'hold the smile',
      metadata: '{"derivedFromBuiltinId":"EXP-C01"}',
    });
    expect(saved.content.performance).toMatchObject({
      gazeDirection: 'AVERTED',
      gazeIntensity: 0.4,
      blinkMode: 'INCREASED',
      blinkRate: 25,
      jawState: 'TIGHT',
      jawNotes: 'clenched',
    });
  });

  it('updates a user expression: the record equals the new draft (changes, removals and clears)', () => {
    const created = service.save(
      null,
      content({
        description: 'old',
        mode: 'DYNAMIC',
        aus: [au('AU1', 0.4), au('AU2', 0.5)],
        phases: [{ phaseType: 'ONSET', duration: 0.3, performanceNote: null, aus: [] }],
        performance: { ...NO_PERFORMANCE, gazeDirection: 'LEFT' },
      }),
    );
    const updated = service.save(
      created.id,
      content({
        name: 'Renamed',
        description: null,
        mode: 'DYNAMIC',
        aus: [au('AU2', 0.9, 'right'), au('AU9', 0.3)],
        phases: [{ phaseType: 'PEAK', duration: 0.5, performanceNote: null, aus: [] }],
      }),
    );
    expect(updated.id).toBe(created.id);
    expect(updated.content.name).toBe('Renamed');
    expect(updated.content.description).toBeNull();
    expect(updated.content.performance.gazeDirection).toBeNull();
    expect(updated.content.aus.map((a) => a.auNumber).sort()).toEqual(['AU2', 'AU9']);
    expect(updated.content.phases.map((p) => p.phaseType)).toEqual(['PEAK']);
    expect(store.list().filter((e) => e.id === created.id)).toHaveLength(1);
  });

  it('switching to STATIC clears stored phases', () => {
    const created = service.save(
      null,
      content({
        mode: 'DYNAMIC',
        phases: [{ phaseType: 'ONSET', duration: 0.3, performanceNote: null, aus: [] }],
      }),
    );
    expect(created.content.phases).toHaveLength(1);
    const staticVersion = service.save(created.id, content({ mode: 'STATIC' }));
    expect(staticVersion.content.mode).toBe('STATIC');
    expect(staticVersion.content.phases).toEqual([]);
    expect(store.getPhases(created.id)).toEqual([]);
  });

  it('rejects invalid drafts (name, duplicate AU, AU code, laterality, phases) without writing anything', () => {
    const before = db.prepare('SELECT COUNT(*) AS n FROM t_expression').get() as { n: number };
    const bad: AuthoringContent[] = [
      content({ name: '   ' }),
      content({ aus: [au('AU1', 0.5), au('AU1', 0.6)] }),
      content({ aus: [au('AU01', 0.5)] }),
      content({ aus: [au('AU1', 0.5, 'center')] }),
      content({ aus: [au('AU1', 1.5)] }),
      content({
        mode: 'DYNAMIC',
        phases: [
          { phaseType: 'ONSET', duration: 1, performanceNote: null, aus: [] },
          { phaseType: 'ONSET', duration: 2, performanceNote: null, aus: [] },
        ],
      }),
      content({
        mode: 'DYNAMIC',
        phases: [{ phaseType: 'ONSET', duration: 1, performanceNote: null, aus: [au('AU1', 3)] }],
      }),
    ];
    for (const draft of bad) {
      let threw = false;
      try {
        service.save(null, draft);
      } catch (error) {
        threw = true;
        expect(error).toBeInstanceOf(HairuiboError);
      }
      expect(threw).toBe(true);
    }
    const after = db.prepare('SELECT COUNT(*) AS n FROM t_expression').get() as { n: number };
    expect(after.n).toBe(before.n);
    expectCode(() => service.save(null, content({ name: '' })), E.EXPRESSION_DRAFT_INVALID);
    expectCode(
      () => service.save(null, content({ aus: [au('AU1', 0.5), au('AU1', 0.6)] })),
      E.EXPRESSION_DRAFT_INVALID,
    );
  });

  it('is atomic: a failure after earlier steps rolls the whole update back', () => {
    const created = service.save(
      null,
      content({
        name: 'Atomic',
        mode: 'DYNAMIC',
        aus: [au('AU1', 0.4)],
        phases: [{ phaseType: 'ONSET', duration: 0.3, performanceNote: null, aus: [] }],
      }),
    );
    const before = snapshot(created.id);
    // Base AUs and expression fields would be written first; the invalid phase AU fails last.
    expect(() =>
      service.save(
        created.id,
        content({
          name: 'Should not persist',
          mode: 'DYNAMIC',
          aus: [au('AU9', 0.9)],
          phases: [
            { phaseType: 'ONSET', duration: 0.3, performanceNote: null, aus: [au('AU9', 7)] },
          ],
        }),
      ),
    ).toThrow();
    expect(snapshot(created.id)).toBe(before);
  });

  it('built-in rows can be loaded (read-only) but never updated; the row is unchanged', () => {
    const created = service.save(null, content({ name: 'System-like', aus: [au('AU12', 0.5)] }));
    db.prepare('UPDATE t_expression SET is_built_in = 1 WHERE id = ?').run(created.id);

    const loaded = service.load(created.id);
    expect(loaded).toMatchObject({ isBuiltIn: true, editable: false });
    const before = snapshot(created.id);
    expectCode(
      () => service.save(created.id, content({ name: 'Hacked', aus: [au('AU12', 1)] })),
      E.EXPRESSION_BUILTIN_READ_ONLY,
    );
    expect(snapshot(created.id)).toBe(before);
  });

  it('a new save can never produce a built-in row (there is no isBuiltIn input)', () => {
    const saved = service.save(null, content({ name: 'Not built-in' }));
    expect(row(saved.id)?.['is_built_in']).toBe(0);
    const again = service.save(saved.id, content({ name: 'Still not built-in' }));
    expect(again.isBuiltIn).toBe(false);
  });

  it('unknown expression id is EXPRESSION_NOT_FOUND for load and update', () => {
    expectCode(() => service.load('missing'), E.EXPRESSION_NOT_FOUND);
    expectCode(() => service.save('missing', content()), E.EXPRESSION_NOT_FOUND);
  });

  it('preserves stored AU weight and notes across a load → save round trip', () => {
    const created = service.save(
      null,
      content({
        aus: [{ auNumber: 'AU6', intensity: 0.5, laterality: null, weight: 0.8, notes: 'cheek' }],
      }),
    );
    const reloaded = service.load(created.id);
    const resaved = service.save(created.id, reloaded.content);
    expect(resaved.content.aus[0]).toMatchObject({ weight: 0.8, notes: 'cheek' });
  });
});
