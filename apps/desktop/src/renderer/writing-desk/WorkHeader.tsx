/**
 * 作品 header: name, the bindings it creates, and the 作品类别 (未选择 / 电影 / 短剧). The first
 * choice of 电影 or 短剧 is final: it creates and binds the same-named 角色库合集 and 作品集作品
 * (`setWorkCategory`), and the three names then stay in sync.
 */
import { useState } from 'react';
import type { WorkCategoryDto, WorkDto } from '@hairuibo/ipc-contracts';
import { ConfirmDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { useWritingDesk } from './WritingDeskProvider';
import { WorkCover } from '../work-intro/WorkCover';
import { CATEGORY_LABELS } from './writing-tabs';

export function WorkHeader({ work }: { readonly work: WorkDto }): React.ReactElement {
  const { projectId, readOnly, lockCategory } = useWritingDesk();
  const { toast } = useFeedback();
  const [choosing, setChoosing] = useState<WorkCategoryDto | null>(null);
  const locked = work.locked;

  const options: readonly { readonly id: WorkCategoryDto | null; readonly label: string }[] = [
    { id: null, label: '未选择' },
    { id: 'MOVIE', label: '电影' },
    { id: 'SHORT_DRAMA', label: '短剧' },
  ];

  return (
    <div className="whead" data-od-id="work-header">
      <WorkCover projectId={projectId} storyId={work.storyId} title={work.title} large />
      <div className="grow">
        <h1>{work.title}</h1>
        <div className="binds">
          {locked ? (
            <>
              <span className="tag">角色库合集 · {work.title}</span>
              <span className="tag">作品集 · {work.title}</span>
              <span>三者名称保持同步</span>
            </>
          ) : (
            <span>选择类别后，将自动创建并绑定同名的角色库合集与作品集作品</span>
          )}
        </div>
      </div>
      <div className="catbox" data-od-id="work-category">
        <span className="lbl">作品类别</span>
        <div className={`seg${locked ? ' locked' : ''}`} role="group" aria-label="作品类别">
          {options.map((option) => (
            <button
              key={option.label}
              type="button"
              data-cat={option.id ?? 'none'}
              aria-pressed={work.category === option.id}
              disabled={locked || readOnly || option.id === null}
              onClick={() => option.id && setChoosing(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
        {locked ? (
          <span className="tag">
            <Icon name="lock" size={12} />
            已锁定
          </span>
        ) : (
          <span className="muted" style={{ fontSize: 12 }}>
            首次选择后锁定
          </span>
        )}
      </div>
      {choosing && (
        <ConfirmDialog
          title={`将《${work.title}》设为「${CATEGORY_LABELS[choosing]}」？`}
          body={
            <>
              类别属于作品自身，<b>首次确认后将锁定，不能再修改</b>
              。确认后会自动创建并绑定同名的角色库合集和作品集作品，三者名称保持同步。
            </>
          }
          okLabel="确认并锁定"
          onConfirm={async () => {
            await lockCategory(work.storyId, choosing);
            toast(`已锁定为「${CATEGORY_LABELS[choosing]}」，并绑定角色库合集与作品集作品`);
          }}
          onClose={() => setChoosing(null)}
        />
      )}
    </div>
  );
}
