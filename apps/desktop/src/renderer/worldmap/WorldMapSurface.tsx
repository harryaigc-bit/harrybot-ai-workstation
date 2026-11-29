/**
 * Where a module shows the world map: a box inside its U3. The editor (one per project session) is moved
 * into the visible surface, so 作品集 → 地图 and 数据库 → 作品地图 edit the same document and session.
 */
import { useLayoutEffect, useRef } from 'react';
import { useWorldMap } from './WorldMapProvider';

export function WorldMapSurface({
  workId,
  active,
}: {
  readonly workId: string;
  /** True while the embedding module and page are visible. */
  readonly active: boolean;
}): React.ReactElement {
  const { bindSurface } = useWorldMap();
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!active || !box.current) return undefined;
    return bindSurface(box.current, workId);
  }, [active, workId, bindSurface]);
  return <div ref={box} className="wm-surface" data-od-id="worldmap-embed" />;
}
