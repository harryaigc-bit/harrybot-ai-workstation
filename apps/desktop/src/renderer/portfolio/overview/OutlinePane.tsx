import { useEffect, useState } from 'react';
import { onStructureChanged } from '../../shell/structure-events';
import { Icon } from '../../shell/Icon';
import { loadOutline } from '../../writing-desk/outline/outline-loader';
import { splitTitle } from '../../writing-desk/outline/outline-model';
import type { Outline } from '../../writing-desk/outline/outline-model';
import { useLoaded } from '../../writing-desk/tabs/use-loaded';
export interface OutlineSceneProgress {
  readonly shots: number;
  readonly ready: number;
  readonly durationSec: number;
}
interface Node {
  readonly id: string;
  readonly level: string;
  readonly title: string;
  readonly summary: string;
  readonly children: readonly Node[];
}
function nodesOf(outline: Outline, unit: string): Node[] {
  return outline.units.map((entry) => ({
    id: entry.act.id,
    level: unit,
    title: entry.act.title ?? '',
    summary: entry.act.summary ?? '',
    children: entry.scenes.map((item) => ({
      id: item.scene.id,
      level: '场',
      title: item.scene.title ?? '',
      summary: item.scene.summary ?? '',
      children: [],
    })),
  }));
}
export function OutlinePane({
  projectId,
  storyId,
  unit,
  sceneProgress,
  onEnterProduction,
  onJump,
}: {
  readonly projectId: string;
  readonly storyId: string;
  readonly unit: string;
  readonly sceneProgress?: ReadonlyMap<string, OutlineSceneProgress>;
  readonly onEnterProduction?: (nodeId: string) => void;
  readonly onJump: (nodeId: string) => void;
}): React.ReactElement {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [version, setVersion] = useState(0);
  useEffect(
    () =>
      onStructureChanged((change) => {
        if (change.projectId === projectId && (change.storyId ?? storyId) === storyId)
          setVersion((current) => current + 1);
      }),
    [projectId, storyId],
  );
  const { data, error } = useLoaded(
    async () => nodesOf(await loadOutline(projectId, storyId), unit),
    `${projectId}:${storyId}:outline:${version}`,
  );
  const q = query.trim();
  const hit = (node: Node): boolean =>
    q === '' || node.title.includes(q) || node.summary.includes(q) || node.children.some(hit);
  const rows = (nodes: readonly Node[], depth: number): React.ReactNode[] =>
    nodes.filter(hit).flatMap((node) => {
      const open = q !== '' || !collapsed.has(node.id);
      const { prefix, rest } = splitTitle(node.title);
      const prog = sceneProgress?.get(node.id);
      const isLeafScene = depth > 0;
      return [
        <div
          className={`ol-row${isLeafScene ? ' ol-scene-card' : ''}`}
          key={node.id}
          style={{ marginLeft: depth * 22 }}
          data-node={node.id}
        >
          <span style={{ width: 18, paddingTop: 3 }}>
            {node.children.length > 0 && (
              <button
                type="button"
                className="x"
                aria-label={open ? '折叠' : '展开'}
                onClick={() =>
                  setCollapsed((current) => {
                    const next = new Set(current);
                    if (!next.delete(node.id)) next.add(node.id);
                    return next;
                  })
                }
              >
                <span className={`chev${open ? ' open' : ''}`}>
                  <Icon name="chevR" size={14} />
                </span>
              </button>
            )}
          </span>
          <div className="grow">
            <span className="tag" style={{ marginRight: 8 }}>
              {node.level}
            </span>
            <span className="ttl">{prefix ? `${prefix} · ${rest}` : node.title}</span>
            {isLeafScene && prog && (
              <span className="tag ol-prog-tag">
                {prog.shots} 镜 · 提示词 {prog.ready}/{prog.shots} · {prog.durationSec}s
              </span>
            )}
            <p>{node.summary}</p>
          </div>
          <div className="ol-actions">
            {isLeafScene && onEnterProduction && (
              <button
                type="button"
                className="btn btn-primary sm go"
                onClick={() => onEnterProduction(node.id)}
              >
                <Icon name="play" size={12} />
                <span>进入制作</span>
              </button>
            )}
            <button type="button" className="btn btn-ghost sm go" onClick={() => onJump(node.id)}>
              <Icon name="external" size={14} />
              跳转修改
            </button>
          </div>
        </div>,
        ...(open ? rows(node.children, depth + 1) : []),
      ];
    });
  return (
    <div className="col" data-od-id="work-outline">
      <div className="tb2">
        <input
          className="input"
          style={{ width: 220 }}
          placeholder="搜索大纲"
          aria-label="搜索大纲"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <span className="grow" />
        <button
          type="button"
          className="btn btn-secondary sm"
          onClick={() => setCollapsed(new Set())}
        >
          展开全部
        </button>
        <button
          type="button"
          className="btn btn-secondary sm"
          onClick={() => setCollapsed(new Set((data ?? []).map((node) => node.id)))}
        >
          折叠全部
        </button>
      </div>
      <div className="note" style={{ marginBottom: 14 }}>
        <Icon name="lock" size={16} />
        <span>大纲只读，来自写作台。需要修改时点击右侧的“跳转修改”，会回到写作台对应节点。</span>
      </div>
      {error !== null && (
        <div className="pstate bad" role="alert">
          <b>无法读取大纲</b>
          {error}
        </div>
      )}
      {data !== null && data.length === 0 && (
        <div className="pending">
          <b>该作品暂无大纲</b>
          <span>大纲来自写作台，在写作台的“大纲”页添加后会显示在这里。</span>
        </div>
      )}
      {data !== null && data.length > 0 && rows(data, 0).length === 0 && (
        <div className="pending">
          <b>没有匹配的大纲节点</b>
        </div>
      )}
      <div>{data === null ? null : rows(data, 0)}</div>
    </div>
  );
}
