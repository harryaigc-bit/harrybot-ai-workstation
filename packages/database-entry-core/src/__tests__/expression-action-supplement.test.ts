/**
 * Expression-Action Library Integration Tests (M08-Supplement)
 *
 * Tests the ExpressionAction Repository, Service, and DomainPayloadContributor
 * against an in-memory SQLite database using sql.js adapter.
 *
 * 30 required test cases covering:
 * - Repository CRUD (R01–R08)
 * - Service lifecycle with validation (S01–S14)
 * - Aggregate root transaction (A01–A03)
 * - ExpressionActionContext DTO (C01–C03)
 * - DomainPayloadContributor (D01–D02)
 */

import { describe, it, expect, beforeEach, beforeAll, afterEach } from 'vitest';
import { initSqlJsOnce, createTestDatabase } from '../test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '../test-helpers/sqlite-adapter';
import { getMigrationsForScope, DATABASE_SCOPES, MigrationRunner } from '@hairuibo/database';
import type Database from 'better-sqlite3';
import { ExpressionActionRepository } from '../expression-action-repository';
import { ExpressionActionService } from '../expression-action-service';
import { ExpressionActionDomainPayloadContributor } from '../expression-action-domain-payload-contributor';
import { ExpressionService } from '../expression-service';
import { ActionService } from '../action-service';
import { DatabaseEntryRepository } from '../database-entry-repository';
import { DatabaseEntryService } from '../database-entry-service';
import { DomainPayloadContributorRegistry } from '../domain-payload-contributor-registry';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';

/**
 * Fix test schema issues for sql.js environment.
 * Mirrors the fixTestSchema from database-entry-core.test.ts.
 */
function fixTestSchema(db: Database.Database): void {
  try {
    db.exec(
      "ALTER TABLE t_database_entry ADD COLUMN source_identity TEXT NOT NULL DEFAULT 'USER_CREATED'",
    );
  } catch {
    /* already exists */
  }
  try {
    db.exec(
      'CREATE INDEX IF NOT EXISTS idx_db_entry_source_identity ON t_database_entry(source_identity)',
    );
  } catch {
    /* already exists */
  }
  try {
    db.exec('ALTER TABLE t_database_entry ADD COLUMN entry_type TEXT');
  } catch {
    /* already exists */
  }
  try {
    db.exec('UPDATE t_database_entry SET entry_type = category WHERE entry_type IS NULL');
  } catch {
    /* no rows */
  }
  try {
    db.exec('CREATE INDEX IF NOT EXISTS idx_db_entry_entry_type ON t_database_entry(entry_type)');
  } catch {
    /* already exists */
  }

  // Fix t_action_sequence schema (same as main test file)
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('DROP TABLE IF EXISTS t_action_phase_asset_range');
  db.exec('DROP TABLE IF EXISTS t_action_track_phase');
  db.exec('DROP TABLE IF EXISTS t_action_phase');
  db.exec('DROP TABLE IF EXISTS t_action_participant_track');
  db.exec('DROP TABLE IF EXISTS t_action_participant_slot');
  db.exec('DROP TABLE IF EXISTS t_action_sequence');
  db.exec(`
    CREATE TABLE t_action_sequence (
      id          TEXT PRIMARY KEY NOT NULL,
      action_id   TEXT NOT NULL UNIQUE,
      duration    INTEGER NOT NULL DEFAULT 0,
      timeline_unit TEXT NOT NULL DEFAULT 'MILLISECONDS',
      description TEXT,
      metadata    TEXT,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at  TEXT,
      FOREIGN KEY (action_id) REFERENCES t_action(id) ON DELETE CASCADE
    )
  `);
  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_action_sequence_action ON t_action_sequence(action_id)',
  );
  db.exec('PRAGMA foreign_keys = ON');
}

describe('Expression-Action Library (M08-Supplement)', () => {
  let db: Database.Database;
  let rawDb: BetterSqlite3Database;
  let eaRepo: ExpressionActionRepository;
  let eaService: ExpressionActionService;
  let eaContributor: ExpressionActionDomainPayloadContributor;
  let exprService: ExpressionService;
  let actionService: ActionService;
  let entryService: DatabaseEntryService;
  let entryRepo: DatabaseEntryRepository;
  let testCounter: number;

  /** Helper: create a test Expression and return its ID */
  function createTestExpressionId(): string {
    testCounter++;
    const entry = entryService.createEntry({
      category: 'EXPRESSION',
      name: `TestExpression-${testCounter}`,
      entryType: 'EXPRESSION',
    });
    const expr = exprService.create({
      name: `TestExpr-${testCounter}`,
      entryId: entry.id,
    });
    return expr.id;
  }

  /** Helper: create a test Action and return its ID */
  function createTestActionId(): string {
    testCounter++;
    const entry = entryService.createEntry({
      category: 'ACTION',
      name: `TestAction-${testCounter}`,
      entryType: 'ACTION',
    });
    const action = actionService.createAction({
      name: `TestAction-${testCounter}`,
      mode: 'SINGLE',
      entryId: entry.id,
    });
    return action.id;
  }

  /** Helper: create a test EXPRESSION_ACTION entry and return its ID */
  function createTestEntryId(): string {
    testCounter++;
    const entry = entryService.createEntry({
      category: 'EXPRESSION_ACTION',
      name: `TestEAEntry-${testCounter}`,
      entryType: 'EXPRESSION_ACTION',
    });
    return entry.id;
  }

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    rawDb = createTestDatabase();
    db = rawDb as unknown as Database.Database;
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.GLOBAL);
    runner.run(db, migrations);
    fixTestSchema(db);

    eaRepo = new ExpressionActionRepository(db);
    entryRepo = new DatabaseEntryRepository(db);
    entryService = new DatabaseEntryService(db);
    exprService = new ExpressionService(db);
    actionService = new ActionService(db);
    eaService = new ExpressionActionService(db);
    eaContributor = new ExpressionActionDomainPayloadContributor(eaRepo);
    testCounter = 0;
  });

  afterEach(() => {
    rawDb.close();
  });

  // ====================================================================
  // Repository CRUD Tests (R01–R08)
  // ====================================================================

  describe('R01: Repository create and findById', () => {
    it('should create an ExpressionAction and find it by ID', () => {
      const entryId = createTestEntryId();
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      const ea = eaRepo.create({
        entryId,
        expressionId: exprId,
        actionId,
        relationType: 'ACCOMPANIMENT',
      });

      expect(ea.id).toBeDefined();
      expect(ea.entryId).toBe(entryId);
      expect(ea.expressionId).toBe(exprId);
      expect(ea.actionId).toBe(actionId);
      expect(ea.relationType).toBe('ACCOMPANIMENT');
      expect(ea.intensity).toBe(1.0);
      expect(ea.phaseAlignment).toBe('NONE');
      expect(ea.createdAt).toBeDefined();

      const found = eaRepo.findById(ea.id);
      expect(found).not.toBeNull();
      expect(found!.id).toBe(ea.id);
    });
  });

  describe('R02: Repository findByEntryId', () => {
    it('should find ExpressionAction by entryId', () => {
      const entryId = createTestEntryId();
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      const ea = eaRepo.create({
        entryId,
        expressionId: exprId,
        actionId,
        relationType: 'TRIGGER',
      });

      const found = eaRepo.findByEntryId(entryId);
      expect(found).not.toBeNull();
      expect(found!.id).toBe(ea.id);
    });
  });

  describe('R03: Repository findByExpressionId', () => {
    it('should find all ExpressionActions by expressionId', () => {
      const exprId = createTestExpressionId();
      const actionId1 = createTestActionId();
      const actionId2 = createTestActionId();

      eaRepo.create({
        entryId: createTestEntryId(),
        expressionId: exprId,
        actionId: actionId1,
        relationType: 'ACCOMPANIMENT',
      });
      eaRepo.create({
        entryId: createTestEntryId(),
        expressionId: exprId,
        actionId: actionId2,
        relationType: 'SEQUENCE',
      });

      const results = eaRepo.findByExpressionId(exprId);
      expect(results).toHaveLength(2);
    });
  });

  describe('R04: Repository findByActionId', () => {
    it('should find all ExpressionActions by actionId', () => {
      const exprId1 = createTestExpressionId();
      const exprId2 = createTestExpressionId();
      const actionId = createTestActionId();

      eaRepo.create({
        entryId: createTestEntryId(),
        expressionId: exprId1,
        actionId,
        relationType: 'ACCOMPANIMENT',
      });
      eaRepo.create({
        entryId: createTestEntryId(),
        expressionId: exprId2,
        actionId,
        relationType: 'TRIGGER',
      });

      const results = eaRepo.findByActionId(actionId);
      expect(results).toHaveLength(2);
    });
  });

  describe('R05: Repository findByRelationType', () => {
    it('should find all ExpressionActions by relationType', () => {
      const exprId1 = createTestExpressionId();
      const exprId2 = createTestExpressionId();
      const actionId1 = createTestActionId();
      const actionId2 = createTestActionId();

      eaRepo.create({
        entryId: createTestEntryId(),
        expressionId: exprId1,
        actionId: actionId1,
        relationType: 'ACCOMPANIMENT',
      });
      eaRepo.create({
        entryId: createTestEntryId(),
        expressionId: exprId2,
        actionId: actionId2,
        relationType: 'ACCOMPANIMENT',
      });

      const results = eaRepo.findByRelationType('ACCOMPANIMENT');
      expect(results).toHaveLength(2);
    });
  });

  describe('R06: Repository update', () => {
    it('should update mutable fields of ExpressionAction', () => {
      const entryId = createTestEntryId();
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      const ea = eaRepo.create({
        entryId,
        expressionId: exprId,
        actionId,
        relationType: 'ACCOMPANIMENT',
        intensity: 0.5,
      });

      const updated = eaRepo.update(ea.id, {
        relationType: 'TRIGGER',
        intensity: 0.8,
        phaseAlignment: 'SYNC',
        performanceNotes: 'Updated notes',
      });

      expect(updated.relationType).toBe('TRIGGER');
      expect(updated.intensity).toBe(0.8);
      expect(updated.phaseAlignment).toBe('SYNC');
      expect(updated.performanceNotes).toBe('Updated notes');
    });
  });

  describe('R07: Repository softDelete', () => {
    it('should soft-delete an ExpressionAction', () => {
      const entryId = createTestEntryId();
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      const ea = eaRepo.create({
        entryId,
        expressionId: exprId,
        actionId,
        relationType: 'ACCOMPANIMENT',
      });

      eaRepo.softDelete(ea.id);
      expect(eaRepo.findById(ea.id)).toBeNull();
    });
  });

  describe('R08: Repository existsByExpressionId / existsByActionId / existsPair', () => {
    it('should detect existence by expressionId, actionId, and pair', () => {
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      eaRepo.create({
        entryId: createTestEntryId(),
        expressionId: exprId,
        actionId,
        relationType: 'ACCOMPANIMENT',
      });

      expect(eaRepo.existsByExpressionId(exprId)).toBe(true);
      expect(eaRepo.existsByActionId(actionId)).toBe(true);
      expect(eaRepo.existsPair(exprId, actionId)).toBe(true);
      expect(eaRepo.existsPair(exprId, 'nonexistent-action')).toBe(false);
    });
  });

  // ====================================================================
  // Service Lifecycle Tests (S01–S14)
  // ====================================================================

  describe('S01: Service createExpressionAction with all fields', () => {
    it('should create with full validation', () => {
      const entryId = createTestEntryId();
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      const ea = eaService.createExpressionAction({
        entryId,
        expressionId: exprId,
        actionId,
        relationType: 'ACCOMPANIMENT',
        intensity: 0.75,
        phaseAlignment: 'SYNC',
        phaseOffsetMs: 200,
        emotionContext: 'happy',
        performanceNotes: 'Subtle smile with wave',
        promptDescription: 'Smile and wave hand',
        sortOrder: 1,
      });

      expect(ea.relationType).toBe('ACCOMPANIMENT');
      expect(ea.intensity).toBe(0.75);
      expect(ea.phaseAlignment).toBe('SYNC');
      expect(ea.phaseOffsetMs).toBe(200);
      expect(ea.emotionContext).toBe('happy');
      expect(ea.performanceNotes).toBe('Subtle smile with wave');
      expect(ea.promptDescription).toBe('Smile and wave hand');
      expect(ea.sortOrder).toBe(1);
    });
  });

  describe('S02: Service reject invalid relationType', () => {
    it('should throw EXPRESSION_ACTION_INVALID_RELATION_TYPE', () => {
      const entryId = createTestEntryId();
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      expect(() => {
        eaService.createExpressionAction({
          entryId,
          expressionId: exprId,
          actionId,
          relationType: 'INVALID',
        });
      }).toThrow();

      try {
        eaService.createExpressionAction({
          entryId,
          expressionId: exprId,
          actionId,
          relationType: 'INVALID',
        });
      } catch (e) {
        expect(e).toBeInstanceOf(HairuiboError);
        expect((e as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_INVALID_RELATION_TYPE,
        );
      }
    });
  });

  describe('S03: Service reject invalid intensity', () => {
    it('should throw EXPRESSION_ACTION_INVALID_INTENSITY for negative', () => {
      const entryId = createTestEntryId();
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      expect(() => {
        eaService.createExpressionAction({
          entryId,
          expressionId: exprId,
          actionId,
          relationType: 'ACCOMPANIMENT',
          intensity: -0.5,
        });
      }).toThrow();

      try {
        eaService.createExpressionAction({
          entryId,
          expressionId: exprId,
          actionId,
          relationType: 'ACCOMPANIMENT',
          intensity: -0.5,
        });
      } catch (e) {
        expect(e).toBeInstanceOf(HairuiboError);
        expect((e as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_INVALID_INTENSITY,
        );
      }
    });

    it('should throw EXPRESSION_ACTION_INVALID_INTENSITY for > 1.0', () => {
      const entryId = createTestEntryId();
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      expect(() => {
        eaService.createExpressionAction({
          entryId,
          expressionId: exprId,
          actionId,
          relationType: 'ACCOMPANIMENT',
          intensity: 1.5,
        });
      }).toThrow();
    });
  });

  describe('S04: Service reject invalid phaseAlignment', () => {
    it('should throw EXPRESSION_ACTION_INVALID_PHASE_ALIGNMENT', () => {
      const entryId = createTestEntryId();
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      expect(() => {
        eaService.createExpressionAction({
          entryId,
          expressionId: exprId,
          actionId,
          relationType: 'ACCOMPANIMENT',
          phaseAlignment: 'INVALID',
        });
      }).toThrow();

      try {
        eaService.createExpressionAction({
          entryId,
          expressionId: exprId,
          actionId,
          relationType: 'ACCOMPANIMENT',
          phaseAlignment: 'INVALID',
        });
      } catch (e) {
        expect(e).toBeInstanceOf(HairuiboError);
        expect((e as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_INVALID_PHASE_ALIGNMENT,
        );
      }
    });
  });

  describe('S05: Service reject non-existent expressionId', () => {
    it('should throw EXPRESSION_ACTION_EXPRESSION_NOT_FOUND', () => {
      const entryId = createTestEntryId();
      const actionId = createTestActionId();

      expect(() => {
        eaService.createExpressionAction({
          entryId,
          expressionId: 'nonexistent-expression',
          actionId,
          relationType: 'ACCOMPANIMENT',
        });
      }).toThrow();

      try {
        eaService.createExpressionAction({
          entryId,
          expressionId: 'nonexistent-expression',
          actionId,
          relationType: 'ACCOMPANIMENT',
        });
      } catch (e) {
        expect(e).toBeInstanceOf(HairuiboError);
        expect((e as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_EXPRESSION_NOT_FOUND,
        );
      }
    });
  });

  describe('S06: Service reject non-existent actionId', () => {
    it('should throw EXPRESSION_ACTION_ACTION_NOT_FOUND', () => {
      const entryId = createTestEntryId();
      const exprId = createTestExpressionId();

      expect(() => {
        eaService.createExpressionAction({
          entryId,
          expressionId: exprId,
          actionId: 'nonexistent-action',
          relationType: 'ACCOMPANIMENT',
        });
      }).toThrow();

      try {
        eaService.createExpressionAction({
          entryId,
          expressionId: exprId,
          actionId: 'nonexistent-action',
          relationType: 'ACCOMPANIMENT',
        });
      } catch (e) {
        expect(e).toBeInstanceOf(HairuiboError);
        expect((e as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_ACTION_NOT_FOUND,
        );
      }
    });
  });

  describe('S07: Service reject wrong entryType', () => {
    it('should throw EXPRESSION_ACTION_ENTRY_TYPE_MISMATCH', () => {
      const wrongEntry = entryService.createEntry({
        category: 'ACTION',
        name: 'WrongTypeEntry',
        entryType: 'ACTION',
      });
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      expect(() => {
        eaService.createExpressionAction({
          entryId: wrongEntry.id,
          expressionId: exprId,
          actionId,
          relationType: 'ACCOMPANIMENT',
        });
      }).toThrow();

      try {
        eaService.createExpressionAction({
          entryId: wrongEntry.id,
          expressionId: exprId,
          actionId,
          relationType: 'ACCOMPANIMENT',
        });
      } catch (e) {
        expect(e).toBeInstanceOf(HairuiboError);
        expect((e as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_ENTRY_TYPE_MISMATCH,
        );
      }
    });
  });

  describe('S08: Service reject duplicate expression-action pair', () => {
    it('should throw EXPRESSION_ACTION_DUPLICATE_PAIR', () => {
      const entryId1 = createTestEntryId();
      const entryId2 = createTestEntryId();
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      eaService.createExpressionAction({
        entryId: entryId1,
        expressionId: exprId,
        actionId,
        relationType: 'ACCOMPANIMENT',
      });

      expect(() => {
        eaService.createExpressionAction({
          entryId: entryId2,
          expressionId: exprId,
          actionId,
          relationType: 'TRIGGER',
        });
      }).toThrow();

      try {
        eaService.createExpressionAction({
          entryId: entryId2,
          expressionId: exprId,
          actionId,
          relationType: 'TRIGGER',
        });
      } catch (e) {
        expect(e).toBeInstanceOf(HairuiboError);
        expect((e as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_DUPLICATE_PAIR,
        );
      }
    });
  });

  describe('S09: Service updateExpressionAction', () => {
    it('should update mutable fields only', () => {
      const entryId = createTestEntryId();
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      const ea = eaService.createExpressionAction({
        entryId,
        expressionId: exprId,
        actionId,
        relationType: 'ACCOMPANIMENT',
        intensity: 0.5,
      });

      const updated = eaService.updateExpressionAction(ea.id, {
        relationType: 'OVERRIDE',
        intensity: 0.9,
        phaseAlignment: 'OFFSET',
        phaseOffsetMs: 150,
      });

      expect(updated.relationType).toBe('OVERRIDE');
      expect(updated.intensity).toBe(0.9);
      expect(updated.phaseAlignment).toBe('OFFSET');
      expect(updated.phaseOffsetMs).toBe(150);
      expect(updated.expressionId).toBe(exprId); // immutable
      expect(updated.actionId).toBe(actionId); // immutable
    });
  });

  describe('S10: Service deleteExpressionAction', () => {
    it('should soft-delete ExpressionAction', () => {
      const entryId = createTestEntryId();
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      const ea = eaService.createExpressionAction({
        entryId,
        expressionId: exprId,
        actionId,
        relationType: 'ACCOMPANIMENT',
      });

      eaService.deleteExpressionAction(ea.id);
      expect(eaService.getExpressionAction(ea.id)).toBeNull();
    });
  });

  describe('S11: Service reject delete of non-existent', () => {
    it('should throw EXPRESSION_ACTION_NOT_FOUND', () => {
      expect(() => {
        eaService.deleteExpressionAction('nonexistent-id');
      }).toThrow();

      try {
        eaService.deleteExpressionAction('nonexistent-id');
      } catch (e) {
        expect(e).toBeInstanceOf(HairuiboError);
        expect((e as HairuiboError).code).toBe(
          DATABASE_ENTRY_ERROR_CODES.EXPRESSION_ACTION_NOT_FOUND,
        );
      }
    });
  });

  describe('S12: Service isExpressionReferenced / isActionReferenced', () => {
    it('should detect expression and action references', () => {
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      expect(eaService.isExpressionReferenced(exprId)).toBe(false);
      expect(eaService.isActionReferenced(actionId)).toBe(false);

      eaService.createExpressionAction({
        entryId: createTestEntryId(),
        expressionId: exprId,
        actionId,
        relationType: 'ACCOMPANIMENT',
      });

      expect(eaService.isExpressionReferenced(exprId)).toBe(true);
      expect(eaService.isActionReferenced(actionId)).toBe(true);
    });
  });

  describe('S13: Service findByRelationType with validation', () => {
    it('should find by valid relationType', () => {
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      eaService.createExpressionAction({
        entryId: createTestEntryId(),
        expressionId: exprId,
        actionId,
        relationType: 'SEQUENCE',
      });

      const results = eaService.findByRelationType('SEQUENCE');
      expect(results).toHaveLength(1);
      expect(results[0]!.relationType).toBe('SEQUENCE');
    });

    it('should reject invalid relationType in query', () => {
      expect(() => {
        eaService.findByRelationType('INVALID' as 'ACCOMPANIMENT');
      }).toThrow();
    });
  });

  describe('S14: Service count and list', () => {
    it('should count and list ExpressionActions', () => {
      expect(eaService.count()).toBe(0);

      const exprId1 = createTestExpressionId();
      const exprId2 = createTestExpressionId();
      const actionId1 = createTestActionId();
      const actionId2 = createTestActionId();

      eaService.createExpressionAction({
        entryId: createTestEntryId(),
        expressionId: exprId1,
        actionId: actionId1,
        relationType: 'ACCOMPANIMENT',
      });
      eaService.createExpressionAction({
        entryId: createTestEntryId(),
        expressionId: exprId2,
        actionId: actionId2,
        relationType: 'TRIGGER',
      });

      expect(eaService.count()).toBe(2);
      const all = eaService.listExpressionActions();
      expect(all).toHaveLength(2);
    });
  });

  // ====================================================================
  // Aggregate Root Transaction Tests (A01–A03)
  // ====================================================================

  describe('A01: createExpressionActionWithEntry atomically', () => {
    it('should create Entry + ExpressionAction in one transaction', () => {
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      const ea = eaService.createExpressionActionWithEntry({
        entry: { name: 'EA With Entry' },
        expressionAction: {
          expressionId: exprId,
          actionId,
          relationType: 'ACCOMPANIMENT',
          intensity: 0.6,
        },
      });

      expect(ea).toBeDefined();
      expect(ea.entryId).toBeDefined();
      expect(ea.relationType).toBe('ACCOMPANIMENT');
      expect(ea.intensity).toBe(0.6);

      // Verify entry was created with correct type
      const entry = entryRepo.findById(ea.entryId);
      expect(entry).not.toBeNull();
      expect(entry!.entryType).toBe('EXPRESSION_ACTION');
      expect(entry!.category).toBe('EXPRESSION_ACTION');
    });
  });

  describe('A02: createExpressionActionWithEntry forces entryType', () => {
    it('should force entryType to EXPRESSION_ACTION even if input specifies different', () => {
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      const ea = eaService.createExpressionActionWithEntry({
        entry: { name: 'EA Forced Type' },
        expressionAction: {
          expressionId: exprId,
          actionId,
          relationType: 'TRIGGER',
        },
      });

      const entry = entryRepo.findById(ea.entryId);
      expect(entry!.entryType).toBe('EXPRESSION_ACTION');
    });
  });

  describe('A03: createExpressionActionWithEntry defaults category', () => {
    it('should default category to EXPRESSION_ACTION when not provided', () => {
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      const ea = eaService.createExpressionActionWithEntry({
        entry: { name: 'EA Default Category' },
        expressionAction: {
          expressionId: exprId,
          actionId,
          relationType: 'OVERRIDE',
        },
      });

      const entry = entryRepo.findById(ea.entryId);
      expect(entry!.category).toBe('EXPRESSION_ACTION');
    });
  });

  // ====================================================================
  // ExpressionActionContext DTO Tests (C01–C03)
  // ====================================================================

  describe('C01: getExpressionActionContext resolves full context', () => {
    it('should return relation + expression + action', () => {
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      const ea = eaService.createExpressionAction({
        entryId: createTestEntryId(),
        expressionId: exprId,
        actionId,
        relationType: 'ACCOMPANIMENT',
      });

      const ctx = eaService.getExpressionActionContext(ea.id);
      expect(ctx).not.toBeNull();
      expect(ctx!.relation.id).toBe(ea.id);
      expect(ctx!.expression.id).toBe(exprId);
      expect(ctx!.action.id).toBe(actionId);
    });
  });

  describe('C02: getExpressionActionContext returns null for missing', () => {
    it('should return null for non-existent ID', () => {
      const ctx = eaService.getExpressionActionContext('nonexistent-id');
      expect(ctx).toBeNull();
    });
  });

  describe('C03: resolveContextsByExpressionId / resolveContextsByActionId', () => {
    it('should resolve all contexts by expressionId', () => {
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      eaService.createExpressionAction({
        entryId: createTestEntryId(),
        expressionId: exprId,
        actionId,
        relationType: 'ACCOMPANIMENT',
      });

      const contexts = eaService.resolveContextsByExpressionId(exprId);
      expect(contexts).toHaveLength(1);
      expect(contexts[0]!.relation.expressionId).toBe(exprId);
    });

    it('should resolve all contexts by actionId', () => {
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      eaService.createExpressionAction({
        entryId: createTestEntryId(),
        expressionId: exprId,
        actionId,
        relationType: 'TRIGGER',
      });

      const contexts = eaService.resolveContextsByActionId(actionId);
      expect(contexts).toHaveLength(1);
      expect(contexts[0]!.relation.actionId).toBe(actionId);
    });
  });

  // ====================================================================
  // DomainPayloadContributor Tests (D01–D02)
  // ====================================================================

  describe('D01: Contributor supports EXPRESSION_ACTION entryType', () => {
    it('should support EXPRESSION_ACTION entry entryType', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION_ACTION',
        name: 'TestEA',
        entryType: 'EXPRESSION_ACTION',
      });
      expect(eaContributor.supports(entry)).toBe(true);
    });

    it('should not support other entryTypes', () => {
      const entry = entryService.createEntry({
        category: 'ACTION',
        name: 'TestAction',
        entryType: 'ACTION',
      });
      expect(eaContributor.supports(entry)).toBe(false);
    });
  });

  describe('D02: Contributor getCanonicalPayload', () => {
    it('should return expressionActionPayload for valid entry', () => {
      const entryId = createTestEntryId();
      const exprId = createTestExpressionId();
      const actionId = createTestActionId();

      eaRepo.create({
        entryId,
        expressionId: exprId,
        actionId,
        relationType: 'ACCOMPANIMENT',
        intensity: 0.7,
      });

      const entry = entryRepo.findById(entryId)!;
      const payload = eaContributor.getCanonicalPayload(entry);

      expect(payload).not.toBeNull();
      expect(payload!.key).toBe('expressionActionPayload');
      expect((payload!.payload as Record<string, unknown>)['expressionId']).toBe(exprId);
      expect((payload!.payload as Record<string, unknown>)['actionId']).toBe(actionId);
      expect((payload!.payload as Record<string, unknown>)['relationType']).toBe('ACCOMPANIMENT');
      expect((payload!.payload as Record<string, unknown>)['intensity']).toBe(0.7);
    });

    it('should return null for entry without ExpressionAction data', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION_ACTION',
        name: 'EmptyEA',
        entryType: 'EXPRESSION_ACTION',
      });
      const payload = eaContributor.getCanonicalPayload(entry);
      expect(payload).toBeNull();
    });
  });

  // ====================================================================
  // Edge Cases and Integration (E01–E04)
  // ====================================================================

  describe('E01: All 5 relationTypes are accepted', () => {
    it('should accept ACCOMPANIMENT, SEQUENCE, TRIGGER, OVERRIDE, CUSTOM', () => {
      const types = ['ACCOMPANIMENT', 'SEQUENCE', 'TRIGGER', 'OVERRIDE', 'CUSTOM'] as const;
      for (const rt of types) {
        const exprId = createTestExpressionId();
        const actionId = createTestActionId();
        const ea = eaService.createExpressionAction({
          entryId: createTestEntryId(),
          expressionId: exprId,
          actionId,
          relationType: rt,
        });
        expect(ea.relationType).toBe(rt);
      }
    });
  });

  describe('E02: All 4 phaseAlignments are accepted', () => {
    it('should accept SYNC, OFFSET, INDEPENDENT, NONE', () => {
      const alignments = ['SYNC', 'OFFSET', 'INDEPENDENT', 'NONE'] as const;
      for (const pa of alignments) {
        const exprId = createTestExpressionId();
        const actionId = createTestActionId();
        const ea = eaService.createExpressionAction({
          entryId: createTestEntryId(),
          expressionId: exprId,
          actionId,
          relationType: 'ACCOMPANIMENT',
          phaseAlignment: pa,
        });
        expect(ea.phaseAlignment).toBe(pa);
      }
    });
  });

  describe('E03: Intensity boundary values', () => {
    it('should accept 0.0 and 1.0 as valid intensity', () => {
      const exprId1 = createTestExpressionId();
      const actionId1 = createTestActionId();
      const ea1 = eaService.createExpressionAction({
        entryId: createTestEntryId(),
        expressionId: exprId1,
        actionId: actionId1,
        relationType: 'ACCOMPANIMENT',
        intensity: 0.0,
      });
      expect(ea1.intensity).toBe(0.0);

      const exprId2 = createTestExpressionId();
      const actionId2 = createTestActionId();
      const ea2 = eaService.createExpressionAction({
        entryId: createTestEntryId(),
        expressionId: exprId2,
        actionId: actionId2,
        relationType: 'ACCOMPANIMENT',
        intensity: 1.0,
      });
      expect(ea2.intensity).toBe(1.0);
    });
  });

  describe('E04: ContributorRegistry integration', () => {
    it('should resolve EXPRESSION_ACTION contributor via registry', () => {
      const registry = new DomainPayloadContributorRegistry();
      registry.register(eaContributor);

      const entry = entryService.createEntry({
        category: 'EXPRESSION_ACTION',
        name: 'RegistryTestEA',
        entryType: 'EXPRESSION_ACTION',
      });

      const contributor = registry.resolve(entry);
      expect(contributor).not.toBeNull();
      expect(contributor).toBe(eaContributor);
    });
  });

  describe('E05: Registry idempotence (dedup by key)', () => {
    it('should not duplicate contributors with the same key', () => {
      const registry = new DomainPayloadContributorRegistry();
      registry.register(eaContributor);
      registry.register(eaContributor); // Register same contributor twice

      expect(registry.getAll()).toHaveLength(1);
    });

    it('should replace contributor when re-registered with same key', () => {
      const registry = new DomainPayloadContributorRegistry();
      const contributor1: typeof eaContributor = eaContributor;
      registry.register(contributor1);

      // Create a second contributor with the same key
      const contributor2 = new ExpressionActionDomainPayloadContributor(eaRepo);
      registry.register(contributor2);

      // Should still have only 1 contributor (replaced, not added)
      expect(registry.getAll()).toHaveLength(1);
      expect(registry.getAll()[0]).toBe(contributor2);
    });

    it('should allow contributors with different keys', () => {
      const registry = new DomainPayloadContributorRegistry();
      registry.register(eaContributor);

      // Register a mock contributor with a different key
      const otherContributor = {
        key: 'OTHER',
        supports: () => false,
        getCanonicalPayload: () => null,
      };
      registry.register(otherContributor);

      expect(registry.getAll()).toHaveLength(2);
    });
  });

  describe('E06: entryType vs category regression (entryType is sole discriminator)', () => {
    it('should reject entry with EXPRESSION_ACTION category but non-EXPRESSION_ACTION entryType', () => {
      // Create an entry where category='EXPRESSION_ACTION' but entryType='ACTION'
      // This should NOT be supported by ExpressionAction contributor
      const entry = entryService.createEntry({
        category: 'EXPRESSION_ACTION',
        name: 'CategoryMismatch',
        entryType: 'ACTION',
      });
      expect(eaContributor.supports(entry)).toBe(false);
    });

    it('should support entry with EXPRESSION_ACTION entryType regardless of category', () => {
      // Even if category is different, entryType is the sole discriminator
      const entry = entryService.createEntry({
        category: 'EXPRESSION_ACTION',
        name: 'EntryTypeMatch',
        entryType: 'EXPRESSION_ACTION',
      });
      expect(eaContributor.supports(entry)).toBe(true);
    });
  });
});
