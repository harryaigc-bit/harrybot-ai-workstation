import {
  PortfolioProductionService,
  PortfolioPromptBindingService,
} from '@hairuibo/portfolio-production';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { populatedState } from '../../prompt-workspace/tests/populated-state.mjs';
export async function seedPromptPortfolio(fixture) {
  const production = new PortfolioProductionService(fixture.db);
  let saved = production.createWork(fixture.projectId, 0, 'MOVIE', '提示词作品');
  saved = production.createDivision(
    fixture.projectId,
    saved.revision,
    saved.state.works[0].id,
    '第一幕',
  );
  saved = production.createSegment(
    fixture.projectId,
    saved.revision,
    saved.state.divisions[0].id,
    600,
  );
  saved = production.createSegment(
    fixture.projectId,
    saved.revision,
    saved.state.divisions[0].id,
    300,
  );
  const prompts = new PromptWorkspaceRepository(fixture.db);
  const canonical = await prompts.save(fixture.projectId, await populatedState(fixture.draft()), 0);
  return {
    production,
    saved,
    prompts,
    canonical,
    service: new PortfolioPromptBindingService(fixture.db),
    versions: canonical.state.history.core.versions,
  };
}
