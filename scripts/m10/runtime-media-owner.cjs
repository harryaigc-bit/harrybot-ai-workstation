'use strict';
const { createRequire } = require('node:module');
const { join, relative, isAbsolute } = require('node:path');
const { mkdirSync, writeFileSync, realpathSync } = require('node:fs');
const { createHash } = require('node:crypto');
/** Test bootstrap only: registers browser-recorded bytes through the existing public Asset owner. */
exports.register = (workspace, config, recorded) => {
  const req = createRequire(join(workspace, 'apps/desktop/package.json'));
  createRequire(join(workspace, 'packages/portfolio-production/package.json'))('tsx/cjs');
  const { DatabaseClient, DATABASE_SCOPES } = req('@hairuibo/database');
  const { AssetService, AssetRepository, AssetVersionRepository } = req('@hairuibo/asset-core');
  const root = realpathSync(config.project.root),
    base = realpathSync(join(workspace, '.tmp/m10/electron-runtime'));
  const contained = relative(base, root);
  if (!contained || contained.startsWith('..') || isAbsolute(contained))
    throw new Error('Test media owner outside M10 fixture.');
  const bytes = Buffer.from(recorded.data),
    path = 'assets/m10-local-test.webm';
  mkdirSync(join(root, 'assets'), { recursive: true });
  writeFileSync(join(root, path), bytes);
  const client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
  client.connect();
  try {
    const result = new AssetService(client.getDb()).import(
      config.project.id,
      path,
      'M10 LOCAL TEST VIDEO',
      'video/webm',
      bytes.length,
      createHash('sha256').update(bytes).digest('hex'),
      'VIDEO',
      path,
      'Browser-recorded local test only; no live provider execution.',
      [],
      undefined,
      320,
      180,
      recorded.durationMs,
    );
    const version = new AssetVersionRepository(client.getDb()).create({
      assetId: result.assetId,
      versionNumber: 1,
      storagePath: path,
      hashSha256: createHash('sha256').update(bytes).digest('hex'),
      sizeBytes: bytes.length,
      mimeType: 'video/webm',
      width: 320,
      height: 180,
      durationMs: recorded.durationMs,
      createdByOperation: 'LOCAL_TEST',
    });
    new AssetRepository(client.getDb()).update(result.assetId, { currentVersionId: version.id });
    return {
      assetId: result.assetId,
      versionId: version.id,
      durationMs: recorded.durationMs,
    };
  } finally {
    client.disconnect();
  }
};
