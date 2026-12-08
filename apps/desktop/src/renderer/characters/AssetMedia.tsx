import { useEffect, useState } from 'react';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import type { SlotAsset } from './use-state-assets';

const MAX_CACHE_ENTRIES = 200;
const MAX_CONCURRENT_READS = 2;
const mediaCache = new Map<string, Blob>();
const pending = new Map<string, Promise<Blob>>();
const waiters: Array<() => void> = [];
let activeReads = 0;

function acquireReadSlot(): Promise<void> {
  if (activeReads < MAX_CONCURRENT_READS) {
    activeReads += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waiters.push(() => {
      activeReads += 1;
      resolve();
    });
  });
}

function releaseReadSlot(): void {
  activeReads = Math.max(0, activeReads - 1);
  const next = waiters.shift();
  if (next) next();
}

function cacheMediaBlob(key: string, blob: Blob): void {
  if (mediaCache.has(key)) mediaCache.delete(key);
  else if (mediaCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = mediaCache.keys().next().value;
    if (oldest !== undefined) mediaCache.delete(oldest);
  }
  mediaCache.set(key, blob);
}

export function clearMediaCacheForAsset(projectId: string, assetId?: string): void {
  const prefix = assetId ? `${projectId}:${assetId}:` : `${projectId}:`;
  for (const key of mediaCache.keys()) {
    if (key.startsWith(prefix)) mediaCache.delete(key);
  }
}

export function isElectronProtocolSupported(): boolean {
  return typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent);
}

export function directAssetMediaUrl(
  projectId: string,
  assetId: string,
  versionId: string | null,
): string | null {
  if (!isElectronProtocolSupported() || !projectId || !assetId || !versionId) return null;
  return `hairuibo-asset://asset/${encodeURIComponent(projectId)}/${encodeURIComponent(assetId)}/${encodeURIComponent(versionId)}`;
}

export function readMedia(
  projectId: string,
  assetId: string,
  versionId: string | null,
): Promise<Blob> {
  const key = `${projectId}:${assetId}:${versionId}`;
  const cached = mediaCache.get(key);
  if (cached) {
    cacheMediaBlob(key, cached);
    return Promise.resolve(cached);
  }
  const existing = pending.get(key);
  if (existing) return existing;
  const job = (async () => {
    if (!versionId) throw new Error('文件不可用');
    await acquireReadSlot();
    try {
      const result = await window.hairuiboAPI.readAssetVersionBytes({
        projectId,
        assetId,
        assetVersionId: versionId,
      });
      const blob = new Blob([result.bytes as BlobPart], { type: result.mimeType });
      cacheMediaBlob(key, blob);
      return blob;
    } finally {
      releaseReadSlot();
    }
  })();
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
  const mimeType = asset?.mimeType ?? '';
  const key = `${projectId}:${assetId}:${versionId}`;
  const canRead =
    asset !== null &&
    (controls || !asset.versionId || asset.mimeType?.startsWith('image/') === true);
  const directUrl =
    assetId && canRead && mimeType
      ? directAssetMediaUrl(projectId, assetId, versionId)
      : null;

  useEffect(() => {
    if (!assetId || !canRead || directUrl !== null) return;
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
  }, [projectId, assetId, versionId, key, canRead, directUrl]);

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

  const ready =
    directUrl !== null
      ? { key, url: directUrl, type: mimeType }
      : media?.key === key
        ? media
        : null;

  if (ready?.type.startsWith('image/'))
    return (
      <img
        src={ready.url}
        alt={label}
        loading="lazy"
        decoding="async"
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
