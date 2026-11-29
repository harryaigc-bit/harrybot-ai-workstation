/**
 * Pointer gestures of the map canvases. One finger/mouse gesture is exactly one of: navigate, brush
 * stroke, add a draft point, drag a rectangle, move the selected object, or click-select. Anything that
 * edits runs through the editor's queue and the engine's single undoable history; Escape, blur, a lost
 * pointer and a tool change cancel an unfinished gesture without touching the document.
 */
import type { MapPoint } from '../../world-map-v2/terrain-brush';
import type { PointerGesture, WorldEditor } from './WorldEditor';
import { pickAt, placeAt, precisionClick, stampBuildingAt } from './ops-pick';
import { addDraftPoint } from './ops-draw';
import { endBrushStroke, startBrushStroke, strokeAt } from './ops-brush';
import { moveObjectDelta } from './ops-scene';

const DRAG_SLOP = 4;

export class GestureHandler {
  private gesture: PointerGesture | null = null;
  constructor(private readonly ed: WorldEditor) {}

  private canvas(): HTMLCanvasElement | null {
    const dom = this.ed.dom;
    if (!dom) return null;
    return this.ed.ui.view === '2d' ? dom.two : dom.three;
  }

  private tool() {
    return this.ed.ui.tool;
  }

  private world2D(e: PointerEvent): MapPoint | null {
    return this.ed.two ? this.ed.two.point(e.clientX, e.clientY) : null;
  }

  /** A hit in either view; the 3D hit is awaited, so callers must re-check the gesture afterwards. */
  private async hit(e: PointerEvent): Promise<MapPoint | null> {
    if (this.ed.ui.view === '2d') return this.world2D(e);
    try {
      return await this.ed.pointerHit3D(e);
    } catch {
      return null;
    }
  }

  onDown(e: PointerEvent): void {
    const ed = this.ed;
    const canvas = this.canvas();
    if (
      !canvas ||
      !ed.dom ||
      (e.target !== ed.dom.two && e.target !== ed.dom.three && e.target !== ed.dom.overlay)
    )
      return;
    const view = ed.ui.view;
    const tool = this.tool();
    const edit = ed.isEditTool(tool);
    this.gesture = { id: e.pointerId, mode: 'none', x0: e.clientX, y0: e.clientY, moved: false };
    const g = this.gesture;
    const panButton =
      e.button === 1 || e.button === 2 || (e.button === 0 && (tool === 'pan' || e.shiftKey));
    if (view === '2d' && panButton) {
      g.mode = 'pan';
      g.bounds = ed.two?.bounds();
      this.capture(e, canvas);
      return;
    }
    if (e.button !== 0) {
      this.gesture = null;
      return;
    }
    if (view === '3d' && (!edit || tool === 'select')) {
      // Navigation is left to the orbit controls; a short click without movement selects.
      g.mode = 'click';
      return;
    }
    if (view === '3d' && tool === 'pan') {
      this.gesture = null;
      return;
    }
    // Edit tools own the left button in both views.
    this.capture(e, canvas);
    if (tool === 'brush') {
      g.mode = 'brush';
      void this.hit(e).then((p) => {
        if (!p || this.gesture !== g) return;
        void startBrushStroke(ed, e.pointerId, p);
      });
    } else if (tool === 'draw-rect' || (tool === 'region' && ed.ui.regionRect)) {
      g.mode = 'rect';
      void this.hit(e).then((p) => {
        if (!p || this.gesture !== g) return;
        g.start = p;
        g.current = p;
        ed.scheduleOverlay();
      });
    } else if (tool === 'move') {
      const selId = ed.ui.selection.kind === 'object' ? ed.ui.selection.id : null;
      const selObj = selId ? ed.scene()?.objects.find((o) => o.id === selId) : undefined;
      const canEdit = selObj ? ed.layerEditable(ed.layerKeyOf(selObj)).ok : false;
      if (selObj && canEdit) {
        g.mode = 'move';
        g.moveId = selObj.id;
        g.moveBase = { east: selObj.transform.east, north: selObj.transform.north };
        void this.hit(e).then((p) => {
          if (!p || this.gesture !== g) return;
          g.moveOrigin = p;
          g.start = p;
          g.current = p;
        });
      } else {
        g.mode = 'click';
      }
    } else if (tool === 'select') {
      g.mode = 'maybe-pan';
      g.bounds = ed.two?.bounds();
    } else {
      g.mode = 'click';
    }
    e.stopPropagation();
    e.preventDefault();
  }

  private capture(e: PointerEvent, canvas: HTMLCanvasElement): void {
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer is already gone */
    }
    e.stopPropagation();
    e.preventDefault();
  }

  onMove(e: PointerEvent): void {
    const ed = this.ed;
    const g = this.gesture;
    if (!g || g.id !== e.pointerId) {
      this.hover(e);
      return;
    }
    const dx = e.clientX - g.x0,
      dy = e.clientY - g.y0;
    if (Math.abs(dx) + Math.abs(dy) > DRAG_SLOP) g.moved = true;
    if (g.mode === 'maybe-pan' && g.moved && ed.ui.view === '2d') g.mode = 'pan';
    if (g.mode === 'pan' && g.bounds && ed.two && ed.dom) {
      const b = g.bounds;
      const rect = ed.dom.two.getBoundingClientRect();
      const cx = (dx / rect.width) * (b.maxX - b.minX);
      const cy = (dy / rect.height) * (b.maxY - b.minY);
      ed.two.setBounds({
        minX: b.minX - cx,
        maxX: b.maxX - cx,
        minY: b.minY + cy,
        maxY: b.maxY + cy,
      });
      ed.requestCoverage();
      e.stopPropagation();
      return;
    }
    if (g.mode === 'brush') {
      e.stopPropagation();
      void this.hit(e).then((p) => {
        if (p && this.gesture === g) strokeAt(ed, p);
      });
      return;
    }
    if (g.mode === 'rect') {
      e.stopPropagation();
      void this.hit(e).then((p) => {
        if (!p || this.gesture !== g) return;
        g.current = p;
        ed.setRectDrag(g.start ?? null, p);
      });
      return;
    }
    if (g.mode === 'move') {
      e.stopPropagation();
      void this.hit(e).then((p) => {
        if (!p || this.gesture !== g || !g.moveId) return;
        if (!g.moveOrigin) {
          g.moveOrigin = p;
          g.start = p;
        }
        g.current = p;
        const dx = p.east - g.moveOrigin.east;
        const dn = p.north - g.moveOrigin.north;
        ed.setMovePreview({ id: g.moveId, east: dx, north: dn });
      });
      return;
    }
    if (g.mode === 'click' || g.mode === 'maybe-pan') this.hover(e);
  }

  private hover(e: PointerEvent): void {
    const ed = this.ed;
    if (
      !ed.dom ||
      !(e.target === ed.dom.two || e.target === ed.dom.three || e.target === ed.dom.overlay)
    )
      return;
    if (ed.ui.view === '2d') {
      const p = this.world2D(e);
      ed.updateCursor(p);
      ed.noteHoverForDraft(p);
      return;
    }
    const tool = this.tool();
    if (!ed.isEditTool(tool) || !ed.hoverAllowed()) return;
    ed.setHoverBusy(true);
    void this.hit(e)
      .then((p) => {
        ed.updateCursor(p);
        ed.noteHoverForDraft(p);
      })
      .finally(() => ed.setHoverBusy(false));
  }

  onUp(e: PointerEvent): void {
    const ed = this.ed;
    const g = this.gesture;
    if (!g || g.id !== e.pointerId) return;
    this.gesture = null;
    const canvas = this.canvas();
    try {
      canvas?.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    if (g.mode === 'pan') {
      e.stopPropagation();
      return;
    }
    if (g.mode === 'brush') {
      e.stopPropagation();
      void this.hit(e).then((p) => {
        void endBrushStroke(ed, p);
      });
      return;
    }
    if (g.mode === 'move') {
      e.stopPropagation();
      ed.setMovePreview(null);
      if (!g.moved) {
        void this.hit(e).then((p) => pickAt(ed, p, { x: e.clientX, y: e.clientY }));
        return;
      }
      void this.hit(e).then((p) => {
        if (!p || !g.moveId || !g.moveOrigin) return;
        const dx = p.east - g.moveOrigin.east;
        const dn = p.north - g.moveOrigin.north;
        if (Math.hypot(dx, dn) > 0.15) void moveObjectDelta(ed, g.moveId, dx, dn);
      });
      return;
    }
    if (g.mode === 'rect') {
      e.stopPropagation();
      void this.hit(e).then((p) => ed.finishRectDrag(g.start ?? null, p));
      return;
    }
    if ((g.mode === 'click' || g.mode === 'maybe-pan') && !g.moved) {
      if (g.mode === 'click' && ed.ui.view === '3d' && this.tool() === 'select') {
        // Orbit controls already saw this gesture; just select under the pointer.
        void this.hit(e).then((p) => pickAt(ed, p, { x: e.clientX, y: e.clientY }));
        return;
      }
      e.stopPropagation();
      const tool = this.tool();
      void this.hit(e).then((p) => {
        if (!p && tool !== 'select' && tool !== 'pan' && tool !== 'move') return;
        void this.click(p, e);
      });
    }
  }

  private async click(point: MapPoint | null, e: PointerEvent): Promise<void> {
    const ed = this.ed;
    const tool = this.tool();
    if (tool === 'select' || tool === 'pan' || tool === 'move')
      return pickAt(ed, point, { x: e.clientX, y: e.clientY });
    if (!point) return;
    if (tool === 'prec-pick' || tool === 'slope-a') return precisionClick(ed, point);
    if (tool === 'place-building') return stampBuildingAt(ed, point);
    if (tool === 'place') return placeAt(ed, point);
    return addDraftPoint(ed, point);
  }

  cancel(): void {
    this.gesture = null;
    this.ed.setMovePreview(null);
  }
}
