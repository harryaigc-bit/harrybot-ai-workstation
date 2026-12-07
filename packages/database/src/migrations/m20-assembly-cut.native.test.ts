import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AssemblyCutRepository,
  DATABASE_SCOPES,
  MigrationRunner,
  SceneDpLockRepository,
  getMigrationsForScope,
} from '../index';

describe('M20 Assembly Cut Migration & [FIX-5] Aspect Ratio Derivation', () => {
  const baseDir = resolve('../../.tmp/m20-db-tests');
  let root: string;
  let db: Database.Database;
  const projectId = 'proj-m20';
  const workId = 'work-m20';
  const sceneId = 'scene-m20';

  beforeEach(() => {
    mkdirSync(baseDir, { recursive: true });
    root = mkdtempSync(join(baseDir, 'case-'));
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);

    const now = '2026-12-06T00:00:00.000Z';
    db.prepare(
      `INSERT INTO t_project (id, name, type, storage_path, created_at, updated_at)
       VALUES (?, 'M20 Test', 'FILM', ?, ?, ?)`,
    ).run(projectId, root, now, now);
    db.prepare(
      `INSERT INTO t_story (id, project_id, title, created_at, updated_at)
       VALUES (?, ?, '电影工程', ?, ?)`,
    ).run(workId, projectId, now, now);
    db.prepare(
      `INSERT INTO t_story_act (id, project_id, story_id, title, sort_order)
       VALUES ('act-1', ?, ?, '第一幕', 0)`,
    ).run(projectId, workId);
    db.prepare(
      `INSERT INTO t_story_sequence (id, project_id, act_id, title, sort_order)
       VALUES ('seq-1', ?, 'act-1', 'Seq1', 0)`,
    ).run(projectId);
    db.prepare(
      `INSERT INTO t_story_scene (id, project_id, sequence_id, title, sort_order)
       VALUES (?, ?, 'seq-1', '第1场 茶室', 0)`,
    ).run(sceneId, projectId);

    const fakeVideo = join(root, 'clip.mp4');
    writeFileSync(fakeVideo, 'stub');
    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, lifecycle_state, health_state, created_at, updated_at)
       VALUES ('asset-v1', ?, 'VIDEO', 'clip.mp4', 'video/mp4', 'clip.mp4', 4, '0000', 'ACTIVE', 'OK', ?, ?)`,
    ).run(projectId, now, now);
  });

  afterEach(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  it('[FIX-5] initializes native aspect dimensions without forcing 1920x1080 and respects DP Lock', () => {
    const repo = new AssemblyCutRepository(db);

    // Default MOVIE -> 21:9 (1920x822), letterboxTo16x9 = false
    const defaultMovieCut = repo.createCut({
      projectId,
      workId,
      name: '默认电影粗剪',
      platform: 'MOVIE',
    });
    expect(defaultMovieCut.aspectRatio).toBe('21:9');
    expect(defaultMovieCut.width).toBe(1920);
    expect(defaultMovieCut.height).toBe(822);
    expect(defaultMovieCut.diPreset.letterboxTo16x9).toBe(false);

    // Enabled DP Lock 2.39:1 overrides platform default -> 1920x804
    new SceneDpLockRepository(db).upsert({
      projectId,
      sceneId,
      enabled: true,
      aspectRatio: '2.39:1',
    });
    const dpCut = repo.createCut({
      projectId,
      workId,
      divisionId: sceneId,
      name: '变形宽银幕粗剪',
      platform: 'MOVIE',
    });
    expect(dpCut.aspectRatio).toBe('2.39:1');
    expect(dpCut.width).toBe(1920);
    expect(dpCut.height).toBe(804);

    // Explicit 1.85:1 / 16:9 / 9:16
    expect(
      repo.createCut({ projectId, workId, name: 'Flat', aspectRatio: '1.85:1' }),
    ).toMatchObject({ width: 1998 - 78, height: 1038 });
    expect(
      repo.createCut({ projectId, workId, name: 'Drama H', platform: 'SHORT_DRAMA' }),
    ).toMatchObject({ aspectRatio: '16:9', width: 1920, height: 1080 });
    expect(
      repo.createCut({ projectId, workId, name: 'Drama V', aspectRatio: '9:16' }),
    ).toMatchObject({ width: 1080, height: 1920 });
  });

  it('persists four-track clips with J/L-cut fields and passes FK integrity checks', () => {
    const repo = new AssemblyCutRepository(db);
    const cut = repo.createCut({
      projectId,
      workId,
      name: '四轨序列',
      platform: 'MOVIE',
    });

    const updated = repo.replaceClips(projectId, cut.id, [
      {
        trackId: 'V1',
        clipOrder: 0,
        assetId: 'asset-v1',
        label: 'A机 Master',
        timelineStartMs: 0,
        sourceInMs: 0,
        sourceOutMs: 4000,
        audioInMs: 0,
        audioOutMs: 4800,
        audioUnlinked: true,
        transitionIn: 'fade',
        transitionMs: 400,
        hasAudio: true,
      },
      {
        trackId: 'V2',
        clipOrder: 1,
        assetId: 'asset-v1',
        label: 'B机 特写遮盖',
        timelineStartMs: 1200,
        sourceInMs: 500,
        sourceOutMs: 2500,
        muted: true,
      },
    ]);

    expect(updated.clips).toHaveLength(2);
    expect(updated.clips[0]?.audioUnlinked).toBe(true);
    expect(updated.clips[0]?.audioOutMs).toBe(4800);
    expect(updated.clips[1]?.trackId).toBe('V2');

    const fkErrors = db.pragma('foreign_key_check') as unknown[];
    expect(fkErrors).toEqual([]);
  });
});
