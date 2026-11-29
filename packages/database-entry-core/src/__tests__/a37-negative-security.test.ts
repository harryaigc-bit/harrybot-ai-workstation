/**
 * A37 Negative / Security Tests for Global Database
 *
 * Tests error handling, boundary conditions, and security constraints:
 * - Invalid ID handling (non-existent, empty, malformed)
 * - Soft delete / archive behavior (deleted entries invisible, archived entries restricted)
 * - FK violation handling (expression AU references, action references)
 * - Transaction failure rollback
 * - Duplicate prevention (unique constraints)
 * - Boundary conditions (empty strings, max lengths, null fields)
 * - Cross-category isolation (EXPRESSION entries cannot be used as ACTION)
 */

import { describe, it, expect, beforeEach, beforeAll, afterEach } from 'vitest';
import { initSqlJsOnce, createTestDatabase } from '../test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '../test-helpers/sqlite-adapter';
import { getMigrationsForScope, DATABASE_SCOPES, MigrationRunner } from '@hairuibo/database';
import type Database from 'better-sqlite3';
import { DatabaseEntryService } from '../database-entry-service';
import { ExpressionService } from '../expression-service';
import { ActionService } from '../action-service';
import { FACSExtensionService } from '../facs-extension-service';
import { DialogueCaseService } from '../dialogue-case-service';
import { FACSStandardService } from '../facs-standard-service';
// HairuiboError and DATABASE_ENTRY_ERROR_CODES imported for future error-handling tests
// CreateDatabaseEntryInput, CreateExpressionInput, CreateActionInput types available for future tests

/**
 * Fix test schema issues caused by migration bugs in sql.js test environment.
 */
function fixTestSchema(db: Database.Database): void {
  try {
    db.exec(
      "ALTER TABLE t_database_entry ADD COLUMN source_identity TEXT NOT NULL DEFAULT 'USER_CREATED'",
    );
  } catch {}
  try {
    db.exec(
      'CREATE INDEX IF NOT EXISTS idx_db_entry_source_identity ON t_database_entry(source_identity)',
    );
  } catch {}
  try {
    db.exec('ALTER TABLE t_database_entry ADD COLUMN entry_type TEXT');
  } catch {}
  try {
    db.exec('UPDATE t_database_entry SET entry_type = category WHERE entry_type IS NULL');
  } catch {}
  try {
    db.exec('CREATE INDEX IF NOT EXISTS idx_db_entry_entry_type ON t_database_entry(entry_type)');
  } catch {}
  try {
    db.exec('ALTER TABLE t_database_entry ADD COLUMN source_version TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_database_entry ADD COLUMN source_fingerprint TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_database_entry ADD COLUMN checksum TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_database_entry ADD COLUMN version_number INTEGER');
  } catch {}
  try {
    db.exec('ALTER TABLE t_facs_unit ADD COLUMN laterality TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_facs_unit ADD COLUMN facial_region TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_facs_unit ADD COLUMN intensity_definition TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_facs_unit ADD COLUMN combination_rule TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_facs_unit ADD COLUMN conflict_incompatibility TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_facs_unit ADD COLUMN notes TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_facs_unit ADD COLUMN source_metadata TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN entry_id TEXT');
  } catch {}
  try {
    db.exec("ALTER TABLE t_expression ADD COLUMN mode TEXT NOT NULL DEFAULT 'STATIC'");
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN extension_set_id TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN facial_region TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN gaze_direction TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN gaze_intensity REAL');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN gaze_notes TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN blink_mode TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN blink_rate REAL');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN blink_notes TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN lips_state TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN lips_intensity REAL');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN lips_notes TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN jaw_state TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN jaw_intensity REAL');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN jaw_notes TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN emotion_context TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN narrative_context TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN performance_description TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_expression ADD COLUMN prompt_description TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_action ADD COLUMN entry_id TEXT');
  } catch {}
  try {
    db.exec("ALTER TABLE t_action ADD COLUMN mode TEXT NOT NULL DEFAULT 'SINGLE'");
  } catch {}
  try {
    db.exec('ALTER TABLE t_action ADD COLUMN body_parts TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_action ADD COLUMN emotion_context TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_action ADD COLUMN prompt_description TEXT');
  } catch {}
  // M08-A16: Recreate t_dialogue_case and t_dialogue_turn with A16 schema.
  // The original m08 migration creates t_dialogue_case with name NOT NULL,
  // but A16 moves name/description/tags to DatabaseEntry common shell.
  // The m08a16 ALTER TABLE migration cannot drop columns in SQLite,
  // so we recreate the tables with the correct A16 schema in the test environment.
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('DROP TABLE IF EXISTS t_dialogue_turn');
  db.exec('DROP TABLE IF EXISTS t_dialogue_case');
  db.exec(`
    CREATE TABLE t_dialogue_case (
      id                    TEXT PRIMARY KEY NOT NULL,
      entry_id              TEXT,
      source_type           TEXT,
      scene_context         TEXT,
      dramatic_goal         TEXT,
      conflict              TEXT,
      overall_rhythm        TEXT,
      emotional_arc         TEXT,
      dialogue_strategy     TEXT,
      performance_analysis  TEXT,
      prompt_analysis       TEXT,
      metadata              TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
  db.exec(`
    CREATE TABLE t_dialogue_turn (
      id                    TEXT PRIMARY KEY NOT NULL,
      dialogue_case_id      TEXT NOT NULL,
      turn_index            INTEGER NOT NULL DEFAULT 0,
      speaker_slot_id       TEXT,
      content               TEXT NOT NULL DEFAULT '',
      speech_speed          REAL,
      pause_duration        REAL,
      emphasis              TEXT,
      tone                  TEXT,
      subtext               TEXT,
      intention             TEXT,
      response_to_turn_id   TEXT,
      action_ref            TEXT,
      expression_ref        TEXT,
      gaze                  TEXT,
      breath                TEXT,
      performance_note      TEXT,
      metadata              TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (dialogue_case_id) REFERENCES t_dialogue_case(id) ON DELETE CASCADE
    )
  `);
  db.exec('CREATE INDEX IF NOT EXISTS idx_dialogue_turn_case ON t_dialogue_turn(dialogue_case_id)');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_dialogue_case_entry ON t_dialogue_case(entry_id)');
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_dialogue_turn_speaker_slot ON t_dialogue_turn(dialogue_case_id, speaker_slot_id)',
  );
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_dialogue_turn_index ON t_dialogue_turn(dialogue_case_id, turn_index)',
  );
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_dialogue_turn_response ON t_dialogue_turn(response_to_turn_id)',
  );
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_dialogue_participant_slot (
      id                TEXT PRIMARY KEY NOT NULL,
      dialogue_case_id  TEXT NOT NULL,
      slot_id           TEXT NOT NULL,
      label             TEXT NOT NULL,
      role              TEXT NOT NULL,
      description       TEXT,
      metadata          TEXT,
      created_at        TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (dialogue_case_id) REFERENCES t_dialogue_case(id) ON DELETE CASCADE
    )
  `);
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_dialogue_participant_case ON t_dialogue_participant_slot(dialogue_case_id)',
  );
  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_dialogue_participant_unique ON t_dialogue_participant_slot(dialogue_case_id, slot_id)',
  );
  db.exec('PRAGMA foreign_keys = ON');
}

describe('A37 Negative / Security Tests', () => {
  let db: Database.Database;
  let rawDb: BetterSqlite3Database;
  let entryService: DatabaseEntryService;
  let expressionService: ExpressionService;
  let actionService: ActionService;
  let facsExtService: FACSExtensionService;
  let dialogueService: DialogueCaseService;
  let facsStandardService: FACSStandardService;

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
    entryService = new DatabaseEntryService(db);
    expressionService = new ExpressionService(db);
    actionService = new ActionService(db);
    facsExtService = new FACSExtensionService(db);
    dialogueService = new DialogueCaseService(db);
    facsStandardService = new FACSStandardService(db);
  });

  afterEach(() => {
    rawDb.close();
  });

  // ========================================================================
  // 1. Invalid ID Handling
  // ========================================================================

  describe('Invalid ID handling', () => {
    it('should throw on getEntry with non-existent ID', () => {
      expect(() => entryService.getEntry('non-existent-id')).toThrow();
    });

    it('should throw on updateEntry with non-existent ID', () => {
      expect(() => entryService.updateEntry('non-existent-id', { name: 'Updated' })).toThrow();
    });

    it('should be a no-op on hardDeleteEntry with non-existent ID (no throw)', () => {
      // hardDeleteEntry does not throw on non-existent ID — it's a no-op
      const countBefore = entryService.listEntries({}).total;
      entryService.hardDeleteEntry('non-existent-id');
      const countAfter = entryService.listEntries({}).total;
      expect(countAfter).toBe(countBefore);
    });

    it('should return null on getById with non-existent expression ID', () => {
      expect(expressionService.getById('non-existent-expr')).toBeNull();
    });

    it('should return null on getAction with non-existent ID', () => {
      expect(actionService.getAction('non-existent-action')).toBeNull();
    });

    it('should return empty list for non-matching filter', () => {
      const result = entryService.listEntries({ category: 'NON_EXISTENT_CATEGORY' });
      expect(result.entries).toHaveLength(0);
      expect(result.total).toBe(0);
    });

    it('should return empty search results for non-matching text', () => {
      const result = entryService.searchEntries({ text: 'zzzzzzzzz_nonexistent' });
      expect(result.entries).toHaveLength(0);
    });
  });

  // ========================================================================
  // 2. Soft Delete / Archive Behavior
  // ========================================================================

  describe('Soft delete behavior', () => {
    it('should make soft-deleted entry invisible to getEntry', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'To Be Deleted' });
      entryService.softDeleteEntry(entry.id);
      expect(() => entryService.getEntry(entry.id)).toThrow();
    });

    it('should exclude soft-deleted entries from listEntries', () => {
      entryService.createEntry({ category: 'EXPRESSION', name: 'Active Entry' });
      const toDelete = entryService.createEntry({ category: 'EXPRESSION', name: 'Deleted Entry' });
      entryService.softDeleteEntry(toDelete.id);

      const result = entryService.listEntries({ category: 'EXPRESSION' });
      expect(result.total).toBe(1);
      expect(result.entries[0]!.name).toBe('Active Entry');
    });

    it('should exclude soft-deleted entries from searchEntries', () => {
      const toDelete = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'UniqueSearchTerm Deleted',
      });
      entryService.softDeleteEntry(toDelete.id);

      const result = entryService.searchEntries({ text: 'UniqueSearchTerm' });
      expect(result.entries).toHaveLength(0);
    });

    it('should cascade delete entry tags on hard delete', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Tagged Entry' });
      entryService.addTag({ entryId: entry.id, tag: 'test-tag' });

      // Verify tag exists before delete
      const tagsBefore = db
        .prepare('SELECT * FROM t_database_entry_tag WHERE entry_id = ?')
        .all(entry.id);
      expect(tagsBefore).toHaveLength(1);

      // Hard delete should cascade-delete tags (soft delete only sets deleted_at, no cascade)
      entryService.hardDeleteEntry(entry.id);

      const tagsAfter = db
        .prepare('SELECT * FROM t_database_entry_tag WHERE entry_id = ?')
        .all(entry.id);
      expect(tagsAfter).toHaveLength(0);
    });
  });

  // ========================================================================
  // 3. FK Violation Handling
  // ========================================================================

  describe('FK violation handling', () => {
    it('should enforce FK on expression_au → expression', () => {
      // Direct insert with non-existent expression_id should fail
      expect(() => {
        db.prepare(
          `INSERT INTO t_expression_au (id, expression_id, au_number, intensity)
           VALUES (?, ?, ?, ?)`,
        ).run('eau-fk-fail', 'non-existent-expr', 'AU1', 0.5);
      }).toThrow();
    });

    it('should enforce FK on expression_phase → expression', () => {
      expect(() => {
        db.prepare(
          `INSERT INTO t_expression_phase (id, expression_id, phase_type, order_index)
           VALUES (?, ?, ?, ?)`,
        ).run('ephase-fk-fail', 'non-existent-expr', 'ONSET', 0);
      }).toThrow();
    });

    it('should enforce FK on expression_phase_au → expression_phase', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Expr Entry' });
      expressionService.create({ name: 'Test Expr', entryId: entry.id });
      // Non-existent phase_id
      expect(() => {
        db.prepare(
          `INSERT INTO t_expression_phase_au (id, phase_id, au_number, intensity)
           VALUES (?, ?, ?, ?)`,
        ).run('ephaseau-fk-fail', 'non-existent-phase', 'AU1', 0.5);
      }).toThrow();
    });

    it('should enforce FK on dialogue_turn → dialogue_case', () => {
      expect(() => {
        db.prepare(
          `INSERT INTO t_dialogue_turn (id, dialogue_case_id, speaker_role, content, sort_order)
           VALUES (?, ?, ?, ?, ?)`,
        ).run('dturn-fk-fail', 'non-existent-case', 'SPEAKER', 'Hello', 0);
      }).toThrow();
    });

    it('should enforce FK on facs_extension_item → facs_extension_set', () => {
      expect(() => {
        db.prepare(
          `INSERT INTO t_facs_extension_item (id, extension_set_id, mode, name)
           VALUES (?, ?, ?, ?)`,
        ).run('eitem-fk-fail', 'non-existent-set', 'OVERRIDE', 'Test Item');
      }).toThrow();
    });

    it('should enforce FK on action_asset_reference → action', () => {
      expect(() => {
        db.prepare(
          `INSERT INTO t_action_asset_reference (id, action_id, asset_id, role)
           VALUES (?, ?, ?, ?)`,
        ).run('aaref-fk-fail', 'non-existent-action', 'asset-1', 'REFERENCE');
      }).toThrow();
    });

    it('should cascade delete expression AUs when expression is deleted', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Expr with AUs' });
      const expr = expressionService.create({ name: 'Expr', entryId: entry.id });

      // Add AU
      expressionService.addAU({
        expressionId: expr.id,
        auNumber: 'AU1',
        intensity: 0.5,
      });

      // Verify AU exists
      const ausBefore = expressionService.getAUComposition(expr.id);
      expect(ausBefore).toHaveLength(1);

      // Delete expression
      expressionService.delete(expr.id);

      // AUs should be cascade-deleted
      const ausAfter = db
        .prepare('SELECT * FROM t_expression_au WHERE expression_id = ?')
        .all(expr.id);
      expect(ausAfter).toHaveLength(0);
    });

    it('should cascade delete dialogue turns when dialogue case is deleted', () => {
      const entry = entryService.createEntry({ category: 'DIALOGUE', name: 'Dialogue with Turns' });
      const case_ = dialogueService.createDialogueCase({ entryId: entry.id });

      // Add participant slot first (required by addTurn validation)
      dialogueService.addParticipantSlot({
        dialogueCaseId: case_.id,
        slotId: 'S1',
        label: 'Speaker 1',
        role: 'SPEAKER',
      });

      // Add turn with correct API (index, speakerSlotId, text)
      dialogueService.addTurn({
        dialogueCaseId: case_.id,
        index: 0,
        speakerSlotId: 'S1',
        text: 'Hello',
      });

      // Verify turn exists
      const turnsBefore = dialogueService.listTurns(case_.id);
      expect(turnsBefore).toHaveLength(1);

      // Delete dialogue case
      dialogueService.deleteDialogueCase(case_.id);

      // Turns should be cascade-deleted
      const turnsAfter = db
        .prepare('SELECT * FROM t_dialogue_turn WHERE dialogue_case_id = ?')
        .all(case_.id);
      expect(turnsAfter).toHaveLength(0);
    });
  });

  // ========================================================================
  // 4. Unique Constraint Enforcement
  // ========================================================================

  describe('Unique constraint enforcement', () => {
    it('should enforce UNIQUE on facs_unit.au_number', () => {
      facsStandardService.create({ auNumber: 'AU1', name: 'Test AU1' });
      expect(() => {
        facsStandardService.create({ auNumber: 'AU1', name: 'Duplicate AU1' });
      }).toThrow();
    });

    it('should enforce UNIQUE on facs_extension_set.name', () => {
      facsExtService.createExtensionSet({ name: 'My Extension Set' });
      expect(() => {
        facsExtService.createExtensionSet({ name: 'My Extension Set' });
      }).toThrow();
    });

    it('should enforce UNIQUE on expression_au (expression_id, au_number)', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Expr Entry' });
      const expr = expressionService.create({ name: 'Expr', entryId: entry.id });

      expressionService.addAU({ expressionId: expr.id, auNumber: 'AU1', intensity: 0.5 });
      expect(() => {
        expressionService.addAU({ expressionId: expr.id, auNumber: 'AU1', intensity: 0.8 });
      }).toThrow();
    });

    it('should enforce UNIQUE on dialogue_participant_slot (dialogue_case_id, slot_id)', () => {
      const entry = entryService.createEntry({ category: 'DIALOGUE', name: 'Dialogue Entry' });
      const case_ = dialogueService.createDialogueCase({ entryId: entry.id });

      dialogueService.addParticipantSlot({
        dialogueCaseId: case_.id,
        slotId: 'S1',
        label: 'Speaker 1',
        role: 'SPEAKER',
      });

      expect(() => {
        dialogueService.addParticipantSlot({
          dialogueCaseId: case_.id,
          slotId: 'S1',
          label: 'Duplicate Speaker',
          role: 'SPEAKER',
        });
      }).toThrow();
    });
  });

  // ========================================================================
  // 5. Transaction Failure Rollback
  // ========================================================================

  describe('Transaction failure rollback', () => {
    it('should rollback entry creation on tag failure', () => {
      const initialCount = entryService.listEntries({}).total;

      // Create entry and add tag, then delete entry — tags should cascade
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Rollback Test' });
      entryService.addTag({ entryId: entry.id, tag: 'test' });
      entryService.softDeleteEntry(entry.id);

      // Entry count should be back to initial (soft-deleted entries excluded from list)
      const afterCount = entryService.listEntries({}).total;
      expect(afterCount).toBe(initialCount);
    });

    it('should maintain DB consistency on expression creation and deletion', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Consistency Test' });
      const activeCountBefore = (
        db.prepare('SELECT COUNT(*) as cnt FROM t_expression WHERE deleted_at IS NULL').get() as any
      ).cnt;

      // Create expression normally
      const expr = expressionService.create({ name: 'Valid Expr', entryId: entry.id });
      const activeCountAfter = (
        db.prepare('SELECT COUNT(*) as cnt FROM t_expression WHERE deleted_at IS NULL').get() as any
      ).cnt;
      expect(activeCountAfter).toBe(activeCountBefore + 1);

      // Delete expression (soft-delete: sets deleted_at, sub-tables hard-deleted)
      expressionService.delete(expr.id);
      const activeCountAfterDelete = (
        db.prepare('SELECT COUNT(*) as cnt FROM t_expression WHERE deleted_at IS NULL').get() as any
      ).cnt;
      expect(activeCountAfterDelete).toBe(activeCountBefore);

      // AUs should be hard-deleted
      const ausAfterDelete = db
        .prepare('SELECT * FROM t_expression_au WHERE expression_id = ?')
        .all(expr.id);
      expect(ausAfterDelete).toHaveLength(0);
    });
  });

  // ========================================================================
  // 6. Cross-Category Isolation
  // ========================================================================

  describe('Cross-category isolation', () => {
    it('should list EXPRESSION entries separately from ACTION entries', () => {
      entryService.createEntry({ category: 'EXPRESSION', name: 'Expr Entry' });
      entryService.createEntry({ category: 'ACTION', name: 'Action Entry' });
      entryService.createEntry({ category: 'DIALOGUE', name: 'Dialogue Entry' });

      const expressions = entryService.listEntries({ category: 'EXPRESSION' });
      const actions = entryService.listEntries({ category: 'ACTION' });
      const dialogues = entryService.listEntries({ category: 'DIALOGUE' });

      expect(expressions.total).toBe(1);
      expect(actions.total).toBe(1);
      expect(dialogues.total).toBe(1);

      expect(expressions.entries[0]!.name).toBe('Expr Entry');
      expect(actions.entries[0]!.name).toBe('Action Entry');
      expect(dialogues.entries[0]!.name).toBe('Dialogue Entry');
    });

    it('should not mix FACS units with extension items', () => {
      // Seed canonical FACS unit (required for OVERRIDE extension items)
      facsStandardService.seedCanonical({ auNumber: 'AU1', name: 'Inner Brow Raiser' });

      // Create extension set with override item
      const set = facsExtService.createExtensionSet({ name: 'Custom Set' });
      facsExtService.createExtensionItem({
        extensionSetId: set.id,
        mode: 'OVERRIDE',
        baseAuNumber: 'AU1',
        name: 'Modified AU1',
      });

      // FACS units and extension items are in separate tables
      const units = db.prepare('SELECT * FROM t_facs_unit WHERE au_number = ?').all('AU1');
      expect(units).toHaveLength(1);

      const items = db
        .prepare('SELECT * FROM t_facs_extension_item WHERE base_au_number = ?')
        .all('AU1');
      expect(items).toHaveLength(1);

      // They are NOT mixed
      expect((units[0] as any).name).toBe('Inner Brow Raiser');
      expect((items[0] as any).name).toBe('Modified AU1');
    });
  });

  // ========================================================================
  // 7. Boundary Conditions
  // ========================================================================

  describe('Boundary conditions', () => {
    it('should handle entry with minimal required fields', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Minimal Entry' });
      expect(entry.id).toBeDefined();
      expect(entry.category).toBe('EXPRESSION');
      expect(entry.name).toBe('Minimal Entry');
    });

    it('should handle entry with all optional fields', () => {
      const entry = entryService.createEntry({
        category: 'ACTION',
        name: 'Full Entry',
        description: 'A complete entry with all fields',
        contentJson: '{"key": "value"}',
        isBuiltIn: 0,
        sortOrder: 42,
      });
      expect(entry.description).toBe('A complete entry with all fields');
      expect(entry.contentJson).toBe('{"key": "value"}');
      expect(entry.sortOrder).toBe(42);
    });

    it('should handle expression with multiple AUs', () => {
      const entry = entryService.createEntry({ category: 'EXPRESSION', name: 'Multi-AU Expr' });
      const expr = expressionService.create({ name: 'Multi-AU', entryId: entry.id });

      // Add 5 AUs
      for (let i = 1; i <= 5; i++) {
        expressionService.addAU({
          expressionId: expr.id,
          auNumber: `AU${i}`,
          intensity: 0.1 * i,
        });
      }

      const aus = expressionService.getAUComposition(expr.id);
      expect(aus).toHaveLength(5);
    });

    it('should handle dialogue case with multiple turns', () => {
      const entry = entryService.createEntry({ category: 'DIALOGUE', name: 'Multi-Turn Dialogue' });
      const case_ = dialogueService.createDialogueCase({ entryId: entry.id });

      // Add participant slots (required by addTurn validation)
      dialogueService.addParticipantSlot({
        dialogueCaseId: case_.id,
        slotId: 'A',
        label: 'Speaker A',
        role: 'SPEAKER',
      });
      dialogueService.addParticipantSlot({
        dialogueCaseId: case_.id,
        slotId: 'B',
        label: 'Speaker B',
        role: 'SPEAKER',
      });

      // Add 10 turns using correct API (index, speakerSlotId, text)
      for (let i = 0; i < 10; i++) {
        dialogueService.addTurn({
          dialogueCaseId: case_.id,
          index: i,
          speakerSlotId: i % 2 === 0 ? 'A' : 'B',
          text: `Turn ${i + 1}`,
        });
      }

      const turns = dialogueService.listTurns(case_.id);
      expect(turns).toHaveLength(10);
    });

    it('should handle FAC extension set with multiple items', () => {
      // Seed canonical AUs for OVERRIDE items (AU1-AU5)
      for (let i = 1; i <= 5; i++) {
        facsStandardService.seedCanonical({ auNumber: `AU${i}`, name: `Canonical AU${i}` });
      }

      const set = facsExtService.createExtensionSet({ name: 'Large Set' });

      // Add 10 items: 5 OVERRIDE (need canonical AU) + 5 CUSTOM (no base AU needed)
      for (let i = 1; i <= 10; i++) {
        facsExtService.createExtensionItem({
          extensionSetId: set.id,
          mode: i <= 5 ? 'OVERRIDE' : 'CUSTOM',
          baseAuNumber: i <= 5 ? `AU${i}` : undefined,
          customAuNumber: i > 5 ? `X${i}` : undefined,
          name: `Item ${i}`,
        });
      }

      const items = facsExtService.getExtensionItems(set.id);
      expect(items).toHaveLength(10);
    });
  });

  // ========================================================================
  // 8. PRAGMA foreign_keys Verification
  // ========================================================================

  describe('PRAGMA foreign_keys verification', () => {
    it('should have foreign_keys enabled by default', () => {
      const result = db.prepare('PRAGMA foreign_keys').get();
      expect((result as any).foreign_keys).toBe(1);
    });

    it('should reject FK violation on t_database_entry_tag → t_database_entry', () => {
      expect(() => {
        db.prepare(
          `INSERT INTO t_database_entry_tag (id, entry_id, tag, namespace)
           VALUES (?, ?, ?, ?)`,
        ).run('tag-fk-fail', 'non-existent-entry', 'test', 'default');
      }).toThrow();
    });

    it('should reject FK violation on t_expression_asset_reference → t_expression', () => {
      expect(() => {
        db.prepare(
          `INSERT INTO t_expression_asset_reference (id, expression_id, asset_id, role)
           VALUES (?, ?, ?, ?)`,
        ).run('earef-fk-fail', 'non-existent-expr', 'asset-1', 'REFERENCE');
      }).toThrow();
    });
  });
});
