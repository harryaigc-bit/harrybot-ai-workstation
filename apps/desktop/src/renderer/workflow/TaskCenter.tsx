import { useEffect, useMemo, useState } from 'react';
import type { ExecutionDetailView } from '@hairuibo/ipc-contracts';
import { AssetMedia } from '../characters/AssetMedia';
import { TasksTab } from '../comfy-overlay/panel/TasksTab';
import { ExecutionStore } from '../execution/execution-store';
import {
  requestPortfolioTargetHandoff,
  requestPromptTargetHandoff,
} from '../prompt-workspace/prompt-handoff';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import type { LocalTaskStatus } from '../shell/workflow-task-events';
import { ProductionPreparation } from './ProductionPreparation';
import { GeminiMcpPanel, useGeminiActivity } from './GeminiMcpProgress';
import { useWorkflow } from './WorkflowProvider';
import { useWorkflowTasks } from './use-workflow-tasks';
import { taskStatusLabels, type TaskKind, type WorkflowTaskRow } from './workflow-tasks';
import '../comfy-overlay/panel/panel-design.css';
import './task-center.css';

const KINDS = [
  { id: 'prompt', label: '提示词', icon: 'prompt' },
  { id: 'video', label: '视频', icon: 'film' },
  { id: 'image', label: '图片', icon: 'image' },
] as const;
const DATE = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

function timestamp(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? DATE.format(date) : '—';
}

function EmbeddedExecutionPanel(): React.ReactElement {
  const canExecute =
    typeof window.hairuiboAPI?.execution?.LIST === 'function' &&
    typeof window.hairuiboAPI?.execution?.SOURCES === 'function' &&
    typeof window.hairuiboAPI?.getCurrentProjectContext === 'function';
  const store = useMemo(
    () => (canExecute ? new ExecutionStore(window.hairuiboAPI) : null),
    [canExecute],
  );
  useEffect(() => {
    if (!store) return undefined;
    void store.init();
    return () => store.dispose();
  }, [store]);

  if (!store) {
    return (
      <div className="wf-task-empty" data-od-id="wf-execution-unavailable">
        <Icon name="workflow" size={25} />
        <strong>当前环境暂不支持执行队列</strong>
      </div>
    );
  }
  return (
    <div className="ovp wf-ovp-embed" data-od-id="wf-execution-panel">
      <TasksTab store={store} />
    </div>
  );
}

export function TaskCenter(): React.ReactElement {
  const { project, active, navigate, setView, taskSection: section, setTaskSection: setSection } = useWorkflow();
  const mcp = useGeminiActivity(active);
  const attention = mcp?.entries.some(({ status }) => status === 'review' || status === 'partial')
    ? 'review' : mcp?.entries.some(({ status }) => status === 'running') ||
      mcp?.runs?.some(({ status, autoRunning }) => status === 'active' && autoRunning) ? 'running' :
        mcp?.runs?.some(({ status, driver }) => status === 'active' && (!driver || driver === 'gemini_mcp')) ? 'waiting' : undefined;
  const feed = useWorkflowTasks(project, active && section === 'activity');
  const [kind, setKind] = useState<TaskKind | 'all'>('all');
  const [status, setStatus] = useState<LocalTaskStatus | 'all'>('all');
  const [limit, setLimit] = useState(30);
  const [selected, setSelected] = useState<string | null>(null);
  const selectedTask = active ? feed.rows.find((row) => row.id === selected) : null;
  const matches = useMemo(
    () =>
      feed.rows.filter(
        (row) =>
          (kind === 'all' || row.kind === kind) && (status === 'all' || row.status === status),
      ),
    [feed.rows, kind, status],
  );
  const counts = useMemo(
    () =>
      KINDS.map((category) => {
        const rows = feed.rows.filter((row) => row.kind === category.id);
        return {
          ...category,
          total: rows.length,
          running: rows.filter((row) => row.status === 'running').length,
          pending: rows.filter((row) => row.status === 'pending').length,
        };
      }),
    [feed.rows],
  );

  function openSource(task: WorkflowTaskRow): void {
    if (task.kind === 'prompt') {
      const script = task.script;
      const unit = script?.portfolioUnit;
      const route =
        project && script && unit
          ? requestPromptTargetHandoff({
              projectId: project.projectId,
              workId: script.storyId,
              divisionId: unit.id,
              divisionKind: unit.kind,
              ...(script.portfolioSegmentId ? { segmentId: script.portfolioSegmentId } : {}),
            })
          : undefined;
      navigate('prompts', route);
    } else if (task.scene && project) {
      navigate(
        'portfolio',
        requestPortfolioTargetHandoff({
          projectId: project.projectId,
          ...task.scene,
        }),
      );
    } else if (task.executionId) navigate('comfyui');
    else navigate(task.imageId ? 'database' : 'characters');
  }

  return (
    <div className="wf-tasks" data-od-id="wf-task-center">
      <header className="wf-page-head wf-tasks-page-head is-two-row">
        <div className="wf-tasks-head-top">
          <div className="wf-page-head-main">
            <div className="wf-page-head-title">
              <h1>任务中心</h1>
              {project?.name && <span className="wf-head-pill">{project.name}</span>}
            </div>
            <p>统筹剧本与素材制作准备、AI 生成运行记录及 ComfyUI 生成任务队列</p>
          </div>
          <div className="wf-tasks-actions">
            <button
              className="btn btn-secondary sm"
              type="button"
              onClick={() => setView('colab')}
            >
              <Icon name="cube" size={14} /> Colab 算力
            </button>
            <button
              className="btn btn-secondary sm"
              type="button"
              onClick={() => navigate('comfyui')}
            >
              <Icon name="monitor" size={14} /> 打开 ComfyUI
            </button>
          </div>
        </div>
        <div className="wf-tasks-head-nav">
          <div className="wf-underline-tabs" role="tablist" aria-label="任务视图">
            <button
              type="button"
              role="tab"
              aria-selected={section === 'overview'}
              data-od-id="wf-task-tab-overview"
              onClick={() => setSection('overview')}
            >
              生视频准备
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'activity'}
              onClick={() => setSection('activity')}
            >
              运行记录
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'execution'}
              data-od-id="wf-task-tab-execution"
              onClick={() => setSection('execution')}
            >
              ComfyUI 生成任务
            </button>
            <button type="button" role="tab" aria-selected={section === 'mcp'}
              data-od-id="wf-task-tab-mcp" onClick={() => setSection('mcp')}>
              MCP 协作 {attention && <span className="wf-mcp-tab-dot" data-status={attention}
                aria-label={attention === 'review' ? '有待审修订' : attention === 'waiting' ? '等待 Gemini' : '运行中'} />}
            </button>
          </div>
          {section === 'activity' && (
            <button
              className="btn btn-secondary sm"
              type="button"
              onClick={feed.refresh}
              disabled={!project}
            >
              <Icon name="refresh" size={14} /> 刷新
            </button>
          )}
        </div>
      </header>
      <div className="wf-tasks-scroll">
        <div className="wf-tasks-content">
        {section === 'overview' && <ProductionPreparation />}
        {section === 'execution' && <EmbeddedExecutionPanel />}
        {section === 'mcp' && <GeminiMcpPanel activity={mcp} />}
        {section === 'activity' && (
          <>
        <div className="wf-task-filter-strip" role="group" aria-label="按任务类型查看">
          <button
            type="button"
            className="wf-task-filter-chip"
            aria-pressed={kind === 'all'}
            onClick={() => {
              setKind('all');
              setLimit(30);
            }}
          >
            <span>全部任务</span>
            <strong>{feed.rows.length}</strong>
          </button>
          {counts.map((category) => (
            <button
              className="wf-task-filter-chip"
              key={category.id}
              type="button"
              aria-pressed={kind === category.id}
              data-od-id={`wf-task-filter-${category.id}`}
              onClick={() => {
                setKind(category.id);
                setLimit(30);
              }}
            >
              <span className="wf-task-chip-ico" data-kind={category.id}>
                <Icon name={category.icon} size={14} />
              </span>
              <span>{category.label}任务</span>
              <strong>{category.total}</strong>
              {(category.running > 0 || category.pending > 0) && (
                <small>
                  {category.running > 0 ? `${category.running} 进行中` : ''}
                  {category.running > 0 && category.pending > 0 ? ' · ' : ''}
                  {category.pending > 0 ? `${category.pending} 待生成` : ''}
                </small>
              )}
            </button>
          ))}
        </div>

        {(feed.errors.execution || feed.errors.images) && (
          <p className="wf-task-warning" role="status">
            部分任务暂时无法更新。可点击「刷新」重试。
          </p>
        )}
        <section className="wf-task-queue" aria-label="生成任务列表">
          <div className="wf-task-toolbar">
            <div>
              <button
                type="button"
                className="wf-task-all"
                aria-pressed={kind === 'all'}
                onClick={() => {
                  setKind('all');
                  setLimit(30);
                }}
              >
                全部任务
              </button>
              <span className="wf-task-total">{matches.length} 条</span>
            </div>
            <select
              aria-label="任务状态"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as typeof status);
                setLimit(30);
              }}
            >
              <option value="all">全部状态</option>
              {Object.entries(taskStatusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {matches.length > 0 ? (
            <div className="wf-task-scroll">
              <table className="wf-task-table">
                <thead>
                  <tr>
                    <th>任务</th>
                    <th>状态</th>
                    <th>执行阶段</th>
                    <th>更新时间</th>
                    <th>
                      <span className="wf-visually-hidden">操作</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {matches.slice(0, limit).map((task) => {
                    const category = KINDS.find((item) => item.id === task.kind)!;
                    return (
                      <tr
                        key={task.id}
                        data-od-id="wf-task-row"
                        data-kind={task.kind}
                        data-status={task.status}
                      >
                        <td>
                          <div className="wf-task-name">
                            <span className="wf-task-kind-icon" data-kind={task.kind}>
                              <Icon name={category.icon} size={16} />
                            </span>
                            <div>
                              <strong>{task.title}</strong>
                              <small>{task.origin}</small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <TaskStatus task={task} />
                        </td>
                        <td className="wf-task-phase">{task.detail || '—'}</td>
                        <td>
                          <time dateTime={task.updatedAt}>{timestamp(task.updatedAt)}</time>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-secondary sm"
                            onClick={() => setSelected(task.id)}
                          >
                            {task.media || task.imageId ? '查看结果' : '详情'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="wf-task-empty">
              <Icon name="workflow" size={25} />
              <strong>
                {!project ? '请先打开项目' : feed.reading ? '正在读取任务…' : '暂无符合条件的任务'}
              </strong>
              {project && !feed.reading && kind === 'all' && status === 'all' && (
                <div className="wf-tasks-actions">
                  <button
                    className="btn btn-secondary sm"
                    type="button"
                    onClick={() => navigate('prompts')}
                  >
                    打开提示词
                  </button>
                  <button
                    className="btn btn-secondary sm"
                    type="button"
                    onClick={() => navigate('portfolio')}
                  >
                    打开作品集
                  </button>
                </div>
              )}
            </div>
          )}
          {(matches.length > limit || feed.hasMore) && (
            <div className="wf-task-more">
              {matches.length > limit && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  onClick={() => setLimit(limit + 30)}
                >
                  显示更多任务
                </button>
              )}
              {feed.hasMore && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  onClick={feed.more}
                  disabled={feed.reading}
                >
                  读取更多执行记录
                </button>
              )}
            </div>
          )}
        </section>
          </>
        )}
        </div>
      </div>
      {selectedTask && project && (
        <TaskDetails
          key={selectedTask.id}
          task={selectedTask}
          projectId={project.projectId}
          sessionId={project.sessionId}
          onClose={() => setSelected(null)}
          onSource={() => {
            setSelected(null);
            openSource(selectedTask);
          }}
        />
      )}
    </div>
  );
}

function TaskStatus({ task }: { task: WorkflowTaskRow }): React.ReactElement {
  return (
    <span className="wf-task-status" data-status={task.status}>
      <i aria-hidden="true" />
      {taskStatusLabels[task.status] ?? '待更新'}
    </span>
  );
}

function TaskDetails({
  task,
  projectId,
  sessionId,
  onClose,
  onSource,
}: {
  task: WorkflowTaskRow;
  projectId: string;
  sessionId: string;
  onClose: () => void;
  onSource: () => void;
}): React.ReactElement {
  const [resolved, setResolved] = useState<{ versionId: string; mimeType: string } | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [execution, setExecution] = useState<ExecutionDetailView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const mediaId = task.media?.assetId;
  const versionId = task.media?.versionId;
  const imageId = task.imageId;
  const imageApi = task.imageProvider === 'ollama' ? window.hairuiboOllama : window.hairuiboCodex;
  const executionId = task.executionId;
  useEffect(() => {
    let current = true;
    const fail = (): void => {
      if (current) setProblem('任务结果不可用，请返回来源查看。');
    };
    if (mediaId && !versionId) {
      void window.hairuiboAPI.getAsset({ projectId, assetId: mediaId }).then((asset) => {
        if (!current) return;
        if (asset.currentVersionId)
          setResolved({ versionId: asset.currentVersionId, mimeType: asset.mimeType });
        else fail();
      }, fail);
    }
    if (imageId && imageApi) {
      void imageApi.image(imageId, projectId).then((url) => {
        if (!current) return;
        if (/^data:image\/(?:png|jpeg|webp|gif);base64,/iu.test(url)) setImage(url);
        else fail();
      }, fail);
    }
    if (executionId && window.hairuiboAPI.execution) {
      void window.hairuiboAPI.execution
        .DETAIL({ projectId, sessionId, taskId: executionId })
        .then((view) => {
          if (current) setExecution(view);
        }, fail);
    }
    return () => {
      current = false;
    };
  }, [projectId, sessionId, mediaId, versionId, imageId, imageApi, executionId]);
  const availableVersion = task.media?.versionId ?? resolved?.versionId;
  return (
    <Dialog
      title={task.title}
      wide
      dismissible
      onClose={onClose}
      dataOdId="wf-task-details"
      footer={
        <>
          {(!task.imageId || task.media) && (
            <button type="button" className="btn btn-secondary" onClick={onSource}>
              打开来源
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={onClose}>
            关闭
          </button>
        </>
      }
    >
      <div className="wf-task-detail">
        <p>
          <TaskStatus task={task} />{' '}
          <span>
            {task.origin} · {timestamp(task.updatedAt)}
          </span>
        </p>
        <p>{task.detail}</p>
        {problem && <p role="alert">{problem}</p>}
        {image && <img src={image} alt={task.title} />}
        {mediaId && availableVersion && (
          <AssetMedia
            projectId={projectId}
            label={task.title}
            controls
            asset={{
              assetId: mediaId,
              versionId: availableVersion,
              mimeType: task.media?.mimeType ?? resolved?.mimeType ?? '',
            }}
          />
        )}
        {execution?.results.map((result) => (
          <button
            key={result.id}
            type="button"
            className="btn btn-secondary sm"
            disabled={!result.available}
            onClick={() =>
              void window.hairuiboAPI.execution
                .OPEN_RESULT({
                  projectId,
                  sessionId,
                  taskId: execution.task.id,
                  resultId: result.id,
                })
                .catch(() => setProblem('无法打开结果文件。'))
            }
          >
            打开 {result.fileName}
          </button>
        ))}
      </div>
    </Dialog>
  );
}
