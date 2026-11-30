import { graphBounds, type GraphEdge, type GraphNode } from './graph-layout';

export type GraphMode = '2D' | '3D';

export interface GraphView {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly yaw: number;
  readonly pitch: number;
}

export interface GraphViewport {
  readonly width: number;
  readonly height: number;
}

export interface ProjectedNode extends GraphNode {
  readonly depth: number;
  readonly scale: number;
}

export const DEFAULT_VIEW: GraphView = { x: 0, y: 0, zoom: 1, yaw: -0.38, pitch: 0.25 };
export const MIN_ZOOM = 0.4;
export const MAX_ZOOM = 10;
export const MIN_PITCH = -1.35;
export const MAX_PITCH = 1.35;

export function clampPitch(pitch: number): number {
  return Math.max(MIN_PITCH, Math.min(MAX_PITCH, pitch));
}

export function nodeRadiusForDegree(degree: number): number {
  return Math.min(26, 20 + Math.floor(Math.sqrt(Math.max(0, degree)) * 2));
}

const LEAD_ROLE_PATTERN = /主角|主演|男主|女主/u;

/**
 * Computes three-tier node radii (`28` lead/top-hub, `22` supporting `degree >= 2`, `18` minor).
 */
export function computeNodeRadii(nodes: readonly GraphNode[]): Map<string, number> {
  const topHubs = new Set(
    [...nodes]
      .filter((n) => n.degree >= 3)
      .sort((a, b) => b.degree - a.degree || a.id.localeCompare(b.id))
      .slice(0, 3)
      .map((n) => n.id),
  );

  const radii = new Map<string, number>();
  for (const node of nodes) {
    const isLeadRole = Boolean(node.roleLabel && LEAD_ROLE_PATTERN.test(node.roleLabel));
    if (isLeadRole || topHubs.has(node.id)) {
      radii.set(node.id, 28);
    } else if (node.degree >= 2) {
      radii.set(node.id, 22);
    } else {
      radii.set(node.id, 18);
    }
  }
  return radii;
}

export function graphFitScale(
  nodes: readonly GraphNode[],
  viewport: GraphViewport,
  mode: GraphMode,
): number {
  const bounds = graphBounds(nodes);
  const spatial = mode === '3D';
  const extent = Math.hypot(bounds.width, bounds.height, 190);
  const fit = Math.min(
    (viewport.width - 96) / Math.max(1, spatial ? extent : bounds.width),
    (viewport.height - 108) / Math.max(1, spatial ? extent : bounds.height),
    1.55,
  );
  return Math.max(0.04, fit);
}

export function screenDeltaToWorldDelta(
  dx: number,
  dy: number,
  nodes: readonly GraphNode[],
  viewport: GraphViewport,
  view: GraphView,
): { readonly dx: number; readonly dy: number } {
  const scale = graphFitScale(nodes, viewport, '2D') * view.zoom;
  return {
    dx: dx / Math.max(0.04, scale),
    dy: dy / Math.max(0.04, scale),
  };
}

export function centerViewOnNode(
  nodeId: string,
  nodes: readonly GraphNode[],
  viewport: GraphViewport,
  view: GraphView,
  mode: GraphMode,
): GraphView {
  const projected = projectGraph(nodes, viewport, { ...view, x: 0, y: 0 }, mode);
  const target = projected.find((n) => n.id === nodeId);
  if (!target) return view;
  return {
    ...view,
    x: viewport.width / 2 - target.x,
    y: viewport.height / 2 - target.y,
  };
}

export function zoomGraph(
  view: GraphView,
  factor: number,
  anchorX = view.x,
  anchorY = view.y,
): GraphView {
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.zoom * factor));
  if (zoom === view.zoom) return view;
  const ratio = zoom / view.zoom;
  return {
    ...view,
    zoom,
    x: anchorX + (view.x - anchorX) * ratio,
    y: anchorY + (view.y - anchorY) * ratio,
  };
}

export function projectGraph(
  nodes: readonly GraphNode[],
  viewport: GraphViewport,
  view: GraphView,
  mode: GraphMode,
): ProjectedNode[] {
  const bounds = graphBounds(nodes);
  const centerX = bounds.left + bounds.width / 2;
  const centerY = bounds.top + bounds.height / 2;
  const spatial = mode === '3D';
  const sinYaw = Math.sin(view.yaw);
  const cosYaw = Math.cos(view.yaw);
  const sinPitch = Math.sin(view.pitch);
  const cosPitch = Math.cos(view.pitch);
  const extent = Math.hypot(bounds.width, bounds.height, 190);
  const camera = extent * 2.15;
  const fit = Math.min(
    (viewport.width - 96) / Math.max(1, spatial ? extent : bounds.width),
    (viewport.height - 108) / Math.max(1, spatial ? extent : bounds.height),
    1.55,
  );
  const scale = Math.max(0.04, fit) * view.zoom;

  return nodes.map((node) => {
    const x = node.x - centerX;
    const y = node.y - centerY;
    const turnedZ = -x * sinYaw + node.z * cosYaw;
    const depth = spatial ? y * sinPitch + turnedZ * cosPitch : 0;
    const projection = camera / (camera - depth);
    return {
      ...node,
      x:
        viewport.width / 2 +
        view.x +
        (spatial ? x * cosYaw + node.z * sinYaw : x) * projection * scale,
      y:
        viewport.height / 2 +
        view.y +
        (spatial ? y * cosPitch - turnedZ * sinPitch : y) * projection * scale,
      depth,
      scale: spatial ? Math.max(0.8, Math.min(1.15, 0.92 * projection)) : 1,
    };
  });
}

export function edgeCurve(
  from: ProjectedNode,
  to: ProjectedNode,
  edge: GraphEdge,
  radii?: { readonly fromRadius?: number; readonly toRadius?: number },
): {
  path: string;
  x: number;
  y: number;
} | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const startRadius = (radii?.fromRadius ?? 21) * from.scale;
  const endRadius = (radii?.toRadius ?? 25) * to.scale;
  if (length < startRadius + endRadius + 8) return null;

  // Assign lanes against the same orientation for both travel directions.
  const lane = (edge.lane - (edge.lanes - 1) / 2) * (edge.from < edge.to ? 1 : -1);
  const offset = lane * Math.min(52, length * 0.27);
  const cx = (from.x + to.x) / 2 - (dy * offset) / length;
  const cy = (from.y + to.y) / 2 + (dx * offset) / length;
  const startTangent = Math.max(1, Math.hypot(cx - from.x, cy - from.y));
  const endTangent = Math.max(1, Math.hypot(cx - to.x, cy - to.y));
  const sx = from.x + ((cx - from.x) * startRadius) / startTangent;
  const sy = from.y + ((cy - from.y) * startRadius) / startTangent;
  const ex = to.x + ((cx - to.x) * endRadius) / endTangent;
  const ey = to.y + ((cy - to.y) * endRadius) / endTangent;
  const t = 0.5 + Math.max(-2, Math.min(2, lane)) * 0.13;
  const startWeight = (1 - t) ** 2;
  const controlWeight = 2 * t * (1 - t);
  const endWeight = t ** 2;
  return {
    path: `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`,
    x: startWeight * sx + controlWeight * cx + endWeight * ex,
    y: startWeight * sy + controlWeight * cy + endWeight * ey,
  };
}

export interface VisualCurveGeometry {
  readonly path: string;
  readonly x: number;
  readonly y: number;
  readonly nx: number;
  readonly ny: number;
  readonly pointAt: (t: number) => { readonly x: number; readonly y: number };
}

export function visualEdgeCurve(
  from: ProjectedNode,
  to: ProjectedNode,
  lane: number,
  lanes: number,
  radii?: { readonly fromRadius?: number; readonly toRadius?: number },
): VisualCurveGeometry | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const startRadius = (radii?.fromRadius ?? 22) * from.scale;
  const endRadius = (radii?.toRadius ?? 22) * to.scale;
  if (length < startRadius + endRadius + 8) return null;

  const centeredLane = (lane - (lanes - 1) / 2) * (from.id < to.id ? 1 : -1);
  const offset = lanes === 1 ? 0 : centeredLane * Math.min(54, length * 0.28);
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  const cx = (from.x + to.x) / 2 + nx * offset;
  const cy = (from.y + to.y) / 2 + ny * offset;

  const startTangent = Math.max(1, Math.hypot(cx - from.x, cy - from.y));
  const endTangent = Math.max(1, Math.hypot(cx - to.x, cy - to.y));
  const sx = from.x + ((cx - from.x) * startRadius) / startTangent;
  const sy = from.y + ((cy - from.y) * startRadius) / startTangent;
  const ex = to.x + ((cx - to.x) * endRadius) / endTangent;
  const ey = to.y + ((cy - to.y) * endRadius) / endTangent;

  const pointAt = (t: number): { readonly x: number; readonly y: number } => {
    const u = 1 - t;
    return {
      x: u * u * sx + 2 * u * t * cx + t * t * ex,
      y: u * u * sy + 2 * u * t * cy + t * t * ey,
    };
  };
  const mid = pointAt(0.5);
  return {
    path: `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`,
    x: mid.x,
    y: mid.y,
    nx,
    ny,
    pointAt,
  };
}
