import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  AIProviderProfileRepository,
  AIModelProfileRepository,
} from '../../packages/database/src/index.ts';
import { ProjectService, ProjectRegistryService } from '../../packages/project-core/src/index.ts';
import { loadDirectorCore } from '../../packages/prompt-engine/src/index.ts';
import { createCreativeProfileSources } from '../../packages/prompt-engine/tests/support/creative-profile-sources.mjs';

export function databaseSnapshot(db) {
  return db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all()
    .map(({ name }) => ({
      name,
      rows: db
        .prepare(`SELECT * FROM "${name.replaceAll('"', '""')}"`)
        .all()
        .map((row) => JSON.stringify(row))
        .sort(),
    }));
}
export function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export async function seedRuntime() {
  const base = resolve('.tmp/m09/electron-runtime');
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'run-'));
  const userData = join(root, 'user-data');
  const clients = [];
  const connect = (scope, directoryPath) => {
    mkdirSync(directoryPath, { recursive: true });
    const client = new DatabaseClient({ scope, directoryPath });
    client.connect();
    clients.push(client);
    assert.deepEqual(
      new MigrationRunner().run(client.getDb(), getMigrationsForScope(scope)).errors,
      [],
    );
    return client.getDb();
  };
  try {
    const registry = connect(DATABASE_SCOPES.APP_REGISTRY, join(userData, 'registry'));
    const globalDb = connect(DATABASE_SCOPES.GLOBAL, join(userData, 'data'));
    const projects = new ProjectService();
    const first = await projects.create({
      name: 'M09 Runtime Fixed Sources',
      type: 'MOVIE',
      storageParent: join(root, 'projects'),
    });
    const other = await projects.create({
      name: 'M09 Runtime Isolation',
      type: 'SHORT_DRAMA',
      storageParent: join(root, 'projects'),
    });
    const registrations = new ProjectRegistryService();
    for (const project of [first, other])
      registrations.registerProject(project.project.id, project.projectRoot, registry);
    const projectDb = connect(DATABASE_SCOPES.PROJECT, first.projectRoot);
    const sources = createCreativeProfileSources(projectDb, first.project.id, first.projectRoot);
    const portProbe = createServer();
    await new Promise((done) => portProbe.listen(0, '127.0.0.1', done));
    const port = portProbe.address().port;
    await new Promise((done) => portProbe.close(done));
    const provider = new AIProviderProfileRepository(registry).create({
      providerType: 'OPENAI_COMPATIBLE',
      name: 'm09-runtime-test-only',
      displayName: 'M09 test-only local transport',
      providerMode: 'LOCAL',
      baseUrl: `http://127.0.0.1:${port}/v1`,
    });
    const models = new AIModelProfileRepository(registry);
    const planning = models.create({
      providerId: provider.id,
      modelId: 'm09-test-planning',
      displayName: 'M09 deterministic planning fixture',
      capabilities: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT', 'VISION_IMAGE'],
      contextWindow: 128000,
      maxOutputTokens: 32000,
      supportsStructuredOutput: true,
    });
    const core = await loadDirectorCore();
    const targetPlatform = core.createDefaultTargetPlatform();
    const execution = {};
    for (const id of ['minimax_h3', 'seedance_2_0']) {
      const profile = {
        ...targetPlatform.capabilities.get(id),
        capabilityVersion: `a14-test-declared-${id}/1`,
        maxSingleClipDurationSeconds: 15,
        supportedGenerationModes: ['t2v', 'i2v'],
        referenceImage: { supported: true, maxCount: 1 },
      };
      profile.modelSpecific = { ...profile.modelSpecific, generationModesVerified: true };
      execution[id] = models.create({
        providerId: provider.id,
        modelId: id,
        displayName: `M09 test-only ${id} capability`,
        capabilities: ['VIDEO_GENERATION'],
        limits: JSON.stringify({ videoCapabilityProfile: profile, multiSegment: true }),
      }).id;
    }
    const unknown = models.create({
      providerId: provider.id,
      modelId: 'm09-unknown',
      displayName: 'M09 unknown duration (must be disabled)',
      capabilities: ['VIDEO_GENERATION'],
      limits: JSON.stringify({
        videoCapabilityProfile: targetPlatform.capabilities.get('minimax_h3'),
      }),
    });
    const config = {
      root,
      userData,
      port,
      project: { id: first.project.id, root: first.projectRoot },
      other: { id: other.project.id, root: other.projectRoot },
      selection: sources.selection,
      characterId: sources.characterId,
      assetId: sources.asset.assetId,
      planningModelId: planning.id,
      execution,
      unknownModelId: unknown.id,
      globalDigest: digest(databaseSnapshot(globalDb)),
      authoredDigest: digest(sources.snapshot().slice(1)),
    };
    mkdirSync(resolve('.tmp/m09/artifacts'), { recursive: true });
    writeFileSync(
      resolve('.tmp/m09/artifacts/a14-runtime-config.json'),
      JSON.stringify(config, null, 2),
    );
    console.log(JSON.stringify({ runtimeRoot: root, projectId: first.project.id, testOnly: true }));
    return config;
  } finally {
    for (const client of clients.reverse()) client.disconnect();
  }
}
if (process.argv[1]?.replaceAll('\\', '/').endsWith('/runtime-seed.mjs')) await seedRuntime();
