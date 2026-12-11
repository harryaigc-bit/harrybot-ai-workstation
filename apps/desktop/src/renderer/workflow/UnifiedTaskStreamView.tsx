import { useEffect, useMemo, useRef, useState } from 'react';
import type { TelaJobView } from '@hairuibo/ipc-contracts';
import { GEMINI_MCP_LOCAL_PORT } from '../../shared/agent';
import type { GeminiMcpActivity, GeminiMcpActivityEntry } from '../../shared/gemini-mcp-activity';
import type { GeminiRunStatus } from '../../shared/gemini-creative-run';
import { openInWritingDesk } from '../portfolio/overview/jump-to-writing';
import { listProjectVideoTasks } from '../portfolio/portfolio-video-tasks';
import { requestPortfolioTargetHandoff } from '../prompt-workspace/prompt-handoff';
import { listProjectScriptTasks } from '../prompt-workspace/script-task-queue';
import { Icon } from '../shell/Icon';
import { readPromptActivities } from '../shell/workflow-task-events';
import { GeminiMcpPanel } from './GeminiMcpProgress';
import { useWorkflow } from './WorkflowProvider';
import './task-stream.css';

type StreamCategory = 'all' | 'video' | 'prompt' | 'mcp';
type RowKind = 'tela' | 'comfy' | 'prompt' | 'mcp';
type StatusTone = 'running' | 'queued' | 'done' | 'warn' | 'failed' | 'cancelled';
type DayBucket = '今天' | '昨天' | '更早';

export interface UnifiedTaskStreamViewProps {
  readonly activity: GeminiMcpActivity | null;
  readonly onOpenAutoDialog: (job?: GeminiRunStatus) => void;
}

interface UnifiedRow {
  readonly id: string;
  readonly kind: RowKind;
  readonly category: Exclude<StreamCategory, 'all'>;
  readonly kindLabel: string;
  readonly title: string;
  readonly metaDetail: string;
  readonly statusLabel: string;
  readonly tone: StatusTone;
  readonly progressPercent: number | null;
  readonly startedAt: number;
  readonly updatedAt: number;
  readonly cancelRequested?: boolean;
  readonly tool?: string;
  readonly details?: readonly string[];
  readonly onLocate?: () => void;
}

const KIND_ICON: Readonly<Record<RowKind, 'film' | 'video' | 'prompt' | 'chat'>> = {
  tela: 'film',
  comfy: 'video',
  prompt: 'prompt',
  mcp: 'chat',
};

const TELA_MODE_LABEL: Readonly<Record<string, string>> = {
  t2v: '文生视频',
  r2v: '参考生视频',
  fl2v: '首尾帧',
};

function normalizeTelaStatus(job: TelaJobView): { label: string; tone: StatusTone } {
  switch (job.status) {
    case 'QUEUED':
      return { label: '排队中', tone: 'queued' };
    case 'PREPARING':
      return { label: job.stageLabel || '准备中', tone: 'running' };
    case 'EXECUTING':
      return { label: job.stageLabel || '渲染中', tone: 'running' };
    case 'COLLECTING':
      return { label: job.stageLabel || '校验入库', tone: 'running' };
    case 'SUCCEEDED':
      return { label: '已完成', tone: 'done' };
    case 'FAILED':
      return { label: '失败', tone: 'failed' };
    case 'CANCELLED':
      return { label: '已取消', tone: 'cancelled' };
  }
}

function normalizeComfyStatus(status: string, stage?: string): { label: string; tone: StatusTone } {
  const key = status.toLowerCase();
  if (key === 'running') return { label: stage || '渲染中', tone: 'running' };
  if (key === 'pending' || key === 'queued') return { label: '排队中', tone: 'queued' };
  if (key === 'done' || key === 'succeeded' || key === 'completed') {
    return { label: '已完成', tone: 'done' };
  }
  if (key === 'failed' || key === 'error') return { label: '失败', tone: 'failed' };
  if (key === 'cancelled' || key === 'canceled') return { label: '已取消', tone: 'cancelled' };
  return { label: '已记录', tone: 'done' };
}

function normalizePromptStatus(status: string): { label: string; tone: StatusTone } {
  const key = status.toLowerCase();
  if (key === 'running') return { label: '进行中', tone: 'running' };
  if (key === 'pending' || key === 'queued') return { label: '排队中', tone: 'queued' };
  if (key === 'done' || key === 'succeeded' || key === 'completed') {
    return { label: '已完成', tone: 'done' };
  }
  if (key === 'failed' || key === 'error') return { label: '失败', tone: 'failed' };
  if (key === 'cancelled' || key === 'canceled') return { label: '已取消', tone: 'cancelled' };
  return { label: '已完成', tone: 'done' };
}

function normalizeMcpStatus(status: GeminiMcpActivityEntry['status']): {
  label: string;
  tone: StatusTone;
} {
  switch (status) {
    case 'running':
      return { label: '处理中', tone: 'running' };
    case 'saved':
      return { label: '已写入', tone: 'done' };
    case 'reported':
      return { label: '已上报', tone: 'done' };
    case 'review':
    case 'partial':
      return { label: '待审核', tone: 'warn' };
    case 'failed':
      return { label: '失败', tone: 'failed' };
    default:
      return { label: '已完成', tone: 'done' };
  }
}

function formatClock(ts: number, bucket: DayBucket): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (bucket === '更早') {
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${mo}/${dd} ${hh}:${mm}`;
  }
  return `${hh}:${mm}`;
}

function formatElapsed(startedAt: number, nowMs: number): string {
  if (!startedAt || startedAt > nowMs) return '';
  const totalSec = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `已运行 ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function dayBucketFor(ts: number, nowMs: number): DayBucket {
  if (!ts) return '更早';
  const now = new Date(nowMs);
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterdayStart = todayStart - 86_400_000;
  if (ts >= todayStart) return '今天';
  if (ts >= yesterdayStart) return '昨天';
  return '更早';
}

export function UnifiedTaskStreamView({
  activity,
  onOpenAutoDialog,
}: UnifiedTaskStreamViewProps): React.ReactElement {
  const { project, readOnly, navigate, preparation } = useWorkflow();
  const projectId = project?.projectId ?? '';
  const [category, setCategory] = useState<StreamCategory>('all');
  const [query, setQuery] = useState('');
  const [telaJobs, setTelaJobs] = useState<readonly TelaJobView[]>([]);
  const [telaLoaded, setTelaLoaded] = useState(() => !projectId || !window.hairuiboAPI.tela);
  const [tick, setTick] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [moreOpen, setMoreOpen] = useState(false);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());
  const moreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const api = window.hairuiboAPI.tela;
    if (!projectId || !api) {
      setTelaJobs([]);
      setTelaLoaded(true);
      return;
    }
    let alive = true;
    setTelaLoaded(false);
    const load = (): void => {
      void api
        .LIST_JOBS({ projectId })
        .then((jobs) => {
          if (alive) {
            setTelaJobs(jobs);
            setTelaLoaded(true);
          }
        })
        .catch(() => {
          if (alive) setTelaLoaded(true);
        });
    };
    load();
    const off = api.onJobsChanged(() => load());
    return () => {
      alive = false;
      off();
    };
  }, [projectId]);

  useEffect(() => {
    const onStorage = (): void => setTick((n) => n + 1);
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!moreOpen) return undefined;
    const onDown = (event: MouseEvent): void => {
      if (moreRef.current && !moreRef.current.contains(event.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  const rows = useMemo<UnifiedRow[]>(() => {
    void tick;
    if (!projectId) return [];
    const out: UnifiedRow[] = [];

    for (const job of telaJobs) {
      const { label, tone } = normalizeTelaStatus(job);
      const modeName = TELA_MODE_LABEL[job.mode] ?? job.mode.toUpperCase();
      out.push({
        id: `tela:${job.jobId}`,
        kind: 'tela',
        category: 'video',
        kindLabel: 'Tela',
        title: job.label || `${modeName}渲染`,
        metaDetail: `Tela · ${modeName} · ${job.frames} 帧`,
        statusLabel: label,
        tone,
        progressPercent: job.progressPercent,
        startedAt: Date.parse(job.createdAt) || 0,
        updatedAt: Date.parse(job.updatedAt) || 0,
        cancelRequested: job.cancelRequested,
        onLocate: () => {
          if (job.workId && job.divisionId) {
            navigate(
              'portfolio',
              requestPortfolioTargetHandoff({
                projectId,
                workId: job.workId,
                divisionId: job.divisionId,
                segmentId: job.segmentIds?.[0],
              }),
            );
          } else {
            navigate('comfyui', 'tela');
          }
        },
      });
    }

    for (const item of listProjectVideoTasks(projectId)) {
      const t = item.task;
      if (t.id.startsWith('tela:')) continue;
      const { label, tone } = normalizeComfyStatus(t.status, item.stage);
      const createdAt = Date.parse(t.createdAt) || 0;
      out.push({
        id: `comfy:${t.id}`,
        kind: 'comfy',
        category: 'video',
        kindLabel: 'ComfyUI',
        title: t.label || '视频生成任务',
        metaDetail: `ComfyUI · ${t.segmentIds.length} 镜`,
        statusLabel: label,
        tone,
        progressPercent: null,
        startedAt: createdAt,
        updatedAt: createdAt,
        onLocate: () => {
          const wId = preparation.work?.id ?? preparation.works[0]?.id;
          if (wId) {
            navigate(
              'portfolio',
              requestPortfolioTargetHandoff({
                projectId,
                workId: wId,
                divisionId: item.divisionId,
                segmentId: t.segmentIds[0],
              }),
            );
          } else {
            navigate('portfolio');
          }
        },
      });
    }

    for (const st of listProjectScriptTasks(projectId)) {
      const { label, tone } = normalizePromptStatus(st.status);
      out.push({
        id: `prompt-script:${st.id}`,
        kind: 'prompt',
        category: 'prompt',
        kindLabel: '批量出词',
        title: `${st.scriptTitle} · ${st.sceneTitle}`,
        metaDetail: '批量出词',
        statusLabel: label,
        tone,
        progressPercent: null,
        startedAt: Date.parse(st.startedAt ?? st.createdAt) || 0,
        updatedAt: Date.parse(st.finishedAt ?? st.startedAt ?? st.createdAt) || 0,
        onLocate: () => navigate('prompts'),
      });
    }

    for (const act of readPromptActivities(projectId)) {
      const { label, tone } = normalizePromptStatus(act.status);
      out.push({
        id: `prompt-act:${act.id}`,
        kind: 'prompt',
        category: 'prompt',
        kindLabel: '提示词任务',
        title: act.title,
        metaDetail: act.detail || '提示词任务',
        statusLabel: label,
        tone,
        progressPercent: null,
        startedAt: Date.parse(act.updatedAt) || 0,
        updatedAt: Date.parse(act.updatedAt) || 0,
        onLocate: () => navigate('prompts'),
      });
    }

    for (const entry of activity?.entries ?? []) {
      const { label, tone } = normalizeMcpStatus(entry.status);
      const updated = Date.parse(entry.updatedAt) || 0;
      const isScript = entry.details.some((detail) => detail.includes('分场剧本'));
      const entryStoryId = entry.storyId;
      out.push({
        id: `mcp:${entry.id}`,
        kind: 'mcp',
        category: 'mcp',
        kindLabel: 'AI 协作',
        title: entry.title,
        metaDetail: entry.tool ? 'AI 协作' : 'AI 协作记录',
        statusLabel: label,
        tone,
        progressPercent: null,
        startedAt: updated,
        updatedAt: updated,
        tool: entry.tool,
        details: entry.details,
        onLocate: entryStoryId
          ? () => {
              void openInWritingDesk(
                projectId,
                entryStoryId,
                undefined,
                isScript ? 'script' : 'story',
              ).then((route) => navigate('writing', route));
            }
          : undefined,
      });
    }

    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  }, [
    projectId,
    telaJobs,
    tick,
    activity?.entries,
    navigate,
    preparation.work?.id,
    preparation.works,
  ]);

  const hasRunningTask = useMemo(() => rows.some((row) => row.tone === 'running'), [rows]);
  useEffect(() => {
    if (!hasRunningTask) return undefined;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasRunningTask]);

  const summary = useMemo(() => {
    const todayStart = new Date(
      new Date(nowMs).getFullYear(),
      new Date(nowMs).getMonth(),
      new Date(nowMs).getDate(),
    ).getTime();
    let running = 0;
    let queued = 0;
    let todayDone = 0;
    let failed = 0;
    for (const row of rows) {
      if (row.tone === 'running') running += 1;
      else if (row.tone === 'queued') queued += 1;
      else if (row.tone === 'done' && row.updatedAt >= todayStart) todayDone += 1;
      else if (row.tone === 'failed') failed += 1;
    }
    return { running, queued, todayDone, failed };
  }, [rows, nowMs]);

  const counts = useMemo(
    () => ({
      all: rows.length,
      video: rows.filter((row) => row.category === 'video').length,
      prompt: rows.filter((row) => row.category === 'prompt').length,
      mcp: activity?.totalEntries ?? rows.filter((row) => row.category === 'mcp').length,
    }),
    [rows, activity?.totalEntries],
  );

  const normalizedQuery = query.trim().toLowerCase();
  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      if (category !== 'all' && row.category !== category) return false;
      if (!normalizedQuery) return true;
      const haystack = [
        row.title,
        row.kindLabel,
        row.metaDetail,
        row.statusLabel,
        row.tool ?? '',
        ...(row.details ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [rows, category, normalizedQuery]);

  const activeRows = useMemo(
    () => filteredRows.filter((row) => row.tone === 'running' || row.tone === 'queued'),
    [filteredRows],
  );
  const historyRows = useMemo(
    () => filteredRows.filter((row) => row.tone !== 'running' && row.tone !== 'queued'),
    [filteredRows],
  );

  const dayGroups = useMemo(() => {
    const buckets: Record<DayBucket, UnifiedRow[]> = { 今天: [], 昨天: [], 更早: [] };
    for (const row of historyRows) {
      buckets[dayBucketFor(row.updatedAt, nowMs)].push(row);
    }
    return (['今天', '昨天', '更早'] as const)
      .map((label) => ({ label, items: buckets[label] }))
      .filter((group) => group.items.length > 0);
  }, [historyRows, nowMs]);

  const toggleExpanded = (id: string): void => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const canAutoCreate = Boolean(projectId && window.hairuiboAgent?.startAutoCreativeRun);
  const mcpStateLabel =
    activity?.state === 'linked'
      ? '已连接'
      : activity?.state === 'waiting-for-link'
        ? '等待授权'
        : '未启动';
  const showSkeleton = !telaLoaded && rows.length === 0;

  return (
    <div className="wf-ts-root" data-od-id="wf-unified-stream">
      <header className="wf-ts-header">
        <div className="wf-ts-head-row">
          <div className="wf-ts-title-group">
            <h1 className="wf-ts-title">任务与协作流</h1>
            <div className="wf-ts-kpis" aria-label="任务统计摘要">
              <span className="wf-ts-kpi">
                <span className="wf-ts-kpi-dot is-running" aria-hidden="true" />
                <span className="wf-ts-kpi-num">{summary.running}</span>
                <span>进行中</span>
              </span>
              <span className="wf-ts-kpi">
                <span className="wf-ts-kpi-dot is-queued" aria-hidden="true" />
                <span className="wf-ts-kpi-num">{summary.queued}</span>
                <span>排队</span>
              </span>
              <span className="wf-ts-kpi">
                <span className="wf-ts-kpi-dot is-done" aria-hidden="true" />
                <span className="wf-ts-kpi-num">{summary.todayDone}</span>
                <span>今日完成</span>
              </span>
              <span className="wf-ts-kpi">
                <span className="wf-ts-kpi-dot is-failed" aria-hidden="true" />
                <span className="wf-ts-kpi-num">{summary.failed}</span>
                <span>失败</span>
              </span>
            </div>
          </div>

          <div className="wf-ts-head-actions" ref={moreRef}>
            {canAutoCreate && (
              <button
                type="button"
                className="wf-ts-primary-btn"
                disabled={readOnly}
                onClick={() => onOpenAutoDialog()}
              >
                <Icon name="plus" size={13} />
                <span>全自动创作</span>
              </button>
            )}
            <button
              type="button"
              className="wf-ts-more-btn"
              aria-label="协作与 MCP 选项"
              aria-expanded={moreOpen}
              aria-haspopup="menu"
              onClick={() => setMoreOpen((v) => !v)}
            >
              <Icon name="more" size={15} />
            </button>
            {moreOpen && (
              <div className="wf-ts-more-menu" role="menu" aria-label="更多选项">
                <div className="wf-ts-more-status">
                  <span
                    className={`wf-ts-kpi-dot ${
                      activity?.state === 'linked'
                        ? 'is-done'
                        : activity?.state === 'waiting-for-link'
                          ? 'is-running'
                          : 'is-queued'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    Gemini MCP · {mcpStateLabel} · 端口 {GEMINI_MCP_LOCAL_PORT}
                  </span>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  className="wf-ts-more-item"
                  onClick={() => {
                    setMoreOpen(false);
                    navigate('settings', 's-agent-mcp');
                  }}
                >
                  <span>MCP 设置</span>
                  <Icon name="external" size={12} />
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="wf-ts-controls-row">
          <div className="wf-ts-seg" role="tablist" aria-label="任务流过滤">
            {(
              [
                ['all', '全部', counts.all],
                ['video', '视频渲染', counts.video],
                ['prompt', '批量出词', counts.prompt],
                ['mcp', 'AI 协作', counts.mcp],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={category === id}
                className="wf-ts-seg-btn"
                onClick={() => setCategory(id)}
              >
                <span>{label}</span>
                <span className={`wf-ts-seg-count${count === 0 ? ' is-zero' : ''}`}>{count}</span>
              </button>
            ))}
          </div>

          <label className="wf-ts-search-wrap">
            <Icon name="search" size={13} />
            <input
              type="search"
              className="wf-ts-search-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索任务、作品或工具名…"
              aria-label="搜索任务与协作记录"
            />
            {query && (
              <button
                type="button"
                className="wf-ts-search-clear"
                aria-label="清空搜索"
                onClick={() => setQuery('')}
              >
                <Icon name="close" size={11} />
              </button>
            )}
          </label>
        </div>
      </header>

      <div className="wf-ts-scroll">
        <div className="wf-ts-inner">
          {category === 'mcp' ? (
            <GeminiMcpPanel
              activity={activity}
              onOpenAutoDialog={onOpenAutoDialog}
              variant="embedded"
              externalQuery={query}
            />
          ) : showSkeleton ? (
            <div className="wf-ts-skeleton-list" aria-busy="true" aria-label="正在加载任务列表">
              <div className="wf-ts-skeleton-row" />
              <div className="wf-ts-skeleton-row" />
              <div className="wf-ts-skeleton-row" />
            </div>
          ) : (
            <>
              {activeRows.length > 0 && (
                <section className="wf-ts-active-section" aria-label="进行中任务">
                  <div className="wf-ts-sec-label">进行中 · {activeRows.length}</div>
                  <div className="wf-ts-active-list">
                    {activeRows.map((item) => {
                      const pct =
                        typeof item.progressPercent === 'number'
                          ? Math.min(100, Math.max(0, Math.round(item.progressPercent)))
                          : null;
                      const elapsed =
                        item.tone === 'running' ? formatElapsed(item.startedAt, nowMs) : '';
                      return (
                        <div key={item.id} className="wf-ts-run-card">
                          <div className="wf-ts-run-main">
                            <div className="wf-ts-run-left">
                              <span className="wf-ts-icon" aria-hidden="true">
                                <Icon name={KIND_ICON[item.kind]} size={14} />
                              </span>
                              <span className="wf-ts-row-title" title={item.title}>
                                {item.title}
                              </span>
                            </div>
                            <div className="wf-ts-run-right">
                              {item.cancelRequested && (
                                <span className="wf-ts-guard">采样保护中</span>
                              )}
                              <span className={`wf-ts-status is-${item.tone}`}>
                                <span className="wf-ts-status-dot" aria-hidden="true" />
                                <span>{item.statusLabel}</span>
                              </span>
                              {pct !== null && <span className="wf-ts-pct">{pct}%</span>}
                              {item.onLocate && (
                                <button
                                  type="button"
                                  className="wf-ts-locate-btn"
                                  aria-label="定位到对应位置"
                                  title="定位到镜头 / 场次"
                                  onClick={item.onLocate}
                                >
                                  <Icon name="external" size={14} />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="wf-ts-run-sub">
                            <span>{item.metaDetail}</span>
                            {elapsed && <span>{elapsed}</span>}
                          </div>
                          <div className="wf-ts-progress-track" aria-hidden="true">
                            <div
                              className={`wf-ts-progress-fill${pct === null ? ' is-indeterminate' : ''}`}
                              style={pct !== null ? { width: `${pct}%` } : undefined}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {dayGroups.map((group) => (
                <section key={group.label} className="wf-ts-day-group" aria-label={group.label}>
                  <div className="wf-ts-sec-label">{group.label}</div>
                  <div className="wf-ts-timeline" role="list">
                    {group.items.map((item) => {
                      const hasDetails = Boolean(item.details && item.details.length > 0);
                      const expanded = expandedIds.has(item.id);
                      return (
                        <div key={item.id} className="wf-ts-row-wrap" role="listitem">
                          <div
                            className={`wf-ts-row${hasDetails ? ' is-expandable' : ''}`}
                            onClick={hasDetails ? () => toggleExpanded(item.id) : undefined}
                          >
                            <span className="wf-ts-icon" aria-hidden="true">
                              <Icon name={KIND_ICON[item.kind]} size={14} />
                            </span>
                            <div className="wf-ts-row-body">
                              <div className="wf-ts-row-title" title={item.title}>
                                {item.title}
                              </div>
                              <div className="wf-ts-row-meta">
                                <span className="wf-ts-row-summary">{item.metaDetail}</span>
                                {item.tool && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="wf-ts-row-tool">{item.tool}</span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span>{formatClock(item.updatedAt, group.label)}</span>
                              </div>
                            </div>
                            <div className="wf-ts-row-end">
                              <span className={`wf-ts-status is-${item.tone}`}>
                                <span className="wf-ts-status-dot" aria-hidden="true" />
                                <span>{item.statusLabel}</span>
                              </span>
                              {item.onLocate && (
                                <button
                                  type="button"
                                  className="wf-ts-locate-btn"
                                  aria-label="定位到对应位置"
                                  title="定位到镜头 / 场次"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    item.onLocate?.();
                                  }}
                                >
                                  <Icon name="external" size={14} />
                                </button>
                              )}
                            </div>
                          </div>
                          {hasDetails && expanded && item.details && (
                            <div className="wf-ts-row-details">
                              {item.details.map((detail, index) => (
                                <span key={index} className="wf-ts-detail-chip">
                                  {detail}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}

              {activeRows.length === 0 && dayGroups.length === 0 && (
                <div className="wf-ts-empty">
                  <span className="wf-ts-empty-icon" aria-hidden="true">
                    <Icon name="workflow" size={18} />
                  </span>
                  <p className="wf-ts-empty-text">
                    {normalizedQuery
                      ? '没有找到匹配的任务或协作记录'
                      : category === 'video'
                        ? '暂无视频渲染任务 · 可前往作品集拍片台生成镜头'
                        : category === 'prompt'
                          ? '暂无批量出词记录 · 可前往提示词工作台发起生成'
                          : '暂无任务与协作记录 · 可前往作品集拍片台生成第一个镜头'}
                  </p>
                  {normalizedQuery ? (
                    <button type="button" className="wf-ts-empty-btn" onClick={() => setQuery('')}>
                      清空搜索条件
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="wf-ts-empty-btn"
                      onClick={() => navigate(category === 'prompt' ? 'prompts' : 'portfolio')}
                    >
                      {category === 'prompt' ? '前往提示词工作台' : '前往作品集拍片台'}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
