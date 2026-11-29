// M14 工作流 Electron runtime: AUTHORED isolated projects whose adopted generation sources exist in the
// real project SQLite (real public owners / Director Core; no vendor generation), plus the audited
// external H3 graphs of the M11 fixtures. Runs with the Node ABI (before `pnpm native:electron`).
// Run: pnpm --filter @hairuibo/workflow-production exec node --import tsx ../../scripts/m14/prepare-workflow-runtime.mjs
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '../../packages/database/src/index.ts';
import { ProjectService, ProjectRegistryService } from '../../packages/project-core/src/index.ts';
import { prepareWorkflowSource } from '../../packages/workflow-production/tests/native-fixture.mjs';
import { prepareNativeImageSource } from '../../packages/workflow-production/tests/native-media-fixture.mjs';
import { WorkflowSourceResolver } from '../../packages/workflow-production/src/index.ts';
const repo = resolve(import.meta.dirname, '../..');
const base = join(repo, '.tmp/m14/electron-runtime');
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
    input: { kind: 'NATURAL_LANGUAGE', text: '明确标记的 M14 工作流测试：收起手机' },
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
    ['M14 工作流电影', 'MOVIE', false],
    ['M14 工作流短剧', 'SHORT_DRAMA', false],
    ['M14 工作流首帧素材', 'MOVIE', true],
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
    readFileSync(
      join(repo, `packages/workflow-production/tests/fixtures/video_minimax_h3_${mode}.json.txt`),
    ),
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
  join(repo, '.tmp/m14/artifacts/workflow-runtime-config.json'),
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
