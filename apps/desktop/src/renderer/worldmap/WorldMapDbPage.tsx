/** 数据库 → 场景库 → 作品地图: browse and edit the maps of works in the current project. */
import { useEffect, useState } from 'react';
import type { WorkDto } from '@hairuibo/ipc-contracts';
import { describeIpcError } from '../shell/ipc-error';
import { onStructureChanged } from '../shell/structure-events';
import { WorldMapSurface } from './WorldMapSurface';

const KEY = 'hairuibo.worldmap.database.work';

export function WorldMapDbPage({
  projectId,
  initialWorkId,
  active,
}: {
  readonly projectId: string | null;
  readonly initialWorkId: string | null;
  readonly active: boolean;
}): React.ReactElement {
  const [works, setWorks] = useState<readonly WorkDto[] | null>(null);
  const [workId, setWorkId] = useState<string | null>(initialWorkId);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!projectId) return;
    let alive = true;
    let request = 0;
    const load = (): void => {
      const current = ++request;
      void window.hairuiboAPI
        .listWorks({ projectId })
        .then((list) => {
          if (!alive || current !== request) return;
          setError('');
          setWorks(list.records);
          let remembered: string | null = null;
          try {
            remembered = window.localStorage.getItem(`${KEY}.${projectId}`);
          } catch {
            // The remembered work is a convenience only.
          }
          setWorkId(
            (selected) =>
              list.records.find((w) => w.storyId === selected)?.storyId ??
              list.records.find((w) => w.storyId === remembered)?.storyId ??
              list.records[0]?.storyId ??
              null,
          );
        })
        .catch((e: unknown) => {
          if (alive && current === request) setError(describeIpcError(e));
        });
    };
    if (active) load();
    const unsubscribe = onStructureChanged((change) => {
      if (active && change.projectId === projectId && change.scope === 'work') load();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [projectId, active]);
  if (!projectId) return <p className="lead">打开项目后才有作品地图。</p>;
  if (error) return <p className="lead">{error}</p>;
  if (works === null) return <p className="lead">正在读取作品……</p>;
  if (works.length === 0 || workId === null)
    return (
      <div className="pending" style={{ margin: 28 }}>
        <b>这个项目还没有作品</b>
        <span>世界地图属于具体作品。先在“作品集”里添加作品，再回来编辑它的地图。</span>
      </div>
    );
  return (
    <div className="wm-db-page">
      <div className="wm-db-bar">
        <span className="wm-lab">作品</span>
        <span className="select-wrap">
          <select
            className="select"
            aria-label="选择作品"
            data-wm-ctl="DB-WORK-SELECT"
            value={workId}
            onChange={(event) => {
              setWorkId(event.target.value);
              try {
                window.localStorage.setItem(`${KEY}.${projectId}`, event.target.value);
              } catch {
                // The remembered work is a convenience only.
              }
            }}
          >
            {works.map((w) => (
              <option key={w.storyId} value={w.storyId}>
                {w.title}
              </option>
            ))}
          </select>
        </span>
      </div>
      <WorldMapSurface workId={workId} active={active} />
    </div>
  );
}
