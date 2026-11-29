import type { ProjectLifecycleRemap } from '@hairuibo/project-core';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { PortfolioDirectorRevision } from './director-revision-repository';
import { portfolioRemapIds, remapDivisionId } from './production-remap-ids';

export function remapPortfolioDirectorRevision(
  row: Readonly<Record<string, unknown>>,
  remap: ProjectLifecycleRemap,
): Record<string, unknown> {
  const invalid = (): never => {
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID,
      'Invalid Director revision remap.',
    );
  };
  const encoded = row['revision_json'];
  if (typeof encoded !== 'string') return invalid();
  const value = JSON.parse(encoded) as PortfolioDirectorRevision;
  if (value.projectId !== remap.sourceProjectId) invalid();
  const mapped = (table: string, id: string): string => {
    const next = remap.id(table, id);
    return typeof next === 'string' ? next : invalid();
  };
  value.id = mapped('t_portfolio_director_revision', value.id);
  value.projectId = remap.targetProjectId;
  value.workId = mapped('t_story', value.workId);
  value.actOrEpisodeId = remapDivisionId(remap, value.actOrEpisodeId);
  value.segmentId = portfolioRemapIds(remap).get(value.segmentId) ?? invalid();
  return {
    division_id: value.actOrEpisodeId,
    segment_id: value.segmentId,
    revision_json: JSON.stringify(value),
  };
}
