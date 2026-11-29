// Writes the authorization record for the T1 + T2 deletion. It binds the user's words to the exact manifest and file list; the executor
// refuses to run if either changes. Run ONLY after the user explicitly authorized the deletion in chat.
//   node make-authorization.mjs <manifest.csv> <KEEP_MANIFEST.txt> <out.json> "<verbatim user statement>" <ISO time>
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseCsv } from './t1-t2-cleanup.mjs';

const [manifestPath, keepPath, out, statement, at] = process.argv.slice(2);
const sha = (value) => createHash('sha256').update(value).digest('hex');
const text = readFileSync(manifestPath, 'utf8');
const listed = parseCsv(text).filter((r) => r.tranche === 'T1' || r.tranche === 'T2');
const list = [...listed]
  .sort((a, b) => a.path.localeCompare(b.path))
  .map((r) => `${r.path}\t${r.sha256}\t${r.bytes}`)
  .join('\n');
const record = {
  authorizedBy: 'user',
  authorizationStatement: statement,
  authorizedAt: at,
  scope: ['T1', 'T2'],
  excluded: ['T3', 'T4', 'every BLOCKED file', 'every MUST_RETAIN file', 'main', 'real user data'],
  fileCount: listed.length,
  tranches: {
    T1: listed.filter((r) => r.tranche === 'T1').length,
    T2: listed.filter((r) => r.tranche === 'T2').length,
  },
  bytes: listed.reduce((sum, r) => sum + Number(r.bytes), 0),
  manifestSha256: sha(text),
  filesListSha256: sha(list),
  keepManifestSha256: createHash('sha256').update(readFileSync(keepPath)).digest('hex'),
  keepManifestWaiver: {
    scope: 'listed-files-only',
    note: 'KEEP_MANIFEST.txt itself is not edited. Its HOLD protection is lifted only for the individually listed files, after this authorization.',
  },
};
writeFileSync(out, JSON.stringify(record, null, 2) + '\n');
console.log(JSON.stringify(record, null, 2));
