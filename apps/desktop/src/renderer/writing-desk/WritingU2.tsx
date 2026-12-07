/** U2 of the Writing Desk: 新建作品 and the work list. A work is a Story of the open project. */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../shell/Icon';
import { useU2ArcActionsSlot } from '../shell/u2-arc-slot';
import { WorkCover } from '../work-intro/WorkCover';
import { useWorkPackNavigation, WorkPackRows } from '../work-intro/work-pack-navigation';
import { useWorkMenu } from '../work-menu/work-menu';
import { CreateWorkDialog } from './CreateWorkDialog';
import { useWritingDesk } from './WritingDeskProvider';
import { CATEGORY_LABELS } from './writing-tabs';
import './writing-desk.css';

export { coverClass, firstChar } from '../work-intro/WorkCover';

export function WritingU2(): React.ReactElement {
  const { projectId, works, work, readOnly, phase, message, selectWork, createWork, reload } =
    useWritingDesk();
  const [createOpen, setCreateOpen] = useState(false);
  const arcActionsSlot = useU2ArcActionsSlot();
  const packs = useWorkPackNavigation(projectId, works, (item) => item.title);
  const activePack = packs.pack
    ? {
        name: packs.pack.name,
        nextOrdinal: (packs.pack.members.at(-1)?.ordinal ?? 0) + 1,
        category: packs.pack.members.find((m) => m.item.category)?.item.category ?? undefined,
      }
    : undefined;
  const addWorkButton = (
    <button
      type="button"
      className={arcActionsSlot ? 'u2-arc-chip is-icon writing-arc-add-btn' : 'writing-add-entry-btn'}
      data-od-id="writing-create-work"
      disabled={readOnly}
      aria-label={activePack ? `向合集「${activePack.name}」添加作品` : '新建作品或 AI 创作'}
      title={
        readOnly
          ? '当前项目以只读方式打开，无法新建作品。'
          : activePack
            ? `向「${activePack.name}」添加第 ${activePack.nextOrdinal} 部`
            : '新建作品 / AI 创作'
      }
      onClick={() => setCreateOpen(true)}
    >
      <Icon name="plus" size={14} />
    </button>
  );
  // 右键 a work: the same menu and dialogs as the 角色库 and the 作品集 (打开 · 重命名 · 删除作品…)
  const workMenu = useWorkMenu({
    projectId,
    source: 'writing',
    disabled: readOnly,
    titleOf: (workId) => works.find((item) => item.storyId === workId)?.title ?? '',
    open: selectWork,
    // the list is re-read; if the open work is gone the desk falls back to the next one
    onChanged: () => reload(),
  });

  return (
    <>
      {arcActionsSlot && createPortal(addWorkButton, arcActionsSlot)}
      {!arcActionsSlot ? (
        <div className="u2-head">
          {packs.pack && (
            <button type="button" className="u2-back" aria-label="返回上一级：作品" onClick={packs.close}>
              <Icon name="chevL" size={15} />
              作品
            </button>
          )}
          <div className="u2-title">
            <span>{packs.pack?.name ?? '写作台'}</span>
            {addWorkButton}
          </div>
        </div>
      ) : (
        packs.pack && (
          <div className="u2-head writing-pack-head">
            <button type="button" className="u2-back" aria-label="返回上一级：作品" onClick={packs.close}>
              <Icon name="chevL" size={15} />
              作品
            </button>
            <span className="writing-pack-head-name">{packs.pack.name}</span>
          </div>
        )
      )}
      <div
        className={`u2-scroll writing-u2-scroll${arcActionsSlot && !packs.pack ? ' is-flush' : ''}`}
        aria-label="作品管理"
      >
        {!arcActionsSlot && !packs.pack && <div className="u2-label">作品</div>}
        {phase === 'failed' && (
          <div className="muted" role="alert" style={{ padding: '10px', fontSize: 13 }}>
            {message}
          </div>
        )}
        {phase === 'ready' && works.length === 0 && (
          <div className="muted" style={{ padding: '10px', fontSize: 13 }}>
            还没有作品。
          </div>
        )}
        <WorkPackRows rows={packs.rows} open={packs.open} renderWork={(item, label) => (
          <button
            key={item.storyId}
            type="button"
            className="nav-row work"
            aria-selected={work?.storyId === item.storyId}
            data-od-id={`work-${item.storyId}`}
            onClick={() => selectWork(item.storyId)}
            onContextMenu={(event) => workMenu.menuFor(event, item.storyId)}
          >
            <WorkCover projectId={projectId} storyId={item.storyId} title={item.title} />
            <span className="grow">{label}</span>
            {item.category ? (
              <span className="sub">{CATEGORY_LABELS[item.category]}</span>
            ) : (
              // a work without a category exists only here until the author locks it: say so
              <span
                className="sub"
                data-od-id="work-unlocked"
                title="选择作品类别后，才会出现在作品集和角色库"
              >
                未选类别
              </span>
            )}
          </button>
        )} />
      </div>
      {workMenu.dialogs}
      {createOpen && (
        <CreateWorkDialog
          key={activePack ? `pack:${activePack.name}:${activePack.nextOrdinal}` : 'root'}
          projectId={projectId}
          createWork={createWork}
          onSelectWork={selectWork}
          activePack={activePack}
          onClose={() => setCreateOpen(false)}
        />
      )}
    </>
  );
}
