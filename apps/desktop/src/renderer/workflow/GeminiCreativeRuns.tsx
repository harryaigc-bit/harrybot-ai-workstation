import { useState } from 'react';
import type { GeminiRunControl, GeminiRunPhase, GeminiRunStatus } from '../../shared/gemini-creative-run';

const phaseLabels: Record<GeminiRunPhase, string> = {
  foundation: '简介与世界观', cast: '角色建档', outline: '分场大纲', scene: '剧本正文',
  audit: '连戏审校', complete: '已完成',
};

export function GeminiCreativeRuns({ runs, disabled, control }: {
  readonly runs: readonly GeminiRunStatus[];
  readonly disabled: boolean;
  readonly control: (command: GeminiRunControl) => Promise<GeminiRunStatus>;
}): React.ReactElement | null {
  const [selected, setSelected] = useState('');
  const choices = runs.filter(({ status }) => status !== 'discarded');
  const job = choices.find(({ id }) => id === selected) ?? choices[0];
  if (!job) return null;
  return (
    <section aria-label="网页自动创作" className="wf-insp-list">
      {choices.length > 1 && <label>
        创作任务 <select value={job.id} onChange={(event) => setSelected(event.target.value)}>
          {choices.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
        </select>
      </label>}
      <RunControls key={job.id} job={job} disabled={disabled} control={control} />
    </section>
  );
}

function RunControls({ job, disabled, control }: {
  job: GeminiRunStatus; disabled: boolean;
  control: (command: GeminiRunControl) => Promise<GeminiRunStatus>;
}): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [sceneId, setSceneId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const written = job.scenes.filter(({ written: saved }) => saved);
  const blocked = disabled || busy;
  const stopped = job.status === 'stopped' || Boolean(job.recovery);
  async function run(command: GeminiRunControl): Promise<void> {
    if (blocked) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await control(command);
      if (command.action === 'note') {
        setNote('');
        setMessage('批注已保存，将随下一次领取的任务发出。');
      }
      if (command.action === 'resume') setMessage('任务可继续。请在 Gemini 中续跑此任务。');
      if (command.action === 'reconcile') setMessage('任务进度已同步。请继续任务，并在 Gemini 中补记已保存场次的连戏。');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '创作任务操作失败。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <b>{job.title}</b>
      {job.recovery ? <p className="wf-insp-note" role="status">
        已停止 · 草稿版本已变化。当前有 {job.recovery.outlinedScenes} 场大纲、{job.recovery.writtenScenes} 场正文。
        {job.recovery.revision === undefined ? ' 缺少可用于同步任务的保存回执。' : ''}
      </p> : <p className="wf-insp-note" role="status">
        {job.status === 'paused' ? '已暂停 · ' : ''}
        {job.stepLabel ?? phaseLabels[job.phase]} · 已保存 {job.completedScenes}/{job.sceneCount} 场
        {job.batchPaused ? ' · 本批已保存，等待在 Gemini 中确认续跑' : ''}
        {job.queuedNotes ? ' · 待发批注 ' + job.queuedNotes + ' 条' : ''}
      </p>}
      {job.auditNote && <p className="wf-insp-note">{job.auditNote}</p>}
      <div className="wf-cli-actions">
        {job.recovery?.revision !== undefined && <button type="button" className="btn btn-primary sm" disabled={blocked}
          onClick={() => {
            const revision = job.recovery?.revision;
            if (revision !== undefined && window.confirm('将当前草稿的大纲和已保存正文同步到此任务进度？现有稿件会保留，任务会暂停，待你确认后再继续。'))
              void run({ action: 'reconcile', jobId: job.id, expectedRevision: revision });
          }}>核对并同步进度</button>}
        {!stopped && job.status === 'active' && <button type="button" className="btn btn-secondary sm" disabled={blocked}
          onClick={() => void run({ action: 'pause', jobId: job.id })}>暂停</button>}
        {!stopped && job.status === 'paused' && <button type="button" className="btn btn-primary sm" disabled={blocked}
          onClick={() => void run({ action: 'resume', jobId: job.id })}>继续</button>}
        {!stopped && job.status !== 'active' && <button type="button" className="btn btn-secondary sm" disabled={blocked}
          onClick={() => {
            if (window.confirm('撤销《' + job.title + '》本轮生成的独立草稿？')) void run({ action: 'discard', jobId: job.id });
          }}>撤销本轮草稿</button>}
      </div>
      {!stopped && job.status !== 'done' && <form onSubmit={(event) => {
        event.preventDefault();
        if (note.trim()) void run({ action: 'note', jobId: job.id, text: note.trim() });
      }}>
        <label>下一步批注 <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} disabled={blocked} /></label>
        <button type="submit" className="btn btn-secondary sm" disabled={blocked || !note.trim()}>保存批注</button>
      </form>}
      {!stopped && job.status !== 'active' && written.length > 0 && <div className="wf-cli-actions">
        <label>重写场次 <select value={sceneId} onChange={(event) => setSceneId(event.target.value)} disabled={blocked}>
          <option value="">选择场次</option>
          {written.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
        </select></label>
        <button type="button" className="btn btn-secondary sm" disabled={blocked || !sceneId}
          onClick={() => void run({ action: 'redo', jobId: job.id, sceneId })}>加入重写</button>
      </div>}
      {message && <p className="wf-insp-note" role="status">{message}</p>}
      {error && <p className="wf-insp-note" role="alert">{error}</p>}
    </>
  );
}
