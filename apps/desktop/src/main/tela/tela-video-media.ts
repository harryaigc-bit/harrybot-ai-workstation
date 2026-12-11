import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import type Database from 'better-sqlite3';
import {
  AssetRepository,
  AssetVersionContentService,
  AssetVersionRepository,
} from '@hairuibo/asset-core';
import { DailiesTakeRepository } from '@hairuibo/database';
import type { TelaEnqueueJobRequest, TelaJobResult, TelaJobView } from '@hairuibo/ipc-contracts';
import { PortfolioProductionRepository } from '@hairuibo/portfolio-production';
import { isValidVideoContainerBytes } from '../colab/colab-video-runner';
import { videoHasAudio } from '../colab/video-audio-track';
import { parseMp4ContainerMetadata } from '../post-production/media-probe';

const MAX_TELA_INPUT_BYTES = 63 * 1024 * 1024;
export const MAX_TELA_OUTPUT_BYTES = 256 * 1024 * 1024;
const mimeExtensions = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };

export interface TelaReferenceImage {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly extension: string;
  readonly hashSha256: string;
}

export function assertTelaPortfolioTarget(
  db: Database.Database,
  request: TelaEnqueueJobRequest,
): void {
  const { projectId, workId, divisionId, shotId } = request;
  const ids = request.segmentIds ?? [];
  if (!workId && !divisionId && !shotId && !ids.length && !request.scope) {
    return;
  }
  if (!workId || !divisionId) {
    throw new Error('请同时指定作品与场次或剧集。');
  }
  const state = new PortfolioProductionRepository(db).loadReadOnly(projectId)?.state;
  const division = state?.divisions.find(
    (item) => item.id === divisionId && item.workId === workId && !item.detachedAt,
  );
  if (
    !division ||
    !state ||
    !db
      .prepare('SELECT 1 FROM t_story WHERE id = ? AND project_id = ? AND deleted_at IS NULL')
      .get(workId, projectId)
  ) {
    throw new Error('作品或场次已不存在，或不属于当前项目。');
  }
  const belongsToDivision = (item: { workId: string; actOrEpisodeId: string }): boolean =>
    item.workId === workId && item.actOrEpisodeId === divisionId;
  if (
    ids.length > 256 ||
    new Set(ids).size !== ids.length ||
    !ids.every((id) =>
      state.segments.some(
        (item) => item.id === id && item.state === 'ACTIVE' && belongsToDivision(item),
      ),
    )
  ) {
    throw new Error('请重新选择属于该场次的有效镜头分段。');
  }
  if (
    shotId &&
    !state.shots.some(
      (item) =>
        item.shotId === shotId &&
        item.segmentId === ids[0] &&
        item.state === 'ACTIVE' &&
        belongsToDivision(item),
    )
  ) {
    throw new Error('指定机位不属于当前镜头分段。');
  }
  const scope =
    request.scope ??
    (shotId ? 'SETUP' : ids.length > 1 ? 'RANGE' : ids.length ? 'SEGMENT' : 'SCENE');
  if (
    (scope === 'SETUP' && (!shotId || ids.length !== 1)) ||
    (scope === 'SEGMENT' && (shotId || ids.length !== 1)) ||
    (scope === 'RANGE' && (shotId || ids.length < 2)) ||
    (scope === 'SCENE' && shotId)
  ) {
    throw new Error('镜头范围与所选分段或机位不一致。');
  }
}

export function pinTelaReferences(
  db: Database.Database,
  request: TelaEnqueueJobRequest,
): TelaEnqueueJobRequest {
  const assets = new AssetRepository(db);
  const versions = new AssetVersionRepository(db);
  const pin = (assetId: string, versionId?: string): string => {
    const asset = assets.findByIdAndProject(assetId, request.projectId);
    const version = versionId ?? asset?.currentVersionId ?? undefined;
    if (
      !asset ||
      asset.type !== 'IMAGE' ||
      asset.lifecycleState !== 'ACTIVE' ||
      !version ||
      versions.findById(version)?.assetId !== assetId
    ) {
      throw new Error('参考图或指定版本不可用，请重新绑定素材。');
    }
    return version;
  };
  return {
    ...request,
    ...(request.firstFrameAssetId
      ? {
          firstFrameAssetVersionId: pin(
            request.firstFrameAssetId,
            request.firstFrameAssetVersionId,
          ),
        }
      : {}),
    ...(request.lastFrameAssetId
      ? {
          lastFrameAssetVersionId: pin(request.lastFrameAssetId, request.lastFrameAssetVersionId),
        }
      : {}),
    ...(request.referenceAssets?.length
      ? {
          referenceAssets: request.referenceAssets.map((item) => ({
            ...item,
            assetVersionId: pin(item.assetId, item.assetVersionId),
          })),
        }
      : {}),
  };
}

export async function readTelaReferences(
  db: Database.Database,
  projectRoot: string,
  request: TelaEnqueueJobRequest,
  signal: AbortSignal,
): Promise<TelaReferenceImage[]> {
  if (request.mode === 't2v') {
    return [];
  }
  const entries =
    request.mode === 'r2v'
      ? (request.referenceAssets ?? [])
      : [
          { assetId: request.firstFrameAssetId, assetVersionId: request.firstFrameAssetVersionId },
          { assetId: request.lastFrameAssetId, assetVersionId: request.lastFrameAssetVersionId },
        ];
  const service = new AssetVersionContentService(db, { projectRoot });
  const images: TelaReferenceImage[] = [];
  let total = 0;
  for (const { assetId, assetVersionId } of entries) {
    if (!assetId && request.mode === 'fl2v') continue;
    if (!assetId || !assetVersionId) {
      throw new Error('缺少参考图的精确素材版本。');
    }
    const payload = await service.readExactVersion(
      { projectId: request.projectId, assetId, assetVersionId },
      { signal },
    );
    const mimeType = payload.mimeType.split(';', 1)[0]?.toLowerCase() ?? '';
    const extension = mimeExtensions[mimeType as keyof typeof mimeExtensions];
    if (!extension) {
      throw new Error('Tela 参考图仅支持 PNG、JPEG 和 WebP。');
    }
    total += payload.bytes.byteLength;
    if (total > MAX_TELA_INPUT_BYTES) {
      throw new Error('参考素材总大小超过 63 MiB，请缩小图片后重试。');
    }
    images.push({ bytes: payload.bytes, mimeType, extension, hashSha256: payload.hashSha256 });
  }
  return images;
}

function hasMp4MovieAndMediaBoxes(bytes: Buffer): boolean {
  let movie = false;
  let media = false;
  let offset = 0;
  for (let count = 0; offset < bytes.length && count < 100_000; count += 1) {
    if (offset + 8 > bytes.length) {
      return false;
    }
    let size = bytes.readUInt32BE(offset);
    let header = 8;
    if (size === 0) {
      size = bytes.length - offset;
    } else if (size === 1) {
      header = 16;
      if (offset + header > bytes.length) {
        return false;
      }
      size = Number(bytes.readBigUInt64BE(offset + 8));
    }
    if (!Number.isSafeInteger(size) || size < header || offset + size > bytes.length) {
      return false;
    }
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    movie ||= size > header && type === 'moov';
    media ||= size > header && type === 'mdat';
    offset += size;
  }
  return movie && media && offset === bytes.length;
}

export async function readTelaVideo(response: Response, signal: AbortSignal): Promise<Buffer> {
  const mime = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  const declared = Number(response.headers.get('content-length'));
  if (mime !== 'video/mp4' || declared > MAX_TELA_OUTPUT_BYTES || !response.body) {
    await response.body?.cancel();
    throw new Error('Tela 未返回可入库的 MP4，或视频超过 256 MiB。');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      size += value.byteLength;
      if (size > MAX_TELA_OUTPUT_BYTES) {
        throw new Error('Tela 视频超过 256 MiB，无法入库。');
      }
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks, size);
  if (
    (declared > 0 && declared !== size) ||
    !isValidVideoContainerBytes(bytes, 'mp4') ||
    !hasMp4MovieAndMediaBoxes(bytes)
  ) {
    throw new Error('Tela 视频下载不完整或不能识别为 MP4。');
  }
  return bytes;
}

export async function stageTelaVideo(
  projectRoot: string,
  jobId: string,
  bytes: Buffer,
  signal: AbortSignal,
): Promise<{ absolutePath: string; storagePath: string; hashSha256: string }> {
  const storagePath = `assets/generated/tela-video/${jobId}.mp4`;
  const dir = join(projectRoot, 'assets', 'generated', 'tela-video');
  const root = await realpath(projectRoot);
  let current = root;
  for (const component of ['assets', 'generated', 'tela-video']) {
    current = join(current, component);
    await mkdir(current).catch((error: unknown) => {
      if ((error as { code?: unknown }).code !== 'EEXIST') {
        throw error;
      }
    });
    const path = await realpath(current);
    const rel = relative(root, path);
    if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
      throw new Error('项目素材目录指向项目外部，无法在此保存成片。');
    }
  }
  const absolutePath = join(dir, `${jobId}.mp4`);
  const partial = absolutePath + '.partial';
  const hashSha256 = createHash('sha256').update(bytes).digest('hex');
  const prior = await lstat(absolutePath).catch((error: unknown) => {
    if ((error as { code?: unknown }).code !== 'ENOENT') {
      throw error;
    }
    return null;
  });
  if (prior) {
    if (
      !prior.isFile() ||
      prior.size !== bytes.byteLength ||
      createHash('sha256')
        .update(await readFile(absolutePath, { signal }))
        .digest('hex') !== hashSha256
    ) {
      throw new Error('存在内容不同的同名本地成片，无法自动覆盖。');
    }
  } else {
    try {
      await rm(partial, { force: true });
      await writeFile(partial, bytes, { flag: 'wx', signal });
      signal.throwIfAborted();
      await rename(partial, absolutePath);
    } finally {
      await rm(partial, { force: true }).catch(() => undefined);
    }
  }
  return { absolutePath, storagePath, hashSha256 };
}

export function importTelaVideo(
  db: Database.Database,
  job: TelaJobView,
  request: TelaEnqueueJobRequest,
  bytes: Buffer,
  output: { storagePath: string; hashSha256: string },
  model: string,
): TelaJobResult {
  assertTelaPortfolioTarget(db, request);
  const hasAudio = videoHasAudio(bytes, 'video/mp4');
  if (job.audioPolicy !== 'none' && !hasAudio) {
    throw new Error('生成结果缺少要求的音轨，已停止入库。');
  }
  if (job.audioPolicy === 'none' && hasAudio) {
    throw new Error('静音任务生成了音轨，已停止入库。');
  }
  const durationMs = Math.round((job.frames / 24) * 1000);
  const actual = parseMp4ContainerMetadata(bytes);
  if (
    actual.width !== job.width ||
    actual.height !== job.height ||
    actual.fps === null ||
    Math.abs(actual.fps - 24) > 0.25 ||
    actual.durationMs === null ||
    Math.abs(actual.durationMs - durationMs) > 120
  ) {
    throw new Error('下载的 MP4 轨道规格与提交的分辨率、帧率或时长不一致。');
  }
  const fileName = `${job.label}.mp4`;
  const metadata = JSON.stringify({
    engine: 'TELA',
    jobId: job.jobId,
    remoteJobId: job.remoteJobId,
    model,
    frames: job.frames,
    fps: 24,
    hasAudio,
  });
  const media = {
    ...output,
    sizeBytes: bytes.byteLength,
    mimeType: 'video/mp4',
    width: job.width,
    height: job.height,
    durationMs,
  };
  const assets = new AssetRepository(db);
  const asset = assets.create({
    ...media,
    projectId: job.projectId,
    type: 'VIDEO',
    name: fileName,
    description: 'Tela 生成视频',
    metadata,
    lifecycleState: 'ACTIVE',
    healthState: 'OK',
  });
  const version = new AssetVersionRepository(db).create({
    ...media,
    assetId: asset.id,
    versionNumber: 1,
    createdByOperation: 'GENERATE',
    metadataSnapshot: metadata,
  });
  assets.update(asset.id, { currentVersionId: version.id });
  const { workId, divisionId, shotId, projectId } = job;
  let takeId: string | undefined;
  if (workId && divisionId) {
    const segmentIds = job.segmentIds ?? [];
    const segmentId = segmentIds[0] ?? null;
    const scope =
      job.scope ??
      (shotId ? 'SETUP' : segmentIds.length > 1 ? 'RANGE' : segmentId ? 'SEGMENT' : 'SCENE');
    const dailies = new DailiesTakeRepository(db);
    const existing =
      scope === 'SEGMENT' || scope === 'SETUP'
        ? segmentId
          ? dailies.listBySetup(projectId, segmentId, shotId ?? null)
          : []
        : dailies
            .listByDivision(projectId, divisionId)
            .filter(
              (take) =>
                take.scope === scope &&
                (scope !== 'RANGE' ||
                  JSON.stringify(take.segmentIds) === JSON.stringify(segmentIds)),
            );
    takeId = dailies.create({
      projectId,
      workId,
      divisionId,
      segmentId,
      segmentIds,
      shotId: shotId ?? null,
      scope,
      assetId: asset.id,
      assetVersionId: version.id,
      label: job.label,
      sourceKind: 'GENERATED',
      modelId: model,
      mimeType: 'video/mp4',
      durationMs,
      fps: 24,
      width: job.width,
      height: job.height,
      hasAudio,
      isCircleTake: !existing.some((take) => take.isCircleTake),
    }).id;
  }
  return {
    assetId: asset.id,
    assetVersionId: version.id,
    mimeType: 'video/mp4',
    fileName,
    sizeBytes: bytes.byteLength,
    hasAudio,
    ...(takeId ? { takeId, portfolioClipId: `video-${job.jobId}` } : {}),
  };
}
