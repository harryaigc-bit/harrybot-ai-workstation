import type { DatabaseClient } from '@hairuibo/database';
import type { PromptWorkspaceDependencies } from './prompt-workspace-dependencies';
export interface PortfolioCommandEnvironment {
  db: ReturnType<DatabaseClient['getDb']>;
  registryDb: ReturnType<DatabaseClient['getDb']>;
  projectRoot: string;
  guard: () => void;
  execution: PromptWorkspaceDependencies['execution'];
}
