/**
 * M13 result assets. Every runtime output becomes a NEW project asset; original assets are never
 * overwritten. The record preserves the full source chain of the generation.
 */
import { ExecutionContractError } from './execution-contract-error';
import type { ExecutionTask } from './execution-task';

export const EXECUTION_RESULT_SCHEMA = 'hairuibo-generation-execution-result/1' as const;
export type ExecutionOutputKind = 'IMAGE' | 'VIDEO' | 'AUDIO';

/** An output file reported by the runtime (location only, no bytes). */
export interface RuntimeOutputDescriptor {
  nodeId: string;
  filename: string;
  subfolder: string;
  /** ComfyUI storage type: only `output` files are collected as results. */
  storage: 'output';
  kind: ExecutionOutputKind;
  mimeType: string;
}

export interface ExecutionResultAsset {
  schemaVersion: typeof EXECUTION_RESULT_SCHEMA;
  id: string;
  taskId: string;
  projectId: string;
  workKind: ExecutionTask['source']['workKind'];
  workId: string;
  divisionId: string;
  segmentId: string;
  sceneId: string;
  shotId: string;
  generationSegmentId: string;
  generationPackageId: string;
  workflowPackageId: string;
  promptVersionId: string;
  targetModel: string;
  modelVersion: string;
  generationMode: string;
  providerId: string;
  runtimeExecutionId: string;
  kind: ExecutionOutputKind;
  assetId: string;
  assetVersionId: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  hashSha256: string;
  runtimeOutput: RuntimeOutputDescriptor;
  createdAt: string;
  originProjectId?: string;
}

const MEDIA_TYPES: Readonly<Record<string, { kind: ExecutionOutputKind; mimeType: string }>> = {
  png: { kind: 'IMAGE', mimeType: 'image/png' },
  jpg: { kind: 'IMAGE', mimeType: 'image/jpeg' },
  jpeg: { kind: 'IMAGE', mimeType: 'image/jpeg' },
  webp: { kind: 'IMAGE', mimeType: 'image/webp' },
  gif: { kind: 'IMAGE', mimeType: 'image/gif' },
  mp4: { kind: 'VIDEO', mimeType: 'video/mp4' },
  webm: { kind: 'VIDEO', mimeType: 'video/webm' },
  mov: { kind: 'VIDEO', mimeType: 'video/quicktime' },
  mkv: { kind: 'VIDEO', mimeType: 'video/x-matroska' },
  wav: { kind: 'AUDIO', mimeType: 'audio/wav' },
  mp3: { kind: 'AUDIO', mimeType: 'audio/mpeg' },
  flac: { kind: 'AUDIO', mimeType: 'audio/flac' },
  ogg: { kind: 'AUDIO', mimeType: 'audio/ogg' },
  m4a: { kind: 'AUDIO', mimeType: 'audio/mp4' },
};

/** Media classification by file extension; unsupported files are not results (returns null). */
export function classifyOutputFile(
  filename: string,
): { kind: ExecutionOutputKind; mimeType: string; extension: string } | null {
  const match = /\.([A-Za-z0-9]{1,8})$/u.exec(filename);
  const extension = match?.[1]?.toLowerCase();
  const media = extension ? MEDIA_TYPES[extension] : undefined;
  return media && extension ? { ...media, extension } : null;
}

export interface StoredGeneratedAsset {
  assetId: string;
  assetVersionId: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  hashSha256: string;
}

/** Pure mapping from task + runtime output + newly stored asset to the persisted result record. */
export function mapExecutionResultAsset(
  task: ExecutionTask,
  output: RuntimeOutputDescriptor,
  stored: StoredGeneratedAsset,
  id: string,
  createdAt: string,
): ExecutionResultAsset {
  if (task.runtime.executionId === null)
    throw new ExecutionContractError('INVALID_RESULT', '任务尚未提交，不能生成结果。');
  if (!/^[a-f0-9]{64}$/u.test(stored.hashSha256) || !(stored.sizeBytes > 0))
    throw new ExecutionContractError('INVALID_RESULT', '结果文件校验信息无效。');
  if (stored.mimeType !== output.mimeType)
    throw new ExecutionContractError('INVALID_RESULT', '结果文件类型不一致。');
  const { source, model } = task;
  return {
    schemaVersion: EXECUTION_RESULT_SCHEMA,
    id,
    taskId: task.id,
    projectId: source.projectId,
    workKind: source.workKind,
    workId: source.workId,
    divisionId: source.divisionId,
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
    providerId: task.provider.providerId,
    runtimeExecutionId: task.runtime.executionId,
    kind: output.kind,
    assetId: stored.assetId,
    assetVersionId: stored.assetVersionId,
    storagePath: stored.storagePath,
    mimeType: stored.mimeType,
    sizeBytes: stored.sizeBytes,
    hashSha256: stored.hashSha256,
    runtimeOutput: { ...output },
    createdAt,
  };
}

/** Stable identity of one runtime output, used to keep result collection idempotent. */
export function runtimeOutputKey(output: RuntimeOutputDescriptor): string {
  return `${output.nodeId}\u0000${output.subfolder}\u0000${output.filename}`;
}
