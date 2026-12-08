interface WithSource {
  readonly sourceDirectorIR?: unknown;
}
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
