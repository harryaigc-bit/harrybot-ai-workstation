import type {
  TerrainEditReceipt,
  TerrainIndexBounds,
  TerrainSessionToken,
  TerrainSnapshot,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import {
  captureTerrain,
  expansionBounds,
  generateTerrain,
  planTerrainExpansion,
  restoreTerrain,
} from '@hairuibo/world-map-core';
import type { WorldMapDocumentSession } from './document-session';
import { planBrush, type BrushSettings, type MapPoint } from './terrain-brush';

/** All sources are proposals; only session.restore commits, once and reversibly. */
export class TerrainSourcingController {
  constructor(
    readonly session: WorldMapDocumentSession,
    private readonly changed: (r: TerrainEditReceipt) => void,
  ) {}
  generate(
    bounds: TerrainIndexBounds,
    seed: string,
    amplitude: number,
    wavelength: number,
  ): TerrainV2Result<TerrainEditReceipt> {
    const token = this.session.state().token;
    const proposal = generateTerrain(
      { ...this.session.snapshot().terrain, bounds },
      { seed, amplitude, wavelength },
    );
    return proposal.ok ? this.accept(token, proposal.value) : proposal;
  }
  expand(
    direction: 'NORTH' | 'SOUTH' | 'EAST' | 'WEST',
    extent: number,
    mode: 'FLAT' | 'NATURAL',
  ): TerrainV2Result<TerrainEditReceipt> {
    const token = this.session.state().token,
      target = expansionBounds(this.session.terrain, direction, extent);
    if (!target.ok) return target;
    const proposal = planTerrainExpansion(
      this.session.terrain,
      target.value,
      { mode },
      this.session.snapshot(),
    );
    return proposal.ok ? this.accept(token, proposal.value) : proposal;
  }
  accept(
    token: TerrainSessionToken,
    snapshot: TerrainSnapshot,
  ): TerrainV2Result<TerrainEditReceipt> {
    const applied = this.session.restore(token, {
      ...snapshot,
      ...(this.session.snapshot().scene ? { scene: this.session.snapshot().scene } : {}),
    });
    if (applied.ok) this.changed(applied.value);
    return applied;
  }
  brush(
    token: TerrainSessionToken,
    path: readonly MapPoint[],
    settings: BrushSettings,
    autoExpand: boolean,
  ): TerrainV2Result<TerrainEditReceipt> {
    const d = this.session.terrain.describe(),
      c = d.coordinates,
      b = d.bounds;
    if (
      !path.length ||
      path.some((p) => !Number.isFinite(p.east) || !Number.isFinite(p.north)) ||
      !Number.isFinite(settings.radius) ||
      settings.radius <= 0
    )
      return {
        ok: false,
        error: { code: 'INVALID_COMMAND', message: 'Invalid expansion brush path/radius' },
      };
    const target = {
      minX: Math.min(
        b.minX,
        ...path.map((p) => Math.floor((p.east - c.originEast - settings.radius) / c.spacingEast)),
      ),
      minY: Math.min(
        b.minY,
        ...path.map((p) =>
          Math.floor((p.north - c.originNorth - settings.radius) / c.spacingNorth),
        ),
      ),
      maxX: Math.max(
        b.maxX,
        ...path.map((p) => Math.ceil((p.east - c.originEast + settings.radius) / c.spacingEast)),
      ),
      maxY: Math.max(
        b.maxY,
        ...path.map((p) => Math.ceil((p.north - c.originNorth + settings.radius) / c.spacingNorth)),
      ),
    };
    const outside =
      target.minX !== b.minX ||
      target.minY !== b.minY ||
      target.maxX !== b.maxX ||
      target.maxY !== b.maxY;
    if (!outside || !autoExpand) {
      const plan = planBrush(this.session.terrain, path, settings);
      return plan.ok ? this.session.applyPatch(token, plan.value) : plan;
    }
    const expanded = planTerrainExpansion(
      this.session.terrain,
      target,
      { mode: 'NATURAL' },
      this.session.snapshot(),
    );
    if (!expanded.ok) return expanded;
    const staged = restoreTerrain(expanded.value);
    if (!staged.ok) return staged;
    const brush = planBrush(staged.value, path, settings);
    if (!brush.ok) return brush;
    const edited = staged.value.applyPatch(brush.value, staged.value.describe().draftRevision);
    if (!edited.ok) return edited;
    // No changed callback here: the edit controller emits exactly one receipt.
    return this.session.restore(token, {
      ...captureTerrain(staged.value),
      ...(this.session.snapshot().scene ? { scene: this.session.snapshot().scene } : {}),
    });
  }
}
