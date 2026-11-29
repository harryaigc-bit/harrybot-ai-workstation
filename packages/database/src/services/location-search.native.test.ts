import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import {
  DATABASE_SCOPES,
  LocationService,
  MigrationRunner,
  getMigrationsForScope,
  type FindByProjectOptions,
} from '../index';
import { DB_ERROR_CODES } from '@hairuibo/error-codes';

describe('public LocationService search on native migrated SQLite', () => {
  let db: Database.Database;
  let service: LocationService;

  beforeEach(() => {
    db = new Database(':memory:');
    const result = new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT));
    expect(result.errors).toEqual([]);
    db.prepare(
      "INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'MOVIE', ?)",
    ).run('project-a', 'A', 'unused-a');
    db.prepare(
      "INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'MOVIE', ?)",
    ).run('project-b', 'B', 'unused-b');
    service = new LocationService(db);
  });

  afterEach(() => db?.close());

  function add(name: string, sortOrder = 0, extra: Record<string, unknown> = {}) {
    return service.createLocation({ projectId: 'project-a', name, sortOrder, ...extra });
  }

  function search(options: FindByProjectOptions) {
    return service.listLocations('project-a', options);
  }

  it('filters all source rows before paging and counts only matching rows', () => {
    add('unrelated', 0);
    const first = add('target hall', 1);
    const second = add('target garden', 2);
    expect(search({ query: 'target', limit: 1, offset: 0 })).toMatchObject({
      records: [{ id: first.id }],
      total: 2,
    });
    expect(search({ query: 'target', limit: 1, offset: 1 })).toMatchObject({
      records: [{ id: second.id }],
      total: 2,
    });
  });

  it.each(['name', 'description', 'architectureSummary'] as const)('matches %s', (field) => {
    const target = add('ordinary', 0, { [field]: 'ancient library' });
    add('unrelated', 1);
    expect(search({ query: 'library' })).toMatchObject({ records: [{ id: target.id }], total: 1 });
  });

  it('excludes soft deleted rows from both records and total, including archived search', () => {
    const deleted = add('removed');
    service.deleteLocation(deleted.id, 'project-a');
    const active = add('active', 1);
    const archived = add('archived', 2);
    service.archiveLocation(archived.id, 'project-a');
    expect(search({})).toMatchObject({ records: [{ id: active.id }], total: 1 });
    expect(search({ includeArchived: true }).records.map((row) => row.id)).toEqual([
      active.id,
      archived.id,
    ]);
    expect(search({ includeArchived: true }).total).toBe(2);
  });

  it('keeps project and archive filters when query is supplied', () => {
    const active = add('target');
    const archived = add('target archived', 1);
    service.archiveLocation(archived.id, 'project-a');
    add('target other project', 2, { projectId: 'project-b' });
    expect(search({ query: 'target' })).toMatchObject({ records: [{ id: active.id }], total: 1 });
    expect(search({ query: 'target', includeArchived: true }).total).toBe(2);
  });

  it.each(['%', '_', '\\', "' OR 1=1 --"])('treats %s as literal query text', (query) => {
    const target = add(`literal ${query} marker`);
    add('literal broad marker', 1);
    expect(search({ query })).toMatchObject({ records: [{ id: target.id }], total: 1 });
  });

  it('retains blank-query listing, zero-limit total and approved ordering', () => {
    const first = add('A', 0);
    const second = add('B', 1);
    expect(search({ query: '  ', orderBy: 'name DESC' }).records.map((row) => row.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect(search({ limit: 0 })).toEqual({ records: [], total: 2 });
  });

  it.each([
    { limit: -1 },
    { limit: 1.5 },
    { limit: Infinity },
    { offset: -1 },
    { offset: 0.5 },
    { offset: NaN },
    { orderBy: 'name; DROP TABLE t_location' },
    { orderBy: 'random()' },
    { query: 4 },
  ])('rejects unsafe query parameters %j before SQLite execution', (options) => {
    expect(() => search(options as FindByProjectOptions)).toThrow(
      expect.objectContaining({ code: DB_ERROR_CODES.INVALID_QUERY_PARAMS }),
    );
    expect(db.prepare('SELECT COUNT(*) AS count FROM t_location').get()).toEqual({ count: 0 });
  });
});
