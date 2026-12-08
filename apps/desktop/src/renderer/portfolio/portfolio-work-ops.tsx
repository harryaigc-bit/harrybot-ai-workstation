import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { useWorkMenu } from '../work-menu/work-menu';
import type { PortfolioStore } from './portfolio-store';
import type { PortfolioUiState } from './portfolio-ui-state';
export function usePortfolioWorkOps(input: {
  readonly state: PortfolioUiState;
  readonly store: PortfolioStore;
  readonly disabled: boolean;
  readonly titleOf: (workId: string) => string;
}): {
  readonly menuFor: (event: React.MouseEvent, workId: string) => void;
  readonly menuForOther: (event: React.MouseEvent) => void;
  readonly dialogs: React.ReactElement | null;
} {
  const { state, store, disabled, titleOf } = input;
  const feedback = useOptionalFeedback();
  const projectId = state.project?.projectId ?? '';
  const menu = useWorkMenu({
    projectId,
    source: 'portfolio',
    disabled,
    titleOf,
    open: (workId) =>
      void store.navigate({
        workId,
        actOrEpisodeId: null,
        selectedSegmentId: null,
        selectedNodeId: null,
        route: 'WORK_CONTENT',
      }),
    onChanged: async ({ kind, workId }) => {
      const nav = store.getState().navigation;
      await store.refreshStructure().catch(() => undefined);
      if (kind === 'deleted' && nav?.workId === workId)
        await store.navigate({
          workId: null,
          actOrEpisodeId: null,
          selectedSegmentId: null,
          selectedNodeId: null,
          route: 'WORK_LIST',
        });
    },
  });
  const menuForOther = (event: React.MouseEvent): void => {
    if (!feedback) return;
    event.preventDefault();
    feedback.showMenu(event.clientX, event.clientY, [
      {
        label: '删除作品…（先打开这个作品所在的项目）',
        disabled: true,
        run: () => undefined,
      },
    ]);
  };
  return { menuFor: menu.menuFor, menuForOther, dialogs: menu.dialogs };
}
