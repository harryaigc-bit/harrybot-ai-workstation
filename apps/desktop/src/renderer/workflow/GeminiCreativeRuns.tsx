import { useEffect, useState } from 'react';
import { GEMINI_STEP_WAIT_NOTICE_MS } from '../../shared/gemini-creative-run';
import type { GeminiRunControl, GeminiRunPhase, GeminiRunStatus } from '../../shared/gemini-creative-run';
import { ConfirmDialog } from '../shell/DialogKit';
import { creativeDriverLabels } from './CreativeAutoDialog';

const phases: readonly [GeminiRunPhase, string][] = [
  ['foundation', '简介与世界观'], ['cast', '角色建档'], ['outline', '分场大纲'],
  ['scene', '剧本正文'], ['audit', '连戏审校'],
];

function hasGeminiRunRecovery(job: GeminiRunStatus): boolean {
  return job.status === 'stopped' && job.recovery?.revision !== undefined;
}

export function GeminiCreativeRuns({ runs, group, disabled, control, onOpen, onResume, onTakeOver }: {
  readonly runs: readonly GeminiRunStatus[];
  readonly group: 'current' | 'history';
  readonly disabled: boolean;
  readonly control: (command: GeminiRunControl) => Promise<GeminiRunStatus>;
  readonly onOpen: (storyId: string) => void;
  readonly onResume?: (job: GeminiRunStatus) => Promise<GeminiRunStatus>;
  readonly onTakeOver?: (job: GeminiRunStatus) => void;
}): React.ReactElement | null {
  const active = group === 'current'
    ? runs.filter((job) => job.status === 'active' || job.status === 'paused' || hasGeminiRunRecovery(job)) : [];
  const history = group === 'history'
    ? runs.filter((job) => job.status === 'done' || (job.status === 'stopped' && !hasGeminiRunRecovery(job))) : [];
  if (!active.length && !history.length) return null;
  return (
    <>
      {active.length > 0 && <section className="wf-mcp-runs" aria-label="自动创作">
        <h2>自动创作任务</h2>
        {active.map((job) => <RunCard key={job.id} job={job} disabled={disabled} control={control} onOpen={onOpen}
          onResume={onResume} onTakeOver={onTakeOver} />)}
      </section>}
      {history.length > 0 && <details className="wf-mcp-runs wf-mcp-history">
        <summary>历史 / 已结束任务（{history.length}）</summary>
        {history.map((job) => <RunCard key={job.id} job={job} disabled={disabled} control={control} onOpen={onOpen} />)}
      </details>}
    </>
  );
}

function RunCard({ job, disabled, control, onOpen, onResume, onTakeOver }: {
  job: GeminiRunStatus;
  disabled: boolean;
  control: (command: GeminiRunControl) => Promise<GeminiRunStatus>;
  onOpen: (storyId: string) => void;
  onResume?: (job: GeminiRunStatus) => Promise<GeminiRunStatus>;
  onTakeOver?: (job: GeminiRunStatus) => void;
}): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [sceneId, setSceneId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [confirmDismiss, setConfirmDismiss] = useState(false);
  const [confirmRecovery, setConfirmRecovery] = useState(false);
  const [copyManually, setCopyManually] = useState(false);
  const [noticeForStep, setNoticeForStep] = useState<number>();
  const recovery = hasGeminiRunRecovery(job) ? job.recovery : undefined;
  const recoveryRevision = recovery?.revision;
  const stopped = job.status === 'stopped' || Boolean(job.recovery);
  const current = !stopped && (job.status === 'active' || job.status === 'paused');
  const paused = job.status === 'paused';
  const driver = job.driver && job.driver !== 'gemini_mcp' ? job.driver : undefined;
  const webWaiting = current && !paused && !driver;
  const waitingSince = webWaiting && !job.batchPaused ? job.waitingSince : undefined;
  const delayed = waitingSince !== undefined &&
    (noticeForStep === waitingSince || Date.now() - waitingSince >= GEMINI_STEP_WAIT_NOTICE_MS);
  useEffect(() => {
    if (waitingSince === undefined) return;
    const delay = waitingSince + GEMINI_STEP_WAIT_NOTICE_MS - Date.now();
    if (delay <= 0) return;
    const timer = window.setTimeout(() => setNoticeForStep(waitingSince), delay);
    return () => window.clearTimeout(timer);
  }, [waitingSince]);
  const blocked = disabled || busy;
  const normalizedPhase: GeminiRunPhase =
    job.phase === 'cast_skeleton' || job.phase === 'character_deepen' ? 'cast' : job.phase;
  const step = phases.findIndex(([id]) => id === normalizedPhase);
  const written = job.scenes.filter(({ written: saved }) => saved);
  const resumeInstruction = `继续《${job.title}》的 Gemini MCP 创作任务，任务 ID 为 ${job.id}。使用 gemini_creative_run 的 next 读取此任务的原断点。若返回批次检查点，使用返回的 continue 参数继续。只提交返回的当前步骤，沿用其 operationId，保留已保存的内容。`;

  async function copyResumeInstruction(): Promise<void> {
    setMessage('');
    setCopyManually(false);
    try {
      await navigator.clipboard.writeText(resumeInstruction);
      setMessage('续跑指令已复制。');
    } catch {
      setCopyManually(true);
    }
  }

  async function run(command: GeminiRunControl): Promise<void> {
    if (blocked) return;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      if (command.action === 'resume' && driver && onResume) await onResume(job);
      else await control(command);
      if (command.action === 'note') {
        setNote('');
        setMessage('批注已保存。');
      }
      if (command.action === 'resume' && !driver) setMessage('任务已恢复，等待 Gemini 领取原断点。');
      if (command.action === 'redo') {
        setSceneId('');
        setMessage('已加入重写队列。');
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '创作任务操作失败。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="wf-mcp-run-card">
      <header className="wf-mcp-panel-head">
        <div><strong>{job.title}</strong><span className="wf-mcp-status" data-status={webWaiting || recovery ? 'waiting' : current && !paused ? 'running' : 'done'}>
          {job.autoRunning && current && !paused && <span className="wf-mcp-pulse">● </span>}
          {recovery ? '待同步进度' : stopped ? '已结束' : !current ? '已完成' : paused ? '已暂停' : driver ? '运行中'
            : job.batchPaused ? '等待批次续跑' : delayed ? '长时间未提交' : '等待 Gemini 提交'}
        </span><span className="wf-mcp-status">{driver ? '全自动 · ' + creativeDriverLabels[driver] : 'Gemini MCP'}</span></div>
        <div className="wf-mcp-row-actions">
          {job.storyId && <button type="button" className="btn btn-secondary sm"
            onClick={() => onOpen(job.storyId!)}>打开作品</button>}
          {recovery && <button type="button" className="btn btn-secondary sm" disabled={blocked}
            onClick={() => setConfirmRecovery(true)}>核对并同步进度</button>}
          {webWaiting && <button type="button" className="btn btn-secondary sm" disabled={blocked}
            onClick={() => void copyResumeInstruction()}>复制 Gemini 续跑指令</button>}
          {current && <button type="button" className="btn btn-secondary sm" disabled={blocked || Boolean(paused && driver && !onResume)}
            onClick={() => void run({ action: paused ? 'resume' : 'pause', jobId: job.id })}>
            {paused ? driver ? '继续全自动跑' : '恢复供 Gemini 续跑' : '暂停'}
          </button>}
          {current && paused && !driver && onTakeOver && <button type="button" className="btn btn-secondary sm"
            disabled={blocked} onClick={() => onTakeOver(job)}>改由工作站全自动续跑</button>}
          <button type="button" className="btn btn-ghost sm" disabled={blocked}
            onClick={() => setConfirmDismiss(true)}>{current ? '结束追踪（保留草稿）' : '清除记录（保留草稿）'}</button>
        </div>
      </header>
      {recovery ? <p>作品版本已更新。已核对 {recovery.outlinedScenes} 场大纲、{recovery.writtenScenes} 场正文。</p>
        : stopped && <p>作品版本已变化，自动续写已结束。</p>}
      {job.lastError && <p className="wf-mcp-auto-error" role="alert">{job.lastError}</p>}
      {current && <>
        <ol className="wf-mcp-stages" aria-label="创作阶段">
          {phases.map(([id, label], index) => <li key={id} data-state={index < step ? 'done' : index === step ? 'current' : 'pending'}
            aria-current={index === step ? 'step' : undefined}>{label}</li>)}
        </ol>
        <div className="wf-mcp-scene-progress">
          <progress aria-label="已保存场次" max={Math.max(1, job.sceneCount)} value={job.completedScenes} />
          <span>{job.completedScenes} / {job.sceneCount} 场</span>
        </div>
        {job.stepLabel && <p>{job.stepLabel}</p>}
        {job.batchPaused && !driver && <p>本批已保存，等待 Gemini 续跑。</p>}
        {delayed && <p role="status">当前步骤超过 5 分钟没有新提交。原断点仍可续跑。</p>}
        {webWaiting && copyManually && <textarea className="textarea" rows={3} readOnly
          aria-label="Gemini 续跑指令" value={resumeInstruction} onFocus={(event) => event.currentTarget.select()} />}
        {job.auditNote && <p>{job.auditNote}</p>}
        <details className="wf-mcp-run-controls">
          <summary>导演批注与重写{job.queuedNotes ? ' · 待发 ' + job.queuedNotes : ''}</summary>
          <form onSubmit={(event) => {
            event.preventDefault();
            if (note.trim()) void run({ action: 'note', jobId: job.id, text: note.trim() });
          }}>
            <label>下一步批注 <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} disabled={blocked} /></label>
            <button type="submit" className="btn btn-secondary sm" disabled={blocked || !note.trim()}>保存批注</button>
          </form>
          {job.pendingNotes?.length ? <ul aria-label="已排队批注">
            {job.pendingNotes.map((item, index) => <li key={index}>{item}</li>)}
          </ul> : null}
          {paused && written.length > 0 && <div className="wf-mcp-row-actions">
            <label>重写场次 <select value={sceneId} onChange={(event) => setSceneId(event.target.value)} disabled={blocked}>
              <option value="">选择场次</option>
              {written.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
            </select></label>
            <button type="button" className="btn btn-secondary sm" disabled={blocked || !sceneId}
              onClick={() => void run({ action: 'redo', jobId: job.id, sceneId })}>加入重写</button>
          </div>}
        </details>
      </>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {confirmRecovery && recoveryRevision !== undefined && <ConfirmDialog title="同步已有创作进度"
        body="将按已核对的回执更新任务断点。已保存正文会保留。同步后可手动恢复任务。"
        okLabel="同步进度" okDisabled={disabled}
        onConfirm={() => control({ action: 'reconcile', jobId: job.id, expectedRevision: recoveryRevision })}
        onClose={() => setConfirmRecovery(false)} />}
      {confirmDismiss && <ConfirmDialog title={current ? '结束自动创作追踪' : '清除任务记录'}
        body="作品草稿和已保存内容会保留。" okLabel={current ? '结束追踪' : '清除记录'}
        onConfirm={() => control({ action: 'dismiss', jobId: job.id })} onClose={() => setConfirmDismiss(false)} />}
    </article>
  );
}
