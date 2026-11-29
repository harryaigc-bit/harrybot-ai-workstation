import type { DatabaseClient } from '@hairuibo/database';
import type { PromptWorkspaceState } from '@hairuibo/prompt-domain';
import type { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import type {
  PersistedPortfolioProduction,
  PortfolioGenerationTarget,
} from '@hairuibo/portfolio-production';
export function seedGenerationPortfolio(fixture: {
  projectId: string;
  db: ReturnType<DatabaseClient['getDb']>;
  draft(): PromptWorkspaceState;
}): Promise<{
  saved: PersistedPortfolioProduction;
  prompts: PromptWorkspaceRepository;
  target: PortfolioGenerationTarget;
  segmentId: string;
}>;
