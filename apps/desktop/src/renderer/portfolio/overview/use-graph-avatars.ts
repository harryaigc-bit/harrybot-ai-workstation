import { useEffect, useState } from 'react';
import { directAssetMediaUrl, readMedia } from '../../characters/AssetMedia';
import { CHARACTER_AVATAR_ROLE } from '../../characters/asset-slots';
import { referencesFrom } from '../../characters/character-shapes';
export interface GraphAvatarTarget {
  readonly id: string;
  readonly defaultStateId?: string | null;
}
export function useGraphAvatars(
  projectId: string,
  targets: readonly GraphAvatarTarget[],
  refreshKey = 0,
): ReadonlyMap<string, string> {
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(() => new Map());
  const targetSignature = targets
    .map((t) => `${t.id}:${t.defaultStateId ?? ''}`)
    .sort()
    .join('|');
  useEffect(() => {
    const api = window.hairuiboAPI;
    if (
      !projectId ||
      targets.length === 0 ||
      typeof api?.getAsset !== 'function' ||
      typeof api?.readAssetVersionBytes !== 'function'
    ) {
      setUrls(new Map());
      return;
    }
    const controller = new AbortController();
    const createdUrls: string[] = [];
    void (async () => {
      const next = new Map<string, string>();
      await Promise.all(
        targets.map(async (target) => {
          try {
            let assetId: string | undefined;
            if (target.defaultStateId && typeof api.queryCharacterStateReferences === 'function') {
              const refs = referencesFrom(
                await api.queryCharacterStateReferences({
                  projectId,
                  stateId: target.defaultStateId,
                }),
              );
              assetId = refs.find((r) => r.role === CHARACTER_AVATAR_ROLE)?.assetId;
            }
            if (!assetId && typeof api.resolveCharacterPortrait === 'function') {
              const answer: unknown = await api.resolveCharacterPortrait({
                projectId,
                characterId: target.id,
                ...(target.defaultStateId ? { stateId: target.defaultStateId } : {}),
              });
              if (answer && typeof answer === 'object') {
                const record = answer as Record<string, unknown>;
                const resolved = (record['resolved'] ?? record) as Record<string, unknown>;
                if (typeof resolved['assetId'] === 'string') assetId = resolved['assetId'];
              }
            }
            if (!assetId || controller.signal.aborted) return;
            const asset = await api.getAsset({ projectId, assetId });
            if (!asset.mimeType.startsWith('image/') || controller.signal.aborted) return;
            const directUrl = directAssetMediaUrl(projectId, assetId, asset.currentVersionId);
            if (directUrl !== null) {
              next.set(target.id, directUrl);
              return;
            }
            const blob = await readMedia(projectId, assetId, asset.currentVersionId);
            if (controller.signal.aborted) return;
            const url = URL.createObjectURL(blob);
            createdUrls.push(url);
            next.set(target.id, url);
          } catch {
            // Individual missing/broken portraits fall back cleanly to tonal initials.
          }
        }),
      );
      if (!controller.signal.aborted) {
        setUrls(next);
      } else {
        for (const u of createdUrls) URL.revokeObjectURL(u);
      }
    })();
    return () => {
      controller.abort();
      for (const u of createdUrls) URL.revokeObjectURL(u);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `targetSignature` tracks the exact target set cleanly
  }, [projectId, targetSignature, refreshKey]);
  return urls;
}
