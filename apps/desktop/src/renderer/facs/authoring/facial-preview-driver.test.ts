import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  addAu,
  addPhase,
  addPhaseAu,
  createEmptyDraft,
  setMode,
  setPerformance,
  updateAu,
  updatePhaseAu,
} from './draft-model';
import type { ExpressionDraft } from './draft-model';
import { NoopFacialPreviewDriver, buildFacialPreviewState } from './facial-preview-driver';

function ok(result: ReturnType<typeof addAu>): ExpressionDraft {
  if (!result.ok) throw new Error(result.error);
  return result.draft;
}

describe('F02 preview hook (no deformation today)', () => {
  it('the no-op driver records the state and deforms nothing', () => {
    const driver = new NoopFacialPreviewDriver();
    expect(driver).toMatchObject({ kind: 'NONE', deforms: false, lastState: null });
    const state = buildFacialPreviewState(ok(addAu(createEmptyDraft(), 'AU12')), null);
    driver.applyFacialState(state);
    expect(driver.lastState).toBe(state);
    expect(driver.deforms).toBe(false);
  });

  it('builds the state from enabled AUs only, with gaze / blink / jaw and no head data', () => {
    let draft = ok(addAu(ok(addAu(createEmptyDraft(), 'AU1')), 'AU4'));
    draft = updateAu(draft, 'AU4', { enabled: false });
    draft = setPerformance(draft, {
      gazeDirection: 'AVERTED',
      blinkMode: 'INCREASED',
      jawState: 'TIGHT',
      lipsState: 'PRESSED',
      lipsIntensity: 0.7,
    });
    const state = buildFacialPreviewState(draft, null);
    expect(state.activeAUs.map((au) => au.code)).toEqual(['AU1']);
    expect(state.mutedAUs).toEqual(['AU4']);
    expect(state.gaze).toEqual({ direction: 'AVERTED', intensity: null });
    expect(state.blink).toEqual({ mode: 'INCREASED', rate: null });
    expect(state.jaw).toEqual({ state: 'TIGHT', intensity: null });
    expect(state.lips).toEqual({ state: 'PRESSED', intensity: 0.7 });
    expect(state.head).toBeNull();
    expect(buildFacialPreviewState(createEmptyDraft(), null)).toMatchObject({
      gaze: null,
      blink: null,
      jaw: null,
      lips: null,
    });
  });

  it('the selected phase applies its AU overrides over the base AUs (and only for DYNAMIC)', () => {
    let draft = updateAu(ok(addAu(setMode(createEmptyDraft(), 'DYNAMIC'), 'AU12')), 'AU12', {
      intensity: 0.5,
    });
    draft = ok(addPhase(draft, 'PEAK'));
    draft = ok(addPhaseAu(draft, 'PEAK', 'AU12'));
    draft = updatePhaseAu(draft, 'PEAK', 'AU12', { intensity: 0.9 });
    expect(buildFacialPreviewState(draft, 'PEAK').activeAUs[0]?.intensity).toBe(0.9);
    expect(buildFacialPreviewState(draft, 'PEAK').phase).toBe('PEAK');
    expect(buildFacialPreviewState(draft, 'ONSET').activeAUs[0]?.intensity).toBe(0.5);
    expect(buildFacialPreviewState(draft, 'ONSET').phase).toBeNull();
    expect(buildFacialPreviewState(setMode(draft, 'STATIC'), 'PEAK').activeAUs[0]?.intensity).toBe(
      0.5,
    );
  });
  it('keeps a selected phase-only AU mute ahead of performance shortcuts', () => {
    let draft = ok(addPhase(setMode(createEmptyDraft(), 'DYNAMIC'), 'PEAK'));
    draft = ok(addPhaseAu(draft, 'PEAK', 'AU12'));
    draft = updatePhaseAu(draft, 'PEAK', 'AU12', { enabled: false });
    draft = setPerformance(draft, { lipsState: 'SMILING', lipsIntensity: 1 });
    const state = buildFacialPreviewState(draft, 'PEAK');
    expect(state.activeAUs).toEqual([]);
    expect(state.mutedAUs).toContain('AU12');
    expect(buildFacialPreviewState(draft, 'HOLD').mutedAUs).not.toContain('AU12');
  });

  it('no F02 / morph / third-party mapping exists in the authoring sources', () => {
    const dir = fileURLToPath(new URL('./', import.meta.url));
    for (const file of [
      'draft-model.ts',
      'draft-state.ts',
      'facial-preview-driver.ts',
      'authoring-api.ts',
    ]) {
      const source = readFileSync(`${dir}${file}`, 'utf8');
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(code, file).not.toMatch(
        /morph|blendshape|shapekey|arkit|\bict\b|pyfeat|py-feat|openface|f02/i,
      );
    }
  });
});
