/**
 * Which plan a compiled version belongs to.
 *
 * Shot ids are positional ("segment-2-shot-1"), so a new generation reuses them: a version of the PREVIOUS plan with the
 * same shot id is not a prompt of the current plan. A version carries the content fingerprint of the plan it was compiled
 * from (in its source Director IR); only versions of the current plan are shown and counted for it.
 */

interface WithSource {
  readonly sourceDirectorIR?: unknown;
}

/** The content fingerprint of the plan a version was compiled from; null when it cannot be read. */
export function versionPlanFingerprint(version: WithSource): string | null {
  const ir = version.sourceDirectorIR;
  if (ir === null || typeof ir !== 'object') return null;
  const legacy = (ir as { legacy?: unknown }).legacy;
  if (legacy === null || typeof legacy !== 'object') return null;
  const metadata = (legacy as { metadata?: unknown }).metadata;
  if (metadata === null || typeof metadata !== 'object') return null;
  const fingerprint = (metadata as { contentFingerprint?: unknown }).contentFingerprint;
  return typeof fingerprint === 'string' ? fingerprint : null;
}

/** The versions compiled from the given plan (a version whose plan cannot be read is kept: nothing says it is not). */
export function versionsOfPlan<T extends WithSource>(
  versions: readonly T[],
  planFingerprint: string | undefined,
): T[] {
  if (planFingerprint === undefined) return [...versions];
  return versions.filter((item) => {
    const own = versionPlanFingerprint(item);
    return own === null || own === planFingerprint;
  });
}
