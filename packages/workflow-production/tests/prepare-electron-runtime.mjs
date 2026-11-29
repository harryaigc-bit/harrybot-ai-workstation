// Explicitly authored isolated test projects. Real public owners/Core/SQLite; no vendor generation.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { ProjectService, ProjectRegistryService } from '@hairuibo/project-core';
import { prepareWorkflowSource } from './native-fixture.mjs';
import { prepareNativeImageSource } from './native-media-fixture.mjs';
import { WorkflowSourceResolver } from '../src/index.ts';
const base = resolve('../../.tmp/m11/electron-runtime');
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, 'run-')),
  userData = join(root, 'user-data');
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
function draft(projectId) {
  return {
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
    input: { kind: 'NATURAL_LANGUAGE', text: '明确标记的 M11 原生交互测试：收起手机' },
    controls: {},
    selection: { characters: [], assets: [] },
    context: null,
    director: null,
    history: { core: { versions: [], descriptors: [] }, origins: {}, needsRegeneration: false },
    executionPackages: [],
  };
}
const registry = connect(DATABASE_SCOPES.APP_REGISTRY, join(userData, 'registry'));
const globalDb = connect(DATABASE_SCOPES.GLOBAL, join(userData, 'data'));
const projects = [];
try {
  for (const [name, kind, image] of [
    ['M11电影原生交互测试', 'MOVIE', false],
    ['M11短剧原生交互测试', 'SHORT_DRAMA', false],
    ['M11首帧素材原生交互测试', 'MOVIE', true],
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
      const seeded = image
        ? await prepareNativeImageSource(fixture)
        : await prepareWorkflowSource(fixture, { kind });
      const source = await new WorkflowSourceResolver(fixture.db, fixture.root, () => {}).resolve(
        seeded.selection,
      );
      projects.push({
        id: fixture.projectId,
        root: fixture.root,
        kind,
        image,
        selection: seeded.selection,
        segmentId: source.snapshot.segments[0].segmentId,
        snapshot: source.snapshot,
        ...(image ? { mediaPath: seeded.mediaPath } : {}),
        portfolioRows: fixture.db
          .prepare('SELECT * FROM t_portfolio_production WHERE project_id=?')
          .all(fixture.projectId),
        promptRows: fixture.db
          .prepare('SELECT * FROM t_prompt_workspace WHERE project_id=?')
          .all(fixture.projectId),
      });
    } finally {
      client.disconnect();
    }
  }
} finally {
  registry.disconnect();
  globalDb.disconnect();
}
const exports = join(root, 'exports');
mkdirSync(exports);
const fixtures = join(root, 'external');
mkdirSync(fixtures);
const templates = {};
for (const mode of ['t2v', 'i2v']) {
  templates[mode] = join(fixtures, `真实H3-${mode}.json`);
  writeFileSync(
    templates[mode],
    readFileSync(new URL(`./fixtures/video_minimax_h3_${mode}.json.txt`, import.meta.url)),
  );
}
const config = {
  root,
  userData,
  projects,
  exports,
  templates,
  testOnly: true,
  provenance:
    'Authored isolated test inputs + real public Core + test_override capability; no production video execution',
  liveComfyUI: 'NOT_TESTED',
  liveVendorGeneration: 'NOT_EXECUTED',
};
writeFileSync(
  resolve('../../.tmp/m11/artifacts/a10-runtime-config.json'),
  JSON.stringify(config, null, 2) + '\n',
);
console.log(
  JSON.stringify({
    stage: 'a10-native-fixture',
    root,
    projectIds: projects.map((p) => p.id),
    testOnly: true,
  }),
);
