import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { nowIso } from '@hairuibo/database';
import type {
  PortfolioProductionState,
  PortfolioCharacterOptions,
  SegmentCharacterBinding,
} from '@hairuibo/portfolio-domain';
import { activePortfolioSegment } from './prompt-binding-mutations';
import { assertPortfolioAssets, assertCharacterState } from './character-source';
import { WorkCharacterSnapshotRepository } from './character-snapshot-repository';
import { conflict } from './production-mutations';
/** Run inside the caller's transaction, including immutable work portrait/profile capture. */
export function appendPortfolioCharacterBinding(
  db: Database.Database,
  state: PortfolioProductionState,
  segmentId: string,
  characterId: string,
  options: PortfolioCharacterOptions,
): SegmentCharacterBinding {
  const segment = activePortfolioSegment(state, segmentId);
  if (
    state.characterBindings.some(
      (item) =>
        item.segmentId === segmentId &&
        item.characterId === characterId &&
        item.state !== 'ARCHIVED',
    )
  )
    conflict('Character is already associated with this segment.');
  assertPortfolioAssets(db, state.projectId, options.selectedAssetIds);
  if (options.costumeAssetIds?.length) {
    assertPortfolioAssets(db, state.projectId, options.costumeAssetIds);
  }
  if (options.propAssetIds?.length) {
    assertPortfolioAssets(db, state.projectId, options.propAssetIds);
  }
  assertCharacterState(db, state.projectId, characterId, options.stateId);
  const snapshot = new WorkCharacterSnapshotRepository(db).capture(
    state.projectId,
    segment.workId,
    characterId,
    false,
    options.stateId,
  );
  const binding: SegmentCharacterBinding = {
    id: randomUUID(),
    projectId: state.projectId,
    workId: segment.workId,
    actOrEpisodeId: segment.actOrEpisodeId,
    segmentId,
    characterId,
    ...options,
    workCharacterSnapshotId: snapshot.id,
    state: 'ACTIVE',
    provenance: {
      sourceId: characterId,
      sourceRevision: String(snapshot.version),
      sourceFingerprint: snapshot.sourceFingerprint,
      createdAt: nowIso(),
      confirmed: true,
    },
  };
  state.characterBindings.push(binding);
  return binding;
}

function mergeUniqueAssetIds(
  existing: readonly string[] | undefined,
  incoming: readonly string[],
  replace: boolean,
): string[] {
  if (replace && incoming.length > 0) {
    return [...new Set(incoming)];
  }
  const merged: string[] = [];
  for (const id of [...(existing ?? []), ...incoming]) {
    if (id && !merged.includes(id)) merged.push(id);
  }
  return merged;
}

/** Updates state lookup, primary appearance assets, costume assets, and prop assets on an active binding. */
export function syncPortfolioCharacterBinding(
  db: Database.Database,
  state: PortfolioProductionState,
  binding: SegmentCharacterBinding,
  patch: {
    readonly stateId?: string;
    readonly selectedAssetIds: readonly string[];
    readonly costumeAssetIds?: readonly string[];
    readonly propAssetIds?: readonly string[];
    readonly replaceSelectedAssets?: boolean;
  },
): boolean {
  assertCharacterState(db, state.projectId, binding.characterId, patch.stateId);
  if (patch.selectedAssetIds.length > 0) {
    assertPortfolioAssets(db, state.projectId, patch.selectedAssetIds);
  }
  if (patch.costumeAssetIds?.length) {
    assertPortfolioAssets(db, state.projectId, patch.costumeAssetIds);
  }
  if (patch.propAssetIds?.length) {
    assertPortfolioAssets(db, state.projectId, patch.propAssetIds);
  }

  let changed = false;
  let stateChanged = false;
  if (patch.stateId && binding.stateId !== patch.stateId) {
    binding.stateId = patch.stateId;
    binding.workCharacterSnapshotId = new WorkCharacterSnapshotRepository(db).capture(
      state.projectId,
      binding.workId,
      binding.characterId,
      true,
      patch.stateId,
    ).id;
    changed = true;
    stateChanged = true;
  }

  const nextSelected = mergeUniqueAssetIds(
    binding.selectedAssetIds,
    patch.selectedAssetIds,
    Boolean(patch.replaceSelectedAssets) || stateChanged || binding.selectedAssetIds.length === 0,
  );
  if (
    nextSelected.length > 0 &&
    JSON.stringify(nextSelected) !== JSON.stringify(binding.selectedAssetIds)
  ) {
    binding.selectedAssetIds = nextSelected;
    changed = true;
  }

  const nextCostumes = mergeUniqueAssetIds(
    binding.costumeAssetIds,
    patch.costumeAssetIds ?? [],
    Boolean(patch.replaceSelectedAssets) || stateChanged || !(binding.costumeAssetIds?.length),
  );
  if (
    nextCostumes.length > 0 &&
    JSON.stringify(nextCostumes) !== JSON.stringify(binding.costumeAssetIds ?? [])
  ) {
    binding.costumeAssetIds = nextCostumes;
    changed = true;
  }

  const nextProps = mergeUniqueAssetIds(
    binding.propAssetIds,
    patch.propAssetIds ?? [],
    Boolean(patch.replaceSelectedAssets) || stateChanged || !(binding.propAssetIds?.length),
  );
  if (
    nextProps.length > 0 &&
    JSON.stringify(nextProps) !== JSON.stringify(binding.propAssetIds ?? [])
  ) {
    binding.propAssetIds = nextProps;
    changed = true;
  }

  return changed;
}
