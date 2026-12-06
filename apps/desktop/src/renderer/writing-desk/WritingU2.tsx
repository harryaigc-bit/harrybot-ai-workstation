/** U2 of the Writing Desk: 新建作品 and the work list. A work is a Story of the open project. */
import { useState } from 'react';
import { TextPromptDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { WorkCover } from '../work-intro/WorkCover';
import { useWorkPackNavigation, WorkPackRows } from '../work-intro/work-pack-navigation';
import { useWorkMenu } from '../work-menu/work-menu';
import { AiWritingDialog } from './AiWritingDialog';
import { useWritingDesk } from './WritingDeskProvider';
import { CATEGORY_LABELS } from './writing-tabs';
import './writing-desk.css';

export { coverClass, firstChar } from '../work-intro/WorkCover';

export function WritingU2(): React.ReactElement {
  const { projectId, works, work, readOnly, phase, message, selectWork, createWork, reload } =
    useWritingDesk();
  const { toast } = useFeedback();
  const [adding, setAdding] = useState(false);
  const [aiWritingOpen, setAiWritingOpen] = useState(false);
  const packs = useWorkPackNavigation(projectId, works, (item) => item.title);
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
      <div className="u2-head">
        {packs.pack && (
          <button type="button" className="u2-back" aria-label="返回上一级：作品" onClick={packs.close}>
            <Icon name="chevL" size={15} />
            作品
          </button>
        )}
        <div className="u2-title">
          <span>{packs.pack?.name ?? '写作台'}</span>
          {!packs.pack && <button
            type="button"
            className="writing-ai-entry-btn"
            data-od-id="writing-ai-create"
            disabled={readOnly}
            title={
              readOnly
                ? '当前项目以只读方式打开，无法启动 AI 写作。'
                : 'AI 写作：确定方向后一键创建新剧本并交由 AI 补齐全部内容'
            }
            onClick={() => setAiWritingOpen(true)}
          >
            <Icon name="prompt" size={13} />
            <span>AI 写作</span>
          </button>}
        </div>
      </div>
      <div className="u2-scroll" aria-label="作品管理">
        {!packs.pack && <button
          type="button"
          className="nav-row add"
          data-od-id="add-work"
          disabled={readOnly}
          title={readOnly ? '当前项目以只读方式打开，无法新建作品。' : undefined}
          onClick={() => setAdding(true)}
        >
          <Icon name="plus" size={16} />
          <span className="grow">新建作品</span>
        </button>}
        {!packs.pack && <div className="u2-label">作品</div>}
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
      {adding && (
        <TextPromptDialog
          title="添加作品"
          label="作品名称"
          okLabel="添加"
          maxLength={200}
          validate={(value) => (value ? null : '请填写作品名称。')}
          onSubmit={async (title) => {
            await createWork(title);
            toast('已新建作品，可在上方“作品类别”中选择电影或短剧');
          }}
          onClose={() => setAdding(false)}
        />
      )}
      {aiWritingOpen && (
        <AiWritingDialog
          projectId={projectId}
          createWork={createWork}
          onClose={() => setAiWritingOpen(false)}
        />
      )}
    </>
  );
}
