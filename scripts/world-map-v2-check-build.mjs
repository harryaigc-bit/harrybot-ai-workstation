// Preserve package configs while redirecting ALL TypeScript build artifacts into .tmp/.
import ts from 'typescript';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve, relative, join } from 'node:path';
import { spawnSync } from 'node:child_process';
const root = resolve(import.meta.dirname, '..'),
  target = join(root, '.tmp/full/typebuild');
const seen = new Map();
function config(original) {
  const abs = resolve(original.endsWith('.json') ? original : join(original, 'tsconfig.json'));
  if (seen.has(abs)) return seen.get(abs);
  const read = ts.readConfigFile(abs, ts.sys.readFile);
  if (read.error) throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText, '\n'));
  const dir = dirname(abs),
    name = relative(root, dir).replaceAll(/[\\/]/g, '-') || 'root';
  const file = join(target, `${name}.json`);
  seen.set(abs, file);
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, dir);
  if (parsed.errors.length)
    throw new Error(
      ts.formatDiagnosticsWithColorAndContext(parsed.errors, {
        getCurrentDirectory: () => root,
        getCanonicalFileName: (x) => x,
        getNewLine: () => '\n',
      }),
    );
  const references = (parsed.projectReferences ?? []).map((r) => ({ path: config(r.path) }));
  const typeRoots = [];
  for (let current = dir; ; current = dirname(current)) {
    typeRoots.push(join(current, 'node_modules/@types'));
    if (dirname(current) === current) break;
  }
  const options = {
    extends: abs,
    compilerOptions: {
      outDir: join(target, 'output', name),
      tsBuildInfoFile: join(target, `${name}.tsbuildinfo`),
      typeRoots,
    },
    files: parsed.fileNames,
    include: [],
    exclude: [],
    references,
  };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(options, null, 2));
  return file;
}
const entry = config(join(root, 'apps/desktop/tsconfig.json'));
const result = spawnSync(
  process.execPath,
  [join(root, 'node_modules/typescript/bin/tsc'), '-b', entry],
  { cwd: root, stdio: 'inherit' },
);
process.exit(result.status ?? 1);
