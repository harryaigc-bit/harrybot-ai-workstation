/**
 * The right-click of a 作品 row — ONE menu and ONE set of dialogs for the 写作台, the 角色库 and the 作品集.
 *
 * A 作品 is one container: its Story (写作台), its 作品集 entry and its bound 角色库合集. So the menu is the same
 * everywhere (打开 · 重命名 · 删除作品…) and does the same thing everywhere:
 *   - 重命名 renames the work; the bound collection and the 作品集 work follow (WorkLinkService.rename).
 *   - 删除作品… always asks for a destructive confirmation (取消 / 确认删除) that lists what goes together (写作台
 *     content, 作品集 production content, 角色库 characters, 数据库 entries) and deletes only after it — all of it in
 *     one transaction, never one side only. A work is never refused: content only makes the warning longer.
 * A module only says what "打开" means for it and what to re-read afterwards.
 */
import { useEffect, useState } from 'react';
import type { WorkDeleteAssessmentDto } from '@hairuibo/ipc-contracts';
import { ConfirmDialog, TextPromptDialog } from '../shell/DialogKit';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import type { ContextMenuEntry } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { emitStructureChanged } from '../shell/structure-events';
import type { StructureChange } from '../shell/structure-events';

const CONTENT_LABELS: Readonly<Record<string, string>> = {
  segments: '段',
  shots: '镜头',
  nodes: '节点',
  timelines: '时间线',
  results: '结果',
  promptBindings: '提示词绑定',
  characterBindings: '角色绑定',
  shotPromptBindings: '镜头提示词绑定',
  generationSegments: '生成段',
  packageBindings: '执行包',
};

const describeContent = (content: Readonly<Record<string, number>>): string =>
  Object.entries(content)
    .map(([key, count]) => `${count} 个${CONTENT_LABELS[key] ?? key}`)
    .join('、');

export const WORK_MENU_LABELS = {
  open: '打开',
  rename: '重命名',
  remove: '删除作品…',
} as const;

function DeleteWorkDialog({
  projectId,
  workId,
  title,
  onDeleted,
  onClose,
}: {
  readonly projectId: string;
  readonly workId: string;
  readonly title: string;
  readonly onDeleted: () => Promise<void>;
  readonly onClose: () => void;
}): React.ReactElement | null {
  const [check, setCheck] = useState<WorkDeleteAssessmentDto | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    window.hairuiboAPI
      .checkWorkDelete({ projectId, storyId: workId })
      .then((result) => {
        if (alive) setCheck(result);
      })
      .catch((error: unknown) => {
        if (alive) setProblem(describeIpcError(error));
      });
    return () => {
      alive = false;
    };
  }, [projectId, workId]);

  if (problem !== null)
    return (
      <ConfirmDialog
        title="无法检查这个作品"
        okLabel="知道了"
        body={problem}
        onConfirm={() => undefined}
        onClose={onClose}
      />
    );
  if (check === null) return null;

  // Nothing blocks a delete: what hangs on the work is listed here, and goes with it once the author confirms.
  const items: React.ReactElement[] = [];
  if (check.acts > 0 || check.scenes > 0)
    items.push(
      <li key="writing" data-od-id="delete-work-writing">
        写作台：{check.acts} 个幕 / 集、{check.scenes} 个场景和其中的剧本内容
      </li>,
    );
  if (Object.keys(check.content).length > 0)
    items.push(
      <li key="portfolio" data-od-id="delete-work-production">
        作品集制作内容（{describeContent(check.content)}）
      </li>,
    );
  if (check.characters > 0)
    items.push(
      <li key="characters" data-od-id="delete-work-characters">
        角色库：合集「{title}」中的 {check.characters} 个角色
      </li>,
    );
  if (check.libraryEntries > 0)
    items.push(
      <li key="library" data-od-id="delete-work-library-entries">
        数据库：作品集里属于它的 {check.libraryEntries} 个条目
      </li>,
    );

  return (
    <ConfirmDialog
      title={`确认删除作品「${title}」？`}
      okLabel="确认删除"
      danger
      body={
        <>
          作品、作品集里的同名作品和角色库里的同名合集是一体的，会<b>一起删除</b>。
          {items.length > 0 ? (
            <>
              <br />
              该作品包含以下内容，删除后将一并彻底清除且无法恢复：
              <ul style={{ margin: '8px 0 0 18px' }} data-od-id="delete-work-impact">
                {items}
              </ul>
            </>
          ) : (
            <>
              <br />
              该作品目前没有其他内容。
            </>
          )}
          <p style={{ margin: '8px 0 0' }}>
            <b>此操作无法恢复。</b>
          </p>
        </>
      }
      onConfirm={async () => {
        await window.hairuiboAPI.deleteWork({
          projectId,
          storyId: workId,
          acknowledgeImpact: true,
        });
        await onDeleted();
      }}
      onClose={onClose}
    />
  );
}

export interface WorkMenuInput {
  readonly projectId: string;
  /** Which module this is, so it does not re-read its own change. */
  readonly source: NonNullable<StructureChange['source']>;
  readonly disabled: boolean;
  readonly titleOf: (workId: string) => string;
  /** What 打开 means here (select the work / enter its 合集 / show it in the 作品集); omitted: no 打开 entry. */
  readonly open?: (workId: string) => void;
  /** After the stored change: this module re-reads and moves away from what no longer exists. */
  readonly onChanged: (change: {
    readonly kind: 'renamed' | 'deleted';
    readonly workId: string;
    readonly title: string;
  }) => Promise<void> | void;
}

export function useWorkMenu(input: WorkMenuInput): {
  /** `withOpen: false` for a row that has nothing to open (a work without a 合集 in the 角色库). */
  readonly menuFor: (event: React.MouseEvent, workId: string, withOpen?: boolean) => void;
  readonly dialogs: React.ReactElement | null;
} {
  const { projectId, source, disabled, titleOf, open, onChanged } = input;
  const feedback = useOptionalFeedback();
  const [dialog, setDialog] = useState<{
    readonly kind: 'rename' | 'delete';
    readonly workId: string;
  } | null>(null);

  const menuFor = (event: React.MouseEvent, workId: string, withOpen = true): void => {
    if (!feedback) return;
    event.preventDefault();
    const entries: ContextMenuEntry[] = [
      ...(open && withOpen ? [{ label: WORK_MENU_LABELS.open, run: () => open(workId) }] : []),
      {
        label: WORK_MENU_LABELS.rename,
        disabled,
        run: () => setDialog({ kind: 'rename', workId }),
      },
      { separator: true },
      {
        label: WORK_MENU_LABELS.remove,
        danger: true,
        disabled,
        run: () => setDialog({ kind: 'delete', workId }),
      },
    ];
    feedback.showMenu(event.clientX, event.clientY, entries);
  };

  let dialogs: React.ReactElement | null = null;
  if (dialog?.kind === 'rename') {
    const target = dialog.workId;
    dialogs = (
      <TextPromptDialog
        title="重命名作品"
        label="作品名称"
        okLabel="保存"
        initialValue={titleOf(target)}
        maxLength={200}
        validate={(value) => (value ? null : '请填写作品名称。')}
        onSubmit={async (title) => {
          await window.hairuiboAPI.renameWork({ projectId, storyId: target, title });
          emitStructureChanged({ projectId, storyId: target, scope: 'work', source });
          await onChanged({ kind: 'renamed', workId: target, title });
          feedback?.toast('已重命名作品，角色库合集和作品集里的同名作品一起更新');
        }}
        onClose={() => setDialog(null)}
      />
    );
  } else if (dialog?.kind === 'delete') {
    const target = dialog.workId;
    const title = titleOf(target);
    dialogs = (
      <DeleteWorkDialog
        projectId={projectId}
        workId={target}
        title={title}
        onDeleted={async () => {
          // the other modules re-read their lists; this one re-reads its own and moves away
          emitStructureChanged({ projectId, storyId: target, scope: 'work', source });
          await onChanged({ kind: 'deleted', workId: target, title });
          feedback?.toast(`已删除作品「${title}」及其角色库合集`);
        }}
        onClose={() => setDialog(null)}
      />
    );
  }
  return { menuFor, dialogs };
}
