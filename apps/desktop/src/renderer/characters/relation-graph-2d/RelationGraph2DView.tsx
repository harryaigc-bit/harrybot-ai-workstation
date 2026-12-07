import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject, ReactNode } from 'react';
import { Icon } from '../../shell/Icon';
import type { GraphContextTarget, GraphFaction } from '../../portfolio/overview/GraphCanvas';
import type { Graph, GraphEdge, VisualEdge } from '../../portfolio/overview/graph-layout';
import {
  edgeColor2D,
  effectiveNodeScreenRadius,
  effectiveNodeWorldRadius,
  hitTestEdge2D,
  placeEdgeLabel2D,
  prepareEdgeGroups2D,
  routePreparedEdges2D,
  SpatialLabelGrid2D,
  type LabelRect2D,
  type PreparedEdgeGroup2D,
  type RoutedEdge2D,
} from './edge-router-2d';
import { exportCanvas2DPng, exportGraph2DSvg, type ExportRelationRow } from './export-2d';
import {
  computeFactionHulls2D,
  traceClosedCatmullRom,
  type FactionHull2D,
} from './hull-renderer-2d';
import {
  computeLayout2D,
  radiusForTier2D,
  resolveTier2D,
  type Edge2D,
  type LayoutMode2D,
  type Node2D,
  type Point2D,
} from './layout-modes-2d';
import './relation-graph-2d.css';

export interface Graph2DExportHandle {
  readonly exportPng: () => void;
  readonly exportSvg: () => void;
}

export interface RelationGraph2DViewProps {
  readonly graph: Graph;
  readonly edges: readonly GraphEdge[];
  readonly visualEdges?: readonly VisualEdge[];
  readonly factionsByNode: ReadonlyMap<string, readonly GraphFaction[]>;
  readonly avatarsByNode?: ReadonlyMap<string, string>;
  readonly focusedNodes: ReadonlySet<string> | null;
  readonly focusedEdges: ReadonlySet<string> | null;
  readonly selectedId: string | null;
  readonly selectedEdgeId?: string | null;
  readonly showFactions?: boolean;
  readonly readOnly?: boolean;
  readonly fullscreen?: boolean;
  readonly title?: string;
  readonly centerRequest?: { readonly id: string; readonly nonce: number } | null;
  readonly fitRequestNonce?: number;
  readonly breadcrumb?: ReactNode;
  readonly exportApiRef?: MutableRefObject<Graph2DExportHandle | null>;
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

interface PairPathStep2D {
  readonly fromId: string;
  readonly toId: string;
  readonly label: string;
  readonly tone: Edge2D['tone'];
  readonly edgeId: string;
}

interface RoutedEdgeCached2D {
  readonly item: RoutedEdge2D;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly path: Path2D | null;
}

interface HullCached2D {
  readonly hull: FactionHull2D;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

interface CachedPlacedEdgePill2D {
  readonly item: RoutedEdge2D;
  readonly ox: number;
  readonly oy: number;
  readonly anchorOx: number;
  readonly anchorOy: number;
  readonly pillW: number;
  readonly pillH: number;
  readonly isOffset: boolean;
  readonly isActive: boolean;
  readonly col: string;
}

interface CachedNodeLabelRow2D {
  readonly nodeId: string;
  readonly name: string;
  readonly font: string;
  readonly ox: number;
  readonly lblOy: number;
  readonly inFocus: boolean;
  readonly relSummary: { readonly text: string; readonly color: string } | null;
  readonly tagW: number;
  readonly tagOy: number;
}

function pairLookupKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

function summarizeRelationBetween(
  anchorId: string,
  otherId: string,
  directEdgesByPair: ReadonlyMap<string, readonly Edge2D[]>,
  darkTheme: boolean,
): { readonly text: string; readonly color: string } | null {
  const direct = directEdgesByPair.get(pairLookupKey(anchorId, otherId));
  if (!direct || direct.length === 0) return null;
  const out: Edge2D[] = [];
  const inc: Edge2D[] = [];
  for (let i = 0; i < direct.length; i += 1) {
    const e = direct[i]!;
    if (e.from === anchorId && e.to === otherId) out.push(e);
    else if (e.from === otherId && e.to === anchorId) inc.push(e);
  }
  if (out.length === 0 && inc.length === 0) return null;

  let text: string;
  if (out.length === 1 && inc.length === 1 && out[0]!.label.trim() === inc[0]!.label.trim()) {
    text = `⇄ ${out[0]!.label.trim()}`;
  } else {
    const parts: string[] = [];
    for (let i = 0; i < out.length; i += 1) parts.push(`→ ${out[i]!.label.trim()}`);
    for (let i = 0; i < inc.length; i += 1) parts.push(`← ${inc[i]!.label.trim()}`);
    text = parts.join(' · ');
  }
  const letters = Array.from(text);
  if (letters.length > 16) text = `${letters.slice(0, 15).join('')}…`;
  const first = direct[0]!;
  return {
    text,
    color: edgeColor2D(first.tone, /暗|隐|卧底|秘密|未知|伪装/u.test(first.label), darkTheme),
  };
}

function findPairShortestPath2D(
  edges: readonly Edge2D[],
  fromId: string,
  toId: string,
): {
  readonly nodeIds: readonly string[];
  readonly edgeIds: readonly string[];
  readonly steps: readonly PairPathStep2D[];
} | null {
  if (!fromId || !toId || fromId === toId) return null;
  const adj = new Map<string, { neighbor: string; edge: Edge2D }[]>();
  for (const e of edges) {
    let l1 = adj.get(e.from);
    if (!l1) {
      l1 = [];
      adj.set(e.from, l1);
    }
    l1.push({ neighbor: e.to, edge: e });
    let l2 = adj.get(e.to);
    if (!l2) {
      l2 = [];
      adj.set(e.to, l2);
    }
    l2.push({ neighbor: e.from, edge: e });
  }
  const visited = new Set<string>([fromId]);
  const parent = new Map<string, { prev: string; edge: Edge2D }>();
  const queue = [fromId];
  let head = 0;
  let found = false;
  while (head < queue.length && !found) {
    const cur = queue[head]!;
    head += 1;
    const neighbors = adj.get(cur);
    if (!neighbors) continue;
    for (let i = 0; i < neighbors.length; i += 1) {
      const item = neighbors[i]!;
      if (visited.has(item.neighbor)) continue;
      visited.add(item.neighbor);
      parent.set(item.neighbor, { prev: cur, edge: item.edge });
      if (item.neighbor === toId) {
        found = true;
        break;
      }
      queue.push(item.neighbor);
    }
  }
  if (!found) return null;
  const nodeIds = [toId];
  const edgeIds: string[] = [];
  const steps: PairPathStep2D[] = [];
  let cursor = toId;
  while (cursor !== fromId) {
    const hop = parent.get(cursor);
    if (!hop) break;
    nodeIds.push(hop.prev);
    edgeIds.push(...hop.edge.edgeIds);
    steps.push({
      fromId: hop.prev,
      toId: cursor,
      label: hop.edge.label,
      tone: hop.edge.tone,
      edgeId: hop.edge.id,
    });
    cursor = hop.prev;
  }
  nodeIds.reverse();
  steps.reverse();
  return { nodeIds, edgeIds, steps };
}

function hasCanvas2DSupport(): boolean {
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('2d'));
  } catch {
    return false;
  }
}

function prefersReducedMotion(): boolean {
  try {
    return typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
  } catch {
    return true;
  }
}

function resolveCssColor(
  host: HTMLElement | null,
  raw: string | undefined,
  cache?: Map<string, string>,
): string | null {
  if (!raw) return null;
  const cached = cache?.get(raw);
  if (cached !== undefined) return cached;
  const m = /^var\(\s*(--[^,\s)]+)/u.exec(raw);
  if (!m?.[1]) {
    cache?.set(raw, raw);
    return raw;
  }
  if (!host) return null;
  try {
    const val = getComputedStyle(host).getPropertyValue(m[1]).trim() || null;
    if (val) cache?.set(raw, val);
    return val;
  } catch {
    return null;
  }
}

const LAYOUT_BUTTONS: readonly { readonly id: LayoutMode2D; readonly label: string }[] = [
  { id: 'force', label: '星盘力场' },
  { id: 'orbits', label: '番位同心圆' },
  { id: 'faction', label: '阵营战区' },
  { id: 'axis', label: '对峙轴' },
];

const HAS_PATH_2D = typeof Path2D !== 'undefined';

export function RelationGraph2DView({
  graph,
  edges,
  factionsByNode,
  avatarsByNode,
  focusedNodes,
  focusedEdges,
  selectedId,
  selectedEdgeId = null,
  showFactions = true,
  readOnly = false,
  fullscreen = false,
  title = '人物关系星盘',
  centerRequest = null,
  fitRequestNonce = 0,
  breadcrumb,
  exportApiRef,
  onSelect,
  onSelectEdge,
  onNodeDrag,
  onConnectNodes,
  onToggleFullscreen,
  onContextMenuTarget,
}: RelationGraph2DViewProps): React.ReactElement {
  const canvasSupported = useMemo(() => hasCanvas2DSupport(), []);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const zoomPctRef = useRef<HTMLSpanElement | null>(null);

  const [layoutMode, setLayoutMode] = useState<LayoutMode2D>('force');
  const [darkTheme, setDarkTheme] = useState(false);
  const [hoveredEdgePair, setHoveredEdgePair] = useState<{
    readonly fromId: string;
    readonly toId: string;
  } | null>(null);
  const [pairFocus, setPairFocus] = useState<readonly [string, string] | null>(null);
  const [pairPickerOpen, setPairPickerOpen] = useState(false);
  const [pairPickA, setPairPickA] = useState('');
  const [pairPickB, setPairPickB] = useState('');

  const syncZoomLabel = useCallback((zoom: number) => {
    if (zoomPctRef.current) {
      zoomPctRef.current.textContent = `${Math.round(zoom * 100)}%`;
    }
  }, []);

  // Convert shared graph structures & build O(1) relation indices cleanly
  const {
    nodes2D,
    edges2D,
    nodesById,
    preparedEdgeGroups,
    edgeById,
    incidentEdgesByNode,
    directEdgesByPair,
    pinnedOverrides,
  } = useMemo(() => {
    const ranked = [...graph.nodes].sort(
      (a, b) =>
        b.degree - a.degree || a.name.localeCompare(b.name, 'zh-CN') || a.id.localeCompare(b.id),
    );
    const rankMap = new Map(ranked.map((n, i) => [n.id, i]));
    const pinned: Record<string, Point2D> = {};
    const cssCache = new Map<string, string>();

    const n2d: Node2D[] = graph.nodes.map((n) => {
      const rank = rankMap.get(n.id) ?? 99;
      const tier = resolveTier2D(n, rank);
      const radius = radiusForTier2D(tier);
      const fac = factionsByNode.get(n.id)?.[0] ?? null;
      const resolvedCol = fac
        ? (resolveCssColor(stageRef.current, fac.color, cssCache) ?? '#4f7fff')
        : null;
      return {
        id: n.id,
        name: n.name,
        roleLabel: n.roleLabel ?? null,
        degree: n.degree,
        tier,
        radius,
        factionId: fac?.id ?? null,
        factionName: fac?.name ?? null,
        factionColor: resolvedCol,
        avatarUrl: avatarsByNode?.get(n.id) ?? null,
        isolated: n.degree <= 0 || Boolean(n.isolated),
      };
    });

    const e2d: Edge2D[] = edges.map((e) => ({
      id: e.id,
      from: e.from,
      to: e.to,
      label: e.label,
      tone: e.tone,
      note: e.note,
      edgeIds: [e.id],
    }));

    const eById = new Map<string, Edge2D>();
    const incByNode = new Map<string, Edge2D[]>();
    const byPair = new Map<string, Edge2D[]>();

    for (let i = 0; i < e2d.length; i += 1) {
      const e = e2d[i]!;
      eById.set(e.id, e);

      let lFrom = incByNode.get(e.from);
      if (!lFrom) {
        lFrom = [];
        incByNode.set(e.from, lFrom);
      }
      lFrom.push(e);

      if (e.to !== e.from) {
        let lTo = incByNode.get(e.to);
        if (!lTo) {
          lTo = [];
          incByNode.set(e.to, lTo);
        }
        lTo.push(e);
      }

      const pk = pairLookupKey(e.from, e.to);
      let listPair = byPair.get(pk);
      if (!listPair) {
        listPair = [];
        byPair.set(pk, listPair);
      }
      listPair.push(e);
    }

    return {
      nodes2D: n2d,
      edges2D: e2d,
      nodesById: new Map(n2d.map((n) => [n.id, n])),
      preparedEdgeGroups: prepareEdgeGroups2D(e2d),
      edgeById: eById,
      incidentEdgesByNode: incByNode,
      directEdgesByPair: byPair,
      pinnedOverrides: pinned,
    };
  }, [graph.nodes, edges, factionsByNode, avatarsByNode]);

  // Pre-bake circular 192x192 avatar sprites ONCE per avatar URL (zero per-frame ctx.clip)
  const avatarSpritesRef = useRef<Map<string, HTMLCanvasElement | 'loading' | 'failed'>>(new Map());
  useEffect(() => {
    if (!canvasSupported) return;
    for (const n of nodes2D) {
      const url = n.avatarUrl;
      if (!url) continue;
      if (avatarSpritesRef.current.has(url)) continue;
      avatarSpritesRef.current.set(url, 'loading');
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          const size = 192;
          const off = document.createElement('canvas');
          off.width = size;
          off.height = size;
          const octx = off.getContext('2d');
          if (octx) {
            const half = size * 0.5;
            octx.beginPath();
            octx.arc(half, half, half, 0, Math.PI * 2);
            octx.clip();
            const aspect = img.naturalWidth / img.naturalHeight;
            const drawW = aspect > 1 ? size * aspect : size;
            const drawH = aspect > 1 ? size : size / aspect;
            octx.drawImage(img, half - drawW * 0.5, half - drawH * 0.38, drawW, drawH);
            avatarSpritesRef.current.set(url, off);
            redrawRef.current();
            return;
          }
        }
        avatarSpritesRef.current.set(url, 'failed');
      };
      img.onerror = () => {
        avatarSpritesRef.current.set(url, 'failed');
      };
      img.src = url;
    }
  }, [nodes2D, canvasSupported]);

  // Compute target layout coordinates cleanly
  const targetLayout = useMemo(
    () => computeLayout2D(nodes2D, edges2D, layoutMode, pinnedOverrides),
    [nodes2D, edges2D, layoutMode, pinnedOverrides],
  );

  // Live animated positions, monotonic positionsVersion, camera & interaction state
  const animStateRef = useRef<{
    curPositions: Map<string, Point2D>;
    startPositions: Map<string, Point2D>;
    morphStartAt: number;
    morphDuration: number;
    morphActive: boolean;
    positionsVersion: number;
    camX: number;
    camY: number;
    zoom: number;
    velX: number;
    velY: number;
    hoveredNodeId: string | null;
    hoveredEdgeId: string | null;
    panDrag: {
      pointerId: number;
      startX: number;
      startY: number;
      lastX: number;
      lastY: number;
      moved: boolean;
    } | null;
    nodeDrag: {
      pointerId: number;
      nodeId: string;
      moved: boolean;
      shiftConnect: boolean;
      curWorldX: number;
      curWorldY: number;
      snapTargetId: string | null;
    } | null;
    spotlightAlpha: Map<string, number>;
    hasInitialFit: boolean;
  }>({
    curPositions: new Map(),
    startPositions: new Map(),
    morphStartAt: 0,
    morphDuration: 0,
    morphActive: false,
    positionsVersion: 1,
    camX: 0,
    camY: 0,
    zoom: 1,
    velX: 0,
    velY: 0,
    hoveredNodeId: null,
    hoveredEdgeId: null,
    panDrag: null,
    nodeDrag: null,
    spotlightAlpha: new Map(),
    hasInitialFit: false,
  });

  // Trigger smooth 450ms morph whenever targetLayout updates
  useEffect(() => {
    const st = animStateRef.current;
    const prev = st.curPositions;
    const nextStart = new Map<string, Point2D>();
    for (const [id, targetPt] of targetLayout.positions) {
      const p = prev.get(id);
      nextStart.set(id, p ? { ...p } : { ...targetPt });
    }
    st.startPositions = nextStart;
    st.morphStartAt = performance.now();
    st.morphDuration = prefersReducedMotion() ? 0 : 450;
    st.morphActive = true;
    if (prev.size === 0) {
      st.curPositions = new Map(targetLayout.positions);
      st.morphActive = false;
    }
    st.positionsVersion += 1;
    redrawRef.current();
  }, [targetLayout]);

  const computeSceneBounds = useCallback(
    (posMap: ReadonlyMap<string, Point2D>) => {
      let minX = -220;
      let minY = -160;
      let maxX = 220;
      let maxY = 160;
      if (nodes2D.length > 0) {
        minX = Infinity;
        minY = Infinity;
        maxX = -Infinity;
        maxY = -Infinity;
        for (let i = 0; i < nodes2D.length; i += 1) {
          const n = nodes2D[i]!;
          const p = posMap.get(n.id);
          if (!p) continue;
          minX = Math.min(minX, p.x - n.radius - 70);
          minY = Math.min(minY, p.y - n.radius - 60);
          maxX = Math.max(maxX, p.x + n.radius + 70);
          maxY = Math.max(maxY, p.y + n.radius + 70);
        }
        if (!Number.isFinite(minX)) {
          minX = -220;
          minY = -160;
          maxX = 220;
          maxY = 160;
        }
      }
      return { minX, minY, maxX, maxY };
    },
    [nodes2D],
  );

  const fitAll = useCallback(() => {
    const canvas = canvasRef.current;
    const w = canvas?.clientWidth || 900;
    const h = canvas?.clientHeight || 540;
    const st = animStateRef.current;
    const bounds = computeSceneBounds(
      st.curPositions.size > 0 ? st.curPositions : targetLayout.positions,
    );
    const spanW = Math.max(180, bounds.maxX - bounds.minX);
    const spanH = Math.max(140, bounds.maxY - bounds.minY);
    const fitZoom = Math.max(
      0.35,
      Math.min(1.65, Math.min((w * 0.86) / spanW, (h * 0.82) / spanH)),
    );
    st.camX = (bounds.minX + bounds.maxX) * 0.5;
    st.camY = (bounds.minY + bounds.maxY) * 0.5;
    st.zoom = fitZoom;
    st.velX = 0;
    st.velY = 0;
    syncZoomLabel(fitZoom);
    redrawRef.current();
  }, [computeSceneBounds, syncZoomLabel, targetLayout.positions]);

  const centerOnNode = useCallback(
    (nodeId: string) => {
      const st = animStateRef.current;
      const pos = st.curPositions.get(nodeId) ?? targetLayout.positions.get(nodeId);
      if (!pos) return;
      st.camX = pos.x;
      st.camY = pos.y;
      st.zoom = Math.max(st.zoom, 1.15);
      st.velX = 0;
      st.velY = 0;
      syncZoomLabel(st.zoom);
      redrawRef.current();
    },
    [syncZoomLabel, targetLayout.positions],
  );

  const nudgeZoom = useCallback(
    (factor: number) => {
      const st = animStateRef.current;
      st.zoom = Math.max(0.35, Math.min(6.0, st.zoom * factor));
      syncZoomLabel(st.zoom);
      redrawRef.current();
    },
    [syncZoomLabel],
  );

  // Compute Pair Spotlight focus overrides when comparing two characters explicitly
  const pairSpotlightData = useMemo(() => {
    if (!pairFocus) return null;
    const [aId, bId] = pairFocus;
    const nodeA = nodesById.get(aId);
    const nodeB = nodesById.get(bId);
    if (!nodeA || !nodeB) return null;

    const pairEdges = directEdgesByPair.get(pairLookupKey(aId, bId)) ?? [];
    const directEdges = pairEdges.filter(
      (e) => (e.from === aId && e.to === bId) || (e.from === bId && e.to === aId),
    );
    if (directEdges.length > 0) {
      return {
        nodeA,
        nodeB,
        directEdges,
        shortestPath: null,
        focusNodes: new Set([aId, bId]),
        focusEdges: new Set(directEdges.flatMap((e) => e.edgeIds)),
      };
    }
    const path = findPairShortestPath2D(edges2D, aId, bId);
    return {
      nodeA,
      nodeB,
      directEdges: [] as Edge2D[],
      shortestPath: path,
      focusNodes: path ? new Set(path.nodeIds) : new Set([aId, bId]),
      focusEdges: path ? new Set(path.edgeIds) : new Set<string>(),
    };
  }, [pairFocus, nodesById, directEdgesByPair, edges2D]);

  const effectiveFocusNodes = pairSpotlightData ? pairSpotlightData.focusNodes : focusedNodes;
  const effectiveFocusEdges = pairSpotlightData ? pairSpotlightData.focusEdges : focusedEdges;

  const hoverBannerData = useMemo(() => {
    if (pairFocus || !hoveredEdgePair) return null;
    const nodeA = nodesById.get(hoveredEdgePair.fromId);
    const nodeB = nodesById.get(hoveredEdgePair.toId);
    if (!nodeA || !nodeB) return null;
    const raw = directEdgesByPair.get(pairLookupKey(nodeA.id, nodeB.id));
    if (!raw || raw.length === 0) return null;
    const items = raw.filter(
      (e) =>
        (e.from === nodeA.id && e.to === nodeB.id) || (e.from === nodeB.id && e.to === nodeA.id),
    );
    if (items.length === 0) return null;
    return { nodeA, nodeB, items };
  }, [pairFocus, hoveredEdgePair, nodesById, directEdgesByPair]);

  const focusPairInCamera = useCallback(
    (idsToFrame: readonly string[]) => {
      const canvas = canvasRef.current;
      const w = canvas?.clientWidth || 900;
      const h = canvas?.clientHeight || 540;
      const st = animStateRef.current;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const id of idsToFrame) {
        const p = st.curPositions.get(id) ?? targetLayout.positions.get(id);
        const rad = nodesById.get(id)?.radius ?? 28;
        if (!p) continue;
        minX = Math.min(minX, p.x - rad - 90);
        minY = Math.min(minY, p.y - rad - 80);
        maxX = Math.max(maxX, p.x + rad + 90);
        maxY = Math.max(maxY, p.y + rad + 80);
      }
      if (!Number.isFinite(minX)) return;
      const spanW = Math.max(240, maxX - minX);
      const spanH = Math.max(180, maxY - minY);
      const nextZ = Math.max(0.45, Math.min(1.6, Math.min((w * 0.78) / spanW, (h * 0.72) / spanH)));
      st.camX = (minX + maxX) * 0.5;
      st.camY = (minY + maxY) * 0.5;
      st.zoom = nextZ;
      st.velX = 0;
      st.velY = 0;
      syncZoomLabel(nextZ);
      redrawRef.current();
    },
    [nodesById, syncZoomLabel, targetLayout.positions],
  );

  // Persistent render caches across frames
  const dotPatternCacheRef = useRef<Map<string, CanvasPattern>>(new Map());
  const textWidthCacheRef = useRef<Map<string, number>>(new Map());
  const spatialGridRef = useRef<SpatialLabelGrid2D>(new SpatialLabelGrid2D(64));

  const geometryCacheRef = useRef<{
    hullsVersion: number;
    showFactions: boolean;
    nodesRef: readonly Node2D[] | null;
    hulls: HullCached2D[];
    edgesVersion: number;
    groupsRef: readonly PreparedEdgeGroup2D[] | null;
    zoomKey: number;
    routed: RoutedEdgeCached2D[];
    routedItems: RoutedEdge2D[];
  }>({
    hullsVersion: -1,
    showFactions: false,
    nodesRef: null,
    hulls: [],
    edgesVersion: -1,
    groupsRef: null,
    zoomKey: -1,
    routed: [],
    routedItems: [],
  });

  const labelCacheRef = useRef<{
    positionsVersion: number;
    zoomKey: number;
    groupsRef: readonly PreparedEdgeGroup2D[] | null;
    nodesRef: readonly Node2D[] | null;
    focusedNodesRef: ReadonlySet<string> | null;
    focusedEdgesRef: ReadonlySet<string> | null;
    hasPairFocus: boolean;
    hoveredNodeId: string | null;
    hoveredEdgeId: string | null;
    selectedId: string | null;
    selectedEdgeId: string | null;
    darkTheme: boolean;
    nodeLabels: CachedNodeLabelRow2D[];
    edgePills: CachedPlacedEdgePill2D[];
  }>({
    positionsVersion: -1,
    zoomKey: -1,
    groupsRef: null,
    nodesRef: null,
    focusedNodesRef: null,
    focusedEdgesRef: null,
    hasPairFocus: false,
    hoveredNodeId: null,
    hoveredEdgeId: null,
    selectedId: null,
    selectedEdgeId: null,
    darkTheme: false,
    nodeLabels: [],
    edgePills: [],
  });

  // Live props ref for render/event loops
  const liveRef = useRef({
    nodes2D,
    edges2D,
    nodesById,
    preparedEdgeGroups,
    edgeById,
    incidentEdgesByNode,
    directEdgesByPair,
    targetLayout,
    focusedNodes: effectiveFocusNodes,
    focusedEdges: effectiveFocusEdges,
    selectedId,
    selectedEdgeId,
    showFactions,
    readOnly,
    darkTheme,
    hasPairFocus: Boolean(pairFocus),
    onSelect,
    onSelectEdge,
    onNodeDrag,
    onConnectNodes,
    onContextMenuTarget,
    onEnterPair: (aId: string, bId: string) => {
      setPairFocus([aId, bId]);
      focusPairInCamera([aId, bId]);
    },
  });
  liveRef.current = {
    nodes2D,
    edges2D,
    nodesById,
    preparedEdgeGroups,
    edgeById,
    incidentEdgesByNode,
    directEdgesByPair,
    targetLayout,
    focusedNodes: effectiveFocusNodes,
    focusedEdges: effectiveFocusEdges,
    selectedId,
    selectedEdgeId,
    showFactions,
    readOnly,
    darkTheme,
    hasPairFocus: Boolean(pairFocus),
    onSelect,
    onSelectEdge,
    onNodeDrag,
    onConnectNodes,
    onContextMenuTarget,
    onEnterPair: (aId: string, bId: string) => {
      setPairFocus([aId, bId]);
      focusPairInCamera([aId, bId]);
    },
  };

  const ensureRoutedCache = useCallback((zoom: number): readonly RoutedEdgeCached2D[] => {
    const live = liveRef.current;
    const st = animStateRef.current;
    const cache = geometryCacheRef.current;
    const zoomKey = Math.round(zoom * 100);

    if (
      cache.edgesVersion === st.positionsVersion &&
      cache.groupsRef === live.preparedEdgeGroups &&
      cache.zoomKey === zoomKey
    ) {
      return cache.routed;
    }

    const items = routePreparedEdges2D(
      live.preparedEdgeGroups,
      st.curPositions,
      live.nodesById,
      zoom,
    );
    const wrapped = new Array<RoutedEdgeCached2D>(items.length);
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]!;
      let path: Path2D | null = null;
      if (HAS_PATH_2D) {
        path = new Path2D();
        path.moveTo(item.startTrim.x, item.startTrim.y);
        path.quadraticCurveTo(item.cp.x, item.cp.y, item.endTrim.x, item.endTrim.y);
      }
      wrapped[i] = {
        item,
        minX: Math.min(item.startTrim.x, item.cp.x, item.endTrim.x),
        maxX: Math.max(item.startTrim.x, item.cp.x, item.endTrim.x),
        minY: Math.min(item.startTrim.y, item.cp.y, item.endTrim.y),
        maxY: Math.max(item.startTrim.y, item.cp.y, item.endTrim.y),
        path,
      };
    }

    cache.edgesVersion = st.positionsVersion;
    cache.groupsRef = live.preparedEdgeGroups;
    cache.zoomKey = zoomKey;
    cache.routed = wrapped;
    cache.routedItems = items;
    return wrapped;
  }, []);

  const ensureHullCache = useCallback((): readonly HullCached2D[] => {
    const live = liveRef.current;
    const st = animStateRef.current;
    const cache = geometryCacheRef.current;

    if (
      cache.hullsVersion === st.positionsVersion &&
      cache.showFactions === live.showFactions &&
      cache.nodesRef === live.nodes2D
    ) {
      return cache.hulls;
    }

    const raw = live.showFactions ? computeFactionHulls2D(live.nodes2D, st.curPositions) : [];
    const wrapped: HullCached2D[] = raw.map((hull) => {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < hull.points.length; i += 1) {
        const pt = hull.points[i]!;
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      }
      return { hull, minX, maxX, minY, maxY };
    });

    cache.hullsVersion = st.positionsVersion;
    cache.showFactions = live.showFactions;
    cache.nodesRef = live.nodes2D;
    cache.hulls = wrapped;
    return wrapped;
  }, []);

  const measureTextCached = useCallback(
    (ctx: CanvasRenderingContext2D, font: string, text: string): number => {
      const cache = textWidthCacheRef.current;
      const key = `${font}\0${text}`;
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      ctx.font = font;
      const w = ctx.measureText(text).width;
      if (cache.size > 4000) cache.clear();
      cache.set(key, w);
      return w;
    },
    [],
  );

  // Helper that draws all 4 Tactical Astrolabe layers for either screen OR 2x HiDPI PNG export
  const paintScene = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      now: number,
      overrideCam?: { x: number; y: number; zoom: number },
      exportMode = false,
    ): { activeAnimation: boolean } => {
      const live = liveRef.current;
      const st = animStateRef.current;
      const isDark = live.darkTheme;

      // Advance morph interpolation cleanly & bump positionsVersion ONLY when positions move
      let activeAnimation = false;
      if (st.morphActive) {
        if (st.morphDuration > 0 && now - st.morphStartAt < st.morphDuration) {
          const rawT = (now - st.morphStartAt) / st.morphDuration;
          const eased = 1 - Math.pow(1 - rawT, 3);
          for (const [id, targetPt] of live.targetLayout.positions) {
            const startPt = st.startPositions.get(id) ?? targetPt;
            st.curPositions.set(id, {
              x: startPt.x + (targetPt.x - startPt.x) * eased,
              y: startPt.y + (targetPt.y - startPt.y) * eased,
            });
          }
          st.positionsVersion += 1;
          activeAnimation = true;
        } else {
          for (const [id, targetPt] of live.targetLayout.positions) {
            if (!st.nodeDrag || st.nodeDrag.nodeId !== id || st.nodeDrag.shiftConnect) {
              st.curPositions.set(id, targetPt);
            }
          }
          st.morphActive = false;
          st.positionsVersion += 1;
        }
      }

      const camX = overrideCam ? overrideCam.x : st.camX;
      const camY = overrideCam ? overrideCam.y : st.camY;
      const zoom = overrideCam ? overrideCam.zoom : st.zoom;
      const halfW = width * 0.5;
      const halfH = height * 0.5;
      const originX = halfW - camX * zoom;
      const originY = halfH - camY * zoom;
      const invZoom = 1 / zoom;
      const viewMinX = camX - halfW * invZoom;
      const viewMaxX = camX + halfW * invZoom;
      const viewMinY = camY - halfH * invZoom;
      const viewMaxY = camY + halfH * invZoom;

      const bgHex = isDark ? '#060a18' : '#f8f5ec';
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, width, height);

      // LAYER 1: Cached Tiled Dot-Matrix Pattern / Concentric Orbit Rings / Confrontation Axis
      if (live.targetLayout.orbitRings.length === 0 && !live.targetLayout.axisGuides) {
        const step = zoom < 0.55 ? 64 : 36;
        const tilePx = Math.max(8, Math.round(step * zoom));
        const patKey = `${isDark ? 1 : 0}:${tilePx}`;
        const patCache = dotPatternCacheRef.current;
        let pat = patCache.get(patKey);
        if (!pat) {
          const tileCanvas = document.createElement('canvas');
          tileCanvas.width = tilePx;
          tileCanvas.height = tilePx;
          const tctx = tileCanvas.getContext('2d');
          if (tctx) {
            tctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.09)';
            tctx.fillRect(0, 0, 1.35, 1.35);
            const created = ctx.createPattern(tileCanvas, 'repeat');
            if (created) {
              if (patCache.size > 48) patCache.clear();
              patCache.set(patKey, created);
              pat = created;
            }
          }
        }
        if (pat) {
          const ox = ((originX % tilePx) + tilePx) % tilePx;
          const oy = ((originY % tilePx) + tilePx) % tilePx;
          ctx.save();
          ctx.translate(ox, oy);
          ctx.fillStyle = pat;
          ctx.fillRect(-ox, -oy, width, height);
          ctx.restore();
        }
      }

      ctx.save();
      ctx.translate(originX, originY);
      ctx.scale(zoom, zoom);

      if (live.targetLayout.orbitRings.length > 0) {
        ctx.strokeStyle = isDark ? 'rgba(136, 172, 255, 0.16)' : 'rgba(30, 41, 59, 0.14)';
        ctx.lineWidth = invZoom;
        ctx.setLineDash([6 * invZoom, 5 * invZoom]);
        const outerR =
          live.targetLayout.orbitRings[live.targetLayout.orbitRings.length - 1]?.radius ?? 340;
        ctx.beginPath();
        ctx.moveTo(-outerR - 60, 0);
        ctx.lineTo(outerR + 60, 0);
        ctx.moveTo(0, -outerR - 60);
        ctx.lineTo(0, outerR + 60);
        ctx.stroke();

        ctx.font = `500 ${11 * invZoom}px "Microsoft YaHei UI", sans-serif`;
        ctx.fillStyle = isDark ? 'rgba(182, 204, 248, 0.55)' : 'rgba(51, 65, 85, 0.52)';
        ctx.textAlign = 'center';
        for (const ring of live.targetLayout.orbitRings) {
          ctx.beginPath();
          ctx.arc(0, 0, ring.radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillText(ring.label, 0, -ring.radius - 8 * invZoom);
        }
        ctx.setLineDash([]);
      } else if (live.targetLayout.axisGuides) {
        ctx.strokeStyle = isDark ? 'rgba(160, 190, 255, 0.16)' : 'rgba(30, 41, 59, 0.12)';
        ctx.lineWidth = 1.2 * invZoom;
        ctx.setLineDash([6 * invZoom, 6 * invZoom]);
        ctx.beginPath();
        ctx.moveTo(-130, -340);
        ctx.lineTo(-130, 340);
        ctx.moveTo(130, -340);
        ctx.lineTo(130, 340);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = `600 ${12 * invZoom}px "Microsoft YaHei UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = isDark ? 'rgba(52, 211, 153, 0.65)' : 'rgba(15, 118, 110, 0.72)';
        ctx.fillText('主角 / 正向阵营', -260, -290);
        ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.65)' : 'rgba(71, 85, 105, 0.7)';
        ctx.fillText('中立 / 摇摆轴线', 0, -290);
        ctx.fillStyle = isDark ? 'rgba(251, 113, 133, 0.65)' : 'rgba(220, 38, 38, 0.72)';
        ctx.fillText('对立 / 冲突阵营', 260, -290);
      }

      // Compute active spotlight focus set using O(1) edge / incidence lookups
      let effNodes = live.focusedNodes;
      let effEdges = live.focusedEdges;
      if (effNodes === null && effEdges === null) {
        if (st.hoveredEdgeId) {
          const hovered = live.edgeById.get(st.hoveredEdgeId);
          if (hovered) {
            effNodes = new Set([hovered.from, hovered.to]);
            effEdges = new Set([hovered.id]);
          }
        } else if (st.hoveredNodeId) {
          const nSet = new Set<string>([st.hoveredNodeId]);
          const eSet = new Set<string>();
          const inc = live.incidentEdgesByNode.get(st.hoveredNodeId);
          if (inc) {
            for (let i = 0; i < inc.length; i += 1) {
              const e = inc[i]!;
              nSet.add(e.from);
              nSet.add(e.to);
              eSet.add(e.id);
            }
          }
          effNodes = nSet;
          effEdges = eSet;
        }
      }

      // LAYER 2: Smooth Catmull-Rom Faction Territory Hulls (cached & viewport culled)
      const hulls = ensureHullCache();
      if (hulls.length > 0) {
        const fillAlpha = effNodes ? 0.045 : 0.09;
        const strokeAlpha = effNodes ? 0.16 : 0.34;
        const lblAlpha = effNodes ? 0.38 : 0.78;
        ctx.lineWidth = 1.4 * invZoom;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.font = `600 ${11.5 * invZoom}px "Microsoft YaHei UI", sans-serif`;
        for (let i = 0; i < hulls.length; i += 1) {
          const hc = hulls[i]!;
          if (
            !exportMode &&
            (hc.maxX < viewMinX || hc.minX > viewMaxX || hc.maxY < viewMinY || hc.minY > viewMaxY)
          ) {
            continue;
          }
          const hull = hc.hull;
          traceClosedCatmullRom(ctx, hull.points, 0.55);
          ctx.globalAlpha = fillAlpha;
          ctx.fillStyle = hull.color;
          ctx.fill();
          ctx.globalAlpha = strokeAlpha;
          ctx.strokeStyle = hull.color;
          ctx.setLineDash([7 * invZoom, 5 * invZoom]);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.globalAlpha = lblAlpha;
          ctx.fillText(`【${hull.factionName}】`, hull.labelX, hull.labelY);
        }
        ctx.globalAlpha = 1;
      }

      // LAYER 3: Cached Parallel-Lane Curved Edges + Viewport Culling + Minimal State Churn
      const routedCached = ensureRoutedCache(zoom);
      const padEdge = 40 * invZoom;
      let curDashed = false;
      const haloDelta = 3.2 * invZoom;
      const headActiveLen = 10 * invZoom;
      const headNormalLen = 8.5 * invZoom;
      const dashA = 6 * invZoom;
      const dashB = 4 * invZoom;

      for (let i = 0; i < routedCached.length; i += 1) {
        const rc = routedCached[i]!;
        if (
          !exportMode &&
          (rc.maxX < viewMinX - padEdge ||
            rc.minX > viewMaxX + padEdge ||
            rc.maxY < viewMinY - padEdge ||
            rc.minY > viewMaxY + padEdge)
        ) {
          continue;
        }
        const item = rc.item;
        const isEdgeSel =
          live.selectedEdgeId !== null && item.edge.edgeIds.includes(live.selectedEdgeId);
        const isEdgeHov = st.hoveredEdgeId === item.edge.id;
        const isActive =
          isEdgeSel ||
          isEdgeHov ||
          (effEdges !== null && item.edge.edgeIds.some((eid) => effEdges.has(eid)));
        const isDim = !exportMode && effEdges !== null && !isActive;

        const col = edgeColor2D(item.edge.tone, item.isCovert, isDark);
        const strokeW =
          (isEdgeSel || isEdgeHov ? 2.9 : exportMode ? 2.25 : isActive ? 2.4 : 1.85) * invZoom;

        // Casing halo
        if (curDashed) {
          ctx.setLineDash([]);
          curDashed = false;
        }
        ctx.globalAlpha = isDim ? 0.24 : 0.82;
        ctx.strokeStyle = bgHex;
        ctx.lineWidth = strokeW + haloDelta;
        if (rc.path) {
          ctx.stroke(rc.path);
        } else {
          ctx.beginPath();
          ctx.moveTo(item.startTrim.x, item.startTrim.y);
          ctx.quadraticCurveTo(item.cp.x, item.cp.y, item.endTrim.x, item.endTrim.y);
          ctx.stroke();
        }

        // Colored curve stroke
        ctx.globalAlpha =
          isEdgeSel || isEdgeHov ? 1 : exportMode ? 0.94 : isDim ? 0.16 : isActive ? 0.98 : 0.86;
        ctx.strokeStyle = col;
        ctx.lineWidth = strokeW;
        if (item.isCovert) {
          ctx.setLineDash([dashA, dashB]);
          curDashed = true;
        }
        if (rc.path) {
          ctx.stroke(rc.path);
        } else {
          ctx.beginPath();
          ctx.moveTo(item.startTrim.x, item.startTrim.y);
          ctx.quadraticCurveTo(item.cp.x, item.cp.y, item.endTrim.x, item.endTrim.y);
          ctx.stroke();
        }

        // Arrowheads
        const headLen = isActive || exportMode ? headActiveLen : headNormalLen;
        ctx.fillStyle = col;
        const ex = item.endTrim.x;
        const ey = item.endTrim.y;
        const ea1 = item.endAngle - Math.PI * 0.84;
        const ea2 = item.endAngle + Math.PI * 0.84;
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex + Math.cos(ea1) * headLen, ey + Math.sin(ea1) * headLen);
        ctx.lineTo(ex + Math.cos(ea2) * headLen, ey + Math.sin(ea2) * headLen);
        ctx.closePath();
        ctx.fill();

        if (item.bidirectional) {
          const sx = item.startTrim.x;
          const sy = item.startTrim.y;
          const sa1 = item.startAngle - Math.PI * 0.84;
          const sa2 = item.startAngle + Math.PI * 0.84;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + Math.cos(sa1) * headLen, sy + Math.sin(sa1) * headLen);
          ctx.lineTo(sx + Math.cos(sa2) * headLen, sy + Math.sin(sa2) * headLen);
          ctx.closePath();
          ctx.fill();
        }
      }
      if (curDashed) ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      // Live Shift + Drag Magnetic Connection Line
      if (st.nodeDrag?.shiftConnect) {
        const origin = st.curPositions.get(st.nodeDrag.nodeId);
        if (origin) {
          ctx.strokeStyle = isDark ? '#7aa2f7' : '#2563eb';
          ctx.lineWidth = 2.2 * invZoom;
          ctx.setLineDash([dashA, dashB]);
          ctx.beginPath();
          ctx.moveTo(origin.x, origin.y);
          ctx.lineTo(st.nodeDrag.curWorldX, st.nodeDrag.curWorldY);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // LAYER 4: 3-Tier Stratified Character Medallions (Pre-baked avatar sprites + Viewport culling)
      const discBg = isDark ? '#111a36' : '#ffffff';
      const selRingCol = isDark ? '#ffffff' : '#2563eb';
      const monoTextCol = isDark ? '#eef4ff' : '#1e293b';
      const nodeCullPad = 48 * invZoom;

      for (let i = 0; i < live.nodes2D.length; i += 1) {
        const n = live.nodes2D[i]!;
        const pos = st.curPositions.get(n.id);
        if (!pos) continue;

        const isSel = live.selectedId === n.id;
        const isHov = st.hoveredNodeId === n.id;
        const inFocus = !effNodes || effNodes.has(n.id);
        const targetAlpha = isSel || isHov || inFocus ? 1 : 0.18;
        const prevAlpha = st.spotlightAlpha.get(n.id) ?? targetAlpha;
        let curAlpha: number;
        if (Math.abs(targetAlpha - prevAlpha) <= 0.025) {
          curAlpha = targetAlpha;
        } else {
          curAlpha = prevAlpha + (targetAlpha - prevAlpha) * 0.36;
          activeAnimation = true;
        }
        st.spotlightAlpha.set(n.id, curAlpha);

        if (
          !exportMode &&
          (pos.x + nodeCullPad < viewMinX ||
            pos.x - nodeCullPad > viewMaxX ||
            pos.y + nodeCullPad < viewMinY ||
            pos.y - nodeCullPad > viewMaxY)
        ) {
          continue;
        }

        const r = effectiveNodeWorldRadius(n.radius, zoom) * (isSel ? 1.08 : isHov ? 1.04 : 1);
        const ringColor = n.factionColor ?? (n.tier === 'CORE' ? '#eab308' : '#3b82f6');

        ctx.globalAlpha = curAlpha;

        if (n.tier === 'CORE' || isSel) {
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, r + 5.5 * invZoom, 0, Math.PI * 2);
          ctx.strokeStyle = isSel ? selRingCol : ringColor;
          ctx.lineWidth = (isSel ? 2.4 : 1.4) * invZoom;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
        ctx.fillStyle = discBg;
        ctx.fill();
        ctx.lineWidth = (n.tier === 'CORE' ? 3 : 2) * invZoom;
        ctx.strokeStyle = ringColor;
        ctx.stroke();

        const sprite = n.avatarUrl ? avatarSpritesRef.current.get(n.avatarUrl) : undefined;
        if (sprite && sprite !== 'loading' && sprite !== 'failed') {
          const innerR = Math.max(4 * invZoom, r - 2 * invZoom);
          ctx.drawImage(sprite, pos.x - innerR, pos.y - innerR, innerR * 2, innerR * 2);
        } else {
          ctx.font = `700 ${(r * 0.72).toFixed(1)}px "Microsoft YaHei UI", sans-serif`;
          ctx.fillStyle = monoTextCol;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(Array.from(n.name)[0] ?? '?', pos.x, pos.y + 1);
        }

        if (n.tier === 'CORE') {
          const sx = pos.x + r * 0.72;
          const sy = pos.y - r * 0.72;
          ctx.beginPath();
          ctx.arc(sx, sy, 6.2 * invZoom, 0, Math.PI * 2);
          ctx.fillStyle = '#f59e0b';
          ctx.fill();
          ctx.font = `700 ${8 * invZoom}px sans-serif`;
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('★', sx, sy + 0.5 * invZoom);
        }
      }
      ctx.globalAlpha = 1;
      ctx.restore(); // Exit world transform so labels stay upright & crisp in screen pixels

      // Screen-Space Collision-Free Labels (Node names + Always-Upright Edge Pills)
      const zoomKey = Math.round(zoom * 100);
      const pillBg = isDark ? 'rgba(9, 14, 32, 0.94)' : 'rgba(255, 253, 248, 0.96)';
      const haloTextStroke = isDark ? 'rgba(6, 10, 24, 0.92)' : 'rgba(248, 245, 236, 0.94)';
      const textFill = isDark ? '#f1f5ff' : '#1e293b';

      if (exportMode) {
        // Export path: compute exact placement directly inside poster coordinates without caching
        const worldToScreen = (wx: number, wy: number): Point2D => ({
          x: originX + wx * zoom,
          y: originY + wy * zoom,
        });
        const grid = spatialGridRef.current;
        grid.clear();
        const dummyOccupied: LabelRect2D[] = [];

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        let lastFont = '';

        for (let i = 0; i < live.nodes2D.length; i += 1) {
          const n = live.nodes2D[i]!;
          const pos = st.curPositions.get(n.id);
          if (!pos) continue;
          const scX = originX + pos.x * zoom;
          const scY = originY + pos.y * zoom;
          const rPx = effectiveNodeScreenRadius(n.radius, zoom);
          grid.insert({ x: scX, y: scY, w: rPx * 2 + 8, h: rPx * 2 + 8, isNodeBox: true });

          const lblY = scY + rPx + 13;
          const font = `${n.tier === 'CORE' ? '600' : '500'} 12px "Microsoft YaHei UI", sans-serif`;
          const tw = measureTextCached(ctx, font, n.name) + 12;
          grid.insert({ x: scX, y: lblY, w: tw, h: 18, isNodeBox: true });

          if (font !== lastFont) {
            ctx.font = font;
            lastFont = font;
          }
          ctx.lineWidth = 4;
          ctx.strokeStyle = haloTextStroke;
          ctx.strokeText(n.name, scX, lblY);
          ctx.fillStyle = textFill;
          ctx.fillText(n.name, scX, lblY);
        }

        const pillFont = '600 11.5px "Microsoft YaHei UI", sans-serif';
        if (pillFont !== lastFont) ctx.font = pillFont;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        for (let i = 0; i < routedCached.length; i += 1) {
          const item = routedCached[i]!.item;
          const textW = measureTextCached(ctx, pillFont, item.displayLabel);
          const pillW = textW + 16;
          const pillH = 21;
          const placed = placeEdgeLabel2D(
            item,
            worldToScreen,
            pillW,
            pillH,
            dummyOccupied,
            true,
            grid,
          );
          if (!placed) continue;
          const col = edgeColor2D(item.edge.tone, item.isCovert, isDark);
          if (placed.isOffset) {
            ctx.globalAlpha = 0.48;
            ctx.strokeStyle = col;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(placed.anchorX, placed.anchorY);
            ctx.lineTo(placed.x, placed.y);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.roundRect(placed.x - pillW * 0.5, placed.y - pillH * 0.5, pillW, pillH, 999);
          ctx.fillStyle = pillBg;
          ctx.fill();
          ctx.lineWidth = 1.45;
          ctx.strokeStyle = col;
          ctx.stroke();

          ctx.fillStyle = textFill;
          ctx.fillText(item.displayLabel, placed.x, placed.y + 0.5);
        }
        return { activeAnimation };
      }

      // Interactive path: pan-invariant world-origin label layout cache
      const lCache = labelCacheRef.current;
      const cacheHit =
        lCache.positionsVersion === st.positionsVersion &&
        lCache.zoomKey === zoomKey &&
        lCache.groupsRef === live.preparedEdgeGroups &&
        lCache.nodesRef === live.nodes2D &&
        lCache.focusedNodesRef === live.focusedNodes &&
        lCache.focusedEdgesRef === live.focusedEdges &&
        lCache.hasPairFocus === live.hasPairFocus &&
        lCache.hoveredNodeId === st.hoveredNodeId &&
        lCache.hoveredEdgeId === st.hoveredEdgeId &&
        lCache.selectedId === live.selectedId &&
        lCache.selectedEdgeId === live.selectedEdgeId &&
        lCache.darkTheme === isDark;

      if (!cacheHit) {
        const grid = spatialGridRef.current;
        grid.clear();
        const dummyOccupied: LabelRect2D[] = [];
        const anchorNodeId = !live.hasPairFocus ? (st.hoveredNodeId ?? live.selectedId) : null;
        const originToScaled = (wx: number, wy: number): Point2D => ({
          x: wx * zoom,
          y: wy * zoom,
        });

        const nextNodeLabels: CachedNodeLabelRow2D[] = [];
        const tagFont = '600 10.5px "Microsoft YaHei UI", sans-serif';

        for (let i = 0; i < live.nodes2D.length; i += 1) {
          const n = live.nodes2D[i]!;
          const pos = st.curPositions.get(n.id);
          if (!pos) continue;
          const ox = pos.x * zoom;
          const oy = pos.y * zoom;
          const rPx = effectiveNodeScreenRadius(n.radius, zoom);
          grid.insert({ x: ox, y: oy, w: rPx * 2 + 8, h: rPx * 2 + 8, isNodeBox: true });

          const inFocus = !effNodes || effNodes.has(n.id);
          const lblOy = oy + rPx + 13;
          const font = `${n.tier === 'CORE' ? '600' : '500'} 12px "Microsoft YaHei UI", sans-serif`;
          const tw = measureTextCached(ctx, font, n.name) + 12;
          grid.insert({ x: ox, y: lblOy, w: tw, h: 18, isNodeBox: true });

          let relSummary: { readonly text: string; readonly color: string } | null = null;
          let tagW = 0;
          const tagOy = lblOy + 17;
          if (anchorNodeId && n.id !== anchorNodeId && inFocus) {
            relSummary = summarizeRelationBetween(
              anchorNodeId,
              n.id,
              live.directEdgesByPair,
              isDark,
            );
            if (relSummary) {
              tagW = measureTextCached(ctx, tagFont, relSummary.text) + 12;
              grid.insert({ x: ox, y: tagOy, w: tagW, h: 17, isNodeBox: true });
            }
          }

          nextNodeLabels.push({
            nodeId: n.id,
            name: n.name,
            font,
            ox,
            lblOy,
            inFocus,
            relSummary,
            tagW,
            tagOy,
          });
        }

        const nextPills: CachedPlacedEdgePill2D[] = [];
        const showMinorPills = zoom >= 0.36;
        const pillFont = '500 11px "Microsoft YaHei UI", sans-serif';

        // Place active edges first, then passive edges (two passes avoid sorting allocations)
        for (let pass = 0; pass < 2; pass += 1) {
          for (let i = 0; i < routedCached.length; i += 1) {
            const item = routedCached[i]!.item;
            const isEdgeSel =
              live.selectedEdgeId !== null && item.edge.edgeIds.includes(live.selectedEdgeId);
            const isEdgeHov = st.hoveredEdgeId === item.edge.id;
            const isActive =
              isEdgeSel ||
              isEdgeHov ||
              (effEdges !== null && item.edge.edgeIds.some((eid) => effEdges.has(eid)));

            if (pass === 0 && !isActive) continue;
            if (pass === 1 && isActive) continue;
            if (effEdges !== null && !isActive) continue;
            if (!isActive && !showMinorPills) continue;

            const textW = measureTextCached(ctx, pillFont, item.displayLabel);
            const pillW = textW + 16;
            const pillH = 21;
            const placed = placeEdgeLabel2D(
              item,
              originToScaled,
              pillW,
              pillH,
              dummyOccupied,
              isActive,
              grid,
            );
            if (!placed) continue;

            nextPills.push({
              item,
              ox: placed.x,
              oy: placed.y,
              anchorOx: placed.anchorX,
              anchorOy: placed.anchorY,
              pillW,
              pillH,
              isOffset: placed.isOffset,
              isActive,
              col: edgeColor2D(item.edge.tone, item.isCovert, isDark),
            });
          }
        }

        lCache.positionsVersion = st.positionsVersion;
        lCache.zoomKey = zoomKey;
        lCache.groupsRef = live.preparedEdgeGroups;
        lCache.nodesRef = live.nodes2D;
        lCache.focusedNodesRef = live.focusedNodes;
        lCache.focusedEdgesRef = live.focusedEdges;
        lCache.hasPairFocus = live.hasPairFocus;
        lCache.hoveredNodeId = st.hoveredNodeId;
        lCache.hoveredEdgeId = st.hoveredEdgeId;
        lCache.selectedId = live.selectedId;
        lCache.selectedEdgeId = live.selectedEdgeId;
        lCache.darkTheme = isDark;
        lCache.nodeLabels = nextNodeLabels;
        lCache.edgePills = nextPills;
      }

      // Draw cached node names & relation tags with viewport screen-bounds culling
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = haloTextStroke;
      let curFont = '';
      const screenMinX = -140;
      const screenMaxX = width + 140;
      const screenMinY = -60;
      const screenMaxY = height + 60;

      for (let i = 0; i < lCache.nodeLabels.length; i += 1) {
        const row = lCache.nodeLabels[i]!;
        const sx = originX + row.ox;
        const sy = originY + row.lblOy;
        if (sx < screenMinX || sx > screenMaxX || sy < screenMinY || sy > screenMaxY) continue;

        ctx.globalAlpha = row.inFocus ? 1 : 0.22;
        if (row.font !== curFont) {
          ctx.font = row.font;
          curFont = row.font;
        }
        ctx.lineWidth = 4;
        ctx.strokeStyle = haloTextStroke;
        ctx.strokeText(row.name, sx, sy);
        ctx.fillStyle = textFill;
        ctx.fillText(row.name, sx, sy);

        if (row.relSummary) {
          const tagY = originY + row.tagOy;
          ctx.beginPath();
          ctx.roundRect(sx - row.tagW * 0.5, tagY - 8.5, row.tagW, 17, 999);
          ctx.fillStyle = pillBg;
          ctx.fill();
          ctx.lineWidth = 1.1;
          ctx.strokeStyle = row.relSummary.color;
          ctx.stroke();
          const tFont = '600 10.5px "Microsoft YaHei UI", sans-serif';
          if (curFont !== tFont) {
            ctx.font = tFont;
            curFont = tFont;
          }
          ctx.fillStyle = row.relSummary.color;
          ctx.fillText(row.relSummary.text, sx, tagY + 0.5);
        }
      }

      // Draw cached edge pills with viewport screen-bounds culling
      const pillFont = '500 11px "Microsoft YaHei UI", sans-serif';
      if (curFont !== pillFont) {
        ctx.font = pillFont;
      }
      for (let i = 0; i < lCache.edgePills.length; i += 1) {
        const pill = lCache.edgePills[i]!;
        const sx = originX + pill.ox;
        const sy = originY + pill.oy;
        if (sx < screenMinX || sx > screenMaxX || sy < screenMinY || sy > screenMaxY) continue;

        if (pill.isOffset) {
          ctx.globalAlpha = 0.48;
          ctx.strokeStyle = pill.col;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(originX + pill.anchorOx, originY + pill.anchorOy);
          ctx.lineTo(sx, sy);
          ctx.stroke();
        }
        ctx.globalAlpha = pill.isActive ? 1 : 0.94;
        ctx.beginPath();
        ctx.roundRect(sx - pill.pillW * 0.5, sy - pill.pillH * 0.5, pill.pillW, pill.pillH, 999);
        ctx.fillStyle = pillBg;
        ctx.fill();
        ctx.lineWidth = pill.isActive ? 1.45 : 1.15;
        ctx.strokeStyle = pill.col;
        ctx.stroke();

        ctx.fillStyle = textFill;
        ctx.fillText(pill.item.displayLabel, sx, sy + 0.5);
      }

      ctx.globalAlpha = 1;
      return { activeAnimation };
    },
    [ensureHullCache, ensureRoutedCache, measureTextCached],
  );

  // Wire PNG / SVG export API for topbar menus & poster button
  const handleExportPng = useCallback(() => {
    const st = animStateRef.current;
    const posMap = st.curPositions.size > 0 ? st.curPositions : targetLayout.positions;
    const bounds = computeSceneBounds(posMap);
    const routed = routePreparedEdges2D(preparedEdgeGroups, posMap, nodesById);
    const relationRows: ExportRelationRow[] = routed.map((r) => ({
      fromName: nodesById.get(r.edge.from)?.name ?? r.edge.from,
      toName: nodesById.get(r.edge.to)?.name ?? r.edge.to,
      label: r.bidirectional ? r.displayLabel.replace(/\s*⇄$/u, '') : r.displayLabel,
      tone: r.edge.tone,
      bidirectional: r.bidirectional,
      isCovert: r.isCovert,
    }));

    exportCanvas2DPng(
      (ctx, w, h, b) => {
        const spanW = Math.max(200, b.maxX - b.minX);
        const spanH = Math.max(160, b.maxY - b.minY);
        const z = Math.min((w * 0.9) / spanW, (h * 0.88) / spanH);
        paintScene(
          ctx,
          w,
          h,
          performance.now(),
          {
            x: (b.minX + b.maxX) * 0.5,
            y: (b.minY + b.maxY) * 0.5,
            zoom: z,
          },
          true,
        );
      },
      bounds,
      title,
      darkTheme,
      { nodeCount: nodes2D.length, edgeCount: edges2D.length, relations: relationRows },
    );
  }, [
    computeSceneBounds,
    darkTheme,
    edges2D.length,
    nodes2D.length,
    nodesById,
    paintScene,
    preparedEdgeGroups,
    targetLayout.positions,
    title,
  ]);

  const handleExportSvg = useCallback(() => {
    const st = animStateRef.current;
    const posMap = st.curPositions.size > 0 ? st.curPositions : targetLayout.positions;
    const routed = routePreparedEdges2D(preparedEdgeGroups, posMap, nodesById);
    const hulls = showFactions ? computeFactionHulls2D(nodes2D, posMap) : [];
    exportGraph2DSvg(nodes2D, posMap, routed, hulls, title, darkTheme);
  }, [
    darkTheme,
    nodes2D,
    nodesById,
    preparedEdgeGroups,
    showFactions,
    targetLayout.positions,
    title,
  ]);

  useEffect(() => {
    if (!exportApiRef) return;
    exportApiRef.current = { exportPng: handleExportPng, exportSvg: handleExportSvg };
    return () => {
      exportApiRef.current = null;
    };
  }, [exportApiRef, handleExportPng, handleExportSvg]);

  // Dirty-flag RAF scheduler + canvas pointer/wheel interaction listeners
  const redrawRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!canvasSupported) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false }) ?? canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let scheduled = false;
    let hoverRafId = 0;
    let pendingHover: { clientX: number; clientY: number } | null = null;

    const cachedRect = { left: 0, top: 0, width: 900, height: 540, dirty: true };
    const markRectDirty = (): void => {
      cachedRect.dirty = true;
    };
    const getCanvasRect = (): { left: number; top: number; width: number; height: number } => {
      if (cachedRect.dirty) {
        const r = canvas.getBoundingClientRect();
        cachedRect.left = r.left;
        cachedRect.top = r.top;
        cachedRect.width = r.width || 900;
        cachedRect.height = r.height || 540;
        cachedRect.dirty = false;
      }
      return cachedRect;
    };

    const screenToWorld = (clientX: number, clientY: number): Point2D => {
      const rect = getCanvasRect();
      const st = animStateRef.current;
      return {
        x: (clientX - rect.left - rect.width * 0.5) / st.zoom + st.camX,
        y: (clientY - rect.top - rect.height * 0.5) / st.zoom + st.camY,
      };
    };

    const hitNodeAt = (wx: number, wy: number): Node2D | null => {
      const live = liveRef.current;
      const st = animStateRef.current;
      const padWorld = 6 / st.zoom;
      for (let i = live.nodes2D.length - 1; i >= 0; i -= 1) {
        const n = live.nodes2D[i]!;
        const p = st.curPositions.get(n.id);
        if (!p) continue;
        const limit = effectiveNodeWorldRadius(n.radius, st.zoom) + padWorld;
        const dx = wx - p.x;
        const dy = wy - p.y;
        if (dx * dx + dy * dy <= limit * limit) {
          return n;
        }
      }
      return null;
    };

    const getCurrentRoutedItems = (): readonly RoutedEdge2D[] => {
      ensureRoutedCache(animStateRef.current.zoom);
      return geometryCacheRef.current.routedItems;
    };

    const drawFrame = (now: number): void => {
      scheduled = false;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w <= 0 || h <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const st = animStateRef.current;
      if (!st.hasInitialFit && liveRef.current.nodes2D.length > 0) {
        st.hasInitialFit = true;
        fitAll();
      }

      // Inertial coasting decay
      let needsMore = false;
      if (!st.panDrag && (Math.abs(st.velX) > 0.25 || Math.abs(st.velY) > 0.25)) {
        st.camX -= st.velX / st.zoom;
        st.camY -= st.velY / st.zoom;
        st.velX *= 0.88;
        st.velY *= 0.88;
        needsMore = true;
      } else {
        st.velX = 0;
        st.velY = 0;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const result = paintScene(ctx, w, h, now);
      ctx.restore();

      if (needsMore || result.activeAnimation || st.nodeDrag?.shiftConnect) {
        schedule();
      }
    };

    const schedule = (): void => {
      if (scheduled) return;
      scheduled = true;
      rafId = requestAnimationFrame(drawFrame);
    };
    redrawRef.current = schedule;
    schedule();

    const runHoverPick = (): void => {
      hoverRafId = 0;
      const probe = pendingHover;
      pendingHover = null;
      if (!probe) return;
      const st = animStateRef.current;
      if (st.panDrag || st.nodeDrag) return;

      const worldPt = screenToWorld(probe.clientX, probe.clientY);
      const hitN = hitNodeAt(worldPt.x, worldPt.y);
      const hitE = hitN
        ? null
        : hitTestEdge2D(worldPt.x, worldPt.y, getCurrentRoutedItems(), 10 / st.zoom);
      const nextNodeId = hitN?.id ?? null;
      const nextEdgeId = hitE?.edge.id ?? null;

      if (nextNodeId !== st.hoveredNodeId || nextEdgeId !== st.hoveredEdgeId) {
        st.hoveredNodeId = nextNodeId;
        st.hoveredEdgeId = nextEdgeId;
        const fromId = hitE ? hitE.edge.from : null;
        const toId = hitE ? hitE.edge.to : null;
        setHoveredEdgePair((prev) => {
          if (!fromId || !toId) return prev === null ? prev : null;
          if (prev && prev.fromId === fromId && prev.toId === toId) return prev;
          return { fromId, toId };
        });
        canvas.style.cursor = nextNodeId || nextEdgeId ? 'pointer' : 'grab';
        schedule();
      }
    };

    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const rect = getCanvasRect();
      const st = animStateRef.current;
      const mx = e.clientX - rect.left - rect.width * 0.5;
      const my = e.clientY - rect.top - rect.height * 0.5;
      const wxBefore = mx / st.zoom + st.camX;
      const wyBefore = my / st.zoom + st.camY;

      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const nextZoom = Math.max(0.35, Math.min(6.0, st.zoom * factor));
      st.zoom = nextZoom;
      st.camX = wxBefore - mx / nextZoom;
      st.camY = wyBefore - my / nextZoom;
      st.velX = 0;
      st.velY = 0;
      syncZoomLabel(nextZoom);
      schedule();
    };

    const onPointerDown = (e: PointerEvent): void => {
      if (e.button !== 0) return;
      pendingHover = null;
      const worldPt = screenToWorld(e.clientX, e.clientY);
      const hitN = hitNodeAt(worldPt.x, worldPt.y);
      const st = animStateRef.current;
      const live = liveRef.current;
      st.velX = 0;
      st.velY = 0;

      if (hitN && !live.readOnly && (e.shiftKey || live.onConnectNodes || live.onNodeDrag)) {
        const shiftConnect = e.shiftKey && Boolean(live.onConnectNodes);
        if (shiftConnect || live.onNodeDrag) {
          st.nodeDrag = {
            pointerId: e.pointerId,
            nodeId: hitN.id,
            moved: false,
            shiftConnect,
            curWorldX: worldPt.x,
            curWorldY: worldPt.y,
            snapTargetId: null,
          };
          canvas.setPointerCapture(e.pointerId);
          schedule();
          return;
        }
      }

      st.panDrag = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false,
      };
      canvas.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent): void => {
      const st = animStateRef.current;

      if (st.nodeDrag && st.nodeDrag.pointerId === e.pointerId) {
        const worldPt = screenToWorld(e.clientX, e.clientY);
        st.nodeDrag.moved = true;
        st.nodeDrag.curWorldX = worldPt.x;
        st.nodeDrag.curWorldY = worldPt.y;
        if (st.nodeDrag.shiftConnect) {
          const snap = hitNodeAt(worldPt.x, worldPt.y);
          st.nodeDrag.snapTargetId = snap && snap.id !== st.nodeDrag.nodeId ? snap.id : null;
        } else {
          st.curPositions.set(st.nodeDrag.nodeId, { x: worldPt.x, y: worldPt.y });
          st.positionsVersion += 1;
        }
        schedule();
        return;
      }

      if (st.panDrag && st.panDrag.pointerId === e.pointerId) {
        const dx = e.clientX - st.panDrag.lastX;
        const dy = e.clientY - st.panDrag.lastY;
        if (!st.panDrag.moved) {
          const sdx = e.clientX - st.panDrag.startX;
          const sdy = e.clientY - st.panDrag.startY;
          if (sdx * sdx + sdy * sdy > 16) st.panDrag.moved = true;
        }
        st.camX -= dx / st.zoom;
        st.camY -= dy / st.zoom;
        st.velX = dx * 0.72;
        st.velY = dy * 0.72;
        st.panDrag.lastX = e.clientX;
        st.panDrag.lastY = e.clientY;
        schedule();
        return;
      }

      pendingHover = { clientX: e.clientX, clientY: e.clientY };
      if (!hoverRafId) {
        hoverRafId = requestAnimationFrame(runHoverPick);
      }
    };

    const onPointerUp = (e: PointerEvent): void => {
      const st = animStateRef.current;
      const live = liveRef.current;
      const worldPt = screenToWorld(e.clientX, e.clientY);

      if (st.nodeDrag && st.nodeDrag.pointerId === e.pointerId) {
        const drag = st.nodeDrag;
        st.nodeDrag = null;
        if (!drag.moved) {
          if (
            (e.ctrlKey || e.metaKey || e.altKey) &&
            live.selectedId &&
            live.selectedId !== drag.nodeId
          ) {
            live.onEnterPair(live.selectedId, drag.nodeId);
          } else {
            setPairFocus(null);
            live.onSelectEdge?.(null);
            live.onSelect(live.selectedId === drag.nodeId ? null : drag.nodeId);
          }
        } else if (drag.shiftConnect && drag.snapTargetId) {
          live.onConnectNodes?.(drag.nodeId, drag.snapTargetId);
        } else if (!drag.shiftConnect) {
          live.onNodeDrag?.(drag.nodeId, worldPt.x, worldPt.y);
        }
        schedule();
        return;
      }

      if (st.panDrag && st.panDrag.pointerId === e.pointerId) {
        const moved = st.panDrag.moved;
        st.panDrag = null;
        if (!moved) {
          const hitN = hitNodeAt(worldPt.x, worldPt.y);
          if (hitN) {
            if (
              (e.ctrlKey || e.metaKey || e.altKey || (live.readOnly && e.shiftKey)) &&
              live.selectedId &&
              live.selectedId !== hitN.id
            ) {
              live.onEnterPair(live.selectedId, hitN.id);
            } else {
              setPairFocus(null);
              live.onSelectEdge?.(null);
              live.onSelect(live.selectedId === hitN.id ? null : hitN.id);
            }
          } else {
            const hitE = hitTestEdge2D(worldPt.x, worldPt.y, getCurrentRoutedItems(), 10 / st.zoom);
            if (hitE) {
              setPairFocus(null);
              live.onSelect(null);
              live.onSelectEdge?.(hitE.edge.edgeIds[0] ?? hitE.edge.id);
            } else {
              setPairFocus(null);
              live.onSelectEdge?.(null);
              live.onSelect(null);
            }
          }
        }
        schedule();
      }
    };

    const onContextMenu = (e: MouseEvent): void => {
      const cb = liveRef.current.onContextMenuTarget;
      if (!cb) return;
      e.preventDefault();
      const worldPt = screenToWorld(e.clientX, e.clientY);
      const hitN = hitNodeAt(worldPt.x, worldPt.y);
      if (hitN) {
        cb({ kind: 'node', nodeId: hitN.id }, e.clientX, e.clientY);
        return;
      }
      const hitE = hitTestEdge2D(
        worldPt.x,
        worldPt.y,
        getCurrentRoutedItems(),
        10 / animStateRef.current.zoom,
      );
      if (hitE) {
        cb(
          {
            kind: 'edge',
            edgeId: hitE.edge.edgeIds[0] ?? hitE.edge.id,
            primaryEdgeId: hitE.edge.edgeIds[0] ?? hitE.edge.id,
          },
          e.clientX,
          e.clientY,
        );
        return;
      }
      cb({ kind: 'canvas' }, e.clientX, e.clientY);
    };

    const onDblClick = (e: MouseEvent): void => {
      const worldPt = screenToWorld(e.clientX, e.clientY);
      const hitN = hitNodeAt(worldPt.x, worldPt.y);
      if (hitN) centerOnNode(hitN.id);
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('dblclick', onDblClick);
    window.addEventListener('resize', markRectDirty);
    window.addEventListener('scroll', markRectDirty, true);

    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            markRectDirty();
            schedule();
          });
    observer?.observe(canvas);
    if (stageRef.current) observer?.observe(stageRef.current);

    return () => {
      cancelAnimationFrame(rafId);
      if (hoverRafId) cancelAnimationFrame(hoverRafId);
      observer?.disconnect();
      window.removeEventListener('resize', markRectDirty);
      window.removeEventListener('scroll', markRectDirty, true);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('dblclick', onDblClick);
    };
  }, [canvasSupported, centerOnNode, ensureRoutedCache, fitAll, paintScene, syncZoomLabel]);

  // Trigger redraw whenever visual props change
  useEffect(() => {
    redrawRef.current();
  }, [
    effectiveFocusNodes,
    effectiveFocusEdges,
    selectedId,
    selectedEdgeId,
    showFactions,
    darkTheme,
    pairFocus,
  ]);

  useEffect(() => {
    if (centerRequest) centerOnNode(centerRequest.id);
  }, [centerRequest, centerOnNode]);

  const prevFitNonceRef = useRef(fitRequestNonce);
  useEffect(() => {
    if (fitRequestNonce !== prevFitNonceRef.current) {
      prevFitNonceRef.current = fitRequestNonce;
      fitAll();
    }
  }, [fitRequestNonce, fitAll]);

  // Keyboard shortcuts F (fit) & ESC (clear focus)
  useEffect(() => {
    if (!canvasSupported) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape') {
        setPairFocus(null);
        setPairPickerOpen(false);
        onSelectEdge?.(null);
        onSelect(null);
      } else if (e.key.toLowerCase() === 'f') {
        fitAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canvasSupported, fitAll, onSelect, onSelectEdge]);

  // jsdom fallback preserving .rg-stage and .rg-node test contracts cleanly
  if (!canvasSupported) {
    return (
      <div
        className={`rg-stage rg2d-stage${darkTheme ? ' is-dark-stage' : ''}`}
        ref={stageRef}
        data-od-id="rg-stage"
      >
        {breadcrumb}
        <div className="rg2d-fallback" role="group" aria-label="2D 角色关系星盘">
          {nodes2D.map((node) => {
            const sel = selectedId === node.id;
            return (
              <button
                key={node.id}
                type="button"
                className={`rg-node${sel ? ' is-selected' : ''}`}
                data-node={node.name}
                aria-label={node.name}
                aria-pressed={sel}
                onClick={() => onSelect(sel ? null : node.id)}
              >
                <span>{node.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rg-stage rg2d-stage${darkTheme ? ' is-dark-stage' : ''}`}
      ref={stageRef}
      data-od-id="rg-stage"
    >
      {breadcrumb}
      <canvas ref={canvasRef} className="rg2d-canvas" aria-label="2D 角色关系星盘画布" />

      <div className="rg2d-topbar" data-od-id="rg2d-topbar">
        <div className="rg2d-seg" role="tablist" aria-label="2D 布局模式">
          {LAYOUT_BUTTONS.map((btn) => (
            <button
              key={btn.id}
              type="button"
              role="tab"
              aria-selected={layoutMode === btn.id}
              className={layoutMode === btn.id ? 'is-active' : undefined}
              onClick={() => setLayoutMode(btn.id)}
            >
              {btn.label}
            </button>
          ))}
        </div>
        <span className="rg2d-sep" aria-hidden="true" />
        {nodes2D.length >= 2 && (
          <div className="rg2d-pair-wrap">
            <button
              type="button"
              className={`rg2d-pill-btn${pairFocus || pairPickerOpen ? ' is-active' : ''}`}
              title="直接聚焦并查看任意两位角色之间的全部关系（或选中角色后 Ctrl+点击另一角色）"
              onClick={() => {
                if (!pairPickA && nodes2D[0]) setPairPickA(selectedId ?? nodes2D[0].id);
                if (!pairPickB && nodes2D[1]) {
                  setPairPickB(
                    nodes2D.find((n) => n.id !== (selectedId ?? nodes2D[0]?.id))?.id ??
                      nodes2D[1].id,
                  );
                }
                setPairPickerOpen((v) => !v);
              }}
            >
              查两人关系
            </button>
            {pairPickerOpen && (
              <div className="rg2d-pair-pop" role="dialog" aria-label="查看两位角色之间的关系">
                <label>
                  <span>角色 A</span>
                  <select value={pairPickA} onChange={(e) => setPairPickA(e.target.value)}>
                    {nodes2D.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>角色 B</span>
                  <select value={pairPickB} onChange={(e) => setPairPickB(e.target.value)}>
                    {nodes2D.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="rg2d-pair-pop-foot">
                  {pairFocus && (
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      onClick={() => {
                        setPairFocus(null);
                        setPairPickerOpen(false);
                      }}
                    >
                      退出聚焦
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary sm"
                    disabled={!pairPickA || !pairPickB || pairPickA === pairPickB}
                    onClick={() => {
                      if (!pairPickA || !pairPickB || pairPickA === pairPickB) return;
                      onSelect(null);
                      onSelectEdge?.(null);
                      setPairFocus([pairPickA, pairPickB]);
                      setPairPickerOpen(false);
                      const path = findPairShortestPath2D(edges2D, pairPickA, pairPickB);
                      focusPairInCamera(path ? path.nodeIds : [pairPickA, pairPickB]);
                    }}
                  >
                    查看关系
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        <button
          type="button"
          className="rg2d-pill-btn"
          title="切换宣纸浅调 / 深空星盘"
          onClick={() => setDarkTheme((cur) => !cur)}
        >
          {darkTheme ? '深空星盘' : '宣纸浅调'}
        </button>
        <button
          type="button"
          className="rg2d-pill-btn"
          title="导出 2x 高清 PNG 关系海报（含全量标签与速查表）"
          onClick={handleExportPng}
        >
          导出海报
        </button>
      </div>

      {pairSpotlightData && (
        <div className="rg2d-pair-card" role="status" aria-label="双人关系速查">
          <div className="rg2d-pair-card-head">
            <strong>
              {pairSpotlightData.nodeA.name} ⇄ {pairSpotlightData.nodeB.name}
            </strong>
            <div className="rg2d-pair-card-actions">
              <button
                type="button"
                className="rg2d-pair-mini-btn"
                onClick={() =>
                  focusPairInCamera(
                    pairSpotlightData.shortestPath
                      ? pairSpotlightData.shortestPath.nodeIds
                      : [pairSpotlightData.nodeA.id, pairSpotlightData.nodeB.id],
                  )
                }
              >
                聚焦视角
              </button>
              <button
                type="button"
                className="rg2d-pair-mini-btn"
                aria-label="关闭双人关系聚焦"
                onClick={() => setPairFocus(null)}
              >
                关闭
              </button>
            </div>
          </div>
          {pairSpotlightData.directEdges.length > 0 ? (
            <div className="rg2d-pair-list">
              {pairSpotlightData.directEdges.map((edge) => {
                const fromName =
                  edge.from === pairSpotlightData.nodeA.id
                    ? pairSpotlightData.nodeA.name
                    : pairSpotlightData.nodeB.name;
                const toName =
                  edge.to === pairSpotlightData.nodeA.id
                    ? pairSpotlightData.nodeA.name
                    : pairSpotlightData.nodeB.name;
                const col = edgeColor2D(
                  edge.tone,
                  /暗|隐|卧底|秘密|未知|伪装/u.test(edge.label),
                  darkTheme,
                );
                return (
                  <span key={edge.id} className="rg2d-pair-row" style={{ borderColor: col }}>
                    <i style={{ background: col }} />
                    <span>
                      {fromName} → {toName}：<b>{edge.label}</b>
                    </span>
                  </span>
                );
              })}
              {!readOnly &&
                onConnectNodes &&
                (() => {
                  const hasAB = pairSpotlightData.directEdges.some(
                    (e) =>
                      e.from === pairSpotlightData.nodeA.id && e.to === pairSpotlightData.nodeB.id,
                  );
                  const hasBA = pairSpotlightData.directEdges.some(
                    (e) =>
                      e.from === pairSpotlightData.nodeB.id && e.to === pairSpotlightData.nodeA.id,
                  );
                  if (hasAB && hasBA) return null;
                  const mFrom = hasAB ? pairSpotlightData.nodeB.id : pairSpotlightData.nodeA.id;
                  const mTo = hasAB ? pairSpotlightData.nodeA.id : pairSpotlightData.nodeB.id;
                  return (
                    <button
                      type="button"
                      className="rg2d-pair-mini-btn"
                      onClick={() => onConnectNodes(mFrom, mTo)}
                    >
                      + 补齐反向关系
                    </button>
                  );
                })()}
            </div>
          ) : pairSpotlightData.shortestPath ? (
            <div className="rg2d-pair-list">
              {pairSpotlightData.shortestPath.steps.map((step, i) => {
                const fName = nodesById.get(step.fromId)?.name ?? step.fromId;
                const tName = nodesById.get(step.toId)?.name ?? step.toId;
                const col = edgeColor2D(step.tone, false, darkTheme);
                return (
                  <span
                    key={`${step.fromId}-${step.toId}`}
                    className="rg2d-pair-row"
                    style={{ borderColor: col }}
                  >
                    <i style={{ background: col }} />
                    <span>
                      {i === 0 ? `${fName} ` : ''}──[{step.label}]──▶ {tName}
                    </span>
                  </span>
                );
              })}
            </div>
          ) : (
            <p className="rg2d-pair-note">两位角色之间暂无直接或间接关系连线。</p>
          )}
        </div>
      )}

      {!pairSpotlightData && hoverBannerData && (
        <div className="rg2d-pair-card" aria-hidden="true">
          <div className="rg2d-pair-card-head">
            <strong>
              {hoverBannerData.nodeA.name} ⇄ {hoverBannerData.nodeB.name}
            </strong>
          </div>
          <div className="rg2d-pair-list">
            {hoverBannerData.items.map((edge) => {
              const fromName = nodesById.get(edge.from)?.name ?? edge.from;
              const toName = nodesById.get(edge.to)?.name ?? edge.to;
              const col = edgeColor2D(
                edge.tone,
                /暗|隐|卧底|秘密|未知|伪装/u.test(edge.label),
                darkTheme,
              );
              return (
                <span key={edge.id} className="rg2d-pair-row" style={{ borderColor: col }}>
                  <i style={{ background: col }} />
                  <span>
                    {fromName} → {toName}：<b>{edge.label}</b>
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      )}

      <div className="rg-legend" aria-label="图例与操作提示">
        <span className="rg-legend-item">
          <i
            className="rg2d-legend-dot"
            style={{ background: darkTheme ? '#34d399' : '#0f766e' }}
          />
          正向
        </span>
        <span className="rg-legend-item">
          <i
            className="rg2d-legend-dot"
            style={{ background: darkTheme ? '#fb7185' : '#dc2626' }}
          />
          对立
        </span>
        <span className="rg-legend-item">
          <i
            className="rg2d-legend-dot"
            style={{ background: darkTheme ? '#60a5fa' : '#2563eb' }}
          />
          中性
        </span>
        <span className="rg-legend-item">
          <i
            className="rg2d-legend-dot"
            style={{ background: darkTheme ? '#a78bfa' : '#7c3aed' }}
          />
          暗线
        </span>
        <span className="rg-legend-sep" aria-hidden="true">
          ·
        </span>
        <span className="rg-gestures-inline">
          {readOnly ? '滚轮缩放 · 拖拽平移' : 'Shift+拖拽连线 · 滚轮缩放 · 拖拽节点'}
        </span>
      </div>

      <div className="rg-view-tools" role="group" aria-label="图谱视角">
        <button type="button" aria-label="缩小" title="缩小" onClick={() => nudgeZoom(0.84)}>
          <Icon name="minus" size={14} />
        </button>
        <span ref={zoomPctRef} className="rg-zoom-pct" aria-label="当前缩放比例">
          100%
        </span>
        <button type="button" aria-label="放大" title="放大" onClick={() => nudgeZoom(1.18)}>
          <Icon name="plus" size={14} />
        </button>
        <span className="rg-view-sep" aria-hidden="true" />
        <button type="button" className="rg-fit" onClick={fitAll} title="适合画布 (F)">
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
