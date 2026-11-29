/**
 * Stand-in for the Preload surface the 作品集 store reads (project context, production LOAD,
 * workspace LOAD / SAVE, segment view, application preference). The business data is the shared
 * production fixture, so the works and divisions the page shows are the real domain shapes.
 * Test support only.
 */
import { vi } from 'vitest';
import { createPortfolioWorkspace } from '@hairuibo/portfolio-domain';
import type { PortfolioWorkspaceSaveRequest } from '@hairuibo/ipc-contracts';
import type { PersistedPortfolioWorkspace } from '@hairuibo/portfolio-production';
import { productionFixture } from '../../../../../../packages/portfolio-domain/src/testing/production-fixture';

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- test helper; the mock shape is the inferred type
export function createFakePortfolioApi(
  options: {
    readOnly?: boolean;
    route?: 'PLATFORM' | 'WORK_LIST' | 'WORK_CONTENT' | 'PRODUCTION';
  } = {},
) {
  const business = productionFixture();
  const production = {
    createdAt: '',
    projectId: business.projectId,
    revision: 4,
    id: 'production-1',
    updatedAt: '',
    state: business,
  };
  const project = {
    projectId: business.projectId,
    sessionId: 'ui-session',
    readOnly: options.readOnly === true,
    projectRoot: '',
    projectDbPath: '',
    openedAt: '',
    projectFormatVersion: 1,
  };
  const work = business.works[0];
  const division = business.divisions[0];
  const firstSegment = business.segments[0];
  if (!work || !division || !firstSegment) throw new Error('The production fixture has no work.');
  const workspace = {
    ...createPortfolioWorkspace(business.projectId, work.id, division.id),
    route: options.route ?? 'WORK_CONTENT',
    platform: work.kind,
    selectedSegmentId: firstSegment.id,
  };
  const saved: { state: typeof workspace } = { state: workspace };
  const portfolio = {
    LOAD: vi.fn(async () => ({
      production,
      sourceVersion: '1:0',
      sources: {
        works: business.works.map((item) => ({
          id: item.id,
          title: `作品 ${item.id.slice(0, 4)}`,
          sourceGap: false,
        })),
        divisions: business.divisions.map((item) => ({
          id: item.id,
          workId: item.workId,
          title: `第一幕 ${item.id.slice(0, 4)}`,
          sourceGap: false,
        })),
        assets: [],
        characters: [],
        promptHistory: null,
      },
    })),
    SOURCE_VERSION: vi.fn(async () => '1:0'),
    PREPARATION: vi.fn(async () => ({ works: [], work: null })),
    WORKSPACE_LOAD: vi.fn(async (): Promise<PersistedPortfolioWorkspace | null> => ({
      id: 'ws',
      projectId: business.projectId,
      revision: 2,
      updatedAt: '',
      state: saved.state,
    })),
    WORKSPACE_SAVE: vi.fn(async (request: PortfolioWorkspaceSaveRequest) => {
      saved.state = request.state as typeof workspace;
      return {
        id: 'ws',
        projectId: business.projectId,
        revision: request.revision + 1,
        updatedAt: '',
        state: request.state,
      };
    }),
    SEGMENT_VIEW: vi.fn(async () => ({
      prompt: { segmentId: workspace.selectedSegmentId, bindings: [] },
      characters: [],
      shots: [],
      packages: [],
      results: [],
    })),
    MUTATE: vi.fn(async () => ({ ...production, revision: 5 })),
    DRAFT_LOAD: vi.fn(async () => null),
    DRAFT_SAVE: vi.fn(),
    MEDIA: vi.fn(),
  };
  return {
    business,
    project,
    work,
    division,
    portfolio,
    api: {
      portfolio,
      getCurrentProjectContext: vi.fn(async () => project),
      listRecentProjects: vi.fn(async () => ({ projects: [] })),
      openProject: vi.fn(),
      /** The one work-creation entry (`work:create`); the 作品集 has no creation command. */
      createWork: vi.fn(
        async (request: { projectId: string; title: string; category?: string }) => ({
          storyId: 'ffffffff-1000-4000-8000-000000000000',
          projectId: request.projectId,
          title: request.title,
          category: request.category ?? null,
          locked: request.category !== undefined,
          collectionId:
            request.category !== undefined ? 'eeeeeeee-1000-4000-8000-000000000000' : null,
          inPortfolio: request.category !== undefined,
          createdAt: '',
          updatedAt: '',
        }),
      ),
      promptWorkspace: {
        MODEL_OPTIONS: vi.fn(async () => ({ targets: [], planning: [], execution: [] })),
      },
    },
  };
}
