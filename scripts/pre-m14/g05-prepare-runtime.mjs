// Pre-M14 G-05 Electron runtime smoke — step 1 (Node ABI): an isolated project made by the real
// ProjectService plus REAL external user files outside the project.
// Run: pnpm --filter @hairuibo/execution-production exec node --import tsx ../../scripts/pre-m14/g05-prepare-runtime.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
const base = join(repo, '.tmp/pre-m14-impl/electron-runtime');
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, 'g05-run-'));
const userData = join(root, 'user-data');
const external = join(root, 'external-user-files');
mkdirSync(userData);
mkdirSync(external);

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
function stl(header) {
  const bytes = new Uint8Array(134);
  for (let i = 0; i < header.length; i++) bytes[i] = header.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, 1, true);
  [0, 1, 0, 0, 0, 0, 10, 0, 0, 0, 0, 10].forEach((f, i) => view.setFloat32(84 + i * 4, f, true));
  return bytes;
}
function png(width) {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, 2);
  return bytes;
}
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

const files = {
  terrainV1: { name: '地形 v1.stl', bytes: stl('g05 runtime v1') },
  terrainV2: { name: '地形 v2.stl', bytes: stl('g05 runtime v2') },
  cover: { name: '封面.png', bytes: png(48) },
  unsupported: { name: 'tool.exe', bytes: new Uint8Array([0x4d, 0x5a, 0x90]) },
};
const external_files = {};
for (const [key, { name, bytes }] of Object.entries(files)) {
  const path = join(external, name);
  writeFileSync(path, bytes);
  external_files[key] = { path, sha256: sha(bytes), size: bytes.length };
}

const registry = connect(DATABASE_SCOPES.APP_REGISTRY, join(userData, 'registry'));
const globalDb = connect(DATABASE_SCOPES.GLOBAL, join(userData, 'data'));
let project;
try {
  const created = await new ProjectService().create({
    name: 'Pre-M14 G-05 素材导入测试',
    type: 'MOVIE',
    storageParent: join(root, 'projects'),
  });
  new ProjectRegistryService().registerProject(
    created.project.id,
    created.projectRoot,
    registry.getDb(),
  );
  const client = connect(DATABASE_SCOPES.PROJECT, created.projectRoot);
  try {
    client
      .getDb()
      .prepare(`INSERT INTO t_world_map (id, project_id, name) VALUES ('g05-map', ?, 'G-05 地图')`)
      .run(created.project.id);
  } finally {
    client.disconnect();
  }
  project = { id: created.project.id, root: created.projectRoot };
} finally {
  registry.disconnect();
  globalDb.disconnect();
}

mkdirSync(join(repo, '.tmp/pre-m14-impl/artifacts'), { recursive: true });
writeFileSync(
  join(repo, '.tmp/pre-m14-impl/artifacts/g05-runtime-config.json'),
  JSON.stringify({ root, userData, project, external: external_files, testOnly: true }, null, 2) +
    '\n',
);
console.log(JSON.stringify({ root, projectId: project.id }));
