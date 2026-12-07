import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  LineBasicMaterial,
  LineSegments,
} from 'three';
import type { GalaxyLink, GalaxyNode, GalaxySettings } from '../types';

const SEGMENTS_PER_LINK = 20;

interface IndexedLink {
  readonly link: GalaxyLink;
  readonly sourceIdx: number;
  readonly targetIdx: number;
  readonly toneColor: Color;
  readonly restColor: Color;
}

const TONE_HEX: Readonly<Record<GalaxyLink['tone'], number>> = {
  POSITIVE: 0x34d399,
  NEGATIVE: 0xfb7185,
  NEUTRAL: 0x60a5fa,
};

const TONE_LIGHT_HEX: Readonly<Record<GalaxyLink['tone'], number>> = {
  POSITIVE: 0x0f766e,
  NEGATIVE: 0xbe123c,
  NEUTRAL: 0x2563eb,
};

export class FilamentLinksLayer {
  readonly group = new Group();
  readonly linkMidpoints: Float32Array;

  private readonly entries: IndexedLink[] = [];
  private readonly lineGeom: BufferGeometry;
  private readonly lineMat: LineBasicMaterial;
  private readonly linePosAttr: BufferAttribute;
  private readonly lineColAttr: BufferAttribute;
  private readonly lineSegments: LineSegments;

  private isLightMode = false;
  private activeLinkMask: Uint8Array;
  private hasFocusFilter = false;

  constructor(
    nodes: readonly GalaxyNode[],
    links: readonly GalaxyLink[],
    initialSettings: GalaxySettings,
  ) {
    const indexById = new Map(nodes.map((n, i) => [n.id, i]));
    for (const link of links) {
      const s = indexById.get(link.source);
      const t = indexById.get(link.target);
      if (s === undefined || t === undefined) continue;
      const vivid = new Color(TONE_HEX[link.tone]);
      const rest = vivid.clone().lerp(new Color(0x64748b), 0.52);
      this.entries.push({
        link,
        sourceIdx: s,
        targetIdx: t,
        toneColor: vivid,
        restColor: rest,
      });
    }

    const linkCount = this.entries.length;
    this.linkMidpoints = new Float32Array(Math.max(1, linkCount) * 3);
    this.activeLinkMask = new Uint8Array(Math.max(1, linkCount));

    const vertCount = Math.max(1, linkCount) * SEGMENTS_PER_LINK * 2;
    const linePos = new Float32Array(vertCount * 3);
    const lineCol = new Float32Array(vertCount * 3);
    this.lineGeom = new BufferGeometry();
    this.linePosAttr = new BufferAttribute(linePos, 3);
    this.lineColAttr = new BufferAttribute(lineCol, 3);
    this.linePosAttr.setUsage(DynamicDrawUsage);
    this.lineColAttr.setUsage(DynamicDrawUsage);
    this.lineGeom.setAttribute('position', this.linePosAttr);
    this.lineGeom.setAttribute('color', this.lineColAttr);

    this.lineMat = new LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.lineSegments = new LineSegments(this.lineGeom, this.lineMat);
    this.lineSegments.frustumCulled = false;

    if (linkCount === 0) {
      this.lineSegments.visible = false;
    }

    this.group.add(this.lineSegments);
    this.applySettings(initialSettings);
  }

  applySettings(settings: GalaxySettings): void {
    this.isLightMode = settings.themeMode === 'ink-paper';
    this.lineMat.opacity = this.isLightMode ? 0.74 : 0.82;
    this.lineMat.needsUpdate = true;

    const paletteMap = this.isLightMode ? TONE_LIGHT_HEX : TONE_HEX;
    const neutralGray = new Color(this.isLightMode ? 0x64748b : 0x6c7fa3);
    for (const item of this.entries) {
      item.toneColor.setHex(paletteMap[item.link.tone]);
      item.restColor.copy(item.toneColor).lerp(neutralGray, 0.52);
    }
  }

  setFocusState(focusedEdgeIds: ReadonlySet<string> | null, selectedEdgeId: string | null): void {
    this.hasFocusFilter = focusedEdgeIds !== null || selectedEdgeId !== null;
    this.entries.forEach((item, idx) => {
      const isDirectSel = selectedEdgeId !== null && item.link.edgeIds.includes(selectedEdgeId);
      const inFocus =
        focusedEdgeIds !== null && item.link.edgeIds.some((eid) => focusedEdgeIds.has(eid));
      this.activeLinkMask[idx] = isDirectSel || inFocus ? 1 : 0;
    });
  }

  updateGeometry(positions: Float32Array): void {
    const count = this.entries.length;
    if (count === 0) return;

    const posArr = this.linePosAttr.array as Float32Array;
    const colArr = this.lineColAttr.array as Float32Array;
    const kappa = 0.14;

    for (let eIdx = 0; eIdx < count; eIdx += 1) {
      const entry = this.entries[eIdx]!;
      const ai = entry.sourceIdx * 3;
      const bi = entry.targetIdx * 3;

      const ax = positions[ai]!;
      const ay = positions[ai + 1]!;
      const az = positions[ai + 2]!;
      const bx = positions[bi]!;
      const by = positions[bi + 1]!;
      const bz = positions[bi + 2]!;

      const mx = (ax + bx) * 0.5;
      const my = (ay + by) * 0.5;
      const mz = (az + bz) * 0.5;

      const dx = bx - ax;
      const dy = by - ay;
      const dz = bz - az;
      const chord = Math.hypot(dx, dy, dz);

      let outX = mx;
      let outY = my;
      let outZ = mz;
      const outLen = Math.hypot(outX, outY, outZ);
      if (outLen > 0.01) {
        outX /= outLen;
        outY /= outLen;
        outZ /= outLen;
      } else {
        outX = -dz;
        outY = chord * 0.4 + 1;
        outZ = dx;
        const fl = Math.hypot(outX, outY, outZ) || 1;
        outX /= fl;
        outY /= fl;
        outZ /= fl;
      }

      const centeredLane = entry.link.lanes > 1 ? entry.link.lane - (entry.link.lanes - 1) / 2 : 0;
      let px = dy * outZ - dz * outY;
      let py = dz * outX - dx * outZ;
      let pz = dx * outY - dy * outX;
      const pLen = Math.hypot(px, py, pz);
      if (pLen > 1e-4) {
        px /= pLen;
        py /= pLen;
        pz /= pLen;
      } else {
        px = 0;
        py = 1;
        pz = 0;
      }

      const outwardLift = kappa * chord;
      const laneLift = centeredLane * Math.min(26, chord * 0.14);
      const cx = mx + outX * outwardLift + px * laneLift;
      const cy = my + outY * outwardLift + py * laneLift;
      const cz = mz + outZ * outwardLift + pz * laneLift;

      this.linkMidpoints[eIdx * 3] = 0.25 * ax + 0.5 * cx + 0.25 * bx;
      this.linkMidpoints[eIdx * 3 + 1] = 0.25 * ay + 0.5 * cy + 0.25 * by;
      this.linkMidpoints[eIdx * 3 + 2] = 0.25 * az + 0.5 * cz + 0.25 * bz;

      const isActive = this.activeLinkMask[eIdx] === 1;
      const isDim = this.hasFocusFilter && !isActive;
      const col = isActive ? entry.toneColor : entry.restColor;
      const intensity = isActive ? 1.0 : isDim ? 0.14 : 0.46;
      const cr = col.r * intensity;
      const cg = col.g * intensity;
      const cb = col.b * intensity;

      let prevX = ax;
      let prevY = ay;
      let prevZ = az;
      const baseVertex = eIdx * SEGMENTS_PER_LINK * 6;
      for (let s = 1; s <= SEGMENTS_PER_LINK; s += 1) {
        const t = s / SEGMENTS_PER_LINK;
        const omt = 1 - t;
        const qx = omt * omt * ax + 2 * omt * t * cx + t * t * bx;
        const qy = omt * omt * ay + 2 * omt * t * cy + t * t * by;
        const qz = omt * omt * az + 2 * omt * t * cz + t * t * bz;

        const off = baseVertex + (s - 1) * 6;
        posArr[off] = prevX;
        posArr[off + 1] = prevY;
        posArr[off + 2] = prevZ;
        posArr[off + 3] = qx;
        posArr[off + 4] = qy;
        posArr[off + 5] = qz;

        colArr[off] = cr;
        colArr[off + 1] = cg;
        colArr[off + 2] = cb;
        colArr[off + 3] = cr;
        colArr[off + 4] = cg;
        colArr[off + 5] = cb;

        prevX = qx;
        prevY = qy;
        prevZ = qz;
      }
    }

    this.linePosAttr.needsUpdate = true;
    this.lineColAttr.needsUpdate = true;
  }

  dispose(): void {
    this.lineGeom.dispose();
    this.lineMat.dispose();
  }
}
