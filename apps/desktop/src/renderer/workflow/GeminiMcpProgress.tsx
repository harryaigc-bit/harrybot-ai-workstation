import { useEffect, useState } from 'react';
import { GEMINI_MCP_LOCAL_PORT, type AgentStatus } from '../../shared/agent';
import type { GeminiMcpActivity, GeminiMcpActivityEntry } from '../../shared/gemini-mcp-activity';
import { openInWritingDesk } from '../portfolio/overview/jump-to-writing';
import { ExchangeDialog } from '../writing-desk/creative-pack/ExchangeDialog';
import { RailDot } from './RailStack';
import { useWorkflow, type McpFilter } from './WorkflowProvider';
import { GeminiCreativeRuns } from './GeminiCreativeRuns';
import { CreativeAutoDialog, creativeDriverOptions } from './CreativeAutoDialog';
import type { GeminiRunStatus } from '../../shared/gemini-creative-run';

const labels: Record<GeminiMcpActivityEntry['status'], string> = {
  running: '处理中', done: '调用完成', failed: '调用失败', review: '待审修订', saved: '已写入作品',
  partial: '部分已写入', reported: '进度上报',
};
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const needsReview = (entry: GeminiMcpActivityEntry) => entry.status === 'review' || entry.status === 'partial';

export function useGeminiActivity(enabled = true): GeminiMcpActivity | null {
  const { project, active } = useWorkflow();
  const projectId = project?.projectId;
  const api = window.hairuiboAgent;
  const [snapshot, setSnapshot] = useState<{ projectId: string; activity: GeminiMcpActivity | null }>();

  useEffect(() => {
    if (!enabled || !active || !projectId || !api?.geminiActivity) return;
    let revision = 0;
    let alive = true;
    const refresh = (): void => {
      const requested = ++revision;
      void api.geminiActivity!(projectId).then((next) => {
        if (alive && requested === revision) setSnapshot({ projectId, activity: next });
      }).catch(() => {
        if (alive && requested === revision) setSnapshot({ projectId, activity: null });
      });
    };
    const offActivity = api.onGeminiActivityChanged?.((id) => { if (id === projectId) refresh(); });
    const offSettings = api.onSettingsChanged?.((change) => { if (Object.hasOwn(change, 'geminiMcp')) refresh(); });
    const offCreative = api.onCreativeChanged?.((change) => {
      if (change.projectId === projectId &&
          ['importGeminiReply', 'removeCreativeCandidate'].includes(change.action)) refresh();
    });
    refresh();
    return () => { alive = false; offActivity?.(); offSettings?.(); offCreative?.(); };
  }, [active, api, enabled, projectId]);
  return enabled && snapshot?.projectId === projectId ? snapshot?.activity ?? null : null;
}

type Candidate = { projectId: string; storyId: string; id: string; archived?: boolean };
function revisionFor(entry: GeminiMcpActivityEntry, projectId: string): Candidate | undefined {
  if (!entry.storyId) return undefined;
  if (entry.candidateId) return { projectId, storyId: entry.storyId, id: entry.candidateId };
  if (entry.revisionId) return { projectId, storyId: entry.storyId, id: entry.revisionId, archived: true };
  return undefined;
}

export function GeminiMcpProgress(): React.ReactElement | null {
  const { project, readOnly, setView, setTaskSection, setMcpFilter } = useWorkflow();
  const activity = useGeminiActivity();
  const [candidate, setCandidate] = useState<Candidate>();
  const projectId = project?.projectId;
  if (!projectId || !activity) return null;
  const running = activity.entries.find(({ status }) => status === 'running');
  const automatic = activity.runs?.find(({ autoRunning, status }) => autoRunning && status === 'active');
  const reviews = activity.entries.filter(needsReview);
  const recentFailure = activity.entries.find(({ status }) => status === 'failed');
  if (activity.state === 'offline' && !automatic && !running && !reviews.length && !recentFailure) return null;
  const open = (filter: McpFilter): void => {
    setMcpFilter(filter);
    setTaskSection('mcp');
    setView('tasks');
  };
  return (
    <div className="wf-mcp-rail-summary" data-od-id="wf-rail-gemini-progress">
      {automatic ? <button type="button" className="btn btn-ghost sm" onClick={() => open('changes')}>
        <span className="wf-mcp-pulse"><RailDot tone="warn" /></span>
        全自动创作中 · {automatic.stepLabel ?? automatic.title}（{automatic.completedScenes}/{automatic.sceneCount}）
      </button> : running && <button type="button" className="btn btn-ghost sm" onClick={() => open('all')}>
        <span className="wf-mcp-pulse"><RailDot tone="warn" /></span>处理中 · {running.title}
      </button>}
      {reviews.length > 0 && <button type="button" className="btn btn-ghost sm" onClick={() => {
        const revision = reviews.map((entry) => revisionFor(entry, projectId)).find(Boolean);
        if (revision) setCandidate(revision);
        else open('changes');
      }}><RailDot tone="warn" />有 {reviews.length} 条 Gemini 待审修订</button>}
      {recentFailure && <button type="button" className="btn btn-ghost sm" onClick={() => open('failed')}>
        <RailDot tone="bad" />调用失败 · {recentFailure.title}
      </button>}
      {!automatic && !running && !reviews.length && !recentFailure && <button type="button" className="btn btn-ghost sm"
        onClick={() => open('changes')}>Gemini MCP · {activity.state === 'linked' ? '已连接' : '等待授权'} · 查看记录 ›</button>}
      {candidate?.projectId === projectId && <ExchangeDialog projectId={projectId} mode="import" readOnly={readOnly}
        initialCandidate={candidate} onClose={() => setCandidate(undefined)} onSaved={() => setCandidate(undefined)} />}
    </div>
  );
}

const filters = [
  { key: 'all', label: '全部' },
  { key: 'changes', label: '写入与修订' },
  { key: 'failed', label: '仅失败' },
] as const;

export function GeminiMcpPanel({ activity }: { activity: GeminiMcpActivity | null }): React.ReactElement {
  const { project, readOnly, navigate, mcpFilter, setMcpFilter } = useWorkflow();
  const [candidate, setCandidate] = useState<Candidate>();
  const [problem, setProblem] = useState('');
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [autoDialog, setAutoDialog] = useState<{ projectId: string; job?: GeminiRunStatus }>();
  const projectId = project?.projectId;
  const api = window.hairuiboAgent;
  const control = api?.controlGeminiRun;
  const options = creativeDriverOptions(status);
  useEffect(() => {
    if (!api?.startAutoCreativeRun || !api.status) return;
    let active = true;
    const refresh = () => { void api.status().then((next) => { if (active) setStatus(next); }).catch(() => undefined); };
    refresh();
    const off = api.onSettingsChanged?.(refresh);
    return () => { active = false; off?.(); };
  }, [api, projectId]);
  const entries = activity?.entries ?? [];
  const filtered = {
    all: entries,
    changes: entries.filter((entry) => entry.status === 'saved' || needsReview(entry)),
    failed: entries.filter((entry) => entry.status === 'failed'),
  };
  const visible = filtered[mcpFilter];
  const stateLabel = activity?.state === 'linked' ? '已连接' :
    activity?.state === 'waiting-for-link' ? '等待授权' : '未启动';
  function openWork(storyId: string, script: boolean): void {
    if (!projectId) return;
    setProblem('');
    void openInWritingDesk(projectId, storyId, undefined, script ? 'script' : 'story')
      .then((route) => navigate('writing', route), () => setProblem('暂时无法打开作品。'));
  }
  return (
    <section className="wf-mcp-workspace" aria-label="MCP 协作">
      <header className="wf-mcp-panel-head">
        <div><RailDot tone={activity?.state === 'linked' ? 'ok' : 'idle'} />Gemini MCP · {stateLabel}
          <small>监听端口 {GEMINI_MCP_LOCAL_PORT}</small></div>
        <div className="wf-mcp-row-actions">
          {projectId && api?.startAutoCreativeRun && <button type="button" className="btn btn-primary sm" disabled={readOnly}
            onClick={() => setAutoDialog({ projectId })}>+ 新建全自动创作</button>}
          <button type="button" className="btn btn-secondary sm"
            onClick={() => navigate('settings', 's-agent-mcp')}>前往 MCP 设置</button>
        </div>
      </header>
      {projectId && activity?.runs?.length && control ? <GeminiCreativeRuns
        runs={activity.runs} group="current" disabled={readOnly} control={(command) => control(projectId, command)}
        onResume={api?.resumeAutoCreativeRun ? (job) => api.resumeAutoCreativeRun!(projectId, job.id) : undefined}
        onTakeOver={api?.resumeAutoCreativeRun && options.some(({ ready }) => ready)
          ? (job) => setAutoDialog({ projectId, job }) : undefined}
        onOpen={(id) => openWork(id, true)} /> : null}
      <div className="wf-mcp-log">
        <header className="wf-mcp-panel-head">
          <h2>调用记录</h2>
          <div role="group" aria-label="筛选 MCP 调用记录">
            {filters.map(({ key, label }) => <button type="button" key={key} aria-pressed={mcpFilter === key}
              className={mcpFilter === key ? 'btn btn-primary sm' : 'btn btn-secondary sm'}
              onClick={() => setMcpFilter(key)}>{label} ({filtered[key].length})</button>)}
          </div>
        </header>
        {visible.length ? <table>
          <thead><tr><th>时间</th><th>状态</th><th>动作 / 作品</th><th>变更明细</th><th>操作</th></tr></thead>
          <tbody>{visible.map((entry) => {
            const revision = projectId && revisionFor(entry, projectId);
            return <tr key={entry.id}>
              <td>{clock.format(new Date(entry.updatedAt))}</td>
              <td><span className="wf-mcp-status" data-status={entry.status}>{labels[entry.status]}</span></td>
              <td>{entry.title}</td>
              <td><div className="wf-mcp-tags">{entry.details.map((detail, index) => <span key={index}>{detail}</span>)}</div></td>
              <td><div className="wf-mcp-row-actions">
                {revision && <button type="button" className="btn btn-secondary sm" onClick={() => setCandidate(revision)}>
                  {revision.archived ? '查看修订对比' : '审核待确认稿'}
                </button>}
                {projectId && entry.storyId && <button type="button" className="btn btn-ghost sm"
                  onClick={() => openWork(entry.storyId!, entry.details.some((detail) => detail.includes('分场剧本')))}>去写作台</button>}
              </div></td>
            </tr>;
          })}</tbody>
        </table> : <p className="wf-mcp-empty">{mcpFilter === 'changes' && entries.length > 0
          ? `暂无写入与修订记录。另有 ${entries.length} 条其他调用，切换到「全部」可查看只读调用和进度。`
          : '暂无符合条件的调用记录'}</p>}
      </div>
      {projectId && activity?.runs?.length && control ? <GeminiCreativeRuns
        runs={activity.runs} group="history"
        disabled={readOnly} control={(command) => control(projectId, command)}
        onOpen={(id) => openWork(id, true)} /> : null}
      {problem && <p role="alert">{problem}</p>}
      {projectId && autoDialog?.projectId === projectId && !readOnly && <CreativeAutoDialog options={options}
        jobTitle={autoDialog.job?.title} onClose={() => setAutoDialog(undefined)}
        onSave={(driver, brief) => autoDialog.job
          ? api!.resumeAutoCreativeRun!(projectId, autoDialog.job.id, driver)
          : api!.startAutoCreativeRun!(projectId, driver, brief)} />}
      {projectId && candidate?.projectId === projectId && <ExchangeDialog projectId={projectId} mode="import" readOnly={readOnly}
        initialCandidate={candidate} onClose={() => setCandidate(undefined)} onSaved={() => setCandidate(undefined)} />}
    </section>
  );
}
