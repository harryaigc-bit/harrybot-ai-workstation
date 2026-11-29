import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type {
  ComfyConnectionView,
  ComfyImportKind,
  ComfyImportOutcome,
  ComfyImportProgress,
} from '@hairuibo/workflow-domain';
import { ImportController } from '../comfy-overlay/import-controller';
import { progressHint, progressTitle, resultTitle } from '../comfy-overlay/overlay-model';
import { runtimeHint, timeText } from '../comfy-overlay/panel/format';
import { ExecutionStore } from '../execution/execution-store';
import { Icon } from '../shell/Icon';
import { RailDot, RailRow, RailSection, RailSubHeader, RailView, useRailStack } from './RailStack';
import { useWorkflow } from './WorkflowProvider';

type WorkflowRoute = { readonly kind: 'task-detail'; readonly taskId: string } | { readonly kind: 'sources' };

const CANCELLED_OUTCOME = (kind: ComfyImportKind): ComfyImportOutcome => ({
  kind,
  status: 'CANCELLED',
  failureCode: 'CANCELLED',
  message: '导入已取消。',
  detail: null,
  units: [],
  openedCount: 0,
  failedCount: 0,
});

const CONNECTION_LABELS: Record<ComfyConnectionView['status'], string> = {
  UNCONFIGURED: 'ComfyUI 未连接',
  CONNECTING: '正在连接 ComfyUI…',
  CONNECTED: 'ComfyUI 已连接',
  UNREACHABLE: '无法连接 ComfyUI',
  ACCESS_DENIED: 'ComfyUI 拒绝访问',
};

function shortEndpoint(endpoint: string | null | undefined): string | undefined {
  if (!endpoint) return undefined;
  return endpoint.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

export function RailWorkflow({
  resetSignal,
  onOpenColab,
  onOpenComfyApp,
  onOpenView,
}: {
  readonly resetSignal: number;
  readonly onOpenColab: () => void;
  readonly onOpenComfyApp: () => void;
  readonly onOpenView: (view: 'export' | 'tpl' | 'rec' | 'tasks') => void;
}): React.ReactElement {
  const api = window.hairuiboAPI;
  const comfyApi = api?.comfyui;
  const { project, state: wfState, store: wfStore } = useWorkflow();
  const stack = useRailStack<WorkflowRoute>(resetSignal);
  const [connection, setConnection] = useState<ComfyConnectionView | null>(null);

  useEffect(() => {
    if (
      project &&
      wfState.context === null &&
      !wfStore.busy &&
      typeof api?.workflow?.CONTEXT === 'function'
    ) {
      void wfStore.init().then(() => wfStore.records());
    }
  }, [api, project, wfState.context, wfStore]);

  useEffect(() => {
    if (typeof comfyApi?.STATE !== 'function') return undefined;
    let alive = true;
    void comfyApi
      .STATE({})
      .then((next) => {
        if (alive) setConnection(next);
      })
      .catch(() => undefined);
    const off = comfyApi.onStateChanged?.((next) => {
      if (alive) setConnection(next);
    });
    return () => {
      alive = false;
      off?.();
    };
  }, [comfyApi]);

  const importCtrl = useMemo(
    () =>
      new ImportController({
        IMPORT_JSON: () =>
          typeof comfyApi?.IMPORT_JSON === 'function'
            ? comfyApi.IMPORT_JSON({})
            : Promise.resolve(CANCELLED_OUTCOME('JSON')),
        IMPORT_PACKAGE: () =>
          typeof comfyApi?.IMPORT_PACKAGE === 'function'
            ? comfyApi.IMPORT_PACKAGE({})
            : Promise.resolve(CANCELLED_OUTCOME('PACKAGE')),
        CANCEL_IMPORT: () =>
          typeof comfyApi?.CANCEL_IMPORT === 'function'
            ? comfyApi.CANCEL_IMPORT({})
            : Promise.resolve({ cancelled: false }),
        onProgress: (listener: (progress: ComfyImportProgress) => void) =>
          typeof comfyApi?.onProgress === 'function' ? comfyApi.onProgress(listener) : () => undefined,
      }),
    [comfyApi],
  );

  useEffect(() => () => importCtrl.dispose(), [importCtrl]);
  const importState = useSyncExternalStore(
    importCtrl.subscribe,
    importCtrl.getState,
    importCtrl.getState,
  );

  const execAvailable = typeof api?.execution?.LIST === 'function';
  const execStore = useMemo(() => (execAvailable ? new ExecutionStore(api) : null), [api, execAvailable]);
  useEffect(() => {
    if (!execStore) return undefined;
    void execStore.init();
    return () => execStore.dispose();
  }, [execStore]);
  const fallbackExec = useMemo(
    () => ({
      subscribe: () => () => undefined,
      getSnapshot: () => null,
    }),
    [],
  );
  const execState = useSyncExternalStore(
    execStore?.subscribe ?? fallbackExec.subscribe,
    execStore?.getState ?? fallbackExec.getSnapshot,
    execStore?.getState ?? fallbackExec.getSnapshot,
  );

  const { run, result, note } = importState;
  const connected = connection?.status === 'CONNECTED';
  const canImport = Boolean(connected && connection?.frontendReady && run === null);
  const disabledHint =
    run !== null
      ? '正在导入，请稍候'
      : !connected
        ? '请先在 Colab 启动算力或打开 ComfyUI 完成连接后导入'
        : !connection?.frontendReady
          ? '正在等待 ComfyUI 前端就绪'
          : undefined;

  const resultStatus = result
    ? result.status === 'CANCELLED'
      ? 'FAILED'
      : result.status
    : null;
  const templateCount = wfState.context?.templates.length ?? 0;
  const recordCount = wfState.records.length;
  const tasks = execState?.tasks ?? [];
  const sourceGroups = execState?.sources?.groups ?? [];
  const unitCount = sourceGroups.reduce((sum, g) => sum + g.units.length, 0);
  const readOnly = execState?.project?.readOnly === true || execState?.sources?.readOnly === true;

  const route = stack.current;

  // ── Level 2: Execution Task Detail ──
  if (route?.kind === 'task-detail' && execStore && execState) {
    const detail = execState.detail?.task.id === route.taskId ? execState.detail : null;
    const summaryTask = detail?.task ?? tasks.find((t) => t.id === route.taskId);
    const results = detail?.results ?? [];
    return (
      <RailView viewKey={`wf-task-${route.taskId}`} direction={stack.direction} odId="wf-rail-panel-workflow">
        <RailSubHeader
          backLabel="工作流"
          title={summaryTask?.name ?? '任务详情'}
          onBack={() => {
            execStore.closeDetail();
            stack.pop();
          }}
          onExpand={() => onOpenView('tasks')}
          expandTitle="在任务中心查看全部队列"
        />
        {!summaryTask ? (
          <RailSection first>
            <p className="wf-insp-note" style={{ marginTop: 0 }}>
              正在读取任务详情…
            </p>
          </RailSection>
        ) : (
          <>
            <RailSection first>
              <dl className="wf-insp-kv-list">
                <div className="wf-insp-kv-row">
                  <dt>状态</dt>
                  <dd>{summaryTask.statusLabel}</dd>
                </div>
                <div className="wf-insp-kv-row">
                  <dt>模型</dt>
                  <dd>
                    {summaryTask.model.targetModel} · {summaryTask.model.generationMode}
                  </dd>
                </div>
                <div className="wf-insp-kv-row">
                  <dt>执行环境</dt>
                  <dd>{summaryTask.providerName}</dd>
                </div>
                <div className="wf-insp-kv-row">
                  <dt>创建时间</dt>
                  <dd>{timeText(summaryTask.createdAt)}</dd>
                </div>
              </dl>
              {summaryTask.failure && (
                <div className="wf-insp-note is-bad" role="alert">
                  <span>
                    {summaryTask.failure.stageLabel}：{summaryTask.failure.message}
                  </span>
                </div>
              )}
              {(summaryTask.canCancel || summaryTask.canRetry) && (
                <div className="wf-insp-actions-row">
                  {summaryTask.canRetry && (
                    <button
                      type="button"
                      className="wf-insp-primary-btn"
                      disabled={execState.busy || readOnly}
                      onClick={() => void execStore.retry(summaryTask.id)}
                    >
                      重新执行
                    </button>
                  )}
                  {summaryTask.canCancel && (
                    <button
                      type="button"
                      className="wf-insp-ghost-btn is-danger"
                      disabled={execState.busy || readOnly}
                      onClick={() => void execStore.cancel(summaryTask.id)}
                    >
                      取消任务
                    </button>
                  )}
                </div>
              )}
            </RailSection>
            {results.length > 0 && (
              <RailSection title="生成结果" count={results.length}>
                <div className="wf-insp-list">
                  {results.map((item) => (
                    <RailRow
                      key={item.id}
                      title={item.fileName}
                      trailing={
                        item.available ? (
                          <button
                            type="button"
                            className="wf-insp-mini-btn"
                            onClick={() => void execStore.openResult(summaryTask.id, item.id)}
                          >
                            打开
                          </button>
                        ) : (
                          <span className="wf-insp-row-val">文件缺失</span>
                        )
                      }
                    />
                  ))}
                </div>
              </RailSection>
            )}
          </>
        )}
      </RailView>
    );
  }

  // ── Level 2: Exportable Sources ──
  if (route?.kind === 'sources' && execStore && execState) {
    return (
      <RailView viewKey="wf-sources" direction={stack.direction} odId="wf-rail-panel-workflow">
        <RailSubHeader
          backLabel="工作流"
          title="可生成的工作流"
          onBack={stack.pop}
          onExpand={() => onOpenView('tasks')}
          expandTitle="在任务中心查看"
        />
        <RailSection first title="生成单元" count={unitCount}>
          {sourceGroups.length === 0 ? (
            <p className="wf-insp-note" style={{ marginTop: 0 }}>
              请先导出工作流包后在此直接提交执行。
            </p>
          ) : (
            <div className="wf-insp-list">
              {sourceGroups.flatMap((group) =>
                group.units.map((unit) => (
                  <RailRow
                    key={unit.generationSegmentId}
                    title={`第 ${unit.segmentOrder + 1} 段 · 单元 ${unit.unitOrder + 1}`}
                    subtitle={`${unit.targetModel} · ${Number(unit.durationSeconds.toFixed(1))} 秒`}
                    trailing={
                      <button
                        type="button"
                        className="wf-insp-mini-btn is-primary"
                        disabled={execState.busy || readOnly}
                        onClick={() => {
                          void execStore
                            .generate(group.workflowRecordId, unit.generationSegmentId)
                            .then(() => stack.pop());
                        }}
                      >
                        生成
                      </button>
                    }
                  />
                )),
              )}
            </div>
          )}
        </RailSection>
      </RailView>
    );
  }

  // ── Level 1: Root Overview ──
  return (
    <RailView viewKey="wf-root" direction={stack.direction} odId="wf-rail-panel-workflow">
      <RailSection first>
        <div className="wf-insp-list">
          <RailRow
            odId="wf-comfy-open-app"
            leading={
              <RailDot
                tone={
                  connected ? 'ok' : connection?.status === 'CONNECTING' ? 'accent' : 'idle'
                }
              />
            }
            title={CONNECTION_LABELS[connection?.status ?? 'UNCONFIGURED']}
            value={shortEndpoint(connection?.endpoint)}
            chevron="external"
            onClick={onOpenComfyApp}
            titleAttr="打开 ComfyUI 页面"
          />
        </div>

        {!canImport && disabledHint && (
          <div className="wf-insp-note is-warn">
            <span>
              {run !== null
                ? disabledHint
                : !connected
                  ? '未连接 ComfyUI：请先在「Colab」启动算力或打开 ComfyUI 配置地址。'
                  : disabledHint}
            </span>
            {!connected && (
              <button
                type="button"
                className="wf-insp-mini-btn"
                data-od-id="wf-comfy-goto-colab"
                onClick={onOpenColab}
              >
                去 Colab 启动
              </button>
            )}
          </div>
        )}

        {run && (
          <div className="wf-insp-note" role="status" data-od-id="wf-comfy-import-progress">
            <span>
              {run.progress
                ? (progressHint(run.progress) ?? progressTitle(run.progress))
                : '正在准备导入…'}
            </span>
            {run.progress !== null && run.progress.step !== 'PREPARING' && (
              <button
                type="button"
                className="wf-insp-mini-btn"
                onClick={() => importCtrl.cancel()}
              >
                取消
              </button>
            )}
          </div>
        )}

        {note && (
          <div className="wf-insp-note is-warn" role="alert">
            <span>{note}</span>
            <button
              type="button"
              className="wf-insp-mini-btn"
              onClick={() => importCtrl.dismiss()}
            >
              关闭
            </button>
          </div>
        )}

        {result && resultStatus && (
          <div
            className={`wf-insp-note ${
              resultStatus === 'SUCCEEDED' ? 'is-ok' : resultStatus === 'PARTIAL' ? 'is-warn' : 'is-bad'
            }`}
            role={resultStatus === 'SUCCEEDED' ? 'status' : 'alert'}
            data-od-id="wf-comfy-import-result"
          >
            <span>
              <strong>{resultTitle(resultStatus)}：</strong>
              {result.message}
            </span>
            <button
              type="button"
              className="wf-insp-mini-btn"
              onClick={() => importCtrl.dismiss()}
            >
              关闭
            </button>
          </div>
        )}
      </RailSection>

      <RailSection title="导入" odId="wf-comfy-import-strip">
        <div className="wf-insp-list">
          <RailRow
            odId="wf-comfy-import-json"
            leading={<Icon name="file" size={14} />}
            title="导入工作流 JSON"
            disabled={!canImport}
            titleAttr={disabledHint ?? '选择单个 ComfyUI JSON 文件并打开'}
            chevron="push"
            onClick={() => {
              if (canImport) void importCtrl.start('JSON');
            }}
          />
          <RailRow
            odId="wf-comfy-import-package"
            leading={<Icon name="folder" size={14} />}
            title="导入完整工作流包"
            disabled={!canImport}
            titleAttr={disabledHint ?? '选择已导出的工作流文件夹导入到 ComfyUI'}
            chevron="push"
            onClick={() => {
              if (canImport) void importCtrl.start('PACKAGE');
            }}
          />
        </div>
      </RailSection>

      <RailSection title="管理">
        <div className="wf-insp-list">
          <RailRow
            odId="wf-rail-export"
            leading={<Icon name="download" size={14} />}
            title="工作流导出"
            chevron="expand"
            onClick={() => onOpenView('export')}
          />
          <RailRow
            odId="wf-rail-tpl"
            leading={<Icon name="layers" size={14} />}
            title="工作流模板"
            value={templateCount > 0 ? String(templateCount) : undefined}
            chevron="expand"
            onClick={() => onOpenView('tpl')}
          />
          <RailRow
            odId="wf-rail-rec"
            leading={<Icon name="clock" size={14} />}
            title="导出记录"
            value={recordCount > 0 ? String(recordCount) : undefined}
            chevron="expand"
            onClick={() => onOpenView('rec')}
          />
        </div>
      </RailSection>

      <RailSection
        title="执行队列"
        count={tasks.length}
        action={
          execStore ? (
            <button
              type="button"
              className="link-btn"
              onClick={() => void execStore.refresh()}
            >
              刷新
            </button>
          ) : undefined
        }
      >
        {!execStore ? (
          <p className="wf-insp-note" style={{ marginTop: 0 }}>
            ComfyUI 队列将在连接引擎后显示。
          </p>
        ) : tasks.length === 0 ? (
          <div className="wf-insp-list">
            {unitCount > 0 ? (
              <RailRow
                leading={<RailDot tone="idle" />}
                title="可生成的工作流"
                value={`${unitCount} 个单元`}
                chevron="push"
                onClick={() => stack.push({ kind: 'sources' })}
              />
            ) : (
              <p className="wf-insp-note" style={{ marginTop: 0 }}>
                暂无生成任务，导出工作流包后即可执行。
              </p>
            )}
          </div>
        ) : (
          <div className="wf-insp-list">
            {tasks.slice(0, 8).map((task) => {
              const tone =
                task.status === 'RUNNING'
                  ? 'accent'
                  : task.status === 'COMPLETED'
                    ? 'ok'
                    : task.status === 'FAILED'
                      ? 'bad'
                      : 'idle';
              const hint = runtimeHint(task);
              return (
                <RailRow
                  key={task.id}
                  leading={<RailDot tone={tone} pulse={task.status === 'RUNNING'} />}
                  title={task.name}
                  subtitle={hint ?? undefined}
                  value={task.statusLabel}
                  trailing={
                    task.canCancel ? (
                      <button
                        type="button"
                        className="wf-insp-mini-btn is-danger"
                        disabled={execState?.busy || readOnly}
                        onClick={() => void execStore.cancel(task.id)}
                      >
                        取消
                      </button>
                    ) : task.canRetry ? (
                      <button
                        type="button"
                        className="wf-insp-mini-btn"
                        disabled={execState?.busy || readOnly}
                        onClick={() => void execStore.retry(task.id)}
                      >
                        重试
                      </button>
                    ) : undefined
                  }
                  chevron="push"
                  onClick={() => {
                    void execStore.view(task.id);
                    stack.push({ kind: 'task-detail', taskId: task.id });
                  }}
                />
              );
            })}
            {unitCount > 0 && (
              <RailRow
                leading={<Icon name="plus" size={13} />}
                title="从已导出工作流新建生成"
                value={`${unitCount} 个单元`}
                chevron="push"
                onClick={() => stack.push({ kind: 'sources' })}
              />
            )}
          </div>
        )}
      </RailSection>
    </RailView>
  );
}
