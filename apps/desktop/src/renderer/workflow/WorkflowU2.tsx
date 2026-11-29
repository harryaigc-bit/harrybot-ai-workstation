/** U2 of the 工作流: AI 工作台 (AI 助手, 任务中心, Colab 算力, 助手设置) and ComfyUI 工作流管理. */
import { Icon } from '../shell/Icon';
import { VIEW_ROWS } from './workflow-view';
import type { WorkflowViewId } from './workflow-view';
import { useWorkflow } from './WorkflowProvider';

const GROUPS = [
  { id: 'workbench', title: 'AI 工作台' },
  { id: 'comfy-workflow', title: 'ComfyUI 工作流管理' },
] as const;

export function WorkflowU2(): React.ReactElement {
  const { view, setView, project, preparation, state } = useWorkflow();
  const work = preparation.work;
  const totalSegments = work ? work.scenes.reduce((n, s) => n + s.segments.length, 0) : 0;
  const unsegmentedScenes = work ? work.scenes.filter((s) => s.segments.length === 0).length : 0;
  const unreadySegments = work
    ? work.scenes.reduce(
        (n, s) =>
          n +
          s.segments.filter(
            (part) =>
              part.castReview ||
              part.materialReview ||
              part.materialGaps.length > 0 ||
              part.prompt !== 'ready' ||
              part.characters.some((c) => !c.linked || c.missingViews.length > 0),
          ).length,
        0,
      )
    : 0;
  const templateCount = state.context?.templates.length ?? 0;
  const recordCount = state.records.length;
  const hasRecordIssue = state.records.some(
    (item) => item.status === 'FAILED' || item.locationState === 'MISSING',
  );

  const badgeFor = (id: WorkflowViewId): { text: string; tone?: 'warn' | 'bad' } | null => {
    if (id === 'tasks') {
      if (unreadySegments > 0 && unsegmentedScenes > 0) {
        return { text: `${unreadySegments + unsegmentedScenes} 待处理`, tone: 'warn' };
      }
      if (unreadySegments > 0) return { text: `${unreadySegments} 待处理`, tone: 'warn' };
      if (unsegmentedScenes > 0) return { text: `${unsegmentedScenes} 场待分`, tone: 'warn' };
      if (totalSegments > 0) return { text: `${totalSegments} 段` };
    }
    if (id === 'tpl' && templateCount > 0) return { text: `${templateCount}` };
    if (id === 'rec' && recordCount > 0) {
      return { text: `${recordCount}`, ...(hasRecordIssue ? { tone: 'bad' as const } : {}) };
    }
    return null;
  };

  return (
    <>
      <div className="u2-head">
        <div className="u2-title">工作流</div>
      </div>
      <div className="u2-scroll wf-u2-scroll">
        {GROUPS.map((group) => (
          <div key={group.id} className="wf-u2-group">
            <div className="u2-sec">{group.title}</div>
            {VIEW_ROWS.filter((row) => row.group === group.id).map((row) => {
              const badge = badgeFor(row.id);
              return (
                <div
                  key={row.id}
                  className="nav-row"
                  role="button"
                  tabIndex={0}
                  data-view={row.id}
                  aria-selected={view === row.id}
                  data-od-id={row.odId}
                  onClick={() => setView(row.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setView(row.id);
                    }
                  }}
                >
                  <Icon name={row.icon} size={15} />
                  <span className="grow">{row.label}</span>
                  {badge && (
                    <span className={`wf-u2-badge${badge.tone ? ` is-${badge.tone}` : ''}`}>
                      {badge.text}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="u2-foot wf-u2-foot">
        <span className={`dot${project ? '' : ' idle'}`} aria-hidden="true" />
        <span className="wf-u2-foot-text">
          <strong>{project?.name || '未打开项目'}</strong>
        </span>
      </div>
    </>
  );
}
