import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { getMigrationsForScope } from '../../packages/database/src/index.ts';
const root = fileURLToPath(new URL('../../', import.meta.url));
const baseline = '45f129bb7fbb993a2f934d74db59713ac4910bd2';
const destination = resolve(root, '.tmp/m11/artifacts/sealed-migration-source');
const paths = execFileSync(
  'git',
  ['ls-tree', '-r', '--name-only', baseline, 'packages/database/src/migrations'],
  { cwd: root, encoding: 'utf8' },
)
  .trim()
  .split('\n');
paths.push('packages/database/src/contexts/database-scope.ts');
for (const path of paths) {
  const target = join(destination, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, execFileSync('git', ['show', `${baseline}:${path}`], { cwd: root }));
}
const sealed = await import(
  pathToFileURL(join(destination, 'packages/database/src/migrations/builtin-migrations.ts')).href
);
const result = { baseline, scopes: [] };
for (const scope of ['app-registry', 'global', 'project']) {
  const old = sealed.getMigrationsForScope(scope),
    current = getMigrationsForScope(scope);
  assert.deepEqual(
    current.filter((migration) => migration.id !== 'm11_a07_workflow'),
    old,
  );
  assert.equal(
    current.filter((migration) => migration.id === 'm11_a07_workflow').length,
    scope === 'project' ? 1 : 0,
  );
  result.scopes.push({
    scope,
    sealedDefinitions: old.length,
    newDefinitions: current.length,
    historicalDefinitionsByteIdentical: true,
  });
}
writeFileSync(
  resolve(root, '.tmp/m11/artifacts/a07-migration-audit.json'),
  JSON.stringify(result, null, 2) + '\n',
);
console.log(JSON.stringify(result));
