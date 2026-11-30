import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent as ReactMouseEvent, MutableRefObject, PointerEvent, ReactNode } from 'react';
import { Icon } from '../../shell/Icon';
import {
  buildVisualEdges,
  computeFactionHulls,
  type Graph,
  type GraphEdge,
  type GraphNode,
  type VisualEdge,
} from './graph-layout';
import {
  DEFAULT_VIEW,
  MAX_ZOOM,
  MIN_ZOOM,
  centerViewOnNode,
  clampPitch,
  nodeRadiusForDegree,
  projectGraph,
  screenDeltaToWorldDelta,
  visualEdgeCurve,
  zoomGraph,
  type GraphMode,
  type GraphView,
  type ProjectedNode,
} from './graph-projection';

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

export type GraphContextTarget =
  | { readonly kind: 'node'; readonly nodeId: string }
  | {
      readonly kind: 'edge';
      readonly edgeId: string;
      readonly primaryEdgeId: string;
      readonly reciprocalEdgeId?: string;
    }
  | { readonly kind: 'canvas' };

interface Props {
  readonly graph: Graph;
  readonly mode: GraphMode;
  readonly edges: readonly GraphEdge[];
  readonly visualEdges?: readonly VisualEdge[];
  readonly factionsByNode: ReadonlyMap<string, readonly GraphFaction[]>;
  readonly avatarsByNode?: ReadonlyMap<string, string>;
  readonly nodeRadii?: ReadonlyMap<string, number>;
  readonly focusedNodes: ReadonlySet<string> | null;
  readonly focusedEdges: ReadonlySet<string> | null;
  readonly selectedId: string | null;
  readonly selectedEdgeId?: string | null;
  readonly recentEdgeId?: string | null;
  readonly showFactions?: boolean;
  readonly readOnly?: boolean;
  readonly fullscreen?: boolean;
  readonly centerRequest?: { readonly id: string; readonly nonce: number } | null;
  readonly fitRequestNonce?: number;
  readonly svgRefOut?: MutableRefObject<SVGSVGElement | null>;
  readonly breadcrumb?: ReactNode;
  readonly onViewportAspect?: (aspect: number) => void;
  readonly onSelect: (id: string | null) => void;
  readonly onSelectEdge?: (id: string | null) => void;
  readonly onNodeDrag?: (id: string, x: number, y: number) => void;
  readonly onConnectNodes?: (fromId: string, toId: string) => void;
  readonly onToggleFullscreen?: () => void;
  readonly onContextMenuTarget?: (
    target: GraphContextTarget,
    clientX: number,
    clientY: number,
  ) => void;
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

interface ConnectDrag {
  readonly pointerId: number;
  readonly fromId: string;
  readonly curX: number;
  readonly curY: number;
  readonly targetId: string | null;
}

interface LabelBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function boxOverlapArea(a: LabelBox, b: LabelBox): number {
  const ox = Math.max(0, (a.width + b.width) / 2 - Math.abs(a.x - b.x));
  const oy = Math.max(0, (a.height + b.height) / 2 - Math.abs(a.y - b.y));
  return ox * oy;
}

function reserveLabel(boxes: LabelBox[], box: LabelBox): boolean {
  if (boxes.some((other) => boxOverlapArea(other, box) > 0)) {
    return false;
  }
  boxes.push(box);
  return true;
}

function measureLabel(text: string, limit: number): { text: string; width: number } {
  const letters = Array.from(text);
  const shown = letters.length > limit ? [...letters.slice(0, limit - 1), '…'] : letters;
  const width = shown.reduce((sum, char) => sum + ((char.codePointAt(0) ?? 0) < 128 ? 6.5 : 11.2), 12);
  return { text: shown.join(''), width };
}

function formatVisualEdgeLabel(ve: VisualEdge): string {
  if (!ve.reciprocal) return ve.primary.label;
  if (ve.primary.label === ve.reciprocal.label) return `${ve.primary.label} ⇄`;
  const a = Array.from(ve.primary.label);
  const b = Array.from(ve.reciprocal.label);
  const ta = a.length > 4 ? `${a.slice(0, 3).join('')}…` : ve.primary.label;
  const tb = b.length > 4 ? `${b.slice(0, 3).join('')}…` : ve.reciprocal.label;
  return `${ta} ⇄ ${tb}`;
}

function arcSlicePath(r: number, startDeg: number, endDeg: number): string {
  const toRad = (deg: number): number => ((deg - 90) * Math.PI) / 180;
  const x1 = r * Math.cos(toRad(startDeg));
  const y1 = r * Math.sin(toRad(startDeg));
  const x2 = r * Math.cos(toRad(endDeg));
  const y2 = r * Math.sin(toRad(endDeg));
  const large = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  } catch {
    return true;
  }
}

export function GraphCanvas({
  graph,
  mode,
  edges,
  visualEdges: providedVisualEdges,
  factionsByNode,
  avatarsByNode,
  nodeRadii,
  focusedNodes,
  focusedEdges,
  selectedId,
  selectedEdgeId = null,
  recentEdgeId = null,
  showFactions = true,
  readOnly = false,
  fullscreen = false,
  centerRequest = null,
  fitRequestNonce = 0,
  svgRefOut,
  breadcrumb,
  onViewportAspect,
  onSelect,
  onSelectEdge,
  onNodeDrag,
  onConnectNodes,
  onToggleFullscreen,
  onContextMenuTarget,
}: Props): React.ReactElement {
  const [view, setView] = useState(DEFAULT_VIEW);
  const [viewport, setViewport] = useState({ width: 960, height: 540 });
  const [dragging, setDragging] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredVisualEdgeId, setHoveredVisualEdgeId] = useState<string | null>(null);
  const [connectDrag, setConnectDrag] = useState<ConnectDrag | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [tweenCoords, setTweenCoords] = useState<ReadonlyMap<string, { x: number; y: number }> | null>(
    null,
  );

  const svg = useRef<SVGSVGElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const nodeDrag = useRef<NodeDrag | null>(null);
  const skipClick = useRef(false);
  const lastCoordsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const aspectReportedRef = useRef<number>(0);
  const id = useId();
  const spatial = mode === '3D';

  const setSvgRef = (el: SVGSVGElement | null): void => {
    svg.current = el;
    if (svgRefOut) svgRefOut.current = el;
  };

  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const resize = (): void => {
      const { width, height } = element.getBoundingClientRect();
      if (width > 10 && height > 10) {
        setViewport({ width, height });
        const aspect = width / height;
        if (Math.abs(aspect - aspectReportedRef.current) > 0.06) {
          aspectReportedRef.current = aspect;
          onViewportAspect?.(aspect);
        }
      }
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
  }, [onViewportAspect]);

  // Smooth 300ms tween when layout positions change outside direct node dragging.
  const layoutSignature = useMemo(
    () => graph.nodes.map((n) => `${n.id}:${Math.round(n.x)},${Math.round(n.y)}`).join('|'),
    [graph.nodes],
  );

  useEffect(() => {
    const prev = lastCoordsRef.current;
    const nextTarget = new Map(graph.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
    if (
      prev.size === 0 ||
      nodeDrag.current ||
      spatial ||
      prefersReducedMotion() ||
      typeof requestAnimationFrame === 'undefined'
    ) {
      lastCoordsRef.current = nextTarget;
      setTweenCoords(null);
      return;
    }

    let movedCount = 0;
    for (const n of graph.nodes) {
      const p = prev.get(n.id);
      if (p && Math.hypot(p.x - n.x, p.y - n.y) > 2) movedCount += 1;
    }
    if (movedCount === 0) {
      lastCoordsRef.current = nextTarget;
      setTweenCoords(null);
      return;
    }

    const startTime = performance.now();
    const duration = 300;
    let raf = 0;

    const tick = (now: number): void => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const interpolated = new Map<string, { x: number; y: number }>();
      for (const n of graph.nodes) {
        const p = prev.get(n.id) ?? { x: n.x, y: n.y };
        interpolated.set(n.id, {
          x: p.x + (n.x - p.x) * eased,
          y: p.y + (n.y - p.y) * eased,
        });
      }
      lastCoordsRef.current = interpolated;
      if (t < 1) {
        setTweenCoords(interpolated);
        raf = requestAnimationFrame(tick);
      } else {
        lastCoordsRef.current = nextTarget;
        setTweenCoords(null);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- animate on layout coordinate changes
  }, [layoutSignature, spatial]);

  const effectiveGraphNodes: readonly GraphNode[] = useMemo(() => {
    if (!tweenCoords) return graph.nodes;
    return graph.nodes.map((n) => {
      const c = tweenCoords.get(n.id);
      return c ? { ...n, x: c.x, y: c.y } : n;
    });
  }, [graph.nodes, tweenCoords]);

  // Smooth camera transition for focus/center/fit requests.
  const animateViewTo = (target: GraphView, duration = 320): (() => void) | void => {
    if (prefersReducedMotion() || typeof requestAnimationFrame === 'undefined') {
      setView(target);
      return undefined;
    }
    let raf = 0;
    const startTime = performance.now();
    let origin: GraphView | null = null;
    setView((cur) => {
      origin = cur;
      return cur;
    });
    const tick = (now: number): void => {
      const base = origin ?? DEFAULT_VIEW;
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setView({
        x: base.x + (target.x - base.x) * eased,
        y: base.y + (target.y - base.y) * eased,
        zoom: base.zoom + (target.zoom - base.zoom) * eased,
        yaw: base.yaw + (target.yaw - base.yaw) * eased,
        pitch: base.pitch + (target.pitch - base.pitch) * eased,
      });
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  };

  useEffect(() => {
    if (!centerRequest) return;
    const next = centerViewOnNode(centerRequest.id, graph.nodes, viewport, view, mode);
    return animateViewTo(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pan only when centerRequest changes
  }, [centerRequest?.id, centerRequest?.nonce]);

  useEffect(() => {
    if (!fitRequestNonce) return;
    return animateViewTo(DEFAULT_VIEW);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset view on explicit fit trigger
  }, [fitRequestNonce]);

  // Brief 1.5s gentle auto-orbit when entering 3D perspective mode, then settle.
  useEffect(() => {
    if (!spatial || prefersReducedMotion() || typeof requestAnimationFrame === 'undefined') return;
    let raf = 0;
    let cancelled = false;
    const startTime = performance.now();
    const duration = 1500;
    const baseYaw = DEFAULT_VIEW.yaw - 0.45;
    const step = (now: number): void => {
      if (cancelled || drag.current) return;
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 2);
      setView((cur) => ({ ...cur, yaw: baseYaw + 0.45 * eased }));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [spatial]);

  const rawById = new Map(graph.nodes.map((node) => [node.id, node]));
  const radiusOf = (node: GraphNode): number =>
    nodeRadii?.get(node.id) ?? nodeRadiusForDegree(node.degree);

  const nodes = projectGraph(effectiveGraphNodes, viewport, view, mode);
  const byId = new Map(nodes.map((node) => [node.id, node]));

  const clientToSvgCoords = (clientX: number, clientY: number): { x: number; y: number } => {
    const el = svg.current;
    if (!el) return { x: clientX, y: clientY };
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: ((clientX - rect.left) * viewport.width) / rect.width,
      y: ((clientY - rect.top) * viewport.height) / rect.height,
    };
  };

  const startDrag = (event: PointerEvent<SVGSVGElement>): void => {
    if (!event.isPrimary || event.button !== 0 || nodeDrag.current || connectDrag) return;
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
    if (spatial || !onNodeDrag || !event.isPrimary || event.button !== 0 || connectDrag) return;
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

  const startConnectDrag = (event: PointerEvent<SVGGElement>, fromId: string): void => {
    if (spatial || readOnly || !onConnectNodes || !event.isPrimary || event.button !== 0) return;
    event.stopPropagation();
    skipClick.current = true;
    const pt = clientToSvgCoords(event.clientX, event.clientY);
    svg.current?.setPointerCapture?.(event.pointerId);
    setConnectDrag({
      pointerId: event.pointerId,
      fromId,
      curX: pt.x,
      curY: pt.y,
      targetId: null,
    });
  };

  const moveDrag = (event: PointerEvent<SVGSVGElement>): void => {
    if (connectDrag && connectDrag.pointerId === event.pointerId) {
      const pt = clientToSvgCoords(event.clientX, event.clientY);
      let hitTarget: string | null = null;
      let bestDist = Infinity;
      for (const n of nodes) {
        if (n.id === connectDrag.fromId) continue;
        const limit = radiusOf(n) * n.scale + 16;
        const d = Math.hypot(pt.x - n.x, pt.y - n.y);
        if (d <= limit && d < bestDist) {
          bestDist = d;
          hitTarget = n.id;
        }
      }
      setConnectDrag({
        ...connectDrag,
        curX: pt.x,
        curY: pt.y,
        targetId: hitTarget,
      });
      return;
    }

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
    if (connectDrag && connectDrag.pointerId === event.pointerId) {
      const { fromId, targetId } = connectDrag;
      setConnectDrag(null);
      if (targetId && targetId !== fromId) {
        onConnectNodes?.(fromId, targetId);
      }
      return;
    }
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

  const resolvedVisualEdges = useMemo(
    () => providedVisualEdges ?? buildVisualEdges(edges),
    [providedVisualEdges, edges],
  );

  // Derive hover focus only when neither node/edge selection nor search/faction filter is active.
  let effectiveFocusedNodes = focusedNodes;
  let effectiveFocusedEdges = focusedEdges;
  if (effectiveFocusedNodes === null && effectiveFocusedEdges === null) {
    if (hoveredVisualEdgeId) {
      const hoveredVe = resolvedVisualEdges.find((v) => v.id === hoveredVisualEdgeId);
      if (hoveredVe) {
        effectiveFocusedNodes = new Set([hoveredVe.from, hoveredVe.to]);
        effectiveFocusedEdges = new Set(hoveredVe.edgeIds);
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

  const hullInputNodes = nodes.map((n) => ({
    id: n.id,
    x: n.x,
    y: n.y,
    scale: n.scale,
    radius: radiusOf(n),
  }));
  const factionHulls =
    showFactions && !spatial ? computeFactionHulls(hullInputNodes, factionsByNode) : [];

  // Build collision boxes starting with nodes, their bottom names, and external faction hull pills.
  const boxes: LabelBox[] = [];
  const nameLabels = new Map<string, { text: string; x: number; y: number }>();
  for (const node of nodes) {
    const r = radiusOf(node);
    const circleSpan = (r + 5) * node.scale * 2 + 4;
    boxes.push({ x: node.x, y: node.y, width: circleSpan, height: circleSpan });
    const measured = measureLabel(node.name, 6);
    const labelY = (r + 6) * node.scale + 11;
    nameLabels.set(node.id, { text: measured.text, x: 0, y: labelY });
    boxes.push({
      x: node.x,
      y: node.y + labelY,
      width: measured.width + 8,
      height: 20,
    });
  }
  for (const hull of factionHulls) {
    const pill = measureLabel(hull.shortName, 14);
    boxes.push({
      x: hull.labelX,
      y: hull.labelY,
      width: Math.max(56, pill.width + 8) + 6,
      height: 22,
    });
  }

  const drawing = resolvedVisualEdges.flatMap((ve) => {
    const from = byId.get(ve.from);
    const to = byId.get(ve.to);
    if (!from || !to) return [];
    const fromR = radiusOf(from) + 4;
    const toR = radiusOf(to) + 4;
    const curve = visualEdgeCurve(from, to, ve.lane, ve.lanes, {
      fromRadius: fromR,
      toRadius: toR,
    });
    if (!curve) return [];
    const dim =
      effectiveFocusedEdges !== null &&
      !ve.edgeIds.some((eid) => effectiveFocusedEdges.has(eid));
    const isSelected = selectedEdgeId !== null && ve.edgeIds.includes(selectedEdgeId);
    const isHovered = hoveredVisualEdgeId === ve.id;
    const touchesActiveNode =
      (selectedId !== null && (ve.from === selectedId || ve.to === selectedId)) ||
      (hoveredNodeId !== null && (ve.from === hoveredNodeId || ve.to === hoveredNodeId));
    const forceShow = isSelected || isHovered || (!dim && touchesActiveNode);
    return [{ ve, curve, dim, isSelected, isHovered, forceShow }];
  });

  // Two-pass hierarchical edge label allocation: forced labels first, then remaining labels, then dots.
  const nodeBoxCount = boxes.length;
  const pillBoxHeight = view.zoom >= 1.3 ? 15 : 17;
  const edgeBadges = new Map<
    string,
    {
      readonly kind: 'pill' | 'dot';
      readonly text: string;
      readonly x: number;
      readonly y: number;
      readonly width: number;
    }
  >();

  // Pass 1: Force-show all active/hovered/1-hop labels, avoiding node portraits & names first.
  for (const { ve, curve, forceShow } of drawing) {
    if (!forceShow) continue;
    const labelText = formatVisualEdgeLabel(ve);
    const { text, width } = measureLabel(labelText, ve.reciprocal ? 10 : 7);
    const anchors = [0.58, 0.42, 0.7, 0.3, 0.5, 0.78, 0.22] as const;
    const perpOffsets = [0, 14, -14, 24, -24, 36, -36] as const;
    let placed: { x: number; y: number } | null = null;
    let bestFallback: { x: number; y: number; penalty: number } | null = null;

    for (const pOff of perpOffsets) {
      for (const t of anchors) {
        const pt = curve.pointAt(t);
        const cx = pt.x + curve.nx * pOff;
        const cy = pt.y + curve.ny * pOff;
        const cand: LabelBox = { x: cx, y: cy, width: width + 4, height: pillBoxHeight };
        if (reserveLabel(boxes, cand)) {
          placed = { x: cx, y: cy };
          break;
        }
        let penalty = 0;
        for (let bIdx = 0; bIdx < boxes.length; bIdx += 1) {
          const area = boxOverlapArea(boxes[bIdx]!, cand);
          if (area > 0) penalty += area * (bIdx < nodeBoxCount ? 10 : 1);
        }
        if (!bestFallback || penalty < bestFallback.penalty) {
          bestFallback = { x: cx, y: cy, penalty };
        }
      }
      if (placed) break;
    }
    const finalPos = placed ?? bestFallback ?? { x: curve.x, y: curve.y };
    if (!placed) {
      boxes.push({ x: finalPos.x, y: finalPos.y, width: width + 4, height: pillBoxHeight });
    }
    edgeBadges.set(ve.id, { kind: 'pill', text, x: finalPos.x, y: finalPos.y, width });
  }

  // Pass 2: Place as many remaining non-dim edge pills as possible; fallback to hoverable dots.
  for (const { ve, curve, dim, forceShow } of drawing) {
    if (forceShow || dim) continue;
    const labelText = formatVisualEdgeLabel(ve);
    const { text, width } = measureLabel(labelText, ve.reciprocal ? 10 : 7);
    const anchors = [0.5, 0.38, 0.62, 0.28, 0.72] as const;
    const perpOffsets = [0, 14, -14, 26, -26, 38, -38] as const;
    let placed: { x: number; y: number } | null = null;
    for (const t of anchors) {
      const pt = curve.pointAt(t);
      for (const pOff of perpOffsets) {
        const cx = pt.x + curve.nx * pOff;
        const cy = pt.y + curve.ny * pOff;
        if (reserveLabel(boxes, { x: cx, y: cy, width: width + 2, height: pillBoxHeight })) {
          placed = { x: cx, y: cy };
          break;
        }
      }
      if (placed) break;
    }
    if (placed) {
      edgeBadges.set(ve.id, { kind: 'pill', text, x: placed.x, y: placed.y, width });
    } else {
      edgeBadges.set(ve.id, { kind: 'dot', text, x: curve.x, y: curve.y, width });
    }
  }

  const connectFromNode: ProjectedNode | undefined = connectDrag
    ? byId.get(connectDrag.fromId)
    : undefined;
  const connectToNode: ProjectedNode | undefined = connectDrag?.targetId
    ? byId.get(connectDrag.targetId)
    : undefined;

  return (
    <div
      className="rg-stage"
      onContextMenu={(event: ReactMouseEvent<HTMLDivElement>) => {
        if (!onContextMenuTarget) return;
        event.preventDefault();
        onContextMenuTarget({ kind: 'canvas' }, event.clientX, event.clientY);
      }}
    >
      {breadcrumb}

      <svg
        ref={setSvgRef}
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
          if (!drag.current?.moved && !nodeDrag.current?.moved && !connectDrag) endDrag(event);
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('text/hairuibo-character-id')) {
            event.preventDefault();
          }
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDropTargetId(null);
          }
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
            <g key={tone}>
              <marker
                id={`${id}-end-${tone}`}
                viewBox="0 0 8 8"
                refX={7}
                refY={4}
                markerWidth={8}
                markerHeight={8}
                markerUnits="userSpaceOnUse"
                orient="auto"
              >
                <path d="M 0 0 L 8 4 L 0 8 Z" fill={color} />
              </marker>
              <marker
                id={`${id}-start-${tone}`}
                viewBox="0 0 8 8"
                refX={7}
                refY={4}
                markerWidth={8}
                markerHeight={8}
                markerUnits="userSpaceOnUse"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 8 4 L 0 8 Z" fill={color} />
              </marker>
            </g>
          ))}
          {spatial && (
            <radialGradient id={`${id}-sphere`} cx="34%" cy="28%" r="75%">
              <stop offset="0%" stopColor="var(--rg-sphere-light)" />
              <stop offset="100%" stopColor="var(--rg-sphere-dark)" />
            </radialGradient>
          )}
          {nodes.map((node) => {
            if (!avatarsByNode?.has(node.id)) return null;
            const r = Math.max(12, radiusOf(node) - 1.5);
            return (
              <clipPath key={`clip-${node.id}`} id={`${id}-clip-${node.id}`}>
                <circle r={r} cx={0} cy={0} />
              </clipPath>
            );
          })}
        </defs>

        {factionHulls.length > 0 && (
          <g className="rg-hulls">
            {factionHulls.map((hull) => {
              const pill = measureLabel(hull.shortName, 14);
              const pillW = Math.max(56, pill.width + 8);
              return (
                <g key={hull.id}>
                  <path
                    className="rg-faction-hull"
                    d={hull.path}
                    fill={hull.color}
                    stroke={hull.color}
                  />
                  <g transform={`translate(${hull.labelX} ${hull.labelY})`}>
                    <title>
                      {hull.name}（{hull.memberCount} 人）
                    </title>
                    <rect
                      className="rg-faction-hull-pill"
                      x={-pillW / 2}
                      y={-10}
                      width={pillW}
                      height={20}
                      rx={10}
                      stroke={hull.color}
                    />
                    <text
                      className="rg-faction-hull-label"
                      x={0}
                      y={0}
                      fill={hull.color}
                      textAnchor="middle"
                      dominantBaseline="central"
                    >
                      {pill.text}
                    </text>
                  </g>
                </g>
              );
            })}
          </g>
        )}

        {drawing.map(({ ve, curve, dim, isSelected, isHovered }) => {
          const badge = edgeBadges.get(ve.id);
          const primaryTone = ve.primary.tone;
          const reverseTone = ve.reciprocal?.tone;
          const dominantTone =
            primaryTone === 'NEGATIVE' || reverseTone === 'NEGATIVE'
              ? 'NEGATIVE'
              : primaryTone === 'POSITIVE' || reverseTone === 'POSITIVE'
                ? 'POSITIVE'
                : 'NEUTRAL';
          const toneColor = RELATION_TONES[dominantTone].color;
          const isRecent = recentEdgeId !== null && ve.edgeIds.includes(recentEdgeId);
          const negAnchor = dominantTone === 'NEGATIVE' ? curve.pointAt(0.24) : null;
          const tooltipText = ve.reciprocal
            ? `${byId.get(ve.primary.from)?.name} → ${byId.get(ve.primary.to)?.name}：${ve.primary.label}\n${byId.get(ve.reciprocal.from)?.name} → ${byId.get(ve.reciprocal.to)?.name}：${ve.reciprocal.label}`
            : `${byId.get(ve.primary.from)?.name} → ${byId.get(ve.primary.to)?.name} · ${ve.primary.label}`;

          return (
            <g
              key={ve.id}
              className={`rg-edge-group${dim ? ' dim' : ''}${isSelected ? ' is-selected' : ''}${isRecent ? ' is-recent' : ''}`}
              data-edge={ve.primary.label}
              data-edge-reverse={ve.reciprocal?.label}
              data-edge-id={ve.primary.id}
              onMouseEnter={() => setHoveredVisualEdgeId(ve.id)}
              onMouseLeave={() => setHoveredVisualEdgeId((cur) => (cur === ve.id ? null : cur))}
              onContextMenu={(event) => {
                if (!onContextMenuTarget) return;
                event.preventDefault();
                event.stopPropagation();
                onContextMenuTarget(
                  {
                    kind: 'edge',
                    edgeId: ve.primary.id,
                    primaryEdgeId: ve.primary.id,
                    reciprocalEdgeId: ve.reciprocal?.id,
                  },
                  event.clientX,
                  event.clientY,
                );
              }}
              onClick={(event) => {
                event.stopPropagation();
                if (!skipClick.current) {
                  onSelectEdge?.(isSelected ? null : ve.primary.id);
                }
              }}
            >
              <title>{tooltipText}</title>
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
                strokeWidth={isSelected ? 3 : isHovered ? 2.6 : dim ? 1.3 : 1.7}
                strokeDasharray={dominantTone === 'NEUTRAL' ? '5 4' : undefined}
                markerEnd={`url(#${id}-end-${ve.primary.tone})`}
                markerStart={ve.reciprocal ? `url(#${id}-start-${ve.reciprocal.tone})` : undefined}
              />
              {negAnchor && !dim && (
                <g
                  className="rg-edge-neg-mark"
                  transform={`translate(${negAnchor.x} ${negAnchor.y})`}
                  aria-hidden="true"
                >
                  <circle r={5.5} fill="var(--rg-stage)" />
                  <path
                    d="M -2.5 -2.5 L 2.5 2.5 M 2.5 -2.5 L -2.5 2.5"
                    stroke="var(--rg-negative)"
                    strokeWidth={1.6}
                    strokeLinecap="round"
                  />
                </g>
              )}
              {badge?.kind === 'dot' && (
                <circle
                  className="rg-edge-dot"
                  cx={badge.x}
                  cy={badge.y}
                  r={4.5}
                  fill={toneColor}
                />
              )}
              {badge?.kind === 'pill' && (
                <g className="rg-edge-pill-group">
                  <rect
                    className={`rg-edge-pill${isSelected ? ' is-selected' : ''}`}
                    x={badge.x - badge.width / 2}
                    y={badge.y - 9.5}
                    width={badge.width}
                    height={19}
                    rx={9.5}
                    stroke={toneColor}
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

        {connectFromNode && connectDrag && (
          <line
            className="rg-connect-preview"
            x1={connectFromNode.x}
            y1={connectFromNode.y}
            x2={connectToNode ? connectToNode.x : connectDrag.curX}
            y2={connectToNode ? connectToNode.y : connectDrag.curY}
            markerEnd={`url(#${id}-end-NEUTRAL)`}
          />
        )}

        {(spatial ? [...nodes].sort((a, b) => a.depth - b.depth) : nodes).map((node) => {
          const selected = selectedId === node.id;
          const abbreviation = Array.from(node.name)[0] ?? '?';
          const name = nameLabels.get(node.id);
          const radius = radiusOf(node);
          const avatarUrl = avatarsByNode?.get(node.id);
          const nodeFactions = factionsByNode.get(node.id) ?? [];
          const primaryFaction = nodeFactions[0];
          const isDropTarget =
            dropTargetId === node.id || connectDrag?.targetId === node.id;
          const showConnectHandle =
            !spatial && !readOnly && Boolean(onConnectNodes) && hoveredNodeId === node.id && !connectDrag;
          const ringR = radius + 4;
          const segGap = nodeFactions.length > 1 ? 6 : 0;
          const stepDeg = nodeFactions.length > 0 ? 360 / nodeFactions.length : 360;

          return (
            <g
              key={node.id}
              className={`rg-node${selected ? ' is-selected' : ''}${node.isolated ? ' is-isolated' : ''}${isDropTarget ? ' is-drop-target' : ''}${inFocus(node.id) ? '' : ' dim'}`}
              data-node={node.name}
              transform={`translate(${node.x} ${node.y})`}
              role="button"
              tabIndex={0}
              aria-label={node.name}
              aria-pressed={selected}
              onPointerDown={(event) => startNodeDrag(event, node.id)}
              onMouseEnter={() => setHoveredNodeId(node.id)}
              onMouseLeave={() => setHoveredNodeId((cur) => (cur === node.id ? null : cur))}
              onDragOver={(event) => {
                if (readOnly || !onConnectNodes) return;
                if (event.dataTransfer.types.includes('text/hairuibo-character-id')) {
                  event.preventDefault();
                  event.stopPropagation();
                  if (dropTargetId !== node.id) setDropTargetId(node.id);
                }
              }}
              onDrop={(event) => {
                if (readOnly || !onConnectNodes) return;
                const draggedId = event.dataTransfer.getData('text/hairuibo-character-id');
                setDropTargetId(null);
                if (draggedId && draggedId !== node.id) {
                  event.preventDefault();
                  event.stopPropagation();
                  onConnectNodes(draggedId, node.id);
                }
              }}
              onContextMenu={(event) => {
                if (!onContextMenuTarget) return;
                event.preventDefault();
                event.stopPropagation();
                onContextMenuTarget({ kind: 'node', nodeId: node.id }, event.clientX, event.clientY);
              }}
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
                {nodeFactions.length === 1 && primaryFaction && (
                  <circle
                    className="rg-faction-ring"
                    data-faction={primaryFaction.name}
                    r={ringR}
                    fill="none"
                    stroke={primaryFaction.color}
                    strokeWidth={3}
                  />
                )}
                {nodeFactions.length > 1 &&
                  nodeFactions.map((faction, idx) => (
                    <path
                      key={faction.id}
                      className="rg-faction-ring"
                      data-faction={faction.name}
                      d={arcSlicePath(
                        ringR,
                        idx * stepDeg + segGap / 2,
                        (idx + 1) * stepDeg - segGap / 2,
                      )}
                      fill="none"
                      stroke={faction.color}
                      strokeWidth={3}
                      strokeLinecap="round"
                    />
                  ))}
                <circle
                  className="rg-node-disc"
                  r={radius}
                  fill={
                    spatial
                      ? `url(#${id}-sphere)`
                      : primaryFaction
                        ? `color-mix(in srgb, ${primaryFaction.color} 18%, var(--card))`
                        : 'var(--rg-node)'
                  }
                />
                {node.isolated && <circle r={radius} className="rg-isolated-overlay" />}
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
                    opacity={node.isolated ? 0.65 : 1}
                  />
                )}
                {showConnectHandle && (
                  <g
                    className="rg-connect-handle"
                    data-connect-handle={node.id}
                    transform={`translate(${radius + 10} 0)`}
                    role="button"
                    aria-label={`从 ${node.name} 拖拽连线`}
                    onPointerDown={(event) => startConnectDrag(event, node.id)}
                  >
                    <title>按住拖动到另一位人物即可连线</title>
                    <circle r={9} />
                    <path d="M -4 0 H 4 M 0 -4 V 4" />
                  </g>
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

      <div className="rg-legend" aria-label="图例与操作提示">
        <span className="rg-legend-item">
          <svg width="20" height="10" viewBox="0 0 20 10" aria-hidden="true">
            <line x1="1" y1="5" x2="19" y2="5" stroke="var(--rg-positive)" strokeWidth="2" />
          </svg>
          正向
        </span>
        <span className="rg-legend-item">
          <svg width="20" height="10" viewBox="0 0 20 10" aria-hidden="true">
            <line x1="1" y1="5" x2="19" y2="5" stroke="var(--rg-negative)" strokeWidth="2" />
            <path d="M8 3 L12 7 M12 3 L8 7" stroke="var(--rg-negative)" strokeWidth="1.5" />
          </svg>
          对立
        </span>
        <span className="rg-legend-item">
          <svg width="20" height="10" viewBox="0 0 20 10" aria-hidden="true">
            <line
              x1="1"
              y1="5"
              x2="19"
              y2="5"
              stroke="var(--rg-neutral)"
              strokeWidth="2"
              strokeDasharray="3 3"
            />
          </svg>
          中性
        </span>
        <span className="rg-legend-sep" aria-hidden="true">
          ·
        </span>
        <span className="rg-gestures-inline">
          {spatial
            ? '拖动旋转 · Shift + 拖动平移 · 滚轮缩放'
            : onNodeDrag
              ? '拖节点调位 · 拖 + 连线 · 滚轮缩放'
              : '拖动平移 · 滚轮缩放'}
        </span>
      </div>

      <div className="rg-view-tools" role="group" aria-label="图谱视角">
        <button
          type="button"
          aria-label="缩小"
          title="缩小"
          disabled={view.zoom <= MIN_ZOOM}
          onClick={() => nudgeZoom(0.8)}
        >
          <Icon name="minus" size={14} />
        </button>
        <span className="rg-zoom-pct" aria-label="当前缩放比例">
          {Math.round(view.zoom * 100)}%
        </span>
        <button
          type="button"
          aria-label="放大"
          title="放大"
          disabled={view.zoom >= MAX_ZOOM}
          onClick={() => nudgeZoom(1.25)}
        >
          <Icon name="plus" size={14} />
        </button>
        <span className="rg-view-sep" aria-hidden="true" />
        <button type="button" className="rg-fit" onClick={() => setView(DEFAULT_VIEW)} title="适合画布 (F)">
          适合画布
        </button>
        {onToggleFullscreen && (
          <button
            type="button"
            aria-label={fullscreen ? '退出全屏' : '全屏'}
            title={fullscreen ? '退出全屏' : '全屏'}
            aria-pressed={fullscreen}
            onClick={onToggleFullscreen}
          >
            <Icon name="expand" size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
