import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from '../../../shell/Icon';
import type { GraphContextTarget, GraphFaction } from '../../../portfolio/overview/GraphCanvas';
import { computeGalaxyLayout } from '../../../portfolio/overview/galaxy-layout';
import {
  buildVisualEdges,
  type Graph,
  type GraphEdge,
  type VisualEdge,
} from '../../../portfolio/overview/graph-layout';
import { GalaxyRendererHost } from '../engine/galaxy-renderer';
import type { ProjectedEdgePill, ProjectedLabelItem } from '../engine/label-lod-overlay';
import {
  BASE_GALAXY_SETTINGS,
  computeShortestCharacterPath,
  loadGalaxySettings,
  saveGalaxySettings,
} from '../presets';
import type {
  GalaxyConnectTwoPath,
  GalaxyLink,
  GalaxyNode,
  GalaxyPlanetKind,
  GalaxySettings,
  GalaxyTier,
} from '../types';
import { GalaxySearchAndTourBar } from './GalaxySearchAndTourBar';
import './galaxy-graph.css';

export interface CharacterGalaxyViewProps {
  readonly graph: Graph;
  readonly edges: readonly GraphEdge[];
  readonly visualEdges?: readonly VisualEdge[];
  readonly factionsByNode: ReadonlyMap<string, readonly GraphFaction[]>;
  readonly avatarsByNode?: ReadonlyMap<string, string>;
  readonly nodeRadii?: ReadonlyMap<string, number>;
  readonly looksCountByNode?: ReadonlyMap<string, number>;
  readonly focusedNodes: ReadonlySet<string> | null;
  readonly focusedEdges: ReadonlySet<string> | null;
  readonly selectedId: string | null;
  readonly selectedEdgeId?: string | null;
  readonly fullscreen?: boolean;
  readonly defaultAutoRotate?: boolean;
  readonly storageKey?: string;
  readonly centerRequest?: { readonly id: string; readonly nonce: number } | null;
  readonly fitRequestNonce?: number;
  readonly breadcrumb?: ReactNode;
  readonly onSelect: (id: string | null) => void;
  readonly onSelectEdge?: (id: string | null) => void;
  readonly onToggleFullscreen?: () => void;
  readonly onContextMenuTarget?: (
    target: GraphContextTarget,
    clientX: number,
    clientY: number,
  ) => void;
}

const TONE_CSS: Readonly<Record<GraphEdge['tone'], string>> = {
  POSITIVE: '#34d399',
  NEGATIVE: '#fb7185',
  NEUTRAL: '#60a5fa',
};

function hasWebGLSupport(): boolean {
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      canvas.getContext('webgl2') ??
      canvas.getContext('webgl') ??
      canvas.getContext('experimental-webgl'),
    );
  } catch {
    return false;
  }
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 900) + 10;
}

function resolveCssVarColor(host: HTMLElement | null, raw: string | undefined): string | null {
  if (!raw) return null;
  const m = /^var\(\s*(--[^,\s)]+)/u.exec(raw);
  if (!m?.[1]) return raw;
  if (!host) return null;
  try {
    return getComputedStyle(host).getPropertyValue(m[1]).trim() || null;
  } catch {
    return null;
  }
}

export function CharacterGalaxyView({
  graph,
  edges,
  visualEdges: providedVisualEdges,
  factionsByNode,
  avatarsByNode,
  nodeRadii,
  looksCountByNode,
  focusedNodes,
  focusedEdges,
  selectedId,
  selectedEdgeId = null,
  fullscreen = false,
  storageKey = 'hairuibo.galaxy3d.settings',
  centerRequest = null,
  fitRequestNonce = 0,
  breadcrumb,
  onSelect,
  onSelectEdge,
  onToggleFullscreen,
  onContextMenuTarget,
}: CharacterGalaxyViewProps): React.ReactElement {
  const webglReady = useMemo(() => hasWebGLSupport(), []);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<GalaxyRendererHost | null>(null);

  const [settings, setSettings] = useState<GalaxySettings>(() => {
    const loaded = loadGalaxySettings(storageKey);
    return { ...loaded, autoOrbit: false, idleDrift: false };
  });

  const [connectPath, setConnectPath] = useState<GalaxyConnectTwoPath | null>(null);
  const [focusedChainNodeId, setFocusedChainNodeId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [zoomPct, setZoomPct] = useState(100);
  const [labels, setLabels] = useState<readonly ProjectedLabelItem[]>([]);
  const [edgePills, setEdgePills] = useState<readonly ProjectedEdgePill[]>([]);

  const resolvedVisualEdges = useMemo(
    () => providedVisualEdges ?? buildVisualEdges(edges),
    [providedVisualEdges, edges],
  );

  const { allNodes, allLinks } = useMemo(() => {
    const basePlanets = computeGalaxyLayout(graph.nodes, nodeRadii, edges);
    const rankedByDegree = [...basePlanets].sort(
      (a, b) =>
        b.node.degree - a.node.degree ||
        a.node.name.localeCompare(b.node.name, 'zh-CN') ||
        a.node.id.localeCompare(b.node.id),
    );
    const rankMap = new Map(rankedByDegree.map((p, idx) => [p.node.id, idx]));

    const gNodes: GalaxyNode[] = basePlanets.map((p, idx) => {
      const rank = rankMap.get(p.node.id) ?? idx;
      const tier: GalaxyTier =
        rank === 0 || (p.node.degree >= 4 && rank < 4)
          ? 'CORE'
          : p.node.degree >= 2
            ? 'SUPPORT'
            : 'EXTRAS';
      const planetKind: GalaxyPlanetKind =
        rank === 0 && p.node.degree > 0
          ? 0
          : p.worldType === 'gas-giant'
            ? 1
            : p.worldType === 'terrestrial' || p.worldType === 'ice-giant'
              ? 2
              : 3;

      const fac = factionsByNode.get(p.node.id)?.[0] ?? null;
      const facCssColor = fac
        ? (resolveCssVarColor(stageRef.current, fac.color) ?? '#60a5fa')
        : null;

      return {
        id: p.node.id,
        name: p.node.name,
        roleLabel: p.node.roleLabel ?? null,
        degree: p.node.degree,
        tier,
        planetKind,
        radius: p.radius,
        hasRing: false,
        seed: hashSeed(p.node.id),
        axialTilt: p.axialTilt,
        spinSpeed: 0,
        factionId: fac?.id ?? null,
        factionName: fac?.name ?? null,
        factionColor: facCssColor,
        avatarUrl: avatarsByNode?.get(p.node.id) ?? null,
        lookCount: looksCountByNode?.get(p.node.id) ?? 1,
        isolated: p.node.degree <= 0 || Boolean(p.node.isolated),
      };
    });

    const gLinks: GalaxyLink[] = resolvedVisualEdges.map((ve) => ({
      id: ve.id,
      source: ve.from,
      target: ve.to,
      label: ve.primary.label,
      tone: ve.primary.tone,
      reciprocalLabel: ve.reciprocal?.label,
      edgeIds: ve.edgeIds,
      lane: ve.lane,
      lanes: ve.lanes,
    }));

    return { allNodes: gNodes, allLinks: gLinks };
  }, [
    graph.nodes,
    nodeRadii,
    edges,
    resolvedVisualEdges,
    factionsByNode,
    avatarsByNode,
    looksCountByNode,
  ]);

  const { effFocusedNodes, effFocusedEdges, tourPathIds } = useMemo(() => {
    if (!connectPath) {
      return { effFocusedNodes: focusedNodes, effFocusedEdges: focusedEdges, tourPathIds: null };
    }
    const pNodeSet = new Set(connectPath.nodeIds);
    const pEdgeSet = new Set<string>();
    for (const step of connectPath.steps) {
      const match = allLinks.find(
        (l) =>
          (l.source === step.fromId && l.target === step.toId) ||
          (l.source === step.toId && l.target === step.fromId),
      );
      match?.edgeIds.forEach((eid) => pEdgeSet.add(eid));
    }
    return { effFocusedNodes: pNodeSet, effFocusedEdges: pEdgeSet, tourPathIds: pNodeSet };
  }, [focusedNodes, focusedEdges, connectPath, allLinks]);

  const callbacksRef = useRef({
    allNodes,
    allLinks,
    onSelect,
    onSelectEdge,
    onContextMenuTarget,
  });
  callbacksRef.current = { allNodes, allLinks, onSelect, onSelectEdge, onContextMenuTarget };

  // Build & manage clean demand-driven Three.js GalaxyRendererHost
  useEffect(() => {
    if (!webglReady) return;
    const mountEl = mountRef.current;
    if (!mountEl) return;

    const rendererHost = new GalaxyRendererHost({
      host: mountEl,
      stageEl: stageRef.current,
      nodes: allNodes,
      links: allLinks,
      settings: BASE_GALAXY_SETTINGS,
      callbacks: {
        onSelectNode: (id) => {
          setConnectPath(null);
          setFocusedChainNodeId(null);
          if (!id) callbacksRef.current.onSelectEdge?.(null);
          callbacksRef.current.onSelect(id);
        },
        onSelectPair: (aId, bId) => {
          const path = computeShortestCharacterPath(
            callbacksRef.current.allNodes,
            callbacksRef.current.allLinks,
            aId,
            bId,
          );
          if (path) {
            setConnectPath(path);
            setFocusedChainNodeId(null);
            callbacksRef.current.onSelect(null);
            rendererHost.startConnectTour(path.nodeIds);
          } else {
            rendererHost.flyToPair(aId, bId);
          }
        },
        onHoverNode: (id) => setHoveredId(id),
        onSpreadChange: (pct) => setZoomPct(pct),
        onContextMenuNode: (target, cx, cy) => {
          callbacksRef.current.onContextMenuTarget?.(target, cx, cy);
        },
        onHudFrame: (frame) => {
          setLabels(frame.labels);
          setEdgePills(frame.edgePills);
        },
      },
    });
    hostRef.current = rendererHost;

    return () => {
      rendererHost.dispose();
      hostRef.current = null;
    };
  }, [webglReady, allNodes, allLinks]);

  useEffect(() => {
    hostRef.current?.applySettings(settings);
  }, [settings]);

  useEffect(() => {
    hostRef.current?.setSelectionAndFocus({
      selectedId,
      selectedEdgeId,
      focusedNodes: effFocusedNodes,
      focusedEdges: effFocusedEdges,
      tourPathIds,
    });
  }, [selectedId, selectedEdgeId, effFocusedNodes, effFocusedEdges, tourPathIds]);

  useEffect(() => {
    if (centerRequest) hostRef.current?.flyToNode(centerRequest.id);
  }, [centerRequest]);

  const prevFitRef = useRef(fitRequestNonce);
  useEffect(() => {
    if (fitRequestNonce !== prevFitRef.current) {
      prevFitRef.current = fitRequestNonce;
      hostRef.current?.flyToOverview();
    }
  }, [fitRequestNonce]);

  useEffect(() => {
    if (!webglReady) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'Escape') {
        setConnectPath(null);
        setFocusedChainNodeId(null);
        onSelectEdge?.(null);
        onSelect(null);
        return;
      }
      const k = event.key.toLowerCase();
      if (k === 'r') {
        hostRef.current?.flyToOverview();
      } else if (k === 'f' && selectedId) {
        hostRef.current?.flyToNode(selectedId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [webglReady, selectedId, onSelect, onSelectEdge]);

  const handleToggleTheme = (): void => {
    setSettings((prev) => {
      const next: GalaxySettings = {
        ...prev,
        themeMode: prev.themeMode === 'ink-paper' ? 'deep-space' : 'ink-paper',
      };
      saveGalaxySettings(storageKey, next);
      return next;
    });
  };

  const handleStartConnect = (path: GalaxyConnectTwoPath): void => {
    setConnectPath(path);
    setFocusedChainNodeId(null);
    hostRef.current?.startConnectTour(path.nodeIds);
  };

  const handleClearConnect = (): void => {
    setConnectPath(null);
    setFocusedChainNodeId(null);
    hostRef.current?.flyToOverview();
  };

  const isInk = settings.themeMode === 'ink-paper';

  if (!webglReady) {
    return (
      <div
        className={`rg-stage gx-galaxy-stage${isInk ? ' is-ink-paper' : ''}`}
        ref={stageRef}
        data-od-id="rg-galaxy-space"
      >
        {breadcrumb}
        <div className="rg-galaxy-fallback" role="group" aria-label="3D 角色关系视图">
          {allNodes.map((node) => {
            const sel = selectedId === node.id;
            return (
              <button
                key={node.id}
                type="button"
                className={`rg-node rg-galaxy-fallback-orb${sel ? ' is-selected' : ''}`}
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
      className={`rg-stage rg-galaxy-stage gx-galaxy-stage${isInk ? ' is-ink-paper' : ''}`}
      ref={stageRef}
      data-od-id="rg-galaxy-space"
    >
      {breadcrumb}
      <div ref={mountRef} className="gx-galaxy-mount" />

      <div className="gx-labels-layer" aria-hidden="true">
        {edgePills.map((pill) => (
          <span
            key={pill.id}
            className="gx-edge-pill"
            style={{
              transform: `translate3d(${pill.x}px, ${pill.y}px, 0) translate(-50%, -50%)`,
              borderColor: pill.toneColor,
            }}
          >
            {pill.text}
          </span>
        ))}
        {labels.map((lbl) => (
          <span
            key={lbl.id}
            className={`gx-node-label${lbl.active ? ' is-active' : ''}${lbl.dimmed ? ' is-dim' : ''}`}
            data-node={lbl.name}
            style={{
              opacity: lbl.opacity,
              transform: `translate3d(${lbl.x}px, ${lbl.y}px, 0) translate(-50%, 0) scale(${lbl.scale.toFixed(2)})`,
            }}
          >
            {lbl.avatarUrl && <img src={lbl.avatarUrl} alt="" className="gx-node-label-avatar" />}
            <span>{lbl.name}</span>
            {lbl.relationTag && (
              <em
                className="gx-node-rel-tag"
                style={{ borderColor: lbl.relationTag.color, color: lbl.relationTag.color }}
              >
                {lbl.relationTag.text}
              </em>
            )}
          </span>
        ))}
      </div>

      <GalaxySearchAndTourBar
        nodes={allNodes}
        links={allLinks}
        connectPath={connectPath}
        focusedChainNodeId={focusedChainNodeId}
        themeMode={settings.themeMode}
        onToggleTheme={handleToggleTheme}
        onFlyToNode={(id) => {
          setFocusedChainNodeId(id);
          onSelect(id);
          hostRef.current?.flyToNode(id);
        }}
        onResetOverview={() => {
          setConnectPath(null);
          setFocusedChainNodeId(null);
          onSelect(null);
          hostRef.current?.flyToOverview();
        }}
        onStartConnect={handleStartConnect}
        onReframeConnect={() => {
          if (!connectPath) return;
          setFocusedChainNodeId(null);
          onSelect(null);
          hostRef.current?.reframeConnectPath(connectPath.nodeIds);
        }}
        onClearConnect={handleClearConnect}
      />

      <div className="rg-legend" aria-label="图例与操作提示">
        <span className="rg-legend-item">
          <i style={{ background: TONE_CSS['POSITIVE'] }} />
          正向
        </span>
        <span className="rg-legend-item">
          <i style={{ background: TONE_CSS['NEGATIVE'] }} />
          对立
        </span>
        <span className="rg-legend-item">
          <i style={{ background: TONE_CSS['NEUTRAL'] }} />
          中性
        </span>
        <span className="rg-legend-sep" aria-hidden="true">
          ·
        </span>
        <span className="rg-gestures-inline">滚轮拉开星距 · 拖拽旋转 · Ctrl+点击查两人关系</span>
      </div>

      <div className="rg-view-tools" role="group" aria-label="图谱视角">
        <button
          type="button"
          aria-label="收拢星距"
          title="收拢星距"
          onClick={() => hostRef.current?.nudgeZoom(1.25)}
        >
          <Icon name="minus" size={14} />
        </button>
        <span className="rg-zoom-pct" aria-label="当前星距比例">
          {zoomPct}%
        </span>
        <button
          type="button"
          aria-label="拉开星距"
          title="拉开星距"
          onClick={() => hostRef.current?.nudgeZoom(0.8)}
        >
          <Icon name="plus" size={14} />
        </button>
        <span className="rg-view-sep" aria-hidden="true" />
        <button
          type="button"
          className="rg-fit"
          onClick={() => hostRef.current?.flyToOverview()}
          title="适合画布 (R)"
        >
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

      {hoveredId && !selectedId && (
        <span className="sr-only">{allNodes.find((n) => n.id === hoveredId)?.name}</span>
      )}
    </div>
  );
}
