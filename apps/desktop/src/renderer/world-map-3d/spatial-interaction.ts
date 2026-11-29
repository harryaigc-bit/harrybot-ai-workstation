/**
 * SpatialInteraction — CR-07: direct manipulation of spatial objects in the existing viewport.
 *
 * Registered in the CAPTURE phase on the element that contains the canvas, AFTER the host's session
 * guard, so it never runs for input the guard already held back (`defaultPrevented`). A press on an
 * object is consumed (the orbit controls never see it); a press on empty space is not (orbit/pan work as
 * before) and a short click there clears the selection.
 *
 *   select tool  : press = select; drag = move on the horizontal plane through the object (Ctrl = lift)
 *   rotate tool  : drag around the object's origin = world yaw (Shift = 15° steps)
 *   scale tool   : drag away from / toward the origin = footprint size (Shift = height)
 *
 * The engine only reports intents (WORLD MAP frame values) through SpatialEditHandlers; the draft owns
 * the truth, validates and re-renders.
 */
import { Plane, Raycaster, Vector2, Vector3, type PerspectiveCamera } from 'three';
import type { SpatialLayer } from './spatial-layer';
import type { SpatialDisplayOrigin, SpatialEditHandlers, SpatialTool } from './spatial-types';

const CLICK_SLOP_PX = 4;

export interface SpatialInteractionHost {
  readonly layer: () => SpatialLayer | null;
  readonly camera: () => PerspectiveCamera;
  readonly canvas: () => HTMLCanvasElement | null;
  readonly origin: () => SpatialDisplayOrigin;
  readonly tool: () => SpatialTool;
  readonly editable: () => boolean;
  readonly handlers: () => SpatialEditHandlers | null;
}

type Drag =
  | { mode: 'move'; id: string; plane: Plane; offset: Vector3; z0: number }
  | { mode: 'lift'; id: string; plane: Plane; hit0: Vector3; z0: number }
  | { mode: 'rotate'; id: string; plane: Plane; center: Vector3; a0: number; yaw0: number }
  | {
      mode: 'scale';
      id: string;
      plane: Plane;
      center: Vector3;
      d0: number;
      size0: readonly [number, number, number];
    };

export class SpatialInteraction {
  private readonly ray = new Raycaster();
  private drag: Drag | null = null;
  private pendingClear: { x: number; y: number } | null = null;
  private detach: (() => void) | null = null;

  constructor(private readonly host: SpatialInteractionHost) {}

  attach(target: HTMLElement): () => void {
    this.detach?.();
    const down = (e: Event): void => this.onDown(e as PointerEvent);
    target.addEventListener('pointerdown', down, true);
    this.detach = () => {
      target.removeEventListener('pointerdown', down, true);
      this.endWindow();
      this.detach = null;
    };
    return this.detach;
  }

  dispose(): void {
    this.detach?.();
    this.drag = null;
    this.pendingClear = null;
  }

  // ---- ray helpers ---------------------------------------------------------------------------------
  private setRay(clientX: number, clientY: number): boolean {
    const canvas = this.host.canvas();
    if (!canvas) return false;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const ndc = new Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1),
    );
    const camera = this.host.camera();
    camera.updateMatrixWorld();
    this.ray.setFromCamera(ndc, camera);
    return true;
  }
  private hitPlane(plane: Plane): Vector3 | null {
    return this.ray.ray.intersectPlane(plane, new Vector3());
  }
  /** Screen position (client px) of an object's origin, for tests and tooling. */
  screenPointOf(id: string): { x: number; y: number } | null {
    const canvas = this.host.canvas();
    const layer = this.host.layer();
    const p = layer?.originOf(id);
    if (!canvas || !p) return null;
    const rect = canvas.getBoundingClientRect();
    const camera = this.host.camera();
    camera.updateMatrixWorld();
    const v = p.clone().project(camera);
    if (v.z > 1) return null;
    return {
      x: rect.left + ((v.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - v.y) / 2) * rect.height,
    };
  }
  /** What a press at this client position would select (tests/tooling). */
  pickAt(clientX: number, clientY: number): string | null {
    const layer = this.host.layer();
    if (!layer || !this.setRay(clientX, clientY)) return null;
    return layer.pick(this.ray);
  }

  // ---- gestures --------------------------------------------------------------------------------------
  private onDown(e: PointerEvent): void {
    if (e.defaultPrevented || e.button !== 0) return; // the session guard already held this input back
    const layer = this.host.layer();
    const handlers = this.host.handlers();
    if (!layer || !handlers || !this.setRay(e.clientX, e.clientY)) return;
    const id = layer.pick(this.ray);
    if (id === null) {
      // empty space: leave the press to the orbit controls; a short click clears the selection
      this.pendingClear = { x: e.clientX, y: e.clientY };
      this.watchWindow();
      return;
    }
    e.stopPropagation();
    e.preventDefault();
    handlers.select(id);
    if (!this.host.editable()) return;
    const data = layer.data(id);
    const origin = layer.originOf(id);
    if (!data || !origin) return;
    const horizontal = new Plane(new Vector3(0, 1, 0), -origin.y);
    const tool = this.host.tool();
    const o = this.host.origin();
    const z0 = origin.y + o.elevation;
    if (tool === 'rotate') {
      const hit = this.hitPlane(horizontal);
      if (!hit) return;
      this.drag = {
        mode: 'rotate',
        id,
        plane: horizontal,
        center: origin.clone(),
        a0: this.angle(origin, hit),
        yaw0: data.worldYaw,
      };
    } else if (tool === 'scale') {
      const hit = this.hitPlane(horizontal);
      if (!hit) return;
      this.drag = {
        mode: 'scale',
        id,
        plane: horizontal,
        center: origin.clone(),
        d0: Math.max(hit.distanceTo(origin), 1e-3),
        size0: data.size,
      };
    } else if (e.ctrlKey) {
      const cam = this.host.camera();
      const dir = cam.getWorldDirection(new Vector3());
      const normal = new Vector3(dir.x, 0, dir.z);
      if (normal.lengthSq() < 1e-8) return;
      const plane = new Plane().setFromNormalAndCoplanarPoint(normal.normalize(), origin);
      const hit = this.hitPlane(plane);
      if (!hit) return;
      this.drag = { mode: 'lift', id, plane, hit0: hit, z0 };
    } else {
      const hit = this.hitPlane(horizontal);
      if (!hit) return;
      this.drag = { mode: 'move', id, plane: horizontal, offset: origin.clone().sub(hit), z0 };
    }
    this.watchWindow();
  }

  /** Map-frame angle (degrees, CCW from east) of a display-plane vector. */
  private angle(center: Vector3, p: Vector3): number {
    return (Math.atan2(-(p.z - center.z), p.x - center.x) * 180) / Math.PI;
  }

  private readonly onMove = (e: PointerEvent): void => {
    const d = this.drag;
    const handlers = this.host.handlers();
    if (!d || !handlers || !this.setRay(e.clientX, e.clientY)) return;
    const o = this.host.origin();
    const hit = this.hitPlane(d.plane);
    if (!hit) return;
    if (d.mode === 'move') {
      const p = hit.add(d.offset);
      handlers.move(d.id, { x: p.x + o.east, y: o.north - p.z });
    } else if (d.mode === 'lift') {
      handlers.move(d.id, { z: d.z0 + (hit.y - d.hit0.y) });
    } else if (d.mode === 'rotate') {
      let yaw = d.yaw0 + this.angle(d.center, hit) - d.a0;
      if (e.shiftKey) yaw = Math.round(yaw / 15) * 15;
      handlers.rotate(d.id, yaw);
    } else {
      const ratio = Math.max(hit.distanceTo(d.center) / d.d0, 0.02);
      const [sx, sy, sz] = d.size0;
      handlers.scale(
        d.id,
        e.shiftKey
          ? { x: sx, y: sy, z: Math.max(sz * ratio, 0.05) }
          : { x: Math.max(sx * ratio, 0.05), y: Math.max(sy * ratio, 0.05), z: sz },
      );
    }
  };

  private readonly onUp = (e: PointerEvent): void => {
    const clear = this.pendingClear;
    if (clear && Math.hypot(e.clientX - clear.x, e.clientY - clear.y) <= CLICK_SLOP_PX)
      this.host.handlers()?.select(null);
    this.pendingClear = null;
    this.drag = null;
    this.endWindow();
  };

  private watching = false;
  private watchWindow(): void {
    if (this.watching) return;
    this.watching = true;
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
  }
  private endWindow(): void {
    if (!this.watching) return;
    this.watching = false;
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
  }
}
