import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { AssetService } from '@hairuibo/asset-core';
import { expect, it } from 'vitest';
import { DATABASE_SCOPES, MigrationRunner, getMigrationsForScope } from '@hairuibo/database';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { ProjectRepository } from '@hairuibo/project-core';
import { StoryService } from '@hairuibo/story-engine';
import { previewConcatSceneVideos } from '../post-production/di-render-pipeline';
import { buildMinimalMp4Buffer } from '../post-production/test-mp4-fixture';
import { createBoard, updateBoard } from './team-store';
import { receiveScene, checkFilm } from './team-delivery';

it('only receives a reviewed MP4 into its own movie and blocks incomplete exports', async () => {
  const root = await mkdtemp(join(tmpdir(), 'team-movie-'));
  const folder = join(root, 'film');
  const db = new Database(':memory:');
  try {
    db.pragma('foreign_keys = ON');
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    const projectId = new ProjectRepository(db).create({
      name: '电影',
      type: 'MOVIE',
      storagePath: root,
    }).id;
    const workId = new WorkLinkService(db).createWithCategory(projectId, '雾港', 'MOVIE').storyId;
    const stories = new StoryService(db);
    const actId = stories.createAct({ projectId, storyId: workId, title: '开场' }).id;
    const sequenceId = stories.createSequence({ projectId, actId, title: '海边' }).id;
    const sceneId = stories.createScene({ projectId, sequenceId, title: '码头' }).id;
    const actor = randomUUID();
    const { id } = await createBoard(folder, actor, '导演', { projectId, workId, title: '雾港' });
    const tasks = await updateBoard(folder, id, actor, {
      type: 'assign',
      title: '交付',
      stage: '场次成片',
      brief: '',
      scope: '码头',
      sceneId,
      owner: actor,
    });
    const taskId = tasks.tasks[0]!.id;
    const file = join(root, '版本.mp4');
    await writeFile(
      file,
      buildMinimalMp4Buffer({
        durationSec: 3,
        timescale: 1000,
        width: 1280,
        height: 720,
        fps: 25,
        withAudio: true,
      }),
    );
    const pending = await updateBoard(
      folder,
      id,
      actor,
      { type: 'submit', expected: 0, taskId, text: '' },
      file,
    );
    const ctx = { db, projectId, workId, projectRoot: root, actor, folder };
    await expect(receiveScene(ctx, pending, taskId, 1)).rejects.toThrow('采用');
    const board = await updateBoard(folder, id, actor, {
      type: 'review',
      expected: 1,
      taskId,
      accept: true,
      text: '',
    });
    await expect(receiveScene({ ...ctx, actor: randomUUID() }, board, taskId, 2)).rejects.toThrow(
      '主创',
    );
    await expect(receiveScene({ ...ctx, workId: 'wrong' }, board, taskId, 2)).rejects.toThrow(
      '作品',
    );
    await expect(async () => checkFilm(ctx, board, true)).rejects.toThrow('缺');
    await receiveScene(ctx, board, taskId, 2);
    expect(previewConcatSceneVideos(db, projectId, workId).readyScenes).toBe(1);
    expect((await checkFilm(ctx, board, true)).received).toEqual([3]);
    await expect(receiveScene(ctx, board, taskId, 2)).rejects.toThrow('已收');
    const currentFile = (): string => {
      const row = db
        .prepare(
          'SELECT a.storage_path as path FROM t_asset a JOIN t_dailies_take d ON d.asset_id=a.id WHERE d.is_circle_take=1',
        )
        .get() as { path: string };
      return join(root, row.path);
    };
    await rm(currentFile());
    expect((await checkFilm(ctx, board)).missing).toEqual(['码头']);
    await receiveScene(ctx, board, taskId, 2);
    const bytes = await readFile(currentFile());
    bytes[bytes.length - 1] = 42;
    await writeFile(currentFile(), bytes);
    await expect(checkFilm(ctx, board, true)).rejects.toThrow('缺');
    await receiveScene(ctx, board, taskId, 2);
    const pinned = previewConcatSceneVideos(db, projectId, workId).scenes[0]!;
    expect(pinned.assetVersionId).toBeTruthy();
    new AssetService(db).replace(
      projectId,
      pinned.assetId!,
      'assets/different.mp4',
      'f'.repeat(64),
      9876,
      'video/mp4',
    );
    expect(previewConcatSceneVideos(db, projectId, workId).scenes[0]?.assetVersionId).toBe(
      pinned.assetVersionId,
    );
    expect((await checkFilm(ctx, board, true)).received).toEqual([3]);
    stories.createScene({ projectId, sequenceId, title: '雨夜' });
    expect((await checkFilm(ctx, board)).missing).toEqual(['雨夜']);
    await expect(async () => checkFilm(ctx, board, true)).rejects.toThrow('缺');
  } finally {
    db.close();
    await rm(root, { recursive: true, force: true });
  }
});
