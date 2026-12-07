import { PerspectiveCamera, Vector3 } from 'three';
import type { GalaxyLink, GalaxyNode } from '../types';

export interface ProjectedLabelItem {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly opacity: number;
  readonly active: boolean;
  readonly dimmed: boolean;
  readonly avatarUrl: string | null;
  readonly relationTag?: {
    readonly text: string;
    readonly color: string;
  };
}

export interface ProjectedEdgePill {
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly toneColor: string;
}

const TONE_CSS: Readonly<Record<GalaxyLink['tone'], string>> = {
  POSITIVE: '#34d399',
  NEGATIVE: '#fb7185',
  NEUTRAL: '#7aa2f7',
};

const _proj = new Vector3();

function summarizeLinkPair(
  anchorId: string,
  otherId: string,
  links: readonly GalaxyLink[],
): { readonly text: string; readonly color: string } | undefined {
  const parts: string[] = [];
  let toneColor = TONE_CSS.NEUTRAL;
  let pickedColor = false;

  for (const link of links) {
    if (link.source === anchorId && link.target === otherId) {
      if (!pickedColor) {
        toneColor = TONE_CSS[link.tone];
        pickedColor = true;
      }
      if (link.reciprocalLabel) {
        if (link.reciprocalLabel.trim() === link.label.trim()) {
          parts.push(`⇄ ${link.label.trim()}`);
        } else {
          parts.push(`→ ${link.label.trim()}`, `← ${link.reciprocalLabel.trim()}`);
        }
      } else {
        parts.push(`→ ${link.label.trim()}`);
      }
    } else if (link.target === anchorId && link.source === otherId) {
      if (!pickedColor) {
        toneColor = TONE_CSS[link.tone];
        pickedColor = true;
      }
      if (link.reciprocalLabel) {
        if (link.reciprocalLabel.trim() === link.label.trim()) {
          parts.push(`⇄ ${link.label.trim()}`);
        } else {
          parts.push(`→ ${link.reciprocalLabel.trim()}`, `← ${link.label.trim()}`);
        }
      } else {
        parts.push(`← ${link.label.trim()}`);
      }
    }
  }
  if (parts.length === 0) return undefined;
  let text = parts.join(' · ');
  const letters = Array.from(text);
  if (letters.length > 16) text = `${letters.slice(0, 15).join('')}…`;
  return { text, color: toneColor };
}

/**
 * Projects 3D planet centers into screen coordinates with distance-based LOD and
 * 2D screen-space grid collision culling so labels never stack on top of each other.
 */
export function projectGalaxyLabels(options: {
  readonly nodes: readonly GalaxyNode[];
  readonly links: readonly GalaxyLink[];
  readonly positions: Float32Array;
  readonly camera: PerspectiveCamera;
  readonly width: number;
  readonly height: number;
  readonly overviewDist: number;
  readonly labelDensity: number;
  readonly selectedId: string | null;
  readonly hoveredId: string | null;
  readonly focusedIds: ReadonlySet<string> | null;
  readonly tourPathIds: ReadonlySet<string> | null;
  readonly topCoreIds: ReadonlySet<string>;
  readonly showOrphans: boolean;
}): ProjectedLabelItem[] {
  const {
    nodes,
    links,
    positions,
    camera,
    width,
    height,
    overviewDist,
    labelDensity,
    selectedId,
    hoveredId,
    focusedIds,
    tourPathIds,
    topCoreIds,
    showOrphans,
  } = options;

  if (width <= 0 || height <= 0 || nodes.length === 0) return [];
  const anchorId = hoveredId ?? selectedId;

  interface Candidate {
    readonly priority: number;
    readonly camDist: number;
    readonly item: ProjectedLabelItem;
  }

  const candidates: Candidate[] = [];
  const maxDistForMinor = overviewDist * (0.45 + labelDensity * 0.95);

  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    if (!showOrphans && node.isolated && node.id !== selectedId) continue;

    const ix = i * 3;
    const wx = positions[ix]!;
    const wy = positions[ix + 1]! - node.radius * 1.38;
    const wz = positions[ix + 2]!;

    _proj.set(wx, wy, wz).project(camera);
    if (_proj.z > 1 || _proj.z < -1) continue;

    const sx = (_proj.x * 0.5 + 0.5) * width;
    const sy = (-_proj.y * 0.5 + 0.5) * height;
    if (sx < -60 || sx > width + 60 || sy < -30 || sy > height + 30) continue;

    const camDist = Math.hypot(
      wx - camera.position.x,
      positions[ix + 1]! - camera.position.y,
      wz - camera.position.z,
    );
    const active = node.id === selectedId || node.id === hoveredId;
    const inFocus = !focusedIds || focusedIds.has(node.id);
    const inTour = tourPathIds?.has(node.id) ?? false;
    const isCore = topCoreIds.has(node.id);

    // LOD visibility gate unless high labelDensity / focused / core
    if (!active && !inTour && !(focusedIds && inFocus) && !isCore && camDist > maxDistForMinor) {
      continue;
    }

    const distNorm = Math.max(0.3, Math.min(1, overviewDist / Math.max(12, camDist)));
    const opacity = active
      ? 1
      : inTour || (focusedIds && inFocus)
        ? 0.96
        : inFocus
          ? Math.max(0.38, Math.min(0.95, distNorm))
          : 0.16;

    const priority =
      (active ? 10000 : 0) +
      (inTour ? 5000 : 0) +
      (focusedIds && inFocus ? 2500 : 0) +
      (isCore ? 1200 : 0) +
      node.degree * 18 -
      camDist * 0.05;

    const relationTag =
      anchorId && node.id !== anchorId ? summarizeLinkPair(anchorId, node.id, links) : undefined;

    candidates.push({
      priority,
      camDist,
      item: {
        id: node.id,
        name: node.name,
        x: sx,
        y: sy,
        scale: Math.max(0.76, Math.min(1.16, 0.72 + distNorm * 0.36)),
        opacity,
        active,
        dimmed: !inFocus,
        avatarUrl: node.avatarUrl,
        ...(relationTag ? { relationTag } : {}),
      },
    });
  }

  candidates.sort((a, b) => b.priority - a.priority || a.camDist - b.camDist);

  // Screen-space collision culling cell grid (active/tour labels bypass culling)
  const occupiedCells = new Set<string>();
  const cellW = 88;
  const cellH = 26;
  const accepted: ProjectedLabelItem[] = [];

  for (const cand of candidates) {
    const gx = Math.round(cand.item.x / cellW);
    const gy = Math.round(cand.item.y / cellH);
    const key = `${gx}:${gy}`;
    if (!cand.item.active && cand.priority < 4500 && occupiedCells.has(key)) {
      continue;
    }
    occupiedCells.add(key);
    accepted.push(cand.item);
  }

  return accepted;
}

export function projectActiveEdgePills(options: {
  readonly links: readonly GalaxyLink[];
  readonly linkMidpoints: Float32Array;
  readonly camera: PerspectiveCamera;
  readonly width: number;
  readonly height: number;
  readonly selectedId: string | null;
  readonly hoveredId: string | null;
  readonly selectedEdgeId: string | null;
  readonly tourPathIds: ReadonlySet<string> | null;
}): ProjectedEdgePill[] {
  const {
    links,
    linkMidpoints,
    camera,
    width,
    height,
    selectedId,
    hoveredId,
    selectedEdgeId,
    tourPathIds,
  } = options;

  if (!selectedId && !hoveredId && !selectedEdgeId && !tourPathIds) return [];
  const pills: ProjectedEdgePill[] = [];

  links.forEach((link, idx) => {
    const isSelEdge = selectedEdgeId !== null && link.edgeIds.includes(selectedEdgeId);
    const touchesActive =
      (selectedId !== null && (link.source === selectedId || link.target === selectedId)) ||
      (hoveredId !== null && (link.source === hoveredId || link.target === hoveredId));
    const onTour =
      tourPathIds !== null && tourPathIds.has(link.source) && tourPathIds.has(link.target);

    if (!isSelEdge && !touchesActive && !onTour) return;

    const ix = idx * 3;
    _proj.set(linkMidpoints[ix]!, linkMidpoints[ix + 1]!, linkMidpoints[ix + 2]!).project(camera);
    if (_proj.z > 1 || _proj.z < -1) return;

    const sx = (_proj.x * 0.5 + 0.5) * width;
    const sy = (-_proj.y * 0.5 + 0.5) * height;
    if (sx < -40 || sx > width + 40 || sy < -20 || sy > height + 20) return;

    const text = link.reciprocalLabel
      ? link.reciprocalLabel === link.label
        ? `${link.label} ⇄`
        : `${link.label} ⇄ ${link.reciprocalLabel}`
      : link.label;

    pills.push({
      id: link.id,
      text,
      x: sx,
      y: sy,
      toneColor: TONE_CSS[link.tone],
    });
  });

  return pills;
}
