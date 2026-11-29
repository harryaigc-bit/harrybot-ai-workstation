/**
 * SpatialAnchorRepository CRUD on the REAL migrated Project schema — M08-F03.
 *
 * The sibling spatial-anchor-repository.test.ts builds a hand-written schema whose
 * legacy `anchor_type` column carries a DEFAULT 'PROP' that the production migrations
 * never had. That hides a real defect: migration M08-A19 creates
 * `anchor_type TEXT NOT NULL` (no default) and M08-A22 only ADDS a nullable canonical
 * `type` column; it never relaxes `anchor_type`. The repository's canonical-only INSERT
 * therefore omits the still-required legacy column and fails with a NOT NULL constraint
 * on every real project database.
 *
 * This test builds the schema with the actual MigrationRunner (no hand-written DDL) and
 * exercises public CREATE / READ / UPDATE / DELETE through the canonical repository.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { DATABASE_SCOPES, MigrationRunner, getMigrationsForScope } from '../index';
import { SpatialAnchorRepository } from '../repositories/spatial-anchor-repository';
import type { CreateSpatialAnchorInput } from '@hairuibo/shared-types';

function createRealMigratedProjectDb(): BetterSqlite3Database {
  const db = createTestDatabase();
  const result = new MigrationRunner().run(
    db as any,
    getMigrationsForScope(DATABASE_SCOPES.PROJECT),
  );
  expect(result.errors).toEqual([]);
  return db;
}

describe('SpatialAnchorRepository on the real migrated schema (M08-F03)', () => {
  let db: BetterSqlite3Database;
  let repo: SpatialAnchorRepository;
  const projectId = 'proj-real';
  const locationId = 'loc-real';

  beforeAll(async () => {
    await initSqlJsOnce();
    db = createRealMigratedProjectDb();
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'FILM', ?)`).run(
      projectId,
      'Real Schema Project',
      '/tmp/real-project',
    );
    db.prepare(
      `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor) VALUES (?, ?, ?, 'BUILDING', 'INDOOR')`,
    ).run(locationId, projectId, 'Real Location');
    repo = new SpatialAnchorRepository(db as any);
  });

  function input(overrides: Partial<CreateSpatialAnchorInput> = {}): CreateSpatialAnchorInput {
    return {
      projectId,
      locationId,
      type: 'DOOR',
      name: 'Real Anchor',
      ...overrides,
    };
  }

  it('CREATE succeeds and round-trips canonical + compatibility columns', () => {
    const created = repo.create(
      input({
        position: { x: 1.5, y: 2, z: 0.5 },
        orientation: { yaw: 90 },
        dimensions: { width: 1, height: 2, depth: 0.8 },
        fixed: true,
        assetRef: null,
      }),
    );
    expect(created.id).toBeTruthy();
    expect(created.type).toBe('DOOR');
    expect(created.position).toEqual({ x: 1.5, y: 2, z: 0.5 });
    expect(created.fixed).toBe(true);

    // The legacy NOT NULL column must be populated too (compatibility), while the
    // canonical column remains the read authority.
    const raw = db
      .prepare('SELECT type, anchor_type FROM t_spatial_anchor WHERE id = ?')
      .get(created.id) as any;
    expect(raw.type).toBe('DOOR');
    expect(raw.anchor_type).toBe('DOOR');

    // READ through the public repository.
    const found = repo.findByIdAndProject(created.id, projectId);
    expect(found).not.toBeNull();
    expect(found!.type).toBe('DOOR');
    expect(found!.dimensions).toEqual({ width: 1, height: 2, depth: 0.8 });
  });

  it('CREATE with minimal fields succeeds (legacy NOT NULL column still satisfied)', () => {
    const created = repo.create(input({ name: 'Minimal Anchor' }));
    expect(created.id).toBeTruthy();
    expect(repo.findByIdAndProject(created.id, projectId)!.name).toBe('Minimal Anchor');
  });

  it('UPDATE writes through on the real schema', () => {
    const created = repo.create(input({ type: 'DOOR' }));
    const updated = repo.update(created.id, { type: 'WINDOW', name: 'Renamed' });
    expect(updated.type).toBe('WINDOW');
    expect(updated.name).toBe('Renamed');
    expect(repo.findByIdAndProject(created.id, projectId)!.type).toBe('WINDOW');
  });

  it('DELETE (soft) removes the anchor from public reads', () => {
    const created = repo.create(input({ name: 'To Delete' }));
    repo.softDelete(created.id);
    expect(repo.findByIdAndProject(created.id, projectId)).toBeNull();
    expect(repo.findById(created.id, true)).not.toBeNull();
  });
});
