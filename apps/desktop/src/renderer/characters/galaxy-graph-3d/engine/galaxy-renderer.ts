import { Color, Raycaster, Scene, SRGBColorSpace, Vector2, WebGLRenderer } from 'three';
import {
  createGalaxyPhysicsState,
  stepGalaxyPhysics,
  type PhysicsLinkInput,
  type PhysicsNodeInput,
} from '../galaxy-physics';
import type { GalaxyLink, GalaxyNode, GalaxySettings } from '../types';
import { GalaxyBackdropLayers } from './backdrop-layers';
import { CinematicCameraController } from './cinematic-camera';
import { FilamentLinksLayer } from './filament-links-layer';
import {
  projectActiveEdgePills,
  projectGalaxyLabels,
  type ProjectedEdgePill,
  type ProjectedLabelItem,
} from './label-lod-overlay';
import { PlanetInstancedLayer } from './planet-instanced-layer';

export interface GalaxyRendererCallbacks {
  readonly onSelectNode: (id: string | null) => void;
  readonly onSelectPair?: (aId: string, bId: string) => void;
  readonly onHoverNode: (id: string | null) => void;
  readonly onSpreadChange?: (spreadPct: number) => void;
  readonly onContextMenuNode: (
    target: { kind: 'node'; nodeId: string } | { kind: 'canvas' },
    clientX: number,
    clientY: number,
  ) => void;
  readonly onHudFrame: (frame: {
    labels: readonly ProjectedLabelItem[];
    edgePills: readonly ProjectedEdgePill[];
  }) => void;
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

/**
 * Pure demand-driven 3D renderer:
 * - Zero post-processing Bloom blur, clean antialias WebGLRenderer
 * - Zero continuous RAF loop when idle (0% GPU/CPU when static)
 * - Wheel executes Semantic Spread Scaling (spreadFactor 0.45..5.0) while planets stay Screen-Space clamped
 */
export class GalaxyRendererHost {
  private readonly host: HTMLElement;
  private readonly stageEl: HTMLElement | null;
  private readonly nodes: readonly GalaxyNode[];
  private readonly links: readonly GalaxyLink[];
  private readonly nodeIndexById: Map<string, number>;
  private readonly neighborsByIndex: Map<number, number[]>;
  private readonly topCoreIds: Set<string>;
  private readonly callbacks: GalaxyRendererCallbacks;

  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private readonly cameraCtrl: CinematicCameraController;
  private readonly backdrop: GalaxyBackdropLayers;
  private readonly planetLayer: PlanetInstancedLayer;
  private readonly filamentLayer: FilamentLinksLayer;

  private readonly basePositions: Float32Array;
  private readonly spreadPositions: Float32Array;
  private spreadFactor = 1.0;
  private settings: GalaxySettings;

  private currentW = 0;
  private currentH = 0;
  private hoveredId: string | null = null;
  private selectedId: string | null = null;
  private selectedEdgeId: string | null = null;
  private focusedNodes: ReadonlySet<string> | null = null;
  private focusedEdges: ReadonlySet<string> | null = null;
  private tourPathIds: ReadonlySet<string> | null = null;

  private rafId = 0;
  private renderScheduled = false;
  private pausedByVisibility = false;
  private contextLost = false;
  private disposed = false;

  private readonly resizeObserver: ResizeObserver | null;
  private readonly intersectionObserver: IntersectionObserver | null;
  private readonly raycaster = new Raycaster();
  private readonly pointerNdc = new Vector2();
  private downX = 0;
  private downY = 0;

  private readonly onResizeBound: () => void;
  private readonly onVisibilityBound: () => void;
  private readonly onContextLostBound: (e: Event) => void;
  private readonly onContextRestoredBound: () => void;
  private readonly onWheelBound: (e: WheelEvent) => void;
  private readonly onPointerDownBound: (e: PointerEvent) => void;
  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onPointerUpBound: (e: PointerEvent) => void;
  private readonly onContextMenuBound: (e: MouseEvent) => void;

  constructor(options: {
    host: HTMLElement;
    stageEl: HTMLElement | null;
    nodes: readonly GalaxyNode[];
    links: readonly GalaxyLink[];
    settings: GalaxySettings;
    callbacks: GalaxyRendererCallbacks;
  }) {
    const { nodes, links } = options;
    this.host = options.host;
    this.stageEl = options.stageEl;
    this.nodes = nodes;
    this.links = links;
    this.settings = options.settings;
    this.callbacks = options.callbacks;

    this.nodeIndexById = new Map(nodes.map((n, i) => [n.id, i]));
    this.neighborsByIndex = new Map();
    for (const link of links) {
      const a = this.nodeIndexById.get(link.source);
      const b = this.nodeIndexById.get(link.target);
      if (a === undefined || b === undefined) continue;
      const listA = this.neighborsByIndex.get(a) ?? [];
      listA.push(b);
      this.neighborsByIndex.set(a, listA);
      const listB = this.neighborsByIndex.get(b) ?? [];
      listB.push(a);
      this.neighborsByIndex.set(b, listB);
    }

    const sortedCore = [...nodes]
      .sort((a, b) => b.degree - a.degree || a.name.localeCompare(b.name, 'zh-CN'))
      .slice(0, 8)
      .map((n) => n.id);
    this.topCoreIds = new Set(sortedCore);

    this.basePositions = new Float32Array(Math.max(1, nodes.length) * 3);
    this.spreadPositions = new Float32Array(Math.max(1, nodes.length) * 3);

    this.currentW = Math.max(320, this.host.clientWidth || 900);
    this.currentH = Math.max(240, this.host.clientHeight || 560);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer = new WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(dpr);
    // CRITICAL: updateStyle = false keeps CSS layout 100% intact across inspector open/close!
    this.renderer.setSize(this.currentW, this.currentH, false);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.domElement.className = 'rg-galaxy-canvas';
    this.renderer.domElement.setAttribute('aria-label', '3D 角色关系视图');
    this.host.appendChild(this.renderer.domElement);

    this.scene = new Scene();
    this.cameraCtrl = new CinematicCameraController(
      this.currentW,
      this.currentH,
      this.renderer.domElement,
      () => this.requestRender(),
    );

    this.backdrop = new GalaxyBackdropLayers(this.settings);
    this.planetLayer = new PlanetInstancedLayer(nodes, this.settings, () => this.requestRender());
    this.filamentLayer = new FilamentLinksLayer(nodes, links, this.settings);
    this.scene.add(this.backdrop.group, this.filamentLayer.group, this.planetLayer.group);

    this.solveLayoutSync();
    this.applySettings(this.settings);
    this.cameraCtrl.flyToOverview(
      this.spreadPositions,
      this.nodes.length,
      prefersReducedMotion(),
      true,
    );

    // Events & observers
    this.onResizeBound = () => this.syncSize();
    this.onVisibilityBound = () => {
      this.pausedByVisibility = document.hidden;
      if (!this.pausedByVisibility) this.requestRender();
    };
    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
    };
    this.onContextRestoredBound = () => {
      this.contextLost = false;
      this.syncSize();
      this.requestRender();
    };

    this.onWheelBound = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      this.setSpreadFactor(this.spreadFactor * factor);
    };

    const hitTest = (clientX: number, clientY: number): string | null => {
      const rect = this.renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointerNdc, this.cameraCtrl.camera);
      const hitIdx = this.planetLayer.hitTest(this.raycaster);
      return hitIdx >= 0 ? (this.nodes[hitIdx]?.id ?? null) : null;
    };

    this.onPointerDownBound = (e: PointerEvent) => {
      this.downX = e.clientX;
      this.downY = e.clientY;
    };
    this.onPointerMoveBound = (e: PointerEvent) => {
      const hit = hitTest(e.clientX, e.clientY);
      if (hit !== this.hoveredId) {
        this.hoveredId = hit;
        this.callbacks.onHoverNode(hit);
        this.requestRender();
      }
      this.renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
    };
    this.onPointerUpBound = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > 5) return;
      const hit = hitTest(e.clientX, e.clientY);
      if (
        hit &&
        (e.ctrlKey || e.metaKey || e.shiftKey) &&
        this.selectedId &&
        this.selectedId !== hit &&
        this.callbacks.onSelectPair
      ) {
        this.callbacks.onSelectPair(this.selectedId, hit);
        return;
      }
      this.callbacks.onSelectNode(hit === this.selectedId ? null : hit);
    };
    this.onContextMenuBound = (e: MouseEvent) => {
      e.preventDefault();
      const hit = hitTest(e.clientX, e.clientY);
      if (hit) {
        this.callbacks.onContextMenuNode({ kind: 'node', nodeId: hit }, e.clientX, e.clientY);
      } else {
        this.callbacks.onContextMenuNode({ kind: 'canvas' }, e.clientX, e.clientY);
      }
    };

    const canvas = this.renderer.domElement;
    canvas.addEventListener('wheel', this.onWheelBound, { passive: false });
    canvas.addEventListener('pointerdown', this.onPointerDownBound);
    canvas.addEventListener('pointermove', this.onPointerMoveBound);
    canvas.addEventListener('pointerup', this.onPointerUpBound);
    canvas.addEventListener('contextmenu', this.onContextMenuBound);
    canvas.addEventListener('webglcontextlost', this.onContextLostBound);
    canvas.addEventListener('webglcontextrestored', this.onContextRestoredBound);
    window.addEventListener('resize', this.onResizeBound);
    document.addEventListener('visibilitychange', this.onVisibilityBound);

    this.resizeObserver =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.syncSize());
    this.resizeObserver?.observe(this.host);
    if (this.stageEl) this.resizeObserver?.observe(this.stageEl);

    this.intersectionObserver =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            const visible = entries.some((entry) => entry.isIntersecting);
            this.pausedByVisibility = !visible || document.hidden;
            if (!this.pausedByVisibility) this.requestRender();
          });
    this.intersectionObserver?.observe(this.host);

    this.requestRender();
  }

  private solveLayoutSync(): void {
    const physicsNodes: PhysicsNodeInput[] = this.nodes.map((n) => ({
      id: n.id,
      degree: n.degree,
      tier: n.tier,
      radius: n.radius,
    }));
    const physicsLinks: PhysicsLinkInput[] = [];
    for (const l of this.links) {
      const s = this.nodeIndexById.get(l.source);
      const t = this.nodeIndexById.get(l.target);
      if (s !== undefined && t !== undefined) {
        physicsLinks.push({ sourceIndex: s, targetIndex: t });
      }
    }

    const st = createGalaxyPhysicsState(
      physicsNodes,
      physicsLinks,
      {
        repulsion: this.settings.repulsion,
        linkDistance: this.settings.linkDistance,
        linkStrength: this.settings.linkStrength,
        centerPull: this.settings.centerPull,
        flatten: this.settings.flatten,
        orbitStrength: this.settings.orbitStrength,
      },
      false,
    );
    for (let s = 0; s < 65; s += 1) {
      stepGalaxyPhysics(st);
    }
    this.basePositions.set(st.positions);
    this.recomputeSpreadPositions();
  }

  private recomputeSpreadPositions(): void {
    for (let i = 0; i < this.basePositions.length; i += 1) {
      this.spreadPositions[i] = this.basePositions[i]! * this.spreadFactor;
    }
  }

  setSpreadFactor(nextFactor: number): void {
    const clamped = Math.max(0.45, Math.min(5.0, nextFactor));
    if (Math.abs(clamped - this.spreadFactor) < 1e-3) return;
    this.spreadFactor = clamped;
    this.recomputeSpreadPositions();
    this.callbacks.onSpreadChange?.(Math.round(clamped * 100));
    this.requestRender();
  }

  applySettings(next: GalaxySettings): void {
    this.settings = next;
    const isLight = next.themeMode === 'ink-paper';
    this.scene.background = new Color(isLight ? '#f6f7f9' : '#111318');
    this.backdrop.applySettings(next);
    this.planetLayer.applySettings(next);
    this.filamentLayer.applySettings(next);
    this.requestRender();
  }

  setSelectionAndFocus(options: {
    selectedId: string | null;
    selectedEdgeId: string | null;
    focusedNodes: ReadonlySet<string> | null;
    focusedEdges: ReadonlySet<string> | null;
    tourPathIds: ReadonlySet<string> | null;
  }): void {
    const prevSel = this.selectedId;
    this.selectedId = options.selectedId;
    this.selectedEdgeId = options.selectedEdgeId;
    this.focusedNodes = options.focusedNodes;
    this.focusedEdges = options.focusedEdges;
    this.tourPathIds = options.tourPathIds;

    if (options.selectedId && options.selectedId !== prevSel) {
      this.flyToNode(options.selectedId);
    } else if (!options.selectedId && prevSel !== null && !options.tourPathIds) {
      this.flyToOverview();
    }
    this.requestRender();
  }

  flyToNode(id: string): void {
    const idx = this.nodeIndexById.get(id);
    if (idx === undefined) return;
    this.cameraCtrl.flyToNode(
      this.spreadPositions,
      idx,
      this.neighborsByIndex.get(idx) ?? [],
      prefersReducedMotion(),
    );
  }

  flyToPair(aId: string, bId: string): void {
    const ia = this.nodeIndexById.get(aId);
    const ib = this.nodeIndexById.get(bId);
    if (ia === undefined || ib === undefined) return;
    this.cameraCtrl.flyToPairSideOn(this.spreadPositions, ia, ib, prefersReducedMotion());
  }

  startConnectTour(nodeIds: readonly string[]): void {
    const indices = nodeIds
      .map((id) => this.nodeIndexById.get(id))
      .filter((idx): idx is number => idx !== undefined);
    this.cameraCtrl.flyToPathOverview(this.spreadPositions, indices, prefersReducedMotion());
  }

  reframeConnectPath(nodeIds: readonly string[]): void {
    this.startConnectTour(nodeIds);
  }

  flyToOverview(): void {
    this.cameraCtrl.flyToOverview(this.spreadPositions, this.nodes.length, prefersReducedMotion());
  }

  nudgeZoom(factor: number): void {
    // factor < 1 means zoom in button (+) -> widen star spacing
    this.setSpreadFactor(factor < 1 ? this.spreadFactor * 1.18 : this.spreadFactor * 0.84);
  }

  syncSize(): void {
    const w = Math.round(this.host.clientWidth);
    const h = Math.round(this.host.clientHeight);
    if (w <= 0 || h <= 0) return;
    if (w === this.currentW && h === this.currentH) return;
    this.currentW = w;
    this.currentH = h;
    this.cameraCtrl.setAspect(w, h);
    this.renderer.setSize(w, h, false);
    this.requestRender();
  }

  requestRender(): void {
    if (this.disposed || this.renderScheduled) return;
    this.renderScheduled = true;
    this.rafId = requestAnimationFrame((now) => this.renderOnce(now));
  }

  private renderOnce(now: number): void {
    this.renderScheduled = false;
    if (this.disposed || this.pausedByVisibility || this.contextLost) return;

    this.syncSize();
    const stillAnimating = this.cameraCtrl.step(now);

    let effNodes = this.focusedNodes;
    let effEdges = this.focusedEdges;
    if (effNodes === null && effEdges === null && this.hoveredId) {
      const nSet = new Set<string>([this.hoveredId]);
      const eSet = new Set<string>();
      for (const l of this.links) {
        if (l.source === this.hoveredId || l.target === this.hoveredId) {
          nSet.add(l.source);
          nSet.add(l.target);
          l.edgeIds.forEach((eid) => eSet.add(eid));
        }
      }
      effNodes = nSet;
      effEdges = eSet;
    }

    const hoveredIdx = this.hoveredId ? (this.nodeIndexById.get(this.hoveredId) ?? -1) : -1;
    this.planetLayer.setFocusState(effNodes, this.selectedId, this.hoveredId);
    this.planetLayer.updateMatrices(
      this.spreadPositions,
      this.cameraCtrl.camera,
      this.currentH,
      hoveredIdx,
    );

    this.filamentLayer.setFocusState(effEdges, this.selectedEdgeId);
    this.filamentLayer.updateGeometry(this.spreadPositions);

    this.renderer.render(this.scene, this.cameraCtrl.camera);

    const labels = projectGalaxyLabels({
      nodes: this.nodes,
      links: this.links,
      positions: this.spreadPositions,
      camera: this.cameraCtrl.camera,
      width: this.currentW,
      height: this.currentH,
      overviewDist: this.cameraCtrl.getOverviewDistance(),
      labelDensity: 0.9,
      selectedId: this.selectedId,
      hoveredId: this.hoveredId,
      focusedIds: effNodes,
      tourPathIds: this.tourPathIds,
      topCoreIds: this.topCoreIds,
      showOrphans: true,
    });

    const edgePills = projectActiveEdgePills({
      links: this.links,
      linkMidpoints: this.filamentLayer.linkMidpoints,
      camera: this.cameraCtrl.camera,
      width: this.currentW,
      height: this.currentH,
      selectedId: this.selectedId,
      hoveredId: this.hoveredId,
      selectedEdgeId: this.selectedEdgeId,
      tourPathIds: this.tourPathIds,
    });

    this.callbacks.onHudFrame({ labels, edgePills });

    if (stillAnimating) {
      this.requestRender();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);

    this.resizeObserver?.disconnect();
    this.intersectionObserver?.disconnect();
    window.removeEventListener('resize', this.onResizeBound);
    document.removeEventListener('visibilitychange', this.onVisibilityBound);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('wheel', this.onWheelBound);
    canvas.removeEventListener('pointerdown', this.onPointerDownBound);
    canvas.removeEventListener('pointermove', this.onPointerMoveBound);
    canvas.removeEventListener('pointerup', this.onPointerUpBound);
    canvas.removeEventListener('contextmenu', this.onContextMenuBound);
    canvas.removeEventListener('webglcontextlost', this.onContextLostBound);
    canvas.removeEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.cameraCtrl.dispose();
    this.backdrop.dispose();
    this.planetLayer.dispose();
    this.filamentLayer.dispose();
    this.renderer.dispose();
    canvas.remove();
  }
}
