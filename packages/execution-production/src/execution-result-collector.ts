/* global AbortSignal */
/**
 * Result collection: every runtime output becomes a NEW project asset (Asset + AssetVersion 1 +
 * generation provenance) and an M13 result record that preserves project, work, segment, scene,
 * shot, generation task, generation package, workflow package, prompt version and model.
 *
 * Files are written below `assets/generated/<taskId>/` with exclusive creation, so no existing file
 * (and no original asset) is ever overwritten. Collection is idempotent per runtime output.
 */
import type Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, realpath, unlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  AssetRepository,
  AssetVersionRepository,
  GenerationProvenanceRepository,
} from '@hairuibo/asset-core';
import {
  ExecutionFailureError,
  classifyOutputFile,
  mapExecutionResultAsset,
  runtimeOutputKey,
} from '@hairuibo/execution-domain';
import type {
  ExecutionOutputKind,
  ExecutionTask,
  RuntimeAdapter,
  RuntimeOutputDescriptor,
} from '@hairuibo/execution-domain';
import { ExecutionRepository } from './execution-repository';
import type { ExecutionResultCollector } from './execution-polling';

const ascii = (bytes: Uint8Array, start: number, text: string): boolean =>
  Array.from(text).every((character, index) => bytes[start + index] === character.charCodeAt(0));

/** Magic-number check: the bytes must really be the media the file name claims. */
export function matchesMediaSignature(bytes: Uint8Array, extension: string): boolean {
  switch (extension) {
    case 'png':
      return bytes[0] === 0x89 && ascii(bytes, 1, 'PNG');
    case 'jpg':
    case 'jpeg':
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case 'webp':
      return ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP');
    case 'gif':
      return ascii(bytes, 0, 'GIF8');
    case 'mp4':
    case 'mov':
    case 'm4a':
      return ascii(bytes, 4, 'ftyp');
    case 'webm':
    case 'mkv':
      return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    case 'wav':
      return ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WAVE');
    case 'mp3':
      return ascii(bytes, 0, 'ID3') || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0);
    case 'flac':
      return ascii(bytes, 0, 'fLaC');
    case 'ogg':
      return ascii(bytes, 0, 'OggS');
    default:
      return false;
  }
}

export interface ExecutionAssetCollectorOptions {
  db: Database.Database;
  projectRoot: string;
  now?: () => string;
  newId?: () => string;
  /** Throws when the owning project session is no longer current. */
  guard?: () => void;
}

export class ExecutionAssetCollector implements ExecutionResultCollector {
  private readonly now: () => string;
  private readonly newId: () => string;

  constructor(private readonly options: ExecutionAssetCollectorOptions) {
    this.now = options.now ?? ((): string => new Date().toISOString());
    this.newId = options.newId ?? randomUUID;
  }

  async collect(
    task: ExecutionTask,
    outputs: RuntimeOutputDescriptor[],
    runtime: RuntimeAdapter,
    signal: AbortSignal,
  ): Promise<string[]> {
    const repository = new ExecutionRepository(this.options.db);
    const projectId = task.source.projectId;
    const assetIds: string[] = [];
    for (const [index, output] of outputs.entries()) {
      const collected = repository
        .results(projectId, task.id)
        .find((result) => runtimeOutputKey(result.runtimeOutput) === runtimeOutputKey(output));
      if (collected) {
        assetIds.push(collected.assetId);
        continue;
      }
      assetIds.push(await this.collectOne(task, output, index, runtime, signal));
    }
    return assetIds;
  }

  private async collectOne(
    task: ExecutionTask,
    output: RuntimeOutputDescriptor,
    index: number,
    runtime: RuntimeAdapter,
    signal: AbortSignal,
  ): Promise<string> {
    const media = classifyOutputFile(output.filename);
    if (!media || media.kind !== output.kind || media.mimeType !== output.mimeType)
      throw new ExecutionFailureError('OUTPUT_INVALID', `输出文件类型无效：${output.filename}`);
    const bytes = await runtime.readOutput(output, signal);
    if (!bytes.byteLength || bytes.byteLength > 1024 ** 3 || !matchesMediaSignature(bytes, media.extension))
      throw new ExecutionFailureError(
        'OUTPUT_INVALID',
        `输出文件内容与类型不符：${output.filename}`,
      );
    const resultId = this.newId();
    const storagePath = `assets/generated/${task.id}/${resultId}.${media.extension}`;
    this.options.guard?.();
    let directory = await realpath(this.options.projectRoot);
    for (const name of ['assets', 'generated', task.id]) {
      if (basename(name) !== name || !name || name === '.' || name === '..') {
        throw new ExecutionFailureError('OUTPUT_INVALID', '任务输出目录无效。');
      }
      directory = join(directory, name);
      await mkdir(directory).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error;
      });
      if (!(await lstat(directory)).isDirectory() || await realpath(directory) !== directory) {
        throw new ExecutionFailureError('OUTPUT_INVALID', '任务输出目录必须位于项目内。');
      }
    }
    const absolute = join(directory, basename(storagePath));
    try {
      await writeFile(absolute, bytes, { flag: 'wx' });
    } catch {
      throw new ExecutionFailureError(
        'OUTPUT_INVALID',
        '无法写入新的结果文件（不会覆盖已有文件）。',
      );
    }
    const hashSha256 = createHash('sha256').update(bytes).digest('hex');
    try {
      return this.record(task, output, media.kind, index, {
        resultId,
        storagePath,
        hashSha256,
        sizeBytes: bytes.byteLength,
      });
    } catch (error) {
      await unlink(absolute).catch(() => undefined);
      if (error instanceof ExecutionFailureError) throw error;
      throw new ExecutionFailureError(
        'OUTPUT_INVALID',
        `结果无法保存为素材：${error instanceof Error ? error.message.slice(0, 300) : ''}`,
      );
    }
  }

  private record(
    task: ExecutionTask,
    output: RuntimeOutputDescriptor,
    kind: ExecutionOutputKind,
    index: number,
    file: { resultId: string; storagePath: string; hashSha256: string; sizeBytes: number },
  ): string {
    const { db } = this.options;
    const { source, model } = task;
    const chain = {
      executionTaskId: task.id,
      workId: source.workId,
      segmentId: source.segmentId,
      sceneId: source.sceneId,
      shotId: source.shotId,
      generationSegmentId: source.generationSegmentId,
      generationPackageId: source.generationPackageId,
      workflowPackageId: source.workflowPackageId,
      promptVersionId: source.promptVersionId,
      targetModel: model.targetModel,
      modelVersion: model.modelVersion,
      generationMode: model.generationMode,
      runtimeExecutionId: task.runtime.executionId,
      runtimeOutput: output,
    };
    const metadata = JSON.stringify(chain);
    return db.transaction(() => {
      this.options.guard?.();
      const assets = new AssetRepository(db);
      const asset = assets.create({
        projectId: source.projectId,
        type: kind,
        name: `${task.name} · 输出 ${index + 1}`,
        description: '由生成任务创建的新素材',
        mimeType: output.mimeType,
        storagePath: file.storagePath,
        sizeBytes: file.sizeBytes,
        hashSha256: file.hashSha256,
        metadata,
        lifecycleState: 'ACTIVE',
        healthState: 'UNKNOWN',
      });
      const version = new AssetVersionRepository(db).create({
        assetId: asset.id,
        versionNumber: 1,
        storagePath: file.storagePath,
        hashSha256: file.hashSha256,
        sizeBytes: file.sizeBytes,
        mimeType: output.mimeType,
        createdByOperation: 'GENERATE',
        metadataSnapshot: metadata,
      });
      assets.update(asset.id, { currentVersionId: version.id });
      new GenerationProvenanceRepository(db).create({
        assetId: asset.id,
        projectId: source.projectId,
        providerId: task.provider.providerId,
        generationTaskId: task.id,
        generationType: `EXECUTION_${kind}`,
        parameters: metadata,
        sourceProjectId: source.projectId,
        sourceShotId: source.shotId,
        ...(task.runtime.executionId ? { providerRequestId: task.runtime.executionId } : {}),
      });
      new ExecutionRepository(db).saveResult(
        mapExecutionResultAsset(
          task,
          output,
          {
            assetId: asset.id,
            assetVersionId: version.id,
            storagePath: file.storagePath,
            mimeType: output.mimeType,
            sizeBytes: file.sizeBytes,
            hashSha256: file.hashSha256,
          },
          file.resultId,
          this.now(),
        ),
      );
      return asset.id;
    })();
  }
}
