import { useEffect, useState } from 'react';
import { GEMINI_MCP_LOCAL_PORT, type AgentStatus } from '../../shared/agent';
import type { GeminiMcpActivity, GeminiMcpActivityEntry } from '../../shared/gemini-mcp-activity';
import { openInWritingDesk } from '../portfolio/overview/jump-to-writing';
import { Icon } from '../shell/Icon';
import { ExchangeDialog } from '../writing-desk/creative-pack/ExchangeDialog';
import { RailDot } from './RailStack';
import { useWorkflow, type McpFilter } from './WorkflowProvider';
import { GeminiCreativeRuns } from './GeminiCreativeRuns';
import { CreativeAutoDialog, creativeDriverOptions } from './CreativeAutoDialog';
import type { GeminiRunStatus } from '../../shared/gemini-creative-run';
import './task-stream.css';

const labels: Record<GeminiMcpActivityEntry['status'], string> = {
  running: '处理中',
  done: '调用完成',
  failed: '调用失败',
  review: '待审修订',
  saved: '已写入作品',
  partial: '部分已写入',
  reported: '进度上报',
};
const clock = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const PAGE_STEP = 30;
const needsReview = (entry: GeminiMcpActivityEntry): boolean =>
  entry.status === 'review' || entry.status === 'partial';

function mcpStatusTone(
  status: GeminiMcpActivityEntry['status'],
): 'running' | 'done' | 'warn' | 'failed' {
  switch (status) {
    case 'running':
      return 'running';
    case 'review':
    case 'partial':
      return 'warn';
    case 'failed':
      return 'failed';
    default:
      return 'done';
  }
}

export function useGeminiActivity(enabled = true): GeminiMcpActivity | null {
  const { project, active } = useWorkflow();
  const projectId = project?.projectId;
  const api = window.hairuiboAgent;
  const getGeminiActivity = api?.geminiActivity;
  const [snapshot, setSnapshot] = useState<{
    projectId: string;
    activity: GeminiMcpActivity | null;
  }>();
  useEffect(() => {
    if (!enabled || !active || !projectId || !getGeminiActivity) return;
    let revision = 0;
    let alive = true;
    const refresh = (): void => {
      const requested = ++revision;
      void getGeminiActivity(projectId)
        .then((next) => {
          if (alive && requested === revision) setSnapshot({ projectId, activity: next });
        })
        .catch(() => {
          if (alive && requested === revision) setSnapshot({ projectId, activity: null });
        });
    };
    const offActivity = api.onGeminiActivityChanged?.((id) => {
      if (id === projectId) refresh();
    });
    const offSettings = api.onSettingsChanged?.((change) => {
      if (Object.hasOwn(change, 'geminiMcp')) refresh();
    });
    const offCreative = api.onCreativeChanged?.((change) => {
      if (
        change.projectId === projectId &&
        ['importGeminiReply', 'removeCreativeCandidate'].includes(change.action)
      )
        refresh();
    });
    refresh();
    return () => {
      alive = false;
      offActivity?.();
      offSettings?.();
      offCreative?.();
    };
  }, [active, api, enabled, projectId]);
  return enabled && snapshot?.projectId === projectId ? (snapshot?.activity ?? null) : null;
}

type Candidate = { projectId: string; storyId: string; id: string; archived?: boolean };
function revisionFor(entry: GeminiMcpActivityEntry, projectId: string): Candidate | undefined {
  if (!entry.storyId) return undefined;
  if (entry.candidateId) return { projectId, storyId: entry.storyId, id: entry.candidateId };
  if (entry.revisionId)
    return { projectId, storyId: entry.storyId, id: entry.revisionId, archived: true };
  return undefined;
}

export function GeminiMcpProgress(): React.ReactElement | null {
  const { project, readOnly, setView, setMcpFilter } = useWorkflow();
  const activity = useGeminiActivity();
  const [candidate, setCandidate] = useState<Candidate>();
  const projectId = project?.projectId;
  if (!projectId || !activity) return null;
  const running = activity.entries.find(({ status }) => status === 'running');
  const automatic = activity.runs?.find(
    ({ autoRunning, status }) => autoRunning && status === 'active',
  );
  const reviews = activity.entries.filter(needsReview);
  const recentFailure = activity.entries.find(({ status }) => status === 'failed');
  if (activity.state === 'offline' && !automatic && !running && !reviews.length && !recentFailure)
    return null;
  const open = (filter: McpFilter): void => {
    setMcpFilter(filter);
    setView('stream');
  };
  return (
    <div className="wf-mcp-rail-summary" data-od-id="wf-rail-gemini-progress">
      {automatic ? (
        <button type="button" className="btn btn-ghost sm" onClick={() => open('changes')}>
          <span className="wf-mcp-pulse">
            <RailDot tone="warn" />
          </span>
          全自动创作中 · {automatic.stepLabel ?? automatic.title}（{automatic.completedScenes}/
          {automatic.sceneCount}）
        </button>
      ) : (
        running && (
          <button type="button" className="btn btn-ghost sm" onClick={() => open('all')}>
            <span className="wf-mcp-pulse">
              <RailDot tone="warn" />
            </span>
            处理中 · {running.title}
          </button>
        )
      )}
      {reviews.length > 0 && (
        <button
          type="button"
          className="btn btn-ghost sm"
          onClick={() => {
            const revision = reviews.map((entry) => revisionFor(entry, projectId)).find(Boolean);
            if (revision) setCandidate(revision);
            else open('changes');
          }}
        >
          <RailDot tone="warn" />有 {reviews.length} 条 Gemini 待审修订
        </button>
      )}
      {recentFailure && (
        <button type="button" className="btn btn-ghost sm" onClick={() => open('failed')}>
          <RailDot tone="bad" />
          调用失败 · {recentFailure.title}
        </button>
      )}
      {!automatic && !running && !reviews.length && !recentFailure && (
        <button type="button" className="btn btn-ghost sm" onClick={() => open('changes')}>
          Gemini MCP · {activity.state === 'linked' ? '已连接' : '等待授权'} · 查看记录 ›
        </button>
      )}
      {candidate?.projectId === projectId && (
        <ExchangeDialog
          projectId={projectId}
          mode="import"
          readOnly={readOnly}
          initialCandidate={candidate}
          onClose={() => setCandidate(undefined)}
          onSaved={() => setCandidate(undefined)}
        />
      )}
    </div>
  );
}

const filters = [
  { key: 'all', label: '全部记录' },
  { key: 'changes', label: '写入与修订' },
  { key: 'reported', label: '进度上报' },
  { key: 'failed', label: '仅失败' },
] as const;

export function GeminiMcpPanel({
  activity,
  onOpenAutoDialog,
  variant = 'page',
  externalQuery,
}: {
  activity: GeminiMcpActivity | null;
  onOpenAutoDialog?: (job?: GeminiRunStatus) => void;
  variant?: 'page' | 'embedded';
  externalQuery?: string;
}): React.ReactElement {
  const { project, preparation, readOnly, navigate, mcpFilter, setMcpFilter } = useWorkflow();
  const [candidate, setCandidate] = useState<Candidate>();
  const [problem, setProblem] = useState('');
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [autoDialog, setAutoDialog] = useState<{ projectId: string; job?: GeminiRunStatus }>();
  const [workScope, setWorkScope] = useState<'all' | 'current'>('all');
  const [query, setQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_STEP);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());
  const projectId = project?.projectId;
  const activeWorkId = preparation.work?.id;
  const api = window.hairuiboAgent;
  const control = api?.controlGeminiRun;
  const startAuto = api?.startAutoCreativeRun;
  const resumeAuto = api?.resumeAutoCreativeRun;
  const readStatus = api?.status;
  const options = creativeDriverOptions(status);

  useEffect(() => {
    if (!startAuto || !readStatus) return;
    let active = true;
    const refresh = (): void => {
      void readStatus()
        .then((next) => {
          if (active) setStatus(next);
        })
        .catch(() => undefined);
    };
    refresh();
    const off = api.onSettingsChanged?.(refresh);
    return () => {
      active = false;
      off?.();
    };
  }, [api, projectId, readStatus, startAuto]);

  const allEntries = activity?.entries ?? [];
  const effectiveQuery =
    variant === 'embedded' && externalQuery !== undefined ? externalQuery : query;
  const normalizedQuery = effectiveQuery.trim().toLowerCase();
  const scopedEntries = allEntries.filter((entry) => {
    if (workScope === 'current' && activeWorkId && entry.storyId !== activeWorkId) return false;
    if (!normalizedQuery) return true;
    const haystack = [entry.title, entry.tool ?? '', ...entry.details].join(' ').toLowerCase();
    return haystack.includes(normalizedQuery);
  });
  const filtered = {
    all: scopedEntries,
    changes: scopedEntries.filter((entry) => entry.status === 'saved' || needsReview(entry)),
    reported: scopedEntries.filter((entry) => entry.status === 'reported'),
    failed: scopedEntries.filter((entry) => entry.status === 'failed'),
  };
  const visible = filtered[mcpFilter];
  const shown = visible.slice(0, visibleLimit);
  const remaining = Math.max(0, visible.length - shown.length);
  const totalCount = activity?.totalEntries ?? allEntries.length;
  const stateLabel =
    activity?.state === 'linked'
      ? '已连接'
      : activity?.state === 'waiting-for-link'
        ? '等待授权'
        : '未启动';
  const triggerAuto = (job?: GeminiRunStatus): void => {
    if (!projectId) return;
    if (onOpenAutoDialog) onOpenAutoDialog(job);
    else setAutoDialog({ projectId, job });
  };

  function openWork(storyId: string, script: boolean): void {
    if (!projectId) return;
    setProblem('');
    void openInWritingDesk(projectId, storyId, undefined, script ? 'script' : 'story').then(
      (route) => navigate('writing', route),
      () => setProblem('暂时无法打开作品。'),
    );
  }

  const toggleExpanded = (id: string): void => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const sharedDialogs = (
    <>
      {problem && <p role="alert">{problem}</p>}
      {projectId && autoDialog?.projectId === projectId && !readOnly && (
        <CreativeAutoDialog
          options={options}
          jobTitle={autoDialog.job?.title}
          onClose={() => setAutoDialog(undefined)}
          onSave={(driver, brief) => {
            if (autoDialog.job && resumeAuto) {
              return resumeAuto(projectId, autoDialog.job.id, driver);
            }
            if (startAuto) {
              return startAuto(projectId, driver, brief);
            }
            return Promise.resolve(undefined as never);
          }}
        />
      )}
      {projectId && candidate?.projectId === projectId && (
        <ExchangeDialog
          projectId={projectId}
          mode="import"
          readOnly={readOnly}
          initialCandidate={candidate}
          onClose={() => setCandidate(undefined)}
          onSaved={() => setCandidate(undefined)}
        />
      )}
    </>
  );

  if (variant === 'embedded') {
    return (
      <div className="wf-ts-mcp-embedded" data-od-id="wf-mcp-embedded">
        {projectId && activity?.runs?.length && control ? (
          <GeminiCreativeRuns
            runs={activity.runs}
            group="current"
            disabled={readOnly}
            control={(command) => control(projectId, command)}
            onResume={resumeAuto ? (job) => resumeAuto(projectId, job.id) : undefined}
            onTakeOver={
              resumeAuto && options.some(({ ready }) => ready)
                ? (job) => triggerAuto(job)
                : undefined
            }
            onOpen={(id) => openWork(id, true)}
          />
        ) : null}

        <div className="wf-ts-subbar">
          <div className="wf-ts-subseg" role="group" aria-label="筛选 MCP 调用记录">
            {filters.map(({ key, label }) => (
              <button
                type="button"
                key={key}
                aria-pressed={mcpFilter === key}
                className="wf-ts-subseg-btn"
                onClick={() => {
                  setMcpFilter(key);
                  setVisibleLimit(PAGE_STEP);
                }}
              >
                {label} ({filtered[key].length})
              </button>
            ))}
          </div>

          {preparation.work && (
            <div className="wf-ts-subseg" role="group" aria-label="按作品范围筛选">
              <button
                type="button"
                aria-pressed={workScope === 'all'}
                className="wf-ts-subseg-btn"
                onClick={() => {
                  setWorkScope('all');
                  setVisibleLimit(PAGE_STEP);
                }}
              >
                全部作品
              </button>
              <button
                type="button"
                aria-pressed={workScope === 'current'}
                className="wf-ts-subseg-btn"
                onClick={() => {
                  setWorkScope('current');
                  setVisibleLimit(PAGE_STEP);
                }}
              >
                仅《{preparation.work.title}》
              </button>
            </div>
          )}
        </div>

        {shown.length > 0 ? (
          <>
            <div className="wf-ts-timeline" role="list" aria-label="AI 协作历史时间线">
              {shown.map((entry) => {
                const revision = projectId ? revisionFor(entry, projectId) : undefined;
                const entryStoryId = entry.storyId;
                const hasDetails = entry.details.length > 0;
                const expanded = expandedIds.has(entry.id);
                const tone = mcpStatusTone(entry.status);
                return (
                  <div key={entry.id} className="wf-ts-row-wrap" role="listitem">
                    <div
                      className={`wf-ts-row${hasDetails ? ' is-expandable' : ''}`}
                      onClick={hasDetails ? () => toggleExpanded(entry.id) : undefined}
                    >
                      <span className="wf-ts-icon" aria-hidden="true">
                        <Icon name="chat" size={14} />
                      </span>
                      <div className="wf-ts-row-body">
                        <div className="wf-ts-row-title" title={entry.title}>
                          {entry.title}
                        </div>
                        <div className="wf-ts-row-meta">
                          <span>AI 协作</span>
                          {entry.tool && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="wf-ts-row-tool">{entry.tool}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{clock.format(new Date(entry.updatedAt))}</span>
                        </div>
                      </div>
                      <div className="wf-ts-row-end">
                        {(revision || (projectId && entryStoryId)) && (
                          <div className="wf-ts-row-actions">
                            {revision && (
                              <button
                                type="button"
                                className="wf-ts-ghost-action"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setCandidate(revision);
                                }}
                              >
                                {revision.archived ? '查看修订对比' : '审核待确认稿'}
                              </button>
                            )}
                            {projectId && entryStoryId && (
                              <button
                                type="button"
                                className="wf-ts-ghost-action"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openWork(
                                    entryStoryId,
                                    entry.details.some((detail) => detail.includes('分场剧本')),
                                  );
                                }}
                              >
                                去写作台
                              </button>
                            )}
                          </div>
                        )}
                        <span className={`wf-ts-status is-${tone}`}>
                          <span className="wf-ts-status-dot" aria-hidden="true" />
                          <span>{labels[entry.status]}</span>
                        </span>
                      </div>
                    </div>

                    {hasDetails &&
                      (expanded ? (
                        <div className="wf-ts-row-details">
                          {entry.details.map((detail, index) => (
                            <span key={index} className="wf-ts-detail-chip">
                              {detail}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div className="wf-ts-row-preview">{entry.details.join(' · ')}</div>
                      ))}
                  </div>
                );
              })}
            </div>

            {remaining > 0 && (
              <div className="wf-ts-pagination">
                <button
                  type="button"
                  className="wf-ts-empty-btn"
                  onClick={() => setVisibleLimit((prev) => prev + PAGE_STEP)}
                >
                  加载更多 {Math.min(PAGE_STEP, remaining)} 条（剩余 {remaining} 条）
                </button>
                <button
                  type="button"
                  className="wf-ts-empty-btn"
                  onClick={() => setVisibleLimit(visible.length)}
                >
                  展开全部 {visible.length} 条
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="wf-ts-empty">
            <span className="wf-ts-empty-icon" aria-hidden="true">
              <Icon name="chat" size={18} />
            </span>
            <p className="wf-ts-empty-text">
              {mcpFilter === 'changes' && scopedEntries.length > 0
                ? `暂无写入与修订记录。另有 ${scopedEntries.length} 条其他调用，切换到「全部记录」可查看进度与只读调用。`
                : '暂无符合条件的 AI 协作记录'}
            </p>
          </div>
        )}

        {projectId && activity?.runs?.length && control ? (
          <GeminiCreativeRuns
            runs={activity.runs}
            group="history"
            disabled={readOnly}
            control={(command) => control(projectId, command)}
            onOpen={(id) => openWork(id, true)}
          />
        ) : null}

        {sharedDialogs}
      </div>
    );
  }

  return (
    <div className="wf-deck-subpage" data-od-id="wf-mcp-log-page">
      <header className="wf-deck-subbar">
        <div className="wf-deck-subbar-left">
          <h1>协作记录</h1>
          <span className="wf-deck-track-pill">
            <RailDot tone={activity?.state === 'linked' ? 'ok' : 'idle'} /> Gemini MCP ·{' '}
            {stateLabel}
          </span>
          <span className="wf-head-pill">
            端口 {GEMINI_MCP_LOCAL_PORT} · 留存 {totalCount} 条
          </span>
        </div>
        <div className="wf-deck-subbar-right">
          {projectId && api?.startAutoCreativeRun && (
            <button
              type="button"
              className="wf-deck-btn is-primary"
              disabled={readOnly}
              onClick={() => triggerAuto()}
            >
              + 全自动创作
            </button>
          )}
          <button
            type="button"
            className="wf-deck-btn"
            onClick={() => navigate('settings', 's-agent-mcp')}
          >
            MCP 设置
          </button>
        </div>
      </header>
      <div className="wf-deck-subview-scroll">
        <div className="wf-deck-subview-inner">
          <section className="wf-mcp-workspace" aria-label="MCP 协作">
            {projectId && activity?.runs?.length && control ? (
              <GeminiCreativeRuns
                runs={activity.runs}
                group="current"
                disabled={readOnly}
                control={(command) => control(projectId, command)}
                onResume={resumeAuto ? (job) => resumeAuto(projectId, job.id) : undefined}
                onTakeOver={
                  resumeAuto && options.some(({ ready }) => ready)
                    ? (job) => triggerAuto(job)
                    : undefined
                }
                onOpen={(id) => openWork(id, true)}
              />
            ) : null}
            <div className="wf-mcp-log">
              <header className="wf-mcp-panel-head">
                <div>
                  <h2>MCP 全量协作历史</h2>
                  <small>支持按状态、当前作品与关键词检索，最多本地持久化留存 1000 条记录</small>
                </div>
                <div role="group" aria-label="筛选 MCP 调用记录">
                  {filters.map(({ key, label }) => (
                    <button
                      type="button"
                      key={key}
                      aria-pressed={mcpFilter === key}
                      className={mcpFilter === key ? 'btn btn-primary sm' : 'btn btn-secondary sm'}
                      onClick={() => {
                        setMcpFilter(key);
                        setVisibleLimit(PAGE_STEP);
                      }}
                    >
                      {label} ({filtered[key].length})
                    </button>
                  ))}
                </div>
              </header>
              <div className="wf-mcp-toolbar">
                <input
                  type="search"
                  className="wf-mcp-search"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setVisibleLimit(PAGE_STEP);
                  }}
                  placeholder="搜索作品名、工具名、场景名或变更明细…"
                  aria-label="搜索 MCP 协作记录"
                />
                {preparation.work && (
                  <div className="wf-mcp-scope-toggle" role="group" aria-label="按作品范围筛选">
                    <button
                      type="button"
                      className={
                        workScope === 'all' ? 'btn btn-primary sm' : 'btn btn-secondary sm'
                      }
                      onClick={() => {
                        setWorkScope('all');
                        setVisibleLimit(PAGE_STEP);
                      }}
                    >
                      全部作品
                    </button>
                    <button
                      type="button"
                      className={
                        workScope === 'current' ? 'btn btn-primary sm' : 'btn btn-secondary sm'
                      }
                      onClick={() => {
                        setWorkScope('current');
                        setVisibleLimit(PAGE_STEP);
                      }}
                    >
                      仅《{preparation.work.title}》
                    </button>
                  </div>
                )}
              </div>
              {shown.length ? (
                <>
                  <table>
                    <thead>
                      <tr>
                        <th>时间</th>
                        <th>状态</th>
                        <th>动作 / 作品</th>
                        <th>变更明细</th>
                        <th>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((entry) => {
                        const revision = projectId ? revisionFor(entry, projectId) : undefined;
                        const entryStoryId = entry.storyId;
                        return (
                          <tr key={entry.id}>
                            <td>{clock.format(new Date(entry.updatedAt))}</td>
                            <td>
                              <span className="wf-mcp-status" data-status={entry.status}>
                                {labels[entry.status]}
                              </span>
                            </td>
                            <td>
                              <div>{entry.title}</div>
                              {entry.tool && (
                                <small className="wf-mcp-tool-name">{entry.tool}</small>
                              )}
                            </td>
                            <td>
                              <div className="wf-mcp-tags">
                                {entry.details.map((detail, index) => (
                                  <span key={index}>{detail}</span>
                                ))}
                              </div>
                            </td>
                            <td>
                              <div className="wf-mcp-row-actions">
                                {revision && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary sm"
                                    onClick={() => setCandidate(revision)}
                                  >
                                    {revision.archived ? '查看修订对比' : '审核待确认稿'}
                                  </button>
                                )}
                                {projectId && entryStoryId && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost sm"
                                    onClick={() =>
                                      openWork(
                                        entryStoryId,
                                        entry.details.some((detail) => detail.includes('分场剧本')),
                                      )
                                    }
                                  >
                                    去写作台
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {remaining > 0 && (
                    <div className="wf-mcp-pagination">
                      <button
                        type="button"
                        className="btn btn-secondary sm"
                        onClick={() => setVisibleLimit((prev) => prev + PAGE_STEP)}
                      >
                        加载更多 {Math.min(PAGE_STEP, remaining)} 条（剩余 {remaining} 条）
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost sm"
                        onClick={() => setVisibleLimit(visible.length)}
                      >
                        展开全部 {visible.length} 条
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <p className="wf-mcp-empty">
                  {mcpFilter === 'changes' && scopedEntries.length > 0
                    ? `暂无写入与修订记录。另有 ${scopedEntries.length} 条其他调用，切换到「全部记录」可查看进度与只读调用。`
                    : '暂无符合条件的协作记录'}
                </p>
              )}
            </div>
            {projectId && activity?.runs?.length && control ? (
              <GeminiCreativeRuns
                runs={activity.runs}
                group="history"
                disabled={readOnly}
                control={(command) => control(projectId, command)}
                onOpen={(id) => openWork(id, true)}
              />
            ) : null}
            {sharedDialogs}
          </section>
        </div>
      </div>
    </div>
  );
}
