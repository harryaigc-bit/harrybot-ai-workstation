// Pre-M14 terrain binding bridge — Electron smoke step 1 (Node ABI): isolated project (real
// ProjectService) with two maps, plus REAL external source files outside the project.
// Run: pnpm --filter @hairuibo/execution-production exec node --import tsx ../../scripts/pre-m14/bridge-prepare-runtime.mjs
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
const root = mkdtempSync(join(base, 'bridge-run-'));
const userData = join(root, 'user-data');
const external = join(root, 'external-user-files');
mkdirSync(userData);
mkdirSync(join(external, 'scene'), { recursive: true });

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
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const gltf = JSON.stringify({
  asset: { version: '2.0' },
  buffers: [{ uri: 'mesh.bin', byteLength: 36 }],
  bufferViews: [{ buffer: 0, byteLength: 36 }],
  accessors: [
    {
      bufferView: 0,
      componentType: 5126,
      count: 3,
      type: 'VEC3',
      min: [0, 0, 0],
      max: [10, 1, 10],
    },
  ],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  nodes: [{ mesh: 0 }],
  scenes: [{ nodes: [0] }],
  scene: 0,
});
const files = {
  v1: { name: '地形 v1.stl', bytes: stl('bridge runtime v1') },
  v2: { name: '地形 v2.stl', bytes: stl('bridge runtime v2') },
  gltf: { name: 'scene/terrain.gltf', bytes: new TextEncoder().encode(gltf) },
};
const externalFiles = {};
for (const [key, { name, bytes }] of Object.entries(files)) {
  const path = join(external, name);
  writeFileSync(path, bytes);
  externalFiles[key] = { path, sha256: sha(bytes), size: bytes.length };
}

const registry = connect(DATABASE_SCOPES.APP_REGISTRY, join(userData, 'registry'));
const globalDb = connect(DATABASE_SCOPES.GLOBAL, join(userData, 'data'));
let project;
try {
  const created = await new ProjectService().create({
    name: 'Pre-M14 地形绑定桥接测试',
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
    const db = client.getDb();
    db.prepare(
      `INSERT INTO t_world_map (id, project_id, name) VALUES ('bridge-map', ?, '桥接地图')`,
    ).run(created.project.id);
    db.prepare(
      `INSERT INTO t_place (id, project_id, world_map_id, name, type, position_json) VALUES ('bridge-place', ?, 'bridge-map', '灯塔', 'LANDMARK', '{"x":1,"y":2}')`,
    ).run(created.project.id);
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
  join(repo, '.tmp/pre-m14-impl/artifacts/bridge-runtime-config.json'),
  JSON.stringify({ root, userData, project, external: externalFiles, testOnly: true }, null, 2) +
    '\n',
);
console.log(JSON.stringify({ root, projectId: project.id }));
