import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { authority, fixture, request } from './fixtures.test-support';
import { RevisionStore } from './revision-store';
import type { FaultPoint } from './contracts';

// A disposable child loads the actual TS implementation and exits without JS
// unwinding. This exercises filesystem leftovers and SQLite journal recovery.
const child = String.raw`
  const fs = require('node:fs');
  const ts = require('typescript');
  require.extensions['.ts'] = (module, filename) => {
    const source = fs.readFileSync(filename, 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true
    }});
    module._compile(compiled.outputText, filename);
  };
  const Database = require('better-sqlite3');
  const { RevisionStore } = require('./src/world-map-v2/revision-store.ts');
  const { authority, snapshot } = require('./src/world-map-v2/fixtures.test-support.ts');
  const [filename, root, point, operationId] = process.argv.slice(1);
  const db = new Database(filename);
  const store = new RevisionStore(db, root, { fault: current => {
    if (current === point) process.exit(77);
  }});
  store.save(authority, { operationId, expectedHead: 0,
    sessionEpoch: authority.sessionEpoch, snapshot: snapshot(30) });
  process.exit(78);
`;

const open: Database.Database[] = [];
afterEach(() => {
  for (const db of open.splice(0)) if (db.open) db.close();
});
describe('WorldMap V2 actual process-crash recovery', () => {
  it.each<FaultPoint>(['staged', 'linked', 'published', 'beforeCommit', 'afterCommit'])(
    'reopens safely after abrupt process exit at %s',
    (point) => {
      const f = fixture();
      f.close();
      const input = request(30);
      const output = spawnSync(
        process.execPath,
        ['-e', child, f.filename, f.root, point, input.operationId],
        {
          cwd: process.cwd(),
          encoding: 'utf8',
          timeout: 20_000,
        },
      );
      expect(output.stderr).toBe('');
      expect(output.status).toBe(77);
      const db = new Database(f.filename);
      open.push(db);
      const store = new RevisionStore(db, f.root);
      const committed = point === 'afterCommit';
      expect(store.list(authority)).toHaveLength(committed ? 1 : 0);
      store.recover(authority);
      expect(store.recover(authority)).toEqual({ removedBlobs: 0, removedStaging: 0 });
      expect(fs.readdirSync(path.join(f.root, 'staging'))).toEqual([]);
      const ack = store.save(authority, input);
      expect(ack.revision).toBe(1);
      expect(store.load(authority)).toEqual(input.snapshot);
    },
  );
});
