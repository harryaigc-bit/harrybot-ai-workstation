import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AssetRepository } from '@hairuibo/asset-core';
import {
  PortfolioProductionService,
  PortfolioProductionRepository,
  PortfolioShotService,
} from '@hairuibo/portfolio-production';
import { portfolioSegmentAssetIds } from '@hairuibo/portfolio-domain';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import {
  productionFixture,
  sourceId,
} from '../../portfolio-domain/src/testing/production-fixture.ts';
import { remapPortfolioProduction } from '../src/production-remap.ts';
const f = useWorkspaceFixture();
const asset = (projectId) =>
  new AssetRepository(f.db).create({
    projectId,
    type: 'IMAGE',
    name: '参考图',
    mimeType: 'image/png',
    storagePath: 'assets/reference.png',
    sizeBytes: 1,
    hashSha256: 'a'.repeat(64),
  });
function seed() {
  const service = new PortfolioProductionService(f.db);
  let saved = service.createWork(f.projectId, 0, 'MOVIE', '素材作品');
  saved = service.createDivision(f.projectId, saved.revision, saved.state.works[0].id, '第一幕');
  saved = service.createSegment(f.projectId, saved.revision, saved.state.divisions[0].id, 15);
  return { service, saved, id: saved.state.segments[0].id };
}
test('segment material selection survives reload, can be cleared, and never rewrites historical shots', () => {
  const x = seed(),
    a = asset(f.projectId),
    shotService = new PortfolioShotService(f.db);
  x.saved = shotService.create(f.projectId, x.saved.revision, x.id, '旧镜头');
  x.saved = shotService.edit(f.projectId, x.saved.revision, x.id, x.saved.state.shots[0].shotId, {
    linkedAssetIds: [a.id],
  });
  const shots = structuredClone(x.saved.state.shots),
    nodes = structuredClone(x.saved.state.nodes);
  assert.deepEqual(portfolioSegmentAssetIds(x.saved.state, x.id), [a.id]);
  let saved = x.service.setSegmentAssets(f.projectId, x.saved.revision, x.id, [a.id]);
  assert.deepEqual(
    new PortfolioProductionRepository(f.db).load(f.projectId).state.segments[0].linkedAssetIds,
    [a.id],
  );
  saved = x.service.setSegmentAssets(f.projectId, saved.revision, x.id, []);
  assert.deepEqual(portfolioSegmentAssetIds(saved.state, x.id), []);
  assert.deepEqual(saved.state.shots, shots);
  assert.deepEqual(saved.state.nodes, nodes);
});
test('foreign assets and a failed session witness cannot partially change segment materials', () => {
  const x = seed(),
    a = asset(f.projectId),
    foreign = asset(f.otherId);
  assert.throws(() =>
    x.service.setSegmentAssets(f.projectId, x.saved.revision, x.id, [foreign.id]),
  );
  assert.throws(() =>
    new PortfolioProductionService(f.db, () => {
      throw Error('closed');
    }).setSegmentAssets(f.projectId, x.saved.revision, x.id, [a.id]),
  );
  assert.deepEqual(new PortfolioProductionRepository(f.db).load(f.projectId), x.saved);
});
test('project remapping rewrites segment asset IDs while keeping original source state intact', () => {
  const s = productionFixture(),
    old = sourceId(80),
    next = sourceId(81);
  s.segments[0].linkedAssetIds = [old];
  const segment = s.segments[0];
  s.sceneSnapshots = [{
    id: sourceId(88), projectId: s.projectId, workId: segment.workId, actOrEpisodeId: segment.actOrEpisodeId,
    timelineId: segment.timelineId, createdAt: '2026-11-23T09:00:00.000Z', reason: '保存前备份',
    totalDurationSeconds: segment.durationSeconds,
    nodes: s.nodes.filter(n => n.timelineId === segment.timelineId).map(({id, order, timeSeconds, label}) => ({id, order, timeSeconds, label})),
    segments: [{id: segment.id, order: segment.order, durationSeconds: segment.durationSeconds, linkedAssetIds: [old]}]
  }];
  const copied = remapPortfolioProduction(s, {
    sourceProjectId: s.projectId,
    targetProjectId: sourceId(82),
    rows: new Map([['t_portfolio_production', [{ production_json: JSON.stringify(s) }]]]),
    id: (table, value) => (table === 't_asset' && value === old ? next : value),
  });
  const snap = copied.sceneSnapshots[0];
  assert.equal(snap.timelineId, copied.segments[0].timelineId);
  assert.equal(snap.projectId, copied.projectId);
  assert.equal(snap.segments[0].id, copied.segments[0].id);
  assert.deepEqual(snap.segments[0].linkedAssetIds, [next]);
  assert.notEqual(snap.id, s.sceneSnapshots[0].id);
  assert.deepEqual(copied.segments[0].linkedAssetIds, [next]);
  assert.deepEqual(s.segments[0].linkedAssetIds, [old]);
});

test('a segment with only linked materials cannot be reset without archival confirmation', () => {
  const x = seed(),
    a = asset(f.projectId);
  const saved = x.service.setSegmentAssets(f.projectId, x.saved.revision, x.id, [a.id]);
  assert.throws(() => x.service.deleteSegment(f.projectId, saved.revision, x.id, false));
  assert.deepEqual(new PortfolioProductionRepository(f.db).load(f.projectId), saved);
});
