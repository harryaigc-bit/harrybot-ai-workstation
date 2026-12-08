import { DatabaseClient, DATABASE_SCOPES } from '@hairuibo/database';
import { HairuiboError } from '@hairuibo/error-codes';
import { PortfolioProductionRepository } from '@hairuibo/portfolio-production';
import { StoryService } from '@hairuibo/story-engine';
import type { ProjectWorkEntry } from '@hairuibo/ipc-contracts';
const PRODUCTION_TABLE = 't_portfolio_production';
const SOURCE_GAP_TITLE = '来源已删除';
export function readProjectWorks(projectId: string, projectRoot: string): ProjectWorkEntry[] {
  const client = new DatabaseClient({
    scope: DATABASE_SCOPES.PROJECT,
    directoryPath: projectRoot,
    readonly: true,
  });
  try {
    client.connect();
    const db = client.getDb();
    const hasProduction = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
      .get(PRODUCTION_TABLE);
    if (hasProduction === undefined) return [];
    const production = new PortfolioProductionRepository(db).load(projectId);
    if (production === null) return [];
    const stories = new StoryService(db);
    return production.state.works.map((work) => {
      try {
        return {
          projectId,
          workId: work.id,
          kind: work.kind,
          title: stories.getStory(work.id, projectId).title,
          sourceGap: false,
        };
      } catch (error) {
        if (!(error instanceof HairuiboError)) throw error;
        return {
          projectId,
          workId: work.id,
          kind: work.kind,
          title: SOURCE_GAP_TITLE,
          sourceGap: true,
        };
      }
    });
  } finally {
    client.dispose();
  }
}
export interface CatalogProject {
  readonly projectId: string;
  readonly projectPath: string;
}
export interface ProjectWorksCatalog {
  readonly works: ProjectWorkEntry[];
  readonly unreadable: number;
}
export function readWorksCatalog(
  projects: readonly CatalogProject[],
  read: (projectId: string, projectRoot: string) => ProjectWorkEntry[] = readProjectWorks,
): ProjectWorksCatalog {
  const works: ProjectWorkEntry[] = [];
  let unreadable = 0;
  for (const project of projects) {
    try {
      works.push(...read(project.projectId, project.projectPath));
    } catch {
      unreadable += 1;
    }
  }
  return { works, unreadable };
}
