/**
 * Integration with the REAL existing user Expression store:
 * database-entry-core ExpressionService on a fresh GLOBAL database built by
 * the existing initializer (all GLOBAL migrations, no schema changes) using
 * the existing sql.js test adapter. Records are created through the existing
 * service and the database is closed afterwards.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { ExpressionService, initializeGlobalDatabase } from '@hairuibo/database-entry-core';
import {
  createTestDatabase,
  initSqlJsOnce,
} from '@hairuibo/database-entry-core/src/test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '@hairuibo/database-entry-core/src/test-helpers/sqlite-adapter';
import { createRepositoryFromLoader } from '../repository/knowledge-repository';
import { ExpressionKnowledgeService } from '../services/expression-knowledge-service';
import type { UserExpressionSource } from '../services/expression-knowledge.types';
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

describe('ExpressionKnowledgeService × existing ExpressionService', () => {
  it('the existing service satisfies the read-only port and round-trips ONSET→RECOVERY', () => {
    const expressions = new ExpressionService(db);
    const port: UserExpressionSource = expressions; // compile-time conformance
    const created = expressions.create({ name: 'Integration smile', mode: 'DYNAMIC' }, [
      // expressionId is assigned by ExpressionService.create()
      { expressionId: '', auNumber: 'AU12', intensity: 0.6 },
    ]);
    expressions.setPhases(created.id, [
      { expressionId: created.id, phaseType: 'ONSET', orderIndex: 0, duration: 0.4 },
      { expressionId: created.id, phaseType: 'PEAK', orderIndex: 1 },
      { expressionId: created.id, phaseType: 'HOLD', orderIndex: 2 },
      { expressionId: created.id, phaseType: 'RECOVERY', orderIndex: 3 },
    ]);

    const service = new ExpressionKnowledgeService({
      repository: createRepositoryFromLoader(loadedFixtureLoader()),
      userExpressions: port,
    });
    const view = service.getUserExpression(created.id);
    expect(view).toMatchObject({
      scope: 'USER',
      name: { default: 'Integration smile' },
      editable: true,
      tier: null,
    });
    expect(view.phases?.map((phase) => phase.phaseType)).toEqual([
      'ONSET',
      'PEAK',
      'HOLD',
      'RECOVERY',
    ]);
    expect(view.auReferences).toEqual([{ auNumber: 'AU12', canonicalStatus: 'NOT_READY' }]);
    expect(service.listUserExpressions().map((item) => item.ref)).toEqual([
      { scope: 'USER', id: created.id },
    ]);
    expect(service.listExpressions()).toHaveLength(4);
  });
});
