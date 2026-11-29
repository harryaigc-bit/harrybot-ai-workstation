import { describe, expect, it } from 'vitest';
import { createBlankTerrain, captureTerrain } from '@hairuibo/world-map-core';
import { createFixture, fixtureInput } from './fixtures';
import { TerrainSourcingController } from './terrain-sourcing';
import { TerrainEditController } from './edit-controller';
import { buildTile, snapshotTile, projectionTag } from './tile-projection';
import { autoContours, displayOrigin, validateContours } from './contour-settings';
const settings = { kind: 'RAISE' as const, radius: 3, strength: 4, height: 0 };
describe('terrain source integration with one authoritative session', () => {
  it('expands then restores exact old bounds, heights and provenance in one undo/redo', () => {
    const s = createFixture('boundaries'),
      before = s.snapshot(),
      depth = s.state().undoDepth;
    let calls = 0;
    const sources = new TerrainSourcingController(s, () => {
      calls++;
    });
    expect(sources.expand('EAST', 16, 'NATURAL').ok).toBe(true);
    const after = s.snapshot();
    expect(s.state().undoDepth).toBe(depth + 1);
    expect(calls).toBe(1);
    expect(s.terrain.describe().bounds.maxX).toBe(48);
    expect(s.terrain.readSample(0, 0).status).toBe('NO_DATA');
    expect(s.undo(s.state().token).ok).toBe(true);
    expect(s.snapshot()).toEqual(before);
    expect(s.redo(s.state().token).ok).toBe(true);
    expect(s.snapshot()).toEqual(after);
  });
  it('one brush gesture can authorize expansion plus editing as one reversible operation', () => {
    const s = createFixture('flat'),
      sources = new TerrainSourcingController(s, () => {}),
      before = s.snapshot(),
      depth = s.state().undoDepth;
    const controller = new TerrainEditController(
      s,
      () => {},
      (token, path, brush) => sources.brush(token, path, brush, true),
    );
    controller.begin(1, { east: 31, north: 0 }, settings);
    controller.move(1, { east: 35, north: 1 });
    expect(controller.end(1)?.ok).toBe(true);
    expect(s.terrain.describe().bounds.maxX).toBe(38);
    expect(s.terrain.readSample(35, 1).status).toBe('VALID');
    expect(s.state().undoDepth).toBe(depth + 1);
    controller.history(true);
    expect(s.snapshot()).toEqual(before);
    controller.history(false);
    expect(s.terrain.describe().bounds.maxX).toBe(38);
  });
  it('unauthorized/cancelled/invalid edits never expand the world or partially commit', () => {
    const s = createFixture('flat'),
      sources = new TerrainSourcingController(s, () => {}),
      before = s.snapshot();
    expect(sources.brush(s.state().token, [{ east: 100, north: 0 }], settings, false).ok).toBe(
      true,
    );
    expect(s.snapshot()).toEqual(before);
    const controller = new TerrainEditController(
      s,
      () => {},
      (t, p, b) => sources.brush(t, p, b, true),
    );
    controller.begin(1, { east: 35, north: 0 }, settings);
    controller.cancel();
    expect(controller.end(1)).toBeNull();
    expect(s.snapshot()).toEqual(before);
    expect(
      sources.brush(s.state().token, [{ east: 35, north: 0 }], { ...settings, strength: NaN }, true)
        .ok,
    ).toBe(false);
    expect(s.snapshot()).toEqual(before);
  });
  it('stale source proposals and oversized expansions preserve the draft', () => {
    const s = createFixture('flat'),
      sources = new TerrainSourcingController(s, () => {}),
      token = s.state().token,
      before = s.snapshot();
    new TerrainEditController(s, () => {}).numeric({ east: 0, north: 0 }, 8);
    const changed = s.snapshot();
    expect(sources.accept(token, before).ok).toBe(false);
    expect(sources.expand('EAST', 1_000_000, 'NATURAL').ok).toBe(false);
    expect(s.snapshot()).toEqual(changed);
  });
  it('generation stores reproducible samples and can be edited independently afterward', () => {
    const s = createFixture('flat'),
      sources = new TerrainSourcingController(s, () => {});
    expect(
      sources.generate({ minX: -32, minY: -32, maxX: 32, maxY: 32 }, 'ridge-7', 25, 24).ok,
    ).toBe(true);
    const generated = s.snapshot();
    expect(generated.snapshotVersion).toBe('2.2.0');
    expect(generated.sparse?.provenance?.seed).toBe('ridge-7');
    new TerrainEditController(s, () => {}).numeric({ east: 1, north: 1 }, 99);
    expect(s.snapshot()).not.toEqual(generated);
    s.undo(s.state().token);
    expect(s.snapshot()).toEqual(generated);
  });
});
describe('configurable global contours and floating display coordinates', () => {
  it('renders levels outside the old +/-256m band and supports explicit range/interval', () => {
    const s = createFixture('flat');
    new TerrainEditController(s, () => {}).numeric({ east: 1, north: 1 }, 800);
    const tag = projectionTag(s.state().token),
      snapshot = snapshotTile(s.terrain, tag, '0,0', { interval: 100, minimum: 300, maximum: 700 });
    const tile = buildTile(snapshot),
      levels = [];
    for (let i = 1; i < tile.contours.length; i += 3) levels.push(tile.contours[i]);
    expect(levels).toContain(300);
    expect(levels).toContain(700);
    expect(levels.every((n) => n !== undefined && n >= 300 && n <= 700)).toBe(true);
  });
  it('globally adapts range for extreme heights without infinite loops or per-tile levels', () => {
    const s = createFixture('flat');
    new TerrainEditController(s, () => {}).numeric({ east: 1, north: 1 }, 1e30);
    const settings = autoContours(s.terrain);
    expect(() => validateContours(settings)).not.toThrow();
    expect(
      buildTile(snapshotTile(s.terrain, projectionTag(s.state().token), '0,0', settings)).contours
        .length,
    ).toBeLessThan(10000);
    for (const invalid of [
      { interval: 0, minimum: 0, maximum: 1 },
      { interval: 1, minimum: 0, maximum: 1000 },
      { interval: 1, minimum: NaN, maximum: 2 },
    ])
      expect(() => validateContours(invalid)).toThrow();
  });
  it('rebases remote negative indices before Float32 display allocation, preserving fine cell spacing', () => {
    const input = {
      ...fixtureInput(),
      bounds: { minX: -999999, minY: -999999, maxX: -999995, maxY: -999995 },
      coordinates: { ...fixtureInput().coordinates, spacingEast: 0.0001, spacingNorth: 0.0001 },
    };
    const made = createBlankTerrain(input);
    if (!made.ok) throw new Error(made.error.message);
    const s = createFixture('flat'),
      tile = buildTile(snapshotTile(made.value, projectionTag(s.state().token), '-3907,-3907'));
    expect(tile.displayOrigin).toEqual(displayOrigin(made.value));
    expect(tile.positions[0]).toBe(0);
    expect(tile.positions[3]).toBeCloseTo(0.0001, 9);
    expect(tile.positions[2]).toBe(-0);
    expect(captureTerrain(made.value).terrain.coordinates).toEqual(input.coordinates);
  });
});
