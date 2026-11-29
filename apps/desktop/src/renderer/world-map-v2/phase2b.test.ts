import { describe, it, expect } from 'vitest';
import { Ray, Vector3 } from 'three';
import { createBlankTerrain, sampleHeight } from '@hairuibo/world-map-core';
import type { TerrainReader } from '@hairuibo/shared-types';
import { createFixture, fixtureInput, fixtureNames } from './fixtures';
import { WorldMapDocumentSession } from './document-session';
import { planBrush, type BrushSettings } from './terrain-brush';
import { TerrainEditController } from './edit-controller';
import {
  buildTile,
  projectionTag,
  renderTileIds,
  snapshotTile,
  type TileProjection,
} from './tile-projection';

import { authoritativeRayHit } from './terrain-views';
const brush: BrushSettings = { kind: 'RAISE', radius: 4, strength: 6, height: 12 };
const point = { east: 0, north: 0 };
const tag = (s: WorldMapDocumentSession) => projectionTag(s.state().token);
function elevation(reader: TerrainReader, x: number, y: number): number {
  const r = reader.readSample(x, y);
  if (r.status !== 'VALID') throw new Error(r.status);
  return r.elevation;
}

describe('Phase 2B geometry and projections', () => {
  it.each(fixtureNames)('builds reproducible %s relief', (name) => {
    const a = createFixture(name),
      b = createFixture(name);
    for (const id of renderTileIds(a.terrain))
      expect(buildTile(snapshotTile(a.terrain, tag(a), id)).positions).toEqual(
        buildTile(snapshotTile(b.terrain, tag(b), id)).positions,
      );
  });
  it('matches normal and elevation vertices at all four negative/positive tile corners', () => {
    const s = createFixture('ridge'),
      corners: number[][] = [];
    for (const id of renderTileIds(s.terrain)) {
      const p = buildTile(snapshotTile(s.terrain, tag(s), id));
      for (let i = 0; i < p.positions.length; i += 3)
        if (p.positions[i] === 0 && p.positions[i + 2] === 0)
          corners.push([...p.positions.slice(i, i + 3), ...p.normals.slice(i, i + 3)]);
    }
    expect(corners).toHaveLength(4);
    for (const corner of corners) expect(corner).toEqual(corners[0]);
  });
  it('uses exact positive 256 edge and shared global contour endpoints', () => {
    const base = fixtureInput(),
      made = createBlankTerrain({ ...base, bounds: { minX: 254, minY: -2, maxX: 258, maxY: 2 } });
    if (!made.ok) throw new Error('fixture');
    const d = made.value,
      changes = [];
    for (let y = -2; y <= 2; y++)
      for (let x = 254; x <= 258; x++)
        changes.push({
          x,
          y,
          before: { valid: true, elevation: 0 },
          after: { valid: true, elevation: y * 10 + 3 },
        });
    expect(d.applyPatch({ schemaVersion: '2.0.0', identity: base.identity, changes }, 0).ok).toBe(
      true,
    );
    const t = { ...tag(createFixture('flat')), draftRevision: 1 };
    const a = buildTile(snapshotTile(d, t, '0,0')),
      b = buildTile(snapshotTile(d, t, '1,0'));
    const edge = (p: TileProjection) => {
      const result = [];
      for (let i = 0; i < p.contours.length; i += 3)
        if (p.contours[i] === 256) result.push([...p.contours.slice(i, i + 3)]);
      return result;
    };
    expect(edge(a).length).toBeGreaterThan(0);
    expect(edge(a)).toEqual(edge(b));
  });
  it('mesh planes, sampler and authoritative ray follow SW–NE diagonal', () => {
    const s = createFixture('flat');
    const d = s.terrain.describe();
    s.apply(s.state().token, {
      schemaVersion: d.schemaVersion,
      identity: d.identity,
      kind: 'SET_ELEVATION',
      samples: [{ x: 1, y: 1 }],
      elevation: 16,
    });
    expect(sampleHeight(s.terrain, 0.75, 0.25)).toEqual({ status: 'VALID', elevation: 4 });
    expect(
      authoritativeRayHit(s.terrain, new Ray(new Vector3(0.75, 30, -0.25), new Vector3(0, -1, 0))),
    ).toEqual({ east: 0.75, north: 0.25 });
    const p = buildTile(snapshotTile(s.terrain, tag(s), '0,0'));
    expect([...p.indices.slice(0, 6)]).toEqual([0, 1, 34, 0, 34, 33]);
  });
  it('omits faces/contours crossing NoData and never hits a hole', () => {
    const s = createFixture('boundaries');
    expect(
      authoritativeRayHit(s.terrain, new Ray(new Vector3(0, 100, 0), new Vector3(0, -1, 0))),
    ).toBeNull();
    for (const id of renderTileIds(s.terrain)) {
      const p = buildTile(snapshotTile(s.terrain, tag(s), id));
      for (const i of p.indices)
        expect(
          s.terrain.readSample(p.positions[i * 3] ?? 0, -(p.positions[i * 3 + 2] ?? 0)).status,
        ).toBe('VALID');
    }
  });
  it('bounds extreme-elevation contour extraction', () => {
    const s = createFixture('flat'),
      d = s.terrain.describe();
    s.apply(s.state().token, {
      schemaVersion: d.schemaVersion,
      identity: d.identity,
      kind: 'SET_ELEVATION',
      samples: [{ x: 1, y: 1 }],
      elevation: 1e30,
    });
    expect(buildTile(snapshotTile(s.terrain, tag(s), '0,0')).contours.length).toBeLessThan(10000);
  });
});

describe('Phase 2B shared gestures', () => {
  it.each(['RAISE', 'LOWER', 'FLATTEN', 'SMOOTH'] as const)(
    '%s changes authoritative samples and restores exact undo/redo',
    (kind) => {
      const s = createFixture('ridge'),
        before = elevation(s.terrain, 0, 0),
        depth = s.state().undoDepth;
      const control = new TerrainEditController(s, () => {});
      expect(
        control.begin(1, point, {
          ...brush,
          kind,
          strength: kind === 'RAISE' || kind === 'LOWER' ? 6 : 1,
        }),
      ).toBe(true);
      control.move(1, { east: 1, north: 1 });
      expect(control.end(1)?.ok).toBe(true);
      const after = elevation(s.terrain, 0, 0);
      expect(after).not.toBe(before);
      expect(s.state().undoDepth).toBe(depth + 1);
      control.history(true);
      expect(elevation(s.terrain, 0, 0)).toBe(before);
      control.history(false);
      expect(elevation(s.terrain, 0, 0)).toBe(after);
    },
  );
  it('path subdivision and repeated/overlapping segments produce equal patches', () => {
    const s = createFixture('flat'),
      a = { east: -2, north: 0 },
      b = { east: 2, north: 0 };
    expect(planBrush(s.terrain, [a, b], brush)).toEqual(
      planBrush(s.terrain, [a, point, b, point, a, b], brush),
    );
  });
  it('cancel and competing pointers do not mutate or add undo entries', () => {
    const s = createFixture('flat'),
      c = new TerrainEditController(s, () => {}),
      before = s.state();
    c.begin(1, point, brush);
    expect(c.begin(2, point, brush)).toBe(false);
    expect(c.end(2)).toBeNull();
    c.cancel();
    expect(c.end(1)).toBeNull();
    expect(s.state()).toEqual(before);
  });
  it('stale gesture rejects atomically after concurrent numeric edit', () => {
    const s = createFixture('flat'),
      a = new TerrainEditController(s, () => {}),
      b = new TerrainEditController(s, () => {});
    a.begin(1, point, brush);
    b.numeric(point, 3);
    expect(a.end(1)).toMatchObject({ ok: false, error: { code: 'REVISION_CONFLICT' } });
    expect(elevation(s.terrain, 0, 0)).toBe(3);
  });
  it('numeric edits from both view controllers share state and invalidate redo', () => {
    const s = createFixture('flat'),
      two = new TerrainEditController(s, () => {}),
      three = new TerrainEditController(s, () => {});
    two.numeric(point, 9);
    expect(three.read(point)).toEqual({ status: 'VALID', elevation: 9 });
    three.history(true);
    three.numeric(point, -3);
    expect(two.read(point)).toEqual({ status: 'VALID', elevation: -3 });
    expect(s.state().redoDepth).toBe(0);
  });
  it('preserves mixed NoData, and dirty halo includes four display tiles', () => {
    const s = createFixture('boundaries');
    let ids: readonly string[] = [];
    const c = new TerrainEditController(s, (r) => {
      ids = r.dirty.renderTileIds;
    });
    c.begin(1, point, { ...brush, radius: 7 });
    c.end(1);
    expect(s.terrain.readSample(0, 0).status).toBe('NO_DATA');
    expect(ids).toHaveLength(4);
    expect(c.numeric(point, 8).ok).toBe(false);
  });
  it('rejects budgets and invalid settings without partial writes', () => {
    const s = createFixture('flat'),
      before = s.state();
    expect(planBrush(s.terrain, [point], { ...brush, radius: NaN }).ok).toBe(false);
    expect(
      planBrush(
        s.terrain,
        Array.from({ length: 257 }, () => point),
        brush,
      ).ok,
    ).toBe(false);
    const c = new TerrainEditController(s, () => {});
    c.begin(1, point, brush);
    for (let i = 0; i < 260; i++) c.move(1, { east: i / 100, north: 0 });
    expect(c.end(1)).toBeNull();
    expect(s.state()).toEqual(before);
  });
  it('disposal rejects active gesture and remount gets independent epoch', () => {
    const s = createFixture('flat'),
      c = new TerrainEditController(s, () => {});
    c.begin(1, point, brush);
    s.dispose();
    expect(c.end(1)).toMatchObject({ ok: false, error: { code: 'SESSION_CLOSED' } });
    expect(createFixture('flat').state().token.sessionEpoch).not.toBe(s.state().token.sessionEpoch);
  });
});
