/**
 * 角色关系图 of the 作品总览: the relationships the 角色库 records, drawn as a 2D graph (positive /
 * opposed / neutral), searchable by name or relation word, with the 阵营 of the work's world setting as
 * optional outlines. Read-only: relationships are maintained in the 角色库. The 3D view has no engine
 * yet and is shown unavailable.
 */
import { useEffect, useState } from 'react';
import type { CharacterRelationDto, WorldEntryDto } from '@hairuibo/ipc-contracts';
import { useLoaded } from '../../writing-desk/tabs/use-loaded';
import { GRAPH_HEIGHT, GRAPH_WIDTH, layoutGraph, matches } from './graph-layout';
import type { GraphNode } from './graph-layout';

const TONES = [
  { id: 'POSITIVE', label: '正向', color: 'var(--accent)' },
  { id: 'NEGATIVE', label: '对立', color: 'var(--danger)' },
  { id: 'NEUTRAL', label: '中性', color: 'var(--accent-on)' },
] as const;

interface Loaded {
  readonly relations: readonly CharacterRelationDto[];
  readonly factions: readonly WorldEntryDto[];
}

function curve(
  a: GraphNode,
  b: GraphNode,
  lane: number,
  lanes: number,
): { d: string; mx: number; my: number } {
  const offset = lane * 16 - (lanes - 1) * 8;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const nx = (-dy / length) * offset;
  const ny = (dx / length) * offset;
  const mx = (a.x + b.x) / 2 + nx;
  const my = (a.y + b.y) / 2 + ny;
  return { d: `M${a.x + nx} ${a.y + ny} Q${mx} ${my} ${b.x + nx} ${b.y + ny}`, mx, my };
}

export function GraphPane({
  projectId,
  storyId,
}: {
  readonly projectId: string;
  readonly storyId: string;
}): React.ReactElement {
  const [query, setQuery] = useState('');
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [hulls, setHulls] = useState(true);
  const { data, error, reload } = useLoaded<Loaded>(async () => {
    const api = window.hairuiboAPI;
    const [relations, world] = await Promise.all([
      api.listCharacterRelations({ projectId }),
      api.listWritingWorld({ projectId, storyId, kind: 'FACTION' }),
    ]);
    return { relations: relations.records, factions: world.records };
  }, `${projectId}:${storyId}:graph`);
  useEffect(() => {
    const refresh = (event: Event): void => {
      if ((event as CustomEvent<string>).detail === projectId) void reload();
    };
    window.addEventListener('hairuibo:character-relations-changed', refresh);
    return () => window.removeEventListener('hairuibo:character-relations-changed', refresh);
  }, [projectId, reload]);

  const graph = layoutGraph(data?.relations ?? []);
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const nodeMatches = (node: GraphNode): boolean =>
    matches(query, node.name) ||
    graph.edges.some(
      (edge) => (edge.from === node.id || edge.to === node.id) && matches(query, edge.label),
    );
  const matched = query.trim() === '' ? 0 : graph.nodes.filter(nodeMatches).length;

  return (
    <div className="col" style={{ maxWidth: 1000 }} data-od-id="character-graph">
      <div className="tb2">
        <div className="seg" style={{ width: 110 }}>
          <button type="button" aria-pressed="true">
            2D
          </button>
          <button
            type="button"
            aria-pressed="false"
            disabled
            title="三维关系图引擎尚未接入，暂不可用。"
          >
            3D
          </button>
        </div>
        <input
          className="input"
          placeholder="搜索姓名 / 关系词"
          aria-label="搜索关系图"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <span className="muted" style={{ fontSize: 12.5 }}>
          {query.trim() !== '' ? `匹配 ${matched} 位人物` : ''}
        </span>
        <span className="grow" />
        <div className="legend">
          {TONES.map((tone) => (
            <button
              key={tone.id}
              type="button"
              className={`lg${hidden.has(tone.id) ? ' off' : ''}`}
              aria-pressed={!hidden.has(tone.id)}
              onClick={() =>
                setHidden((current) => {
                  const next = new Set(current);
                  if (!next.delete(tone.id)) next.add(tone.id);
                  return next;
                })
              }
            >
              <i style={{ background: tone.color }} />
              {tone.label}
            </button>
          ))}
          <label className="row-flex" style={{ gap: 8, marginLeft: 8, fontSize: 12.5 }}>
            阵营轮廓
            <input
              type="checkbox"
              checked={hulls}
              onChange={(event) => setHulls(event.target.checked)}
            />
          </label>
        </div>
      </div>
      {error !== null && (
        <div className="pstate bad" role="alert">
          <b>无法读取角色关系</b>
          {error}
        </div>
      )}
      {data !== null && graph.nodes.length === 0 && (
        <div className="pending">
          <b>还没有人物关系</b>
          <span>人物关系在角色库中维护，添加后会显示在这里。</span>
        </div>
      )}
      {graph.nodes.length > 0 && (
        <div className="stage">
          <svg
            viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`}
            role="img"
            aria-label="角色关系图"
            id="gsvg"
          >
            {hulls &&
              (data?.factions ?? []).map((faction, index) => {
                const members = faction.links
                  .map((link) =>
                    link.characterId === null ? undefined : nodeById.get(link.characterId),
                  )
                  .filter((node): node is GraphNode => node !== undefined);
                if (members.length === 0) return null;
                const xs = members.map((node) => node.x);
                const ys = members.map((node) => node.y);
                const x0 = Math.min(...xs) - 70;
                const y0 = Math.min(...ys) - 70;
                return (
                  <g key={faction.id} data-faction={faction.title}>
                    <rect
                      x={x0}
                      y={y0}
                      width={Math.max(...xs) + 70 - x0}
                      height={Math.max(...ys) + 84 - y0}
                      rx={60}
                      fill={index % 2 ? 'var(--danger)' : 'var(--fg)'}
                      fillOpacity={0.045}
                      stroke={index % 2 ? 'var(--danger)' : 'var(--meta)'}
                      strokeDasharray="6 6"
                      strokeWidth={1.5}
                    />
                    <text
                      className="gtext"
                      x={x0 + 20}
                      y={y0 + 22}
                      style={{ fill: 'var(--muted)' }}
                    >
                      {faction.title}
                    </text>
                  </g>
                );
              })}
            {graph.edges
              .filter((edge) => !hidden.has(edge.tone))
              .map((edge) => {
                const from = nodeById.get(edge.from);
                const to = nodeById.get(edge.to);
                if (!from || !to) return null;
                const { d, mx, my } = curve(from, to, edge.lane, edge.lanes);
                const color = TONES.find((tone) => tone.id === edge.tone)?.color ?? 'var(--meta)';
                const dim =
                  query.trim() !== '' &&
                  !matches(query, edge.label) &&
                  !(nodeMatches(from) && nodeMatches(to));
                return (
                  <g key={edge.id} className={`gl${dim ? ' dim' : ''}`} data-edge={edge.label}>
                    {edge.tone === 'NEUTRAL' && (
                      <path
                        d={d}
                        fill="none"
                        stroke="var(--meta)"
                        strokeWidth={5}
                        strokeLinecap="round"
                      />
                    )}
                    <path
                      d={d}
                      fill="none"
                      stroke={color}
                      strokeWidth={edge.tone === 'NEUTRAL' ? 2.6 : 3}
                      strokeLinecap="round"
                    />
                    <rect
                      x={mx - 26}
                      y={my - 11}
                      width={52}
                      height={22}
                      rx={11}
                      fill="var(--card)"
                      stroke="var(--border)"
                    />
                    <text
                      className="gtext"
                      x={mx}
                      y={my + 4}
                      textAnchor="middle"
                      style={{ fontSize: 11.5 }}
                    >
                      {edge.label}
                    </text>
                  </g>
                );
              })}
            {graph.nodes.map((node) => (
              <g
                key={node.id}
                className={`gn${query.trim() !== '' && !nodeMatches(node) ? ' dim' : ''}`}
                data-node={node.name}
                transform={`translate(${node.x} ${node.y})`}
              >
                <circle r={30} fill="var(--card)" stroke="var(--fg)" strokeWidth={2} />
                <circle r={24} fill="var(--fill-3)" />
                <text
                  y={6}
                  textAnchor="middle"
                  className="gtext"
                  style={{ fontSize: 17, fontWeight: 600 }}
                >
                  {[...node.name][0]}
                </text>
                <rect x={-44} y={38} width={88} height={22} rx={11} fill="var(--fg)" />
                <text
                  y={53}
                  textAnchor="middle"
                  className="gtext"
                  style={{ fill: 'var(--bg)', fontSize: 11.5 }}
                >
                  {node.name}
                </text>
              </g>
            ))}
          </svg>
        </div>
      )}
      <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
        人物关系在角色库中维护；阵营轮廓来自写作台世界观里的阵营成员。
      </p>
    </div>
  );
}
