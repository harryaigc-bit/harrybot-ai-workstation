import { useEffect, useRef } from 'react';
import { createWorldMapRenderer } from './renderer';
import type { SceneAdapter } from './scene-adapter';
import type { WorldMapRenderer } from './types';

/** Optional host only; not mounted into App/M14. Stable callbacks avoid needless recreation. */
export function WorldMapViewport({
  adapter,
  onReady,
}: {
  readonly adapter?: SceneAdapter;
  readonly onReady?: (renderer: WorldMapRenderer) => void;
}): React.ReactElement {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const renderer = createWorldMapRenderer({ adapter });
    renderer.mount(host.current);
    onReady?.(renderer);
    return () => renderer.destroy();
  }, [adapter, onReady]);
  return <div ref={host} style={{ width: '100%', height: '100%' }} />;
}
