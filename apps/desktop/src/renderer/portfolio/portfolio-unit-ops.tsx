/**
 * 重命名 / 上移 / 下移 / 移除 of a 幕 / 集 from the 作品集 sidebar (right-click on a unit). The units are the work's
 * own Story acts — the same records the 写作台 outline and the 角色库 list — so every action goes through the same
 * Story channels, dialogs and cross-library impact warning, keeps the unit's id, and is announced to the other
 * modules. Nothing of the 作品集's own production content is copied or changed; removing a unit that has
 * production keeps that history as an archived unit (see `deleteActKeepingHistory`).
 */
import { useState } from 'react';
import type { StoryAct } from '@hairuibo/shared-types';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import type { ContextMenuEntry } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { emitStructureChanged } from '../shell/structure-events';
import { planUnitMove } from '../shell/unit-order';
import { actsFromResponse } from '../writing-desk/legacy-story-shapes';
import { RenameDialog } from '../writing-desk/outline/outline-dialogs';
import type { Outline } from '../writing-desk/outline/outline-model';
import { RemoveUnitDialog } from '../writing-desk/outline/RemoveUnitDialog';
import type { PortfolioStore } from './portfolio-store';
import type { PortfolioUiState } from './portfolio-ui-state';

export interface PortfolioUnit {
  readonly id: string;
  readonly title: string;
}

type UnitDialog =
  | { readonly kind: 'rename'; readonly id: string }
  | { readonly kind: 'remove'; readonly id: string };

export function usePortfolioUnitOps(input: {
  readonly state: PortfolioUiState;
  readonly store: PortfolioStore;
  readonly workId: string | null;
  readonly category: 'MOVIE' | 'SHORT_DRAMA';
  readonly unit: string;
  readonly units: readonly PortfolioUnit[];
  readonly disabled: boolean;
}): {
  readonly menuFor: (event: React.MouseEvent, unitId: string) => void;
  readonly dialogs: React.ReactElement | null;
} {
  const { state, store, workId, category, unit, units, disabled } = input;
  const feedback = useOptionalFeedback();
  const [dialog, setDialog] = useState<UnitDialog | null>(null);
  const projectId = state.project?.projectId ?? '';
  const announce = async (): Promise<void> => {
    if (workId) emitStructureChanged({ projectId, storyId: workId, source: 'portfolio' });
    await store.refreshStructure().catch(() => undefined);
  };
  const tell = (message: string): void => feedback?.toast(message);

  const move = async (unitId: string, direction: -1 | 1): Promise<void> => {
    if (!workId) return;
    try {
      const acts = actsFromResponse(
        await window.hairuiboAPI.listActs({ projectId, storyId: workId }),
      );
      const plan = planUnitMove(acts, unitId, direction);
      if (plan === null) {
        tell(direction < 0 ? `已经是第一个${unit}了。` : `已经是最后一个${unit}了。`);
        return;
      }
      for (const write of plan)
        await window.hairuiboAPI.updateAct({
          projectId,
          actId: write.id,
          sortOrder: write.sortOrder,
        });
    } catch (error) {
      tell(describeIpcError(error));
    } finally {
      await announce();
    }
  };

  const menuFor = (event: React.MouseEvent, unitId: string): void => {
    if (!feedback) return;
    event.preventDefault();
    const entries: ContextMenuEntry[] = [
      { label: `重命名${unit}`, disabled, run: () => setDialog({ kind: 'rename', id: unitId }) },
      { label: '上移', disabled, run: () => void move(unitId, -1) },
      { label: '下移', disabled, run: () => void move(unitId, 1) },
      ...(category === 'SHORT_DRAMA'
        ? [
            { separator: true } as const,
            {
              label: `移除${unit}`,
              danger: true,
              disabled,
              run: () => setDialog({ kind: 'remove', id: unitId }),
            },
          ]
        : []),
    ];
    feedback.showMenu(event.clientX, event.clientY, entries);
  };

  const target = dialog ? units.find((item) => item.id === dialog.id) : undefined;
  const outline: Outline = {
    units: units.map((item) => ({
      act: { id: item.id, title: item.title } as unknown as StoryAct,
      sequences: [],
      scenes: [],
    })),
  };
  const close = (): void => setDialog(null);
  const dialogs =
    dialog?.kind === 'rename' && target ? (
      <RenameDialog
        kind="unit"
        title={target.title}
        category={category}
        outline={outline}
        exceptActId={target.id}
        onRename={async (title) => {
          await window.hairuiboAPI.updateAct({ projectId, actId: target.id, title });
          await announce();
          tell(`已重命名为「${title}」`);
        }}
        onClose={close}
      />
    ) : category === 'SHORT_DRAMA' && dialog?.kind === 'remove' && target ? (
      <RemoveUnitDialog
        unit={unit}
        actId={target.id}
        title={target.title}
        projectId={projectId}
        onRemove={async () => {
          // the user confirmed the impact listed in the dialog (the main process enforces it)
          await window.hairuiboAPI.deleteAct({
            projectId,
            actId: target.id,
            acknowledgeImpact: true,
          });
          await announce();
          tell(`已移除${unit}，剧本文字和作品集的制作历史原样保留`);
        }}
        onClose={close}
      />
    ) : null;

  return { menuFor, dialogs };
}
