import { describe, expect, it } from 'vitest';

import {
  buildFixtureManifest,
  buildFixtureManifestEntry,
} from './fixtures/manifest-fixture-builder';
import { runManifestChecks } from './manifest-checks';
import type { ManifestCheckOptions, ManifestCheckReport } from './types';

function failedIds(report: ManifestCheckReport): string[] {
  return report.checks.filter((c) => c.status === 'FAIL').map((c) => c.id);
}

function run(value: unknown, options: ManifestCheckOptions = {}): ManifestCheckReport {
  return runManifestChecks(JSON.stringify(value), options);
}

describe('runManifestChecks', () => {
  it('passes a valid manifest object', () => {
    const report = run(buildFixtureManifest(['fixtureMorphA', 'fixtureMorphB']));
    expect(failedIds(report)).toEqual([]);
    expect(report.document?.morphs.map((m) => m.morphName)).toEqual([
      'fixtureMorphA',
      'fixtureMorphB',
    ]);
    expect(report.document?.assetVersion).toBe('preflight-fixture-0.0.0');
  });

  it('accepts a bare array of entries', () => {
    const report = run([buildFixtureManifestEntry('fixtureMorphA')]);
    expect(failedIds(report)).toEqual([]);
    expect(report.document?.assetVersion).toBeNull();
  });

  it('emits every required check id', () => {
    expect(run(buildFixtureManifest(['fixtureMorphA'])).checks.map((c) => c.id)).toEqual([
      'MANIFEST_JSON_VALID',
      'MANIFEST_REQUIRED_FIELDS',
      'MORPH_NAME_NOT_EMPTY',
      'MORPH_NAME_UNIQUE',
      'SIDE_CONTROLLED',
      'INTENSITY_RANGE_VALID',
      'STATUS_VALID',
      'ASSET_VERSION_PRESENT',
    ]);
  });

  it('fails malformed JSON without throwing', () => {
    const report = runManifestChecks('{"morphs": [');
    expect(failedIds(report)).toEqual(['MANIFEST_JSON_VALID']);
    expect(report.document).toBeNull();
  });

  it('fails an unrecognized top-level shape', () => {
    expect(failedIds(run({ entries: [] }))).toEqual(['MANIFEST_REQUIRED_FIELDS']);
    expect(failedIds(run('just a string'))).toEqual(['MANIFEST_REQUIRED_FIELDS']);
  });

  it('fails missing required fields and non-object entries', () => {
    const entry = buildFixtureManifestEntry('fixtureMorphA');
    delete entry['canonicalAU'];
    const report = run({ morphs: [entry, 'not-an-entry'] });
    expect(failedIds(report)).toContain('MANIFEST_REQUIRED_FIELDS');
    expect(report.checks.find((c) => c.id === 'MANIFEST_REQUIRED_FIELDS')?.details).toMatchObject({
      malformedIndexes: [1],
      missingFieldIndexes: [0],
    });
  });

  it('does not validate canonicalAU semantics', () => {
    const report = run(buildFixtureManifest(['fixtureMorphA'], { canonicalAU: 'anything-at-all' }));
    expect(failedIds(report)).toEqual([]);
    expect(failedIds(run(buildFixtureManifest(['fixtureMorphA'], { canonicalAU: null })))).toEqual(
      [],
    );
  });

  it('fails an empty morphName', () => {
    expect(failedIds(run(buildFixtureManifest(['fixtureMorphA', ' '])))).toEqual([
      'MORPH_NAME_NOT_EMPTY',
    ]);
  });

  it('fails a duplicate morphName', () => {
    expect(failedIds(run(buildFixtureManifest(['fixtureMorphA', 'fixtureMorphA'])))).toEqual([
      'MORPH_NAME_UNIQUE',
    ]);
  });

  it('fails an uncontrolled side value', () => {
    expect(failedIds(run(buildFixtureManifest(['fixtureMorphA'], { side: 'UP' })))).toEqual([
      'SIDE_CONTROLLED',
    ]);
    expect(failedIds(run(buildFixtureManifest(['fixtureMorphA'], { side: 'left' })))).toEqual([
      'SIDE_CONTROLLED',
    ]);
  });

  it('accepts caller-supplied controlled values', () => {
    const report = run(buildFixtureManifest(['fixtureMorphA'], { side: 'L', status: 'WIP' }), {
      allowedSides: ['L', 'R'],
      allowedStatuses: ['WIP'],
    });
    expect(failedIds(report)).toEqual([]);
  });

  it.each([
    ['reversed', [1, 0]],
    ['negative', [-0.5, 1]],
    ['wrong length', [0, 0.5, 1]],
    ['non-numeric', ['0', 1]],
    ['not an array', { min: 0, max: 1 }],
  ])('fails an invalid supportedIntensityRange (%s)', (_label, range) => {
    expect(
      failedIds(run(buildFixtureManifest(['fixtureMorphA'], { supportedIntensityRange: range }))),
    ).toEqual(['INTENSITY_RANGE_VALID']);
  });

  it('accepts a degenerate but ordered intensity range', () => {
    expect(
      failedIds(
        run(buildFixtureManifest(['fixtureMorphA'], { supportedIntensityRange: [0.5, 0.5] })),
      ),
    ).toEqual([]);
  });

  it('fails an uncontrolled status value', () => {
    expect(failedIds(run(buildFixtureManifest(['fixtureMorphA'], { status: 'SHIPPED' })))).toEqual([
      'STATUS_VALID',
    ]);
  });

  it('fails an empty assetVersion', () => {
    expect(failedIds(run(buildFixtureManifest(['fixtureMorphA'], { assetVersion: '' })))).toEqual([
      'ASSET_VERSION_PRESENT',
    ]);
  });
});
