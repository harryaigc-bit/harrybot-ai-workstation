/**
 * Delete Guard Service Tests (M08-A33)
 *
 * Tests the unified DeleteGuardService with formal Reference Graph semantics.
 * Key distinction: OWNED_CHILD (cascade, not blocking) vs EXTERNAL_CONSUMER (blocking).
 *
 * Test cases:
 * - G01–G06: getReferenceGraph returns correct graph for each entity type
 * - E01–E04: checkEntryDeleteGuard (BUILTIN, OFFICIAL, owned children, bindings)
 * - X01–X04: checkExpressionDeleteGuard (owned children, char refs, expr-action refs)
 * - A01–A03: checkActionDeleteGuard (owned children, expr-action refs)
 * - F01–F03: checkFACSExtensionSetDeleteGuard (owned items, expression refs)
 * - D01–D02: checkDialogueCaseDeleteGuard (owned children only)
 * - T01–T02: checkSceneTemplateDeleteGuard (owned children only)
 */

import { describe, it, expect, beforeEach, beforeAll, afterEach } from 'vitest';
import { initSqlJsOnce, createTestDatabase } from '../test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '../test-helpers/sqlite-adapter';
import { getMigrationsForScope, DATABASE_SCOPES, MigrationRunner } from '@hairuibo/database';
import type Database from 'better-sqlite3';
import { DeleteGuardService } from '../delete-guard-service';
import { DatabaseEntryService } from '../database-entry-service';
import { ExpressionService } from '../expression-service';
import { ActionService } from '../action-service';
import { FACSExtensionService } from '../facs-extension-service';
import { DialogueCaseService } from '../dialogue-case-service';
import { ExpressionAURepository } from '../expression-au-repository';
import { CharacterExpressionReferenceRepository } from '../character-expression-reference-repository';
import { ActionAssetReferenceRepository } from '../action-asset-reference-repository';
import { ExpressionActionRepository } from '../expression-action-repository';
import { GlobalSceneTemplateRepository } from '../global-scene-template-repository';
import { TemplateSpatialAnchorRepository } from '../template-spatial-anchor-repository';
import { HairuiboError } from '@hairuibo/error-codes';

/**
 * Comprehensive schema fix for sql.js test environment.
 * Mirrors the fixTestSchema from a32-database-import.test.ts.
 */
function fixTestSchema(db: Database.Database): void {
  // t_database_entry: A07+ columns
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

  // t_database_entry_version
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS t_database_entry_version (
      id TEXT PRIMARY KEY NOT NULL, entry_id TEXT NOT NULL, version_number INTEGER NOT NULL,
      checksum TEXT NOT NULL, source_version TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_by TEXT, source TEXT, metadata TEXT,
      FOREIGN KEY (entry_id) REFERENCES t_database_entry(id) ON DELETE CASCADE)`);
    db.exec(
      'CREATE INDEX IF NOT EXISTS idx_db_entry_version_entry ON t_database_entry_version(entry_id)',
    );
    db.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_db_entry_version_entry_num ON t_database_entry_version(entry_id, version_number)',
    );
  } catch {}

  // t_database_entry_tag
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS t_database_entry_tag (
      id TEXT PRIMARY KEY NOT NULL, entry_id TEXT NOT NULL, tag TEXT NOT NULL,
      namespace TEXT NOT NULL DEFAULT 'default', created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (entry_id) REFERENCES t_database_entry(id) ON DELETE CASCADE)`);
    db.exec('CREATE INDEX IF NOT EXISTS idx_db_entry_tag_entry ON t_database_entry_tag(entry_id)');
  } catch {}

  // t_database_entry_asset_ref
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS t_database_entry_asset_ref (
      id TEXT PRIMARY KEY NOT NULL, entry_id TEXT NOT NULL, asset_entry_id TEXT NOT NULL,
      relationship_type TEXT NOT NULL, label TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (entry_id) REFERENCES t_database_entry(id) ON DELETE CASCADE)`);
    db.exec(
      'CREATE INDEX IF NOT EXISTS idx_db_entry_asset_ref_entry ON t_database_entry_asset_ref(entry_id)',
    );
  } catch {}

  // t_expression: A11 extended fields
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

  // t_action: A13 extended fields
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

  // t_dialogue_case: A16 domain fields — recreate with correct schema (no name column)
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
  db.exec('PRAGMA foreign_keys = ON');

  // t_global_scene_template: A25 extended fields
  try {
    db.exec('ALTER TABLE t_global_scene_template ADD COLUMN entry_id TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_global_scene_template ADD COLUMN architecture TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_global_scene_template ADD COLUMN spatial_structure_json TEXT');
  } catch {}
  try {
    db.exec('ALTER TABLE t_global_scene_template ADD COLUMN base_environment_json TEXT');
  } catch {}

  // Fix t_action_sequence schema (sql.js doesn't have the A14 columns)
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

describe('Delete Guard Service (M08-A33)', () => {
  let db: Database.Database;
  let rawDb: BetterSqlite3Database;
  let guardService: DeleteGuardService;
  let entryService: DatabaseEntryService;
  let exprService: ExpressionService;
  let actionService: ActionService;
  let facsService: FACSExtensionService;
  let dialogueService: DialogueCaseService;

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

    guardService = new DeleteGuardService(db);
    entryService = new DatabaseEntryService(db);
    exprService = new ExpressionService(db);
    actionService = new ActionService(db);
    facsService = new FACSExtensionService(db);
    dialogueService = new DialogueCaseService(db);
  });

  afterEach(() => {
    rawDb.close();
  });

  // ====================================================================
  // G01–G06: getReferenceGraph
  // ====================================================================

  describe('G01: getReferenceGraph for DATABASE_ENTRY', () => {
    it('should return graph with owned children and external consumers', () => {
      const graph = guardService.getReferenceGraph('DATABASE_ENTRY');
      expect(graph.targetType).toBe('DATABASE_ENTRY');
      expect(graph.ownedChildren.length).toBeGreaterThan(0);
      expect(graph.externalConsumers.length).toBeGreaterThan(0);
      expect(graph.externalConsumers.some((e) => e.consumerType === 'WORKSCOPE_BINDING')).toBe(
        true,
      );
    });
  });

  describe('G02: getReferenceGraph for EXPRESSION', () => {
    it('should return graph with AU/Phase external consumers', () => {
      const graph = guardService.getReferenceGraph('EXPRESSION');
      expect(graph.targetType).toBe('EXPRESSION');
      expect(graph.ownedChildren.some((c) => c.childType === 'EXPRESSION_AU')).toBe(true);
      expect(
        graph.externalConsumers.some((e) => e.consumerType === 'CHARACTER_EXPRESSION_REFERENCE'),
      ).toBe(true);
      expect(graph.externalConsumers.some((e) => e.consumerType === 'EXPRESSION_ACTION')).toBe(
        true,
      );
    });
  });

  describe('G03: getReferenceGraph for ACTION', () => {
    it('should return graph with ExpressionAction external consumer', () => {
      const graph = guardService.getReferenceGraph('ACTION');
      expect(graph.targetType).toBe('ACTION');
      expect(graph.externalConsumers.some((e) => e.consumerType === 'EXPRESSION_ACTION')).toBe(
        true,
      );
    });
  });

  describe('G04: getReferenceGraph for FACS_EXTENSION_SET', () => {
    it('should return graph with Expression external consumer', () => {
      const graph = guardService.getReferenceGraph('FACS_EXTENSION_SET');
      expect(graph.targetType).toBe('FACS_EXTENSION_SET');
      expect(graph.externalConsumers.some((e) => e.consumerType === 'EXPRESSION')).toBe(true);
    });
  });

  describe('G05: getReferenceGraph for DIALOGUE_CASE', () => {
    it('should return graph with no external consumers', () => {
      const graph = guardService.getReferenceGraph('DIALOGUE_CASE');
      expect(graph.targetType).toBe('DIALOGUE_CASE');
      expect(graph.ownedChildren.length).toBeGreaterThan(0);
      expect(graph.externalConsumers.length).toBe(0);
    });
  });

  describe('G06: getReferenceGraph for GLOBAL_SCENE_TEMPLATE', () => {
    it('should return graph with no external consumers', () => {
      const graph = guardService.getReferenceGraph('GLOBAL_SCENE_TEMPLATE');
      expect(graph.targetType).toBe('GLOBAL_SCENE_TEMPLATE');
      expect(graph.ownedChildren.length).toBeGreaterThan(0);
      expect(graph.externalConsumers.length).toBe(0);
    });
  });

  // ====================================================================
  // E01–E04: checkEntryDeleteGuard
  // ====================================================================

  describe('E01: BUILTIN entry cannot be deleted or archived', () => {
    it('should block delete and archive for BUILTIN entry', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'BuiltinEntry',
        isBuiltIn: 1,
        entryType: 'EXPRESSION',
      });
      const result = guardService.checkEntryDeleteGuard(entry.id);
      expect(result.canDelete).toBe(false);
      expect(result.canArchive).toBe(false);
      expect(result.reasons.length).toBeGreaterThan(0);
    });
  });

  describe('E02: OFFICIAL entry cannot be deleted but can be archived', () => {
    it('should block delete but allow archive for OFFICIAL entry', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'OfficialEntry',
        entryType: 'EXPRESSION',
      });
      db.prepare("UPDATE t_database_entry SET source_identity = 'OFFICIAL' WHERE id = ?").run(
        entry.id,
      );
      const result = guardService.checkEntryDeleteGuard(entry.id);
      expect(result.canDelete).toBe(false);
      expect(result.canArchive).toBe(true);
      expect(result.reasons.some((r) => r.includes('OFFICIAL'))).toBe(true);
    });
  });

  describe('E03: USER_CREATED entry with no bindings can be deleted', () => {
    it('should allow delete for entry with no external consumers', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'UserEntry',
        entryType: 'EXPRESSION',
      });
      const result = guardService.checkEntryDeleteGuard(entry.id);
      expect(result.canDelete).toBe(true);
      expect(result.canArchive).toBe(true);
      expect(result.externalConsumers.length).toBe(0);
    });
  });

  describe('E04: Entry with owned children reports them as informational', () => {
    it('should list owned children but still allow delete', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'EntryWithTags',
        entryType: 'EXPRESSION',
      });
      entryService.addTag({ entryId: entry.id, tag: 'test-tag' });
      const result = guardService.checkEntryDeleteGuard(entry.id);
      expect(result.canDelete).toBe(true);
      expect(result.ownedChildren.some((c) => c.sourceType === 'DATABASE_ENTRY_TAG')).toBe(true);
      expect(result.ownedChildren.every((c) => c.category === 'OWNED_CHILD')).toBe(true);
    });
  });

  // ====================================================================
  // X01–X04: checkExpressionDeleteGuard
  // ====================================================================

  describe('X01: Expression with no external consumers can be deleted', () => {
    it('should allow delete for expression with no char/ea refs', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'ExprEntry',
        entryType: 'EXPRESSION',
      });
      const expr = exprService.create({ name: 'TestExpr', entryId: entry.id });
      const result = guardService.checkExpressionDeleteGuard(expr.id);
      expect(result.canDelete).toBe(true);
      expect(result.externalConsumers.length).toBe(0);
    });
  });

  describe('X02: Expression with owned children reports them', () => {
    it('should report AU as owned children', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'ExprWithAU',
        entryType: 'EXPRESSION',
      });
      const expr = exprService.create({ name: 'TestExpr', entryId: entry.id });
      const auRepo = new ExpressionAURepository(db);
      auRepo.create({ expressionId: expr.id, auNumber: '1', intensity: 0.5 });
      const result = guardService.checkExpressionDeleteGuard(expr.id);
      expect(result.canDelete).toBe(true);
      expect(result.ownedChildren.some((c) => c.sourceType === 'EXPRESSION_AU')).toBe(true);
    });
  });

  describe('X03: Expression referenced by CharacterExpressionReference cannot be deleted', () => {
    it('should block delete when char expression ref exists', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'ExprWithCharRef',
        entryType: 'EXPRESSION',
      });
      const expr = exprService.create({ name: 'TestExpr', entryId: entry.id });
      // Insert a character expression reference using the repository
      const charExprRefRepo = new CharacterExpressionReferenceRepository(db);
      charExprRefRepo.create({
        characterId: 'char-1',
        expressionId: expr.id,
        referenceRole: 'DEFAULT',
      });
      const result = guardService.checkExpressionDeleteGuard(expr.id);
      expect(result.canDelete).toBe(false);
      expect(
        result.externalConsumers.some((e) => e.sourceType === 'CHARACTER_EXPRESSION_REFERENCE'),
      ).toBe(true);
    });
  });

  describe('X04: Expression referenced by ExpressionAction cannot be deleted', () => {
    it('should block delete when expression-action ref exists', () => {
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'ExprWithEARef',
        entryType: 'EXPRESSION',
      });
      const expr = exprService.create({ name: 'TestExpr', entryId: entry.id });
      const actionEntry = entryService.createEntry({
        category: 'ACTION',
        name: 'ActionEntry',
        entryType: 'ACTION',
      });
      const action = actionService.createAction({
        name: 'TestAction',
        mode: 'SINGLE',
        entryId: actionEntry.id,
      });
      const eaRepo = new ExpressionActionRepository(db);
      const eaEntry = entryService.createEntry({
        category: 'EXPRESSION_ACTION',
        name: 'EAEntry',
        entryType: 'EXPRESSION_ACTION',
      });
      eaRepo.create({
        entryId: eaEntry.id,
        expressionId: expr.id,
        actionId: action.id,
        relationType: 'CO_OCCUR',
        phaseAlignment: 'SIMULTANEOUS',
      });
      const result = guardService.checkExpressionDeleteGuard(expr.id);
      expect(result.canDelete).toBe(false);
      expect(result.externalConsumers.some((e) => e.sourceType === 'EXPRESSION_ACTION')).toBe(true);
    });
  });

  // ====================================================================
  // A01–A03: checkActionDeleteGuard
  // ====================================================================

  describe('A01: Action with no external consumers can be deleted', () => {
    it('should allow delete for action with no expression-action refs', () => {
      const entry = entryService.createEntry({
        category: 'ACTION',
        name: 'ActionEntry',
        entryType: 'ACTION',
      });
      const action = actionService.createAction({
        name: 'TestAction',
        mode: 'SINGLE',
        entryId: entry.id,
      });
      const result = guardService.checkActionDeleteGuard(action.id);
      expect(result.canDelete).toBe(true);
    });
  });

  describe('A02: Action with owned children reports them', () => {
    it('should report asset refs as owned children', () => {
      const entry = entryService.createEntry({
        category: 'ACTION',
        name: 'ActionWithAssets',
        entryType: 'ACTION',
      });
      const action = actionService.createAction({
        name: 'TestAction',
        mode: 'SINGLE',
        entryId: entry.id,
      });
      const assetRefRepo = new ActionAssetReferenceRepository(db);
      assetRefRepo.create({
        actionId: action.id,
        assetId: 'asset-1',
        role: 'ACTION_REFERENCE',
      });
      const result = guardService.checkActionDeleteGuard(action.id);
      expect(result.canDelete).toBe(true);
      expect(result.ownedChildren.some((c) => c.sourceType === 'ACTION_ASSET_REFERENCE')).toBe(
        true,
      );
    });
  });

  describe('A03: Action referenced by ExpressionAction cannot be deleted', () => {
    it('should block delete when expression-action ref exists', () => {
      const entry = entryService.createEntry({
        category: 'ACTION',
        name: 'ActionBlocked',
        entryType: 'ACTION',
      });
      const action = actionService.createAction({
        name: 'TestAction',
        mode: 'SINGLE',
        entryId: entry.id,
      });
      const exprEntry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'ExprEntry',
        entryType: 'EXPRESSION',
      });
      const expr = exprService.create({ name: 'TestExpr', entryId: exprEntry.id });
      const eaRepo = new ExpressionActionRepository(db);
      const eaEntry = entryService.createEntry({
        category: 'EXPRESSION_ACTION',
        name: 'EAEntry',
        entryType: 'EXPRESSION_ACTION',
      });
      eaRepo.create({
        entryId: eaEntry.id,
        expressionId: expr.id,
        actionId: action.id,
        relationType: 'CO_OCCUR',
        phaseAlignment: 'SIMULTANEOUS',
      });
      const result = guardService.checkActionDeleteGuard(action.id);
      expect(result.canDelete).toBe(false);
      expect(result.externalConsumers.some((e) => e.sourceType === 'EXPRESSION_ACTION')).toBe(true);
    });
  });

  // ====================================================================
  // F01–F03: checkFACSExtensionSetDeleteGuard
  // ====================================================================

  describe('F01: FACSExtensionSet with no expression refs can be deleted', () => {
    it('should allow delete when no expressions reference it', () => {
      const extSet = facsService.createExtensionSet({ name: 'TestExtSet' });
      const result = guardService.checkFACSExtensionSetDeleteGuard(extSet.id);
      expect(result.canDelete).toBe(true);
    });
  });

  describe('F02: FACSExtensionSet with owned items reports them', () => {
    it('should report items as owned children', () => {
      const extSet = facsService.createExtensionSet({ name: 'ExtSetWithItems' });
      // Use CUSTOM mode to avoid canonical FACS validation
      facsService.createExtensionItem({
        extensionSetId: extSet.id,
        mode: 'CUSTOM',
        customAuNumber: 'C01',
        name: 'Test Custom Item',
      });
      const result = guardService.checkFACSExtensionSetDeleteGuard(extSet.id);
      expect(result.canDelete).toBe(true);
      expect(result.ownedChildren.some((c) => c.sourceType === 'FACS_EXTENSION_ITEM')).toBe(true);
    });
  });

  describe('F03: FACSExtensionSet referenced by Expression cannot be deleted', () => {
    it('should block delete when expression references extension set', () => {
      const extSet = facsService.createExtensionSet({ name: 'ReferencedExtSet' });
      const entry = entryService.createEntry({
        category: 'EXPRESSION',
        name: 'ExprRefExtSet',
        entryType: 'EXPRESSION',
      });
      exprService.create({ name: 'TestExpr', entryId: entry.id, extensionSetId: extSet.id });
      const result = guardService.checkFACSExtensionSetDeleteGuard(extSet.id);
      expect(result.canDelete).toBe(false);
      expect(result.externalConsumers.some((e) => e.sourceType === 'EXPRESSION')).toBe(true);
    });
  });

  // ====================================================================
  // D01–D02: checkDialogueCaseDeleteGuard
  // ====================================================================

  describe('D01: DialogueCase always can be deleted', () => {
    it('should allow delete (no external consumers)', () => {
      const entry = entryService.createEntry({
        category: 'DIALOGUE',
        name: 'DialogueEntry',
        entryType: 'DIALOGUE',
      });
      const dc = dialogueService.createDialogueCase({
        entryId: entry.id,
        sourceType: 'IMPROVISED',
      });
      const result = guardService.checkDialogueCaseDeleteGuard(dc.id);
      expect(result.canDelete).toBe(true);
      expect(result.externalConsumers.length).toBe(0);
    });
  });

  describe('D02: DialogueCase with turns reports owned children', () => {
    it('should report turns as owned children', () => {
      const entry = entryService.createEntry({
        category: 'DIALOGUE',
        name: 'DialogueWithTurns',
        entryType: 'DIALOGUE',
      });
      const dc = dialogueService.createDialogueCase({
        entryId: entry.id,
        sourceType: 'IMPROVISED',
      });
      // Add a participant slot first
      const slot = dialogueService.addParticipantSlot({
        dialogueCaseId: dc.id,
        slotId: 'slot-a',
        label: 'Speaker A',
        role: 'SPEAKER',
      });
      // Then add a turn referencing the slot
      dialogueService.addTurn({
        dialogueCaseId: dc.id,
        index: 1,
        speakerSlotId: slot.slotId,
        text: 'Hello',
      });
      const result = guardService.checkDialogueCaseDeleteGuard(dc.id);
      expect(result.canDelete).toBe(true);
      expect(result.ownedChildren.some((c) => c.sourceType === 'DIALOGUE_TURN')).toBe(true);
    });
  });

  // ====================================================================
  // T01–T02: checkSceneTemplateDeleteGuard
  // ====================================================================

  describe('T01: GlobalSceneTemplate always can be deleted', () => {
    it('should allow delete (no external consumers)', () => {
      const entry = entryService.createEntry({
        category: 'SCENE_TEMPLATE',
        name: 'TemplateEntry',
        entryType: 'SCENE_TEMPLATE',
      });
      const tmplRepo = new GlobalSceneTemplateRepository(db);
      const tmpl = tmplRepo.create({ entryId: entry.id, name: 'TestTemplate' });
      const result = guardService.checkSceneTemplateDeleteGuard(tmpl.id);
      expect(result.canDelete).toBe(true);
      expect(result.externalConsumers.length).toBe(0);
    });
  });

  describe('T02: GlobalSceneTemplate with anchors reports owned children', () => {
    it('should report anchors as owned children', () => {
      const entry = entryService.createEntry({
        category: 'SCENE_TEMPLATE',
        name: 'TemplateWithAnchors',
        entryType: 'SCENE_TEMPLATE',
      });
      const tmplRepo = new GlobalSceneTemplateRepository(db);
      const tmpl = tmplRepo.create({ entryId: entry.id, name: 'TestTemplate' });
      const anchorRepo = new TemplateSpatialAnchorRepository(db);
      anchorRepo.create({
        templateId: tmpl.id,
        type: 'CAMERA',
        name: 'Test Anchor',
        positionX: 0,
        positionY: 0,
        positionZ: 0,
      });
      const result = guardService.checkSceneTemplateDeleteGuard(tmpl.id);
      expect(result.canDelete).toBe(true);
      expect(result.ownedChildren.some((c) => c.sourceType === 'TEMPLATE_SPATIAL_ANCHOR')).toBe(
        true,
      );
    });
  });

  // ====================================================================
  // Error handling
  // ====================================================================

  describe('Error: non-existent entity throws HairuiboError', () => {
    it('should throw for non-existent entry', () => {
      expect(() => guardService.checkEntryDeleteGuard('non-existent-id')).toThrow(HairuiboError);
    });

    it('should throw for non-existent expression', () => {
      expect(() => guardService.checkExpressionDeleteGuard('non-existent-id')).toThrow(
        HairuiboError,
      );
    });

    it('should throw for non-existent action', () => {
      expect(() => guardService.checkActionDeleteGuard('non-existent-id')).toThrow(HairuiboError);
    });

    it('should throw for non-existent FACS extension set', () => {
      expect(() => guardService.checkFACSExtensionSetDeleteGuard('non-existent-id')).toThrow(
        HairuiboError,
      );
    });

    it('should throw for non-existent dialogue case', () => {
      expect(() => guardService.checkDialogueCaseDeleteGuard('non-existent-id')).toThrow(
        HairuiboError,
      );
    });

    it('should throw for non-existent scene template', () => {
      expect(() => guardService.checkSceneTemplateDeleteGuard('non-existent-id')).toThrow(
        HairuiboError,
      );
    });
  });
});
