import { useLayoutEffect, useRef } from 'react';
import { useWorldMap } from './WorldMapProvider';
export function WorldMapSurface({
  workId,
  active,
}: {
  readonly workId: string;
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
