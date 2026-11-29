// WorldMap V2 Electron runtime: AUTHORED isolated user data with two real projects (Movie, Short Drama).
// Real ProjectService / registry / production migrations. Runs with the Node ABI (before
// `pnpm native:electron`).
// Run: pnpm --filter @hairuibo/execution-production exec node --import tsx ../../scripts/m14/prepare-shell-runtime.mjs
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '../../packages/database/src/index.ts';
import { ProjectService, ProjectRegistryService } from '../../packages/project-core/src/index.ts';

const repo = resolve(import.meta.dirname, '../..');
const base = join(repo, '.tmp/worldmap-v2/runtime');
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, 'run-'));
const userData = join(root, 'user-data');
mkdirSync(userData);

function connect(scope, directoryPath) {
  mkdirSync(directoryPath, { recursive: true });
  const client = new DatabaseClient({ scope, directoryPath });
  client.connect();
  assert.deepEqual(
    new MigrationRunner().run(client.getDb(), getMigrationsForScope(scope)).errors,
    [],
  );
  return client;
}

const registry = connect(DATABASE_SCOPES.APP_REGISTRY, join(userData, 'registry'));
const globalDb = connect(DATABASE_SCOPES.GLOBAL, join(userData, 'data'));
const projects = [];
try {
  for (const [name, type] of [
    ['我的工作区', 'MOVIE'],
    ['第二个工作区', 'MOVIE'],
  ]) {
    const created = await new ProjectService().create({
      name,
      type,
      storageParent: join(root, 'projects'),
    });
    new ProjectRegistryService().registerProject(
      created.project.id,
      created.projectRoot,
      registry.getDb(),
    );
    projects.push({ id: created.project.id, root: created.projectRoot, name, type });
  }
} finally {
  registry.disconnect();
  globalDb.disconnect();
}

const config = {
  root,
  userData,
  projects,
  testOnly: true,
  provenance: 'Authored isolated projects, real services',
};
mkdirSync(join(repo, '.tmp/worldmap-v2/artifacts'), { recursive: true });
writeFileSync(
  join(repo, '.tmp/worldmap-v2/artifacts/runtime-config.json'),
  JSON.stringify(config, null, 2) + '\n',
);
console.log(JSON.stringify({ root, projects: projects.map((project) => project.id) }));
