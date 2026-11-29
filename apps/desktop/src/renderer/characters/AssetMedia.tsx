import { useEffect, useState } from 'react';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import type { SlotAsset } from './use-state-assets';

// Exact-version IPC permits two simultaneous reads. Serialize this page's cards,
// sharing only in-flight work, with no permanent image or Blob cache.
let queue: Promise<unknown> = Promise.resolve();
const pending = new Map<string, Promise<Blob>>();

export function readMedia(
  projectId: string,
  assetId: string,
  versionId: string | null,
): Promise<Blob> {
  const key = `${projectId}:${assetId}:${versionId}`;
  const existing = pending.get(key);
  if (existing) return existing;
  const job = queue.then(async () => {
    if (!versionId) throw new Error('文件不可用');
    const result = await window.hairuiboAPI.readAssetVersionBytes({
      projectId,
      assetId,
      assetVersionId: versionId,
    });
    return new Blob([result.bytes as BlobPart], { type: result.mimeType });
  });
  queue = job.catch(() => undefined);
  pending.set(key, job);
  void job.finally(() => pending.delete(key)).catch(() => undefined);
  return job;
}

export function AssetMedia({
  projectId,
  asset,
  label,
  controls = false,
}: {
  projectId: string;
  asset: Pick<SlotAsset, 'assetId' | 'versionId' | 'mimeType'> | null;
  label: string;
  controls?: boolean;
}): React.ReactElement {
  const [media, setMedia] = useState<{ key: string; url: string; type: string } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const assetId = asset?.assetId ?? null;
  const versionId = asset?.versionId ?? null;
  const key = `${projectId}:${assetId}:${versionId}`;
  const canRead =
    asset !== null &&
    (controls || !asset.versionId || asset.mimeType?.startsWith('image/') === true);

  useEffect(() => {
    if (!assetId || !canRead) return;
    let active = true;
    let url: string | null = null;
    setFailure(null);
    void readMedia(projectId, assetId, versionId).then(
      (blob) => {
        if (!active) return;
        url = URL.createObjectURL(blob);
        setMedia({ key, url, type: blob.type });
      },
      (error: unknown) => {
        if (active)
          setFailure({
            key,
            message: error instanceof Error ? error.message : describeIpcError(error),
          });
      },
    );
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [projectId, assetId, versionId, key, canRead]);

  if (!asset)
    return (
      <span className="character-media-empty">
        <Icon name="image" size={28} />
      </span>
    );
  if (failure?.key === key)
    return (
      <span className="character-media-failure" role="alert">
        {failure.message}
      </span>
    );
  const ready = media?.key === key ? media : null;
  if (ready?.type.startsWith('image/'))
    return (
      <img
        src={ready.url}
        alt={label}
        onError={() => setFailure({ key, message: '图片无法解码' })}
      />
    );
  if (controls && ready?.type.startsWith('video/'))
    return <video src={ready.url} controls aria-label={label} />;
  if (controls && ready?.type.startsWith('audio/'))
    return <audio src={ready.url} controls aria-label={label} />;
  if (canRead && !ready)
    return (
      <span className="character-media-empty" aria-label="正在读取图片">
        <span className="character-media-spinner" />
      </span>
    );
  return (
    <span className="character-media-empty">
      <Icon
        name={
          asset.mimeType?.startsWith('audio/')
            ? 'audio'
            : asset.mimeType?.startsWith('video/')
              ? 'video'
              : 'file'
        }
        size={32}
      />
    </span>
  );
}
