import { vi } from 'vitest';
import { createPortfolioWorkspace } from '@hairuibo/portfolio-domain';
import { productionFixture } from '../../../../../packages/portfolio-domain/src/testing/production-fixture';
import { emptyPortfolioUi } from './portfolio-ui-state';
import type { PortfolioUiState } from './portfolio-ui-state';
import type { PortfolioStore } from './portfolio-store';
/** UI-event fixture only; real Main/native/Electron tests verify publication. */
export function portfolioUiFixture(): {
  state: PortfolioUiState;
  store: PortfolioStore;
  mutate: ReturnType<typeof vi.fn>;
  selectSegment: ReturnType<typeof vi.fn>;
  saveDraft: ReturnType<typeof vi.fn>;
} {
  const business = productionFixture(),
    segment = business.segments[0];
  if (!segment) throw new Error('Missing test segment.');
  segment.durationSeconds = 20;
  const end = business.nodes.find((node) => node.id === segment.endNodeId);
  if (end) end.timeSeconds = 20;
  const timeline = business.timelines.find((item) => item.id === segment.timelineId);
  if (timeline) timeline.totalDurationSeconds = 20;
  const state: PortfolioUiState = {
    ...emptyPortfolioUi(),
    project: {
      projectId: business.projectId,
      sessionId: 'ui-only-session',
      projectRoot: '',
      projectDbPath: '',
      openedAt: '',
      projectFormatVersion: 1,
      readOnly: false,
    },
    production: {
      id: 'ui-only',
      projectId: business.projectId,
      revision: 4,
      createdAt: '',
      updatedAt: '',
      state: business,
    },
    navigation: {
      ...createPortfolioWorkspace(business.projectId, segment.workId, segment.actOrEpisodeId),
      route: 'PRODUCTION',
      selectedSegmentId: segment.id,
    },
    segmentView: {
      prompt: { segmentId: segment.id, bindings: [] },
      characters: [],
      shots: [],
      packages: [],
      results: [],
    },
    sources: { works: [], divisions: [], characters: [], assets: [], promptHistory: null },
  };
  const mutate = vi.fn(async () => true),
    selectSegment = vi.fn(async () => {}),
    saveDraft = vi.fn(async (_draft: unknown, acknowledged?: (revision: number) => void) => {
      acknowledged?.(1);
      return true;
    });
  const store = {
    getState: () => state,
    mutate,
    selectSegment,
    saveDraft,
    navigate: vi.fn(async () => {}),
    viewport: vi.fn(),
  } as unknown as PortfolioStore;
  return { state, store, mutate, selectSegment, saveDraft };
}
