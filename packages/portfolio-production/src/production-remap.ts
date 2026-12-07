import { portfolioRemapIds, remapDivisionId } from './production-remap-ids';
import type { ProjectLifecycleRemap } from '@hairuibo/project-core';
import {
  assertPortfolioProductionState,
  type PortfolioProductionState,
} from '@hairuibo/portfolio-domain';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';

function malformed(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID,
    'Invalid portfolio lifecycle references.',
  );
}
function canonical(remap: ProjectLifecycleRemap, table: string, id: string): string {
  const next = remap.id(table, id);
  return typeof next === 'string' ? next : malformed();
}
/** Live business/source refs change; Core IDs and immutable binding provenance stay historical. */
export function remapPortfolioProduction(
  value: unknown,
  remap: ProjectLifecycleRemap,
): PortfolioProductionState {
  assertPortfolioProductionState(value, remap.sourceProjectId);
  const state = globalThis.structuredClone(value);
  const ids = portfolioRemapIds(remap);
  const local = (id: string): string => ids.get(id) ?? malformed();
  state.projectId = remap.targetProjectId;
  state.works = state.works.map((item) => ({
    ...item,
    projectId: remap.targetProjectId,
    id: canonical(remap, 't_story', item.id),
  }));
  state.divisions = state.divisions.map((item) => ({
    ...item,
    id: remapDivisionId(remap, item.id),
    ...(item.parentActId ? { parentActId: canonical(remap, 't_story_act', item.parentActId) } : {}),
    projectId: remap.targetProjectId,
    workId: canonical(remap, 't_story', item.workId),
  }));
  const scoped = [
    ...state.timelines,
    ...state.nodes,
    ...state.segments,
    ...state.promptBindings,
    ...state.characterBindings,
    ...state.shots,
    ...state.shotPromptBindings,
    ...state.generationSegments,
    ...state.packageBindings,
    ...state.results,
    ...(state.sceneSnapshots ?? []),
  ];
  for (const row of scoped) {
    row.projectId = remap.targetProjectId;
    row.workId = canonical(remap, 't_story', row.workId);
    row.actOrEpisodeId = remapDivisionId(remap, row.actOrEpisodeId);
  }
  for (const row of [
    ...state.timelines,
    ...state.nodes,
    ...state.segments,
    ...state.promptBindings,
    ...state.characterBindings,
    ...state.shotPromptBindings,
    ...state.packageBindings,
  ])
    row.id = local(row.id);
  for (const row of [...state.nodes, ...state.segments]) row.timelineId = local(row.timelineId);
  for (const row of state.segments) {
    if (row.linkedAssetIds)
      row.linkedAssetIds = row.linkedAssetIds.map((id) => canonical(remap, 't_asset', id));
    row.startNodeId = local(row.startNodeId);
    row.endNodeId = local(row.endNodeId);
    if (row.adoptedPromptBindingId !== undefined)
      row.adoptedPromptBindingId = local(row.adoptedPromptBindingId);
    if (row.previousSegmentIds) row.previousSegmentIds = row.previousSegmentIds.map(local);
    if (row.sourceSceneId) row.sourceSceneId = canonical(remap, 't_story_scene', row.sourceSceneId);
    if (row.sourceBeatId) row.sourceBeatId = canonical(remap, 't_story_beat', row.sourceBeatId);
  }
  for (const row of [
    ...state.promptBindings,
    ...state.characterBindings,
    ...state.shots,
    ...state.shotPromptBindings,
    ...state.generationSegments,
    ...state.packageBindings,
    ...state.results,
  ])
    row.segmentId = local(row.segmentId);
  for (const row of [
    ...state.shots,
    ...state.shotPromptBindings,
    ...state.generationSegments,
    ...state.packageBindings,
    ...state.results,
  ])
    row.shotId = local(row.shotId);
  for (const row of [
    ...state.shotPromptBindings,
    ...state.generationSegments,
    ...state.packageBindings,
  ])
    row.promptBindingId = local(row.promptBindingId);
  for (const row of [...state.generationSegments, ...state.packageBindings, ...state.results])
    row.generationSegmentId = local(row.generationSegmentId);
  for (const row of state.promptBindings) {
    row.stale = true;
    row.needsRegeneration = true;
  }
  for (const row of state.characterBindings) {
    row.characterId = canonical(remap, 't_character', row.characterId);
    if (row.stateId) row.stateId = canonical(remap, 't_character_state', row.stateId);
    row.selectedAssetIds = row.selectedAssetIds.map((id) => canonical(remap, 't_asset', id));
    if (row.workCharacterSnapshotId)
      row.workCharacterSnapshotId = canonical(
        remap,
        't_portfolio_character_snapshot',
        row.workCharacterSnapshotId,
      );
    if (row.costumeAssetIds)
      row.costumeAssetIds = row.costumeAssetIds.map((id) => canonical(remap, 't_asset', id));
    if (row.propAssetIds)
      row.propAssetIds = row.propAssetIds.map((id) => canonical(remap, 't_asset', id));
  }
  for (const row of state.shots) {
    if (row.directorRevisionId)
      row.directorRevisionId = canonical(
        remap,
        't_portfolio_director_revision',
        row.directorRevisionId,
      );
    row.linkedAssetIds = row.linkedAssetIds.map((id) => canonical(remap, 't_asset', id));
    if (row.adoptedShotPromptBindingId)
      row.adoptedShotPromptBindingId = local(row.adoptedShotPromptBindingId);
    if (row.blockingCameraSetupId)
      row.blockingCameraSetupId = canonical(
        remap,
        't_blocking_camera_setup',
        row.blockingCameraSetupId,
      );
    if (row.targetCharacterIds)
      row.targetCharacterIds = row.targetCharacterIds.map((id) =>
        canonical(remap, 't_character', id),
      );
  }
  for (const row of state.generationSegments) {
    if (row.generationPlanId)
      row.generationPlanId = canonical(remap, 't_portfolio_generation_plan', row.generationPlanId);
    row.status = 'STALE';
    row.assetIds = row.assetIds.map((id) => canonical(remap, 't_asset', id));
    if (row.adoptedPackageBindingId)
      row.adoptedPackageBindingId = local(row.adoptedPackageBindingId);
    if (row.adoptedResultId) row.adoptedResultId = local(row.adoptedResultId);
  }
  for (const row of state.packageBindings) row.status = 'STALE';
  for (const row of state.results) {
    row.resultId = local(row.resultId);
    row.executionPackageBindingId = local(row.executionPackageBindingId);
    if (row.assetId) row.assetId = canonical(remap, 't_asset', row.assetId);
    if (row.assetVersionId)
      row.assetVersionId = canonical(remap, 't_asset_version', row.assetVersionId);
  }
  for (const snap of state.sceneSnapshots ?? []) {
    snap.id = local(snap.id);
    snap.timelineId = local(snap.timelineId);
    for (const node of snap.nodes) node.id = local(node.id);
    for (const segment of snap.segments) {
      segment.id = local(segment.id);
      if (segment.adoptedPromptBindingId) segment.adoptedPromptBindingId = local(segment.adoptedPromptBindingId);
      if (segment.linkedAssetIds) segment.linkedAssetIds = segment.linkedAssetIds.map(id => canonical(remap, 't_asset', id));
    }
    for (const shot of snap.shots ?? []) {
      shot.shotId = local(shot.shotId);
      shot.segmentId = local(shot.segmentId);
      if (shot.adoptedShotPromptBindingId) shot.adoptedShotPromptBindingId = local(shot.adoptedShotPromptBindingId);
    }
  }
  assertPortfolioProductionState(state, remap.targetProjectId);
  return state;
}
