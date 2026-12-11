import type { TelaJobView, TelaRuntimeStateView } from '@hairuibo/ipc-contracts';

const STEPS = [
  '申请 / 唤醒算力',
  '挂载云盘与同步模型',
  '启动 Tela 与隧道握手',
  'GPU 渲染',
  '校验入库',
] as const;
const STATUS_LABELS: Record<TelaJobView['status'], string> = {
  QUEUED: '排队',
  PREPARING: '准备',
  EXECUTING: '渲染',
  COLLECTING: '入库',
  SUCCEEDED: '完成',
  FAILED: '失败',
  CANCELLED: '已取消',
};
export function isActiveTelaJob(job: TelaJobView): boolean {
  return (
    job.status === 'QUEUED' ||
    job.status === 'PREPARING' ||
    job.status === 'EXECUTING' ||
    job.status === 'COLLECTING'
  );
}
function pipelineProgress(state: TelaRuntimeStateView | null, job: TelaJobView | null): number {
  if (job?.status === 'SUCCEEDED') {
    return STEPS.length;
  }
  if (job?.status === 'COLLECTING') {
    return 4;
  }
  if (job?.status === 'EXECUTING' || state?.stage === 'READY') {
    return 3;
  }
  if (state?.stage === 'STARTING_SERVER' || state?.stage === 'STARTING_TUNNEL') {
    return 2;
  }
  if (state?.stage === 'WAITING_DRIVE_AUTH' || state?.stage === 'SYNCING_MODELS') {
    return 1;
  }
  return 0;
}

export function TelaPipeline({
  jobs,
  state,
  selectedJobId,
  readOnly,
  pending,
  onSelect,
  onCancel,
  onRetry,
}: {
  readonly jobs: readonly TelaJobView[];
  readonly state: TelaRuntimeStateView | null;
  readonly selectedJobId: string | null;
  readonly readOnly: boolean;
  readonly pending: boolean;
  readonly onSelect: (job: TelaJobView) => void;
  readonly onCancel: (job: TelaJobView) => void;
  readonly onRetry: (job: TelaJobView) => void;
}): React.ReactElement {
  const selected = jobs.find((job) => job.jobId === selectedJobId);
  const active = jobs.find((job) => isActiveTelaJob(job) && job.status !== 'QUEUED');
  const finished = jobs.find((job) => job.result);
  const monitor = selected?.result ? selected : finished;
  const stageJob = active ?? selected ?? jobs[0] ?? null;
  const step = pipelineProgress(state, stageJob);
  return (
    <aside className="tela-side">
      <section className="tela-card">
        <h3>成片监视器</h3>
        <div className="tela-monitor">
          {monitor?.result ? (
            <video
              controls
              playsInline
              preload="metadata"
              key={monitor.result.assetVersionId}
              aria-label={monitor.label}
              src={`hairuibo-asset://asset/${encodeURIComponent(monitor.projectId)}/${encodeURIComponent(monitor.result.assetId)}/${encodeURIComponent(monitor.result.assetVersionId)}`}
            />
          ) : (
            <p>生成的视频会在这里播放</p>
          )}
        </div>
        {monitor?.result && (
          <div className="tela-badges">
            <span>{monitor.label}</span>
            <span>
              {monitor.width}×{monitor.height}
            </span>
            <span>{monitor.frames} 帧 · 24fps</span>
            <span>{monitor.result.hasAudio ? '含音轨' : '静音'}</span>
          </div>
        )}
      </section>
      <section className="tela-card">
        <h3>运行进度</h3>
        <ol className="tela-steps">
          {STEPS.map((name, index) => (
            <li
              key={name}
              data-done={index < step}
              aria-current={index === step ? 'step' : undefined}
            >
              <span>{index < step ? '✓' : index + 1}</span>
              {name}
            </li>
          ))}
        </ol>
        <p className="tela-stage" aria-live="polite">
          {stageJob?.stageLabel ?? state?.stageLabel ?? '等待初始化'}
        </p>
        {stageJob && stageJob.progressPercent !== null && isActiveTelaJob(stageJob) && (
          <progress max={100} value={stageJob.progressPercent} aria-label="GPU 渲染进度" />
        )}
        {!!state?.logs.length && (
          <details className="tela-logs">
            <summary>运行日志</summary>
            <ul>
              {state.logs.slice(-50).map((log) => (
                <li key={log.id} data-level={log.level}>
                  <time>{new Date(log.at).toLocaleTimeString()}</time> {log.text}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
      <section className="tela-card">
        <h3>任务队列</h3>
        {jobs.length === 0 ? (
          <p className="tela-muted">本项目暂无 Tela 任务。</p>
        ) : (
          <ul className="tela-job-list">
            {jobs.map((job) => (
              <li key={job.jobId}>
                <div className="tela-job-summary">
                  <strong>{job.label}</strong>
                  <span>
                    {STATUS_LABELS[job.status]} · {job.backend === 'COLAB' ? 'Colab' : '本地'}
                  </span>
                </div>
                <p>
                  {job.cancelRequested && isActiveTelaJob(job)
                    ? 'GPU 正在渲染当前镜头，完成后会自动清理，保留现有样片。'
                    : (job.errorMessage ?? job.stageLabel)}
                </p>
                {job.result && (
                  <button type="button" className="link-btn" onClick={() => onSelect(job)}>
                    监看
                  </button>
                )}
                {isActiveTelaJob(job) && (
                  <button
                    type="button"
                    className="link-btn"
                    disabled={readOnly || pending || job.cancelRequested}
                    onClick={() => onCancel(job)}
                  >
                    {job.cancelRequested ? '等待结束' : '取消'}
                  </button>
                )}
                {(job.status === 'FAILED' || job.status === 'CANCELLED') && (
                  <button
                    type="button"
                    className="link-btn"
                    disabled={readOnly || pending}
                    onClick={() => onRetry(job)}
                  >
                    重试
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}
