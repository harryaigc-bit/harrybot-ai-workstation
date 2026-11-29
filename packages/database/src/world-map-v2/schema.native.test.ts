import { afterEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { join } from 'node:path';
import { fixture } from './fixtures.test-support';
import { MigrationRunner } from '../migrations/migration-runner';
import { getMigrationsForScope } from '../migrations/builtin-migrations';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import { installWorldMapV2Schema, WORLD_MAP_V2_MIGRATION } from './schema';

const fixtures: ReturnType<typeof fixture>[] = [];
afterEach(() => {
  for (const f of fixtures.splice(0)) f.close();
});
describe('WorldMap V2 opt-in namespaced additive migration', () => {
  it('coexists with every builtin project migration, preserves V1 sentinels and installs idempotently', () => {
    const f = fixture();
    fixtures.push(f);
    const db = new Database(join(f.directory, 'builtin-first.sqlite'));
    try {
      const builtin = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
      expect(builtin.some((value) => value.id === WORLD_MAP_V2_MIGRATION.id)).toBe(false);
      const result = new MigrationRunner().run(db, builtin);
      expect(result.errors).toEqual([]);
      // Actual V1 schema receives a sentinel without inventing fixture-only shadow tables.
      const columns = db.prepare('PRAGMA table_info(t_world_map)').all() as {
        name: string;
        notnull: number;
        dflt_value: unknown;
      }[];
      expect(columns.map((column) => column.name)).toContain('id');
      db.exec(`INSERT INTO t_project(id,name,type,storage_path) VALUES ('p','Original Project','FILM','/sentinel');
      INSERT INTO t_world_map (id, project_id, name, coord_system, status, created_at, updated_at)
      VALUES ('v1-sentinel', 'p', 'Original V1 map', 'LOGICAL_2D', 'ACTIVE', '2026-01-01', '2026-01-01')`);
      const before = db.prepare('SELECT * FROM t_world_map').all();
      installWorldMapV2Schema(db);
      installWorldMapV2Schema(db);
      expect(db.prepare('SELECT * FROM t_world_map').all()).toEqual(before);
      expect(
        db.prepare('SELECT count(*) n FROM _migrations WHERE id=?').get(WORLD_MAP_V2_MIGRATION.id),
      ).toEqual({ n: 1 });
      expect(new MigrationRunner().run(db, builtin).applied).toHaveLength(0);
    } finally {
      db.close();
    }
  });
});
