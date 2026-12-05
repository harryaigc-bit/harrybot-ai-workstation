import { useEffect, useRef, useState } from 'react';
import { CREATIVE_STAGES, type CreativeFlowStatus, type CreativeStageId } from '../../../shared/creative-flow';
import type { HairuiboExchangeApi } from '../../../shared/gemini-exchange';
import { flushAssistantWriting } from '../../codex/page-context';
import { Dialog } from '../../shell/Dialog';
import { describeIpcError } from '../../shell/ipc-error';
import './exchange-dialog.css';

const STAGE_STATUS_TEXT: Readonly<Record<string, string>> = {
  PENDING: '待运行',
  SIMULATED: '已校验',
  FAILED: '未完成',
  CANCELLED: '已取消',
  SKIPPED: '已跳过',
};

export function CreativeFlowDialog({ api, storyId, onClose }: {
  readonly api: HairuiboExchangeApi;
  readonly storyId: string;
  readonly onClose: () => void;
}): React.ReactElement {
  const [flow, setFlow] = useState<CreativeFlowStatus | null>(null);
  const [stage, setStage] = useState<CreativeStageId>('C18');
  const [busy, setBusy] = useState<'probe' | 'flow' | null>(null);
  const [error, setError] = useState('');
  const [probe, setProbe] = useState('');
  const mounted = useRef(true);
  const pending = useRef(false);

  useEffect(() => {
    mounted.current = true;
    let live = true;
    void api.flowStatus(storyId).then((status) => {
      if (live) setFlow(status);
    }).catch((failure) => { if (live) setError(describeIpcError(failure)); });
    return () => {
      live = false;
      mounted.current = false;
    };
  }, [api, storyId]);

  const run = async (kind: 'probe' | 'flow', action: () => Promise<void>): Promise<void> => {
    if (pending.current) return;
    pending.current = true;
    setBusy(kind);
    setError('');
    try {
      await action();
    } catch (failure) {
      if (mounted.current) setError(describeIpcError(failure));
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(null);
    }
  };
  const current = flow?.stages.find(({ id }) => id === stage);
  return (
    <Dialog title="创作流程空跑检测" wide dismissible busy={busy !== null} onClose={onClose} dataOdId="creative-flow"
      footer={<>
        <button type="button" className="btn btn-secondary" disabled={busy !== null} onClick={onClose}>关闭</button>
        <button type="button" className="btn btn-secondary" disabled={busy !== null} onClick={() => void run('probe', async () => {
          const result = await api.probeCreativeCli();
          if (mounted.current) setProbe('agycli ' + result.version + ' · 启动已验证');
        })}>检测 agycli</button>
        {busy === 'flow' || flow?.running
          ? <button type="button" className="btn btn-secondary" onClick={() => {
            void api.cancelFlow(storyId)
              .then(() => api.flowStatus(storyId))
              .then((status) => { if (mounted.current) setFlow(status); })
              .catch((failure) => { if (mounted.current) setError(describeIpcError(failure)); });
          }}>停止空跑</button>
          : <button type="button" className="btn btn-primary" disabled={!flow || busy !== null} onClick={() => void run('flow', async () => {
            await flushAssistantWriting();
            const next = await api.runFlow(storyId, stage);
            if (mounted.current) setFlow(next);
          })}>{stage === 'C18' ? '空跑全流程' : '空跑至 ' + stage}</button>}
      </>}>
      {probe && <p role="status" className="exchange-banner ok">{probe}。各阶段使用固定夹具。</p>}
      {error && <p role="alert" className="exchange-banner bad">{error}</p>}
      {flow ? <div className="exchange-form">
        <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
          输入修订 {flow.baseRevision} · {flow.platform === 'SHORT_DRAMA' ? '短剧台' : '电影台'} · 内核 {flow.coreVersion} · 知识 {flow.knowledgeVersion}
        </p>
        {flow.stale && <p role="status" className="exchange-banner warn">作品已有新修订，重新空跑会刷新阶段记录。</p>}
        <div className="creative-flow-stages" aria-label="创作阶段">
          {CREATIVE_STAGES.map(([id, label]) => {
            const st = flow.stages.find((row) => row.id === id)?.status ?? 'PENDING';
            return (
              <button key={id} type="button" className={'btn sm ' + (stage === id ? 'btn-primary' : 'btn-secondary')}
                aria-pressed={stage === id} onClick={() => setStage(id)}>
                <span>{id} {label}</span>
                <small>{STAGE_STATUS_TEXT[st] ?? st}</small>
              </button>
            );
          })}
        </div>
        {current && <dl className="creative-flow-detail">
          <dt>输入引用</dt><dd>{current.inputs.join('、') || '未提供'}</dd>
          <dt>知识规则</dt><dd>{current.knowledgeIds.join('、') || '无'}</dd>
          <dt>占位产物</dt><dd>{current.artifact ?? '待运行'}</dd>
          <dt>缺项</dt><dd>{current.gaps.join('、') || '无'}</dd>
        </dl>}
      </div> : !error && <p role="status">正在读取作品版本…</p>}
    </Dialog>
  );
}
