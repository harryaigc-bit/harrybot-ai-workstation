import type { PortfolioRequestScope } from '@hairuibo/ipc-contracts';
import { getSharedProjectSession, getRegistryDatabase } from './project-session-access';
import { portfolioSessionGuard } from './portfolio-session-guard';
import { PortfolioMainService } from './portfolio-main-service';
import { createPromptModelProfiles } from './prompt-model-profiles';
export async function getPortfolioMainService(
  request: PortfolioRequestScope,
): Promise<PortfolioMainService> {
  const owner = getSharedProjectSession();
  const current = (): ReturnType<typeof owner.getCurrentContext> => owner.getCurrentContext();
  const guard = portfolioSessionGuard(current, request, false);
  const context = current();
  const db = owner.getDb();
  const registryDb = await getRegistryDatabase();
  guard();
  return new PortfolioMainService({
    db,
    registryDb,
    projectRoot: context?.projectRoot ?? '',
    current,
    execution: createPromptModelProfiles(registryDb, request.projectId).execution,
  });
}
