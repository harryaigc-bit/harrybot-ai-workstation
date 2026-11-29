/**
 * 移除幕 / 集: the existing impact warning, now with every library that hangs on the unit named — the 剧本,
 * the 角色库 appearances, the 写作台 links and the 作品集 production — read from the main process before the
 * user may confirm. Cancel is always possible; nothing is removed until the impact was read and confirmed.
 */
import type { StoryActImpact } from '@hairuibo/ipc-contracts';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '../../shell/DialogKit';
import { describeIpcError } from '../../shell/ipc-error';

export function impactLines(impact: StoryActImpact, unit: string): string[] {
  const lines: string[] = [];
  if (impact.scriptBlockCount > 0)
    lines.push(
      `剧本：${impact.scriptSceneCount} 场关联了 ${impact.scriptBlockCount} 段剧本内容。场景关联会解除，剧本里的标题和正文原样保留。`,
    );
  if (impact.castReferenceCount > 0)
    lines.push(
      `角色库：${impact.castReferenceCount} 条角色出场关联会被移除（角色本身不会被删除）。`,
    );
  if (impact.writingLinkCount > 0)
    lines.push(
      `写作台：${impact.writingLinkCount} 条笔记、事件或人物弧线与这些场景的关联会被解除。`,
    );
  const p = impact.portfolio;
  const production =
    p.timelineCount + p.segmentCount + p.bindingCount + p.shotCount + p.resultCount;
  if (production > 0)
    lines.push(
      `作品集：这个${unit}已有制作内容（${p.segmentCount} 个片段、${p.shotCount} 个镜头、${p.resultCount} 个视频结果、${p.bindingCount} 项绑定）。` +
        `这些制作内容会原样保留，不会被删除：它会作为“已归档”的制作历史留在作品集里（只读，并标明已从写作台移除）。`,
    );
  return lines;
}

export function RemoveUnitDialog({
  unit,
  actId,
  title,
  scenes,
  projectId,
  onRemove,
  onClose,
}: {
  readonly unit: string;
  readonly actId: string;
  readonly title: string;
  /** What the calling module already knows of the unit's scenes; otherwise the impact read-out is used. */
  readonly scenes?: { readonly total: number; readonly withScript?: number };
  readonly projectId: string;
  readonly onRemove: () => Promise<unknown>;
  readonly onClose: () => void;
}): React.ReactElement {
  const [impact, setImpact] = useState<StoryActImpact | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    window.hairuiboAPI
      .getActImpact({ projectId, actId })
      .then((result) => {
        if (alive) setImpact(result);
      })
      .catch((error: unknown) => {
        if (alive) setProblem(describeIpcError(error));
      });
    return () => {
      alive = false;
    };
  }, [projectId, actId]);

  const total = scenes?.total ?? impact?.sceneCount ?? 0;
  const withContent = scenes?.withScript ?? impact?.scriptSceneCount ?? 0;
  const lines = impact ? impactLines(impact, unit) : [];
  return (
    <ConfirmDialog
      title={`移除这个${unit}？`}
      body={
        <>
          「{title}」下有 {total} 个场景
          {withContent > 0 ? `，其中 ${withContent} 场关联了剧本内容` : ''}
          。它们都会从大纲中移除，包括各场的 Beat。<b>剧本里的文字不会被删除</b>
          ，已有的场景关联会解除。
          {impact === null && problem === null && (
            <p role="status" className="muted">
              正在检查其他资料库里与它相关的内容…
            </p>
          )}
          {problem !== null && (
            <p role="alert" style={{ color: 'var(--danger)' }}>
              无法检查相关内容，所以不能移除：{problem}
            </p>
          )}
          {lines.length > 0 && (
            <>
              <p>
                <b>移除会影响这些资料库：</b>
              </p>
              <ul data-od-id="unit-impact">
                {lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          )}
        </>
      }
      okLabel={`移除${unit}`}
      danger
      okDisabled={impact === null}
      requireCheck={`我了解这会移除${unit}「${title}」和它下面的 ${total} 个场景${lines.length > 0 ? '，并了解上面列出的影响' : ''}`}
      onConfirm={onRemove}
      onClose={onClose}
    />
  );
}
