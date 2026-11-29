import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStandaloneWorldMapDatabase } from '../../../../../packages/database/src/world-map-v2/standalone-database';
import { WorldMapCatalog, cleanName, scopeOf } from './catalog';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const WORK_A = '22222222-2222-4222-8222-222222222222';
const WORK_B = '33333333-3333-4333-8333-333333333333';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

let dir: string;
let opened: ReturnType<typeof openStandaloneWorldMapDatabase>;
let catalog: WorldMapCatalog;

/** The engine writes the head when a first revision is saved; a head row is all the catalog looks at. */
function saveHead(ids: { worldMapId: string; documentId: string }, revision: number): void {
  opened.db
    .prepare('INSERT OR REPLACE INTO wmv2_heads(scope, revision) VALUES (?, ?)')
    .run(scopeOf(PROJECT, ids.worldMapId, ids.documentId), revision);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wmv2-catalog-'));
  mkdirSync(join(dir, 'resources'));
  opened = openStandaloneWorldMapDatabase(join(dir, 'world-map-v2.sqlite'), join(dir, 'resources'));
  WorldMapCatalog.install(opened.db);
  catalog = new WorldMapCatalog(opened.db, false);
});
afterEach(() => {
  opened.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('WorldMapCatalog', () => {
  it('lists a map only after its first Save created a head revision', () => {
    const ids = catalog.create(PROJECT, WORK_A, '雾港', 'BLANK');
    expect(catalog.list(PROJECT, WORK_A)).toEqual([]);
    saveHead(ids, 1);
    const [card] = catalog.list(PROJECT, WORK_A);
    expect(card).toMatchObject({ name: '雾港', origin: 'BLANK', headRevision: 1, meta: null });
  });

  it('keeps works apart and lists the whole project when no work is named', () => {
    const a = catalog.create(PROJECT, WORK_A, 'A', 'BLANK');
    const b = catalog.create(PROJECT, WORK_B, 'B', 'GENERATED');
    saveHead(a, 1);
    saveHead(b, 2);
    expect(catalog.list(PROJECT, WORK_A).map((m) => m.name)).toEqual(['A']);
    expect(catalog.list(PROJECT, WORK_B).map((m) => m.name)).toEqual(['B']);
    expect(
      catalog
        .list(PROJECT)
        .map((m) => m.name)
        .sort(),
    ).toEqual(['A', 'B']);
    expect(catalog.list('44444444-4444-4444-8444-444444444444')).toEqual([]);
  });

  it('refuses invalid names, origins, work ids and over-long notes', () => {
    expect(() => catalog.create(PROJECT, WORK_A, '   ', 'BLANK')).toThrow();
    expect(() => catalog.create(PROJECT, WORK_A, 'x'.repeat(81), 'BLANK')).toThrow();
    expect(() => catalog.create(PROJECT, WORK_A, 'a\u0000b', 'BLANK')).toThrow();
    expect(() => catalog.create(PROJECT, 'not-a-uuid', 'ok', 'BLANK')).toThrow();
    expect(() => catalog.create(PROJECT, WORK_A, 'ok', 'NOPE' as never)).toThrow();
    expect(() => catalog.create(PROJECT, WORK_A, 'ok', 'BLANK', 'n'.repeat(201))).toThrow();
    expect(cleanName('  好  ')).toBe('好');
  });

  it('never writes through a read-only catalog', () => {
    const ids = catalog.create(PROJECT, WORK_A, 'A', 'BLANK');
    saveHead(ids, 1);
    const readOnly = new WorldMapCatalog(opened.db, true);
    expect(() => readOnly.create(PROJECT, WORK_A, 'B', 'BLANK')).toThrow(/只读/);
    expect(() =>
      readOnly.recordSaved(
        PROJECT,
        ids.worldMapId,
        1,
        { widthMeters: 1, heightMeters: 1, objectCount: 0 },
        null,
      ),
    ).toThrow(/只读/);
    expect(readOnly.list(PROJECT, WORK_A)).toHaveLength(1);
  });

  it('records card facts and a PNG thumbnail only for a verified revision', () => {
    const ids = catalog.create(PROJECT, WORK_A, 'A', 'BLANK');
    const meta = { widthMeters: 4000, heightMeters: 4000, objectCount: 3 };
    expect(() => catalog.recordSaved(PROJECT, ids.worldMapId, 1, meta, null)).toThrow();
    saveHead(ids, 2);
    expect(() => catalog.recordSaved(PROJECT, ids.worldMapId, 3, meta, null)).toThrow();
    expect(() => catalog.recordSaved(PROJECT, ids.worldMapId, 0, meta, null)).toThrow();
    expect(() =>
      catalog.recordSaved(PROJECT, ids.worldMapId, 2, { ...meta, widthMeters: -1 }, null),
    ).toThrow();
    expect(() =>
      catalog.recordSaved(
        PROJECT,
        ids.worldMapId,
        2,
        meta,
        new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
      ),
    ).toThrow();
    expect(() =>
      catalog.recordSaved(
        PROJECT,
        ids.worldMapId,
        2,
        meta,
        new Uint8Array(64 * 1024 + 1).fill(0x89),
      ),
    ).toThrow();
    catalog.recordSaved(PROJECT, ids.worldMapId, 2, meta, PNG);
    const [card] = catalog.list(PROJECT, WORK_A);
    expect(card?.meta).toEqual(meta);
    expect([...(card?.thumbnail ?? [])]).toEqual([...PNG]);
    // a later Save without a new thumbnail keeps the previous one
    catalog.recordSaved(PROJECT, ids.worldMapId, 2, { ...meta, objectCount: 4 }, null);
    expect(catalog.list(PROJECT, WORK_A)[0]?.thumbnail).not.toBeNull();
  });

  it('drops only an abandoned create, never a map that has history', () => {
    const abandoned = catalog.create(PROJECT, WORK_A, 'gone', 'BLANK');
    const kept = catalog.create(PROJECT, WORK_A, 'kept', 'BLANK');
    saveHead(kept, 1);
    catalog.discardUnsaved(PROJECT, abandoned.worldMapId);
    catalog.discardUnsaved(PROJECT, kept.worldMapId);
    expect(catalog.get(PROJECT, abandoned.worldMapId)).toBeNull();
    expect(catalog.get(PROJECT, kept.worldMapId)).not.toBeNull();
  });

  it('answers get() only for this project and for well-formed identifiers', () => {
    const ids = catalog.create(PROJECT, WORK_A, 'A', 'BLANK');
    expect(catalog.get(PROJECT, ids.worldMapId)?.documentId).toBe(ids.documentId);
    expect(catalog.get('44444444-4444-4444-8444-444444444444', ids.worldMapId)).toBeNull();
    expect(catalog.get(PROJECT, "x' OR 1=1 --")).toBeNull();
  });

  it('treats a database that never had the catalog as empty without writing', () => {
    const bare = mkdtempSync(join(tmpdir(), 'wmv2-bare-'));
    mkdirSync(join(bare, 'resources'));
    const other = openStandaloneWorldMapDatabase(join(bare, 'w.sqlite'), join(bare, 'resources'));
    try {
      const empty = new WorldMapCatalog(other.db, true);
      expect(empty.list(PROJECT, WORK_A)).toEqual([]);
      expect(empty.get(PROJECT, '55555555-5555-4555-8555-555555555555')).toBeNull();
    } finally {
      other.close();
      rmSync(bare, { recursive: true, force: true });
    }
  });
});
