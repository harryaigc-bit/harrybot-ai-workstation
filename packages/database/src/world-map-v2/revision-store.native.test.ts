import * as fs from 'node:fs';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { authority, fixture, request, snapshot } from './fixtures.test-support';
import { RevisionStore } from './revision-store';
import { MAX_CHUNK_BYTES, type FaultPoint } from './contracts';

const fixtures: ReturnType<typeof fixture>[] = [];
const setup = (options: Parameters<typeof fixture>[0] = {}) => {
  const value = fixture(options);
  fixtures.push(value);
  return value;
};
afterEach(() => {
  for (const value of fixtures.splice(0)) if (value.db.open) value.close();
});

describe('WorldMap V2 native immutable revision storage', () => {
  it('explicit save, close/reopen, validity and float bytes round-trip exactly', () => {
    const f = setup();
    const input = request(0.1);
    f.store.save(authority, input);
    f.close();
    const db = new Database(f.filename);
    try {
      const reopened = new RevisionStore(db, f.root);
      expect(reopened.load(authority)).toEqual(input.snapshot);
      expect(reopened.load(authority).samples[24]).toBe(0);
    } finally {
      db.close();
    }
  });
  it('restores history as a new immutable revision retaining all earlier resources', () => {
    const f = setup();
    const first = request(10);
    f.store.save(authority, first);
    f.store.save(authority, request(20, 1));
    f.store.save(authority, { ...request(0, 2), snapshot: f.store.load(authority, 1) });
    expect(f.store.list(authority).map((row) => [row.revision, row.parentRevision])).toEqual([
      [1, 0],
      [2, 1],
      [3, 2],
    ]);
    expect(f.store.load(authority)).toEqual(first.snapshot);
    expect(f.store.load(authority, 2)).toEqual(snapshot(20));
    expect(f.store.recover(authority)).toEqual({ removedBlobs: 0, removedStaging: 0 });
    expect(f.store.load(authority, 2)).toEqual(snapshot(20));
    expect(() => f.db.exec('UPDATE wmv2_revisions SET revision=9')).toThrow('Immutable');
    expect(() => f.db.exec('DELETE FROM wmv2_revisions')).toThrow('Immutable');
  });
  it('deduplicates lost acknowledgment retry even after head advances', () => {
    const f = setup();
    const input = request(10);
    const ack = f.store.save(authority, input);
    f.store.save(authority, request(20, 1));
    expect(f.store.save(authority, input)).toEqual(ack);
    expect(f.store.list(authority)).toHaveLength(2);
    expect(() => f.store.save(authority, { ...input, snapshot: snapshot(30) })).toThrow(
      'OPERATION_PAYLOAD',
    );
    expect(() => f.store.save(authority, { ...input, expectedHead: 2 })).toThrow(
      'OPERATION_PAYLOAD',
    );
  });
  it('serializes two connections with explicit expected-head conflict', () => {
    const f = setup();
    const other = new Database(f.filename);
    try {
      const second = new RevisionStore(other, f.root);
      f.store.save(authority, request(10));
      expect(() => second.save(authority, request(20))).toThrow('REVISION_CONFLICT');
      expect(second.load(authority)).toEqual(snapshot(10));
    } finally {
      other.close();
    }
  });
  it('splits real terrain bytes into bounded hashed chunks', () => {
    const f = setup();
    const large = { ...request(), snapshot: snapshot(1, 300) };
    f.store.save(authority, large);
    const sizes = fs
      .readdirSync(path.join(f.root, 'blobs'))
      .map((name) => fs.statSync(path.join(f.root, 'blobs', name)).size);
    expect(sizes).toHaveLength(2);
    expect(Math.max(...sizes)).toBe(MAX_CHUNK_BYTES);
    expect(f.store.load(authority)).toEqual(large.snapshot);
  });
  it.each<FaultPoint>(['staging', 'staged', 'publication', 'published', 'beforeCommit'])(
    '%s failure rolls DB back; recovery is repeatable',
    (point) => {
      const f = setup({
        fault: (current) => {
          if (current === point) throw new Error(`injected:${point}`);
        },
      });
      expect(() => f.store.save(authority, request(10))).toThrow(`injected:${point}`);
      expect(f.store.list(authority)).toEqual([]);
      expect(f.db.prepare('SELECT * FROM wmv2_heads').all()).toEqual([]);
      const recovered = new RevisionStore(f.db, f.root);
      recovered.recover(authority);
      expect(recovered.recover(authority)).toEqual({ removedBlobs: 0, removedStaging: 0 });
      expect(fs.readdirSync(path.join(f.root, 'blobs'))).toEqual([]);
      expect(fs.readdirSync(path.join(f.root, 'staging'))).toEqual([]);
      expect(recovered.save(authority, request(20)).revision).toBe(1);
    },
  );
  it('afterCommit lost ack leaves durable complete revision and retry recovers acknowledgment', () => {
    const f = setup({
      fault: (point) => {
        if (point === 'afterCommit') throw new Error('lost ack');
      },
    });
    const input = request(10);
    expect(() => f.store.save(authority, input)).toThrow('lost ack');
    const retry = new RevisionStore(f.db, f.root);
    expect(retry.save(authority, input).revision).toBe(1);
    expect(retry.load(authority)).toEqual(input.snapshot);
  });
  it('actual DB abort atomically rolls back head and revision after blob publication', () => {
    const f = setup();
    f.db.exec(
      `CREATE TRIGGER injected_failure BEFORE UPDATE ON wmv2_heads BEGIN SELECT RAISE(ABORT, 'DBFAIL'); END`,
    );
    expect(() => f.store.save(authority, request())).toThrow('DBFAIL');
    expect(f.store.list(authority)).toHaveLength(0);
    expect(f.db.prepare('SELECT * FROM wmv2_heads').all()).toHaveLength(0);
    expect(f.store.recover(authority).removedBlobs).toBe(1);
  });
  it.each(['missing', 'hash', 'size'])(
    'rejects %s corruption without deleting retained history',
    (mode) => {
      const f = setup();
      f.store.save(authority, request(10));
      const filename = path.join(f.root, 'blobs', fs.readdirSync(path.join(f.root, 'blobs'))[0]!);
      if (mode === 'missing') fs.unlinkSync(filename);
      else if (mode === 'size') fs.writeFileSync(filename, new Uint8Array(1));
      else {
        const bytes = fs.readFileSync(filename);
        bytes[0] = bytes[0]! ^ 1;
        fs.writeFileSync(filename, bytes);
      }
      expect(() => f.store.load(authority)).toThrow();
      expect(() => f.store.recover(authority)).toThrow();
      expect(f.store.list(authority)).toHaveLength(1);
    },
  );
  it('enforces disk budget before any committed resource reference', () => {
    const f = setup({ maxDiskBytes: 1 });
    expect(() => f.store.save(authority, request())).toThrow('DISK_BUDGET');
    expect(f.store.list(authority)).toHaveLength(0);
  });
});
