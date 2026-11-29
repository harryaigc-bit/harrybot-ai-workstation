/**
 * M08-B12 Transport Speed Profile Migration Tests
 *
 * 1. Registered in PROJECT scope after B11
 * 2. Fresh DB: table, columns, unique (project, mode) index
 * 3. Upgrade from the B11 schema preserves existing data; foreign_key_check = 0
 * 4. Idempotent
 * 5. Constraints: CHECK (speed > 0, valid mode), UNIQUE (project, mode), FK cascade
 * 6. down() drops only the B12 table
 */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import {
  createMigratedProjectDb,
  foreignKeyViolations,
  initSqlJsOnce,
  insertProject,
  insertWorldMap,
  type BetterSqlite3Database,
} from '../test-helpers/world-map-fixtures';

const B12_ID = 'm08b_b12_transport_speed_profile';

function insertSpeed(
  db: BetterSqlite3Database,
  id: string,
  mode: string,
  speed: number,
  projectId = 'proj-1',
): void {
  db.prepare(
    `INSERT INTO t_transport_speed_profile (id, project_id, transport_mode, speed_meters_per_second) VALUES (?, ?, ?, ?)`,
  ).run(id, projectId, mode, speed);
}

describe('M08-B12 migration', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  let db: BetterSqlite3Database;
  beforeEach(() => {
    db = createMigratedProjectDb();
    insertProject(db);
  });

  it('is registered in PROJECT scope after the B11 route migration', () => {
    const ids = getMigrationsForScope(DATABASE_SCOPES.PROJECT).map((m) => m.id);
    expect(ids).toContain(B12_ID);
    expect(ids.indexOf(B12_ID)).toBeGreaterThan(ids.indexOf('m08b_b11_route_waypoint'));
  });

  it('creates t_transport_speed_profile with the expected columns (speed stored in m/s)', () => {
    const cols = (
      db.prepare('PRAGMA table_info(t_transport_speed_profile)').all() as { name: string }[]
    ).map((c) => c.name);
    expect(cols).toEqual([
      'id',
      'project_id',
      'transport_mode',
      'speed_meters_per_second',
      'label',
      'created_at',
      'updated_at',
    ]);
  });

  it('creates the unique (project, mode) index and the project index', () => {
    const idx = (
      db
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name='t_transport_speed_profile'",
        )
        .all() as { name: string; sql: string | null }[]
    ).filter((i) => i.sql !== null);
    expect(idx.map((i) => i.name)).toEqual(
      expect.arrayContaining(['idx_transport_speed_project_mode', 'idx_transport_speed_project']),
    );
    expect(idx.find((i) => i.name === 'idx_transport_speed_project_mode')!.sql).toContain('UNIQUE');
  });

  it('upgrade from the B11 schema preserves data and keeps foreign_key_check = 0', () => {
    const b11 = createMigratedProjectDb((m) => m.id !== B12_ID);
    insertProject(b11);
    insertWorldMap(b11);
    b11
      .prepare(
        `INSERT INTO t_route (id, project_id, world_map_id, name, distance_meters) VALUES ('r', 'proj-1', 'wm-1', 'keep', 12)`,
      )
      .run();
    const result = new MigrationRunner().run(
      b11 as any,
      getMigrationsForScope(DATABASE_SCOPES.PROJECT),
    );
    expect(result.errors).toHaveLength(0);
    expect(result.applied.map((m) => m.id)).toEqual([B12_ID]);
    expect((b11.prepare("SELECT name FROM t_route WHERE id = 'r'").get() as any).name).toBe('keep');
    expect(foreignKeyViolations(b11)).toBe(0);
  });

  it('is idempotent', () => {
    const again = new MigrationRunner().run(
      db as any,
      getMigrationsForScope(DATABASE_SCOPES.PROJECT),
    );
    expect(again.errors).toHaveLength(0);
    expect(again.applied).toHaveLength(0);
  });

  it('rejects a non-positive speed and an unknown mode', () => {
    for (const bad of [0, -1]) {
      expect(() => insertSpeed(db, `s-${bad}`, 'WALK', bad)).toThrow();
    }
    expect(() => insertSpeed(db, 's-bad-mode', 'TELEPORT', 5)).toThrow();
  });

  it('allows one row per (project, mode) and independent rows across projects', () => {
    insertSpeed(db, 's1', 'WALK', 1.5);
    expect(() => insertSpeed(db, 's2', 'WALK', 2)).toThrow();
    insertProject(db, 'proj-2');
    expect(() => insertSpeed(db, 's3', 'WALK', 2, 'proj-2')).not.toThrow();
  });

  it('deleting a project cascades its speed profile only', () => {
    insertProject(db, 'proj-2');
    insertSpeed(db, 's1', 'WALK', 1.5);
    insertSpeed(db, 's2', 'WALK', 2, 'proj-2');
    db.prepare("DELETE FROM t_project WHERE id = 'proj-1'").run();
    const left = db.prepare('SELECT id FROM t_transport_speed_profile').all() as { id: string }[];
    expect(left.map((r) => r.id)).toEqual(['s2']);
    expect(foreignKeyViolations(db)).toBe(0);
  });

  it('down() drops only the B12 table', () => {
    const b12 = getMigrationsForScope(DATABASE_SCOPES.PROJECT).find((m) => m.id === B12_ID)!;
    db.exec(b12.down);
    const tables = (
      db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]
    ).map((t) => t.name);
    expect(tables).not.toContain('t_transport_speed_profile');
    expect(tables).toContain('t_route');
    expect(tables).toContain('t_waypoint');
  });
});
