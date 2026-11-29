import { useEffect, useMemo, useRef, useState } from 'react';
import type { PortfolioPromptBindingView, PortfolioShotView } from '@hairuibo/portfolio-domain';
import type { WorkspacePromptHistory, WorkspacePromptOrigin } from '@hairuibo/prompt-domain';
import {
  expandPromptWithCharacterBehaviors,
  type CharacterBehavior,
} from '@hairuibo/shared-types';
import {
  buildBehaviorExpansionInputs,
  effectiveBehaviorsForEntry,
  loadProjectCharacterBehaviors,
  summarizeLookState,
  type CharacterBehaviorEntry,
} from '../characters/behavior-lookup';
import { AppSelect } from '../shell/AppSelect';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { PortfolioModal } from './portfolio-modal';
import {
  enqueueSegmentIntoPromptQueue,
  isPromptQueueRunning,
  setPortfolioSegmentRegenBusy,
} from '../prompt-workspace/prompt-queue-bridge';
import {
  regeneratePortfolioSegmentInPlace,
  resolvePortfolioSegmentScriptTask,
} from './portfolio-segment-regenerate';
import { PortfolioSegmentFrames } from './PortfolioSegmentFrames';
import { buildMergedSegmentPrompt } from './portfolio-segment-prompt-merge';
import { selectedPortfolioScope } from './portfolio-ui-state';
import { portfolioDisabled } from './portfolio-view-props';
import type { PortfolioViewProps } from './portfolio-view-props';
import type { PortfolioUiState } from './portfolio-ui-state';
import type { PortfolioStore } from './portfolio-store';
import type { PortfolioSegmentSelection } from '@hairuibo/ipc-contracts';

export interface PartitionedPromptBindings {
  readonly currentBindings: readonly PortfolioPromptBindingView[];
  readonly historyBindings: readonly PortfolioPromptBindingView[];
  readonly shotLabelByBindingId: ReadonlyMap<string, string>;
}

export function displayedSegmentPrompt(
  currentBindings: readonly PortfolioPromptBindingView[],
  allowedCharacterNames?: readonly string[],
  segmentDurationSeconds?: number,
): string {
  const merged = buildMergedSegmentPrompt({
    bindings: currentBindings,
    ...(allowedCharacterNames !== undefined ? { allowedCharacterNames } : {}),
    ...(segmentDurationSeconds !== undefined ? { segmentDurationSeconds } : {}),
  });
  return merged.text || (currentBindings.length === 1 ? currentBindings[0]?.version?.prompt ?? '' : '');
}

/** Splits a segment's prompt bindings into active current-batch shots and superseded history versions. */
export function partitionSegmentPromptBindings(
  bindings: readonly PortfolioPromptBindingView[],
  shots: readonly Pick<PortfolioShotView, 'shot' | 'promptBinding'>[],
  origins?: Readonly<Record<string, WorkspacePromptOrigin | undefined>>,
): PartitionedPromptBindings {
  const shotByBindingId = new Map<string, { label: string; order: number; coreShotId?: string }>();
  const shotByCoreShotId = new Map<string, { label: string; order: number }>();
  for (const row of shots) {
    if (row.shot.coreShotId && !shotByCoreShotId.has(row.shot.coreShotId)) {
      shotByCoreShotId.set(row.shot.coreShotId, {
        label: row.shot.label,
        order: row.shot.order,
      });
    }
    if (row.promptBinding?.promptBindingId) {
      shotByBindingId.set(row.promptBinding.promptBindingId, {
        label: row.shot.label,
        order: row.shot.order,
        ...(row.shot.coreShotId ? { coreShotId: row.shot.coreShotId } : {}),
      });
    }
  }

  const indexByBindingId = new Map<string, number>();
  bindings.forEach((item, index) => indexByBindingId.set(item.binding.id, index));

  const shotLabelByBindingId = new Map<string, string>();
  const shotOrderByBindingId = new Map<string, number>();
  for (const [bindingId, meta] of shotByBindingId) {
    shotLabelByBindingId.set(bindingId, meta.label);
    shotOrderByBindingId.set(bindingId, meta.order);
  }
  for (const item of bindings) {
    if (shotLabelByBindingId.has(item.binding.id)) continue;
    const coreShotId = item.version?.shotId;
    if (!coreShotId) continue;
    const meta = shotByCoreShotId.get(coreShotId);
    if (meta) {
      shotLabelByBindingId.set(item.binding.id, meta.label);
      shotOrderByBindingId.set(item.binding.id, meta.order);
    }
  }

  const currentIds = new Set<string>();
  if (shotByBindingId.size > 0) {
    for (const item of bindings) {
      if (shotByBindingId.has(item.binding.id) || item.adopted) {
        currentIds.add(item.binding.id);
      }
    }

    const activeShotBindings = bindings.filter((item) => shotByBindingId.has(item.binding.id));
    for (const activeItem of activeShotBindings) {
      const shotId = activeItem.version?.shotId;
      const activeResultId = origins?.[activeItem.binding.promptVersionId]?.resultId;
      if (!shotId || !activeResultId) continue;
      let best = activeItem;
      for (const candidate of bindings) {
        if (
          candidate.version?.shotId === shotId &&
          origins?.[candidate.binding.promptVersionId]?.resultId === activeResultId &&
          (candidate.version?.version ?? -1) > (best.version?.version ?? -1)
        ) {
          best = candidate;
        }
      }
      if (best.binding.id !== activeItem.binding.id) {
        currentIds.delete(activeItem.binding.id);
        currentIds.add(best.binding.id);
        const meta = shotByBindingId.get(activeItem.binding.id);
        if (meta) {
          shotLabelByBindingId.set(best.binding.id, meta.label);
          shotOrderByBindingId.set(best.binding.id, meta.order);
        }
      }
    }

    const byShotId = new Map<string, PortfolioPromptBindingView[]>();
    for (const item of bindings) {
      if (!currentIds.has(item.binding.id)) continue;
      const shotId = item.version?.shotId;
      if (!shotId) continue;
      const list = byShotId.get(shotId) ?? [];
      list.push(item);
      byShotId.set(shotId, list);
    }
    for (const group of byShotId.values()) {
      if (group.length <= 1) continue;
      const sorted = [...group].sort((a, b) => {
        const adoptDiff = (b.adopted ? 1 : 0) - (a.adopted ? 1 : 0);
        if (adoptDiff !== 0) return adoptDiff;
        const verDiff = (b.version?.version ?? -1) - (a.version?.version ?? -1);
        if (verDiff !== 0) return verDiff;
        return String(b.binding.provenance.createdAt ?? '').localeCompare(
          String(a.binding.provenance.createdAt ?? ''),
        );
      });
      const winner = sorted[0]!;
      for (const loser of sorted.slice(1)) {
        currentIds.delete(loser.binding.id);
        const loserMeta = shotByBindingId.get(loser.binding.id);
        if (loserMeta && !shotByBindingId.has(winner.binding.id)) {
          shotLabelByBindingId.set(winner.binding.id, loserMeta.label);
          shotOrderByBindingId.set(winner.binding.id, loserMeta.order);
        }
      }
    }
  } else {
    const adoptedItem = bindings.find((item) => item.adopted);
    if (adoptedItem) {
      currentIds.add(adoptedItem.binding.id);
      const adoptedResultId = origins?.[adoptedItem.binding.promptVersionId]?.resultId;
      if (adoptedResultId) {
        for (const item of bindings) {
          if (origins?.[item.binding.promptVersionId]?.resultId === adoptedResultId) {
            currentIds.add(item.binding.id);
          }
        }
      } else if (adoptedItem.version?.version !== undefined) {
        for (const item of bindings) {
          if (item.version?.version === adoptedItem.version.version) {
            currentIds.add(item.binding.id);
          }
        }
      }
    }
  }

  const currentBindings = bindings
    .filter((item) => currentIds.has(item.binding.id))
    .sort((a, b) => {
      const orderA = shotOrderByBindingId.get(a.binding.id);
      const orderB = shotOrderByBindingId.get(b.binding.id);
      if (orderA !== undefined && orderB !== undefined && orderA !== orderB) {
        return orderA - orderB;
      }
      if (orderA !== undefined && orderB === undefined) return -1;
      if (orderA === undefined && orderB !== undefined) return 1;
      return (indexByBindingId.get(a.binding.id) ?? 0) - (indexByBindingId.get(b.binding.id) ?? 0);
    });

  const historyBindings = bindings
    .filter((item) => !currentIds.has(item.binding.id))
    .sort((a, b) => {
      const verDiff = (b.version?.version ?? -1) - (a.version?.version ?? -1);
      if (verDiff !== 0) return verDiff;
      return String(b.binding.provenance?.createdAt ?? '').localeCompare(
        String(a.binding.provenance?.createdAt ?? ''),
      );
    });

  return { currentBindings, historyBindings, shotLabelByBindingId };
}

export type PromptVersionListItem = WorkspacePromptHistory['core']['versions'][number];

export interface ScopedPromptVersionsResult {
  readonly scoped: readonly PromptVersionListItem[];
  readonly all: readonly PromptVersionListItem[];
  readonly hiddenByScopeCount: number;
  readonly tierById: ReadonlyMap<string, 0 | 1 | 2 | 3>;
}

/**
 * Classifies prompt versions into:
 * 0 = belongs to current segment, 1 = unscoped / general, 2 = other segment of current scene, 3 = other work/scene.
 * Defaults the dropdown list to tiers 0..1 (falling back to <=2 then all) so dozens of versions never flood the UI.
 */
export function scopePortfolioPromptVersions(
  versions: readonly PromptVersionListItem[],
  origins: Readonly<Record<string, WorkspacePromptOrigin | undefined>> | undefined,
  selection: Pick<PortfolioSegmentSelection, 'workId' | 'actOrEpisodeId' | 'segmentId'> | null,
  segmentBoundVersionIds: ReadonlySet<string>,
): ScopedPromptVersionsResult {
  const tierById = new Map<string, 0 | 1 | 2 | 3>();
  const indexMap = new Map<string, number>();

  versions.forEach((v, idx) => {
    indexMap.set(v.id, idx);
    if (segmentBoundVersionIds.has(v.id)) {
      tierById.set(v.id, 0);
      return;
    }
    const pf = origins?.[v.id]?.portfolioFill;
    if (!pf) {
      tierById.set(v.id, 1);
      return;
    }
    if (
      selection &&
      pf.workId === selection.workId &&
      pf.actOrEpisodeId === selection.actOrEpisodeId
    ) {
      const shotId = v.shotId;
      const matchedTarget = shotId
        ? pf.targets.find((t) =>
            t.coreSegmentIds.some((cid) => shotId === cid || shotId.startsWith(`${cid}-`)),
          )
        : undefined;
      if (matchedTarget) {
        tierById.set(v.id, matchedTarget.segmentId === selection.segmentId ? 0 : 2);
        return;
      }
      tierById.set(v.id, 1);
      return;
    }
    tierById.set(v.id, selection ? 3 : 1);
  });

  const all = [...versions].sort((a, b) => {
    const tierDiff = (tierById.get(a.id) ?? 1) - (tierById.get(b.id) ?? 1);
    if (tierDiff !== 0) return tierDiff;
    const verDiff = (b.version ?? 0) - (a.version ?? 0);
    if (verDiff !== 0) return verDiff;
    return (indexMap.get(b.id) ?? 0) - (indexMap.get(a.id) ?? 0);
  });

  let scoped = all.filter((v) => (tierById.get(v.id) ?? 1) <= 1);
  if (scoped.length === 0) {
    scoped = all.filter((v) => (tierById.get(v.id) ?? 1) <= 2);
  }
  if (scoped.length === 0) {
    scoped = all;
  }

  return {
    scoped,
    all,
    hiddenByScopeCount: all.length - scoped.length,
    tierById,
  };
}

/** Extracts a concise single-line preview of a prompt version for dropdown secondary hints. */
export function summarizePromptVersionHint(prompt: string | undefined): string | undefined {
  if (!prompt) return undefined;
  const lines = prompt
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !/^=+\s*提示词组/.test(line) &&
        !/^详细描述[:：]?$/.test(line) &&
        !/^\[reference generation\]/i.test(line) &&
        !/^参考关系[:：]/.test(line),
    );
  const candidate = (lines[0] ?? '').replace(/\s+/g, ' ').trim();
  if (!candidate) return undefined;
  const chars = Array.from(candidate);
  return chars.length > 28 ? `${chars.slice(0, 28).join('')}…` : candidate;
}

export interface PortfolioSegmentVersionSlot {
  readonly id: string;
  readonly number: number;
  readonly kind: 'binding' | 'unbound';
  readonly active: boolean;
  readonly coreVersion: number;
  readonly promptPreview: string;
  readonly hint?: string;
  readonly primaryBindingId?: string;
  readonly bindingIds: readonly string[];
  readonly archivableBindingIds: readonly string[];
  readonly versionIds: readonly string[];
  readonly lockedByShot?: string;
  readonly isStale: boolean;
  readonly isUserEdited: boolean;
}

/**
 * Builds chronological numbered version slots (`1`, `2`, ...) for the currently selected Portfolio segment,
 * merging active batch bindings, segment history bindings, and unbound segment-scoped generated versions.
 */
export function buildPortfolioSegmentVersionSlots(input: {
  readonly currentBindings: readonly PortfolioPromptBindingView[];
  readonly historyBindings: readonly PortfolioPromptBindingView[];
  readonly versions: readonly PromptVersionListItem[];
  readonly origins?: Readonly<Record<string, WorkspacePromptOrigin | undefined>>;
  readonly tierById: ReadonlyMap<string, 0 | 1 | 2 | 3>;
  readonly usedByShot: (bindingId: string) => string | undefined;
}): PortfolioSegmentVersionSlot[] {
  const { currentBindings, historyBindings, versions, origins, tierById, usedByShot } = input;
  const slots: (Omit<PortfolioSegmentVersionSlot, 'number'> & { readonly sortTime: number })[] = [];
  const representedVersionIds = new Set<string>();

  const toMillis = (iso: string | undefined): number => {
    if (!iso) return 0;
    const t = Date.parse(iso);
    return Number.isFinite(t) ? t : 0;
  };

  if (currentBindings.length > 0) {
    const primary = currentBindings.find((item) => item.adopted) ?? currentBindings[0]!;
    const vIds = currentBindings.map((item) => item.binding.promptVersionId);
    vIds.forEach((id) => representedVersionIds.add(id));
    const maxVer = Math.max(...currentBindings.map((item) => item.version?.version ?? 1));
    const minTime = Math.min(
      ...currentBindings.map((item) => toMillis(item.binding.provenance?.createdAt) || Number.MAX_SAFE_INTEGER),
    );
    const preview = primary.version?.prompt ?? '';
    const hint = summarizePromptVersionHint(preview);
    slots.push({
      id: `cur:${primary.binding.id}`,
      kind: 'binding',
      active: true,
      coreVersion: maxVer,
      promptPreview: preview,
      ...(hint ? { hint } : {}),
      primaryBindingId: primary.binding.id,
      bindingIds: currentBindings.map((item) => item.binding.id),
      archivableBindingIds: [],
      versionIds: vIds,
      isStale: currentBindings.some((item) => item.stale),
      isUserEdited: currentBindings.some((item) => Boolean(item.version?.legacyVersion?.creation?.userEdited)),
      sortTime: minTime === Number.MAX_SAFE_INTEGER ? 0 : minTime,
    });
  }

  // Group superseded bindings of this segment by resultId so multi-shot batches become one numbered version.
  const histGroups = new Map<string, PortfolioPromptBindingView[]>();
  for (const item of historyBindings) {
    representedVersionIds.add(item.binding.promptVersionId);
    const rid = origins?.[item.binding.promptVersionId]?.resultId;
    const key = rid ? `res:${rid}` : `bind:${item.binding.id}`;
    const list = histGroups.get(key) ?? [];
    list.push(item);
    histGroups.set(key, list);
  }
  for (const [key, rawGroup] of histGroups) {
    // Keep chronological shot order inside a batch so primary & tooltip represent the first shot.
    const group = [...rawGroup].sort((a, b) =>
      String(a.binding.provenance?.createdAt ?? '').localeCompare(
        String(b.binding.provenance?.createdAt ?? ''),
      ),
    );
    const primary = group[0]!;
    const locked = group.map((item) => usedByShot(item.binding.id)).find((lbl) => Boolean(lbl));
    const archivable = group
      .filter((item) => !item.adopted && !usedByShot(item.binding.id))
      .map((item) => item.binding.id);
    const vIds = [...new Set(group.map((item) => item.binding.promptVersionId))];
    const maxVer = Math.max(...group.map((item) => item.version?.version ?? 1));
    const minTime = Math.min(
      ...group.map((item) => toMillis(item.binding.provenance?.createdAt) || Number.MAX_SAFE_INTEGER),
    );
    const preview = primary.version?.prompt ?? '';
    const hint = summarizePromptVersionHint(preview);
    slots.push({
      id: `hist:${key}`,
      kind: 'binding',
      active: false,
      coreVersion: maxVer,
      promptPreview: preview,
      ...(hint ? { hint } : {}),
      primaryBindingId: primary.binding.id,
      bindingIds: group.map((item) => item.binding.id),
      archivableBindingIds: archivable,
      versionIds: vIds,
      ...(locked ? { lockedByShot: locked } : {}),
      isStale: group.some((item) => item.stale),
      isUserEdited: group.some((item) => Boolean(item.version?.legacyVersion?.creation?.userEdited)),
      sortTime: minTime === Number.MAX_SAFE_INTEGER ? 0 : minTime,
    });
  }

  // Include unbound segment-specific versions from promptHistory (tier === 0).
  const unboundGroups = new Map<string, PromptVersionListItem[]>();
  for (const ver of versions) {
    if (representedVersionIds.has(ver.id)) continue;
    if (tierById.get(ver.id) !== 0) continue;
    const rid = origins?.[ver.id]?.resultId;
    const key = rid ? `res:${rid}` : `ver:${ver.id}`;
    const list = unboundGroups.get(key) ?? [];
    list.push(ver);
    unboundGroups.set(key, list);
  }
  for (const [key, group] of unboundGroups) {
    const sortedGroup = [...group].sort((a, b) => (a.version ?? 0) - (b.version ?? 0));
    const primary = sortedGroup[0]!;
    const maxVer = Math.max(...sortedGroup.map((v) => v.version ?? 1));
    const preview = primary.prompt ?? '';
    const hint = summarizePromptVersionHint(preview);
    slots.push({
      id: `unbound:${key}`,
      kind: 'unbound',
      active: false,
      coreVersion: maxVer,
      promptPreview: preview,
      ...(hint ? { hint } : {}),
      bindingIds: [],
      archivableBindingIds: [],
      versionIds: sortedGroup.map((v) => v.id),
      isStale: sortedGroup.some((v) => Boolean(v.stale)),
      isUserEdited: sortedGroup.some((v) => Boolean(v.legacyVersion?.creation?.userEdited)),
      sortTime: 0,
    });
  }

  slots.sort((a, b) => {
    if (a.sortTime > 0 && b.sortTime > 0 && a.sortTime !== b.sortTime) {
      return a.sortTime - b.sortTime;
    }
    if (a.coreVersion !== b.coreVersion) return a.coreVersion - b.coreVersion;
    if (a.active !== b.active) return a.active ? 1 : -1;
    return a.id.localeCompare(b.id);
  });

  return slots.map((slot, index) => ({
    id: slot.id,
    number: index + 1,
    kind: slot.kind,
    active: slot.active,
    coreVersion: slot.coreVersion,
    promptPreview: slot.promptPreview,
    ...(slot.hint ? { hint: slot.hint } : {}),
    ...(slot.primaryBindingId ? { primaryBindingId: slot.primaryBindingId } : {}),
    bindingIds: slot.bindingIds,
    archivableBindingIds: slot.archivableBindingIds,
    versionIds: slot.versionIds,
    ...(slot.lockedByShot ? { lockedByShot: slot.lockedByShot } : {}),
    isStale: slot.isStale,
    isUserEdited: slot.isUserEdited,
  }));
}

export async function bindPortfolioVersion(
  store: PortfolioStore,
  state: PortfolioUiState,
  selection: PortfolioSegmentSelection,
  versionId: string,
): Promise<boolean> {
  const segment = state.production?.state.segments.find((item) => item.id === selection.segmentId);
  const adopted = state.production?.state.promptBindings.find(
    (item) => item.id === segment?.adoptedPromptBindingId,
  );
  const replacing = Boolean(adopted && adopted.promptVersionId !== versionId);
  if (replacing && !window.confirm('此段已有采用版本。保留原绑定历史并改为采用所选版本？'))
    return false;
  return store.mutate({
    action: 'bind-prompt',
    ...selection,
    versionId,
    adopt: true,
    confirmReplace: replacing,
  });
}

export function PortfolioPromptPanel({
  state,
  store,
  onOpenPrompt: _onOpenPrompt,
}: PortfolioViewProps & { onOpenPrompt?: () => void }): React.ReactElement {
  const feedback = useOptionalFeedback();
  const toast = (message: string): void => {
    feedback?.toast(message);
  };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingHeight, setEditingHeight] = useState<number | null>(null);
  const [draftText, setDraftText] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [behaviorMenuId, setBehaviorMenuId] = useState<string | null>(null);
  const [fullPromptModalText, setFullPromptModalText] = useState<string | null>(null);
  const promptBoxRefs = useRef(new Map<string, HTMLElement>());
  const [charEntries, setCharEntries] = useState<readonly CharacterBehaviorEntry[]>([]);
  const [confirmingArchiveId, setConfirmingArchiveId] = useState<string | null>(null);
  const [confirmingAdoptId, setConfirmingAdoptId] = useState<string | null>(null);
  const [clearingVersions, setClearingVersions] = useState(false);
  const [switchingVersionId, setSwitchingVersionId] = useState<string | null>(null);
  const [regeneratingSegment, setRegeneratingSegment] = useState(false);
  const [showLinkPicker, setShowLinkPicker] = useState(false);
  const [versionActionError, setVersionActionError] = useState<string | null>(null);

  const selection = selectedPortfolioScope(state),
    disabled = portfolioDisabled(state);
  const activeSegment = state.production?.state.segments.find(
    (item) => item.id === selection?.segmentId && item.state === 'ACTIVE',
  );
  const projectId = state.project?.projectId ?? '';
  const promptHistory = state.sources?.promptHistory;
  const hiddenVersionIds = useMemo(
    () => new Set(promptHistory?.hiddenVersionIds ?? []),
    [promptHistory?.hiddenVersionIds],
  );
  const versions = useMemo(
    () => (promptHistory?.core.versions ?? []).filter((version) => !hiddenVersionIds.has(version.id)),
    [promptHistory?.core.versions, hiddenVersionIds],
  );
  const segmentBoundVersionIds = useMemo(
    () =>
      new Set((state.segmentView?.prompt.bindings ?? []).map((item) => item.binding.promptVersionId)),
    [state.segmentView?.prompt.bindings],
  );
  const scopedVersionsResult = useMemo(
    () =>
      scopePortfolioPromptVersions(versions, promptHistory?.origins, selection, segmentBoundVersionIds),
    [versions, promptHistory?.origins, selection, segmentBoundVersionIds],
  );
  const externalVersions = useMemo(
    () =>
      scopedVersionsResult.all.filter(
        (v) =>
          (scopedVersionsResult.tierById.get(v.id) ?? 1) >= 1 &&
          !segmentBoundVersionIds.has(v.id),
      ),
    [scopedVersionsResult, segmentBoundVersionIds],
  );

  useEffect(() => {
    setEditingId(null);
    setEditingHeight(null);
    setBehaviorMenuId(null);
    setConfirmingArchiveId(null);
    setConfirmingAdoptId(null);
    setFullPromptModalText(null);
    setShowLinkPicker(false);
    setVersionActionError(null);
  }, [selection?.segmentId]);

  useEffect(() => {
    if (!projectId) {
      setCharEntries([]);
      return;
    }
    let alive = true;
    void loadProjectCharacterBehaviors(projectId).then((loaded) => {
      if (alive) setCharEntries(loaded);
    });
    return () => {
      alive = false;
    };
  }, [projectId]);

  const usedByShot = (id: string): string | undefined =>
    state.segmentView?.shots.find((row) => row.promptBinding?.promptBindingId === id)?.shot.label;

  const boundCharacterIds = (state.segmentView?.characters ?? []).map(
    (c) => c.binding.characterId,
  );
  const stateIdByCharacter: Record<string, string> = {};
  for (const c of state.segmentView?.characters ?? []) {
    if (c.binding.stateId) stateIdByCharacter[c.binding.characterId] = c.binding.stateId;
  }
  const orderedEntries = [...charEntries].sort((a, b) => {
    const aBound = boundCharacterIds.includes(a.character.id) ? 0 : 1;
    const bBound = boundCharacterIds.includes(b.character.id) ? 0 : 1;
    return aBound - bBound;
  });

  const cancelEditing = (): void => {
    setEditingId(null);
    setEditingHeight(null);
    setBehaviorMenuId(null);
  };

  const saveEditedPrompt = async (bindingId: string, nextText: string): Promise<void> => {
    if (!selection || !nextText.trim()) return;
    const ok = await store.mutate({
      action: 'edit-prompt',
      ...selection,
      bindingId,
      text: nextText,
      confirmReplace: true,
    });
    if (ok) {
      cancelEditing();
    }
  };

  const insertBehaviorIntoDraft = (
    entry: CharacterBehaviorEntry,
    behavior: CharacterBehavior,
  ): void => {
    const target = behavior.targetStateId
      ? entry.states.find((s) => s.id === behavior.targetStateId)
      : undefined;
    const expanded = expandPromptWithCharacterBehaviors(draftText, [
      {
        characterName: entry.character.name,
        behavior,
        matched: behavior.name,
        ...(target
          ? { targetStateName: target.name, targetLookSummary: summarizeLookState(target) }
          : {}),
      },
    ]);
    setDraftText(expanded.expandedText);
    setBehaviorMenuId(null);
  };

  const autoExpandAllMatched = async (bindingId: string, currentPrompt: string): Promise<void> => {
    const inputs = buildBehaviorExpansionInputs(orderedEntries, currentPrompt, {
      includeAlwaysActive: false,
      stateIdByCharacter,
    });
    const expanded = expandPromptWithCharacterBehaviors(currentPrompt, inputs);
    if (expanded.applied.length > 0) {
      await saveEditedPrompt(bindingId, expanded.expandedText);
    }
  };

  const copyPrompt = (bindingId: string, prompt: string): void => {
    if (!prompt) return;
    void globalThis.navigator?.clipboard?.writeText(prompt).then(() => {
      setCopiedId(bindingId);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === bindingId ? null : cur));
      }, 1800);
    });
  };

  const { currentBindings, historyBindings, shotLabelByBindingId } = partitionSegmentPromptBindings(
    state.segmentView?.prompt.bindings ?? [],
    state.segmentView?.shots ?? [],
    state.sources?.promptHistory?.origins,
  );

  const boundCharacterNames = (state.segmentView?.characters ?? [])
    .map((c) => c.snapshot?.name?.trim())
    .filter((name): name is string => Boolean(name));
  const allowedCharacterNames: readonly string[] | undefined =
    boundCharacterNames.length > 0
      ? boundCharacterNames
      : activeSegment?.plannedCharacters !== undefined
        ? activeSegment.plannedCharacters
        : undefined;

  const displayedPrompt = displayedSegmentPrompt(
    currentBindings, allowedCharacterNames, activeSegment?.durationSeconds,
  );

  const renderMainPromptSurface = (
    displayPrompt: string,
    copyKey: string,
    copyOdId: string,
  ): React.ReactElement => (
    <div className="pf-output-surface" data-od-id="pf-output-surface">
      <div className="pf-final-wrap" data-od-id="pf-prompt-box">
        <pre
          ref={(el) => {
            if (el) promptBoxRefs.current.set(copyKey, el);
            else promptBoxRefs.current.delete(copyKey);
          }}
          className="pf-prompt-box pf-prompt-text"
        >
          {displayPrompt || '无法解析该版本'}
        </pre>
        {Boolean(displayPrompt) && (
          <button
            type="button"
            className={`pf-copy-square${copiedId === copyKey ? ' is-copied' : ''}`}
            data-od-id={copyOdId}
            aria-label="复制提示词"
            title={copiedId === copyKey ? '已复制 ✓' : '复制提示词'}
            onClick={() => copyPrompt(copyKey, displayPrompt)}
          >
            <Icon name={copiedId === copyKey ? 'check' : 'copy'} size={15} />
          </button>
        )}
      </div>
    </div>
  );

  const renderPromptCard = (
    item: PortfolioPromptBindingView,
    options: {
      isHistory: boolean;
      index: number;
      defaultOpen: boolean;
      isMainSingleCard?: boolean;
      displayPromptOverride?: string;
    },
  ): React.ReactElement => {
    const promptText = options.displayPromptOverride ?? (item.version?.prompt ?? '');
    const isEditing = editingId === item.binding.id;
    const isPickerOpen = behaviorMenuId === item.binding.id;
    const matchedInputs = buildBehaviorExpansionInputs(orderedEntries, promptText, {
      includeAlwaysActive: false,
      stateIdByCharacter,
    });
    const pendingExpand = promptText
      ? expandPromptWithCharacterBehaviors(promptText, matchedInputs)
      : { expandedText: promptText, applied: [] };
    const relevantEntries = orderedEntries.filter((entry) => {
      const candidateBehaviors = effectiveBehaviorsForEntry(entry, { stateIdByCharacter });
      if (candidateBehaviors.length === 0) return false;
      if (boundCharacterIds.includes(entry.character.id)) return true;
      if ((activeSegment?.plannedCharacters ?? []).includes(entry.character.name)) return true;
      if (
        pendingExpand.applied.length > 0 &&
        matchedInputs.some((hit) => hit.characterName === entry.character.name)
      ) {
        return true;
      }
      return (
        allowedCharacterNames === undefined &&
        Boolean(promptText) &&
        promptText.includes(entry.character.name)
      );
    });
    const handleEditorKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancelEditing();
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key === 'Enter' &&
        !disabled &&
        selection &&
        draftText.trim()
      ) {
        event.preventDefault();
        void saveEditedPrompt(item.binding.id, draftText);
      }
    };
    const shotLabel = shotLabelByBindingId.get(item.binding.id);
    const shotRef = usedByShot(item.binding.id);
    const canManageHistory = !item.adopted && !shotRef;
    const isHistoryLockedByShot = options.isHistory && !item.adopted && Boolean(shotRef);
    const isConfirmingAdopt = confirmingAdoptId === item.binding.id;
    const isConfirmingArchive = confirmingArchiveId === item.binding.id;
    const isMainSingleCard = Boolean(options.isMainSingleCard && !options.isHistory);
    const title = options.isHistory
      ? `${shotLabel ? `${shotLabel} · ` : ''}历史版本 · V${item.version?.version ?? '?'}`
      : (shotLabel ?? `镜头${options.index + 1}`);
    return (
      <article
        key={item.binding.id}
        className={isMainSingleCard ? 'pf-prompt-version pf-prompt-main-single' : 'pf-prompt-version'}
      >
        {!isMainSingleCard && <strong>{title}</strong>}
        {isEditing ? (
          isMainSingleCard ? (
            <div className="pf-output-surface" data-od-id="pf-output-surface">
              <div className="pf-final-wrap" data-od-id="pf-prompt-box">
                <textarea
                  className="pf-prompt-box pf-prompt-edit-area is-main-editing"
                  aria-label="编辑生视频提示词"
                  autoFocus
                  value={draftText}
                  style={editingHeight ? { height: `${editingHeight}px` } : undefined}
                  onChange={(event) => setDraftText(event.target.value)}
                  onKeyDown={handleEditorKeyDown}
                />
              </div>
            </div>
          ) : (
            <div className="pf-prompt-editor">
              <textarea
                className="pf-prompt-edit-area"
                rows={6}
                aria-label="编辑生视频提示词"
                autoFocus
                value={draftText}
                onChange={(event) => setDraftText(event.target.value)}
                onKeyDown={handleEditorKeyDown}
              />
            </div>
          )
        ) : isMainSingleCard ? (
          renderMainPromptSurface(promptText, item.binding.id, `pf-copy-prompt-${item.binding.id}`)
        ) : (
          <details open={options.defaultOpen}>
            <summary>完整提示词</summary>
            <pre
              className="pf-prompt-text"
              style={{
                whiteSpace: 'pre-wrap',
                fontFamily: 'inherit',
                fontSize: 13,
                lineHeight: 1.7,
                maxHeight: 360,
                overflow: 'auto',
              }}
            >
              {promptText || '无法解析该版本'}
            </pre>
          </details>
        )}
        <div className="pf-prompt-tools">
          {isEditing ? (
            <>
              <button
                type="button"
                className="btn btn-primary sm"
                data-od-id={`pf-save-prompt-${item.binding.id}`}
                disabled={disabled || !selection || !draftText.trim()}
                onClick={() => void saveEditedPrompt(item.binding.id, draftText)}
              >
                保存修改
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id={`pf-cancel-prompt-${item.binding.id}`}
                onClick={cancelEditing}
              >
                取消
              </button>
              {relevantEntries.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id={`pf-expand-behavior-${item.binding.id}`}
                  disabled={disabled || !selection}
                  onClick={() =>
                    setBehaviorMenuId((cur) => (cur === item.binding.id ? null : item.binding.id))
                  }
                >
                  插入特征行为
                </button>
              )}
              <span className="pf-prompt-edit-hint">Ctrl+Enter 保存 · Esc 取消</span>
            </>
          ) : (
            <>
              {!isMainSingleCard && promptText && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id={`pf-copy-prompt-${item.binding.id}`}
                  onClick={() => copyPrompt(item.binding.id, promptText)}
                >
                  {copiedId === item.binding.id ? '已复制 ✓' : '复制提示词'}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id={`pf-edit-prompt-${item.binding.id}`}
                disabled={disabled || !selection}
                onClick={() => {
                  const box = promptBoxRefs.current.get(item.binding.id);
                  const measured = box ? Math.round(box.getBoundingClientRect().height) : 0;
                  setEditingHeight(measured > 0 ? Math.max(152, measured) : 152);
                  setDraftText(promptText);
                  setBehaviorMenuId(null);
                  setEditingId(item.binding.id);
                }}
              >
                编辑提示词
              </button>
              {isMainSingleCard && Boolean(promptText) && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id="pf-view-full-prompt"
                  onClick={() => setFullPromptModalText(promptText)}
                >
                  查看全文
                </button>
              )}
              {pendingExpand.applied.length > 0 && (
                <button
                  type="button"
                  className="btn btn-primary sm"
                  data-od-id={`pf-auto-expand-${item.binding.id}`}
                  disabled={disabled || !selection}
                  onClick={() => void autoExpandAllMatched(item.binding.id, promptText)}
                >
                  一键扩充命中（{pendingExpand.applied.length}）
                </button>
              )}
            </>
          )}
        </div>
        {isEditing && isPickerOpen && relevantEntries.length > 0 && (
          <div className="pf-behavior-picker" data-od-id={`pf-behavior-picker-${item.binding.id}`}>
            {relevantEntries.map((entry) => {
              const candidateBehaviors = effectiveBehaviorsForEntry(entry, {
                stateIdByCharacter,
              });
              if (candidateBehaviors.length === 0) return null;
              return (
                <div key={entry.character.id} className="pf-behavior-picker-group">
                  <b>{entry.character.name}</b>
                  <div className="pf-behavior-picker-chips">
                    {candidateBehaviors.map((beh) => (
                      <button
                        key={beh.id}
                        type="button"
                        className="chip"
                        disabled={disabled || !selection}
                        onClick={() => insertBehaviorIntoDraft(entry, beh)}
                      >
                        ＋ {beh.name}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {canManageHistory && (
          <>
            <div className="pf-prompt-tools">
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={disabled || item.stale || item.sourceGap}
                onClick={() => {
                  setConfirmingArchiveId(null);
                  setVersionActionError(null);
                  setConfirmingAdoptId(item.binding.id);
                }}
              >
                采用此版本
              </button>
              <button
                type="button"
                className="btn pf-btn-danger-outline sm"
                data-od-id={`pf-archive-prompt-${item.binding.id}`}
                disabled={disabled || !selection}
                onClick={() => {
                  setConfirmingAdoptId(null);
                  setVersionActionError(null);
                  setConfirmingArchiveId(item.binding.id);
                }}
              >
                <Icon name="trash" size={13} />
                <span>删除此历史</span>
              </button>
            </div>
            {isConfirmingAdopt && (
              <div
                className="pf-inline-confirm"
                data-od-id={`pf-adopt-prompt-confirm-bar-${item.binding.id}`}
              >
                <span>保留原历史并切换采用此版本？</span>
                <div className="pf-inline-confirm-actions">
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    onClick={() => setConfirmingAdoptId(null)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary sm"
                    data-od-id={`pf-adopt-prompt-confirm-${item.binding.id}`}
                    disabled={disabled || !selection}
                    onClick={() => {
                      if (!selection) return;
                      void store
                        .mutate({
                          action: 'adopt-prompt',
                          ...selection,
                          bindingId: item.binding.id,
                          confirmReplace: true,
                        })
                        .then((ok) => {
                          if (ok) {
                            setConfirmingAdoptId(null);
                          } else {
                            setVersionActionError(
                              store.getState().error ?? '采用版本失败，请重试。',
                            );
                          }
                        });
                    }}
                  >
                    确认采用
                  </button>
                </div>
              </div>
            )}
            {isConfirmingArchive && (
              <div
                className="pf-inline-confirm"
                data-od-id={`pf-archive-prompt-confirm-bar-${item.binding.id}`}
              >
                <span>从当前段历史列表中删除这条提示词记录？</span>
                <div className="pf-inline-confirm-actions">
                  <button
                    type="button"
                    className="btn btn-secondary sm"
                    onClick={() => setConfirmingArchiveId(null)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger sm"
                    data-od-id={`pf-archive-prompt-confirm-${item.binding.id}`}
                    disabled={disabled || !selection}
                    onClick={() => {
                      if (!selection) return;
                      void store
                        .mutate({
                          action: 'archive-prompt',
                          ...selection,
                          bindingId: item.binding.id,
                        })
                        .then((ok) => {
                          if (ok) {
                            setConfirmingArchiveId(null);
                          } else {
                            setVersionActionError(
                              store.getState().error ?? '删除历史记录失败，请重试。',
                            );
                          }
                        });
                    }}
                  >
                    确认删除
                  </button>
                </div>
              </div>
            )}
          </>
        )}
        {isHistoryLockedByShot && (
          <p
            className="muted pf-history-locked-hint"
            data-od-id={`pf-history-locked-${item.binding.id}`}
          >
            该历史记录正被「{shotRef}」引用，切换该镜头提示词后可删除。
          </p>
        )}
      </article>
    );
  };

  const versionSlots = useMemo(
    () =>
      buildPortfolioSegmentVersionSlots({
        currentBindings,
        historyBindings,
        versions,
        origins: promptHistory?.origins,
        tierById: scopedVersionsResult.tierById,
        usedByShot,
      }),
    [currentBindings, historyBindings, versions, promptHistory?.origins, scopedVersionsResult.tierById, state.segmentView?.shots],
  );
  const activeSlot = versionSlots.find((slot) => slot.active) ?? null;
  const nonActiveSlots = versionSlots.filter((slot) => !slot.active);
  const hasLockedNonActiveOnly =
    Boolean(activeSlot) &&
    nonActiveSlots.length > 0 &&
    nonActiveSlots.every((slot) => Boolean(slot.lockedByShot) && slot.archivableBindingIds.length === 0);

  const loadPromptWorkspace = store.api?.promptWorkspace?.LOAD;
  const clearPromptVersions = store.api?.promptWorkspace?.CLEAR_VERSIONS;
  const canClearViaApi = Boolean(loadPromptWorkspace && clearPromptVersions);

  const clearableSlots = nonActiveSlots.filter(
    (slot) =>
      slot.archivableBindingIds.length > 0 ||
      (!slot.lockedByShot && canClearViaApi && slot.kind === 'unbound' && slot.versionIds.length > 0),
  );
  const canClearVersions = Boolean(
    activeSlot &&
      selection &&
      !disabled &&
      !clearingVersions &&
      !switchingVersionId &&
      !regeneratingSegment &&
      clearableSlots.length > 0,
  );

  const switchToVersionSlot = async (slot: PortfolioSegmentVersionSlot): Promise<void> => {
    if (!selection || slot.active || disabled || clearingVersions || switchingVersionId || regeneratingSegment) {
      return;
    }
    setVersionActionError(null);
    setSwitchingVersionId(slot.id);
    try {
      if (slot.kind === 'binding' && slot.primaryBindingId) {
        const ok = await store.mutate({
          action: 'adopt-prompt',
          ...selection,
          bindingId: slot.primaryBindingId,
          confirmReplace: true,
        });
        if (!ok) {
          setVersionActionError(store.getState().error ?? '切换版本失败，请重试。');
        }
        return;
      }
      if (slot.kind === 'unbound' && slot.versionIds[0]) {
        const ok = await store.mutate({
          action: 'bind-prompt',
          ...selection,
          versionId: slot.versionIds[0],
          adopt: true,
          confirmReplace: currentBindings.length > 0,
        });
        if (!ok) {
          setVersionActionError(store.getState().error ?? '采用版本失败，请重试。');
        }
      }
    } finally {
      setSwitchingVersionId(null);
    }
  };

  const clearOldSegmentVersions = async (): Promise<void> => {
    if (!selection || !activeSlot || disabled || clearingVersions) return;
    setClearingVersions(true);
    setVersionActionError(null);
    try {
      const archivableIds = clearableSlots.flatMap((slot) => slot.archivableBindingIds);
      for (const bId of archivableIds) {
        const ok = await store.mutate({
          action: 'archive-prompt',
          ...selection,
          bindingId: bId,
        });
        if (!ok) {
          setVersionActionError(store.getState().error ?? '清除旧版本失败，请重试。');
          return;
        }
      }

      const activeVersionIdSet = new Set(activeSlot.versionIds);
      const removeVersionIds = new Set<string>();
      for (const slot of clearableSlots) {
        if (slot.lockedByShot) continue;
        for (const vId of slot.versionIds) {
          if (!activeVersionIdSet.has(vId)) {
            removeVersionIds.add(vId);
          }
        }
      }

      if (removeVersionIds.size > 0 && state.project && loadPromptWorkspace && clearPromptVersions) {
        const loaded = await loadPromptWorkspace({
          projectId: state.project.projectId,
          sessionId: state.project.sessionId,
          requestId: crypto.randomUUID(),
          revision: 0,
        });
        const loadedHist = loaded.state.history;
        const primaryActiveId = activeSlot.versionIds[0];
        const targetPlatform =
          (primaryActiveId ? loadedHist.origins[primaryActiveId]?.configuration.creativeProfile : undefined) ??
          (state.navigation?.platform === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE');
        const loadedHidden = new Set(loadedHist.hiddenVersionIds ?? []);
        const keepVersionIds = loadedHist.core.versions
          .filter(
            (version) =>
              !removeVersionIds.has(version.id) &&
              !loadedHidden.has(version.id) &&
              (loadedHist.origins[version.id]?.configuration.creativeProfile ?? 'MOVIE') ===
                targetPlatform,
          )
          .map((version) => version.id);
        for (const reqId of activeSlot.versionIds) {
          if (
            loadedHist.core.versions.some((v) => v.id === reqId) &&
            !keepVersionIds.includes(reqId)
          ) {
            keepVersionIds.push(reqId);
          }
        }
        if (keepVersionIds.length > 0) {
          await clearPromptVersions({
            projectId: state.project.projectId,
            sessionId: state.project.sessionId,
            requestId: crypto.randomUUID(),
            revision: loaded.revision,
            keepVersionIds,
          });
        }
        if (typeof store.refreshStructure === 'function') {
          await store.refreshStructure();
        }
      }

      const lockedCount = nonActiveSlots.length - clearableSlots.length;
      toast(
        lockedCount > 0
          ? `已清除 ${clearableSlots.length} 个旧版本（另有 ${lockedCount} 个被分镜引用的版本已保留）`
          : `已清除 ${clearableSlots.length} 个旧版本，当前版本已编号为 1`,
      );
    } catch (error) {
      setVersionActionError(describeIpcError(error) || '清除旧版本失败，请重试。');
    } finally {
      setClearingVersions(false);
    }
  };

  const handleRegenerateSegment = async (): Promise<void> => {
    if (!state.project || !selection || !activeSegment || disabled || regeneratingSegment) return;
    setVersionActionError(null);
    const work = state.production?.state.works.find((item) => item.id === selection.workId);
    const platformKind = work?.kind === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE';
    const divisionKind = platformKind === 'SHORT_DRAMA' ? 'EPISODE' : 'SCENE';
    const divisionTitle =
      state.sources?.divisions.find((div) => div.id === selection.actOrEpisodeId)?.title ?? '';

    if (isPromptQueueRunning(projectId)) {
      const taskInput = await resolvePortfolioSegmentScriptTask({
        projectId: state.project.projectId,
        store,
        workId: selection.workId,
        divisionId: selection.actOrEpisodeId,
        divisionKind,
        divisionTitle,
        segment: activeSegment,
      });
      if (!taskInput) {
        const msg = '提示词页正在生成中，当前场次未匹配剧本，请待其完成后再重新生成。';
        setVersionActionError(msg);
        toast(msg);
        return;
      }
      const queued = enqueueSegmentIntoPromptQueue(projectId, platformKind, taskInput);
      if (queued.addedCount > 0) {
        toast(`提示词页正在生成中，已将第 ${activeSegment.order + 1} 段加入「待生成」`);
      } else {
        toast(`第 ${activeSegment.order + 1} 段已在提示词页「待生成」队列中`);
      }
      return;
    }

    setRegeneratingSegment(true);
    setPortfolioSegmentRegenBusy(projectId, true);
    try {
      await regeneratePortfolioSegmentInPlace({
        project: state.project,
        store,
        workId: selection.workId,
        divisionId: selection.actOrEpisodeId,
        divisionKind,
        divisionTitle,
        segment: activeSegment,
        direction: '',
      });
      await store.selectSegment(activeSegment.id);
      toast(`第 ${activeSegment.order + 1} 段提示词已重新生成（旧版本已保留）`);
    } catch (error) {
      const message = describeIpcError(error);
      setVersionActionError(message);
      toast(message);
    } finally {
      setRegeneratingSegment(false);
      setPortfolioSegmentRegenBusy(projectId, false);
    }
  };

  return (
    <section className="pf-panel" data-panel="PROMPT">
      <div className="pf-panel-head">
        <h4>提示词管理</h4>
      </div>
      {currentBindings.length >= 2 ? (
        <article
          className="pf-prompt-version pf-prompt-unified"
          data-od-id="pf-prompt-unified-segment"
        >
          {renderMainPromptSurface(
            displayedPrompt,
            '__combined__',
            'pf-copy-combined-h3',
          )}
          <div className="pf-prompt-tools">
            {Boolean(displayedPrompt) && (
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id="pf-view-full-prompt"
                onClick={() => setFullPromptModalText(displayedPrompt)}
              >
                查看全文
              </button>
            )}
          </div>
        </article>
      ) : currentBindings.length > 0 ? (
        currentBindings.map((item, index) =>
          renderPromptCard(item, {
            isHistory: false,
            index,
            defaultOpen: true,
            isMainSingleCard: true,
            ...(displayedPrompt ? { displayPromptOverride: displayedPrompt } : {}),
          }),
        )
      ) : (
        <div className="pf-prompt-empty">
          <span className="pf-prompt-empty-icon" aria-hidden="true">
            <Icon name="prompt" size={18} />
          </span>
          <p className="pf-empty-hint">
            {historyBindings.length > 0 ? '当前段暂无采用版本' : '此段尚未绑定提示词'}
          </p>
          {historyBindings.length > 0 && (
            <small>请在下方点击编号切换采用已有版本，或点击重新生成</small>
          )}
        </div>
      )}
      {selection && (
        <PortfolioSegmentFrames
          state={state}
          store={store}
          segmentId={selection.segmentId}
          disabled={disabled}
        />
      )}
      {versionActionError && (
        <p className="pf-snapshot-error" role="alert" data-od-id="pf-prompt-version-error">
          {versionActionError}
        </p>
      )}
      <div className="pf-prompt-bind-footer" data-od-id="pf-prompt-bind-footer">
        <button
          type="button"
          className="pf-prompt-open-inline pf-prompt-regen-btn"
          data-od-id="pf-prompt-regenerate-btn"
          disabled={disabled || !selection || !activeSegment || regeneratingSegment}
          title="提示词页生成中时自动加入「待生成」，空闲时直接重新生成当前段"
          onClick={() => void handleRegenerateSegment()}
        >
          <Icon name="refresh" size={13} />
          <span>{regeneratingSegment ? '生成中…' : '重新生成'}</span>
        </button>
        <div className="pf-prompt-footer-right">
          {versionSlots.length > 0 && (
            <span className="pf-ver-area" data-od-id="pf-prompt-version-area">
              <span className="pf-ver-list" aria-label="提示词版本列表">
                {versionSlots.map((slot) => {
                  const statusParts = [
                    slot.active ? '当前采用' : '点击采用此版本',
                    `V${slot.coreVersion}`,
                    slot.isStale ? '已过期' : '',
                    slot.isUserEdited ? '人工编辑' : '',
                    slot.lockedByShot ? `正被${slot.lockedByShot}引用` : '',
                    slot.hint ?? '',
                  ].filter(Boolean);
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      className="pf-ver-badge"
                      data-od-id="pf-prompt-version-badge"
                      data-version-number={slot.number}
                      aria-pressed={slot.active}
                      aria-label={
                        slot.active
                          ? `提示词版本 ${slot.number}（当前采用）`
                          : `切换到提示词版本 ${slot.number}`
                      }
                      title={statusParts.join(' · ')}
                      disabled={
                        disabled ||
                        clearingVersions ||
                        regeneratingSegment ||
                        Boolean(switchingVersionId)
                      }
                      onClick={() => void switchToVersionSlot(slot)}
                    >
                      {slot.number}
                    </button>
                  );
                })}
              </span>
              <button
                type="button"
                className="btn btn-ghost sm pf-ver-clear-btn"
                data-od-id="pf-clear-prompt-versions"
                disabled={!canClearVersions}
                title={
                  canClearVersions
                    ? '仅保留当前采用版本，清除其他旧版本并重新编号为 1'
                    : hasLockedNonActiveOnly
                      ? '旧版本正被分镜引用，切换分镜提示词后可清除'
                      : '没有其他版本可清除'
                }
                onClick={() => void clearOldSegmentVersions()}
              >
                {clearingVersions ? '清除中…' : '清除'}
              </button>
            </span>
          )}
          {externalVersions.length > 0 && (
            showLinkPicker ? (
              <div className="pf-prompt-link-picker">
                <AppSelect
                  ariaLabel="关联其他提示词版本"
                  dataOdId="pf-prompt-version-select"
                  value=""
                  disabled={disabled || clearingVersions || regeneratingSegment}
                  preferSide="above"
                  maxMenuHeight={220}
                  maxMenuWidth={360}
                  searchable={externalVersions.length > 8}
                  searchPlaceholder="搜索版本号或提示词内容…"
                  placeholder="选择要关联的版本"
                  options={externalVersions.map((version) => {
                    const hint = summarizePromptVersionHint(version.prompt);
                    const nativeLabel =
                      `V${version.version} · ${version.modelId}` +
                      `${version.stale ? ' · 已过期' : ''}` +
                      `${version.legacyVersion.creation.userEdited ? ' · 人工编辑' : ''}`;
                    return {
                      value: version.id,
                      label: nativeLabel,
                      nativeLabel,
                      ...(hint ? { hint } : {}),
                    };
                  })}
                  onChange={(pickedId) => {
                    if (pickedId && selection) {
                      setShowLinkPicker(false);
                      void store.mutate({
                        action: 'bind-prompt',
                        ...selection,
                        versionId: pickedId,
                        adopt: true,
                        confirmReplace: currentBindings.length > 0,
                      });
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn btn-ghost sm"
                  data-od-id="pf-prompt-link-cancel"
                  onClick={() => setShowLinkPicker(false)}
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-ghost sm pf-prompt-link-btn"
                data-od-id="pf-prompt-link-other-btn"
                disabled={disabled || clearingVersions || regeneratingSegment}
                title="从提示词页关联已有生成版本到当前段"
                onClick={() => setShowLinkPicker(true)}
              >
                关联已有
              </button>
            )
          )}
        </div>
      </div>
      {currentBindings.length >= 2 && (
        <details className="pf-prompt-shots-breakdown" data-od-id="pf-prompt-shots-breakdown">
          <summary>按分镜单独编辑（共 {currentBindings.length} 镜）</summary>
          <div className="pf-prompt-shots-list">
            {currentBindings.map((item, index) =>
              renderPromptCard(item, { isHistory: false, index, defaultOpen: false }),
            )}
          </div>
        </details>
      )}
      {fullPromptModalText !== null && (
        <PortfolioModal
          wide
          title="完整提示词"
          onClose={() => setFullPromptModalText(null)}
        >
          <div className="pf-prompt-full-modal" data-od-id="pf-prompt-full-modal">
            <pre className="pf-prompt-full-modal-pre">{fullPromptModalText}</pre>
            <div className="foot">
              <button
                type="button"
                className="btn btn-secondary sm"
                onClick={() => {
                  copyPrompt('__full_modal__', fullPromptModalText);
                  toast('已复制提示词');
                }}
              >
                {copiedId === '__full_modal__' ? '已复制 ✓' : '复制全文'}
              </button>
              <button
                type="button"
                className="btn btn-primary sm"
                onClick={() => setFullPromptModalText(null)}
              >
                关闭
              </button>
            </div>
          </div>
        </PortfolioModal>
      )}
    </section>
  );
}
