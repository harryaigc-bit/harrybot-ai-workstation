// PRE-M14 AUDIT: isolated test data for UI capture (never a real user project).
// One registered Movie project with real M10 portfolio content and one completed M11 export,
// created through the sealed public services. Run: node --import tsx scripts/pre-m14/prepare-runtime.mjs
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
import { exportWorkflow } from '../../packages/execution-production/tests/source-fixture.mjs';

const root = resolve(import.meta.dirname, '../..');
const base = join(root, '.tmp/pre-m14/electron-runtime');
mkdirSync(base, { recursive: true });
const run = mkdtempSync(join(base, 'run-'));
const userData = join(run, 'user-data');
mkdirSync(userData);
const connect = (scope, directoryPath) => {
  mkdirSync(directoryPath, { recursive: true });
  const client = new DatabaseClient({ scope, directoryPath });
  client.connect();
  assert.deepEqual(
    new MigrationRunner().run(client.getDb(), getMigrationsForScope(scope)).errors,
    [],
  );
  return client;
};
const registry = connect(DATABASE_SCOPES.APP_REGISTRY, join(userData, 'registry'));
const globalDb = connect(DATABASE_SCOPES.GLOBAL, join(userData, 'data'));
const created = await new ProjectService().create({
  name: 'PRE-M14 审计测试项目',
  type: 'MOVIE',
  storageParent: join(run, 'projects'),
});
new ProjectRegistryService().registerProject(
  created.project.id,
  created.projectRoot,
  registry.getDb(),
);
const client = connect(DATABASE_SCOPES.PROJECT, created.projectRoot);
const fixture = {
  db: client.getDb(),
  root: created.projectRoot,
  projectId: created.project.id,
  draft: () => ({
    schemaVersion: 'hairuibo-prompt-workspace/1',
    projectId: created.project.id,
    configuration: {
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: 'minimax_h3',
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3',
    },
    input: { kind: 'NATURAL_LANGUAGE', text: 'PRE-M14 审计测试：收起手机' },
    controls: {},
    selection: { characters: [], assets: [] },
    context: null,
    director: null,
    history: { core: { versions: [], descriptors: [] }, origins: {}, needsRegeneration: false },
    executionPackages: [],
  }),
};
await exportWorkflow(fixture);
client.disconnect();
registry.disconnect();
globalDb.disconnect();
writeFileSync(
  join(root, '.tmp/pre-m14/artifacts/runtime-config.json'),
  JSON.stringify(
    {
      run,
      userData,
      project: { id: created.project.id, root: created.projectRoot },
      testOnly: true,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ run, projectId: created.project.id }));
