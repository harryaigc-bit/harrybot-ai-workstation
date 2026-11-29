/**
 * World Map UI view-model helpers (M08-B16) — pure functions, no React, no IPC.
 *
 * The Renderer never decides business truth. These helpers only FORMAT truth that
 * came from the main process (distance, ETA, speeds) and project it onto the screen
 * (coordinate transform). ETA and passability are NEVER computed here.
 */

import type {
  MapEditSessionState,
  Passability,
  SpatialPosition,
  WorldMapExtent,
} from '@hairuibo/shared-types';

// ---- Errors ---------------------------------------------------------------------

/** A user-facing error: the stable code plus a readable message. */
export interface UiError {
  readonly code: string;
  readonly message: string;
}

/**
 * Electron only carries the STRING form of a handler's rejection to the Renderer
 * ("Error invoking remote method '<channel>': Error: <message>"), so the main process
 * sends the typed error as JSON inside the message. Decode it when present.
 */
function decodeEmbeddedError(message: string): UiError | null {
  const start = message.indexOf('{');
  const end = message.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(message.slice(start, end + 1));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const p = parsed as { code?: unknown; message?: unknown };
    if (typeof p.code !== 'string' || p.code.length === 0) return null;
    if (typeof p.message !== 'string' || p.message.length === 0) return null;
    return { code: p.code, message: p.message };
  } catch {
    return null;
  }
}

/**
 * Normalise anything thrown by an IPC call: the typed error embedded in the message
 * (real Electron), a plain `{ code, message }` object, a real Error, or a string.
 */
export function describeIpcError(error: unknown): UiError {
  if (typeof error === 'object' && error !== null) {
    const e = error as { code?: unknown; message?: unknown };
    if (typeof e.message === 'string') {
      const embedded = decodeEmbeddedError(e.message);
      if (embedded !== null) return embedded;
    }
    const message =
      typeof e.message === 'string' && e.message.length > 0 ? e.message : 'Unknown error';
    const code = typeof e.code === 'string' && e.code.length > 0 ? e.code : 'UNKNOWN_ERROR';
    return { code, message };
  }
  if (typeof error === 'string' && error.length > 0)
    return { code: 'UNKNOWN_ERROR', message: error };
  return { code: 'UNKNOWN_ERROR', message: 'Unknown error' };
}

// ---- Formatting -------------------------------------------------------------------

/** Seconds → "1d 2h", "3h 05m", "4m 09s", "12s". Non-finite / negative → "—". */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.round(seconds);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${pad(m)}m`;
  if (m > 0) return `${m}m ${pad(s)}s`;
  return `${s}s`;
}

/** Meters → "850 m" / "12.35 km". */
export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '—';
  if (meters < 1000) return `${Math.round(meters * 10) / 10} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

/** Meters per second → "1.40 m/s (5.0 km/h)". Display only. */
export function formatSpeed(metersPerSecond: number): string {
  if (!Number.isFinite(metersPerSecond) || metersPerSecond <= 0) return '—';
  return `${metersPerSecond.toFixed(2)} m/s (${(metersPerSecond * 3.6).toFixed(1)} km/h)`;
}

/** Bytes → "512 B", "1.5 KB", "12.0 MB", "256 MB". Display only. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** Parse user text into a finite number; anything else → null. */
export function parseNumberInput(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/** Autosave status line for the toolbar. */
export function autosaveLabel(edit: MapEditSessionState | null): string {
  if (edit === null) return '尚无修改';
  const a = edit.autosave;
  switch (a.status) {
    case 'IDLE':
      return '尚无修改';
    case 'SAVING':
      return '正在保存…';
    case 'SAVED':
      return `已自动保存（${a.revision} 项修改）`;
    case 'FAILED':
      return `保存失败：${a.lastError ?? '未知错误'}`;
  }
}

// ---- Stage zoom and scale bar (view only: nothing is stored, no coordinate changes) -------

/** Zoom steps of the 2D stage; 1 is the whole map. */
export const ZOOM_STEPS: readonly number[] = [1, 1.5, 2, 3, 4, 6];

/**
 * The part of `extent` visible at `zoom` around `center`, clamped inside the extent so the map can
 * never be moved out of view. Zoom 1 (or less) is the whole extent.
 */
export function zoomExtent(
  extent: WorldMapExtent,
  zoom: number,
  center: SpatialPosition,
): WorldMapExtent {
  if (!(zoom > 1)) return extent;
  const w = (extent.maxX - extent.minX) / zoom;
  const h = (extent.maxY - extent.minY) / zoom;
  const cx = Math.min(Math.max(center.x, extent.minX + w / 2), extent.maxX - w / 2);
  const cy = Math.min(Math.max(center.y, extent.minY + h / 2), extent.maxY - h / 2);
  return { minX: cx - w / 2, maxX: cx + w / 2, minY: cy - h / 2, maxY: cy + h / 2 };
}

export interface ScaleBar {
  /** Bar length in viewBox pixels. */
  readonly pixels: number;
  /** "500 米" / "2 公里". */
  readonly label: string;
}

/** A 1 / 2 / 5 × 10ⁿ metre bar of about `targetPixels`, from the pixels-per-metre of the transform. */
export function scaleBar(pixelsPerMeter: number, targetPixels = 120): ScaleBar | null {
  if (!Number.isFinite(pixelsPerMeter) || pixelsPerMeter <= 0) return null;
  const raw = targetPixels / pixelsPerMeter;
  const power = 10 ** Math.floor(Math.log10(raw));
  const lead = raw / power;
  const nice = (lead >= 5 ? 5 : lead >= 2 ? 2 : 1) * power;
  const label = nice >= 1000 ? `${nice / 1000} 公里` : `${nice} 米`;
  return { pixels: nice * pixelsPerMeter, label };
}

// ---- Passability presentation ---------------------------------------------------------

export function passabilityColor(passability: Passability | null): string {
  switch (passability) {
    case 'IMPASSABLE':
      return '#c0392b';
    case 'RESTRICTED':
      return '#d68910';
    case 'SEASONAL':
      return '#2e86c1';
    case 'CUSTOM':
      return '#8e44ad';
    case 'PASSABLE':
    case null:
      return '#27ae60';
  }
}

// ---- Coordinate transform (world meters ⇄ screen pixels) --------------------------------

export interface ViewTransform {
  /** Pixels per world meter. */
  readonly scale: number;
  readonly toScreen: (p: SpatialPosition) => { readonly x: number; readonly y: number };
  readonly toWorld: (p: { readonly x: number; readonly y: number }) => SpatialPosition;
  readonly width: number;
  readonly height: number;
}

/**
 * Fit a world extent into a viewport, keeping aspect ratio, north (+y) up, with padding.
 * A degenerate extent (zero width/height) is widened so the transform stays valid.
 */
export function createViewTransform(
  extent: WorldMapExtent,
  width: number,
  height: number,
  padding = 16,
): ViewTransform {
  const w = Math.max(extent.maxX - extent.minX, 1e-6);
  const h = Math.max(extent.maxY - extent.minY, 1e-6);
  const innerW = Math.max(width - padding * 2, 1);
  const innerH = Math.max(height - padding * 2, 1);
  const scale = Math.min(innerW / w, innerH / h);
  const offsetX = padding + (innerW - w * scale) / 2;
  const offsetY = padding + (innerH - h * scale) / 2;
  return {
    scale,
    width,
    height,
    toScreen: (p) => ({
      x: offsetX + (p.x - extent.minX) * scale,
      y: offsetY + (extent.maxY - p.y) * scale,
    }),
    toWorld: (p) => ({
      x: extent.minX + (p.x - offsetX) / scale,
      y: extent.maxY - (p.y - offsetY) / scale,
    }),
  };
}

/** SVG polyline `points` attribute for a world-space path. */
export function polylinePoints(points: readonly SpatialPosition[], t: ViewTransform): string {
  return points
    .map((p) => {
      const s = t.toScreen(p);
      return `${round2(s.x)},${round2(s.y)}`;
    })
    .join(' ');
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** The extent used to draw a map: its own, or a box around the content, or a default. */
export function drawingExtent(
  mapExtent: WorldMapExtent | null,
  points: readonly SpatialPosition[],
): WorldMapExtent {
  if (mapExtent !== null) return mapExtent;
  if (points.length === 0) return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const pad = Math.max(maxX - minX, maxY - minY, 1) * 0.1;
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/** Round a clicked world position to 2 decimals so stored coordinates stay readable. */
export function roundPosition(p: SpatialPosition): SpatialPosition {
  return { x: round2(p.x), y: round2(p.y) };
}

/**
 * Convert a pointer position (client pixels) over an SVG element into WORLD coordinates.
 * `rect` is the element's bounding box; the SVG uses a viewBox of transform.width x transform.height.
 */
export function clientToWorld(
  clientX: number,
  clientY: number,
  rect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
  transform: ViewTransform,
): SpatialPosition {
  const w = rect.width > 0 ? rect.width : transform.width;
  const h = rect.height > 0 ? rect.height : transform.height;
  return transform.toWorld({
    x: ((clientX - rect.left) * transform.width) / w,
    y: ((clientY - rect.top) * transform.height) / h,
  });
}
