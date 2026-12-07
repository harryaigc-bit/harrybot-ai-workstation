import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import {
  SceneDpLockRepository,
  resolveAspectRatioDimensions,
} from '../repositories/scene-dp-lock-repository';
import { DailiesTakeRepository } from '../repositories/dailies-take-repository';

const ALL = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
const NOW = '2026-12-06T00:00:00.000Z';

function seedSceneAndAssets(db: Database.Database): void {
  db.exec(`
    INSERT INTO t_project (id, name, type, storage_path) VALUES ('p1', 'FilmP1', 'FILM', '/p1');
    INSERT INTO t_story (id, project_id, title) VALUES ('w1', 'p1', '长夜追凶');
    INSERT INTO t_story_act (id, project_id, story_id, title, sort_order) VALUES ('act1', 'p1', 'w1', '第一幕', 0);
    INSERT INTO t_story_sequence (id, project_id, act_id, title, sort_order) VALUES ('seq1', 'p1', 'act1', '序场', 0);
    INSERT INTO t_story_scene (id, project_id, sequence_id, title, sort_order)
      VALUES ('sc1', 'p1', 'seq1', '第1场 码头雨夜', 0), ('sc2', 'p1', 'seq1', '第2场 审讯室', 1);
    INSERT INTO t_location (id, project_id, name, type, indoor_outdoor, description) VALUES ('loc1', 'p1', '码头', 'SCENE', 'OUTDOOR', '');
    INSERT INTO t_blocking_preset (id, project_id, location_id, name, created_at, updated_at)
      VALUES ('blk1', 'p1', 'loc1', '码头走位', '${NOW}', '${NOW}');
    INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, lifecycle_state, health_state, created_at, updated_at)
      VALUES
        ('a1', 'p1', 'VIDEO', 'take1.mp4', 'video/mp4', 'media/a1.mp4', 100, 'h1', 'ACTIVE', 'OK', '${NOW}', '${NOW}'),
        ('a2', 'p1', 'VIDEO', 'take2.mp4', 'video/mp4', 'media/a2.mp4', 100, 'h2', 'ACTIVE', 'OK', '${NOW}', '${NOW}'),
        ('a3', 'p1', 'VIDEO', 'seg1.mp4', 'video/mp4', 'media/a3.mp4', 100, 'h3', 'ACTIVE', 'OK', '${NOW}', '${NOW}'),
        ('a4', 'p1', 'VIDEO', 'seg2.mp4', 'video/mp4', 'media/a4.mp4', 100, 'h4', 'ACTIVE', 'OK', '${NOW}', '${NOW}'),
        ('a_purged', 'p1', 'VIDEO', 'gone.mp4', 'video/mp4', 'media/gone.mp4', 100, 'hg', 'PURGED', 'OK', '${NOW}', '${NOW}');
  `);
}

describe('M18 film coverage & dailies migration + repositories', () => {
  let db: Database.Database;
  const runner = new MigrationRunner();

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    expect(runner.run(db, ALL).errors).toEqual([]);
    seedSceneAndAssets(db);
  });

  afterEach(() => db.close());

  it('applies M18 idempotently and enforces DP Lock CHECK constraints', () => {
    const secondRun = runner.run(db, ALL);
    expect(secondRun.errors).toEqual([]);
    expect(secondRun.applied).toEqual([]);

    const repo = new SceneDpLockRepository(db);
    expect(() =>
      repo.upsert({ projectId: 'p1', sceneId: 'sc1', colorTempKelvin: 900 }),
    ).toThrow();
    expect(() =>
      repo.upsert({ projectId: 'p1', sceneId: 'sc1', defaultFocalMm: 500 }),
    ).toThrow();
    expect(() =>
      db
        .prepare(
          `INSERT INTO t_scene_dp_lock (id, project_id, scene_id, aspect_ratio, created_at, updated_at)
           VALUES ('dp_bad', 'p1', 'sc1', '4:3', '${NOW}', '${NOW}')`,
        )
        .run(),
    ).toThrow();

    const saved = repo.upsert({
      projectId: 'p1',
      sceneId: 'sc1',
      keyLightDirection: 'LEFT_45_HIGH',
      contrastRatio: '4:1',
      colorTempKelvin: 5600,
      defaultFocalMm: 35,
      dofStyle: 'SHALLOW',
      aspectRatio: '2.39:1',
      axisRuleNote: '镜头保持在二人连线南侧',
    });
    expect(saved.aspectRatio).toBe('2.39:1');
    expect(repo.listByWorkId('p1', 'w1')).toHaveLength(1);
    expect(resolveAspectRatioDimensions('21:9')).toEqual({ width: 1920, height: 822 });
    expect(resolveAspectRatioDimensions('21:9', { highRes2K: true })).toEqual({
      width: 2560,
      height: 1080,
    });
    expect(resolveAspectRatioDimensions('2.39:1')).toEqual({ width: 1920, height: 804 });
    expect(resolveAspectRatioDimensions('1.85:1')).toEqual({ width: 1920, height: 1038 });
    expect(resolveAspectRatioDimensions('16:9')).toEqual({ width: 1920, height: 1080 });
    expect(resolveAspectRatioDimensions('9:16')).toEqual({ width: 1080, height: 1920 });
  });

  it('[FIX-5] copyFromScene omits spatial anchors and blocking by default, copying only when opted in', () => {
    const repo = new SceneDpLockRepository(db);
    repo.upsert({
      projectId: 'p1',
      sceneId: 'sc1',
      keyLightDirection: 'BACK_RIM',
      contrastRatio: '8:1',
      colorTempKelvin: 4200,
      lutPresetId: 'kodak_2383_cool',
      defaultFocalMm: 50,
      dofStyle: 'MEDIUM',
      aspectRatio: '21:9',
      blockingPresetId: 'blk1',
      axisRuleNote: '摄影机不可越过通道中线',
      spatialAnchorAssetIds: ['a1'],
    });

    const copiedOpticalOnly = repo.copyFromScene('p1', 'sc1', 'sc2');
    expect(copiedOpticalOnly).not.toBeNull();
    expect(copiedOpticalOnly?.keyLightDirection).toBe('BACK_RIM');
    expect(copiedOpticalOnly?.lutPresetId).toBe('kodak_2383_cool');
    expect(copiedOpticalOnly?.aspectRatio).toBe('21:9');
    expect(copiedOpticalOnly?.blockingPresetId).toBeNull();
    expect(copiedOpticalOnly?.spatialAnchorAssetIds).toEqual([]);

    const copiedWithSpatial = repo.copyFromScene('p1', 'sc1', 'sc2', {
      includeSpatialAnchors: true,
    });
    expect(copiedWithSpatial?.blockingPresetId).toBe('blk1');
    expect(copiedWithSpatial?.spatialAnchorAssetIds).toEqual(['a1']);
  });

  it('[FIX-1] enforces unique active Circle Take across SETUP, SEGMENT, and SCENE scopes', () => {
    const repo = new DailiesTakeRepository(db);

    const s1 = repo.create({
      projectId: 'p1',
      workId: 'w1',
      divisionId: 'sc1',
      segmentId: 'seg1',
      shotId: 'shotA',
      scope: 'SETUP',
      assetId: 'a1',
      label: 'Take 1',
      sourceKind: 'GENERATED',
      isCircleTake: true,
    });
    const s2 = repo.create({
      projectId: 'p1',
      workId: 'w1',
      divisionId: 'sc1',
      segmentId: 'seg1',
      shotId: 'shotA',
      scope: 'SETUP',
      assetId: 'a2',
      label: 'Take 2',
      sourceKind: 'GENERATED',
    });
    expect(s1.isCircleTake).toBe(true);
    expect(s2.takeNumber).toBe(2);

    // Direct SQL inserting a second active Circle Take for same SETUP must fail partial unique index
    expect(() =>
      db
        .prepare(
          `INSERT INTO t_dailies_take (
            id, project_id, work_id, division_id, segment_id, shot_id, scope,
            asset_id, take_number, label, source_kind, is_circle_take, created_at, updated_at
          ) VALUES ('dup_setup', 'p1', 'w1', 'sc1', 'seg1', 'shotA', 'SETUP', 'a2', 99, 'Dup', 'GENERATED', 1, '${NOW}', '${NOW}')`,
        )
        .run(),
    ).toThrow(/UNIQUE constraint failed/);

    const promotedSetup = repo.setCircleTake('p1', s2.id);
    expect(promotedSetup.isCircleTake).toBe(true);
    expect(repo.findById('p1', s1.id)?.isCircleTake).toBe(false);

    // Linear SEGMENT Circle Take uniqueness
    const lin1 = repo.create({
      projectId: 'p1',
      workId: 'w1',
      divisionId: 'sc2',
      segmentId: 'linSeg1',
      scope: 'SEGMENT',
      assetId: 'a3',
      label: 'Lin 1',
      sourceKind: 'GENERATED',
      isCircleTake: true,
    });
    const lin2 = repo.create({
      projectId: 'p1',
      workId: 'w1',
      divisionId: 'sc2',
      segmentId: 'linSeg1',
      scope: 'SEGMENT',
      assetId: 'a4',
      label: 'Lin 2',
      sourceKind: 'GENERATED',
    });
    expect(() =>
      db
        .prepare(
          `INSERT INTO t_dailies_take (
            id, project_id, work_id, division_id, segment_id, shot_id, scope,
            asset_id, take_number, label, source_kind, is_circle_take, created_at, updated_at
          ) VALUES ('dup_seg', 'p1', 'w1', 'sc2', 'linSeg1', NULL, 'SEGMENT', 'a4', 99, 'Dup', 'GENERATED', 1, '${NOW}', '${NOW}')`,
        )
        .run(),
    ).toThrow(/UNIQUE constraint failed/);
    repo.setCircleTake('p1', lin2.id);
    expect(repo.findById('p1', lin1.id)?.isCircleTake).toBe(false);

    // SCENE Circle Take uniqueness
    const scCut1 = repo.create({
      projectId: 'p1',
      workId: 'w1',
      divisionId: 'sc1',
      scope: 'SCENE',
      assetId: 'a1',
      label: 'Cut 1',
      sourceKind: 'COMPOSED',
      isCircleTake: true,
    });
    const scCut2 = repo.create({
      projectId: 'p1',
      workId: 'w1',
      divisionId: 'sc1',
      scope: 'SCENE',
      assetId: 'a2',
      label: 'Cut 2',
      sourceKind: 'COMPOSED',
    });
    repo.setCircleTake('p1', scCut2.id);
    expect(repo.findById('p1', scCut1.id)?.isCircleTake).toBe(false);
    expect(repo.findById('p1', scCut2.id)?.isCircleTake).toBe(true);
  });

  it('[FIX-2] importLegacyClipsIfEmpty filters deleted/dangling assets, deduplicates Circle Takes, and is idempotent', () => {
    const repo = new DailiesTakeRepository(db);

    const first = repo.importLegacyClipsIfEmpty('p1', 'w1', 'sc1', [
      {
        scope: 'SEGMENT',
        segmentIds: ['seg1'],
        label: 'Missing Asset',
        assetId: 'does_not_exist',
        mimeType: 'video/mp4',
        source: 'IMPORTED',
        createdAt: NOW,
      },
      {
        scope: 'SEGMENT',
        segmentIds: ['seg1'],
        label: 'Purged Asset',
        assetId: 'a_purged',
        mimeType: 'video/mp4',
        source: 'IMPORTED',
        createdAt: NOW,
      },
      {
        scope: 'SEGMENT',
        segmentIds: ['seg1'],
        label: 'Valid Clip 1',
        assetId: 'a1',
        assetVersionId: 'missing_ver',
        mimeType: 'video/mp4',
        source: 'GENERATED',
        createdAt: NOW,
      },
      {
        scope: 'SEGMENT',
        segmentIds: ['seg1'],
        label: 'Valid Clip 2',
        assetId: 'a2',
        mimeType: 'video/mp4',
        source: 'IMPORTED',
        createdAt: NOW,
      },
    ]);

    expect(first.skippedInvalidAssets).toBe(2);
    expect(first.importedCount).toBe(2);
    expect(first.takes).toHaveLength(2);
    expect(first.takes.filter((t) => t.isCircleTake)).toHaveLength(1);
    expect(first.takes[0]?.assetVersionId).toBeNull();

    const second = repo.importLegacyClipsIfEmpty('p1', 'w1', 'sc1', [
      {
        scope: 'SEGMENT',
        segmentIds: ['seg2'],
        label: 'Should Not Reimport',
        assetId: 'a3',
        mimeType: 'video/mp4',
        source: 'IMPORTED',
        createdAt: NOW,
      },
    ]);
    expect(second.importedCount).toBe(0);
    expect(second.takes).toHaveLength(2);
  });
});
