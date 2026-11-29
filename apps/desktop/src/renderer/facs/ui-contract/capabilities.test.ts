/**
 * Capability values must come from the real system state — never be promises about the future.
 */

import { describe, expect, it } from 'vitest';
import { FIELD_PERSISTENCE } from '../authoring/draft-model';
import { NoopFacialPreviewDriver } from '../authoring/facial-preview-driver';
import type { FacialPreviewDriver } from '../authoring/facial-preview-driver';
import {
  FACS_DOMAIN_GAPS,
  probeIndependentSideIntensity,
  resolveFacsAuthoringCapabilities,
} from './capabilities';
import { PRODUCTION_PREVIEW_STAGE_PROVIDER } from './preview-stage';
import { resolveProductionCapabilities } from './production-capabilities';
import { fakeAuthoringApi } from './test-fixtures';

const noop = new NoopFacialPreviewDriver();

describe('FACSAuthoringCapabilities reflect the real system', () => {
  it('today: 3D preview yes, morph preview no, independent L/R intensity yes (persisted leftValue / rightValue)', () => {
    const { api } = fakeAuthoringApi();
    const caps = resolveProductionCapabilities({
      driver: noop,
      authoringApi: api,
      library: { deleteUserExpression: () => Promise.resolve({ ok: true }) },
    });
    expect(caps).toEqual({
      supports3DPreview: true,
      supportsMorphPreview: false,
      supportsIndependentLateralityIntensity: true,
      supportsDynamicPhases: true,
      supportsHeadPose: false,
      supportsAsymmetry: false,
      supportsBuiltInCopy: true,
      supportsUserDelete: true,
    });
  });

  it('supportsMorphPreview turns true only for a driver that really deforms (F02, not today)', () => {
    const base = {
      previewStage: PRODUCTION_PREVIEW_STAGE_PROVIDER,
      canDeleteUserExpression: true,
      canReadBuiltInSeed: true,
    };
    // A driver that merely claims FACS3D without deforming is not a morph preview.
    expect(
      resolveFacsAuthoringCapabilities({
        ...base,
        previewDriver: { kind: 'FACS3D', deforms: false },
      }).supportsMorphPreview,
    ).toBe(false);
    expect(
      resolveFacsAuthoringCapabilities({ ...base, previewDriver: noop }).supportsMorphPreview,
    ).toBe(false);
    const future: Pick<FacialPreviewDriver, 'kind' | 'deforms'> = { kind: 'FACS3D', deforms: true };
    expect(
      resolveFacsAuthoringCapabilities({ ...base, previewDriver: future }).supportsMorphPreview,
    ).toBe(true);
  });

  it('delete and built-in copy follow the ports that are actually wired', () => {
    const { api } = fakeAuthoringApi();
    const caps = resolveProductionCapabilities({ driver: noop, authoringApi: api, library: {} });
    expect(caps.supportsUserDelete).toBe(false);
    const noSeed = resolveFacsAuthoringCapabilities({
      previewStage: PRODUCTION_PREVIEW_STAGE_PROVIDER,
      previewDriver: noop,
      canDeleteUserExpression: false,
      canReadBuiltInSeed: false,
    });
    expect(noSeed.supportsBuiltInCopy).toBe(false);
    const noStage = resolveFacsAuthoringCapabilities({
      previewStage: { provider: 'F01_THREE_HEAD_PREVIEW', available: false },
      previewDriver: noop,
      canDeleteUserExpression: false,
      canReadBuiltInSeed: true,
    });
    expect(noStage.supports3DPreview).toBe(false);
  });

  it('head pose follows the persistence table (still future); asymmetry has no persisted field of its own', () => {
    expect(FIELD_PERSISTENCE['headPose']).toBe('future');
    // The sealed runtime retired the reserved `asymmetry` key: left / right asymmetry is carried by the
    // per-side AU values, while a separate asymmetry state still has no persisted field.
    expect(FIELD_PERSISTENCE['asymmetry']).not.toBe('persisted');
    expect(FIELD_PERSISTENCE['aus.leftValue']).toBe('persisted');
    expect(FIELD_PERSISTENCE['aus.rightValue']).toBe('persisted');
    const { api } = fakeAuthoringApi();
    const caps = resolveProductionCapabilities({ driver: noop, authoringApi: api });
    expect(caps.supportsHeadPose).toBe(false);
    expect(caps.supportsAsymmetry).toBe(false);
  });

  it('the independent L/R probe proves the persisted AU contract keeps side values', () => {
    // The Main trust boundary rebuilds clean AU objects from validated values; leftValue / rightValue
    // survive that rebuild (they are persisted), unlike unknown keys.
    expect(probeIndependentSideIntensity()).toBe(true);
  });
});

describe('domain gaps are recorded, not papered over', () => {
  it('lists the gaps the final UI runs into', () => {
    const ids = FACS_DOMAIN_GAPS.map((gap) => gap.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'INDEPENDENT_SIDE_INTENSITY',
        'EXPRESSION_TAGS',
        'HEAD_POSE_ASYMMETRY',
        'PHASE_DURATION_UNIT',
      ]),
    );
    for (const gap of FACS_DOMAIN_GAPS) {
      expect(gap.uiExpected).not.toBe('');
      expect(gap.domainSupported).not.toBe('');
      expect(gap.minimalExtension).not.toBe('');
    }
  });
});
