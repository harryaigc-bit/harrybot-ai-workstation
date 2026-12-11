import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AssetRepository } from '@hairuibo/asset-core';
import {
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import {
  PortfolioCoverageService,
  PortfolioProductionRepository,
  PortfolioProductionService,
  PortfolioStructureSync,
  WorkLinkService,
} from '@hairuibo/portfolio-production';
import { ProjectRepository } from '@hairuibo/project-core';
import { StoryService } from '@hairuibo/story-engine';

describe('SQLite segment & setup first/last frame persistence', () => {
  let root: string;
  let db: Database.Database;
  let projectId: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'portfolio-frames-'));
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    const project = new ProjectRepository(db).create({
      name: '首尾帧持久化工程',
      type: 'MOVIE',
      storagePath: root,
    });
    projectId = project.id;
  });

  afterEach(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  function seedImage(name: string): { assetId: string; versionId: string } {
    const repo = new AssetRepository(db);
    const versionId = randomUUID();
    const asset = repo.create({
      projectId,
      type: 'IMAGE',
      name,
      mimeType: 'image/png',
      storagePath: `assets/${versionId}.png`,
      sizeBytes: 64,
      hashSha256: 'b'.repeat(64),
      lifecycleState: 'ACTIVE',
      healthState: 'HEALTHY',
    });
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO t_asset_version (
        id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type,
        width, height, duration_ms, created_by_operation, metadata_snapshot, created_at
      ) VALUES (?, ?, 1, ?, ?, 64, 'image/png', 1024, 1024, NULL, 'TEST', '{}', ?)`,
    ).run(versionId, asset.id, `assets/${versionId}.png`, 'b'.repeat(64), now);
    db.prepare('UPDATE t_asset SET current_version_id = ? WHERE id = ?').run(versionId, asset.id);
    return { assetId: asset.id, versionId };
  }

  it('persists independent segment-level and setup shotId-level first/last frames across SQLite reload', () => {
    const movie = new WorkLinkService(db).createWithCategory(projectId, '首尾帧电影', 'MOVIE');
    const stories = new StoryService(db);
    const act = stories.createAct({ projectId, storyId: movie.storyId, title: '第一幕' });
    const seq = stories.createSequence({ projectId, actId: act.id, title: 'S1' });
    const scene = stories.createScene({ projectId, sequenceId: seq.id, title: '第1场' });
    const beat = stories.createBeat({ projectId, sceneId: scene.id, beatType: 'DIALOGUE', content: '对白' });

    const synced = new PortfolioStructureSync(db).reconcile(projectId);
    expect(synced).not.toBeNull();

    const cov = new PortfolioCoverageService(db).applyCoverageSheet(
      projectId,
      synced!.revision,
      movie.storyId,
      scene.id,
      {
        beats: [
          {
            sourceBeatId: beat.id,
            durationSeconds: 10,
            setups: [
              { label: 'A机全景', coverageRole: 'MASTER', coverageStartOffsetSec: 0, coverageDurationSec: 10 },
              { label: 'B机特写', coverageRole: 'CU', coverageStartOffsetSec: 2, coverageDurationSec: 8 },
            ],
          },
        ],
      },
    );

    const seg = cov.state.segments.find((s) => s.actOrEpisodeId === scene.id && s.state === 'ACTIVE')!;
    const shots = cov.state.shots
      .filter((sh) => sh.segmentId === seg.id && sh.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order);
    const shotA = shots[0]!;
    const shotB = shots[1]!;

    const imgA1 = seedImage('A机首帧.png');
    const imgA2 = seedImage('A机尾帧.png');
    const imgB1 = seedImage('B机首帧.png');

    const svc = new PortfolioProductionService(db);
    const r1 = svc.setSegmentFrames(projectId, cov.revision, seg.id, {
      shotId: shotA.shotId,
      firstFrameAssetId: imgA1.assetId,
      firstFrameVersionId: imgA1.versionId,
      lastFrameAssetId: imgA2.assetId,
      lastFrameVersionId: imgA2.versionId,
    });
    const r2 = svc.setSegmentFrames(projectId, r1.revision, seg.id, {
      shotId: shotB.shotId,
      firstFrameAssetId: imgB1.assetId,
      firstFrameVersionId: imgB1.versionId,
    });

    const reloaded = new PortfolioProductionRepository(db).load(projectId)!;
    const savedA = reloaded.state.shots.find((s) => s.shotId === shotA.shotId)!;
    const savedB = reloaded.state.shots.find((s) => s.shotId === shotB.shotId)!;
    expect(savedA.firstFrameAssetId).toBe(imgA1.assetId);
    expect(savedA.lastFrameAssetId).toBe(imgA2.assetId);
    expect(savedB.firstFrameAssetId).toBe(imgB1.assetId);
    expect(savedB.lastFrameAssetId).toBeUndefined();

    // Clear A's last frame via null and set segment-level first frame
    const r3 = svc.setSegmentFrames(projectId, r2.revision, seg.id, {
      shotId: shotA.shotId,
      lastFrameAssetId: null,
    });
    const r4 = svc.setSegmentFrames(projectId, r3.revision, seg.id, {
      firstFrameAssetId: imgA1.assetId,
    });
    expect(r4.state.shots.find((s) => s.shotId === shotA.shotId)!.lastFrameAssetId).toBeUndefined();
    expect(r4.state.segments.find((s) => s.id === seg.id)!.firstFrameAssetId).toBe(imgA1.assetId);

    // Reject unknown assetId
    expect(() =>
      svc.setSegmentFrames(projectId, r4.revision, seg.id, {
        shotId: shotA.shotId,
        firstFrameAssetId: randomUUID(),
      }),
    ).toThrow();
  });
});
