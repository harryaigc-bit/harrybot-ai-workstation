// node --test scripts/facs-cleanup — runs the executor against SYNTHETIC trees only (never the real asset folder).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { CleanupAbort, parseCsv, run, sha256File } from './t1-t2-cleanup.mjs';

const sha = (text) => createHash('sha256').update(text).digest('hex');
let work;
let root;
let opts;
let counter = 0;
/** A fresh, separate tree for tests that need a different file set. */
function rebuild(extra) {
  counter += 1;
  root = join(work, `tree-${counter}`).split(String.fromCharCode(92)).join('/');
  mkdirSync(root, { recursive: true });
  return build(extra);
}

/** Builds a tree + manifest + classification + keep list + authorization. */
function build(extra = {}) {
  const files = {
    'exports/a.glb': {
      body: 'AAA',
      cls: 'SAFE_TO_DELETE',
      tranche: 'T1',
      keep: 'HOLD_SCOPE_REVIEW',
    },
    'handoff/pkg/note.md': {
      body: 'note',
      cls: 'SAFE_TO_DELETE',
      tranche: 'T1',
      keep: 'HOLD_SCOPE_REVIEW',
    },
    'handoff/pkg/LICENSE': { body: 'MIT', cls: 'MUST_RETAIN', keep: 'HOLD_SCOPE_REVIEW' },
    'source/CAND/model.blend': {
      body: 'BBB',
      cls: 'SAFE_TO_DELETE',
      tranche: 'T2',
      keep: 'HOLD_SCOPE_REVIEW',
      readOnly: true,
    },
    'source/KEEPDIR/x.txt': {
      body: 'xx',
      cls: 'SAFE_TO_DELETE',
      tranche: 'T2',
      keep: 'HOLD_NON_DERIVED',
      reason: 'INDEPENDENT_TOOL_SELF_TEST_NOT_6_FBX_DERIVED',
    },
    'source/BLOCK/original.blend': { body: 'ORIG', cls: 'BLOCKED', keep: 'HOLD_SCOPE_REVIEW' },
    'production/head.glb': { body: 'HEAD', cls: 'MUST_RETAIN', keep: 'ABSOLUTE_PROTECT' },
    'temp/t4/leftover.txt': {
      body: 'T4',
      cls: 'SAFE_TO_DELETE',
      tranche: 'T4',
      keep: 'HOLD_NON_DERIVED',
      reason: 'ACTIVE_BLENDER_MCP_ENVIRONMENT',
    },
    ...extra,
  };
  const classification = ['path,bytes,sha256,class,group,rule,keep_manifest_status'];
  const manifest = ['tranche,path,bytes,sha256,group,rule'];
  const keepLines = ['# test protection list'];
  const prodEntries = [];
  for (const [rel, f] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(join(full, '..'), { recursive: true });
    if (existsSync(full)) chmodSync(full, 0o666);
    writeFileSync(full, f.body);
    if (f.readOnly) chmodSync(full, 0o444);
    const h = sha(f.body);
    classification.push(`${rel},${Buffer.byteLength(f.body)},${h},${f.cls},G,R,${f.keep}`);
    if (f.tranche) manifest.push(`${f.tranche},${rel},${Buffer.byteLength(f.body)},${h},G,R`);
    keepLines.push(
      JSON.stringify({
        path: `${root.replace(/\//g, '\\')}\\${rel.replace(/\//g, '\\')}`,
        kind: 'FILE',
        status: f.keep,
        reason: f.reason ?? 'X',
      }),
    );
    if (rel.startsWith('production/'))
      prodEntries.push({ path: rel.slice('production/'.length), sha256: h });
  }
  const paths = {
    manifest: join(work, 'manifest.csv'),
    classification: join(work, 'classification.csv'),
    keepManifest: join(work, 'KEEP.txt'),
    productionSha256Json: join(work, 'SHA256.json'),
  };
  writeFileSync(paths.manifest, manifest.join('\n') + '\n');
  writeFileSync(paths.classification, classification.join('\n') + '\n');
  writeFileSync(paths.keepManifest, keepLines.join('\n') + '\n');
  writeFileSync(paths.productionSha256Json, JSON.stringify({ files: prodEntries }));
  const listed = parseCsv(readFileSync(paths.manifest, 'utf8')).filter((r) =>
    ['T1', 'T2'].includes(r.tranche),
  );
  const listHash = sha(
    [...listed]
      .sort((x, y) => x.path.localeCompare(y.path))
      .map((r) => `${r.path}\t${r.sha256}\t${r.bytes}`)
      .join('\n'),
  );
  const authorization = {
    authorizedBy: 'user',
    authorizationStatement: 'I authorize the controlled deletion of T1 + T2 only',
    authorizedAt: '2026-10-28T00:00:00Z',
    scope: ['T1', 'T2'],
    manifestSha256: sha(readFileSync(paths.manifest, 'utf8')),
    fileCount: listed.length,
    filesListSha256: listHash,
    keepManifestSha256: sha256File(paths.keepManifest),
    keepManifestWaiver: { scope: 'listed-files-only' },
  };
  return { ...paths, root, authorization, mode: 'execute', keepDirs: ['source/KEEPDIR'] };
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'facs-cleanup-test-'));
  root = join(work, 'facs-head').replace(/\\/g, '/');
  mkdirSync(root, { recursive: true });
  opts = build();
});
afterEach(() => {
  // remove the synthetic tree file by file (never recursive over a link)
  const dropTree = (dir) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const st = lstatSync(full);
      if (st.isSymbolicLink()) rmdirSync(full);
      else if (st.isDirectory()) {
        dropTree(full);
        rmdirSync(full);
      } else {
        chmodSync(full, 0o666);
        unlinkSync(full);
      }
    }
  };
  dropTree(work);
  rmdirSync(work);
});

const exists = (rel) => existsSync(join(root, rel));

describe('T1/T2 cleanup executor (synthetic trees)', () => {
  it('preflight changes nothing', () => {
    const out = run({ ...opts, mode: 'preflight' });
    assert.equal(out.files, 4);
    for (const rel of ['exports/a.glb', 'source/CAND/model.blend', 'handoff/pkg/note.md'])
      assert.ok(exists(rel));
  });

  it('execute deletes exactly the listed files, clears read-only on them, removes only emptied directories, keeps the keep-dir', () => {
    const out = run({ ...opts });
    assert.equal(out.ok, true, JSON.stringify(out.problems));
    assert.equal(out.deleted, 4);
    for (const gone of [
      'exports/a.glb',
      'handoff/pkg/note.md',
      'source/CAND/model.blend',
      'source/KEEPDIR/x.txt',
    ])
      assert.ok(!exists(gone), gone);
    for (const kept of [
      'handoff/pkg/LICENSE',
      'source/BLOCK/original.blend',
      'production/head.glb',
      'temp/t4/leftover.txt',
    ])
      assert.ok(exists(kept), kept);
    assert.ok(!exists('exports'), 'emptied directory removed');
    assert.ok(!exists('source/CAND'), 'emptied directory removed');
    assert.ok(exists('source/KEEPDIR'), 'keep-dir stays even though it is empty');
    assert.ok(exists('handoff/pkg'), 'a directory that still holds a retained file stays');
    assert.equal(out.filesAfter, 4);
  });

  it('refuses to execute without a complete authorization', () => {
    assert.throws(() => run({ ...opts, authorization: undefined }), CleanupAbort);
    assert.throws(
      () => run({ ...opts, authorization: { ...opts.authorization, scope: ['T1', 'T2', 'T3'] } }),
      /scope must be exactly T1 \+ T2/,
    );
    assert.throws(
      () => run({ ...opts, authorization: { ...opts.authorization, manifestSha256: 'x' } }),
      /manifest changed/,
    );
    assert.throws(
      () => run({ ...opts, authorization: { ...opts.authorization, fileCount: 5 } }),
      /file count/,
    );
    assert.ok(exists('exports/a.glb'));
  });

  it('aborts before any deletion when a listed file changed', () => {
    chmodSync(join(root, 'source/CAND/model.blend'), 0o666);
    writeFileSync(join(root, 'source/CAND/model.blend'), 'CHANGED');
    assert.throws(() => run({ ...opts }), /SHA-256 changed|size changed/);
    assert.ok(exists('exports/a.glb') && exists('handoff/pkg/note.md'));
  });

  it('aborts when a file that must stay changed', () => {
    writeFileSync(join(root, 'source/BLOCK/original.blend'), 'TAMPERED');
    assert.throws(() => run({ ...opts }), /changed since the audit/);
    assert.ok(exists('exports/a.glb'));
  });

  it('aborts when an unclassified file appeared or a classified file vanished', () => {
    writeFileSync(join(root, 'exports/new.bin'), 'new');
    assert.throws(() => run({ ...opts }), /did not classify/);
    unlinkSync(join(root, 'exports/new.bin'));
    unlinkSync(join(root, 'handoff/pkg/LICENSE'));
    assert.throws(() => run({ ...opts }), /missing on disk/);
    assert.ok(exists('exports/a.glb'));
  });

  it('aborts if a protected KEEP status would have to be lifted, or the list is not SAFE', () => {
    const o = rebuild({
      'exports/b.glb': {
        body: 'B',
        cls: 'SAFE_TO_DELETE',
        tranche: 'T1',
        keep: 'ABSOLUTE_PROTECT',
      },
    });
    assert.throws(() => run({ ...o }), /may not be lifted/);
    const o2 = rebuild({
      'exports/c.glb': { body: 'C', cls: 'MUST_RETAIN', tranche: 'T1', keep: 'HOLD_SCOPE_REVIEW' },
    });
    assert.throws(() => run({ ...o2 }), /is MUST_RETAIN, not SAFE_TO_DELETE/);
  });

  it('refuses manifest paths in protected areas or outside the root', () => {
    const o = rebuild({
      'production/extra.txt': {
        body: 'P',
        cls: 'SAFE_TO_DELETE',
        tranche: 'T1',
        keep: 'HOLD_SCOPE_REVIEW',
      },
    });
    assert.throws(() => run({ ...o, mode: 'preflight' }), /protected area/);
    const o2 = rebuild({});
    writeFileSync(o2.manifest, readFileSync(o2.manifest, 'utf8') + 'T1,../escape.txt,1,00,G,R\n');
    assert.throws(() => run({ ...o2, mode: 'preflight' }), /clean relative path/);
  });

  it('never follows or deletes a junction, and refuses a listed file below one', () => {
    const outside = join(work, 'outside-target');
    mkdirSync(outside);
    writeFileSync(join(outside, 'precious.txt'), 'precious');
    symlinkSync(outside, join(root, 'temp', 'linked'), 'junction');
    const withLink = { ...opts, expectedLinks: ['temp/linked'] };
    // the junction is reported, not entered: its target is not part of the tree and is left untouched
    const out = run({ ...withLink });
    assert.equal(out.ok, true, JSON.stringify(out.problems));
    assert.deepEqual(out.links, ['temp/linked']);
    assert.ok(lstatSync(join(root, 'temp', 'linked')).isSymbolicLink());
    assert.equal(readFileSync(join(outside, 'precious.txt'), 'utf8'), 'precious');
    // an unexpected link aborts
    assert.throws(() => run({ ...opts, mode: 'preflight', expectedLinks: [] }), /unexpected links/);
    rmdirSync(join(root, 'temp', 'linked'));
  });

  it('a directory that still has an unlisted file is never removed (no recursive delete)', () => {
    const o = rebuild({
      'exports/extra-keep.txt': { body: 'keep me', cls: 'BLOCKED', keep: 'HOLD_SCOPE_REVIEW' },
    });
    const out = run({ ...o });
    assert.equal(out.ok, true);
    assert.ok(exists('exports/extra-keep.txt'));
    assert.ok(!exists('exports/a.glb'));
  });

  it('production manifest hashes are re-checked', () => {
    writeFileSync(
      opts.productionSha256Json,
      JSON.stringify({ files: [{ path: 'head.glb', sha256: '0'.repeat(64) }] }),
    );
    assert.throws(() => run({ ...opts, mode: 'preflight' }), /production manifest hash mismatch/);
  });
});
