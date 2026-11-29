/**
 * World Map view-model helper tests (M08-B16) — pure functions.
 */

import { describe, it, expect } from 'vitest';
import type { MapEditSessionState } from '@hairuibo/shared-types';
import {
  autosaveLabel,
  clientToWorld,
  createViewTransform,
  describeIpcError,
  drawingExtent,
  formatBytes,
  formatDistance,
  formatDuration,
  formatSpeed,
  parseNumberInput,
  passabilityColor,
  polylinePoints,
  roundPosition,
  scaleBar,
  zoomExtent,
  ZOOM_STEPS,
} from './viewModel';

describe('describeIpcError', () => {
  it('reads the serialized { code, message } object the main process rejects with', () => {
    expect(describeIpcError({ code: 'HAIRUIBO_WORLDMAP_E_1105', message: 'unreachable' })).toEqual({
      code: 'HAIRUIBO_WORLDMAP_E_1105',
      message: 'unreachable',
    });
  });

  it('decodes the typed error Electron carries inside the wrapped message', () => {
    const payload = JSON.stringify({
      code: 'HAIRUIBO_WORLDMAP_E_1105',
      message: 'No passable path',
      context: { x: 1 },
    });
    const wrapped = new Error(
      `Error invoking remote method 'hairuibo:worldmap:edit-apply': WorldMapIpcError: ${payload}`,
    );
    expect(describeIpcError(wrapped)).toEqual({
      code: 'HAIRUIBO_WORLDMAP_E_1105',
      message: 'No passable path',
    });
    // an in-process rejection with BOTH a code property and the JSON message shows the readable text
    const inProcess = Object.assign(new Error(payload), { code: 'HAIRUIBO_WORLDMAP_E_1105' });
    expect(describeIpcError(inProcess)).toEqual({
      code: 'HAIRUIBO_WORLDMAP_E_1105',
      message: 'No passable path',
    });
  });

  it('ignores braces that are not a typed error', () => {
    expect(describeIpcError(new Error('bad {json: here}'))).toEqual({
      code: 'UNKNOWN_ERROR',
      message: 'bad {json: here}',
    });
    expect(describeIpcError(new Error('x {"code":1,"message":2} y')).code).toBe('UNKNOWN_ERROR');
    expect(describeIpcError(new Error('{"code":"","message":"m"}')).code).toBe('UNKNOWN_ERROR');
  });

  it('tolerates real Errors, strings and junk', () => {
    expect(describeIpcError(new Error('boom'))).toEqual({ code: 'UNKNOWN_ERROR', message: 'boom' });
    expect(describeIpcError('plain')).toEqual({ code: 'UNKNOWN_ERROR', message: 'plain' });
    for (const junk of [null, undefined, 5, {}, { code: 1, message: 2 }, '']) {
      const e = describeIpcError(junk);
      expect(e.code).toBe('UNKNOWN_ERROR');
      expect(e.message.length).toBeGreaterThan(0);
    }
  });
});

describe('formatDuration', () => {
  it('formats seconds, minutes, hours and days', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(12.4)).toBe('12s');
    expect(formatDuration(59.6)).toBe('1m 00s');
    expect(formatDuration(249)).toBe('4m 09s');
    expect(formatDuration(3 * 3600 + 5 * 60)).toBe('3h 05m');
    expect(formatDuration(26 * 3600)).toBe('1d 2h');
  });

  it('shows a dash for unusable input', () => {
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(formatDuration(bad)).toBe('—');
  });
});

describe('formatDistance / formatSpeed', () => {
  it('formats meters and kilometers', () => {
    expect(formatDistance(850)).toBe('850 m');
    expect(formatDistance(12.34)).toBe('12.3 m');
    expect(formatDistance(1500)).toBe('1.50 km');
    expect(formatDistance(-3)).toBe('—');
  });

  it('formats speed with explicit units (display only)', () => {
    expect(formatSpeed(1.4)).toBe('1.40 m/s (5.0 km/h)');
    expect(formatSpeed(0)).toBe('—');
    expect(formatSpeed(Number.NaN)).toBe('—');
  });
});

describe('formatBytes', () => {
  it('formats B, KB, MB and GB', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(12 * 1024 * 1024)).toBe('12.0 MB');
    expect(formatBytes(256 * 1024 * 1024)).toBe('256 MB');
    expect(formatBytes(3 * 1024 ** 3)).toBe('3.0 GB');
  });

  it('shows a dash for unusable input', () => {
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(formatBytes(bad)).toBe('—');
  });
});

describe('parseNumberInput', () => {
  it('parses finite numbers only', () => {
    expect(parseNumberInput(' 2.5 ')).toBe(2.5);
    expect(parseNumberInput('-3')).toBe(-3);
    for (const bad of ['', '  ', 'abc', 'Infinity', 'NaN', '1,5'])
      expect(parseNumberInput(bad)).toBeNull();
  });
});

describe('autosaveLabel', () => {
  const base: MapEditSessionState = {
    scope: { projectId: 'p', worldMapId: 'm' },
    canUndo: false,
    canRedo: false,
    undoDepth: 0,
    redoDepth: 0,
    nextUndoLabel: null,
    nextRedoLabel: null,
    droppedUndoCount: 0,
    preview: null,
    autosave: { status: 'IDLE', lastSavedAt: null, lastError: null, revision: 0 },
  };
  it('describes every autosave status', () => {
    expect(autosaveLabel(null)).toBe('尚无修改');
    expect(autosaveLabel(base)).toBe('尚无修改');
    expect(autosaveLabel({ ...base, autosave: { ...base.autosave, status: 'SAVING' } })).toBe(
      '正在保存…',
    );
    expect(
      autosaveLabel({ ...base, autosave: { ...base.autosave, status: 'SAVED', revision: 1 } }),
    ).toBe('已自动保存（1 项修改）');
    expect(
      autosaveLabel({ ...base, autosave: { ...base.autosave, status: 'SAVED', revision: 3 } }),
    ).toBe('已自动保存（3 项修改）');
    expect(
      autosaveLabel({
        ...base,
        autosave: { ...base.autosave, status: 'FAILED', lastError: 'disk full' },
      }),
    ).toBe('保存失败：disk full');
  });
});

describe('passabilityColor', () => {
  it('gives every passability a distinct, stable colour', () => {
    const colors = (['PASSABLE', 'IMPASSABLE', 'RESTRICTED', 'SEASONAL', 'CUSTOM'] as const).map(
      passabilityColor,
    );
    expect(new Set(colors).size).toBe(5);
    expect(passabilityColor(null)).toBe(passabilityColor('PASSABLE'));
  });
});

describe('view transform (world meters ⇄ screen pixels)', () => {
  const extent = { minX: 0, minY: 0, maxX: 100, maxY: 50 };
  const t = createViewTransform(extent, 400, 300, 0);

  it('keeps the aspect ratio and fits the extent', () => {
    expect(t.scale).toBe(4);
    const topLeft = t.toScreen({ x: 0, y: 50 });
    const bottomRight = t.toScreen({ x: 100, y: 0 });
    expect(topLeft.x).toBeCloseTo(0);
    expect(bottomRight.x).toBeCloseTo(400);
    expect(bottomRight.y - topLeft.y).toBeCloseTo(200);
  });

  it('puts north (+y) at the top of the screen', () => {
    expect(t.toScreen({ x: 10, y: 40 }).y).toBeLessThan(t.toScreen({ x: 10, y: 10 }).y);
  });

  it('toWorld inverts toScreen', () => {
    for (const p of [
      { x: 0, y: 0 },
      { x: 12.5, y: 33.3 },
      { x: 100, y: 50 },
    ]) {
      const back = t.toWorld(t.toScreen(p));
      expect(back.x).toBeCloseTo(p.x, 9);
      expect(back.y).toBeCloseTo(p.y, 9);
    }
  });

  it('survives a degenerate extent', () => {
    const d = createViewTransform({ minX: 5, minY: 5, maxX: 5, maxY: 5 }, 100, 100);
    expect(Number.isFinite(d.scale)).toBe(true);
    expect(Number.isFinite(d.toScreen({ x: 5, y: 5 }).x)).toBe(true);
  });

  it('clientToWorld maps pointer pixels through a scaled SVG box', () => {
    // the svg is displayed at half size: 200x150 CSS pixels for a 400x300 viewBox
    const world = clientToWorld(110, 60, { left: 10, top: 0, width: 200, height: 150 }, t);
    expect(world.x).toBeCloseTo(50); // (110-10)*2 = 200px → 50 m
    // y=60px*2 = 120 viewBox px; the 100x50 m extent is centred vertically (50 px margin)
    expect(world.y).toBeCloseTo(50 - (120 - 50) / 4);
    // zero-size boxes fall back to the viewBox size instead of dividing by zero
    expect(
      Number.isFinite(clientToWorld(5, 5, { left: 0, top: 0, width: 0, height: 0 }, t).x),
    ).toBe(true);
  });

  it('polylinePoints renders screen coordinates', () => {
    expect(
      polylinePoints(
        [
          { x: 0, y: 50 },
          { x: 100, y: 0 },
        ],
        t,
      ),
    ).toBe('0,50 400,250');
    expect(polylinePoints([], t)).toBe('');
  });
});

describe('drawingExtent / roundPosition', () => {
  it('prefers the map extent, else wraps the content, else a default box', () => {
    const own = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    expect(drawingExtent(own, [{ x: 99, y: 99 }])).toBe(own);
    const wrapped = drawingExtent(null, [
      { x: 0, y: 0 },
      { x: 100, y: 50 },
    ]);
    expect(wrapped.minX).toBeLessThan(0);
    expect(wrapped.maxX).toBeGreaterThan(100);
    expect(drawingExtent(null, [])).toEqual({ minX: 0, minY: 0, maxX: 100, maxY: 100 });
  });

  it('rounds clicked positions to 2 decimals and drops z', () => {
    expect(roundPosition({ x: 1.23456, y: 7.891, z: 3 })).toEqual({ x: 1.23, y: 7.89 });
  });
});

describe('zoomExtent (stage zoom, view only)', () => {
  const extent = { minX: 0, minY: 0, maxX: 1000, maxY: 500 };
  it('zoom 1 is the whole map', () => {
    expect(zoomExtent(extent, 1, { x: 10, y: 10 })).toBe(extent);
  });
  it('zoom 2 shows half of each side around the centre', () => {
    expect(zoomExtent(extent, 2, { x: 500, y: 250 })).toEqual({
      minX: 250,
      maxX: 750,
      minY: 125,
      maxY: 375,
    });
  });
  it('never leaves the map: a centre near the edge is clamped', () => {
    expect(zoomExtent(extent, 2, { x: 0, y: 0 })).toEqual({
      minX: 0,
      maxX: 500,
      minY: 0,
      maxY: 250,
    });
  });
  it('has increasing steps starting at 1', () => {
    expect(ZOOM_STEPS[0]).toBe(1);
    expect([...ZOOM_STEPS]).toEqual([...ZOOM_STEPS].sort((a, b) => a - b));
  });
});

describe('scaleBar', () => {
  it('picks a 1/2/5 length in metres and sizes the bar by the real pixel scale', () => {
    const bar = scaleBar(0.24);
    expect(bar).toEqual({ pixels: 120, label: '500 米' });
  });
  it('uses kilometres for long bars', () => {
    expect(scaleBar(0.06)?.label).toBe('2 公里');
  });
  it('has no bar for an unusable scale', () => {
    expect(scaleBar(0)).toBeNull();
    expect(scaleBar(Number.NaN)).toBeNull();
  });
});
