/**
 * Transient drawing over the two canvases: grid and scale bar, brush ring, drafts, export region,
 * precision controls, expansion preview and the selected object. It reads state only and never edits.
 */
import { Vector3 } from 'three';
import { sampleHeight } from '@hairuibo/world-map-core';
import type { MapPoint } from '../../world-map-v2/terrain-brush';
import { directWorldPoints } from '../../world-map-v2/direct-geometry';
import { displayOrigin } from '../../world-map-v2/contour-settings';
import type { WorldEditor } from './WorldEditor';
import { previewExpansion } from './ops-terrain';

const ACCENT = '#3b7bff';
const WARN = '#e0a800';
const DANGER = '#d64545';
const INK = 'rgba(30,34,40,0.9)';

interface Px {
  x: number;
  y: number;
}

export class OverlayPainter {
  constructor(
    private readonly ed: WorldEditor,
    private readonly canvas: HTMLCanvasElement,
  ) {}

  /** World point (and optional ground height) → device pixels, or null when it cannot be shown. */
  screen(point: MapPoint, elevation?: number): Px | null {
    const ed = this.ed;
    const d = ed.document.describe();
    const c = d.coordinates;
    const W = this.canvas.width,
      H = this.canvas.height;
    if (ed.ui.view === '2d') {
      const b = ed.two?.bounds();
      if (!b) return null;
      return {
        x:
          ((point.east - c.originEast - b.minX * c.spacingEast) /
            ((b.maxX - b.minX) * c.spacingEast)) *
          W,
        y:
          ((b.maxY * c.spacingNorth - point.north + c.originNorth) /
            ((b.maxY - b.minY) * c.spacingNorth)) *
          H,
      };
    }
    const three = ed.three;
    if (!three) return null;
    const origin = displayOrigin(ed.session.terrain);
    const sample = elevation ?? this.height(point);
    const v = new Vector3(
      point.east - c.originEast - origin.east,
      sample * ed.ui.verticalExaggeration,
      -(point.north - c.originNorth - origin.north),
    ).project(three.camera);
    if (v.z > 1 || v.z < -1) return null;
    return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H };
  }

  private height(point: MapPoint): number {
    const h = sampleHeight(this.ed.session.terrain, point.east, point.north);
    return h.status === 'VALID' ? h.elevation : 0;
  }

  paint(): void {
    const ed = this.ed;
    const g = this.canvas.getContext('2d');
    if (!g || ed.isDisposed()) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const dpr = ed.currentSize().dpr;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    if (ed.ui.view === '2d' && ed.ui.grid) this.grid(g, dpr);
    this.expansion(g, dpr);
    this.selected(g, dpr);
    this.moveGhost(g, dpr);
    this.region(g, dpr);
    this.drafts(g, dpr);
    this.precision(g, dpr);
    this.brush(g, dpr);
    this.rectDrag(g, dpr);
    if (ed.ui.showLabels) this.labels(g, dpr);
  }

  // ---- helpers ---------------------------------------------------------------------------------

  private line(
    g: CanvasRenderingContext2D,
    points: readonly MapPoint[],
    options: { close?: boolean; color: string; width: number; dash?: number[]; fill?: string },
  ): void {
    const px = points.map((p) => this.screen(p));
    if (px.some((p) => p === null) || px.length < 1) return;
    g.save();
    g.beginPath();
    px.forEach((p, i) =>
      i ? g.lineTo((p as Px).x, (p as Px).y) : g.moveTo((p as Px).x, (p as Px).y),
    );
    if (options.close) g.closePath();
    if (options.fill) {
      g.fillStyle = options.fill;
      g.fill();
    }
    g.strokeStyle = options.color;
    g.lineWidth = options.width;
    g.setLineDash(options.dash ?? []);
    g.stroke();
    g.restore();
  }

  private dot(
    g: CanvasRenderingContext2D,
    p: MapPoint,
    r: number,
    fill: string,
    stroke: string,
    label?: string,
    dpr = 1,
  ): void {
    const q = this.screen(p);
    if (!q) return;
    g.save();
    g.beginPath();
    g.arc(q.x, q.y, r * dpr, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = stroke;
    g.lineWidth = 2 * dpr;
    g.stroke();
    if (label) {
      g.fillStyle = INK;
      g.font = `${11 * dpr}px ui-monospace, monospace`;
      g.fillText(label, q.x + 9 * dpr, q.y - 8 * dpr);
    }
    g.restore();
  }

  private ring(
    g: CanvasRenderingContext2D,
    center: MapPoint,
    radius: number,
    color: string,
    dpr: number,
  ): void {
    const points: MapPoint[] = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      points.push({
        east: center.east + Math.cos(a) * radius,
        north: center.north + Math.sin(a) * radius,
      });
    }
    this.line(g, points, { color, width: 2 * dpr });
  }

  // ---- layers of the overlay ------------------------------------------------------------------

  private grid(g: CanvasRenderingContext2D, dpr: number): void {
    const ed = this.ed;
    const b = ed.two?.bounds();
    if (!b) return;
    const c = ed.document.describe().coordinates;
    const W = this.canvas.width,
      H = this.canvas.height;
    const metersAcross = (b.maxX - b.minX) * c.spacingEast;
    const target = (90 * dpr * metersAcross) / W;
    const steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
    const step = steps.find((s) => s >= target) ?? 50000;
    const east0 = c.originEast + b.minX * c.spacingEast,
      east1 = c.originEast + b.maxX * c.spacingEast;
    const north0 = c.originNorth + b.minY * c.spacingNorth,
      north1 = c.originNorth + b.maxY * c.spacingNorth;
    g.save();
    g.strokeStyle = 'rgba(40,50,70,0.16)';
    g.fillStyle = 'rgba(40,50,70,0.75)';
    g.font = `${10.5 * dpr}px ui-monospace, monospace`;
    g.lineWidth = 1;
    g.beginPath();
    for (let e = Math.ceil(east0 / step) * step; e <= east1; e += step) {
      const x = ((e - east0) / (east1 - east0)) * W;
      g.moveTo(x, 0);
      g.lineTo(x, H);
    }
    for (let n = Math.ceil(north0 / step) * step; n <= north1; n += step) {
      const y = H - ((n - north0) / (north1 - north0)) * H;
      g.moveTo(0, y);
      g.lineTo(W, y);
    }
    g.stroke();
    for (let e = Math.ceil(east0 / step) * step; e <= east1; e += step) {
      const x = ((e - east0) / (east1 - east0)) * W;
      g.fillText(String(Math.round(e)), x + 3 * dpr, 12 * dpr);
    }
    // scale bar (bottom left)
    const px = (step / (east1 - east0)) * W;
    const bx = 24 * dpr,
      by = H - 30 * dpr;
    g.fillStyle = 'rgba(25,28,34,0.92)';
    g.fillRect(bx, by, Math.min(px, 160 * dpr), 3 * dpr);
    g.fillRect(bx, by - 4 * dpr, 1.5 * dpr, 11 * dpr);
    g.fillRect(bx + Math.min(px, 160 * dpr), by - 4 * dpr, 1.5 * dpr, 11 * dpr);
    g.font = `${11 * dpr}px ui-monospace, monospace`;
    g.fillText(this.format((step * Math.min(px, 160 * dpr)) / px), bx, by - 8 * dpr);
    g.restore();
  }

  private format(meters: number): string {
    const u = this.ed.getState().world.unit;
    const v =
      u.unit === 'KILOMETER'
        ? meters / 1000
        : u.unit === 'ABSTRACT'
          ? meters * u.abstractUnitsPerMeter
          : meters;
    const name = u.unit === 'KILOMETER' ? 'km' : u.unit === 'ABSTRACT' ? '单位' : 'm';
    return `${Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)} ${name}`;
  }

  private selected(g: CanvasRenderingContext2D, dpr: number): void {
    const ed = this.ed;
    const sel = ed.ui.selection;
    if (sel.kind !== 'object' || !sel.id) return;
    const scene = ed.scene();
    const object = scene?.objects.find((o) => o.id === sel.id);
    if (!scene || !object) return;
    const pts = directWorldPoints(scene, object, ed.session.terrain);
    if (!pts.length) return;
    if (pts.length === 1) {
      const p = pts[0] as MapPoint;
      const q = this.screen(p);
      if (q) {
        g.save();
        g.strokeStyle = ACCENT;
        g.lineWidth = 2.5 * dpr;
        g.beginPath();
        g.arc(q.x, q.y, 10 * dpr, 0, Math.PI * 2);
        g.stroke();
        g.restore();
      }
      return;
    }
    const closed = object.geometry.type === 'POLYGON';
    this.line(g, pts, { close: closed, color: ACCENT, width: 2.5 * dpr, dash: [6 * dpr, 4 * dpr] });
    pts.forEach((p) => this.dot(g, p, 3.5, '#fff', ACCENT, undefined, dpr));
  }

  private region(g: CanvasRenderingContext2D, dpr: number): void {
    const sel = this.ed.exportSelection.state();
    const points = sel.mode === 'IDLE' ? (sel.selection ?? []) : sel.points;
    if (points.length) {
      const pts = sel.cursor && sel.mode !== 'IDLE' ? [...points, sel.cursor] : points;
      this.line(g, pts, {
        close: sel.mode === 'IDLE',
        color: WARN,
        width: 2 * dpr,
        dash: [9 * dpr, 5 * dpr],
        fill: sel.mode === 'IDLE' ? 'rgba(224,168,0,0.14)' : undefined,
      });
      points.forEach((p) => this.dot(g, p, 3.5, WARN, '#fff', undefined, dpr));
    }
    for (const footprint of sel.footprints)
      this.line(g, footprint.points, { close: true, color: '#2aa7c9', width: 2 * dpr });
  }

  private drafts(g: CanvasRenderingContext2D, dpr: number): void {
    const ed = this.ed;
    const s = ed.direct.state();
    if (s.mode === 'CREATE' || s.mode === 'VERTEX' || s.mode === 'MOVE') {
      const closed = s.previewObject?.geometry.type === 'POLYGON';
      const pts =
        s.cursor && !ed.ui.draftDone && s.mode === 'CREATE' ? [...s.handles, s.cursor] : s.handles;
      this.line(g, pts, {
        close: closed && ed.ui.draftDone,
        color: ACCENT,
        width: 2.2 * dpr,
        dash: [7 * dpr, 4 * dpr],
      });
      s.handles.forEach((p, i) => this.dot(g, p, 3.5, ACCENT, '#fff', String(i), dpr));
    }
    if (ed.areaDraft.length) {
      const closed = ed.ui.tool === 'draw-area' && ed.ui.draftDone;
      this.line(g, ed.areaDraft, {
        close: closed,
        color: ACCENT,
        width: 2.2 * dpr,
        dash: [7 * dpr, 4 * dpr],
      });
      ed.areaDraft.forEach((p) => this.dot(g, p, 3.5, ACCENT, '#fff', undefined, dpr));
    }
  }

  private precision(g: CanvasRenderingContext2D, dpr: number): void {
    const p = this.ed.ui.precision;
    p.points.forEach((q, i) => {
      const at = { east: q.east, north: q.north };
      this.ring(g, at, q.radius, ACCENT, dpr);
      this.dot(
        g,
        at,
        7,
        'rgba(250,250,250,0.97)',
        i === p.selected ? ACCENT : INK,
        `${i + 1}  ${q.elevation.toFixed(0)} m`,
        dpr,
      );
    });
    if (p.slope?.a) {
      const a = p.slope.a;
      this.dot(g, a, 6, 'rgba(250,250,250,0.97)', ACCENT, 'A', dpr);
      if (p.slope.b) {
        this.line(g, [a, p.slope.b], { color: ACCENT, width: 3 * dpr });
        this.dot(g, p.slope.b, 6, 'rgba(250,250,250,0.97)', ACCENT, 'B', dpr);
      }
    }
  }

  private brush(g: CanvasRenderingContext2D, dpr: number): void {
    const ed = this.ed;
    const cursor = ed.ui.cursor;
    if (ed.ui.tool !== 'brush' || !cursor) return;
    const color = ed.ui.brush.kind === 'LOWER' ? DANGER : ACCENT;
    this.ring(g, cursor, ed.ui.brush.radius, color, dpr);
    this.ring(g, cursor, ed.ui.brush.radius * 0.5, color, dpr);
    const q = this.screen(cursor);
    if (q && cursor.elevation !== null) {
      g.save();
      g.fillStyle = INK;
      g.font = `${11 * dpr}px ui-monospace, monospace`;
      g.fillText(`${cursor.elevation.toFixed(1)} m`, q.x + 12 * dpr, q.y + 4 * dpr);
      g.restore();
    }
  }

  private expansion(g: CanvasRenderingContext2D, dpr: number): void {
    const ed = this.ed;
    if (ed.ui.panel !== 'expand') return;
    const c = ed.document.describe().coordinates;
    const p = previewExpansion(ed);
    const corners: MapPoint[] = [
      {
        east: c.originEast + p.bounds.minX * c.spacingEast,
        north: c.originNorth + p.bounds.minY * c.spacingNorth,
      },
      {
        east: c.originEast + p.bounds.maxX * c.spacingEast,
        north: c.originNorth + p.bounds.minY * c.spacingNorth,
      },
      {
        east: c.originEast + p.bounds.maxX * c.spacingEast,
        north: c.originNorth + p.bounds.maxY * c.spacingNorth,
      },
      {
        east: c.originEast + p.bounds.minX * c.spacingEast,
        north: c.originNorth + p.bounds.maxY * c.spacingNorth,
      },
    ];
    this.line(g, corners, {
      close: true,
      color: p.over ? DANGER : ACCENT,
      width: 1.6 * dpr,
      dash: [8 * dpr, 5 * dpr],
      fill: 'rgba(80,130,255,0.10)',
    });
  }

  private moveGhost(g: CanvasRenderingContext2D, dpr: number): void {
    const preview = this.ed.ui.movePreview;
    if (!preview) return;
    const scene = this.ed.scene();
    const object = scene?.objects.find((o) => o.id === preview.id);
    if (!scene || !object) return;
    const pts = directWorldPoints(scene, object, this.ed.session.terrain);
    if (!pts.length) return;
    const shifted = pts.map((p) => ({
      east: p.east + preview.east,
      north: p.north + preview.north,
    }));
    if (shifted.length === 1) {
      const q = this.screen(shifted[0]!);
      if (!q) return;
      g.save();
      g.strokeStyle = '#22c55e';
      g.fillStyle = 'rgba(34,197,94,0.22)';
      g.lineWidth = 2.5 * dpr;
      g.setLineDash([5 * dpr, 3 * dpr]);
      g.beginPath();
      g.arc(q.x, q.y, 11 * dpr, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.restore();
      return;
    }
    this.line(g, shifted, {
      close: object.geometry.type === 'POLYGON',
      color: '#22c55e',
      width: 2.5 * dpr,
      dash: [6 * dpr, 4 * dpr],
      fill: 'rgba(34,197,94,0.16)',
    });
  }

  private labels(g: CanvasRenderingContext2D, dpr: number): void {
    const ed = this.ed;
    const scene = ed.scene();
    if (!scene || !scene.objects.length) return;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const selId = ed.ui.selection.kind === 'object' ? ed.ui.selection.id : null;
    const layerVisible = new Map(scene.layers.map((l) => [l.id, l.visible]));
    const inBuilding = ed.ui.hierarchy.level !== 'world';
    const d = ed.document.describe();
    const c = d.coordinates;
    const origin = displayOrigin(ed.session.terrain);
    const focusCenter = (() => {
      if (ed.ui.view === '3d' && ed.three) {
        const tgt = ed.three.orbit.controls.target;
        return {
          east: tgt.x + c.originEast + origin.east,
          north: -tgt.z + c.originNorth + origin.north,
        };
      }
      const b = ed.two?.bounds() ?? d.bounds;
      return {
        east: c.originEast + ((b.minX + b.maxX) / 2) * c.spacingEast,
        north: c.originNorth + ((b.minY + b.maxY) / 2) * c.spacingNorth,
      };
    })();
    const activeFloorIds = new Set(
      inBuilding && ed.ui.hierarchy.buildingId
        ? scene.objects
            .filter((o) => o.kind === 'FLOOR' && o.parentId === ed.ui.hierarchy.buildingId)
            .map((o) => o.id)
        : [],
    );
    const activeRoomIds = new Set(
      inBuilding
        ? scene.objects
            .filter((o) => o.kind === 'ROOM' && o.parentId !== null && activeFloorIds.has(o.parentId))
            .map((o) => o.id)
        : [],
    );
    const minorPropPattern =
      /路灯|灯笼|垃圾桶|果皮箱|座椅|公园椅|花坛|邮筒|消防栓|配电箱|汽车|轿车|公交车|电动|单车|护栏|街区地坪|人行道|硬化|地坪|铺装/;
    const interiorParents = new Set(
      scene.objects.filter((o) => o.kind === 'FLOOR' && o.parentId).map((o) => o.parentId!),
    );

    const candidates = scene.objects
      .filter((o) => layerVisible.get(o.layerId) !== false)
      .filter((o) => {
        if (o.id === selId) return true;
        if (inBuilding) {
          if (o.kind === 'ROOM') {
            if (ed.ui.hierarchy.floorId) return o.parentId === ed.ui.hierarchy.floorId;
            return o.parentId !== null && activeFloorIds.has(o.parentId);
          }
          if (o.kind === 'FURNITURE') {
            if (ed.ui.hierarchy.roomId) return o.parentId === ed.ui.hierarchy.roomId;
            return o.parentId !== null && activeRoomIds.has(o.parentId);
          }
          return false;
        }
        if (o.kind === 'OBSTACLE' && minorPropPattern.test(o.name)) return false;
        return (
          o.kind === 'BUILDING' ||
          o.kind === 'RIVER' ||
          o.kind === 'LAKE' ||
          o.kind === 'ROAD' ||
          o.kind === 'OBSTACLE'
        );
      })
      .map((o) => {
        const pts = directWorldPoints(scene, o, ed.session.terrain);
        const cx = pts.length ? pts.reduce((s, p) => s + p.east, 0) / pts.length : focusCenter.east;
        const cn = pts.length ? pts.reduce((s, p) => s + p.north, 0) / pts.length : focusCenter.north;
        const dist = Math.hypot(cx - focusCenter.east, cn - focusCenter.north);
        const buildingScore =
          o.kind === 'BUILDING'
            ? interiorParents.has(o.id)
              ? 98
              : o.geometry.height >= 120
                ? 88
                : /住宅|居民楼|单元楼|排屋|群楼|辅楼|裙房|裙楼|高层公寓|板楼/.test(o.name)
                  ? 62
                  : 76
            : 0;
        const base =
          o.id === selId
            ? 200
            : o.kind === 'ROOM'
              ? 85
              : o.kind === 'FURNITURE'
                ? 72
                : o.kind === 'BUILDING'
                  ? buildingScore
                  : o.kind === 'LAKE' || o.kind === 'RIVER'
                    ? 65
                    : o.kind === 'ROAD'
                      ? 55
                      : 48;
        return {
          obj: o,
          pts,
          cx,
          cn,
          score: base - (inBuilding ? 0 : dist * 0.06),
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 48);

    const occupied: { x: number; y: number; w: number; h: number }[] = [];
    g.save();
    g.font = `600 ${11 * dpr}px system-ui, -apple-system, sans-serif`;
    g.textBaseline = 'middle';
    const maxLabels = inBuilding ? 24 : 18;
    let drawn = 0;

    for (const { obj, pts, cx, cn } of candidates) {
      if (drawn >= maxLabels) break;
      if (!pts.length) continue;
      const groundH = this.height({ east: cx, north: cn });
      const topH =
        obj.kind === 'BUILDING'
          ? groundH + obj.geometry.height + 1.2
          : obj.kind === 'RIVER' || obj.kind === 'LAKE' || obj.kind === 'ROAD'
            ? groundH + 1.4
            : groundH + obj.geometry.height + 0.8;
      const px = this.screen({ east: cx, north: cn }, ed.ui.view === '3d' ? topH : undefined);
      if (!px || px.x < 30 * dpr || px.x > W - 30 * dpr || px.y < 24 * dpr || px.y > H - 36 * dpr)
        continue;

      const text = obj.name.length > 14 ? `${obj.name.slice(0, 13)}…` : obj.name;
      const tw = g.measureText(text).width;
      const pw = tw + 14 * dpr;
      const ph = 20 * dpr;
      const rx = px.x - pw / 2;
      const ry = px.y - ph / 2;
      const overlaps = occupied.some(
        (b) => rx < b.x + b.w + 6 * dpr && rx + pw + 6 * dpr > b.x && ry < b.y + b.h + 4 * dpr && ry + ph + 4 * dpr > b.y,
      );
      if (overlaps && obj.id !== selId) continue;
      occupied.push({ x: rx, y: ry, w: pw, h: ph });
      drawn++;

      const isSel = obj.id === selId;
      g.beginPath();
      g.roundRect(rx, ry, pw, ph, 10 * dpr);
      g.fillStyle = isSel ? 'rgba(37, 99, 235, 0.92)' : 'rgba(15, 23, 42, 0.78)';
      g.fill();
      g.lineWidth = 1.1 * dpr;
      g.strokeStyle = isSel ? 'rgba(191, 219, 254, 0.95)' : 'rgba(255, 255, 255, 0.24)';
      g.stroke();
      g.fillStyle = '#f8fafc';
      g.fillText(text, rx + 7 * dpr, ry + ph / 2 + 0.5 * dpr);
    }
    g.restore();
  }

  private rectDrag(g: CanvasRenderingContext2D, dpr: number): void {
    const drag = this.ed.ui.rectDrag;
    if (!drag) return;
    const a = drag.start,
      b = drag.current;
    this.line(
      g,
      [
        { east: a.east, north: a.north },
        { east: b.east, north: a.north },
        { east: b.east, north: b.north },
        { east: a.east, north: b.north },
      ],
      {
        close: true,
        color: this.ed.ui.tool === 'region' ? WARN : ACCENT,
        width: 2 * dpr,
        dash: [7 * dpr, 4 * dpr],
        fill: 'rgba(80,130,255,0.10)',
      },
    );
  }
}
