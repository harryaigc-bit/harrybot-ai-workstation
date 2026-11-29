import type { ScenePoint } from '@hairuibo/shared-types';
import { sampleHeight } from '@hairuibo/world-map-core';
import { Vector3 } from 'three';
import type { SceneSessionPort as WorldMapDocumentSession } from './scene-session-port';
import type { Terrain2DView, Terrain3DView } from './terrain-views';
import { displayOrigin } from './contour-settings';

/** Disposable engineering handles. World points remain the sole persistent coordinates. */
export class DirectOverlay {
  private overlays: HTMLCanvasElement[] = [];
  constructor(
    readonly session: WorldMapDocumentSession,
    readonly two: Terrain2DView,
    readonly three: Terrain3DView,
  ) {
    for (const canvas of [two.canvas, three.canvas]) {
      const overlay = document.createElement('canvas');
      overlay.width = canvas.width;
      overlay.height = canvas.height;
      Object.assign(overlay.style, {
        position: 'absolute',
        pointerEvents: 'none',
        border: 'none',
        left: `${canvas.offsetLeft}px`,
        top: `${canvas.offsetTop}px`,
      });
      if (canvas.parentElement) canvas.parentElement.style.position = 'relative';
      canvas.parentElement?.append(overlay);
      this.overlays.push(overlay);
    }
  }
  screen(view: 'two' | 'three', point: ScenePoint): { x: number; y: number } {
    const d = this.session.terrain.describe(),
      c = d.coordinates,
      b = this.two.bounds();
    if (view === 'two')
      return {
        x:
          ((point.east - c.originEast - b.minX * c.spacingEast) /
            ((b.maxX - b.minX) * c.spacingEast)) *
          this.two.canvas.width,
        y:
          ((b.maxY * c.spacingNorth - point.north + c.originNorth) /
            ((b.maxY - b.minY) * c.spacingNorth)) *
          this.two.canvas.height,
      };
    const origin = displayOrigin(this.session.terrain),
      sample = sampleHeight(this.session.terrain, point.east, point.north);
    const p = new Vector3(
      point.east - c.originEast - origin.east,
      sample.status === 'VALID' ? sample.elevation : 0,
      -point.north + c.originNorth + origin.north,
    ).project(this.three.camera);
    return {
      x: ((p.x + 1) / 2) * this.three.canvas.width,
      y: ((1 - p.y) / 2) * this.three.canvas.height,
    };
  }
  vertex(
    view: 'two' | 'three',
    x: number,
    y: number,
    points: readonly ScenePoint[],
  ): number | undefined {
    const canvas = view === 'two' ? this.two.canvas : this.three.canvas,
      rect = canvas.getBoundingClientRect();
    let nearest: number | undefined,
      distance = 12;
    points.forEach((p, i) => {
      const q = this.screen(view, p),
        gap = Math.hypot(
          rect.left + (q.x * rect.width) / canvas.width - x,
          rect.top + (q.y * rect.height) / canvas.height - y,
        );
      if (gap < distance) {
        distance = gap;
        nearest = i;
      }
    });
    return nearest;
  }
  draw(
    points: readonly ScenePoint[],
    cursor: ScenePoint | null,
    polygon: boolean,
    footprints: readonly (readonly ScenePoint[])[] = [],
  ): void {
    (['two', 'three'] as const).forEach((view, index) => {
      const canvas = this.overlays[index],
        ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const path = (world: readonly ScenePoint[], close: boolean, color: string): void => {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 2;
        world.forEach((p, i) => {
          const q = this.screen(view, p);
          if (i) ctx.lineTo(q.x, q.y);
          else ctx.moveTo(q.x, q.y);
        });
        if (close) ctx.closePath();
        ctx.stroke();
      };
      for (const footprint of footprints) path(footprint, true, '#78d9f5');
      path(cursor ? [...points, cursor] : points, polygon, '#ffdc73');
      points.forEach((p, i) => {
        const q = this.screen(view, p);
        ctx.fillStyle = '#ffdc73';
        ctx.fillRect(q.x - 4, q.y - 4, 8, 8);
        ctx.font = '12px monospace';
        ctx.fillText(String(i), q.x + 6, q.y - 6);
      });
    });
  }
  dispose(): void {
    for (const canvas of this.overlays) canvas.remove();
    this.overlays = [];
  }
}
