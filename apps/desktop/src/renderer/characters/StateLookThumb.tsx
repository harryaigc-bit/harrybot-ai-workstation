import { useEffect, useState } from 'react';
import { Icon } from '../shell/Icon';
import { directAssetMediaUrl, readMedia } from './AssetMedia';
import { referencesFrom } from './character-shapes';
import { onCharacterAssetsChanged } from './asset-events';
const IMAGE_SLOT_PRIORITY = [
  'PORTRAIT',
  'FACE_CLOSEUP',
  'FULL_BODY',
  'TURNAROUND',
  'HALF_BODY',
  'SIDE_VIEW',
  'BACK_VIEW',
] as const;
export function StateLookThumb({
  projectId,
  stateId,
  alt = '',
  className = 'general-look-thumb',
  roles,
  emptyLabel,
}: {
  readonly projectId: string;
  readonly stateId: string;
  readonly alt?: string;
  readonly className?: string;
  readonly roles?: readonly string[];
  readonly emptyLabel?: string;
}): React.ReactElement {
  const [revision, setRevision] = useState(0);
  const [image, setImage] = useState<{ key: string; url: string } | null>(null);
  const rolesKey = roles ? roles.join(',') : '';
  const key = `${projectId}:${stateId}:${rolesKey}:${revision}`;
  useEffect(
    () => onCharacterAssetsChanged(projectId, stateId, () => setRevision((v) => v + 1)),
    [projectId, stateId],
  );
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | null = null;
    void (async () => {
      const api = window.hairuiboAPI;
      const refs = referencesFrom(await api.queryCharacterStateReferences({ projectId, stateId }));
      const priority = roles ?? IMAGE_SLOT_PRIORITY;
      const chosen =
        priority.map((role) => refs.find((r) => r.role === role)).find(Boolean) ??
        (roles
          ? undefined
          : refs.find((r) => r.role !== 'VOICEPRINT' && r.role !== 'VOICE_SAMPLE'));
      if (!chosen) return;
      const asset = await api.getAsset({ projectId, assetId: chosen.assetId });
      if (!asset.mimeType.startsWith('image/')) return;
      const directUrl = directAssetMediaUrl(projectId, chosen.assetId, asset.currentVersionId);
      if (directUrl !== null) {
        if (!controller.signal.aborted) setImage({ key, url: directUrl });
        return;
      }
      const blob = await readMedia(projectId, chosen.assetId, asset.currentVersionId);
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setImage({ key, url: objectUrl });
    })().catch(() => {
      if (!controller.signal.aborted) setImage(null);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [projectId, stateId, key, roles]);
  if (image?.key === key) {
    return (
      <span className={className}>
        <img src={image.url} alt={alt} onError={() => setImage(null)} />
      </span>
    );
  }
  return (
    <span className={`${className} is-empty`} aria-hidden="true">
      <Icon name="image" size={emptyLabel ? 22 : 18} />
      {emptyLabel && <span>{emptyLabel}</span>}
    </span>
  );
}
