import type { WorkspacePromptHistory } from '@hairuibo/prompt-domain';
import { versionPlanFingerprint } from './plan-versions';

type Version = WorkspacePromptHistory['core']['versions'][number];
export interface PromptResultVersion {
  readonly id: string;
  readonly number: number;
  readonly versions: readonly Version[];
}

/** One user version is a complete result; Core version numbers belong to individual shot/model variants. */
export function promptResultVersions(
  versions: readonly Version[],
  origins: WorkspacePromptHistory['origins'] = {},
): PromptResultVersion[] {
  const groups = new Map<string, { version: Version; order: number }[]>();
  versions.forEach((version, order) => {
    const fingerprint = origins[version.id]?.resultId ?? versionPlanFingerprint(version);
    const key =
      fingerprint === null
        ? version.id
        : JSON.stringify([fingerprint, version.modelId, version.legacyVersion.target?.outputMode]);
    const group = groups.get(key) ?? [];
    group.push({ version, order });
    groups.set(key, group);
  });
  const results: { id: string; order: number; versions: Version[] }[] = [];
  for (const group of groups.values()) {
    const first = new Map<string | null, Version>();
    const edits: typeof group = [];
    for (const item of group) {
      if (first.has(item.version.shotId)) edits.push(item);
      else first.set(item.version.shotId, item.version);
    }
    let snapshot = [...first.values()];
    results.push({ id: group[0]!.version.id, order: group[0]!.order, versions: snapshot });
    for (const item of edits) {
      snapshot = snapshot.map((version) =>
        version.shotId === item.version.shotId ? item.version : version,
      );
      results.push({ id: item.version.id, order: item.order, versions: snapshot });
    }
  }
  return results
    .sort((a, b) => a.order - b.order)
    .map((result, index) => ({ id: result.id, number: index + 1, versions: result.versions }));
}
