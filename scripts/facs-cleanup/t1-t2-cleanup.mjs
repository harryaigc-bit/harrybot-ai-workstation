// Controlled deletion of the approved FACS art-head files (tranches T1 + T2 of the audit at f5c8882) — and nothing else.
//
//   node scripts/facs-cleanup/t1-t2-cleanup.mjs --mode preflight|execute --root D:/hairuibo-3d-assets/facs-head \
//        --manifest <FACS_PROPOSED_DELETE_MANIFEST.csv> --classification <FACS_ASSET_CLASSIFICATION_FULL.csv> \
//        --authorization <json> --receipt <path> [--keep-dir temp/skill-selftest ...] [--external <path>=<sha256> ...]
//
// Design rules (each one is enforced in code and covered by tests):
//   - `preflight` never writes anything. `execute` runs the SAME preflight first; any failed check aborts before the first deletion.
//   - Only files named in the manifest (tranche T1/T2) are deleted, one by one, by exact path; read-only attributes are cleared on
//     those files only. No recursive delete anywhere; directories are removed with a non-recursive rmdir, only if the deletion
//     itself emptied them, never a `--keep-dir`.
//   - Links / junctions are never followed, never entered, never deleted (the walk reports them; a listed file below a link aborts).
//   - The standing KEEP_MANIFEST is read, never edited; protection is lifted only for the individually listed files and only
//     with an authorization record that names the manifest hash and the exact file list hash.
//   - Every file on disk must be classified and unchanged (size + SHA-256) before anything is deleted; every file that is not
//     deleted must still be unchanged afterwards.
import { createHash } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  readlinkSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const AUTHORIZED_TRANCHES = ['T1', 'T2'];

export class CleanupAbort extends Error {
  constructor(check, detail) {
    super(`ABORT [${check}] ${detail}`);
    this.check = check;
  }
}
const abort = (check, detail) => {
  throw new CleanupAbort(check, detail);
};

export function sha256File(path) {
  const hash = createHash('sha256');
  const fd = openSync(path, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1 << 22);
    for (
      let n = readSync(fd, buffer, 0, buffer.length, null);
      n > 0;
      n = readSync(fd, buffer, 0, buffer.length, null)
    )
      hash.update(buffer.subarray(0, n));
  } finally {
    closeSync(fd);
  }
  return hash.digest('hex');
}
const sha256Text = (text) => createHash('sha256').update(text).digest('hex');

/** Minimal RFC-4180 CSV reader (quoted fields, doubled quotes, CRLF), UTF-8 BOM tolerant. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows;
  return body.map((values) =>
    Object.fromEntries(header.map((name, index) => [name, values[index] ?? ''])),
  );
}

const norm = (p) => p.split(sep).join('/');

/** Walks without following links. Returns regular files and the links found (never entered). */
export function walk(root) {
  const files = [];
  const links = [];
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const rel = norm(relative(root, full));
      const st = lstatSync(full);
      if (st.isSymbolicLink()) links.push(rel);
      else if (st.isDirectory()) visit(full);
      else if (st.isFile()) files.push({ rel, size: st.size });
      else abort('walk', `unsupported entry type: ${rel}`);
    }
  };
  visit(root);
  return { files, links };
}

function loadKeep(keepPath, root) {
  const prefix = norm(resolve(root)).toLowerCase() + '/';
  const status = new Map();
  for (const line of readFileSync(keepPath, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const row = JSON.parse(line);
    if (row.kind !== 'FILE') continue;
    const p = row.path.replace(/\\/g, '/');
    if (p.toLowerCase().startsWith(prefix))
      status.set(p.slice(prefix.length), { status: row.status, reason: row.reason ?? '' });
  }
  return status;
}

/** All checks. Throws CleanupAbort on the first failure; writes nothing. */
export function preflight(options) {
  const root = resolve(options.root);
  const log = options.log ?? (() => undefined);
  const result = { checks: [] };
  const pass = (name, detail) => {
    result.checks.push({ name, detail });
    log(`PASS ${name}: ${detail}`);
  };

  // --- manifest: exactly the authorized tranches, exact membership
  const manifestText = readFileSync(options.manifest, 'utf8');
  const manifestRows = parseCsv(manifestText).filter((r) =>
    AUTHORIZED_TRANCHES.includes(r.tranche),
  );
  const listed = manifestRows.map((r) => ({
    path: r.path,
    bytes: Number(r.bytes),
    sha256: r.sha256,
    tranche: r.tranche,
    group: r.group,
  }));
  if (listed.length === 0) abort('manifest', 'no T1/T2 rows');
  const seen = new Set();
  for (const f of listed) {
    if (seen.has(f.path)) abort('manifest', `duplicate path ${f.path}`);
    seen.add(f.path);
    if (
      isAbsolute(f.path) ||
      f.path.split('/').includes('..') ||
      f.path.includes('\\') ||
      f.path.startsWith('/')
    )
      abort('manifest', `path is not a clean relative path: ${f.path}`);
    if (
      !resolve(root, f.path)
        .toLowerCase()
        .startsWith(root.toLowerCase() + sep)
    )
      abort('manifest', `path leaves the root: ${f.path}`);
    if (
      f.path.startsWith('temp/d2-setup-audit/') ||
      f.path.startsWith('production/') ||
      f.path.startsWith('references/')
    )
      abort('manifest', `path is in a protected area: ${f.path}`);
  }
  const auth = options.authorization;
  if (options.mode === 'execute') {
    const a = auth;
    if (!a || a.authorizedBy !== 'user' || !a.authorizationStatement || !a.authorizedAt)
      abort('authorization', 'missing or incomplete authorization record');
    if (JSON.stringify(a.scope) !== JSON.stringify(AUTHORIZED_TRANCHES))
      abort('authorization', 'scope must be exactly T1 + T2');
    if (a.manifestSha256 !== sha256Text(manifestText))
      abort('authorization', 'manifest changed since it was authorized');
    if (a.fileCount !== listed.length)
      abort(
        'authorization',
        `file count ${listed.length} differs from the authorized ${a.fileCount}`,
      );
    const listHash = sha256Text(
      [...listed]
        .sort((x, y) => x.path.localeCompare(y.path))
        .map((f) => `${f.path}\t${f.sha256}\t${f.bytes}`)
        .join('\n'),
    );
    if (a.filesListSha256 !== listHash)
      abort('authorization', 'the exact file list differs from the authorized list');
    if (a.keepManifestWaiver?.scope !== 'listed-files-only')
      abort('authorization', 'KEEP_MANIFEST waiver must be limited to the listed files');
  }
  pass(
    'manifest',
    `${listed.length} files (${AUTHORIZED_TRANCHES.map((t) => `${t}: ${listed.filter((f) => f.tranche === t).length}`).join(', ')})`,
  );

  // --- the whole tree: membership, links, classification, size + hash of EVERY file
  const classification = new Map(
    parseCsv(readFileSync(options.classification, 'utf8')).map((r) => [r.path, r]),
  );
  const { files, links } = walk(root);
  if (
    options.expectedLinks &&
    JSON.stringify([...links].sort()) !== JSON.stringify([...options.expectedLinks].sort())
  )
    abort('links', `unexpected links/junctions: ${links.join(', ')}`);
  const onDisk = new Map(files.map((f) => [f.rel, f]));
  for (const rel of onDisk.keys())
    if (!classification.has(rel))
      abort('membership', `file on disk that the audit did not classify: ${rel}`);
  for (const rel of classification.keys())
    if (!onDisk.has(rel)) abort('membership', `classified file missing on disk: ${rel}`);
  if (options.expectedFileCount && files.length !== options.expectedFileCount)
    abort('membership', `${files.length} files on disk, expected ${options.expectedFileCount}`);
  const hashes = new Map();
  for (const f of files) {
    const c = classification.get(f.rel);
    if (f.size !== Number(c.bytes)) abort('integrity', `size changed since the audit: ${f.rel}`);
    const h = sha256File(join(root, f.rel));
    if (h !== c.sha256) abort('integrity', `SHA-256 changed since the audit: ${f.rel}`);
    hashes.set(f.rel, h);
  }
  pass(
    'whole tree',
    `${files.length} files present, classified, size + SHA-256 identical to the audit; ${links.length} link(s) not entered (${links.join(', ') || 'none'})`,
  );

  // --- every listed file: SAFE in the classification, same hash as the manifest, not below a link, regular file
  const linkSet = new Set(links.map((l) => l.toLowerCase()));
  for (const f of listed) {
    const c = classification.get(f.path);
    if (!c) abort('classification', `not classified: ${f.path}`);
    if (c.class !== 'SAFE_TO_DELETE')
      abort('classification', `${f.path} is ${c.class}, not SAFE_TO_DELETE`);
    if (c.sha256 !== f.sha256 || Number(c.bytes) !== f.bytes)
      abort('classification', `manifest and classification disagree: ${f.path}`);
    const parts = f.path.split('/');
    for (let i = 1; i <= parts.length; i += 1)
      if (linkSet.has(parts.slice(0, i).join('/').toLowerCase()))
        abort('junction', `listed file sits below a link: ${f.path}`);
    if (hashes.get(f.path) !== f.sha256) abort('integrity', `hash mismatch: ${f.path}`);
  }
  pass(
    'listed files',
    `${listed.length} files are SAFE_TO_DELETE, hash-identical to the manifest, none below a link`,
  );

  // --- KEEP_MANIFEST: protection may be lifted only for these hold statuses; protected statuses abort
  const keep = loadKeep(options.keepManifest, root);
  if (options.mode === 'execute' && auth.keepManifestSha256 !== sha256File(options.keepManifest))
    abort('keep-manifest', 'KEEP_MANIFEST.txt changed since authorization');
  const liftable = {
    HOLD_SCOPE_REVIEW: () => true,
    HOLD_NON_DERIVED: (reason) => /^INDEPENDENT_TOOL_SELF_TEST/.test(reason),
  };
  const statusCount = {};
  for (const f of listed) {
    const k = keep.get(f.path);
    if (!k) abort('keep-manifest', `not covered by the standing protection list: ${f.path}`);
    if (!liftable[k.status]?.(k.reason))
      abort('keep-manifest', `${f.path} is ${k.status} (${k.reason}) and may not be lifted`);
    statusCount[k.status] = (statusCount[k.status] ?? 0) + 1;
  }
  pass(
    'KEEP_MANIFEST',
    `protection lifted only for the ${listed.length} listed files: ${JSON.stringify(statusCount)}`,
  );

  // --- nothing that must stay is in the delete set; production hashes via its own manifest
  const toDelete = new Set(listed.map((f) => f.path));
  const production =
    options.productionSha256Json && existsSync(options.productionSha256Json)
      ? JSON.parse(readFileSync(options.productionSha256Json, 'utf8').replace(/^\uFEFF/, ''))
      : null;
  if (production) {
    for (const entry of production.files) {
      const rel = `production/${entry.path.replace(/\\/g, '/')}`;
      if (hashes.get(rel) !== entry.sha256)
        abort('production', `production manifest hash mismatch: ${rel}`);
    }
    pass('production', `${production.files.length} manifest hashes match`);
  }
  for (const [path, expected] of Object.entries(options.external ?? {})) {
    if (!existsSync(path) || sha256File(path) !== expected)
      abort('external', `protected external file changed or missing: ${path}`);
  }
  if (Object.keys(options.external ?? {}).length)
    pass(
      'external files',
      `${Object.keys(options.external).length} protected external files unchanged`,
    );

  // --- directories: only those that the deletion itself empties, never a keep-dir, never a link
  const keepDirs = new Set((options.keepDirs ?? []).map((d) => d.replace(/\/+$/, '')));
  const dirFiles = new Map();
  for (const f of files) {
    const parts = f.rel.split('/');
    for (let i = 1; i < parts.length; i += 1) {
      const d = parts.slice(0, i).join('/');
      const e = dirFiles.get(d) ?? { total: 0, gone: 0 };
      e.total += 1;
      if (toDelete.has(f.rel)) e.gone += 1;
      dirFiles.set(d, e);
    }
  }
  const dirs = [...dirFiles.entries()]
    .filter(
      ([d, e]) =>
        e.total === e.gone && !keepDirs.has(d) && ![...keepDirs].some((k) => k.startsWith(`${d}/`)),
    )
    .map(([d]) => d)
    .sort((a, b) => b.split('/').length - a.split('/').length || a.localeCompare(b));
  for (const d of dirs) {
    if (
      links.some(
        (l) =>
          l.toLowerCase().startsWith(`${d.toLowerCase()}/`) || l.toLowerCase() === d.toLowerCase(),
      )
    )
      abort('junction', `directory ${d} contains a link`);
  }
  pass(
    'directories',
    `${dirs.length} directories will be empty and are removed non-recursively; kept: ${[...keepDirs].join(', ') || 'none'}`,
  );

  return { ...result, root, listed, files, links, hashes, classification, dirs, keepDirs };
}

export function run(options) {
  const log = options.log ?? (() => undefined);
  const plan = preflight(options);
  if (options.mode !== 'execute') {
    log('PREFLIGHT ONLY: nothing was changed.');
    return {
      mode: 'preflight',
      checks: plan.checks,
      files: plan.listed.length,
      directories: plan.dirs.length,
    };
  }
  const { root } = plan;
  const deleted = [];
  const removedDirs = [];
  const linkTargets = new Map(plan.links.map((l) => [l, readlinkSync(join(root, l))]));
  try {
    for (const f of plan.listed) {
      const full = join(root, f.path);
      const st = lstatSync(full);
      if (!st.isFile() || st.size !== f.bytes)
        abort('delete', `changed immediately before deletion: ${f.path}`);
      chmodSync(full, 0o666); // clears the read-only attribute of this listed file only
      unlinkSync(full);
      deleted.push(f.path);
    }
    for (const d of plan.dirs) {
      rmdirSync(join(root, d)); // non-recursive: fails if anything is left inside
      removedDirs.push(d);
    }
  } catch (error) {
    log(
      `STOPPED after ${deleted.length} file(s) and ${removedDirs.length} directorie(s): ${error.message}`,
    );
    return { mode: 'execute', ok: false, error: error.message, deleted, removedDirs };
  }

  // --- after: exact inventory
  const after = walk(root);
  const deletedSet = new Set(deleted);
  const problems = [];
  for (const f of after.files) if (deletedSet.has(f.rel)) problems.push(`still present: ${f.rel}`);
  const expected = plan.files.filter((f) => !deletedSet.has(f.rel));
  if (after.files.length !== expected.length)
    problems.push(`file count ${after.files.length}, expected ${expected.length}`);
  const present = new Map(after.files.map((f) => [f.rel, f]));
  for (const f of expected) {
    const now = present.get(f.rel);
    if (!now) problems.push(`missing: ${f.rel}`);
    else if (now.size !== f.size || sha256File(join(root, f.rel)) !== plan.hashes.get(f.rel))
      problems.push(`changed: ${f.rel}`);
  }
  for (const [l, target] of linkTargets) {
    if (!lstatSync(join(root, l)).isSymbolicLink() || readlinkSync(join(root, l)) !== target)
      problems.push(`link changed: ${l}`);
  }
  const result = {
    mode: 'execute',
    ok: problems.length === 0,
    deleted: deleted.length,
    removedDirectories: removedDirs.length,
    filesBefore: plan.files.length,
    filesAfter: after.files.length,
    links: after.links,
    problems,
    deletedPaths: deleted,
    removedDirs,
    checks: plan.checks,
  };
  if (options.receipt) writeFileSync(options.receipt, JSON.stringify(result, null, 2) + '\n');
  return result;
}

// ---------------------------------------------------------------- CLI
const isMain =
  process.argv[1] &&
  resolve(process.argv[1]) ===
    resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  const args = process.argv.slice(2);
  const opt = { keepDirs: [], external: {} };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--mode') opt.mode = args[++i];
    else if (a === '--root') opt.root = args[++i];
    else if (a === '--manifest') opt.manifest = args[++i];
    else if (a === '--classification') opt.classification = args[++i];
    else if (a === '--keep-manifest') opt.keepManifest = args[++i];
    else if (a === '--authorization')
      opt.authorization = JSON.parse(readFileSync(args[++i], 'utf8'));
    else if (a === '--receipt') opt.receipt = args[++i];
    else if (a === '--keep-dir') opt.keepDirs.push(args[++i]);
    else if (a === '--production-sha256') opt.productionSha256Json = args[++i];
    else if (a === '--expected-file-count') opt.expectedFileCount = Number(args[++i]);
    else if (a === '--expected-link') (opt.expectedLinks ??= []).push(args[++i]);
    else if (a === '--external') {
      const [p, h] = args[++i].split('=');
      opt.external[p] = h;
    } else {
      console.error(`unknown argument ${a}`);
      process.exit(2);
    }
  }
  opt.log = (line) => console.log(line);
  try {
    const out = run(opt);
    console.log(
      JSON.stringify(
        { ...out, deletedPaths: undefined, removedDirs: undefined, checks: undefined },
        null,
        2,
      ),
    );
    process.exit(out.ok === false ? 1 : 0);
  } catch (error) {
    console.error(error instanceof CleanupAbort ? error.message : error);
    process.exit(3);
  }
}
