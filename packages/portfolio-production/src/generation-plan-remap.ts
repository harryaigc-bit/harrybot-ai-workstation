import type { ProjectLifecycleRemap } from '@hairuibo/project-core';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { PortfolioGenerationPlan } from './generation-plan-repository';
import { portfolioRemapIds, remapDivisionId } from './production-remap-ids';
export function remapPortfolioGenerationPlan(
  row: Readonly<Record<string, unknown>>,
  remap: ProjectLifecycleRemap,
): Record<string, unknown> {
  const invalid = (): never => {
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID,
      'Invalid generation plan remap.',
    );
  };
  const encoded = row['plan_json'];
  if (typeof encoded !== 'string') return invalid();
  const value = JSON.parse(encoded) as PortfolioGenerationPlan;
  if (value.projectId !== remap.sourceProjectId) invalid();
  const mapped = (table: string, id: string): string => {
    const next = remap.id(table, id);
    return typeof next === 'string' ? next : invalid();
  };
  const local = (id: string): string => portfolioRemapIds(remap).get(id) ?? invalid();
  value.id = mapped('t_portfolio_generation_plan', value.id);
  value.projectId = remap.targetProjectId;
  value.workId = mapped('t_story', value.workId);
  value.actOrEpisodeId = remapDivisionId(remap, value.actOrEpisodeId);
  value.segmentId = local(value.segmentId);
  value.shotId = local(value.shotId);
  value.promptBindingId = local(value.promptBindingId);
  return {
    division_id: value.actOrEpisodeId,
    segment_id: value.segmentId,
    shot_id: value.shotId,
    plan_json: JSON.stringify(value),
  };
}
