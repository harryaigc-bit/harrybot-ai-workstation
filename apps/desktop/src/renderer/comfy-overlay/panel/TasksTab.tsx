/**
 * 生成任务: the M13 tasks of the open project, through the same `ExecutionStore` the main window
 * uses (one task engine). It lists tasks and the workflow units that can be generated, creates a
 * task, cancels (with the "stop not confirmed yet" state), retries and opens the detail with the
 * results. Nothing here claims a task ran: every state is what the execution service reported.
 */
import { useState, useSyncExternalStore } from 'react';
import type { ExecutionTaskView } from '@hairuibo/ipc-contracts';
import { Icon } from '../../shell/Icon';
import type { ExecutionStore } from '../../execution/execution-store';
import { MEDIA_KIND, WORK_KIND, runtimeHint, sizeText, statusClass, timeText } from './format';

type Sub = 'tasks' | 'sources';

function StatusChip({ task }: { readonly task: ExecutionTaskView }): React.ReactElement {
  return (
    <span className={`st ${statusClass(task.status)}`}>
      <i />
      {task.statusLabel}
    </span>
  );
}

export function TasksTab({ store }: { readonly store: ExecutionStore }): React.ReactElement {
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const [sub, setSub] = useState<Sub | null>(null);
  const readOnly = state.project?.readOnly === true || state.sources?.readOnly === true;
  const runtime = state.sources?.runtime;

  const rt = (
    <div className={`rt ${runtime?.available ? 'on' : ''}`} data-od-id="task-runtime">
      <i />
      <span className="grow">
        {runtime?.available
          ? `ComfyUI 已连接${runtime.endpoint ? `：${runtime.endpoint}` : ''}`
          : 'ComfyUI 未连接，不能执行生成任务'}
      </span>
    </div>
  );

  if (!state.loaded) {
    return (
      <>
        <div className="loading">
          <span className="spin sm" />
          正在读取生成任务…
        </div>
        <div className="sk" />
        <div className="sk" />
        <div className="sk" />
      </>
    );
  }
  if (!state.project) {
    return (
      <div className="empty" data-od-id="tasks-no-project">
        <b>数据尚未就绪</b>
        应用启动时会自动打开数据；如果这里仍为空，请重新启动应用。
      </div>
    );
  }
  if (state.loadFailed !== null) {
    return (
      <>
        <div className="box bad" role="alert" data-od-id="tasks-load-error">
          <b>无法读取生成任务</b>
          {state.loadFailed}
        </div>
        <button type="button" className="mini" onClick={() => void store.refresh()}>
          重新读取
        </button>
      </>
    );
  }

  const banners = (
    <>
      {state.error !== null && (
        <div className="banner err" role="alert">
          <Icon name="alert" size={15} />
          <span className="grow">{state.error}</span>
          <button
            type="button"
            className="xbtn"
            aria-label="关闭提示"
            onClick={() => store.dismiss('error')}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      )}
      {state.notice !== null && (
        <div className="banner" role="status">
          <Icon name="info" size={15} />
          <span className="grow">{state.notice}</span>
          <button
            type="button"
            className="xbtn"
            aria-label="关闭提示"
            onClick={() => store.dismiss('notice')}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      )}
      {readOnly && (
        <div className="banner" role="note">
          <Icon name="lock" size={15} />
          <span className="grow">项目为只读模式，不能执行生成任务。可以查看任务与结果。</span>
        </div>
      )}
    </>
  );

  const actions = (task: ExecutionTaskView, inDetail: boolean): React.ReactElement => {
    const mine = state.pending[task.id];
    const disabled = state.busy || readOnly;
    return (
      <>
        {!inDetail && (
          <>
            <button
              type="button"
              className="lk"
              data-detail={task.id}
              onClick={() => void store.view(task.id)}
            >
              查看详情
            </button>
            <span className="gap" />
          </>
        )}
        {mine === 'retry' ? (
          <span className="sending">
            <span className="spin sm" />
            正在重新执行…
          </span>
        ) : (
          task.canRetry && (
            <button
              type="button"
              className="mini"
              data-retry={task.id}
              disabled={disabled}
              onClick={() => void store.retry(task.id)}
            >
              重新执行
            </button>
          )
        )}
        {mine === 'cancel' ? (
          <span className="sending">
            <span className="spin sm" />
            正在取消任务…
          </span>
        ) : (
          task.canCancel && (
            <button
              type="button"
              className="mini dg"
              data-cancel={task.id}
              disabled={disabled}
              onClick={() => void store.cancel(task.id)}
            >
              取消任务
            </button>
          )
        )}
      </>
    );
  };

  // ---- detail
  const detail = state.detail;
  if (detail) {
    const { task, transitions, results } = detail;
    const awaiting = state.awaiting[task.id] === true && task.status === 'RUNNING';
    const hint = runtimeHint(task);
    return (
      <>
        <button type="button" className="back" data-back onClick={() => store.closeDetail()}>
          <Icon name="chevL" size={14} />
          返回任务列表
        </button>
        {banners}
        <div className="dt-h">
          <h3>{task.name}</h3>
          <StatusChip task={task} />
        </div>
        {awaiting ? (
          <div className="box warn">
            <b>取消结果尚未确认</b>
            已请求 ComfyUI 停止此任务，正在等待确认。确认前任务仍是“运行中”。
          </div>
        ) : (
          hint && <p className="hintp">{hint}</p>
        )}
        <dl className="facts">
          <dt>模型</dt>
          <dd>
            {task.model.targetModel} / {task.model.modelVersion} · {task.model.generationMode}
          </dd>
          <dt>执行环境</dt>
          <dd>
            {task.providerName}
            {task.runtime.endpoint ? `（${task.runtime.endpoint}）` : ''}
          </dd>
          <dt>ComfyUI 执行编号</dt>
          <dd className="id">{task.runtime.executionId ?? '尚未提交'}</dd>
          <dt>执行次数</dt>
          <dd>
            第 {task.attempt} 次{task.retryOfTaskId ? '（重新执行）' : ''}
          </dd>
          <dt>创建时间</dt>
          <dd>{timeText(task.createdAt)}</dd>
          {task.historical && (
            <>
              <dt>来源</dt>
              <dd>来自其他项目的历史记录，只能查看</dd>
            </>
          )}
        </dl>
        {task.failure && (
          <div className="box bad" role="alert" data-od-id="detail-failure">
            <b>失败原因：{task.failure.message}</b>
            发生阶段：{task.failure.stageLabel} ·{' '}
            {task.failure.retryable
              ? `可以重新执行（第 ${task.failure.attempt}/${task.failure.maxAttempts} 次）`
              : '需要先处理来源问题，不能直接重新执行'}
            <details className="tech">
              <summary>技术详情</summary>
              <code>
                错误码 {task.failure.code}
                {task.failure.detail ? `\n${task.failure.detail}` : ''}
              </code>
            </details>
          </div>
        )}
        <div className="h4">生成结果</div>
        {results.length === 0 ? (
          <p className="hintp">
            暂无结果。
            {task.status === 'COMPLETED' ? '' : '任务完成后，结果会保存为项目里的新素材。'}
          </p>
        ) : (
          <>
            {results.map((result) => (
              <div className="res" key={result.id} data-od-id={`result-${result.id}`}>
                <span className="t">
                  {MEDIA_KIND[result.kind] ?? result.kind} · {result.fileName}
                  <span>
                    {sizeText(result.sizeBytes)} · {timeText(result.createdAt)}
                  </span>
                </span>
                {result.available ? (
                  <button
                    type="button"
                    className="mini"
                    data-open={result.id}
                    onClick={() => void store.openResult(task.id, result.id)}
                  >
                    打开结果
                  </button>
                ) : (
                  <span className="miss" title="结果记录还在，但文件已不在项目中">
                    文件缺失
                  </span>
                )}
              </div>
            ))}
            <p className="hintp">
              结果保存为项目里的新素材，不会自动替换作品集中的视频。
              {results.some((result) => !result.available)
                ? '“文件缺失”表示结果记录还在，但文件已不在项目中，无法打开。'
                : ''}
            </p>
          </>
        )}
        <div className="h4">状态记录</div>
        <ol className="hist">
          {transitions.map((item) => (
            <li key={item.seq}>
              <time>{timeText(item.at)}</time>
              {item.fromLabel ? `${item.fromLabel} → ` : ''}
              {item.toLabel}
              {item.note && (
                <>
                  <br />
                  <span>{item.note}</span>
                </>
              )}
            </li>
          ))}
        </ol>
        <details className="tech">
          <summary>来源与编号</summary>
          <code>
            生成执行包 {task.source.generationPackageId}
            {'\n'}工作流包 {task.source.workflowPackageId}
            {'\n'}提示词版本 {task.source.promptVersionId}
          </code>
        </details>
        <div className="tk-acts" style={{ marginTop: 12 }}>
          {actions(task, true)}
        </div>
      </>
    );
  }

  // ---- lists
  const groups = state.sources?.groups ?? [];
  const units = groups.reduce((total, group) => total + group.units.length, 0);
  const shown: Sub = sub ?? (state.tasks.length > 0 ? 'tasks' : 'sources');
  return (
    <>
      {rt}
      {banners}
      <div className="stabs" role="tablist">
        <button
          type="button"
          className="stab"
          role="tab"
          data-sub="tasks"
          aria-selected={shown === 'tasks'}
          onClick={() => setSub('tasks')}
        >
          任务列表 · {state.hasMore ? '已加载 ' : ''}
          {state.tasks.length}
        </button>
        <button
          type="button"
          className="stab"
          role="tab"
          data-sub="sources"
          aria-selected={shown === 'sources'}
          onClick={() => setSub('sources')}
        >
          可生成的工作流 · {units}
        </button>
      </div>
      {shown === 'tasks' ? (
        state.tasks.length === 0 ? (
          <div className="empty" data-od-id="tasks-empty">
            <b>暂无生成任务</b>在“可生成的工作流”中选择一个生成单元开始生成。
          </div>
        ) : (
          <>
            <ul className="list" data-od-id="task-list">
              {state.tasks.map((task) => {
                const hint = runtimeHint(task);
                const awaiting = state.awaiting[task.id] === true && task.status === 'RUNNING';
                return (
                  <li className="tk" key={task.id} data-od-id={`task-${task.id}`}>
                    <div className="tk-top">
                      <span className="tk-n">{task.name}</span>
                      <StatusChip task={task} />
                    </div>
                    {awaiting ? (
                      <p className="pend">
                        <i />
                        取消结果尚未确认，正在等待 ComfyUI 确认停止
                      </p>
                    ) : (
                      hint && <p className="hint">{hint}</p>
                    )}
                    {task.failure && <p className="warn">{task.failure.message}</p>}
                    <p className="meta">
                      创建于 {timeText(task.createdAt)} · 第 {task.attempt} 次
                      {task.historical ? ' · 来自其他项目的历史记录' : ''}
                    </p>
                    <div className="tk-acts">{actions(task, false)}</div>
                  </li>
                );
              })}
            </ul>
            {(state.hasMore || state.moreError !== null) && (
              <p className="hintp" style={{ textAlign: 'center' }}>
                {state.moreError !== null && (
                  <>
                    <span role="alert">{state.moreError}</span>
                    <br />
                  </>
                )}
                <button
                  type="button"
                  className="lk"
                  data-more
                  data-od-id="tasks-load-more"
                  disabled={state.loadingMore}
                  onClick={() => void store.loadMore()}
                >
                  {state.loadingMore
                    ? '正在加载…'
                    : state.moreError !== null
                      ? '重试加载更多'
                      : '加载更多任务'}
                </button>
              </p>
            )}
          </>
        )
      ) : (
        <>
          {runtime && !runtime.available && (
            <div className="box warn" data-od-id="sources-comfy-unavailable">
              生成需要已连接的 ComfyUI。请先在本页连接 ComfyUI。
            </div>
          )}
          {groups.length === 0 ? (
            <div className="empty" data-od-id="sources-empty">
              <b>还没有可生成的工作流</b>
              还没有已完成的工作流导出。请先在“工作流”页面导出工作流包。
            </div>
          ) : (
            groups.map((group) => (
              <div key={group.workflowRecordId}>
                <div className="grp-t">
                  {WORK_KIND[group.workKind] ?? group.workKind} · 导出于 {timeText(group.createdAt)}
                </div>
                <ul className="list">
                  {group.units.map((unit) => (
                    <li className="un" key={unit.generationSegmentId}>
                      <span className="t">
                        <b>
                          第 {unit.segmentOrder + 1} 段 · 生成单元 {unit.unitOrder + 1}
                        </b>
                        <span className="m">
                          {unit.targetModel} / {unit.modelVersion} · {unit.generationMode} ·{' '}
                          {Number(unit.durationSeconds.toFixed(1))} 秒
                        </span>
                        <span className="p">{unit.promptPreview}</span>
                      </span>
                      <button
                        type="button"
                        className="mini"
                        data-gen={unit.generationSegmentId}
                        disabled={state.busy || readOnly}
                        onClick={() => {
                          void store
                            .generate(group.workflowRecordId, unit.generationSegmentId)
                            .then(() => setSub('tasks'));
                        }}
                      >
                        生成
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </>
      )}
    </>
  );
}
