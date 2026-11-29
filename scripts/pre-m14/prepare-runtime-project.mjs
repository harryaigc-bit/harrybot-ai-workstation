// Pre-M14 Electron runtime smoke: AUTHORED isolated project with a real terrain source.
// Real ProjectService / registry / migrations, real asset file + AssetService import, real B06
// binding and B07 normalization (pinned terrain version). Runs with the Node ABI.
// Run: pnpm --filter @hairuibo/execution-production exec node --import tsx ../../scripts/pre-m14/prepare-runtime-project.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  TerrainNormalizationService,
  WorldMap3DImportService,
} from '../../packages/database/src/index.ts';
import { ProjectService, ProjectRegistryService } from '../../packages/project-core/src/index.ts';
import { AssetService } from '../../packages/asset-core/src/index.ts';

const repo = resolve(import.meta.dirname, '../..');
const base = join(repo, '.tmp/pre-m14-impl/electron-runtime');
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

/** Minimal valid binary STL (one triangle). */
function stl() {
  const bytes = new Uint8Array(134);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, 1, true);
  [0, 1, 0, 0, 0, 0, 10, 0, 0, 0, 0, 10].forEach((f, i) => view.setFloat32(84 + i * 4, f, true));
  return bytes;
}

const registry = connect(DATABASE_SCOPES.APP_REGISTRY, join(userData, 'registry'));
const globalDb = connect(DATABASE_SCOPES.GLOBAL, join(userData, 'data'));
let project;
try {
  const created = await new ProjectService().create({
    name: 'Pre-M14 世界地图接口测试',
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
    const projectId = created.project.id;
    db.prepare(
      `INSERT INTO t_story (id, project_id, title) VALUES ('rt-story', ?, '运行测试作品')`,
    ).run(projectId);
    db.prepare(
      `INSERT INTO t_world_map (id, project_id, name) VALUES ('rt-map', ?, '运行测试地图')`,
    ).run(projectId);
    db.prepare(
      `INSERT INTO t_place (id, project_id, world_map_id, name, type, position_json) VALUES ('rt-place', ?, 'rt-map', '灯塔', 'LANDMARK', '{"x":30,"y":40}')`,
    ).run(projectId);
    db.prepare(
      `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor) VALUES ('rt-location', ?, '海港', 'EXTERIOR', 'OUTDOOR')`,
    ).run(projectId);
    db.prepare(
      `UPDATE t_place SET location_id = 'rt-location', location_provenance = 'LINKED' WHERE id = 'rt-place'`,
    ).run();
    const bytes = stl();
    mkdirSync(join(created.projectRoot, 'assets'), { recursive: true });
    writeFileSync(join(created.projectRoot, 'assets/runtime-terrain.stl'), bytes);
    const { assetId } = new AssetService(db).import(
      projectId,
      'assets/runtime-terrain.stl',
      'runtime-terrain.stl',
      'model/stl',
      bytes.length,
      createHash('sha256').update(bytes).digest('hex'),
      'OTHER',
      'assets/runtime-terrain.stl',
    );
    const binder = new WorldMap3DImportService(db, { projectRoot: created.projectRoot });
    binder.bindSource({ projectId, worldMapId: 'rt-map', assetId });
    const terrain = new TerrainNormalizationService(db).normalizeTerrain({
      projectId,
      worldMapId: 'rt-map',
      handoff: binder.getB07Handoff('rt-map', projectId),
    });
    // A legacy terrain exactly as an M13 B07 normalization left it: no version, no pin.
    db.prepare(
      `INSERT INTO t_world_map (id, project_id, name) VALUES ('rt-legacy-map', ?, '旧版地形地图')`,
    ).run(projectId);
    db.prepare(
      `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version) VALUES ('rt-legacy-terrain', ?, 'rt-legacy-map', 'NORMALIZED', '1.0.0')`,
    ).run(projectId);
    db.prepare(
      `INSERT INTO t_terrain_source (id, project_id, terrain_id, source_asset_id, source_type, adapter_id, source_hash_sha256, normalization_version) VALUES ('rt-legacy-source', ?, 'rt-legacy-terrain', ?, 'MODEL', 'STL', ?, '1.0.0')`,
    ).run(projectId, assetId, createHash('sha256').update(bytes).digest('hex'));
    binder.bindSource({ projectId, worldMapId: 'rt-legacy-map', assetId });
    project = { id: projectId, root: created.projectRoot, terrainId: terrain.terrain.id, assetId };
  } finally {
    client.disconnect();
  }
} finally {
  registry.disconnect();
  globalDb.disconnect();
}

const config = {
  root,
  userData,
  project,
  testOnly: true,
  provenance: 'Authored isolated project, real services',
};
mkdirSync(join(repo, '.tmp/pre-m14-impl/artifacts'), { recursive: true });
writeFileSync(
  join(repo, '.tmp/pre-m14-impl/artifacts/electron-runtime-config.json'),
  JSON.stringify(config, null, 2) + '\n',
);
console.log(JSON.stringify({ root, projectId: project.id, terrainId: project.terrainId }));
