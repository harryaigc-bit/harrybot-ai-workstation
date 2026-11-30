import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { Icon } from '../../shell/Icon';
import type { Graph, GraphEdge } from './graph-layout';
import { computeFactionHulls } from './graph-layout';
import {
  DEFAULT_VIEW,
  MAX_ZOOM,
  MIN_ZOOM,
  centerViewOnNode,
  clampPitch,
  edgeCurve,
  nodeRadiusForDegree,
  projectGraph,
  screenDeltaToWorldDelta,
  zoomGraph,
  type GraphMode,
  type GraphView,
} from './graph-projection';
import { exportGraphSvg } from './graph-export';

export const RELATION_TONES: Readonly<Record<GraphEdge['tone'], { label: string; color: string }>> =
  {
    POSITIVE: { label: '正向', color: 'var(--rg-positive)' },
    NEGATIVE: { label: '对立', color: 'var(--rg-negative)' },
    NEUTRAL: { label: '中性', color: 'var(--rg-neutral)' },
  };

export interface GraphFaction {
  readonly id: string;
  readonly name: string;
  readonly color: string;
}

interface Props {
  readonly graph: Graph;
  readonly mode: GraphMode;
  readonly edges: readonly GraphEdge[];
  readonly factionsByNode: ReadonlyMap<string, readonly GraphFaction[]>;
  readonly avatarsByNode?: ReadonlyMap<string, string>;
  readonly focusedNodes: ReadonlySet<string> | null;
  readonly focusedEdges: ReadonlySet<string> | null;
  readonly selectedId: string | null;
  readonly selectedEdgeId?: string | null;
  readonly showFactions?: boolean;
  readonly hasCustomLayout?: boolean;
  readonly centerRequest?: { readonly id: string; readonly nonce: number } | null;
  readonly exportFilename?: string;
  readonly onSelect: (id: string | null) => void;
  readonly onSelectEdge?: (id: string | null) => void;
  readonly onNodeDrag?: (id: string, x: number, y: number) => void;
  readonly onResetLayout?: () => void;
}

interface Drag {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly view: GraphView;
  readonly rotate: boolean;
  moved: boolean;
}

interface NodeDrag {
  readonly pointerId: number;
  readonly nodeId: string;
  readonly startX: number;
  readonly startY: number;
  readonly originX: number;
  readonly originY: number;
  moved: boolean;
}

interface LabelBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function reserveLabel(boxes: LabelBox[], box: LabelBox): boolean {
  if (
    boxes.some(
      (other) =>
        Math.abs(other.x - box.x) < (other.width + box.width) / 2 &&
        Math.abs(other.y - box.y) < (other.height + box.height) / 2,
    )
  ) {
    return false;
  }
  boxes.push(box);
  return true;
}

function label(text: string, limit: number): { text: string; width: number } {
  const letters = Array.from(text);
  const shown = letters.length > limit ? [...letters.slice(0, limit - 1), '…'] : letters;
  const width = shown.reduce((sum, char) => sum + ((char.codePointAt(0) ?? 0) < 128 ? 7 : 13), 16);
  return { text: shown.join(''), width };
}

export function GraphCanvas({
  graph,
  mode,
  edges,
  factionsByNode,
  avatarsByNode,
  focusedNodes,
  focusedEdges,
  selectedId,
  selectedEdgeId = null,
  showFactions = true,
  hasCustomLayout = false,
  centerRequest = null,
  exportFilename = '角色关系图.svg',
  onSelect,
  onSelectEdge,
  onNodeDrag,
  onResetLayout,
}: Props): React.ReactElement {
  const [view, setView] = useState(DEFAULT_VIEW);
  const [viewport, setViewport] = useState({ width: 850, height: 500 });
  const [dragging, setDragging] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const nodeDrag = useRef<NodeDrag | null>(null);
  const skipClick = useRef(false);
  const id = useId();
  const spatial = mode === '3D';

  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const resize = (): void => {
      const { width, height } = element.getBoundingClientRect();
      if (width && height) setViewport({ width, height });
    };
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 500 : 1);
      setView((current) =>
        zoomGraph(
          current,
          Math.exp(-Math.max(-140, Math.min(140, delta)) * 0.002),
          event.clientX - rect.left - rect.width / 2,
          event.clientY - rect.top - rect.height / 2,
        ),
      );
    };
    resize();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    observer?.observe(element);
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      observer?.disconnect();
      element.removeEventListener('wheel', onWheel);
    };
  }, []);

  useEffect(() => {
    if (!centerRequest) return;
    setView((current) => centerViewOnNode(centerRequest.id, graph.nodes, viewport, current, mode));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pan only when centerRequest changes
  }, [centerRequest?.id, centerRequest?.nonce]);

  const rawById = new Map(graph.nodes.map((node) => [node.id, node]));

  const startDrag = (event: PointerEvent<SVGSVGElement>): void => {
    if (!event.isPrimary || event.button !== 0 || nodeDrag.current) return;
    skipClick.current = false;
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      view,
      rotate: spatial && !event.shiftKey,
      moved: false,
    };
  };

  const startNodeDrag = (event: PointerEvent<SVGGElement>, nodeId: string): void => {
    if (spatial || !onNodeDrag || !event.isPrimary || event.button !== 0) return;
    const raw = rawById.get(nodeId);
    if (!raw) return;
    event.stopPropagation();
    skipClick.current = false;
    nodeDrag.current = {
      pointerId: event.pointerId,
      nodeId,
      startX: event.clientX,
      startY: event.clientY,
      originX: raw.x,
      originY: raw.y,
      moved: false,
    };
  };

  const moveDrag = (event: PointerEvent<SVGSVGElement>): void => {
    const activeNodeDrag = nodeDrag.current;
    if (activeNodeDrag && activeNodeDrag.pointerId === event.pointerId) {
      const dx = event.clientX - activeNodeDrag.startX;
      const dy = event.clientY - activeNodeDrag.startY;
      if (!activeNodeDrag.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        activeNodeDrag.moved = true;
        skipClick.current = true;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        setDragging(true);
      }
      const world = screenDeltaToWorldDelta(dx, dy, graph.nodes, viewport, view);
      onNodeDrag?.(
        activeNodeDrag.nodeId,
        activeNodeDrag.originX + world.dx,
        activeNodeDrag.originY + world.dy,
      );
      return;
    }
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      start.moved = true;
      skipClick.current = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setDragging(true);
    }
    setView(
      start.rotate
        ? {
            ...start.view,
            yaw: start.view.yaw + dx * 0.012,
            pitch: clampPitch(start.view.pitch + dy * 0.012),
          }
        : { ...start.view, x: start.view.x + dx, y: start.view.y + dy },
    );
  };

  const endDrag = (event: PointerEvent<SVGSVGElement>): void => {
    if (nodeDrag.current?.pointerId === event.pointerId) {
      nodeDrag.current = null;
      setDragging(false);
      return;
    }
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
  };

  const nudgeZoom = (factor: number): void =>
    setView((current) => zoomGraph(current, factor, 0, 0));

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>): void => {
    switch (event.key) {
      case '+':
      case '=':
        nudgeZoom(1.25);
        break;
      case '-':
        nudgeZoom(0.8);
        break;
      case '0':
        setView(DEFAULT_VIEW);
        break;
      case 'Escape':
        onSelectEdge?.(null);
        onSelect(null);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const nodes = projectGraph(graph.nodes, viewport, view, mode);
  const byId = new Map(nodes.map((node) => [node.id, node]));

  // Derive hover focus only when neither node/edge selection nor text search is active.
  let effectiveFocusedNodes = focusedNodes;
  let effectiveFocusedEdges = focusedEdges;
  if (effectiveFocusedNodes === null && effectiveFocusedEdges === null) {
    if (hoveredEdgeId) {
      const hoveredEdge = edges.find((e) => e.id === hoveredEdgeId);
      if (hoveredEdge) {
        effectiveFocusedNodes = new Set([hoveredEdge.from, hoveredEdge.to]);
        effectiveFocusedEdges = new Set([hoveredEdge.id]);
      }
    } else if (hoveredNodeId) {
      const neighborSet = new Set<string>([hoveredNodeId]);
      const edgeSet = new Set<string>();
      for (const e of edges) {
        if (e.from === hoveredNodeId || e.to === hoveredNodeId) {
          neighborSet.add(e.from);
          neighborSet.add(e.to);
          edgeSet.add(e.id);
        }
      }
      effectiveFocusedNodes = neighborSet;
      effectiveFocusedEdges = edgeSet;
    }
  }

  const inFocus = (nodeId: string): boolean =>
    !effectiveFocusedNodes || effectiveFocusedNodes.has(nodeId);

  const labels = nodes.map((node) => ({
    node,
    ...label(node.name, 12),
    priority: node.id === selectedId ? 2 : inFocus(node.id) ? 1 : 0,
  }));
  labels.sort((a, b) => b.priority - a.priority || b.node.depth - a.node.depth);
  const boxes: LabelBox[] = nodes.map(({ x, y, scale, degree }) => {
    const r = nodeRadiusForDegree(degree) * scale * 2;
    return { x, y, width: r, height: r };
  });
  const nameLabels = new Map<string, { text: string; x: number; y: number }>();
  for (const { node, text, width } of labels) {
    const radius = nodeRadiusForDegree(node.degree);
    const vertical = (radius + 2) * node.scale + 13;
    const horizontal = (radius + 2) * node.scale + width / 2;
    const offsets = [
      [0, vertical],
      [0, -vertical],
      [horizontal, 0],
      [-horizontal, 0],
    ] as const;
    for (const [x, y] of offsets) {
      if (!reserveLabel(boxes, { x: node.x + x, y: node.y + y, width, height: 22 })) continue;
      nameLabels.set(node.id, { text, x, y });
      break;
    }
  }

  const drawing = edges.flatMap((edge) => {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    const fromR = from ? nodeRadiusForDegree(from.degree) + 1 : 21;
    const toR = to ? nodeRadiusForDegree(to.degree) + 5 : 25;
    const curve =
      from && to ? edgeCurve(from, to, edge, { fromRadius: fromR, toRadius: toR }) : null;
    if (!curve) return [];
    const dim = effectiveFocusedEdges !== null && !effectiveFocusedEdges.has(edge.id);
    return [{ edge, curve, dim }];
  });

  const edgeLabels = new Map<string, { text: string; x: number; y: number; width: number }>();
  for (const { edge, curve, dim } of drawing) {
    if (dim) continue;
    const { text, width } = label(edge.label, 12);
    const offsets = [
      [0, 0],
      [0, 14],
      [0, -14],
      [16, 0],
      [-16, 0],
    ] as const;
    for (const [dx, dy] of offsets) {
      const x = curve.x + dx;
      const y = curve.y + dy;
      if (!reserveLabel(boxes, { x, y, width, height: 20 })) continue;
      edgeLabels.set(edge.id, { text, x, y, width });
      break;
    }
  }

  const factionHulls = showFactions && !spatial ? computeFactionHulls(nodes, factionsByNode) : [];

  return (
    <div className="rg-stage">
      {exportError && (
        <span className="rg-gestures" role="alert">
          无法导出关系图，请重试。
        </span>
      )}
      <svg
        ref={svg}
        className={dragging ? 'rg-dragging' : undefined}
        viewBox={`0 0 ${viewport.width} ${viewport.height}`}
        role="group"
        aria-label={`${mode} 角色关系图`}
        tabIndex={0}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onPointerLeave={(event) => {
          if (!drag.current?.moved && !nodeDrag.current?.moved) endDrag(event);
        }}
        onKeyDown={onKeyDown}
        onClick={() => {
          if (!skipClick.current) {
            onSelectEdge?.(null);
            onSelect(null);
          }
        }}
      >
        <defs>
          {Object.entries(RELATION_TONES).map(([tone, { color }]) => (
            <marker
              key={tone}
              id={`${id}-${tone}`}
              viewBox="0 0 9 8"
              refX={8}
              refY={4}
              markerWidth={9}
              markerHeight={8}
              markerUnits="userSpaceOnUse"
              orient="auto"
            >
              <path d="M 0 0 L 9 4 L 0 8 Z" fill={color} />
            </marker>
          ))}
          {spatial && (
            <radialGradient id={`${id}-sphere`} cx="34%" cy="28%" r="75%">
              <stop offset="0%" stopColor="var(--rg-sphere-light)" />
              <stop offset="100%" stopColor="var(--rg-sphere-dark)" />
            </radialGradient>
          )}
          {nodes.map((node) => {
            if (!avatarsByNode?.has(node.id)) return null;
            const r = Math.max(12, nodeRadiusForDegree(node.degree) - 1.5);
            return (
              <clipPath key={`clip-${node.id}`} id={`${id}-clip-${node.id}`}>
                <circle r={r} cx={0} cy={0} />
              </clipPath>
            );
          })}
        </defs>

        {factionHulls.length > 0 && (
          <g className="rg-hulls" aria-hidden="true">
            {factionHulls.map((hull) => (
              <g key={hull.id}>
                <path
                  className="rg-faction-hull"
                  d={hull.path}
                  fill={hull.color}
                  stroke={hull.color}
                />
                <text
                  className="rg-faction-hull-label"
                  x={hull.labelX}
                  y={hull.labelY}
                  fill={hull.color}
                  textAnchor="middle"
                >
                  {hull.name}
                </text>
              </g>
            ))}
          </g>
        )}

        {drawing.map(({ edge, curve, dim }) => {
          const badge = edgeLabels.get(edge.id);
          const isSelectedEdge = selectedEdgeId === edge.id;
          const isHoveredEdge = hoveredEdgeId === edge.id;
          const toneColor = RELATION_TONES[edge.tone].color;
          return (
            <g
              key={edge.id}
              className={`rg-edge-group${dim ? ' dim' : ''}${isSelectedEdge ? ' is-selected' : ''}`}
              data-edge={edge.label}
              data-edge-id={edge.id}
              onMouseEnter={() => setHoveredEdgeId(edge.id)}
              onMouseLeave={() => setHoveredEdgeId((cur) => (cur === edge.id ? null : cur))}
              onClick={(event) => {
                event.stopPropagation();
                if (!skipClick.current) {
                  onSelectEdge?.(isSelectedEdge ? null : edge.id);
                }
              }}
            >
              <title>
                {byId.get(edge.from)?.name} → {byId.get(edge.to)?.name} · {edge.label}
              </title>
              <path
                className="rg-edge-hit"
                d={curve.path}
                fill="none"
                stroke="transparent"
                strokeWidth={14}
              />
              <path
                className="rg-edge-path"
                d={curve.path}
                fill="none"
                stroke={toneColor}
                strokeWidth={isSelectedEdge ? 3.2 : isHoveredEdge ? 2.6 : dim ? 1.4 : 1.9}
                strokeDasharray={edge.tone === 'NEUTRAL' ? '4 4' : undefined}
                markerEnd={`url(#${id}-${edge.tone})`}
              />
              {badge && (
                <g className="rg-edge-pill-group">
                  <rect
                    className={`rg-edge-pill${isSelectedEdge ? ' is-selected' : ''}`}
                    x={badge.x - badge.width / 2}
                    y={badge.y - 10}
                    width={badge.width}
                    height={20}
                    rx={10}
                    stroke={isSelectedEdge ? toneColor : undefined}
                  />
                  <text
                    className="rg-edge-label"
                    x={badge.x}
                    y={badge.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                  >
                    {badge.text}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {(spatial ? [...nodes].sort((a, b) => a.depth - b.depth) : nodes).map((node) => {
          const selected = selectedId === node.id;
          const abbreviation = Array.from(node.name)[0] ?? '?';
          const name = nameLabels.get(node.id);
          const radius = nodeRadiusForDegree(node.degree);
          const avatarUrl = avatarsByNode?.get(node.id);
          return (
            <g
              key={node.id}
              className={`rg-node${selected ? ' is-selected' : ''}${node.isolated ? ' is-isolated' : ''}${inFocus(node.id) ? '' : ' dim'}`}
              data-node={node.name}
              transform={`translate(${node.x} ${node.y})`}
              role="button"
              tabIndex={0}
              aria-label={node.name}
              aria-pressed={selected}
              onPointerDown={(event) => startNodeDrag(event, node.id)}
              onMouseEnter={() => setHoveredNodeId(node.id)}
              onMouseLeave={() => setHoveredNodeId((cur) => (cur === node.id ? null : cur))}
              onClick={(event) => {
                event.stopPropagation();
                if (!skipClick.current) onSelect(selected ? null : node.id);
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                onSelect(selected ? null : node.id);
              }}
            >
              <title>
                {node.name}
                {node.roleLabel ? `（${node.roleLabel}）` : ''} · {node.degree} 位关联人物
              </title>
              <g transform={`scale(${node.scale})`}>
                {factionsByNode.get(node.id)?.map((faction, index) => (
                  <circle
                    key={faction.id}
                    data-faction={faction.name}
                    r={radius + 4 + index * 4}
                    fill="none"
                    stroke={faction.color}
                    strokeDasharray="4 3"
                    strokeWidth={1.6}
                  />
                ))}
                <circle
                  className="rg-node-disc"
                  r={radius}
                  fill={spatial ? `url(#${id}-sphere)` : 'var(--rg-node)'}
                />
                <text className="rg-initial" textAnchor="middle" dominantBaseline="central">
                  {abbreviation}
                </text>
                {avatarUrl && (
                  <image
                    href={avatarUrl}
                    x={-(radius - 1.5)}
                    y={-(radius - 1.5)}
                    width={(radius - 1.5) * 2}
                    height={(radius - 1.5) * 2}
                    preserveAspectRatio="xMidYMin slice"
                    clipPath={`url(#${id}-clip-${node.id})`}
                  />
                )}
              </g>
              {name && (
                <text
                  className="rg-node-label"
                  x={name.x}
                  y={name.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {name.text}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <span className="rg-gestures">
        {spatial
          ? '拖动旋转 · Shift + 拖动平移 · 滚轮缩放'
          : onNodeDrag
            ? '拖拽节点调位 · 拖动画布平移 · 滚轮缩放'
            : '拖动平移 · 滚轮缩放'}
      </span>
      <div className="rg-view-tools" role="group" aria-label="图谱视角">
        <span className="rg-zoom-pct" aria-label="当前缩放比例">
          {Math.round(view.zoom * 100)}%
        </span>
        <button
          type="button"
          aria-label="缩小"
          title="缩小"
          disabled={view.zoom <= MIN_ZOOM}
          onClick={() => nudgeZoom(0.8)}
        >
          <Icon name="minus" size={15} />
        </button>
        <button
          type="button"
          aria-label="放大"
          title="放大"
          disabled={view.zoom >= MAX_ZOOM}
          onClick={() => nudgeZoom(1.25)}
        >
          <Icon name="plus" size={15} />
        </button>
        <button type="button" className="rg-fit" onClick={() => setView(DEFAULT_VIEW)}>
          适合画布
        </button>
        {!spatial && hasCustomLayout && onResetLayout && (
          <button
            type="button"
            className="rg-fit"
            aria-label="重置布局"
            title="清除手动拖拽位置"
            onClick={onResetLayout}
          >
            重置布局
          </button>
        )}
        <button
          type="button"
          aria-label="导出 SVG"
          title="导出为 SVG 矢量图"
          onClick={() => {
            if (!svg.current) return;
            setExportError(false);
            void exportGraphSvg(svg.current, exportFilename).catch(() => setExportError(true));
          }}
        >
          <Icon name="download" size={14} />
        </button>
      </div>
    </div>
  );
}
