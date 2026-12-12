import { useEffect, useMemo, useRef, useState } from 'react';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { promptGenerationBlockedReason } from './generation-availability';
import { usePrompt } from './PromptProvider';
import type { PromptCallLogState } from './promptUiState';
import {
  SCRIPT_TASK_POLICY_LABELS,
  parseScriptTransferProgress,
  roundScriptSeconds,
  type ScriptConversionTask,
} from './script-task-queue';
import type { useScriptScenePicker } from './useScriptScenePicker';
export interface PortfolioJumpTarget {
  readonly workId: string;
  readonly divisionId?: string;
  readonly segmentId?: string;
}
export interface ScriptTaskQueuePanelProps {
  readonly picker: ReturnType<typeof useScriptScenePicker>;
  readonly onOpenPortfolio: (target?: PortfolioJumpTarget) => void;
}
type TransferTab = 'pending' | 'done';
const LOG_STATUS: Readonly<Record<PromptCallLogState['status'], string>> = {
  idle: '尚未开始',
  running: '传输中',
  done: '已完成',
  failed: '失败',
  cancelled: '已停止',
};
function clock(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString('zh-CN', { hour12: false });
}
function elapsedText(task: ScriptConversionTask): string | null {
  if (!task.startedAt || !task.finishedAt) return null;
  const start = new Date(task.startedAt).getTime();
  const end = new Date(task.finishedAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  const sec = Math.round((end - start) / 1000);
  if (sec < 60) return `${sec}秒`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `${m}分${s}秒` : `${m}分钟`;
}
export function ScriptTaskQueuePanel({
  picker,
  onOpenPortfolio,
}: ScriptTaskQueuePanelProps): React.ReactElement {
  const { state, change, taskQueue } = usePrompt();
  const { toast } = useFeedback();
  const [activeTab, setActiveTab] = useState<TransferTab>('pending');
  const [unreadDoneCount, setUnreadDoneCount] = useState(0);
  const [logOpen, setLogOpen] = useState(false);
  const { tasks, running, pauseAfterCurrent, continueOnError } = taskQueue.state;
  const readOnly = state.project?.readOnly === true;
  const busy = state.busy || running;
  const seenDoneIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const doneTasks = tasks.filter((item) => item.status === 'done');
    if (seenDoneIdsRef.current === null) {
      seenDoneIdsRef.current = new Set(doneTasks.map((item) => item.id));
      return;
    }
    let newlyDone = 0;
    for (const item of doneTasks) {
      if (!seenDoneIdsRef.current.has(item.id)) {
        seenDoneIdsRef.current.add(item.id);
        newlyDone += 1;
        const title = item.actTitle ? `${item.actTitle} · ${item.sceneTitle}` : item.sceneTitle;
        const segSuffix = item.generatedSegmentCount
          ? `（共 ${item.generatedSegmentCount} 段）`
          : '';
        toast(
          item.importedToPortfolio
            ? `已导入作品集：${title}${segSuffix}`
            : `提示词已生成，未确认入库：${title}${segSuffix}`,
        );
      }
    }
    if (newlyDone > 0 && activeTab !== 'done') {
      setUnreadDoneCount((n) => n + newlyDone);
    }
  }, [activeTab, tasks, toast]);
  const { pendingGroup, doneGroup, pendingCount, failedCount, pendingRankById } = useMemo(() => {
    const runningRows: ScriptConversionTask[] = [];
    const pendingRows: ScriptConversionTask[] = [];
    const failedRows: ScriptConversionTask[] = [];
    const doneRows: ScriptConversionTask[] = [];
    for (const item of tasks) {
      if (item.status === 'running') runningRows.push(item);
      else if (item.status === 'pending') pendingRows.push(item);
      else if (item.status === 'failed' || item.status === 'cancelled') failedRows.push(item);
      else doneRows.push(item);
    }
    const rankMap = new Map<string, number>();
    pendingRows.forEach((item, idx) => rankMap.set(item.id, idx + 1));
    doneRows.sort((a, b) => {
      const ta = a.finishedAt ?? a.createdAt;
      const tb = b.finishedAt ?? b.createdAt;
      return ta < tb ? 1 : ta > tb ? -1 : 0;
    });
    return {
      pendingGroup: [...runningRows, ...pendingRows, ...failedRows],
      doneGroup: doneRows,
      pendingCount: pendingRows.length,
      failedCount: failedRows.length,
      pendingRankById: rankMap,
    };
  }, [tasks]);
  const firstPendingId = useMemo(
    () => tasks.find((item) => item.status === 'pending')?.id ?? null,
    [tasks],
  );
  const lastPendingId = useMemo(() => {
    for (let i = tasks.length - 1; i >= 0; i -= 1) {
      const task = tasks[i];
      if (task?.status === 'pending') return task.id;
    }
    return null;
  }, [tasks]);
  const blockedReason = useMemo(() => {
    const draft = state.draft;
    if (!draft) return '提示词工作区尚未载入。';
    const availabilityOpts =
      pendingCount > 0
        ? undefined
        : { scriptSceneHasTimeline: picker.existingUnitSegments.length > 0 };
    if (draft.input.kind === 'SCRIPT') {
      return promptGenerationBlockedReason(state, draft, availabilityOpts);
    }
    const probeDraft = picker.buildSceneDraft() ?? {
      ...draft,
      selection: {
        ...draft.selection,
        scriptId: picker.selectedId || 'probe',
      },
      input: {
        kind: 'SCRIPT' as const,
        sceneHeadingBlockId: picker.headingId || 'probe',
        direction: '',
      },
    };
    return promptGenerationBlockedReason(state, probeDraft, availabilityOpts);
  }, [pendingCount, picker, state]);
  const liveProgress = useMemo(
    () => parseScriptTransferProgress(state.callLog.lines),
    [state.callLog.lines],
  );
  const handleLocateTaskScene = (task: ScriptConversionTask): void => {
    if (picker.selectedId === task.scriptId) {
      picker.setHeadingId(task.sceneHeadingBlockId);
      const firstSegment = task.portfolioSegmentIds?.[0];
      if (firstSegment) {
        picker.setSegmentRange(firstSegment, task.portfolioSegmentIds.at(-1) ?? firstSegment);
      } else {
        picker.setSegmentScope(task.portfolioSegmentId ?? '');
      }
      return;
    }
    if (!busy && state.draft) {
      change({
        ...state.draft,
        selection: {
          ...state.draft.selection,
          storyId: task.storyId,
          scriptId: task.scriptId,
        },
        input: {
          kind: 'SCRIPT',
          sceneHeadingBlockId: task.sceneHeadingBlockId,
          ...(task.portfolioUnit ? { portfolioUnit: task.portfolioUnit } : {}),
          ...(task.portfolioSegmentIds && task.portfolioSegmentIds.length > 1
            ? { portfolioSegmentIds: [...task.portfolioSegmentIds] }
            : task.portfolioSegmentId
              ? { portfolioSegmentId: task.portfolioSegmentId }
              : {}),
          direction: task.direction,
        },
      });
    }
  };
  const hasClearablePending = pendingGroup.some((item) => item.status !== 'running');
  return (
    <section
      className="panel script-task-panel"
      data-od-id="script-task-queue-panel"
      aria-label="传输与入库列表"
    >
      <div className="panel-h transfer-head">
        <div className="transfer-tabs" role="tablist" aria-label="生成进度分类">
          <button
            type="button"
            role="tab"
            className={`transfer-tab${activeTab === 'pending' ? ' active' : ''}`}
            data-od-id="transfer-tab-pending"
            aria-selected={activeTab === 'pending'}
            onClick={() => setActiveTab('pending')}
          >
            <span>待生成</span>
            <span className="transfer-tab-count">{pendingGroup.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            className={`transfer-tab${activeTab === 'done' ? ' active' : ''}`}
            data-od-id="transfer-tab-done"
            aria-selected={activeTab === 'done'}
            onClick={() => {
              setActiveTab('done');
              setUnreadDoneCount(0);
            }}
          >
            <span>已生成</span>
            <span className="transfer-tab-count">{doneGroup.length}</span>
            {unreadDoneCount > 0 && (
              <span className="transfer-tab-dot" data-od-id="transfer-done-unread">
                +{unreadDoneCount}
              </span>
            )}
          </button>
        </div>
        <div className="row-flex transfer-head-actions" style={{ gap: 8, flexWrap: 'wrap' }}>
          {activeTab === 'pending' ? (
            <>
              {running ? (
                <>
                  <button
                    type="button"
                    className={`btn btn-secondary sm${pauseAfterCurrent ? ' on' : ''}`}
                    data-od-id="btn-queue-pause"
                    onClick={taskQueue.togglePauseAfterCurrent}
                  >
                    {pauseAfterCurrent ? '已设本场后暂停' : '本场后暂停'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary sm script-task-stop-btn"
                    data-od-id="btn-queue-stop"
                    onClick={() => {
                      void taskQueue.stopImmediately();
                    }}
                  >
                    全部停止
                  </button>
                </>
              ) : (
                pendingCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-primary sm"
                    data-od-id="btn-queue-start"
                    disabled={readOnly || state.busy || blockedReason !== null}
                    title={blockedReason ?? undefined}
                    onClick={() => {
                      void taskQueue
                        .start()
                        .catch((error: unknown) => toast(describeIpcError(error)));
                    }}
                  >
                    <Icon name="play" size={14} />
                    全部开始
                  </button>
                )
              )}
              {failedCount > 0 && !running && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id="btn-queue-retry-failed"
                  disabled={readOnly || state.busy}
                  onClick={taskQueue.retryAllFailed}
                >
                  <Icon name="refresh" size={14} />
                  全部重试 ({failedCount})
                </button>
              )}
              {hasClearablePending && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id="btn-queue-clear-pending"
                  onClick={taskQueue.clearPending}
                >
                  清空待生成
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id="btn-queue-open-portfolio"
                onClick={() => onOpenPortfolio()}
              >
                前往作品集
                <Icon name="arrowR" size={14} />
              </button>
              {doneGroup.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id="btn-queue-clear-done"
                  onClick={() => {
                    taskQueue.clearDone();
                    setUnreadDoneCount(0);
                  }}
                >
                  清空记录
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {activeTab === 'pending' ? (
        <>
          {pendingGroup.length === 0 ? (
            <div className="out-empty script-task-empty" data-od-id="transfer-pending-empty">
              <div>
                <Icon name="prompt" size={26} />
                <p style={{ marginTop: 8, fontWeight: 600, color: 'var(--fg-2)' }}>
                  暂无待生成任务
                </p>
                <p className="muted" style={{ marginTop: 4, fontSize: 12.5 }}>
                  点击下方「生成整场提示词」或上方「制定任务」，任务会出现在这里按顺序生成并实时导入作品集。
                </p>
              </div>
            </div>
          ) : (
            <ol className="transfer-list" aria-label="待生成列表">
              {pendingGroup.map((task) => {
                const titleText = task.actTitle
                  ? `${task.actTitle} · ${task.sceneTitle}`
                  : task.sceneTitle;
                const pendingRank = pendingRankById.get(task.id);
                const isFirstPending = task.id === firstPendingId;
                const isLastPending = task.id === lastPendingId;
                const isRunning = task.status === 'running';
                const isFailed = task.status === 'failed';
                const isCancelled = task.status === 'cancelled';
                return (
                  <li
                    key={task.id}
                    className={`transfer-row is-${task.status}`}
                    data-od-id="script-task-item"
                    data-task-id={task.id}
                    data-status={task.status}
                  >
                    <div className="transfer-row-top">
                      <div className={`transfer-tile is-${task.status}`} aria-hidden="true">
                        {isRunning ? (
                          <span className="spin" />
                        ) : isFailed ? (
                          <Icon name="alert" size={16} />
                        ) : isCancelled ? (
                          <Icon name="clock" size={16} />
                        ) : (
                          <Icon name="film" size={16} />
                        )}
                      </div>
                      <div className="transfer-main">
                        <div className="transfer-title-line">
                          <button
                            type="button"
                            className="script-task-title-btn"
                            title={titleText}
                            onClick={() => handleLocateTaskScene(task)}
                          >
                            {titleText}
                          </button>
                          {task.portfolioSegmentStartOrder !== undefined &&
                          task.portfolioSegmentEndOrder !== undefined ? (
                            <span className="work-seg-pill">
                              第 {task.portfolioSegmentStartOrder}–{task.portfolioSegmentEndOrder}{' '}
                              段
                            </span>
                          ) : (
                            task.portfolioSegmentOrder !== undefined && (
                              <span className="work-seg-pill">
                                第 {task.portfolioSegmentOrder} 段
                              </span>
                            )
                          )}
                          <span className="work-seg-pill">
                            {SCRIPT_TASK_POLICY_LABELS[task.policy]}
                          </span>
                          {task.estimatedSeconds !== null && (
                            <span className="work-seg-pill">
                              约 {roundScriptSeconds(task.estimatedSeconds)}秒
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    {isRunning && (
                      <>
                        <div
                          className="transfer-bar"
                          role="progressbar"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={liveProgress.percent}
                        >
                          <div
                            className="transfer-bar-fill"
                            style={{ width: `${liveProgress.percent}%` }}
                          />
                        </div>
                        <div className="transfer-meta-row">
                          <span className="transfer-stage" data-od-id="transfer-live-stage">
                            {liveProgress.stageText}
                          </span>
                          <span className="transfer-pct" data-od-id="transfer-live-pct">
                            {liveProgress.percent}%
                          </span>
                        </div>
                      </>
                    )}
                    <div className="transfer-row-foot">
                      {isRunning ? (
                        <div className="script-task-sub muted">正在生成提示词并实时导入作品集…</div>
                      ) : isFailed ? (
                        <div className="script-task-sub is-error">
                          生成失败：{task.errorMessage ?? '未知错误'}
                        </div>
                      ) : isCancelled ? (
                        <div className="script-task-sub muted">
                          已停止（已完成批次已自动入库作品集）
                        </div>
                      ) : (
                        <div className="script-task-sub muted">
                          等待生成 · 排队第 {pendingRank ?? 1} 位
                        </div>
                      )}
                      <div className="script-task-row-actions">
                        {isRunning ? (
                          <>
                            {(running || pendingCount > 0) && (
                              <button
                                type="button"
                                className={`btn btn-secondary sm${pauseAfterCurrent ? ' on' : ''}`}
                                onClick={taskQueue.togglePauseAfterCurrent}
                              >
                                {pauseAfterCurrent ? '已设暂停' : '本场后暂停'}
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-secondary sm script-task-stop-btn"
                              aria-label="停止当前任务"
                              onClick={() => {
                                void taskQueue.stopImmediately();
                              }}
                            >
                              停止
                            </button>
                          </>
                        ) : task.status === 'pending' ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-secondary sm"
                              aria-label="置顶任务"
                              disabled={readOnly || isFirstPending}
                              onClick={() => taskQueue.moveToTop(task.id)}
                            >
                              置顶
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary sm"
                              aria-label="上移任务"
                              disabled={readOnly || isFirstPending}
                              onClick={() => taskQueue.move(task.id, 'up')}
                            >
                              上移
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary sm"
                              aria-label="下移任务"
                              disabled={readOnly || isLastPending}
                              onClick={() => taskQueue.move(task.id, 'down')}
                            >
                              下移
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary sm"
                              aria-label="移除任务"
                              onClick={() => taskQueue.remove(task.id)}
                            >
                              移除
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="btn btn-secondary sm"
                              aria-label="重试任务"
                              disabled={readOnly}
                              onClick={() => taskQueue.retryTask(task.id)}
                            >
                              重试
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary sm"
                              aria-label="移除任务"
                              onClick={() => taskQueue.remove(task.id)}
                            >
                              移除
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          {pendingGroup.length > 1 && (
            <div className="transfer-options-row">
              <label className="pf-behavior-check" style={{ fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={continueOnError}
                  onChange={(event) => taskQueue.setContinueOnError(event.target.checked)}
                />
                <span>单场失败时继续生成下一项</span>
              </label>
            </div>
          )}
        </>
      ) : doneGroup.length === 0 ? (
        <div className="out-empty script-task-empty" data-od-id="transfer-done-empty">
          <div>
            <Icon name="check" size={26} />
            <p style={{ marginTop: 8, fontWeight: 600, color: 'var(--fg-2)' }}>
              还没有已生成的提示词
            </p>
            <p className="muted" style={{ marginTop: 4, fontSize: 12.5 }}>
              提示词生成并导入作品集后，会在这里保留入库反馈并支持一键跳转查看。
            </p>
          </div>
        </div>
      ) : (
        <ol className="transfer-list" aria-label="已生成列表">
          {doneGroup.map((task) => {
            const titleText = task.actTitle
              ? `${task.actTitle} · ${task.sceneTitle}`
              : task.sceneTitle;
            const elapsed = elapsedText(task);
            const doneAt = task.finishedAt ? clock(task.finishedAt) : '';
            const divisionId = task.portfolioUnit?.id ?? task.sceneId;
            return (
              <li
                key={task.id}
                className="transfer-row is-done"
                data-od-id="script-task-item"
                data-task-id={task.id}
                data-status="done"
              >
                <div className="transfer-row-top">
                  <div className="transfer-tile is-done" aria-hidden="true">
                    <Icon name="check" size={16} />
                  </div>
                  <div className="transfer-main">
                    <div className="transfer-title-line">
                      <button
                        type="button"
                        className="script-task-title-btn"
                        title={titleText}
                        onClick={() => handleLocateTaskScene(task)}
                      >
                        {titleText}
                      </button>
                      {task.portfolioSegmentOrder !== undefined && (
                        <span className="work-seg-pill">第 {task.portfolioSegmentOrder} 段</span>
                      )}
                      {task.importedToPortfolio ? (
                        <span className="work-seg-pill is-ok">已入库作品集</span>
                      ) : (
                        <span className="work-seg-pill">未确认入库</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="transfer-row-foot">
                  <div className="script-task-sub is-done">
                    {task.importedToPortfolio ? '已导入作品集' : '提示词已生成，请检查作品集'}
                    {task.generatedSegmentCount ? ` · 共 ${task.generatedSegmentCount} 段` : ''}
                    {doneAt ? ` · ${doneAt}` : ''}
                    {elapsed ? ` · 用时 ${elapsed}` : ''}
                  </div>
                  <div className="script-task-row-actions">
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      data-od-id="btn-open-scene-portfolio"
                      onClick={() =>
                        onOpenPortfolio({
                          workId: task.storyId,
                          ...(divisionId ? { divisionId } : {}),
                          ...(task.portfolioSegmentId
                            ? { segmentId: task.portfolioSegmentId }
                            : {}),
                        })
                      }
                    >
                      查看作品集
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      aria-label="重新加入队列"
                      disabled={readOnly}
                      onClick={() => {
                        const result = taskQueue.enqueue([
                          {
                            storyId: task.storyId,
                            scriptId: task.scriptId,
                            scriptTitle: task.scriptTitle,
                            sceneHeadingBlockId: task.sceneHeadingBlockId,
                            sceneTitle: task.sceneTitle,
                            ...(task.actTitle ? { actTitle: task.actTitle } : {}),
                            ...(task.sceneId ? { sceneId: task.sceneId } : {}),
                            ...(task.portfolioUnit ? { portfolioUnit: task.portfolioUnit } : {}),
                            ...(task.portfolioSegmentIds?.length
                              ? {
                                  portfolioSegmentIds: task.portfolioSegmentIds,
                                  portfolioSegmentStartOrder: task.portfolioSegmentStartOrder,
                                  portfolioSegmentEndOrder: task.portfolioSegmentEndOrder,
                                  portfolioSegmentSeconds: task.portfolioSegmentSeconds,
                                }
                              : {}),
                            ...(task.portfolioSegmentId
                              ? {
                                  portfolioSegmentId: task.portfolioSegmentId,
                                  portfolioSegmentOrder: task.portfolioSegmentOrder,
                                  portfolioSegmentSeconds: task.portfolioSegmentSeconds,
                                }
                              : {}),
                            estimatedSeconds: task.estimatedSeconds,
                            policy: task.policy,
                            direction: task.direction,
                          },
                        ]);
                        toast(
                          result.addedCount > 0
                            ? `已重新加入待生成：${task.sceneTitle}`
                            : `任务已在队列中：${task.sceneTitle}`,
                        );
                      }}
                    >
                      重跑
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      aria-label="移除任务"
                      onClick={() => taskQueue.remove(task.id)}
                    >
                      移除
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div className="script-task-log" data-od-id="script-task-call-log">
        <button
          type="button"
          className="script-task-log-toggle"
          aria-expanded={logOpen}
          onClick={() => setLogOpen((open) => !open)}
        >
          <span>
            详细执行日志 · {LOG_STATUS[state.callLog.status]}（{state.callLog.lines.length} 条）
          </span>
          <span className="muted">{logOpen ? '收起' : '展开'}</span>
        </button>
        {logOpen && (
          <ol className="calllog-list script-task-log-list" aria-label="详细执行日志">
            {state.callLog.lines.length === 0 ? (
              <li className="calllog-empty">暂无传输日志</li>
            ) : (
              state.callLog.lines.map((line, index) => (
                <li key={`${line.at}:${index}`} className={`calllog-line ${line.level}`}>
                  <time>{clock(line.at)}</time>
                  <span>{line.text}</span>
                </li>
              ))
            )}
          </ol>
        )}
      </div>
    </section>
  );
}
