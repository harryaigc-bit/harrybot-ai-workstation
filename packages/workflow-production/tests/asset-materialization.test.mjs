import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, unlinkSync, symlinkSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { AssetService } from '@hairuibo/asset-core';
import { useWorkflowFixture } from './native-fixture.mjs';
import * as api from '../src/index.ts';
const fixture = useWorkflowFixture();
// Valid tiny PNG test bytes, physically persisted. Never a user's production-media claim.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=',
  'base64',
);
function media() {
  mkdirSync(join(fixture.root, 'assets'), { recursive: true });
  writeFileSync(join(fixture.root, 'assets/test.png'), png);
  const service = new AssetService(fixture.db);
  const hashSha256 = createHash('sha256').update(png).digest('hex');
  const imported = service.import(
    fixture.projectId,
    '',
    '测试图片',
    'image/png',
    png.length,
    hashSha256,
    'image',
    'assets/test.png',
  );
  // The Desktop import composition establishes the initial version separately.
  // Use an actual public replacement here, never invent a captured version ID.
  service.replace(
    fixture.projectId,
    imported.assetId,
    'assets/test.png',
    hashSha256,
    png.length,
    'image/png',
  );
  const asset = service.get(fixture.projectId, imported.assetId);
  return {
    service,
    requirement: {
      assetId: asset.assetId,
      assetVersionId: asset.currentVersionId,
      hashSha256,
      mimeType: 'image/png',
      sizeBytes: png.length,
      role: 'first_frame',
      order: 0,
      referenceId: asset.assetId,
      subjectIds: [],
    },
  };
}
test('reads exact captured AssetVersion bytes, not a substituted newer version', async () => {
  const { service, requirement } = media();
  assert.deepEqual(
    await api.readWorkflowAsset(fixture.db, fixture.root, fixture.projectId, requirement),
    png,
  );
  const nextBytes = Buffer.concat([png, Buffer.from('new-version')]);
  writeFileSync(join(fixture.root, 'assets/next.png'), nextBytes);
  service.replace(
    fixture.projectId,
    requirement.assetId,
    'assets/next.png',
    createHash('sha256').update(nextBytes).digest('hex'),
    nextBytes.length,
    'image/png',
  );
  assert.deepEqual(
    await api.readWorkflowAsset(fixture.db, fixture.root, fixture.projectId, requirement),
    png,
  );
  service.recycle(fixture.projectId, requirement.assetId);
  await assert.rejects(
    api.readWorkflowAsset(fixture.db, fixture.root, fixture.projectId, requirement),
  );
});
test('missing, tampered and cross-project media are blockers', async () => {
  const { requirement } = media();
  await assert.rejects(
    api.readWorkflowAsset(fixture.db, fixture.root, fixture.otherId, requirement),
  );
  writeFileSync(join(fixture.root, 'assets/test.png'), Buffer.alloc(png.length));
  await assert.rejects(
    api.readWorkflowAsset(fixture.db, fixture.root, fixture.projectId, requirement),
  );
  unlinkSync(join(fixture.root, 'assets/test.png'));
  await assert.rejects(
    api.readWorkflowAsset(fixture.db, fixture.root, fixture.projectId, requirement),
  );
});
test('declared MIME/role must agree with actual media signatures', async () => {
  const { requirement } = media();
  await assert.rejects(
    api.readWorkflowAsset(fixture.db, fixture.root, fixture.projectId, {
      ...requirement,
      role: 'source_video',
    }),
  );
  await assert.rejects(
    api.readWorkflowAsset(fixture.db, fixture.root, fixture.projectId, {
      ...requirement,
      mimeType: 'image/jpeg',
    }),
  );
});
test('junction media cannot create filesystem read authority', async () => {
  const { requirement } = media();
  renameSync(join(fixture.root, 'assets'), join(fixture.root, 'actual-assets'));
  symlinkSync(join(fixture.root, 'actual-assets'), join(fixture.root, 'assets'), 'junction');
  await assert.rejects(
    api.readWorkflowAsset(fixture.db, fixture.root, fixture.projectId, requirement),
  );
});
