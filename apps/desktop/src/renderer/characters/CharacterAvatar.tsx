import { useEffect, useState } from 'react';
import { Avatar } from '../writing-desk/tabs/Avatar';
import { readMedia } from './AssetMedia';
import { CHARACTER_AVATAR_ROLE } from './asset-slots';
import { referencesFrom } from './character-shapes';
import { onCharacterAssetsChanged } from './asset-events';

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
    () => onCharacterAssetsChanged(projectId, stateId, () => refresh((value) => value + 1)),
    [projectId, stateId],
  );
  useEffect(() => window.hairuiboAgent?.onAssetsChanged(() => refresh((value) => value + 1)), []);
  useEffect(() => {
    const lifecycle = new AbortController();
    let url: string | null = null;
    void (async () => {
      const api = window.hairuiboAPI;
      const references = referencesFrom(
        await api.queryCharacterStateReferences({ projectId, stateId }),
      );
      let assetId = references.find((item) => item.role === CHARACTER_AVATAR_ROLE)?.assetId;
      if (!assetId) {
        // Legacy resolver answers raw; the declared IPC contract wraps it under `resolved`.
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
      if (!assetId) return;
      const asset = await api.getAsset({ projectId, assetId });
      if (!asset.mimeType.startsWith('image/')) return;
      const blob = await readMedia(projectId, assetId, asset.currentVersionId);
      if (lifecycle.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setImage({ key, url });
    })().catch(() => {
      if (!lifecycle.signal.aborted) setImage(null);
    });
    return () => {
      lifecycle.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [projectId, id, stateId, key]);
  if (image?.key !== key) return <Avatar id={id} name={name} size={size} />;
  return (
    <span className={`av character-avatar-image${size ? ` ${size}` : ''}`} aria-hidden="true">
      <img src={image.url} alt="" onError={() => setImage(null)} />
    </span>
  );
}
