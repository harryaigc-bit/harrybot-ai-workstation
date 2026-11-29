import { describe, expect, it } from 'vitest';
import { versionPlanFingerprint, versionsOfPlan } from './plan-versions';

const made = (id: string, fp: string | null) => ({
  id,
  sourceDirectorIR: fp === null ? {} : { legacy: { metadata: { contentFingerprint: fp } } },
});

describe('plan versions — shot ids are positional, so versions are told apart by their plan', () => {
  it('reads the plan fingerprint a version was compiled from', () => {
    expect(versionPlanFingerprint(made('a', 'plan-1'))).toBe('plan-1');
    expect(versionPlanFingerprint(made('a', null))).toBeNull();
    expect(versionPlanFingerprint({})).toBeNull();
    expect(versionPlanFingerprint({ sourceDirectorIR: { legacy: 'x' } })).toBeNull();
  });

  it('keeps only the versions of the current plan (a version of the previous plan with the same shot id is not one)', () => {
    const all = [made('old-1', 'plan-1'), made('new-1', 'plan-2'), made('new-2', 'plan-2')];
    expect(versionsOfPlan(all, 'plan-2').map((item) => item.id)).toEqual(['new-1', 'new-2']);
    expect(versionsOfPlan(all, 'plan-1').map((item) => item.id)).toEqual(['old-1']);
  });

  it('keeps a version whose plan cannot be read, and everything when the plan is unknown', () => {
    const all = [made('unknown', null), made('other', 'plan-1')];
    expect(versionsOfPlan(all, 'plan-2').map((item) => item.id)).toEqual(['unknown']);
    expect(versionsOfPlan(all, undefined)).toHaveLength(2);
  });
});
