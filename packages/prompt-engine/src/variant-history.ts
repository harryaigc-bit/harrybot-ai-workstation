import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { PromptVersionHistory } from '@prompt-skills/h3-prompt-director';
import type { WorkspacePromptHistory } from '@hairuibo/prompt-domain';
import { loadDirectorCore } from './core-loader';
import type { WorkspacePromptContext } from './context-adapter';

export type { WorkspacePromptHistory, WorkspacePromptOrigin } from '@hairuibo/prompt-domain';

export function promptActiveVersionsNeedRegeneration(history: PromptVersionHistory): boolean {
  return history.descriptors.some((descriptor) =>
    history.versions.some((version) => version.id === descriptor.activeVersionId && version.stale),
  );
}

export async function assertWorkspacePromptHistory(
  history: WorkspacePromptHistory,
  projectId?: string,
): Promise<void> {
  const core = await loadDirectorCore();
  try {
    if (!core.validatePromptVersionHistory(history.core).valid)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
        'Invalid Core prompt history.',
      );
    if (
      history.hiddenVersionIds !== undefined &&
      (!Array.isArray(history.hiddenVersionIds) ||
        history.hiddenVersionIds.some(
          (id) =>
            typeof id !== 'string' || !history.core.versions.some((version) => version.id === id),
        ))
    )
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
        'Invalid cleared archive references.',
      );
    if (history.core.versions.some((version) => !Object.hasOwn(history.origins, version.id)))
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
        'Prompt history has missing host provenance.',
      );
    if (
      projectId !== undefined &&
      history.core.versions.some((version) => history.origins[version.id]?.projectId !== projectId)
    )
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_OWNERSHIP_MISMATCH,
        'Prompt history belongs to another Project.',
      );
  } catch (error) {
    if (error instanceof HairuiboError) throw error;
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
      'Invalid Core prompt history.',
    );
  }
}

export async function activateWorkspacePromptVersion(
  history: WorkspacePromptHistory,
  versionId: string,
): Promise<WorkspacePromptHistory> {
  await assertWorkspacePromptHistory(history);
  try {
    const selected = (await loadDirectorCore()).activatePromptVersion(history.core, versionId);
    return globalThis.structuredClone({
      ...history,
      core: selected,
      needsRegeneration: promptActiveVersionsNeedRegeneration(selected),
    });
  } catch {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
      'Version cannot be adopted.',
    );
  }
}

export async function editWorkspacePromptVersion(
  history: WorkspacePromptHistory,
  versionId: string,
  prompt: string,
  createdAt: string,
): Promise<WorkspacePromptHistory> {
  await assertWorkspacePromptHistory(history);
  const origin = history.origins[versionId];
  if (!origin || typeof prompt !== 'string' || !prompt.trim() || prompt.length > 512_000)
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
      'Invalid edit or source Version.',
    );
  try {
    const edited = (await loadDirectorCore()).editPromptVersion(
      history.core,
      versionId,
      prompt,
      createdAt,
    );
    const version = edited.versions.at(-1);
    if (!version)
      throw new HairuiboError(
        PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
        'Edited Version was not appended.',
      );
    return globalThis.structuredClone({
      ...history,
      core: edited,
      origins: { ...history.origins, [version.id]: origin },
    });
  } catch {
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID,
      'Core rejected the edited Version.',
    );
  }
}

export async function evaluateWorkspacePromptStaleness(
  history: WorkspacePromptHistory,
  context: WorkspacePromptContext,
): Promise<WorkspacePromptHistory> {
  await assertWorkspacePromptHistory(history, context.coreContext.project?.id);
  const versions = history.core.versions.map((version) => {
    const origin = history.origins[version.id];
    const stale =
      version.stale ||
      origin?.sourceFingerprint !== context.sourceFingerprint ||
      origin.configuration.creativeProfile !== context.configuration.creativeProfile;
    return { ...version, stale, status: stale ? ('stale' as const) : version.status };
  });
  const result = globalThis.structuredClone({
    ...history,
    core: { ...history.core, versions },
    needsRegeneration: promptActiveVersionsNeedRegeneration({ ...history.core, versions }),
  });
  await assertWorkspacePromptHistory(result);
  return result;
}

export interface ClearedWorkspacePromptVersions {
  history: WorkspacePromptHistory;
  /** The versions that were deleted. */
  removedIds: string[];
  /** Versions of the same platform that were NOT among the kept ones but stay because something else refers to them. */
  retainedReferencedIds: string[];
}

/** The platform a version belongs to (a version made before platforms existed belongs to 电影台). */
const platformOfVersion = (history: WorkspacePromptHistory, versionId: string): string =>
  history.origins[versionId]?.configuration.creativeProfile ?? 'MOVIE';

/**
 * 清除: keep only the given versions of their platform and delete the platform's other versions. In every variant
 * the survivors are renumbered 1, 2, … with the kept versions first, so a kept version becomes version 1.
 *
 * - The other platform's versions are not deleted (the two platforms are independent) — they are only renumbered when
 *   they share a variant (variants are per shot and model, not per platform).
 * - A version that something outside the workspace refers to (`referencedIds`, e.g. a Portfolio prompt binding) is not
 *   deleted either; the result says which ones stayed.
 * - The version ids stay (references are by id). A survivor whose parent is gone or no longer comes before it has no
 *   parent; a manual edit / repair that loses its parent becomes an `imported` version, a regeneration a `generation`, as
 *   the Core's lineage contract requires, and keeps its `userEdited` mark.
 * The result is checked by the Core's own history validation.
 */
export async function keepOnlyWorkspacePromptVersions(
  history: WorkspacePromptHistory,
  keepIds: readonly string[],
  referencedIds: ReadonlySet<string> = new Set(),
): Promise<ClearedWorkspacePromptVersions> {
  await assertWorkspacePromptHistory(history);
  const invalid = (message: string): HairuiboError =>
    new HairuiboError(PROMPT_ERROR_CODES.PROMPT_VERSION_INVALID, message);
  const keep = new Set(keepIds);
  const byId = new Map(history.core.versions.map((version) => [version.id, version]));
  if (keep.size === 0 || [...keep].some((id) => !byId.has(id)))
    throw invalid('Versions to keep are missing.');
  const platforms = new Set([...keep].map((id) => platformOfVersion(history, id)));
  if (platforms.size !== 1) throw invalid('Versions to keep belong to different platforms.');
  const platform = [...platforms][0] as string;

  const removed = new Set<string>();
  const retainedReferencedIds: string[] = [];
  for (const version of history.core.versions) {
    if (platformOfVersion(history, version.id) !== platform || keep.has(version.id)) continue;
    if (referencedIds.has(version.id)) retainedReferencedIds.push(version.id);
    else removed.add(version.id);
  }
  const survivors = history.core.versions.filter((version) => !removed.has(version.id));

  // new numbers: per variant, the kept versions first, then the others in their old order
  const groups = new Map<string, typeof survivors>();
  for (const version of survivors) {
    const key = version.legacyVersion.variantKey;
    groups.set(key, [...(groups.get(key) ?? []), version]);
  }
  const numberOf = new Map<string, number>();
  for (const members of groups.values()) {
    const ordered = [
      ...members.filter((version) => keep.has(version.id)).sort((a, b) => a.version - b.version),
      ...members.filter((version) => !keep.has(version.id)).sort((a, b) => a.version - b.version),
    ];
    ordered.forEach((version, index) => numberOf.set(version.id, index + 1));
  }

  const core = await loadDirectorCore();
  const rewritten = survivors.map((version) => {
    const legacy = globalThis.structuredClone(version.legacyVersion);
    const number = numberOf.get(version.id) as number;
    const parent = legacy.creation.parentVersionId;
    const parentKept =
      parent !== null &&
      numberOf.has(parent) &&
      byId.get(parent)?.legacyVersion.variantKey === legacy.variantKey &&
      (numberOf.get(parent) as number) < number;
    legacy.versionNumber = number;
    if (!parentKept) {
      legacy.creation.parentVersionId = null;
      const source = legacy.creation.versionSource;
      if (source === 'regeneration' || source === 'manual_edit' || source === 'repair') {
        // the Core's lineage contract: only a generation has no parent. An edit / repair that lost its parent becomes an
        // `imported` version (the contract allows no parent there; migration would have to claim legacy provenance) and
        // keeps its userEdited mark, which is what the page shows as 人工编辑.
        const plain = source === 'regeneration';
        legacy.creation.versionSource = plain ? 'generation' : 'imported';
        legacy.creation.editSource = plain ? 'generation' : 'import';
        legacy.creation.repairSourceVersionId = null;
        legacy.creation.repairAttempts = null;
        legacy.creation.repairScope = null;
      }
    }
    return { ...globalThis.structuredClone(version), version: number, legacyVersion: legacy };
  });

  // descriptors: only the variants that still have versions; the adopted version stays adopted when it survived
  const descriptors = history.core.descriptors.flatMap((descriptor) => {
    const members = rewritten
      .filter((version) => version.legacyVersion.variantKey === descriptor.variantKey)
      .sort((a, b) => a.version - b.version);
    if (members.length === 0) return [];
    const records = members.map((version) => version.legacyVersion);
    const adopted =
      members.find((version) => version.id === descriptor.activeVersionId) ?? members[0];
    const latest = core.recordLatestPromptVersion(descriptor, records);
    return [
      core.selectActivePromptVersion(latest, records, (adopted as (typeof members)[number]).id),
    ];
  });
  const activeIds = new Set(descriptors.map((descriptor) => descriptor.activeVersionId));
  const versions = rewritten.map((version) => {
    const edited = version.legacyVersion.creation.userEdited;
    const status: WorkspacePromptHistory['core']['versions'][number]['status'] = version.stale
      ? 'stale'
      : edited
        ? 'edited'
        : activeIds.has(version.id)
          ? 'active'
          : 'archived';
    return { ...version, status };
  });
  const next: WorkspacePromptHistory = globalThis.structuredClone({
    core: { versions, descriptors },
    origins: Object.fromEntries(Object.entries(history.origins).filter(([id]) => !removed.has(id))),
    hiddenVersionIds: [
      ...new Set([
        ...(history.hiddenVersionIds ?? []).filter((id) => !removed.has(id) && !keep.has(id)),
        ...retainedReferencedIds,
      ]),
    ],
    needsRegeneration: promptActiveVersionsNeedRegeneration({ versions, descriptors }),
  });
  await assertWorkspacePromptHistory(next);
  return { history: next, removedIds: [...removed], retainedReferencedIds };
}
