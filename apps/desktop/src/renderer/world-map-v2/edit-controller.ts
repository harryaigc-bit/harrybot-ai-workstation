import type {
  TerrainEditReceipt,
  TerrainSessionToken,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import { sampleHeight } from '@hairuibo/world-map-core';
import { WorldMapDocumentSession } from './document-session';
import { planBrush, type BrushSettings, type MapPoint } from './terrain-brush';

/** Both projections call this controller. No GPU position/height is persisted. */
export class TerrainEditController {
  private stroke: {
    pointerId: number;
    token: TerrainSessionToken;
    path: MapPoint[];
    settings: BrushSettings;
  } | null = null;
  constructor(
    readonly session: WorldMapDocumentSession,
    private readonly changed: (receipt: TerrainEditReceipt) => void,
    private readonly strokeExecutor?: (
      token: TerrainSessionToken,
      path: readonly MapPoint[],
      settings: BrushSettings,
    ) => TerrainV2Result<TerrainEditReceipt>,
  ) {}
  begin(pointerId: number, point: MapPoint, settings: BrushSettings): boolean {
    if (this.stroke || this.session.state().closed) return false;
    this.stroke = {
      pointerId,
      token: this.session.state().token,
      path: [{ ...point }],
      settings: { ...settings },
    };
    return true;
  }
  move(pointerId: number, point: MapPoint): boolean {
    const s = this.stroke;
    if (!s || s.pointerId !== pointerId) return false;
    const last = s.path.at(-1);
    if (last && last.east === point.east && last.north === point.north) return true;
    if (s.path.length >= 256) {
      this.cancel();
      return false;
    }
    s.path.push({ ...point });
    return true;
  }
  end(pointerId: number): TerrainV2Result<TerrainEditReceipt> | null {
    const s = this.stroke;
    if (!s || s.pointerId !== pointerId) return null;
    this.stroke = null;
    let result: TerrainV2Result<TerrainEditReceipt>;
    if (this.strokeExecutor) result = this.strokeExecutor(s.token, s.path, s.settings);
    else {
      const planned = planBrush(this.session.terrain, s.path, s.settings);
      if (!planned.ok) return planned;
      result = this.session.applyPatch(s.token, planned.value);
    }
    if (result.ok) this.changed(result.value);
    return result;
  }
  cancel(): void {
    this.stroke = null;
  }
  read(point: MapPoint): import('@hairuibo/shared-types').TerrainHeightResult {
    return sampleHeight(this.session.terrain, point.east, point.north);
  }
  numeric(point: MapPoint, height: number): TerrainV2Result<TerrainEditReceipt> {
    this.cancel();
    const d = this.session.terrain.describe(),
      c = d.coordinates;
    const x = Math.round((point.east - c.originEast) / c.spacingEast),
      y = Math.round((point.north - c.originNorth) / c.spacingNorth);
    // Numeric mode preserves NoData; a future explicit validity editor may fill holes.
    if (this.session.terrain.readSample(x, y).status !== 'VALID')
      return {
        ok: false,
        error: { code: 'NO_DATA', message: 'Numeric edit requires a valid terrain vertex' },
      };
    const result = this.session.apply(this.session.state().token, {
      schemaVersion: d.schemaVersion,
      identity: d.identity,
      kind: 'SET_ELEVATION',
      samples: [{ x, y }],
      elevation: height,
    });
    if (result.ok) this.changed(result.value);
    return result;
  }
  history(undo: boolean): void {
    this.cancel();
    const token = this.session.state().token;
    const result = undo ? this.session.undo(token) : this.session.redo(token);
    if (result.ok && result.value) this.changed(result.value);
  }
}
