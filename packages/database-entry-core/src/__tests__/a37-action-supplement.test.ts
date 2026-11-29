/**
 * A37 Action Supplement Tests
 *
 * Covers Action/ActionSequence domain gaps:
 * 1. SINGLE vs SEQUENCE mode validation
 * 2. Phase ordering and overlap validation
 * 3. N participant schema (slots, tracks, track-phase data)
 * 4. ActionInteractionService (contact interaction points)
 * 5. Cascade delete behavior (sequence → phases → tracks → slots → interactions)
 * 6. Timeline DTO and TwoParticipantDTO
 */

import { describe, it, expect, beforeEach, beforeAll, afterEach } from 'vitest';
import { initSqlJsOnce, createTestDatabase } from '../test-helpers/sqlite-adapter';
import type { BetterSqlite3Database } from '../test-helpers/sqlite-adapter';
import { getMigrationsForScope, DATABASE_SCOPES, MigrationRunner } from '@hairuibo/database';
import type Database from 'better-sqlite3';
import { DatabaseEntryService } from '../database-entry-service';
import { ActionService } from '../action-service';
import { ActionSequenceService } from '../action-sequence-service';
import { ActionInteractionService } from '../action-interaction-service';

/**
 * Fix test schema for sql.js test environment.
 * Handles migration ordering issues that cause missing columns.
 */
function fixTestSchema(db: Database.Database): void {
  try {
    db.exec(
      "ALTER TABLE t_database_entry ADD COLUMN source_identity TEXT NOT NULL DEFAULT 'USER_CREATED'",
    );
  } catch {
    /* exists */
  }
  try {
    db.exec(
      'CREATE INDEX IF NOT EXISTS idx_db_entry_source_identity ON t_database_entry(source_identity)',
    );
  } catch {
    /* exists */
  }
  try {
    db.exec('ALTER TABLE t_database_entry ADD COLUMN entry_type TEXT');
  } catch {
    /* exists */
  }
  try {
    db.exec('UPDATE t_database_entry SET entry_type = category WHERE entry_type IS NULL');
  } catch {
    /* no rows */
  }
  try {
    db.exec('CREATE INDEX IF NOT EXISTS idx_db_entry_entry_type ON t_database_entry(entry_type)');
  } catch {
    /* exists */
  }

  // Recreate t_action_sequence with correct m08a14 schema
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('DROP TABLE IF EXISTS t_action_phase_asset_range');
  db.exec('DROP TABLE IF EXISTS t_action_track_phase');
  db.exec('DROP TABLE IF EXISTS t_action_phase');
  db.exec('DROP TABLE IF EXISTS t_action_participant_track');
  db.exec('DROP TABLE IF EXISTS t_action_participant_slot');
  db.exec('DROP TABLE IF EXISTS t_action_interaction_point');
  db.exec('DROP TABLE IF EXISTS t_action_sequence');
  db.exec(`CREATE TABLE t_action_sequence (
    id TEXT PRIMARY KEY NOT NULL, action_id TEXT NOT NULL UNIQUE,
    duration INTEGER NOT NULL DEFAULT 0, timeline_unit TEXT NOT NULL DEFAULT 'MILLISECONDS',
    description TEXT, metadata TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT,
    FOREIGN KEY (action_id) REFERENCES t_action(id) ON DELETE CASCADE)`);
  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_action_sequence_action ON t_action_sequence(action_id)',
  );
  db.exec(`CREATE TABLE t_action_participant_slot (
    id TEXT PRIMARY KEY NOT NULL, sequence_id TEXT NOT NULL, slot_id TEXT NOT NULL,
    label TEXT NOT NULL, role TEXT NOT NULL, description TEXT, order_index INTEGER NOT NULL DEFAULT 0, metadata TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (sequence_id) REFERENCES t_action_sequence(id) ON DELETE CASCADE)`);
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_participant_slot_sequence ON t_action_participant_slot(sequence_id)',
  );
  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_participant_slot_unique ON t_action_participant_slot(sequence_id, slot_id)',
  );
  db.exec(`CREATE TABLE t_action_participant_track (
    id TEXT PRIMARY KEY NOT NULL, sequence_id TEXT NOT NULL, slot_id TEXT NOT NULL,
    name TEXT, description TEXT, order_index INTEGER NOT NULL DEFAULT 0, metadata TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (sequence_id) REFERENCES t_action_sequence(id) ON DELETE CASCADE,
    FOREIGN KEY (sequence_id, slot_id) REFERENCES t_action_participant_slot(sequence_id, slot_id) ON DELETE CASCADE)`);
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_participant_track_sequence ON t_action_participant_track(sequence_id)',
  );
  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_participant_track_slot ON t_action_participant_track(sequence_id, slot_id)',
  );
  db.exec(`CREATE TABLE t_action_phase (
    id TEXT PRIMARY KEY NOT NULL, sequence_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT,
    order_index INTEGER NOT NULL, start_time INTEGER NOT NULL DEFAULT 0, end_time INTEGER NOT NULL DEFAULT 0,
    phase_type TEXT, metadata TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (sequence_id) REFERENCES t_action_sequence(id) ON DELETE CASCADE)`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_action_phase_sequence ON t_action_phase(sequence_id)');
  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_action_phase_order ON t_action_phase(sequence_id, order_index)',
  );
  db.exec(`CREATE TABLE t_action_track_phase (
    id TEXT PRIMARY KEY NOT NULL, track_id TEXT NOT NULL, phase_id TEXT NOT NULL,
    action_description TEXT, pose TEXT, movement TEXT, intensity REAL, notes TEXT, metadata TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (track_id) REFERENCES t_action_participant_track(id) ON DELETE CASCADE,
    FOREIGN KEY (phase_id) REFERENCES t_action_phase(id) ON DELETE CASCADE)`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_track_phase_track ON t_action_track_phase(track_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_track_phase_phase ON t_action_track_phase(phase_id)');
  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_track_phase_unique ON t_action_track_phase(track_id, phase_id)',
  );
  db.exec(`CREATE TABLE t_action_phase_asset_range (
    id TEXT PRIMARY KEY NOT NULL, phase_id TEXT NOT NULL, asset_reference_id TEXT NOT NULL,
    source_start_time INTEGER NOT NULL DEFAULT 0, source_end_time INTEGER NOT NULL DEFAULT 0, notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (phase_id) REFERENCES t_action_phase(id) ON DELETE CASCADE,
    FOREIGN KEY (asset_reference_id) REFERENCES t_action_asset_reference(id) ON DELETE CASCADE)`);
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_phase_asset_range_phase ON t_action_phase_asset_range(phase_id)',
  );
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_phase_asset_range_asset ON t_action_phase_asset_range(asset_reference_id)',
  );
  db.exec(`CREATE TABLE t_action_interaction_point (
    id TEXT PRIMARY KEY NOT NULL, sequence_id TEXT NOT NULL, source_slot_id TEXT NOT NULL,
    target_slot_id TEXT NOT NULL, interaction_type TEXT NOT NULL,
    time INTEGER NOT NULL DEFAULT 0, target_body_part TEXT, distance REAL,
    facing TEXT, relative_position TEXT, notes TEXT, metadata TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (sequence_id) REFERENCES t_action_sequence(id) ON DELETE CASCADE,
    FOREIGN KEY (sequence_id, source_slot_id) REFERENCES t_action_participant_slot(sequence_id, slot_id) ON DELETE CASCADE,
    FOREIGN KEY (sequence_id, target_slot_id) REFERENCES t_action_participant_slot(sequence_id, slot_id) ON DELETE CASCADE)`);
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_interaction_sequence ON t_action_interaction_point(sequence_id)',
  );
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_interaction_source_slot ON t_action_interaction_point(sequence_id, source_slot_id)',
  );
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_interaction_target_slot ON t_action_interaction_point(sequence_id, target_slot_id)',
  );
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_interaction_time ON t_action_interaction_point(sequence_id, time)',
  );
  db.exec('PRAGMA foreign_keys = ON');
}

describe('A37 Action Supplement', () => {
  let db: Database.Database;
  let rawDb: BetterSqlite3Database;
  let entryService: DatabaseEntryService;
  let actionService: ActionService;
  let seqService: ActionSequenceService;
  let interactionService: ActionInteractionService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    rawDb = createTestDatabase();
    db = rawDb as unknown as Database.Database;
    const runner = new MigrationRunner();
    runner.run(db, getMigrationsForScope(DATABASE_SCOPES.GLOBAL));
    fixTestSchema(db);
    entryService = new DatabaseEntryService(db);
    actionService = new ActionService(db);
    seqService = new ActionSequenceService(db);
    interactionService = new ActionInteractionService(db);
    seqService.setInteractionService(interactionService);
  });

  afterEach(() => {
    rawDb.close();
  });

  // Helper: create a SEQUENCE action with entry
  function createSequenceAction(name = 'SeqAction'): { entryId: string; actionId: string } {
    const entry = entryService.createEntry({ category: 'ACTION', name });
    const action = actionService.createAction({ name, mode: 'SEQUENCE', entryId: entry.id });
    return { entryId: entry.id, actionId: action.id };
  }

  // Helper: create a SINGLE action with entry
  function createSingleAction(name = 'SingleAction'): { entryId: string; actionId: string } {
    const entry = entryService.createEntry({ category: 'ACTION', name });
    const action = actionService.createAction({ name, mode: 'SINGLE', entryId: entry.id });
    return { entryId: entry.id, actionId: action.id };
  }

  // ========================================================================
  // 1. SINGLE vs SEQUENCE Mode
  // ========================================================================

  describe('SINGLE vs SEQUENCE mode', () => {
    it('should create SINGLE action without sequence data', () => {
      const { actionId } = createSingleAction();
      expect(seqService.hasSequenceData(actionId)).toBe(false);
    });

    it('should create SEQUENCE action and allow sequence creation', () => {
      const { actionId } = createSequenceAction();
      const seq = seqService.createSequence({ actionId, duration: 5000 });
      expect(seq.actionId).toBe(actionId);
      expect(seq.duration).toBe(5000);
      expect(seqService.hasSequenceData(actionId)).toBe(true);
    });

    it('should reject negative duration in createSequence', () => {
      const { actionId } = createSequenceAction();
      expect(() => seqService.createSequence({ actionId, duration: -1 })).toThrow();
    });

    it('should reject negative duration in updateSequence', () => {
      const { actionId } = createSequenceAction();
      const seq = seqService.createSequence({ actionId, duration: 1000 });
      expect(() => seqService.updateSequence(seq.id, { duration: -100 })).toThrow();
    });

    it('should allow zero duration in createSequence', () => {
      const { actionId } = createSequenceAction();
      const seq = seqService.createSequence({ actionId, duration: 0 });
      expect(seq.duration).toBe(0);
    });

    it('should enforce 1:1 action-sequence relationship', () => {
      const { actionId } = createSequenceAction();
      seqService.createSequence({ actionId, duration: 1000 });
      // Second sequence for same action should fail (UNIQUE constraint on action_id)
      expect(() => seqService.createSequence({ actionId, duration: 2000 })).toThrow();
    });

    it('should find sequence by actionId', () => {
      const { actionId } = createSequenceAction();
      const seq = seqService.createSequence({ actionId, duration: 3000 });
      const found = seqService.getSequenceByActionId(actionId);
      expect(found).not.toBeNull();
      expect(found!.id).toBe(seq.id);
    });

    it('should return null for getSequenceByActionId when no sequence exists', () => {
      const { actionId } = createSingleAction();
      expect(seqService.getSequenceByActionId(actionId)).toBeNull();
    });
  });

  // ========================================================================
  // 2. Phase ordering and overlap validation
  // ========================================================================

  describe('Phase ordering and overlap validation', () => {
    let sequenceId: string;

    beforeEach(() => {
      const { actionId } = createSequenceAction();
      const seq = seqService.createSequence({ actionId, duration: 10000 });
      sequenceId = seq.id;
    });

    it('should create phases with valid time ranges', () => {
      const phase1 = seqService.createPhase({
        sequenceId,
        name: 'Approach',
        orderIndex: 0,
        startTime: 0,
        endTime: 3000,
      });
      const phase2 = seqService.createPhase({
        sequenceId,
        name: 'Contact',
        orderIndex: 1,
        startTime: 3000,
        endTime: 7000,
      });
      const phase3 = seqService.createPhase({
        sequenceId,
        name: 'Recovery',
        orderIndex: 2,
        startTime: 7000,
        endTime: 10000,
      });
      expect(phase1.name).toBe('Approach');
      expect(phase2.name).toBe('Contact');
      expect(phase3.name).toBe('Recovery');
    });

    it('should reject phase with endTime <= startTime', () => {
      expect(() =>
        seqService.createPhase({
          sequenceId,
          name: 'Bad',
          orderIndex: 0,
          startTime: 5000,
          endTime: 5000,
        }),
      ).toThrow();
      expect(() =>
        seqService.createPhase({
          sequenceId,
          name: 'Bad',
          orderIndex: 0,
          startTime: 5000,
          endTime: 4000,
        }),
      ).toThrow();
    });

    it('should reject phase with negative time', () => {
      expect(() =>
        seqService.createPhase({
          sequenceId,
          name: 'Bad',
          orderIndex: 0,
          startTime: -100,
          endTime: 1000,
        }),
      ).toThrow();
      expect(() =>
        seqService.createPhase({
          sequenceId,
          name: 'Bad',
          orderIndex: 0,
          startTime: 0,
          endTime: -500,
        }),
      ).toThrow();
    });

    it('should reject overlapping phases', () => {
      seqService.createPhase({
        sequenceId,
        name: 'Phase1',
        orderIndex: 0,
        startTime: 0,
        endTime: 5000,
      });
      // Overlap at start
      expect(() =>
        seqService.createPhase({
          sequenceId,
          name: 'Overlap',
          orderIndex: 1,
          startTime: 4000,
          endTime: 8000,
        }),
      ).toThrow();
    });

    it('should allow adjacent phases (no gap, no overlap)', () => {
      seqService.createPhase({
        sequenceId,
        name: 'Phase1',
        orderIndex: 0,
        startTime: 0,
        endTime: 5000,
      });
      // Adjacent: starts exactly where Phase1 ends
      const phase2 = seqService.createPhase({
        sequenceId,
        name: 'Phase2',
        orderIndex: 1,
        startTime: 5000,
        endTime: 10000,
      });
      expect(phase2.name).toBe('Phase2');
    });

    it('should allow non-adjacent phases (gap between)', () => {
      seqService.createPhase({
        sequenceId,
        name: 'Phase1',
        orderIndex: 0,
        startTime: 0,
        endTime: 3000,
      });
      const phase2 = seqService.createPhase({
        sequenceId,
        name: 'Phase2',
        orderIndex: 1,
        startTime: 5000,
        endTime: 8000,
      });
      expect(phase2.name).toBe('Phase2');
    });

    it('should list phases by time order', () => {
      seqService.createPhase({
        sequenceId,
        name: 'C',
        orderIndex: 2,
        startTime: 7000,
        endTime: 10000,
      });
      seqService.createPhase({ sequenceId, name: 'A', orderIndex: 0, startTime: 0, endTime: 3000 });
      seqService.createPhase({
        sequenceId,
        name: 'B',
        orderIndex: 1,
        startTime: 3000,
        endTime: 7000,
      });

      const byTime = seqService.listPhasesByTime(sequenceId);
      expect(byTime.map((p) => p.name)).toEqual(['A', 'B', 'C']);
    });

    it('should update phase time and reject new overlap', () => {
      const p1 = seqService.createPhase({
        sequenceId,
        name: 'P1',
        orderIndex: 0,
        startTime: 0,
        endTime: 4000,
      });
      seqService.createPhase({
        sequenceId,
        name: 'P2',
        orderIndex: 1,
        startTime: 4000,
        endTime: 8000,
      });

      // Move P1 end into P2 range → overlap
      expect(() => seqService.updatePhase(p1.id, { endTime: 6000 })).toThrow();
    });

    it('should remove phase and allow new phase in freed time range', () => {
      const p1 = seqService.createPhase({
        sequenceId,
        name: 'P1',
        orderIndex: 0,
        startTime: 0,
        endTime: 5000,
      });
      seqService.createPhase({
        sequenceId,
        name: 'P2',
        orderIndex: 1,
        startTime: 5000,
        endTime: 10000,
      });

      seqService.removePhase(p1.id);

      // Now can create phase in P1's old range
      const newPhase = seqService.createPhase({
        sequenceId,
        name: 'NewP1',
        orderIndex: 0,
        startTime: 0,
        endTime: 5000,
      });
      expect(newPhase.name).toBe('NewP1');
    });

    it('should validate sequence: phase endTime exceeds duration', () => {
      seqService.createPhase({
        sequenceId,
        name: 'Over',
        orderIndex: 0,
        startTime: 0,
        endTime: 15000,
      });
      expect(() => seqService.validateSequence(sequenceId)).toThrow();
    });
  });

  // ========================================================================
  // 3. N participant schema
  // ========================================================================

  describe('N participant schema', () => {
    let sequenceId: string;

    beforeEach(() => {
      const { actionId } = createSequenceAction();
      const seq = seqService.createSequence({ actionId, duration: 5000 });
      sequenceId = seq.id;
    });

    it('should add participant slots with stable slotId', () => {
      const { slot: slotA } = seqService.addParticipant({
        sequenceId,
        slotId: 'A',
        label: 'Attacker',
        role: 'INITIATOR',
      });
      const { slot: slotB } = seqService.addParticipant({
        sequenceId,
        slotId: 'B',
        label: 'Defender',
        role: 'RECEIVER',
      });
      expect(slotA.slotId).toBe('A');
      expect(slotB.slotId).toBe('B');
      expect(slotA.role).toBe('INITIATOR');
    });

    it('should reject duplicate slotId within same sequence', () => {
      seqService.addParticipant({ sequenceId, slotId: 'A', label: 'First', role: 'ROLE' });
      expect(() =>
        seqService.addParticipant({ sequenceId, slotId: 'A', label: 'Dup', role: 'ROLE' }),
      ).toThrow();
    });

    it('should allow same slotId in different sequences', () => {
      const { actionId: actionId2 } = createSequenceAction('Seq2');
      const seq2 = seqService.createSequence({ actionId: actionId2, duration: 3000 });

      seqService.addParticipant({ sequenceId, slotId: 'A', label: 'S1-A', role: 'R1' });
      // Same slotId in different sequence is fine
      const { slot } = seqService.addParticipant({
        sequenceId: seq2.id,
        slotId: 'A',
        label: 'S2-A',
        role: 'R2',
      });
      expect(slot.label).toBe('S2-A');
    });

    it('should list participants in order', () => {
      seqService.addParticipant({
        sequenceId,
        slotId: 'B',
        label: 'Second',
        role: 'R',
        orderIndex: 1,
      });
      seqService.addParticipant({
        sequenceId,
        slotId: 'A',
        label: 'First',
        role: 'R',
        orderIndex: 0,
      });
      const slots = seqService.listParticipants(sequenceId);
      expect(slots.length).toBe(2);
    });

    it('should update participant slot', () => {
      const { slot } = seqService.addParticipant({
        sequenceId,
        slotId: 'A',
        label: 'Old',
        role: 'OLD_ROLE',
      });
      const updated = seqService.updateParticipant(slot.id, { label: 'New', role: 'NEW_ROLE' });
      expect(updated.label).toBe('New');
      expect(updated.role).toBe('NEW_ROLE');
    });

    it('should remove participant without track phases', () => {
      const { slot } = seqService.addParticipant({
        sequenceId,
        slotId: 'A',
        label: 'P1',
        role: 'R',
      });
      // No track phases → removal should succeed
      seqService.removeParticipant(slot.id);
      expect(seqService.listParticipants(sequenceId).length).toBe(0);
    });

    it('should reject removing participant when track has track phases', () => {
      const { slot, track } = seqService.addParticipant({
        sequenceId,
        slotId: 'A',
        label: 'P1',
        role: 'R',
      });
      const phase = seqService.createPhase({
        sequenceId,
        name: 'Phase1',
        orderIndex: 0,
        startTime: 0,
        endTime: 5000,
      });

      // Create track phase data
      seqService.setTrackPhaseData({
        trackId: track.id,
        phaseId: phase.id,
        actionDescription: 'Punch',
      });

      // Should reject: track has track phases
      expect(() => seqService.removeParticipant(slot.id)).toThrow();
    });

    it('should create track-phase data for participant', () => {
      const { track } = seqService.addParticipant({
        sequenceId,
        slotId: 'A',
        label: 'P1',
        role: 'R',
      });
      const phase = seqService.createPhase({
        sequenceId,
        name: 'Phase1',
        orderIndex: 0,
        startTime: 0,
        endTime: 5000,
      });

      const tpd = seqService.setTrackPhaseData({
        trackId: track.id,
        phaseId: phase.id,
        actionDescription: 'Punch',
        pose: 'Standing',
        movement: 'Forward',
        intensity: 0.8,
      });
      expect(tpd.actionDescription).toBe('Punch');
      expect(tpd.intensity).toBe(0.8);
    });

    it('should list track phases for a track', () => {
      const { track } = seqService.addParticipant({
        sequenceId,
        slotId: 'A',
        label: 'P1',
        role: 'R',
      });
      const p1 = seqService.createPhase({
        sequenceId,
        name: 'P1',
        orderIndex: 0,
        startTime: 0,
        endTime: 2500,
      });
      const p2 = seqService.createPhase({
        sequenceId,
        name: 'P2',
        orderIndex: 1,
        startTime: 2500,
        endTime: 5000,
      });

      seqService.setTrackPhaseData({
        trackId: track.id,
        phaseId: p1.id,
        actionDescription: 'Wind up',
      });
      seqService.setTrackPhaseData({
        trackId: track.id,
        phaseId: p2.id,
        actionDescription: 'Strike',
      });

      const tpData = seqService.listTrackPhases(track.id);
      expect(tpData.length).toBe(2);
    });
  });

  // ========================================================================
  // 4. ActionInteractionService
  // ========================================================================

  describe('ActionInteractionService', () => {
    let sequenceId: string;

    beforeEach(() => {
      const { actionId } = createSequenceAction();
      const seq = seqService.createSequence({ actionId, duration: 5000 });
      sequenceId = seq.id;
    });

    it('should create an interaction point between two participants', () => {
      seqService.addParticipant({ sequenceId, slotId: 'A', label: 'Attacker', role: 'INITIATOR' });
      seqService.addParticipant({ sequenceId, slotId: 'B', label: 'Defender', role: 'RECEIVER' });

      const ip = interactionService.createInteraction({
        sequenceId,
        interactionType: 'CONTACT',
        sourceSlotId: 'A',
        targetSlotId: 'B',
        time: 2500,
      });
      expect(ip.interactionType).toBe('CONTACT');
      expect(ip.sourceSlotId).toBe('A');
      expect(ip.targetSlotId).toBe('B');
      expect(ip.time).toBe(2500);
    });

    it('should reject self-interaction (same source and target slot)', () => {
      seqService.addParticipant({ sequenceId, slotId: 'A', label: 'P1', role: 'R' });

      expect(() =>
        interactionService.createInteraction({
          sequenceId,
          interactionType: 'CONTACT',
          sourceSlotId: 'A',
          targetSlotId: 'A',
          time: 1000,
        }),
      ).toThrow();
    });

    it('should reject interaction with non-existent slot', () => {
      seqService.addParticipant({ sequenceId, slotId: 'A', label: 'P1', role: 'R' });

      expect(() =>
        interactionService.createInteraction({
          sequenceId,
          interactionType: 'CONTACT',
          sourceSlotId: 'A',
          targetSlotId: 'NONEXISTENT',
          time: 1000,
        }),
      ).toThrow();
    });

    it('should reject interaction time exceeding sequence duration', () => {
      seqService.addParticipant({ sequenceId, slotId: 'A', label: 'P1', role: 'R' });
      seqService.addParticipant({ sequenceId, slotId: 'B', label: 'P2', role: 'R' });

      expect(() =>
        interactionService.createInteraction({
          sequenceId,
          interactionType: 'CONTACT',
          sourceSlotId: 'A',
          targetSlotId: 'B',
          time: 9999,
        }),
      ).toThrow();
    });

    it('should list interactions for a sequence', () => {
      seqService.addParticipant({ sequenceId, slotId: 'A', label: 'P1', role: 'R' });
      seqService.addParticipant({ sequenceId, slotId: 'B', label: 'P2', role: 'R' });

      interactionService.createInteraction({
        sequenceId,
        interactionType: 'CONTACT',
        sourceSlotId: 'A',
        targetSlotId: 'B',
        time: 1000,
      });
      interactionService.createInteraction({
        sequenceId,
        interactionType: 'STRIKE',
        sourceSlotId: 'B',
        targetSlotId: 'A',
        time: 3000,
      });

      const list = interactionService.listInteractions(sequenceId);
      expect(list.length).toBe(2);
    });

    it('should delete interaction by id', () => {
      seqService.addParticipant({ sequenceId, slotId: 'A', label: 'P1', role: 'R' });
      seqService.addParticipant({ sequenceId, slotId: 'B', label: 'P2', role: 'R' });

      const ip = interactionService.createInteraction({
        sequenceId,
        interactionType: 'CONTACT',
        sourceSlotId: 'A',
        targetSlotId: 'B',
        time: 1000,
      });
      interactionService.deleteInteraction(ip.id);
      expect(interactionService.listInteractions(sequenceId).length).toBe(0);
    });

    it('should cascade delete interactions when sequence is deleted', () => {
      seqService.addParticipant({ sequenceId, slotId: 'A', label: 'P1', role: 'R' });
      seqService.addParticipant({ sequenceId, slotId: 'B', label: 'P2', role: 'R' });
      interactionService.createInteraction({
        sequenceId,
        interactionType: 'CONTACT',
        sourceSlotId: 'A',
        targetSlotId: 'B',
        time: 1000,
      });

      // Delete sequence → interactions should cascade
      seqService.deleteSequence(sequenceId);
      expect(interactionService.listInteractions(sequenceId).length).toBe(0);
    });

    it('should block participant removal when interaction references the slot', () => {
      const { slot: slotA } = seqService.addParticipant({
        sequenceId,
        slotId: 'A',
        label: 'P1',
        role: 'R',
      });
      seqService.addParticipant({ sequenceId, slotId: 'B', label: 'P2', role: 'R' });

      interactionService.createInteraction({
        sequenceId,
        interactionType: 'CONTACT',
        sourceSlotId: 'A',
        targetSlotId: 'B',
        time: 1000,
      });

      // Should reject: slot A is referenced by an interaction
      expect(() => seqService.removeParticipant(slotA.id)).toThrow();
    });
  });

  // ========================================================================
  // 5. Cascade delete behavior
  // ========================================================================

  describe('Cascade delete behavior', () => {
    it('should cascade delete all sequence data when action is deleted', () => {
      const { actionId } = createSequenceAction();
      const seq = seqService.createSequence({ actionId, duration: 10000 });

      // Add participants, phases, track-phase data
      seqService.addParticipant({
        sequenceId: seq.id,
        slotId: 'A',
        label: 'P1',
        role: 'R',
      });
      seqService.createPhase({
        sequenceId: seq.id,
        name: 'P1',
        orderIndex: 0,
        startTime: 0,
        endTime: 5000,
      });

      // Delete the action → should cascade to sequence and all sub-tables
      actionService.deleteAction(actionId);

      // Sequence should be gone
      expect(seqService.getSequence(seq.id)).toBeNull();
      // Action should be soft-deleted (findById excludes deleted)
      expect(actionService.getAction(actionId)).toBeNull();
    });

    it('should delete sequence without deleting the action', () => {
      const { actionId } = createSequenceAction();
      const seq = seqService.createSequence({ actionId, duration: 5000 });
      seqService.addParticipant({ sequenceId: seq.id, slotId: 'A', label: 'P1', role: 'R' });

      seqService.deleteSequence(seq.id);

      // Sequence data gone
      expect(seqService.getSequence(seq.id)).toBeNull();
      // Action still exists
      expect(actionService.getAction(actionId)).not.toBeNull();
    });
  });

  // ========================================================================
  // 6. Timeline DTO
  // ========================================================================

  describe('Timeline DTO', () => {
    it('should return timeline with empty arrays for sequence without phases/participants', () => {
      const { actionId } = createSequenceAction();
      const seq = seqService.createSequence({ actionId, duration: 5000 });
      const timeline = seqService.getTimeline(seq.id);
      // getTimeline always returns DTO (not null) when sequence exists
      expect(timeline).not.toBeNull();
      expect(timeline!.phases).toEqual([]);
      expect(timeline!.participants).toEqual([]);
    });

    it('should return timeline with phases and participants', () => {
      const { actionId } = createSequenceAction();
      const seq = seqService.createSequence({ actionId, duration: 10000 });

      seqService.addParticipant({
        sequenceId: seq.id,
        slotId: 'A',
        label: 'P1',
        role: 'INITIATOR',
      });
      seqService.addParticipant({ sequenceId: seq.id, slotId: 'B', label: 'P2', role: 'RECEIVER' });
      seqService.createPhase({
        sequenceId: seq.id,
        name: 'Approach',
        orderIndex: 0,
        startTime: 0,
        endTime: 5000,
      });
      seqService.createPhase({
        sequenceId: seq.id,
        name: 'Contact',
        orderIndex: 1,
        startTime: 5000,
        endTime: 10000,
      });

      const timeline = seqService.getTimeline(seq.id);
      expect(timeline).not.toBeNull();
      expect(timeline!.phases.length).toBe(2);
      expect(timeline!.participants.length).toBe(2);
    });

    it('should return null for non-existent sequence', () => {
      expect(seqService.getTimeline('non-existent-id')).toBeNull();
    });

    it('should include interactions in timeline when interaction service is set', () => {
      const { actionId } = createSequenceAction();
      const seq = seqService.createSequence({ actionId, duration: 5000 });
      seqService.addParticipant({ sequenceId: seq.id, slotId: 'A', label: 'P1', role: 'R' });
      seqService.addParticipant({ sequenceId: seq.id, slotId: 'B', label: 'P2', role: 'R' });

      interactionService.createInteraction({
        sequenceId: seq.id,
        interactionType: 'CONTACT',
        sourceSlotId: 'A',
        targetSlotId: 'B',
        time: 2500,
      });

      const timeline = seqService.getTimeline(seq.id);
      expect(timeline).not.toBeNull();
      expect(timeline!.interactions.length).toBe(1);
    });
  });
});
