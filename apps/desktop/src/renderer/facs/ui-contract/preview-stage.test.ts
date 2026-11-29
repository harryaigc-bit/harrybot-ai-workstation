import { describe, expect, it } from 'vitest';
import type { PreviewState } from '../head-preview-controller';
import { createDraftWithAus } from './test-fixtures';
import {
  buildFacialPreviewState,
  NoopFacialPreviewDriver,
} from '../authoring/facial-preview-driver';
import { buildPreviewStageViewModel, toPreviewStageStatus } from './preview-stage';

describe('F01 state → stable UI status', () => {
  const cases: [PreviewState, string][] = [
    [{ status: 'idle' }, 'idle'],
    [{ status: 'loading' }, 'loading'],
    [{ status: 'loaded' }, 'ready'],
    [{ status: 'error', errorKind: 'missing-asset', message: 'm' }, 'asset-missing'],
    [{ status: 'error', errorKind: 'renderer-init', message: 'm' }, 'renderer-unavailable'],
    [{ status: 'error', errorKind: 'parse-failure', message: 'm' }, 'error'],
    [{ status: 'error', errorKind: 'invalid-model', message: 'm' }, 'error'],
    [{ status: 'error', errorKind: 'unsupported-asset', message: 'm' }, 'error'],
    [{ status: 'error', errorKind: 'missing-resource', message: 'm' }, 'error'],
    [{ status: 'error', errorKind: 'rejected-resource', message: 'm' }, 'error'],
    [{ status: 'error', errorKind: 'unknown', message: 'm' }, 'error'],
  ];
  it.each(cases)('%j → %s', (state, expected) => {
    expect(toPreviewStageStatus(state)).toBe(expected);
  });
});

describe('preview stage view model', () => {
  it('reports a neutral (non-deforming) preview with the active AU count and phase', () => {
    const draft = createDraftWithAus(['AU1', 'AU12']);
    const driver = new NoopFacialPreviewDriver();
    const vm = buildPreviewStageViewModel({
      status: 'ready',
      assetId: 'asset-1',
      driver,
      facialState: buildFacialPreviewState(draft, null),
      selectedAuCode: 'AU12',
    });
    expect(vm).toEqual({
      status: 'ready',
      deformationMode: 'neutral',
      deformationApplied: false,
      assetId: 'asset-1',
      activeAuCount: 2,
      selectedAuCode: 'AU12',
      phase: null,
    });
  });

  it('only a driver that really deforms reports morph mode (future F02 replacement)', () => {
    const facialState = buildFacialPreviewState(createDraftWithAus(['AU1']), null);
    const base = { status: 'ready', assetId: null, facialState, selectedAuCode: null } as const;
    expect(
      buildPreviewStageViewModel({ ...base, driver: { kind: 'FACS3D', deforms: true } })
        .deformationMode,
    ).toBe('morph');
    expect(
      buildPreviewStageViewModel({ ...base, driver: { kind: 'FACS3D', deforms: false } })
        .deformationMode,
    ).toBe('neutral');
  });

  it('the driver seam deforms nothing: it only records the state it was handed', () => {
    const driver = new NoopFacialPreviewDriver();
    const state = buildFacialPreviewState(createDraftWithAus(['AU4']), null);
    driver.applyFacialState(state);
    expect(driver.lastState).toBe(state);
    expect(driver.deforms).toBe(false);
    expect(driver.kind).toBe('NONE');
  });
});
