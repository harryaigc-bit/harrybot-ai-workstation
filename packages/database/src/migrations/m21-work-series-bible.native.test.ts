import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  remapSeriesBibleRowIds,
} from '../index';

describe('M21 Work Series Bible Migration', () => {
  let db: Database.Database;
  const projectId = 'proj-series-1';
  const now = '2026-12-10T00:00:00.000Z';

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    const result = new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT));
    expect(result.errors).toEqual([]);
    db.prepare(
      `INSERT INTO t_project (id, name, type, storage_path, created_at, updated_at)
       VALUES (?, 'Series Project', 'FILM', 'D:\\temp\\series', ?, ?)`,
    ).run(projectId, now, now);
  });

  afterEach(() => {
    db.close();
  });

  it('creates t_work_series_bible, enforces platform & unique checks, and cascades delete with clean FK check', () => {
    db.prepare(
      `INSERT INTO t_work_series_bible (
        id, project_id, platform, series_name, target_parts_count, total_target_minutes,
        genre, tone, series_premise, arcs_json, parts_plan_json, shared_world_json,
        shared_asset_ids_json, cast_matrix_json, revision, created_at, updated_at
      ) VALUES (?, ?, 'MOVIE', '白渊契', 25, 3000, '悬疑', '冷峻', '梗概', '[]', '[]', '{}', '[]', '[]', 1, ?, ?)`,
    ).run('sb-1', projectId, now, now);

    expect(() =>
      db
        .prepare(
          `INSERT INTO t_work_series_bible (
            id, project_id, platform, series_name, created_at, updated_at
          ) VALUES ('sb-dup', ?, 'MOVIE', '白渊契', ?, ?)`,
        )
        .run(projectId, now, now),
    ).toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO t_work_series_bible (
            id, project_id, platform, series_name, created_at, updated_at
          ) VALUES ('sb-bad-plat', ?, 'AD', '白渊契2', ?, ?)`,
        )
        .run(projectId, now, now),
    ).toThrow();

    expect(db.pragma('foreign_key_check')).toEqual([]);

    db.prepare('DELETE FROM t_project WHERE id = ?').run(projectId);
    const remaining = db.prepare('SELECT COUNT(*) AS cnt FROM t_work_series_bible').get() as {
      cnt: number;
    };
    expect(remaining.cnt).toBe(0);
    expect(db.pragma('foreign_key_check')).toEqual([]);
  });

  it('remaps project_id, boundStoryId, and shared_asset_ids_json cleanly during clone/rekey', () => {
    const idMap = new Map<string, string>([
      ['proj-old', 'proj-new'],
      ['story-1', 'story-1-cloned'],
      ['asset-a', 'asset-a-cloned'],
      ['character-a', 'character-a-cloned'],
    ]);
    const remap = (id: string): string => idMap.get(id) ?? id;
    const remapped = remapSeriesBibleRowIds(
      {
        id: 'sb-1',
        project_id: 'proj-old',
        parts_plan_json: JSON.stringify([
          { ordinal: 1, subtitle: '初契', boundStoryId: 'story-1' },
          { ordinal: 2, subtitle: '雾起', boundStoryId: null },
        ]),
        shared_asset_ids_json: JSON.stringify(['asset-a', 'asset-unmapped']),
        cast_matrix_json: JSON.stringify([{ characterKey: 'character-a', characterName: '林深' }]),
      },
      remap,
    );

    expect(remapped.project_id).toBe('proj-new');
    expect(JSON.parse(remapped.cast_matrix_json)).toEqual([
      { characterKey: 'character-a-cloned', characterName: '林深' },
    ]);
    expect(JSON.parse(remapped.parts_plan_json)).toEqual([
      { ordinal: 1, subtitle: '初契', boundStoryId: 'story-1-cloned' },
      { ordinal: 2, subtitle: '雾起', boundStoryId: null },
    ]);
    expect(JSON.parse(remapped.shared_asset_ids_json)).toEqual([
      'asset-a-cloned',
      'asset-unmapped',
    ]);
  });
});
