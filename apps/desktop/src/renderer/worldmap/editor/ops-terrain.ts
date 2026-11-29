/**
 * Terrain operations that go through the engine's validated proposals: numeric elevation / slope control,
 * world expansion, display units and uniform scale. Every one is a proposal that the engine validates
 * completely and publishes as one undo entry; none of them saves.
 */
import {
  planTerrainExpansion,
  previewControlPointConstraint,
  previewDisplayUnits,
  previewSlopeConstraint,
  previewWorldScale,
  restoreTerrain,
} from '@hairuibo/world-map-core';
import type { TerrainIndexBounds, TerrainSnapshot, TerrainV2Result } from '@hairuibo/shared-types';
import { proposeWorld } from '../../world-map-v2/unified-operations';
import type { WorldEditor } from './WorldEditor';
import type { DisplayUnit } from './types';

const MAX_LOGICAL_SAMPLES = 8_388_608;

async function propose(
  ed: WorldEditor,
  plan: (snapshot: TerrainSnapshot) => TerrainV2Result<TerrainSnapshot>,
): Promise<{ ok: boolean; message?: string }> {
  const result = await proposeWorld(ed.session, ed.session.token(), plan);
  if (!result.ok) return { ok: false, message: result.error.message };
  ed.changed(result.value);
  return { ok: true };
}

function snap(ed: WorldEditor, value: number, axis: 'east' | 'north'): number {
  const c = ed.document.describe().coordinates;
  const origin = axis === 'east' ? c.originEast : c.originNorth;
  const spacing = axis === 'east' ? c.spacingEast : c.spacingNorth;
  return origin + Math.round((value - origin) / spacing) * spacing;
}

function indexRegion(
  ed: WorldEditor,
  east: number[],
  north: number[],
  margin: number,
): TerrainIndexBounds {
  const d = ed.document.describe();
  const c = d.coordinates;
  return {
    minX: Math.max(
      d.bounds.minX,
      Math.floor((Math.min(...east) - margin - c.originEast) / c.spacingEast),
    ),
    maxX: Math.min(
      d.bounds.maxX,
      Math.ceil((Math.max(...east) + margin - c.originEast) / c.spacingEast),
    ),
    minY: Math.max(
      d.bounds.minY,
      Math.floor((Math.min(...north) - margin - c.originNorth) / c.spacingNorth),
    ),
    maxY: Math.min(
      d.bounds.maxY,
      Math.ceil((Math.max(...north) + margin - c.originNorth) / c.spacingNorth),
    ),
  };
}

/** Applies the control points (grouped by influence radius) and the slope line as proposals. */
export async function applyPrecision(ed: WorldEditor): Promise<boolean> {
  const p = ed.ui.precision;
  const block = ed.layerEditable('terrain');
  if (!block.ok) {
    ed.setStatus('rejected', `已拒绝：${block.reason}`);
    return false;
  }
  const ok = await ed.execute('数值高程', async () => {
    const byRadius = new Map<number, typeof p.points>();
    for (const point of p.points) {
      if (!Number.isFinite(point.elevation) || !Number.isFinite(point.radius))
        return { ok: false, message: '存在无效数值，未应用' };
      byRadius.set(point.radius, [...(byRadius.get(point.radius) ?? []), point]);
    }
    for (const [radius, points] of byRadius) {
      const snapped = points.map((q) => ({
        east: snap(ed, q.east, 'east'),
        north: snap(ed, q.north, 'north'),
        elevation: q.elevation,
      }));
      const region = indexRegion(
        ed,
        snapped.map((q) => q.east),
        snapped.map((q) => q.north),
        radius,
      );
      const result = await propose(ed, (snapshot) =>
        previewControlPointConstraint(snapshot, { region, points: snapped, radius }),
      );
      if (!result.ok) return result;
    }
    if (p.slope?.a && p.slope.b) {
      const a = {
        east: snap(ed, p.slope.a.east, 'east'),
        north: snap(ed, p.slope.a.north, 'north'),
      };
      const b = {
        east: snap(ed, p.slope.b.east, 'east'),
        north: snap(ed, p.slope.b.north, 'north'),
      };
      const elevation = await ed.sampleAt(a.east, a.north);
      if (elevation === null) return { ok: false, message: 'NO_DATA' };
      const region = indexRegion(ed, [a.east, b.east], [a.north, b.north], 120);
      const percent = p.slope.percent;
      const result = await propose(ed, (snapshot) =>
        previewSlopeConstraint(snapshot, {
          region,
          start: { ...a, elevation },
          end: b,
          gradePercent: percent,
        }),
      );
      if (!result.ok) return result;
    }
    return undefined;
  });
  if (ok) {
    ed.setPrecision({ points: [], selected: -1, slope: null });
    ed.setTool('prec-pick');
  }
  return ok;
}

export interface ExpandPreview {
  readonly bounds: TerrainIndexBounds;
  readonly cells: { x: number; y: number };
  readonly meters: { x: number; y: number };
  readonly over: boolean;
  readonly reason: string | null;
}

export function previewExpansion(ed: WorldEditor): ExpandPreview {
  const e = ed.ui.expand;
  const d = ed.document.describe();
  const c = d.coordinates;
  const cells = Math.max(1, Math.round(e.extent / c.spacingEast));
  const bounds: TerrainIndexBounds = {
    minX: d.bounds.minX - (e.dirs.includes('w') ? cells : 0),
    maxX: d.bounds.maxX + (e.dirs.includes('e') ? cells : 0),
    minY: d.bounds.minY - (e.dirs.includes('s') ? cells : 0),
    maxY: d.bounds.maxY + (e.dirs.includes('n') ? cells : 0),
  };
  const nx = bounds.maxX - bounds.minX,
    ny = bounds.maxY - bounds.minY;
  const reason = !e.dirs.length
    ? '请至少选择一个方向。'
    : (nx + 1) * (ny + 1) > MAX_LOGICAL_SAMPLES
      ? `扩展后将有 ${nx + 1} × ${ny + 1} 个格点，超出引擎的世界规模上限（约 838 万个格点）。请减小范围。`
      : null;
  return {
    bounds,
    cells: { x: nx, y: ny },
    meters: { x: nx * c.spacingEast, y: ny * c.spacingNorth },
    over: reason !== null,
    reason,
  };
}

/** The only way the world grows: an explicit, previewed, undoable operation (never the camera). */
export async function confirmExpansion(ed: WorldEditor): Promise<boolean> {
  const preview = previewExpansion(ed);
  if (preview.over) {
    ed.setStatus('invalid', preview.reason ?? '扩展范围无效');
    return false;
  }
  const block = ed.layerEditable('terrain');
  if (!block.ok) {
    ed.setStatus('rejected', `已拒绝：${block.reason}`);
    return false;
  }
  const mode = ed.ui.expand.strategy === 'natural' ? 'NATURAL' : 'FLAT';
  const ok = await ed.execute('扩展世界', async () => {
    return propose(ed, (snapshot) => {
      const reader = restoreTerrain(snapshot);
      if (!reader.ok) return reader;
      const expanded = planTerrainExpansion(reader.value, preview.bounds, { mode }, snapshot);
      return expanded.ok
        ? {
            ok: true as const,
            value: { ...expanded.value, ...(snapshot.scene ? { scene: snapshot.scene } : {}) },
          }
        : expanded;
    });
  });
  if (ok) {
    ed.fitWorld();
    ed.three?.resetCamera();
    ed.requestCoverage();
  }
  return ok;
}

export function setDisplayUnit(ed: WorldEditor, unit: DisplayUnit): Promise<boolean> {
  return ed.execute('修改显示单位', () =>
    propose(ed, (snapshot) =>
      previewDisplayUnits(snapshot, {
        displayUnit: unit.unit,
        abstractUnitsPerMeter: unit.abstractUnitsPerMeter,
      }),
    ),
  );
}

/** Uniform physical rescale of the whole world (terrain, heights and every object) about the world origin. */
export function scaleWorld(ed: WorldEditor, factor: number): Promise<boolean> {
  return ed.execute('整体缩放地图', async () => {
    const result = await propose(ed, (snapshot) =>
      previewWorldScale(snapshot, { factor, externalReferences: false }),
    );
    if (result.ok) {
      ed.fitWorld();
      ed.three?.resetCamera();
    }
    return result;
  });
}
