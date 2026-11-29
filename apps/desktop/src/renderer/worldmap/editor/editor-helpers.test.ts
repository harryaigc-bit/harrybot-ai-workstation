import { describe, expect, it } from 'vitest';
import { explain } from './explain';
import {
  MAX_SIZE_METERS,
  MIN_SIZE_METERS,
  blankTerrainInput,
  generatedProposal,
  validateBlankSpec,
} from './ops-create';
import { localizedName } from './ops-generate';
import { PANEL_LAYER, PANEL_TITLE } from './ops-panels';

const IDENTITY = {
  projectId: '11111111-1111-4111-8111-111111111111',
  worldMapId: '22222222-2222-4222-8222-222222222222',
  documentId: '33333333-3333-4333-8333-333333333333',
};

describe('explain', () => {
  it('turns engine codes into Chinese reasons', () => {
    expect(explain(new Error('SAVE_RETRY_REQUIRED'))).toContain('重试保存');
    expect(explain(new Error('REVISION_CONFLICT: x'))).toContain('已经变化');
    expect(explain('LOCKED_TERRAIN_ATTACHMENT')).toContain('解锁');
    expect(explain(new Error('READ_ONLY'))).toContain('只读');
  });

  it('strips the Electron invoke prefix and keeps unknown wording visible', () => {
    expect(explain(new Error("Error invoking remote method 'x': Error: 一些原因"))).toContain(
      '一些原因',
    );
    expect(explain(new Error('totally new engine failure'), '失败')).toContain(
      'totally new engine failure',
    );
  });

  it('never returns an empty message', () => {
    expect(explain(undefined, '读取失败').length).toBeGreaterThan(0);
  });
});

describe('blank maps', () => {
  it('derives the cell size from the edge length and the lattice (edge ÷ (points − 1))', () => {
    const input = blankTerrainInput(IDENTITY, {
      sizeMeters: 4000,
      resolution: 193,
      baseElevation: 30,
    });
    expect(input.coordinates.spacingEast).toBeCloseTo(4000 / 192);
    expect(input.bounds).toEqual({ minX: 0, minY: 0, maxX: 192, maxY: 192 });
    expect(input.baseElevation).toBe(30);
    expect(input.identity).toEqual({ ...IDENTITY });
  });

  it('validates size, elevation and resolution', () => {
    const ok = { sizeMeters: 4000, resolution: 192, baseElevation: 0 };
    expect(validateBlankSpec(ok)).toBeNull();
    expect(validateBlankSpec({ ...ok, sizeMeters: MIN_SIZE_METERS - 1 })).toMatch(/尺寸/);
    expect(validateBlankSpec({ ...ok, sizeMeters: MAX_SIZE_METERS + 1 })).toMatch(/尺寸/);
    expect(validateBlankSpec({ ...ok, sizeMeters: Number.NaN })).toMatch(/尺寸/);
    expect(validateBlankSpec({ ...ok, baseElevation: Number.POSITIVE_INFINITY })).toMatch(/高程/);
    expect(validateBlankSpec({ ...ok, resolution: 3 })).toMatch(/分辨率/);
    expect(validateBlankSpec({ ...ok, resolution: 12.5 })).toMatch(/分辨率/);
  });
});

describe('generated terrain', () => {
  const spec = {
    sizeMeters: 2000,
    resolution: 65,
    baseElevation: 10,
    relief: 50,
    mountainDensity: 40,
    seed: 7,
  };

  it('is deterministic for a seed and different for another seed', () => {
    const a = generatedProposal(IDENTITY, spec);
    const b = generatedProposal(IDENTITY, spec);
    const c = generatedProposal(IDENTITY, { ...spec, seed: 8 });
    expect(a.ok && b.ok && c.ok).toBe(true);
    if (!(a.ok && b.ok && c.ok)) return;
    // only the region id is random; the heights follow the seed
    const samples = (v: typeof a.value): string => JSON.stringify(v.samples);
    expect(samples(a.value).length).toBeGreaterThan(100);
    expect(samples(a.value)).toBe(samples(b.value));
    expect(samples(a.value)).not.toBe(samples(c.value));
  });
});

describe('generated object names', () => {
  it('shows Chinese names with the engine numbering', () => {
    expect(localizedName('BUILDING', 'Offline building 3')).toBe('建筑 3');
    expect(localizedName('TREE', 'Offline tree 12')).toBe('树 12');
    expect(localizedName('ROAD', 'Offline road 1')).toBe('道路 1');
    expect(localizedName('FLOOR', 'Floor 2')).toBe('第 2 层');
    expect(localizedName('ROOM', 'Room 4')).toBe('房间 4');
    expect(localizedName('LAKE', 'no number')).toBe('no number');
  });
});

describe('tool panels', () => {
  it('maps every panel to the layer that decides whether it can be used', () => {
    expect(Object.keys(PANEL_LAYER).sort()).toEqual(Object.keys(PANEL_TITLE).sort());
    expect(PANEL_LAYER.terrain).toBe('terrain');
    expect(PANEL_LAYER.water).toBe('water');
    expect(PANEL_LAYER.build).toBe('building');
    expect(PANEL_LAYER.expand).toBe('terrain');
  });
});
