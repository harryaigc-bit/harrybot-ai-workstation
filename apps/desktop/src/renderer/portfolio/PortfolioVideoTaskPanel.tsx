import { useMemo, useState } from 'react';
import type { PortfolioSegment } from '@hairuibo/portfolio-domain';
import { Icon } from '../shell/Icon';
import type { PortfolioUiState } from './portfolio-ui-state';
import {
  resolveSegmentBackendResult,
  type PortfolioVideoClipEntry,
  type PortfolioVideoClipScope,
} from './portfolio-video-clips';
import type {
  PortfolioVideoTask,
  PortfolioVideoTaskScope,
  PortfolioVideoTaskStatus,
} from './portfolio-video-tasks';

export type VideoQueueTab = 'pending' | 'done';

export interface DoneVideoEntry {
  readonly id: string;
  readonly label: string;
  readonly statusLabel: string;
  readonly scope: PortfolioVideoClipScope;
  readonly segmentIds: readonly string[];
  readonly metaText: string;
  readonly takeId?: string;
  readonly removableClipId?: string;
  readonly taskId?: string;
}

export interface PortfolioVideoTaskPanelProps {
  readonly state: PortfolioUiState;
  readonly segments: readonly PortfolioSegment[];
  readonly tasks: readonly PortfolioVideoTask[];
  readonly clips: readonly PortfolioVideoClipEntry[];
  readonly activeTab: VideoQueueTab;
  readonly disabled: boolean;
  readonly comfyConnected?: boolean;
  readonly comfyEndpointDisplay?: string | null;
  readonly activeJobStage?: string | null;
  readonly onTabChange: (tab: VideoQueueTab) => void;
  readonly onOpenCustomTask: () => void;
  readonly onRunTask?: (taskId: string) => void;
  readonly onRunAllPending?: () => void;
  readonly onCancelTask?: (taskId: string) => void;
  readonly onLocateScope: (
    scope: PortfolioVideoClipScope,
    segmentIds: readonly string[],
    takeId?: string,
  ) => void;
  readonly onMoveTask: (taskId: string, direction: 'up' | 'down') => void;
  readonly onRemoveTask: (taskId: string) => void;
  readonly onClearPending: () => void;
  readonly onClearDoneTasks: () => void;
  readonly onRemoveClip: (clipId: string) => void;
}

function clockText(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' });
}

function taskStatusMeta(status: PortfolioVideoTaskStatus): {
  readonly cls: string;
  readonly label: string;
} {
  switch (status) {
    case 'running':
      return { cls: 'run', label: '生成中' };
    case 'done':
      return { cls: 'done', label: '已完成' };
    case 'failed':
      return { cls: 'fail', label: '失败' };
    case 'cancelled':
      return { cls: 'cxl', label: '已取消' };
    default:
      return { cls: '', label: '待配置执行' };
  }
}

function scopeBadgeLabel(scope: PortfolioVideoTaskScope, segmentCount: number): string {
  if (scope === 'SCENE') return `整场 ${segmentCount} 段`;
  if (scope === 'RANGE') return `合并 ${segmentCount} 段`;
  if (scope === 'SETUP') return '单机位';
  return '单段';
}

function clipSourceLabel(source: PortfolioVideoClipEntry['source']): string {
  if (source === 'IMPORTED') return '已导入';
  if (source === 'COMPOSED') return '已合成';
  return '已生成';
}

function formatScopeSegmentRange(
  segmentIds: readonly string[],
  orderById: ReadonlyMap<string, number>,
  scope: PortfolioVideoClipScope,
): string {
  if (scope === 'SCENE') return '整场成片';
  const orders = segmentIds
    .map((id) => orderById.get(id))
    .filter((ord): ord is number => typeof ord === 'number')
    .sort((a, b) => a - b);
  if (orders.length === 0) return '视频片段';
  if (orders.length === 1) return `第${orders[0]! + 1}段`;
  return `第${orders[0]! + 1}–${orders.at(-1)! + 1}段`;
}

/**
 * ComfyUI floating-ball panel styled task queue (`待生成 / 已生成`) embedded inside the portfolio
 * video studio so users can organize single-segment, multi-segment merge, and full-scene jobs.
 */
export function PortfolioVideoTaskPanel({
  state,
  segments,
  tasks,
  clips,
  activeTab,
  disabled,
  comfyConnected = false,
  comfyEndpointDisplay = null,
  activeJobStage = null,
  onTabChange,
  onOpenCustomTask,
  onRunTask,
  onRunAllPending,
  onCancelTask,
  onLocateScope,
  onMoveTask,
  onRemoveTask,
  onClearPending,
  onClearDoneTasks,
  onRemoveClip,
}: PortfolioVideoTaskPanelProps): React.ReactElement {
  const [endpointBanner, setEndpointBanner] = useState<string | null>(null);

  const orderById = useMemo(() => new Map(segments.map((seg) => [seg.id, seg.order])), [segments]);

  const pendingGroup = useMemo(() => {
    const running = tasks.filter((item) => item.status === 'running');
    const pending = tasks.filter((item) => item.status === 'pending');
    const stopped = tasks.filter((item) => item.status === 'failed' || item.status === 'cancelled');
    return [...running, ...pending, ...stopped];
  }, [tasks]);

  const pendingIds = useMemo(
    () => tasks.filter((item) => item.status === 'pending').map((item) => item.id),
    [tasks],
  );
  const firstPendingId = pendingIds[0] ?? null;
  const lastPendingId = pendingIds.at(-1) ?? null;

  const doneGroup = useMemo<DoneVideoEntry[]>(() => {
    const entries: DoneVideoEntry[] = [];
    const linkedClipIds = new Set<string>();

    for (const clip of clips) {
      linkedClipIds.add(clip.id);
      const rangeText = formatScopeSegmentRange(clip.segmentIds, orderById, clip.scope);
      entries.push({
        id: `clip:${clip.id}`,
        label: clip.label,
        statusLabel: clipSourceLabel(clip.source),
        scope: clip.scope,
        segmentIds: clip.segmentIds,
        metaText: `${rangeText} · ${clockText(clip.createdAt)}`.replace(/ · $/, ''),
        takeId: clip.id,
        removableClipId: clip.id,
      });
    }

    for (const seg of segments) {
      const res = resolveSegmentBackendResult(state, seg.id);
      if (!res || res.status !== 'SUCCEEDED' || res.sourceGap || !res.binding.assetId) continue;
      entries.push({
        id: `res:${res.binding.resultId}`,
        label: `第${seg.order + 1}段 · ${res.adopted ? '当前采用结果' : '生成结果'}`,
        statusLabel: '已生成',
        scope: 'SEGMENT',
        segmentIds: [seg.id],
        metaText: `单段 · ${seg.durationSeconds}s`,
        takeId: res.binding.resultId,
      });
    }

    for (const task of tasks) {
      if (task.status !== 'done') continue;
      if (task.resultClipId && linkedClipIds.has(task.resultClipId)) continue;
      entries.push({
        id: `task:${task.id}`,
        label: task.label,
        statusLabel: '已完成',
        scope: task.scope === 'SETUP' ? 'SEGMENT' : task.scope,
        segmentIds: task.segmentIds,
        metaText: `${scopeBadgeLabel(task.scope, task.totalSegmentCount)} · ${task.durationSeconds}s`,
        taskId: task.id,
      });
    }

    return entries;
  }, [clips, orderById, segments, state, tasks]);

  const hasClearablePending = pendingGroup.some((item) => item.status !== 'running');
  const hasDoneTaskRecords = tasks.some((item) => item.status === 'done');

  const showPendingEndpointHint = (): void => {
    setEndpointBanner(
      '视频生成入口尚未配置：任务已安全保存在「待生成」列表，稍后配置生成服务入口后即可按队列顺序提交执行。',
    );
  };

  const handleRunAllClick = (): void => {
    if (comfyConnected && onRunAllPending) {
      setEndpointBanner(null);
      onRunAllPending();
      return;
    }
    showPendingEndpointHint();
  };

  const handleRunTaskClick = (taskId: string): void => {
    if (comfyConnected && onRunTask) {
      setEndpointBanner(null);
      onRunTask(taskId);
      return;
    }
    showPendingEndpointHint();
  };

  return (
    <section
      className="pf-vt-panel"
      data-od-id="pf-video-task-panel"
      aria-label="视频生成与成品任务"
    >
      <div className={`pf-vt-rt ${comfyConnected ? 'on' : ''}`} data-od-id="pf-video-runtime-bar">
        <i aria-hidden="true" />
        <span className="pf-vt-rt-grow">
          {comfyConnected
            ? `已连接云端 ComfyUI${comfyEndpointDisplay ? `（${comfyEndpointDisplay}）` : ''} · ${activeJobStage || '点击开始即可直接生成视频'}`
            : '视频生成入口待配置 · 可先编排任务或导入本地成片'}
        </span>
        <button
          type="button"
          className="pf-vt-mini"
          data-od-id="pf-video-custom-task-btn"
          disabled={disabled || segments.length === 0}
          onClick={onOpenCustomTask}
        >
          <Icon name="list" size={12} />
          定制任务
        </button>
      </div>

      {endpointBanner && (
        <div className="pf-vt-banner" role="status" data-od-id="pf-video-endpoint-banner">
          <Icon name="info" size={14} />
          <span className="pf-vt-banner-grow">{endpointBanner}</span>
          <button
            type="button"
            className="pf-vt-xbtn"
            aria-label="关闭入口提示"
            onClick={() => setEndpointBanner(null)}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      )}

      <div className="pf-vt-stabs-row">
        <div className="pf-vt-stabs" role="tablist" aria-label="视频任务状态">
          <button
            type="button"
            className="pf-vt-stab"
            role="tab"
            data-od-id="pf-video-tab-pending"
            aria-selected={activeTab === 'pending'}
            onClick={() => onTabChange('pending')}
          >
            待生成 · {pendingGroup.length}
          </button>
          <button
            type="button"
            className="pf-vt-stab"
            role="tab"
            data-od-id="pf-video-tab-done"
            aria-selected={activeTab === 'done'}
            onClick={() => onTabChange('done')}
          >
            已生成 · {doneGroup.length}
          </button>
        </div>

        <div className="pf-vt-stab-actions">
          {activeTab === 'pending' && pendingGroup.length > 0 && (
            <>
              <button
                type="button"
                className="pf-vt-mini"
                data-od-id="pf-video-queue-start"
                disabled={disabled}
                onClick={handleRunAllClick}
              >
                全部开始
              </button>
              {hasClearablePending && (
                <button
                  type="button"
                  className="pf-vt-mini"
                  data-od-id="pf-video-queue-clear-pending"
                  disabled={disabled}
                  onClick={onClearPending}
                >
                  清空
                </button>
              )}
            </>
          )}
          {activeTab === 'done' && hasDoneTaskRecords && (
            <button
              type="button"
              className="pf-vt-mini"
              data-od-id="pf-video-queue-clear-done"
              disabled={disabled}
              onClick={onClearDoneTasks}
            >
              清空任务记录
            </button>
          )}
        </div>
      </div>

      {activeTab === 'pending' ? (
        pendingGroup.length === 0 ? (
          <div className="pf-vt-empty" data-od-id="pf-video-pending-empty">
            <b>暂无待生成视频</b>
            <span>点击「生成视频」选择单段、多段合并或整场，或点击「定制任务」批量加入。</span>
          </div>
        ) : (
          <ul className="pf-vt-list" data-od-id="pf-video-pending-list" aria-label="待生成视频列表">
            {pendingGroup.map((task) => {
              const st = taskStatusMeta(task.status);
              const isRunning = task.status === 'running';
              const isPending = task.status === 'pending';
              const frameLabel =
                task.hasStartFrame && task.hasEndFrame
                  ? '首尾帧齐'
                  : task.hasStartFrame || task.hasEndFrame
                    ? '含首/尾帧'
                    : '未设首尾帧';
              const time = clockText(task.createdAt);
              return (
                <li key={task.id} className="pf-vt-tk" data-od-id={`pf-vtask-${task.id}`}>
                  <div className="pf-vt-tk-top">
                    <span className="pf-vt-tk-n">{task.label}</span>
                    <span className={`pf-vt-st ${st.cls}`}>
                      <i aria-hidden="true" />
                      {st.label}
                    </span>
                  </div>
                  {task.note && <p className="pf-vt-hint">{task.note}</p>}
                  {task.errorMessage && <p className="pf-vt-warn">{task.errorMessage}</p>}
                  <p className="pf-vt-meta">
                    {scopeBadgeLabel(task.scope, task.totalSegmentCount)} · {task.durationSeconds}s
                    · 提示词 {task.promptReadyCount}/{task.totalSegmentCount} · {frameLabel}
                    {time ? ` · ${time}` : ''}
                  </p>
                  <div className="pf-vt-tk-acts">
                    <button
                      type="button"
                      className="pf-vt-lk"
                      onClick={() =>
                        onLocateScope(
                          task.scope === 'SETUP' ? 'SEGMENT' : task.scope,
                          task.segmentIds,
                        )
                      }
                    >
                      定位段次
                    </button>
                    <span className="pf-vt-gap" />
                    {isPending && (
                      <>
                        <button
                          type="button"
                          className="pf-vt-mini"
                          aria-label={`上移 ${task.label}`}
                          disabled={disabled || task.id === firstPendingId}
                          onClick={() => onMoveTask(task.id, 'up')}
                        >
                          上移
                        </button>
                        <button
                          type="button"
                          className="pf-vt-mini"
                          aria-label={`下移 ${task.label}`}
                          disabled={disabled || task.id === lastPendingId}
                          onClick={() => onMoveTask(task.id, 'down')}
                        >
                          下移
                        </button>
                        <button
                          type="button"
                          className="pf-vt-mini"
                          disabled={disabled}
                          onClick={() => handleRunTaskClick(task.id)}
                        >
                          开始
                        </button>
                      </>
                    )}
                    {isRunning && comfyConnected && onCancelTask && (
                      <button
                        type="button"
                        className="pf-vt-mini dg"
                        disabled={disabled}
                        onClick={() => onCancelTask(task.id)}
                      >
                        取消
                      </button>
                    )}
                    {!isPending && !isRunning && comfyConnected && onRunTask && (
                      <button
                        type="button"
                        className="pf-vt-mini"
                        disabled={disabled}
                        onClick={() => handleRunTaskClick(task.id)}
                      >
                        重试
                      </button>
                    )}
                    {!isRunning && (
                      <button
                        type="button"
                        className="pf-vt-mini dg"
                        data-od-id={`pf-vtask-remove-${task.id}`}
                        disabled={disabled}
                        onClick={() => onRemoveTask(task.id)}
                      >
                        移除
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : doneGroup.length === 0 ? (
        <div className="pf-vt-empty" data-od-id="pf-video-done-empty">
          <b>暂无已生成视频</b>
          <span>生成的成片或通过「导入视频」关联的片段会展示在这里，点击即可在上方播放。</span>
        </div>
      ) : (
        <ul className="pf-vt-list" data-od-id="pf-video-done-list" aria-label="已生成视频列表">
          {doneGroup.map((entry) => (
            <li key={entry.id} className="pf-vt-tk" data-od-id={`pf-vdone-${entry.id}`}>
              <div className="pf-vt-tk-top">
                <span className="pf-vt-tk-n">{entry.label}</span>
                <span className="pf-vt-st done">
                  <i aria-hidden="true" />
                  {entry.statusLabel}
                </span>
              </div>
              <p className="pf-vt-meta">{entry.metaText}</p>
              <div className="pf-vt-tk-acts">
                <button
                  type="button"
                  className="pf-vt-lk"
                  onClick={() => onLocateScope(entry.scope, entry.segmentIds, entry.takeId)}
                >
                  预览播放
                </button>
                <span className="pf-vt-gap" />
                {entry.removableClipId && (
                  <button
                    type="button"
                    className="pf-vt-mini dg"
                    disabled={disabled}
                    onClick={() => onRemoveClip(entry.removableClipId!)}
                  >
                    移除记录
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
