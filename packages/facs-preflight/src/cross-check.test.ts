import { describe, expect, it } from 'vitest';

import { runCrossCheck } from './cross-check';
import type { CrossCheckReport, CrossCheckStatus } from './types';

function statuses(report: CrossCheckReport): Record<string, CrossCheckStatus> {
  return Object.fromEntries(report.entries.map((e) => [e.morphName, e.status]));
}

function failedIds(report: CrossCheckReport): string[] {
  return report.checks.filter((c) => c.status === 'FAIL').map((c) => c.id);
}

describe('runCrossCheck', () => {
  it('matches identical name sets', () => {
    const report = runCrossCheck(
      ['fixtureMorphA', 'fixtureMorphB'],
      ['fixtureMorphB', 'fixtureMorphA'],
    );
    expect(failedIds(report)).toEqual([]);
    expect(statuses(report)).toEqual({ fixtureMorphA: 'MATCHED', fixtureMorphB: 'MATCHED' });
  });

  it('reports manifest morphs missing from the GLB', () => {
    const report = runCrossCheck(['fixtureMorphA'], ['fixtureMorphA', 'fixtureMorphB']);
    expect(failedIds(report)).toEqual(['MORPH_COUNT_COMPARISON', 'MANIFEST_MORPHS_IN_GLB']);
    expect(statuses(report)['fixtureMorphB']).toBe('MISSING_IN_GLB');
  });

  it('reports GLB morphs missing from the manifest', () => {
    const report = runCrossCheck(['fixtureMorphA', 'fixtureExtra'], ['fixtureMorphA']);
    expect(failedIds(report)).toEqual(['MORPH_COUNT_COMPARISON', 'GLB_MORPHS_IN_MANIFEST']);
    expect(statuses(report)['fixtureExtra']).toBe('MISSING_IN_MANIFEST');
  });

  it('reports duplicates on either side', () => {
    const report = runCrossCheck(
      ['fixtureMorphA', 'fixtureMorphA'],
      ['fixtureMorphA', 'fixtureMorphB', 'fixtureMorphB'],
    );
    expect(statuses(report)).toMatchObject({
      fixtureMorphA: 'DUPLICATE',
      fixtureMorphB: 'DUPLICATE',
    });
    expect(failedIds(report)).toContain('NO_CROSS_CHECK_DUPLICATES');
    expect(report.entries.find((e) => e.morphName === 'fixtureMorphA')?.note).toBe(
      'Duplicated in GLB.',
    );
  });

  it('flags case-only mismatches as INVALID rather than two misses', () => {
    const report = runCrossCheck(['FixtureMorphA'], ['fixtureMorphA']);
    expect(statuses(report)).toEqual({ FixtureMorphA: 'INVALID', fixtureMorphA: 'INVALID' });
    expect(failedIds(report)).toEqual(['NO_CASE_MISMATCHES']);
  });

  it('reports both counts', () => {
    const report = runCrossCheck(['a', 'b', 'c'], ['a']);
    expect(report.checks.find((c) => c.id === 'MORPH_COUNT_COMPARISON')?.details).toEqual({
      glbCount: 3,
      manifestCount: 1,
    });
  });

  it('fails a count mismatch caused only by duplication', () => {
    const report = runCrossCheck(['fixtureMorphA', 'fixtureMorphA'], ['fixtureMorphA']);
    expect(failedIds(report)).toEqual(['MORPH_COUNT_COMPARISON', 'NO_CROSS_CHECK_DUPLICATES']);
  });

  it('passes two empty sets', () => {
    expect(failedIds(runCrossCheck([], []))).toEqual([]);
  });
});
