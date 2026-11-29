import type Database from 'better-sqlite3';
import { Buffer } from 'node:buffer';
import { AssetService, AssetVersionRepository } from '@hairuibo/asset-core';
import type { AssetGetResult, AssetVersion } from '@hairuibo/asset-core';
import { readPromptMedia } from '@hairuibo/prompt-engine';
import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type { DeepReadonly, WorkflowAssetSnapshot } from '@hairuibo/workflow-domain';

function invalidMedia(): never {
  throw new WorkflowContractError(
    'ASSET_UNAVAILABLE',
    '必需素材的版本、内容或类型不可用，请在素材库修复后重试。',
  );
}
function validSignature(bytes: Buffer, mime: string): boolean {
  const prefix = bytes.subarray(0, 16);
  switch (mime) {
    case 'image/png':
      return prefix.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case 'image/jpeg':
      return prefix[0] === 255 && prefix[1] === 216 && prefix[2] === 255;
    case 'image/webp':
      return (
        prefix.toString('ascii', 0, 4) === 'RIFF' && prefix.toString('ascii', 8, 12) === 'WEBP'
      );
    case 'image/gif':
      return ['GIF87a', 'GIF89a'].includes(prefix.toString('ascii', 0, 6));
    case 'video/mp4':
    case 'video/quicktime':
      return prefix.toString('ascii', 4, 8) === 'ftyp';
    case 'video/webm':
      return prefix.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]));
    case 'audio/wav':
    case 'audio/x-wav':
      return (
        prefix.toString('ascii', 0, 4) === 'RIFF' && prefix.toString('ascii', 8, 12) === 'WAVE'
      );
    case 'audio/mpeg':
      return (
        prefix.toString('ascii', 0, 3) === 'ID3' ||
        (prefix[0] === 255 && ((prefix[1] ?? 0) & 224) === 224)
      );
    case 'audio/ogg':
      return prefix.toString('ascii', 0, 4) === 'OggS';
    default:
      return false;
  }
}
/** Reads the captured version through the existing scoped Asset owner and safe M09 reader. */
export function checkedWorkflowAsset(
  db: Database.Database,
  projectId: string,
  requirement: DeepReadonly<WorkflowAssetSnapshot>,
): { asset: AssetGetResult; version: AssetVersion } {
  try {
    const asset = new AssetService(db).get(projectId, requirement.assetId);
    const version = new AssetVersionRepository(db).findById(requirement.assetVersionId);
    if (
      asset.lifecycleState !== 'ACTIVE' ||
      asset.deletedAt !== null ||
      !version ||
      version.assetId !== asset.assetId ||
      version.hashSha256 !== requirement.hashSha256 ||
      version.mimeType !== requirement.mimeType ||
      version.sizeBytes !== requirement.sizeBytes ||
      !/^[a-f0-9]{64}$/u.test(version.hashSha256)
    )
      invalidMedia();
    return { asset, version };
  } catch {
    return invalidMedia();
  }
}
export async function readWorkflowAsset(
  db: Database.Database,
  projectRoot: string,
  projectId: string,
  requirement: DeepReadonly<WorkflowAssetSnapshot>,
): Promise<Buffer> {
  try {
    const { asset, version } = checkedWorkflowAsset(db, projectId, requirement);
    const kind =
      requirement.role === 'reference_audio'
        ? 'audio'
        : requirement.role === 'source_video' || requirement.role === 'reference_video'
          ? 'video'
          : 'image';
    if (!version.mimeType.startsWith(kind + '/')) invalidMedia();
    const media = await readPromptMedia(
      projectId,
      {
        ...asset,
        currentVersionId: version.id,
        storagePath: version.storagePath,
        hashSha256: version.hashSha256,
        sizeBytes: version.sizeBytes,
        mimeType: version.mimeType,
        width: version.width,
        height: version.height,
        durationMs: version.durationMs,
      },
      projectRoot,
      kind === 'image' ? 32 * 1024 * 1024 : 128 * 1024 * 1024,
    );
    if (typeof media.data !== 'string') invalidMedia();
    const bytes = Buffer.from(media.data, 'base64');
    if (!validSignature(bytes, requirement.mimeType)) invalidMedia();
    return bytes;
  } catch {
    return invalidMedia();
  }
}
