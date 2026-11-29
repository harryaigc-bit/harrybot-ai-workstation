/**
 * FacialPerformanceResolver × the REAL user Expression store:
 * database-entry-core ExpressionService (read port) + ExpressionResolverService
 * (phase inheritance / phase AU overrides) on a migrated sql.js GLOBAL database.
 * The resolver must not write anything.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import {
  ExpressionResolverService,
  ExpressionService,
  initializeGlobalDatabase,
} from '@hairuibo/database-entry-core';
import {
  createTestDatabase,
  initSqlJsOnce,
} from '@hairuibo/database-entry-core/src/test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '@hairuibo/database-entry-core/src/test-helpers/sqlite-adapter';
import { createRepositoryFromLoader } from '../repository/knowledge-repository';
import { ExpressionKnowledgeService } from '../services/expression-knowledge-service';
import { FacialPerformanceResolver } from '../services/facial-performance-resolver';
import type { UserExpressionResolutionSource } from '../services/facial-performance-resolver.types';
import { loadedFixtureLoader } from '../test-helpers/repository-fixture';

let rawDb: BetterSqlite3Database;
let db: Database.Database;

beforeAll(async () => {
  await initSqlJsOnce();
});

beforeEach(() => {
  rawDb = createTestDatabase();
  db = rawDb as unknown as Database.Database;
  initializeGlobalDatabase(db);
});

afterEach(() => {
  rawDb.close();
});

const TABLES = [
  't_expression',
  't_expression_au',
  't_expression_phase',
  't_expression_phase_au',
  't_expression_asset_reference',
];

function snapshot(): string {
  return JSON.stringify(
    TABLES.map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()),
  );
}

function build(): { store: ExpressionService; resolver: FacialPerformanceResolver } {
  const store = new ExpressionService(db);
  const userResolution: UserExpressionResolutionSource = new ExpressionResolverService(db);
  const resolver = new FacialPerformanceResolver({
    expressions: new ExpressionKnowledgeService({
      repository: createRepositoryFromLoader(loadedFixtureLoader()),
      userExpressions: store,
    }),
    userResolution,
  });
  return { store, resolver };
}

describe('FacialPerformanceResolver — USER expressions', () => {
  it('resolves AU, ONSET→RECOVERY phases and phase AU overrides; source = USER; no writes', () => {
    const { store, resolver } = build();
    const created = store.create(
      {
        name: 'User masking smile',
        mode: 'DYNAMIC',
        gazeDirection: 'AVERTED',
        blinkMode: 'INCREASED',
        performanceDescription: 'small forced smile',
      },
      [
        { expressionId: '', auNumber: 'AU12', intensity: 0.6, lateralityOverride: 'left' },
        { expressionId: '', auNumber: 'AU6', intensity: 0.2 },
      ],
    );
    // inserted out of order on purpose
    const phases = store.setPhases(created.id, [
      { expressionId: created.id, phaseType: 'RECOVERY', orderIndex: 3, duration: 0.8 },
      { expressionId: created.id, phaseType: 'ONSET', orderIndex: 0, duration: 0.3 },
      {
        expressionId: created.id,
        phaseType: 'PEAK',
        orderIndex: 1,
        duration: 0.2,
        gazeDirectionOverride: 'DIRECT',
      },
      { expressionId: created.id, phaseType: 'HOLD', orderIndex: 2 },
    ]);
    const peak = phases.find((phase) => phase.phaseType === 'PEAK');
    store.addPhaseAU({ phaseId: peak?.id ?? '', auNumber: 'AU12', intensity: 0.9 });

    const before = snapshot();
    const writes: string[] = [];
    const prepare = db.prepare.bind(db);
    db.prepare = (sql: string) => {
      if (/^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)/i.test(sql)) writes.push(sql);
      return prepare(sql);
    };

    const result = resolver.resolve({ expression: { scope: 'USER', id: created.id } });

    db.prepare = prepare;
    expect(writes).toEqual([]);
    expect(snapshot()).toBe(before);

    expect(result.expression).toMatchObject({
      scope: 'USER',
      source: 'USER_EXPRESSION_STORE',
      classification: null,
      builtIn: false,
    });
    expect(result.canonicalStatus).toBe('NOT_READY');
    expect(result.auComposition.map((au) => [au.descriptor, au.intensity, au.laterality])).toEqual([
      ['AU12', 0.6, 'left'],
      ['AU6', 0.2, null],
    ]);
    expect(result.auComposition[0]).toMatchObject({
      role: 'PRIMARY',
      active: true,
      intensitySource: 'USER_EXPRESSION',
      origin: 'EXPRESSION',
    });
    expect(result.optionalAUs).toEqual([]);

    expect(Object.keys(result.timing)).toEqual(['onset', 'peak', 'hold', 'recovery']);
    expect(
      [result.timing.onset, result.timing.peak, result.timing.hold, result.timing.recovery].map(
        (phase) => [phase?.phaseType, phase?.orderIndex, phase?.duration],
      ),
    ).toEqual([
      ['ONSET', 0, 0.3],
      ['PEAK', 1, 0.2],
      ['HOLD', 2, null],
      ['RECOVERY', 3, 0.8],
    ]);
    expect(result.timing.hold?.durationOrigin).toBeNull();
    expect(result.timing.peak?.auComposition).toEqual([
      { auNumber: 'AU12', intensity: 0.9, laterality: 'left', weight: null, source: 'override' },
      { auNumber: 'AU6', intensity: 0.2, laterality: null, weight: null, source: 'base' },
    ]);
    expect(result.timing.peak?.coordination).toMatchObject({ gazeDirection: 'DIRECT' });
    expect(result.timing.onset?.coordination).toMatchObject({ gazeDirection: 'AVERTED' });

    expect(result.gaze).toMatchObject({ value: { direction: 'AVERTED' }, origin: 'EXPRESSION' });
    expect(result.blink).toMatchObject({ value: { mode: 'INCREASED' } });
    for (const key of ['jaw', 'lips', 'headPose', 'asymmetry', 'intensityProfile'])
      expect(key in result).toBe(false);
    expect(result.actingNotes).toEqual([
      expect.objectContaining({
        text: 'small forced smile',
        sourceField: 'performanceDescription',
      }),
    ]);
  });

  it('partial phases: only existing phases are output; STATIC has none', () => {
    const { store, resolver } = build();
    const dynamic = store.create({ name: 'Partial', mode: 'DYNAMIC' }, [
      { expressionId: '', auNumber: 'AU25', intensity: 0.5 },
    ]);
    store.setPhases(dynamic.id, [
      { expressionId: dynamic.id, phaseType: 'ONSET', orderIndex: 0, duration: 0.2 },
    ]);
    const partial = resolver.resolve({ expression: { scope: 'USER', id: dynamic.id } });
    expect(Object.keys(partial.timing)).toEqual(['onset']);

    const still = store.create({ name: 'Static' }, [
      { expressionId: '', auNumber: 'AU12', intensity: 0.4 },
    ]);
    const staticResult = resolver.resolve({ expression: { scope: 'USER', id: still.id } });
    expect(staticResult.timing).toEqual({});
    expect(staticResult.auComposition.map((au) => au.descriptor)).toEqual(['AU12']);
  });

  it('explicit overrides on a USER expression merge without touching the stored row', () => {
    const { store, resolver } = build();
    const created = store.create({ name: 'Override me', mode: 'DYNAMIC' }, [
      { expressionId: '', auNumber: 'AU12', intensity: 0.6, lateralityOverride: 'right' },
    ]);
    store.setPhases(created.id, [
      { expressionId: created.id, phaseType: 'ONSET', orderIndex: 0, duration: 0.3 },
    ]);
    const before = snapshot();
    const result = resolver.resolve({
      expression: { scope: 'USER', id: created.id },
      overrides: {
        aus: [{ auNumber: 'AU12', intensity: 0.8 }],
        timing: { ONSET: { duration: 0.5 } },
        jaw: 'slightly open',
      },
    });
    expect(snapshot()).toBe(before);
    expect(result.auComposition).toHaveLength(1);
    expect(result.auComposition[0]).toMatchObject({
      intensity: 0.8,
      intensitySource: 'EXPLICIT_OVERRIDE',
      laterality: 'right',
    });
    expect(result.timing.onset).toMatchObject({
      duration: 0.5,
      durationOrigin: 'EXPLICIT_OVERRIDE',
    });
    expect(result.jaw).toMatchObject({ value: 'slightly open', origin: 'EXPLICIT_OVERRIDE' });
    expect(store.getAUComposition(created.id)[0]?.intensity).toBe(0.6);
  });

  it('missing USER expression → KNOWLEDGE_ITEM_NOT_FOUND', () => {
    const { resolver } = build();
    expect(() => resolver.resolve({ expression: { scope: 'USER', id: 'missing-id' } })).toThrow(
      /not found/i,
    );
  });
});
