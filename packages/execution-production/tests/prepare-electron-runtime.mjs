// AUTHORED isolated Electron runtime projects for M13 (real public owners, real Core, real SQLite,
// real M11 package writer; test_override capability provenance). No vendor generation.
// Run from this package: node --import tsx tests/prepare-electron-runtime.mjs
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { ProjectService, ProjectRegistryService } from '@hairuibo/project-core';
import { exportWorkflow } from './source-fixture.mjs';

const base = resolve('../../.tmp/m13/electron-runtime');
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
const draft = (projectId) => ({
  schemaVersion: 'hairuibo-prompt-workspace/1',
  projectId,
  configuration: {
    professionalLevel: 'director',
    tokenMode: 'balanced',
    generationMode: 't2v',
    targetModel: 'minimax_h3',
    modelVersion: 'h3',
    outputMode: 'hairuibo_native_h3',
  },
  input: { kind: 'NATURAL_LANGUAGE', text: '明确标记的 M13 运行测试：收起手机' },
  controls: {},
  selection: { characters: [], assets: [] },
  context: null,
  director: null,
  history: { core: { versions: [], descriptors: [] }, origins: {}, needsRegeneration: false },
  executionPackages: [],
});

const registry = connect(DATABASE_SCOPES.APP_REGISTRY, join(userData, 'registry'));
const globalDb = connect(DATABASE_SCOPES.GLOBAL, join(userData, 'data'));
const projects = [];
const nodeTypes = new Set();
try {
  for (const [name, kind] of [
    ['M13电影执行测试', 'MOVIE'],
    ['M13短剧执行测试', 'SHORT_DRAMA'],
  ]) {
    const created = await new ProjectService().create({
      name,
      type: kind,
      storageParent: join(root, 'projects'),
    });
    new ProjectRegistryService().registerProject(
      created.project.id,
      created.projectRoot,
      registry.getDb(),
    );
    const client = connect(DATABASE_SCOPES.PROJECT, created.projectRoot);
    try {
      const fixture = {
        db: client.getDb(),
        root: created.projectRoot,
        projectId: created.project.id,
        draft: () => draft(created.project.id),
      };
      const exported = await exportWorkflow(fixture, { kind });
      for (const unit of exported.units) {
        const graph = JSON.parse(
          readFileSync(
            join(
              exported.record.result.location,
              'workflows',
              unit.generationSegmentId,
              'workflow.json',
            ),
            'utf8',
          ),
        );
        for (const node of graph.nodes ?? [])
          if (typeof node.type === 'string') nodeTypes.add(node.type);
      }
      projects.push({
        id: fixture.projectId,
        root: fixture.root,
        kind,
        workflowRecordId: exported.record.id,
        workflowPackageId: exported.record.result.exportId,
        units: exported.units.map((unit) => ({
          generationSegmentId: unit.generationSegmentId,
          prompt: unit.prompt,
        })),
      });
    } finally {
      client.disconnect();
    }
  }
} finally {
  registry.disconnect();
  globalDb.disconnect();
}

const config = {
  root,
  userData,
  projects,
  nodeTypes: [...nodeTypes].sort(),
  testOnly: true,
  provenance:
    'Authored isolated projects + real public Core/M10/M11 owners + test_override capability; ComfyUI is the authored stub',
  liveComfyUI: 'NOT_TESTED',
  liveVendorGeneration: 'NOT_EXECUTED',
};
mkdirSync(resolve('../../.tmp/m13/artifacts'), { recursive: true });
writeFileSync(
  resolve('../../.tmp/m13/artifacts/electron-runtime-config.json'),
  JSON.stringify(config, null, 2) + '\n',
);
console.log(
  JSON.stringify({
    root,
    projectIds: projects.map((item) => item.id),
    nodeTypes: config.nodeTypes,
  }),
);
