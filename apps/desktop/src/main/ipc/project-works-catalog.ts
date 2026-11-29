/**
 * Works of the other registered projects — the read-only catalog behind the 作品集.
 *
 * The workstation has no project selector, so a user's earlier works (kept in older internal projects)
 * must stay reachable through the 作品集 itself. This module only READS: every project is opened with a
 * short-lived read-only connection of its own (no migration, no session, no write, no shared handle with
 * the open project), its production state and the titles of its works are read, and the connection is
 * closed again. A project that is missing, moved, replaced or damaged is counted and skipped; nothing
 * about it is changed and one broken project never hides the works of the others.
 *
 * What leaves is `ProjectWorkEntry` (ids, kind, title). No path, project name or project type.
 */
import { DatabaseClient, DATABASE_SCOPES } from '@hairuibo/database';
import { HairuiboError } from '@hairuibo/error-codes';
import { PortfolioProductionRepository } from '@hairuibo/portfolio-production';
import { StoryService } from '@hairuibo/story-engine';
import type { ProjectWorkEntry } from '@hairuibo/ipc-contracts';

const PRODUCTION_TABLE = 't_portfolio_production';
/** Placeholder shown when the work's source story no longer exists (same wording as the live 作品集). */
const SOURCE_GAP_TITLE = '来源已删除';

/** The works of one project folder. Throws when the project data cannot be read. */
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
    // A project that never used the 作品集 simply has no works there.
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

/**
 * Reads the works of every project in `projects` (the caller passes the AVAILABLE ones and leaves out the
 * open project). A project whose works cannot be read is counted in `unreadable`.
 */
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
