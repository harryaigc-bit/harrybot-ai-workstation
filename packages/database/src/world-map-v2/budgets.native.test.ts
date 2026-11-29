import * as fs from 'node:fs';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { authority, fixture, request } from './fixtures.test-support';
import { RevisionStore } from './revision-store';
import { installWorldMapV2Schema } from './schema';

const fixtures: ReturnType<typeof fixture>[] = [];
const setup = () => {
  const f = fixture();
  fixtures.push(f);
  return f;
};
afterEach(() => {
  for (const f of fixtures.splice(0)) if (f.db.open) f.close();
});
describe('WorldMap V2 retained history and root ownership budgets', () => {
  it('refuses root reuse by an unrelated database before any history resources are removed', () => {
    const f = setup();
    f.store.save(authority, request(5));
    const second = new Database(path.join(f.directory, 'different.sqlite'));
    try {
      installWorldMapV2Schema(second);
      expect(() => new RevisionStore(second, f.root)).toThrow('STORAGE_ROOT_DATABASE_MISMATCH');
    } finally {
      second.close();
    }
    expect(f.store.load(authority)).toEqual(request(5).snapshot);
  });
  it('refuses copied DB sharing a root, while reopening the original remains valid', () => {
    const f = setup();
    f.store.save(authority, request(5));
    f.close();
    const copied = path.join(f.directory, 'copied.sqlite');
    fs.copyFileSync(f.filename, copied);
    const clone = new Database(copied);
    try {
      expect(() => new RevisionStore(clone, f.root)).toThrow('STORAGE_ROOT_DATABASE_MISMATCH');
    } finally {
      clone.close();
    }
    const original = new Database(f.filename);
    try {
      expect(new RevisionStore(original, f.root).load(authority)).toEqual(request(5).snapshot);
    } finally {
      original.close();
    }
  });
  it('history budget failure publishes no resources or partial head', () => {
    const f = setup();
    const bounded = new RevisionStore(f.db, f.root, { maxHistoryBytes: 1 });
    expect(() => bounded.save(authority, request())).toThrow('HISTORY_BUDGET');
    expect(f.store.list(authority)).toHaveLength(0);
    expect(f.db.prepare('SELECT * FROM wmv2_heads').all()).toHaveLength(0);
    expect(fs.readdirSync(path.join(f.root, 'blobs'))).toEqual([]);
  });
  it('revocation at the last precommit hook rolls back the entire save', () => {
    const f = setup();
    let active = true;
    const scoped = { ...authority, active: () => active };
    const store = new RevisionStore(f.db, f.root, {
      fault: (point) => {
        if (point === 'beforeCommit') active = false;
      },
    });
    expect(() => store.save(scoped, request())).toThrow('REVOKED');
    expect(f.store.list(authority)).toHaveLength(0);
    expect(f.store.recover(authority).removedBlobs).toBe(1);
  });
});
