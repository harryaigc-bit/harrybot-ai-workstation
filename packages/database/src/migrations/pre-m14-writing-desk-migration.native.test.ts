/**
 * Pre-M14 DEC-01 Writing Desk migration — real better-sqlite3 + production MigrationRunner
 *
 * A. Fresh project: all PROJECT migrations apply; six tables, cascade / set-null keys exist
 * B. Upgrade of an existing project: stories, characters, scenes are untouched, nothing is invented
 * C. Repeated initialization is a no-op; rollback drops only the six tables
 * D. Constraints: kinds, status / origin, AI suggestion can not be canon without confirmation,
 *    exactly-one link target, at-most-one note anchor, unique links, text limits
 * E. Cascades: links go with their target, optional references fall back to NULL, notes survive
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { PRE_M14_WRITING_DESK_MIGRATION } from './pre-m14-writing-desk-migration';
import { DATABASE_SCOPES } from '../contexts/database-scope';

const ALL = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
const BEFORE = ALL.filter((m) => m.id !== PRE_M14_WRITING_DESK_MIGRATION.id);
const NOW = '2026-10-17T00:00:00.000Z';
const TABLES = [
  't_wd_world_entry',
  't_wd_world_link',
  't_wd_event',
  't_wd_event_link',
  't_wd_arc_point',
  't_wd_note',
];

function seed(db: Database.Database): void {
  db.exec(`
    INSERT INTO t_project (id, name, type, storage_path) VALUES ('p1', 'P1', 'FILM', '/p1');
    INSERT INTO t_project (id, name, type, storage_path) VALUES ('p2', 'P2', 'FILM', '/p2');
    INSERT INTO t_story (id, project_id, title) VALUES ('s1', 'p1', '雾港'), ('s2', 'p2', '乙');
    INSERT INTO t_story_act (id, project_id, story_id) VALUES ('a1', 'p1', 's1');
    INSERT INTO t_story_sequence (id, project_id, act_id) VALUES ('q1', 'p1', 'a1');
    INSERT INTO t_story_scene (id, project_id, sequence_id, title) VALUES ('sc1', 'p1', 'q1', '码头');
    INSERT INTO t_story_beat (id, project_id, scene_id, beat_type) VALUES ('b1', 'p1', 'sc1', 'ACTION');
    INSERT INTO t_character_collection (id, project_id, name) VALUES ('col1', 'p1', '主角');
    INSERT INTO t_character (id, project_id, collection_id, name, default_state_id)
      VALUES ('c1', 'p1', 'col1', '林夏', 'st1'), ('c2', 'p1', 'col1', '周叙', 'st2');
    INSERT INTO t_character_state (id, project_id, character_id, name) VALUES ('st1', 'p1', 'c1', '日常');
    INSERT INTO t_location (id, project_id, name, type, indoor_outdoor)
      VALUES ('loc1', 'p1', '灯塔', 'BUILDING', 'OUTDOOR');
    INSERT INTO t_script_document (id, project_id, story_id, title) VALUES ('d1', 'p1', 's1', '主剧本');
  `);
  db.prepare(
    `INSERT INTO t_char_relation (id, project_id, from_character_id, to_character_id, label, tone, created_at, updated_at)
     VALUES ('r1', 'p1', 'c1', 'c2', '旧识', 'NEUTRAL', ?, ?)`,
  ).run(NOW, NOW);
}

function entry(db: Database.Database, id: string, extra: Record<string, string | null> = {}): void {
  const row = { kind: 'RULE', title: '规则', status: 'CANONICAL', origin: 'USER', ...extra };
  const confirmed = 'confirmed' in extra ? extra['confirmed'] : NOW;
  db.prepare(
    `INSERT INTO t_wd_world_entry (id, project_id, story_id, kind, title, status, origin, confirmed_at, created_at, updated_at)
     VALUES (?, 'p1', 's1', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, row.kind, row.title, row.status, row.origin, confirmed, NOW, NOW);
}

function event(db: Database.Database, id: string): void {
  db.prepare(
    `INSERT INTO t_wd_event (id, project_id, story_id, title, created_at, updated_at) VALUES (?, 'p1', 's1', '事件', ?, ?)`,
  ).run(id, NOW, NOW);
}

function note(db: Database.Database, id: string, anchors: Record<string, string> = {}): void {
  const columns = Object.keys(anchors);
  db.prepare(
    `INSERT INTO t_wd_note (id, project_id, story_id, kind, body, created_at, updated_at${columns.map((c) => `, ${c}`).join('')})
     VALUES (?, 'p1', 's1', 'NOTE', '内容', ?, ?${columns.map(() => ', ?').join('')})`,
  ).run(id, NOW, NOW, ...columns.map((c) => anchors[c]));
}

describe('Pre-M14 Writing Desk migration (native, production runner)', () => {
  let db: Database.Database;
  const runner = new MigrationRunner();
  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
  });
  afterEach(() => db.close());

  it('A. fresh project: applies and creates the six tables with the planned keys', () => {
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toContain('pre_m14_g11_writing_desk_domain');
    for (const table of TABLES) {
      expect(
        db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table),
      ).toBeTruthy();
    }
    const keys = (table: string): string[] =>
      (
        db.prepare(`PRAGMA foreign_key_list(${table})`).all() as Array<{
          from: string;
          table: string;
          on_delete: string;
        }>
      )
        .map((k) => `${k.from}->${k.table}:${k.on_delete}`)
        .sort();
    expect(keys('t_wd_arc_point')).toEqual([
      'character_id->t_character:CASCADE',
      'event_id->t_wd_event:SET NULL',
      'project_id->t_project:CASCADE',
      'relation_id->t_char_relation:SET NULL',
      'story_id->t_story:CASCADE',
    ]);
    expect(keys('t_wd_note')).toEqual([
      'character_id->t_character:SET NULL',
      'event_id->t_wd_event:SET NULL',
      'project_id->t_project:CASCADE',
      'script_document_id->t_script_document:SET NULL',
      'story_id->t_story:CASCADE',
      'world_entry_id->t_wd_world_entry:SET NULL',
    ]);
  });

  it('B. upgrade keeps existing data verbatim and invents nothing', () => {
    expect(runner.run(db, BEFORE).errors).toEqual([]);
    seed(db);
    const snapshot = ['t_story', 't_story_scene', 't_character', 't_char_relation'].map((table) =>
      db.prepare(`SELECT * FROM ${table} ORDER BY id`).all(),
    );
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toEqual(['pre_m14_g11_writing_desk_domain']);
    expect(
      ['t_story', 't_story_scene', 't_character', 't_char_relation'].map((table) =>
        db.prepare(`SELECT * FROM ${table} ORDER BY id`).all(),
      ),
    ).toEqual(snapshot);
    for (const table of TABLES) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
  });

  it('C. second run is a no-op; rollback drops only the six tables', () => {
    expect(runner.run(db, ALL).errors).toEqual([]);
    seed(db);
    entry(db, 'e1');
    expect(runner.run(db, ALL).applied).toEqual([]);
    db.exec(PRE_M14_WRITING_DESK_MIGRATION.down);
    for (const table of TABLES) {
      expect(
        db.prepare('SELECT name FROM sqlite_master WHERE name = ?').get(table),
      ).toBeUndefined();
    }
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_story').get()).toEqual({ n: 2 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_char_relation').get()).toEqual({ n: 1 });
  });

  it('D. constraints', () => {
    expect(runner.run(db, ALL).errors).toEqual([]);
    seed(db);
    expect(() => entry(db, 'x1', { kind: 'WEAPON' })).toThrow(/CHECK/);
    expect(() => entry(db, 'x2', { status: 'FINAL' })).toThrow(/CHECK/);
    expect(() => entry(db, 'x3', { title: '' })).toThrow(/CHECK/);
    // a model suggestion can be a draft, but never canon without the author's confirmation time
    entry(db, 'ai-draft', { origin: 'AI_SUGGESTION', status: 'DRAFT', confirmed: null });
    expect(() =>
      entry(db, 'ai-canon', { origin: 'AI_SUGGESTION', status: 'CANONICAL', confirmed: null }),
    ).toThrow(/CHECK/);
    entry(db, 'ai-confirmed', { origin: 'AI_SUGGESTION', status: 'CANONICAL' });
    // world link: exactly one target, once per target
    const link = (id: string, character: string | null, location: string | null): void => {
      db.prepare(
        `INSERT INTO t_wd_world_link (id, project_id, entry_id, character_id, location_id, created_at)
         VALUES (?, 'p1', 'ai-draft', ?, ?, ?)`,
      ).run(id, character, location, NOW);
    };
    link('l1', 'c1', null);
    expect(() => link('l2', 'c1', null)).toThrow(/UNIQUE/);
    expect(() => link('l3', null, null)).toThrow(/CHECK/);
    expect(() => link('l4', 'c2', 'loc1')).toThrow(/CHECK/);
    link('l5', null, 'loc1');
    // event link: exactly one of scene / beat / character
    event(db, 'ev1');
    const eventLink = (id: string, scene: string | null, beat: string | null, ch: string | null) =>
      db
        .prepare(
          `INSERT INTO t_wd_event_link (id, project_id, event_id, scene_id, beat_id, character_id, created_at)
           VALUES (?, 'p1', 'ev1', ?, ?, ?, ?)`,
        )
        .run(id, scene, beat, ch, NOW);
    eventLink('el1', 'sc1', null, null);
    expect(() => eventLink('el2', 'sc1', null, null)).toThrow(/UNIQUE/);
    expect(() => eventLink('el3', 'sc1', 'b1', null)).toThrow(/CHECK/);
    expect(() => eventLink('el4', null, null, null)).toThrow(/CHECK/);
    // note: at most one anchor
    note(db, 'n1');
    note(db, 'n2', { scene_id: 'sc1' });
    expect(() => note(db, 'n3', { scene_id: 'sc1', character_id: 'c1' })).toThrow(/CHECK/);
    expect(() => db.prepare("UPDATE t_wd_note SET kind = 'GOSSIP' WHERE id = 'n1'").run()).toThrow(
      /CHECK/,
    );
    // arc point: character required, dimension fixed
    const arc = (dimension: string, character: string): void => {
      db.prepare(
        `INSERT INTO t_wd_arc_point (id, project_id, story_id, character_id, dimension, label, created_at, updated_at)
         VALUES (lower(hex(randomblob(8))), 'p1', 's1', ?, ?, '信任', ?, ?)`,
      ).run(character, dimension, NOW, NOW);
    };
    arc('EMOTION', 'c1');
    expect(() => arc('MOOD', 'c1')).toThrow(/CHECK/);
    expect(() => arc('EMOTION', 'missing')).toThrow(/FOREIGN KEY/);
  });

  it('E. cascades keep content: links go, optional references become NULL, notes survive', () => {
    expect(runner.run(db, ALL).errors).toEqual([]);
    seed(db);
    entry(db, 'e1');
    db.prepare(
      `INSERT INTO t_wd_world_link (id, project_id, entry_id, character_id, created_at) VALUES ('l1', 'p1', 'e1', 'c2', ?)`,
    ).run(NOW);
    event(db, 'ev1');
    db.prepare(
      `INSERT INTO t_wd_event_link (id, project_id, event_id, scene_id, created_at) VALUES ('el1', 'p1', 'ev1', 'sc1', ?)`,
    ).run(NOW);
    db.prepare(
      `INSERT INTO t_wd_arc_point (id, project_id, story_id, character_id, event_id, scene_id, relation_id, character_state_id, label, created_at, updated_at)
       VALUES ('arc1', 'p1', 's1', 'c1', 'ev1', 'sc1', 'r1', 'st1', '信任', ?, ?)`,
    ).run(NOW, NOW);
    note(db, 'n1', { event_id: 'ev1' });
    note(db, 'n2', { world_entry_id: 'e1' });

    db.prepare("DELETE FROM t_wd_event WHERE id = 'ev1'").run();
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_wd_event_link').get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT event_id FROM t_wd_arc_point WHERE id = 'arc1'").get()).toEqual({
      event_id: null,
    });
    expect(db.prepare("SELECT event_id FROM t_wd_note WHERE id = 'n1'").get()).toEqual({
      event_id: null,
    });
    db.prepare("DELETE FROM t_story_scene WHERE id = 'sc1'").run();
    expect(db.prepare("SELECT scene_id FROM t_wd_arc_point WHERE id = 'arc1'").get()).toEqual({
      scene_id: null,
    });
    db.prepare("DELETE FROM t_char_relation WHERE id = 'r1'").run();
    db.prepare("DELETE FROM t_character_state WHERE id = 'st1'").run();
    expect(
      db
        .prepare("SELECT relation_id, character_state_id FROM t_wd_arc_point WHERE id = 'arc1'")
        .get(),
    ).toEqual({ relation_id: null, character_state_id: null });
    db.prepare("DELETE FROM t_wd_world_entry WHERE id = 'e1'").run();
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_wd_world_link').get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM t_wd_note WHERE id IN ('n1','n2')").get()).toEqual(
      {
        n: 2,
      },
    );
    // triggers that replace foreign keys the sealed down migrations could not coexist with:
    // a hard-deleted beat takes its event links and falls out of notes; a hard-deleted scene takes
    // its event links
    db.prepare(
      `INSERT INTO t_story_scene (id, project_id, sequence_id, title) VALUES ('sc2', 'p1', 'q1', '仓库')`,
    ).run();
    db.prepare(
      `INSERT INTO t_story_beat (id, project_id, scene_id, beat_type) VALUES ('b2', 'p1', 'sc2', 'ACTION')`,
    ).run();
    event(db, 'ev2');
    db.prepare(
      `INSERT INTO t_wd_event_link (id, project_id, event_id, beat_id, created_at) VALUES ('el-b', 'p1', 'ev2', 'b2', ?)`,
    ).run(NOW);
    db.prepare(
      `INSERT INTO t_wd_event_link (id, project_id, event_id, scene_id, created_at) VALUES ('el-s', 'p1', 'ev2', 'sc2', ?)`,
    ).run(NOW);
    note(db, 'n3', { beat_id: 'b2' });
    db.prepare("DELETE FROM t_story_beat WHERE id = 'b2'").run();
    expect(db.prepare("SELECT id FROM t_wd_event_link WHERE event_id = 'ev2'").all()).toEqual([
      { id: 'el-s' },
    ]);
    expect(db.prepare("SELECT beat_id FROM t_wd_note WHERE id = 'n3'").get()).toEqual({
      beat_id: null,
    });
    db.prepare("DELETE FROM t_story_scene WHERE id = 'sc2'").run();
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM t_wd_event_link WHERE event_id = 'ev2'").get(),
    ).toEqual({
      n: 0,
    });
    // deleting the character removes its arc points (the lane belongs to the character)
    db.prepare("DELETE FROM t_character WHERE id = 'c1'").run();
    expect(db.prepare('SELECT COUNT(*) AS n FROM t_wd_arc_point').get()).toEqual({ n: 0 });
    // deleting the story removes everything it owns
    db.prepare("DELETE FROM t_story WHERE id = 's1'").run();
    for (const table of TABLES) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
  });
});
