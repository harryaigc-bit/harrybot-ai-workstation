import { spawnSync } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DraftPageDiskStore } from './draft-page-store';
import { fixture, page, scope } from './draft-page-test-support';
import type { DraftPageFaultPoint } from './draft-page-types';

// Loads the actual implementation in a disposable Node process. Abrupt exit
// bypasses JS cleanup; no SQLite dependency or native ABI switching is involved.
const child = String.raw`
  const fs = require('node:fs');
  const ts = require('typescript');
  require.extensions['.ts'] = (module, filename) => {
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    });
    module._compile(compiled.outputText, filename);
  };
  const { DraftPageDiskStore } = require('./src/world-map-v2/draft-page-store.ts');
  const [root, rawScope, point] = process.argv.slice(1);
  const scope = JSON.parse(rawScope);
  const store = new DraftPageDiskStore(root, scope, { fault: current => {
    if (current === point) process.exit(77);
  }});
  store.commit(scope, 0, 1, [
    { id: '0:0', bytes: new Uint8Array(327680).fill(3), expectedVersion: 0 },
    { id: '1:0', bytes: new Uint8Array(327680).fill(4), expectedVersion: 0 }
  ]).then(() => process.exit(78), error => { process.stderr.write(String(error)); process.exit(79); });
`;

describe('draft atomic batch recovery after actual process termination', () => {
  it.each<DraftPageFaultPoint>(['staged', 'pagePublished', 'beforeHead', 'afterHead'])(
    'reopens with a whole old or whole new manifest after %s',
    async (point) => {
      const { root, store } = await fixture();
      const initial = await store.commit(scope, null, 0, [page(), page(2, '1:0')]);
      const output = spawnSync(
        process.execPath,
        ['-e', child, root, JSON.stringify(scope), point],
        {
          cwd: process.cwd(),
          encoding: 'utf8',
          timeout: 20_000,
          windowsHide: true,
        },
      );
      expect(output.stderr).toBe('');
      expect(output.status).toBe(77);
      const restarted = new DraftPageDiskStore(root, scope);
      const recovered = await restarted.readManifest(scope);
      if (point === 'afterHead') {
        expect(recovered?.draftRevision).toBe(1);
        expect(await restarted.load(scope, recovered!.pages[0]!)).toEqual(page(3).bytes);
        expect(await restarted.load(scope, recovered!.pages[1]!)).toEqual(page(4).bytes);
      } else {
        expect(recovered).toEqual(initial);
        expect(await restarted.load(scope, initial.pages[0]!)).toEqual(page().bytes);
        expect(await restarted.load(scope, initial.pages[1]!)).toEqual(page(2).bytes);
      }
      await restarted.recover(scope);
      expect(await restarted.recover(scope)).toEqual({ removedStaging: 0 });
      expect(await readdir(join(root, 'staging'))).toEqual([]);
    },
  );
});
