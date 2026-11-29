import type { ProjectLifecycleRemap } from '@hairuibo/project-core';
import { assertPortfolioWorkspace, assertPortfolioEditDraft } from '@hairuibo/portfolio-domain';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import { portfolioRemapIds, remapDivisionId } from './production-remap-ids';
import { workspaceContextKey } from './workspace-restoration';

function invalid(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID,
    'Invalid portfolio workspace lifecycle references.',
  );
}
function canonical(remap: ProjectLifecycleRemap, table: string, id: string): string {
  const next = remap.id(table, id);
  return typeof next === 'string' ? next : invalid();
}
export function remapPortfolioWorkspace(
  row: Readonly<Record<string, unknown>>,
  remap: ProjectLifecycleRemap,
): Record<string, unknown> {
  if (typeof row['workspace_json'] !== 'string') invalid();
  const state: unknown = JSON.parse(row['workspace_json']);
  assertPortfolioWorkspace(state, remap.sourceProjectId);
  const next = globalThis.structuredClone(state);
  const ids = portfolioRemapIds(remap);
  next.projectId = remap.targetProjectId;
  if (next.workId) next.workId = canonical(remap, 't_story', next.workId);
  if (next.actOrEpisodeId) next.actOrEpisodeId = remapDivisionId(remap, next.actOrEpisodeId);
  if (next.selectedSegmentId) next.selectedSegmentId = ids.get(next.selectedSegmentId) ?? null;
  if (next.selectedNodeId) next.selectedNodeId = ids.get(next.selectedNodeId) ?? null;
  return {
    context_key: workspaceContextKey(next.workId, next.actOrEpisodeId),
    workspace_json: JSON.stringify(next),
  };
}
export function remapPortfolioDraft(
  row: Readonly<Record<string, unknown>>,
  remap: ProjectLifecycleRemap,
): Record<string, unknown> {
  if (typeof row['draft_json'] !== 'string') invalid();
  const state: unknown = JSON.parse(row['draft_json']);
  assertPortfolioEditDraft(state, remap.sourceProjectId);
  const next = globalThis.structuredClone(state);
  const ids = portfolioRemapIds(remap);
  next.projectId = remap.targetProjectId;
  next.workId = canonical(remap, 't_story', next.workId);
  next.actOrEpisodeId = remapDivisionId(remap, next.actOrEpisodeId);
  next.segmentId = ids.get(next.segmentId) ?? invalid();
  if (next.nodeId) next.nodeId = ids.get(next.nodeId) ?? invalid();
  return { segment_id: next.segmentId, draft_json: JSON.stringify(next) };
}
