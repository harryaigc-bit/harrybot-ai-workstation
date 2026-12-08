import { useEffect, useState } from 'react';
import { Avatar } from '../writing-desk/tabs/Avatar';
import { directAssetMediaUrl, readMedia } from './AssetMedia';
import { CHARACTER_AVATAR_ROLE } from './asset-slots';
import { referencesFrom } from './character-shapes';
import { onCharacterAssetsChanged } from './asset-events';

interface ResolvedAvatarMeta {
  readonly assetId: string;
  readonly versionId: string | null;
  readonly mimeType: string;
}

const MAX_AVATAR_META = 500;
const avatarMetaCache = new Map<string, ResolvedAvatarMeta | null>();

function cacheAvatarMeta(cacheKey: string, value: ResolvedAvatarMeta | null): void {
  if (avatarMetaCache.has(cacheKey)) avatarMetaCache.delete(cacheKey);
  else if (avatarMetaCache.size >= MAX_AVATAR_META) {
    const oldest = avatarMetaCache.keys().next().value;
    if (oldest !== undefined) avatarMetaCache.delete(oldest);
  }
  avatarMetaCache.set(cacheKey, value);
}

async function resolveAvatarMeta(
  projectId: string,
  id: string,
  stateId: string,
): Promise<ResolvedAvatarMeta | null> {
  const cacheKey = `${projectId}:${id}:${stateId}`;
  if (avatarMetaCache.has(cacheKey)) {
    return avatarMetaCache.get(cacheKey) ?? null;
  }
  const api = window.hairuiboAPI;
  const references = referencesFrom(
    await api.queryCharacterStateReferences({ projectId, stateId }),
  );
  let assetId = references.find((item) => item.role === CHARACTER_AVATAR_ROLE)?.assetId;
  if (!assetId) {
    const answer: unknown = await api.resolveCharacterPortrait({
      projectId,
      characterId: id,
      stateId,
    });
    if (answer && typeof answer === 'object') {
      const record = answer as Record<string, unknown>;
      const resolved = (record['resolved'] ?? record) as Record<string, unknown>;
      if (typeof resolved['assetId'] === 'string') assetId = resolved['assetId'];
    }
  }
  if (!assetId) {
    cacheAvatarMeta(cacheKey, null);
    return null;
  }
  const asset = await api.getAsset({ projectId, assetId });
  if (!asset.mimeType.startsWith('image/')) {
    cacheAvatarMeta(cacheKey, null);
    return null;
  }
  const meta: ResolvedAvatarMeta = {
    assetId,
    versionId: asset.currentVersionId,
    mimeType: asset.mimeType,
  };
  cacheAvatarMeta(cacheKey, meta);
  return meta;
}

export function CharacterAvatar({
  projectId,
  id,
  stateId,
  name,
  size,
}: {
  projectId: string;
  id: string;
  stateId: string;
  name: string;
  size?: 'md' | 'lg';
}): React.ReactElement {
  const [revision, refresh] = useState(0);
  const [image, setImage] = useState<{ key: string; url: string } | null>(null);
  const key = `${projectId}:${id}:${stateId}:${revision}`;
  useEffect(
    () =>
      onCharacterAssetsChanged(projectId, stateId, () => {
        avatarMetaCache.delete(`${projectId}:${id}:${stateId}`);
        refresh((value) => value + 1);
      }),
    [projectId, id, stateId],
  );
  useEffect(
    () =>
      window.hairuiboAgent?.onAssetsChanged(() => {
        avatarMetaCache.clear();
        refresh((value) => value + 1);
      }),
    [],
  );
  useEffect(() => {
    const lifecycle = new AbortController();
    let objectUrl: string | null = null;
    void (async () => {
      const meta = await resolveAvatarMeta(projectId, id, stateId);
      if (!meta || lifecycle.signal.aborted) return;
      const directUrl = directAssetMediaUrl(projectId, meta.assetId, meta.versionId);
      if (directUrl !== null) {
        setImage({ key, url: directUrl });
        return;
      }
      const blob = await readMedia(projectId, meta.assetId, meta.versionId);
      if (lifecycle.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setImage({ key, url: objectUrl });
    })().catch(() => {
      if (!lifecycle.signal.aborted) setImage(null);
    });
    return () => {
      lifecycle.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [projectId, id, stateId, key]);
  if (image?.key !== key) return <Avatar id={id} name={name} size={size} />;
  return (
    <span className={`av character-avatar-image${size ? ` ${size}` : ''}`} aria-hidden="true">
      <img src={image.url} alt="" loading="lazy" decoding="async" onError={() => setImage(null)} />
    </span>
  );
}
