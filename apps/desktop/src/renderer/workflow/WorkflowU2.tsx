import { Icon } from '../shell/Icon';
import { useGeminiActivity } from './GeminiMcpProgress';
import { VIEW_ROWS } from './workflow-view';
import type { WorkflowViewId } from './workflow-view';
import { useWorkflow } from './WorkflowProvider';
const GROUPS = [
  { id: 'orchestrate', title: '统筹' },
  { id: 'resources', title: '资源' },
] as const;
export function WorkflowU2(): React.ReactElement {
  const { active, view, setView, preparation, state } = useWorkflow();
  const mcp = useGeminiActivity(active);
  const work = preparation.work;
  const totalSegments = work ? work.scenes.reduce((n, s) => n + s.segments.length, 0) : 0;
  const templateCount = state.context?.templates.length ?? 0;
  const recordCount = state.records.length;
  const hasRecordIssue = state.records.some(
    (item) => item.status === 'FAILED' || item.locationState === 'MISSING',
  );
  const sopStages = work?.sopEvidence?.stages;
  const sopDone = work?.sopEvidence?.completedSopStages.length ?? 0;
  const mcpTotal = mcp?.totalEntries ?? mcp?.entries.length ?? 0;
  const hasReview = Boolean(
    mcp?.entries.some((entry) => entry.status === 'review' || entry.status === 'partial'),
  );
  const badgeFor = (id: WorkflowViewId): { text: string; tone?: 'warn' | 'bad' } | null => {
    if (id === 'overview' && sopStages && sopStages.length > 0) {
      const pending = sopStages.length - sopDone;
      return pending > 0
        ? { text: `${sopDone}/${sopStages.length}`, tone: 'warn' }
        : { text: `${sopStages.length}/${sopStages.length}` };
    }
    if (id === 'mcp-log' && mcpTotal > 0) {
      return { text: `${mcpTotal}`, ...(hasReview ? { tone: 'warn' as const } : {}) };
    }
    if (id === 'production' && totalSegments > 0) {
      return { text: `${totalSegments} 段` };
    }
    if (id === 'comfy') {
      if (hasRecordIssue && recordCount > 0) return { text: `${recordCount}`, tone: 'bad' };
      if (templateCount > 0) return { text: `${templateCount}` };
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
    </>
  );
}
