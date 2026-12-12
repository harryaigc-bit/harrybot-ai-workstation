import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { AssetRepository } from '@hairuibo/asset-core';
import { DailiesTakeRepository } from '@hairuibo/database';
import type { TeamBoard } from '../../shared/team';
import type { ProjectDatabase } from '../ipc/project-scoped-ipc';
import { previewConcatSceneVideos } from '../post-production/di-render-pipeline';
import { probeMediaFile } from '../post-production/media-probe';
import { copyDelivery } from './team-store';

interface Context {
  db: ProjectDatabase;
  projectId: string;
  workId: string;
  projectRoot: string;
  actor: string;
  folder: string;
}

function assertDirector(ctx: Context, board: TeamBoard): void {
  if (board.director !== ctx.actor) throw new Error('仅主创可以收片。');
  if (ctx.projectId !== board.projectId || ctx.workId !== board.workId)
    throw new Error('请在创建团队的原作品中收片。');
}

export function checkFilm(
  ctx: Context,
  board: TeamBoard,
  complete = false,
): { received: number[]; missing: string[]; total: number } {
  assertDirector(ctx, board);
  const { db, projectId, workId } = ctx;
  const preview = previewConcatSceneVideos(db, projectId, workId);
  const received: number[] = [];
  const missing: string[] = [];
  const lookup =
    db.prepare(`SELECT json_extract(a.metadata, '$.boardId') as boardId,json_extract(a.metadata, '$.taskId') as taskId,json_extract(a.metadata, '$.fileRevision') as fileRevision,json_extract(a.metadata, '$.digest') as digest FROM t_asset a JOIN t_dailies_take d ON a.id=d.asset_id
 WHERE json_valid(a.metadata) AND a.id=? AND a.project_id=? AND d.work_id=? AND d.division_id=? AND d.scope='SCENE'
 AND d.is_circle_take=1 AND d.archived_at IS NULL AND d.source_kind='COMPOSED'`);
  for (const scene of preview.scenes) {
    const meta = scene.assetId
      ? (lookup.get(scene.assetId, projectId, workId, scene.sceneId) as
          { boardId: string; taskId: string; fileRevision: number; digest: string } | undefined)
      : undefined;

    const task = board.tasks.find(
      (t) =>
        t.id === meta?.taskId &&
        t.status === 'accepted' &&
        t.stage === '场次成片' &&
        t.sceneId === scene.sceneId,
    );
    const file = task?.versions.at(-1)?.file;
    if (
      file &&
      meta?.boardId === board.id &&
      meta.fileRevision === file.revision &&
      meta.digest === file.sha256
    )
      received.push(file.revision);
    else missing.push(scene.title);
  }
  if (complete && (!preview.totalScenes || missing.length))
    throw new Error('缺少已收取的场次成片，请先逐场收片。');
  return { received, missing, total: preview.totalScenes };
}

export async function receiveScene(
  ctx: Context,
  board: TeamBoard,
  taskId: string,
  expected: number,
): Promise<void> {
  assertDirector(ctx, board);
  const task = board.tasks.find((t) => t.id === taskId);
  const version = task?.versions.at(-1);
  if (
    !task ||
    task.revision !== expected ||
    task.stage !== '场次成片' ||
    task.status !== 'accepted' ||
    version?.decision !== 'accepted' ||
    !task.sceneId ||
    task.shotId
  )
    throw new Error('请先采用最新的场次成片。');
  const file = version.file;
  const { db, projectRoot, projectId, workId, folder } = ctx;
  const sceneId = task.sceneId;
  function checkScene(): void {
    if (!previewConcatSceneVideos(db, projectId, workId).scenes.some((s) => s.sceneId === sceneId))
      throw new Error('主项目中已找不到该场次。');
    if (checkFilm(ctx, board).received.includes(file.revision)) throw new Error('已收取此版本。');
  }
  checkScene();
  const storagePath = 'assets/composed/team_' + randomUUID() + '.mp4';
  await mkdir(join(projectRoot, 'assets', 'composed'), { recursive: true });
  const dest = join(projectRoot, storagePath);
  await copyDelivery(folder, file, dest);
  try {
    const { width, height, durationMs } = await probeMediaFile(dest);
    if (!width || !height || !durationMs || durationMs <= 0)
      throw new Error('无法识别视频尺寸或时长，请检查 MP4 文件。');
    db.transaction(() => {
      checkScene();
      const asset = new AssetRepository(db).create({
        projectId,
        type: 'VIDEO',
        name: file.name,
        mimeType: 'video/mp4',
        storagePath,
        sizeBytes: file.size,
        hashSha256: file.sha256,
        width,
        height,
        durationMs,
        metadata: JSON.stringify({
          role: 'TEAM_SCENE',
          workId,
          divisionId: sceneId,
          boardId: board.id,
          taskId,
          fileRevision: file.revision,
          digest: file.sha256,
        }),
      });
      const takes = new DailiesTakeRepository(db);
      const take = takes.create({
        projectId,
        workId,
        divisionId: sceneId,
        scope: 'SCENE',
        assetId: asset.id,
        assetVersionId: asset.currentVersionId,
        label: task.title.slice(0, 120),
        sourceKind: 'COMPOSED',
        mimeType: 'video/mp4',
        durationMs,
        width,
        height,
      });
      takes.setCircleTake(projectId, take.id);
    })();
  } catch (error) {
    await rm(dest, { force: true });
    throw error;
  }
}
