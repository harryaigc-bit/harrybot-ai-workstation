import { useEffect, useState } from 'react';
import type { PortfolioStore } from './portfolio-store';
export function usePortfolioMedia(
  store: PortfolioStore,
  assetId?: string,
  assetVersionId?: string,
): { value: { url: string; mimeType: string } | null; missing: boolean } {
  const [value, setValue] = useState<{ url: string; mimeType: string } | null>(null);
  const [missing, setMissing] = useState(false);
  const sessionId = store.getState().project?.sessionId;
  useEffect(() => {
    let alive = true;
    setValue(null);
    setMissing(false);
    const portfolioApi = (store as { api?: PortfolioStore['api'] }).api?.portfolio;
    if (assetId && sessionId && portfolioApi && typeof store.scope === 'function')
      void portfolioApi
        .MEDIA({ ...store.scope(), assetId, ...(assetVersionId ? { assetVersionId } : {}) })
        .then((media) => {
          if (alive)
            setValue({
              url: `data:${media.mimeType};base64,${media.data}`,
              mimeType: media.mimeType,
            });
        })
        .catch(() => {
          if (alive) setMissing(true);
        });
    return () => {
      alive = false;
    };
  }, [store, sessionId, assetId, assetVersionId]);
  return { value, missing };
}
export function PortfolioPortrait({
  store,
  assetId,
  assetVersionId,
}: {
  store: PortfolioStore;
  assetId?: string;
  assetVersionId?: string;
}): React.ReactElement {
  const media = usePortfolioMedia(store, assetId, assetVersionId);
  return (
    <div className="pf-portrait">
      {media.value?.mimeType.startsWith('image/') ? (
        <img alt="面部特写" src={media.value.url} />
      ) : (
        <span role="img" aria-label="面部特写">
          {media.missing ? '肖像缺失' : '未关联肖像'}
        </span>
      )}
    </div>
  );
}
