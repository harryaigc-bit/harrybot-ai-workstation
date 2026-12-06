import { useEffect, useState } from 'react';
import type { AgentStatus } from '../../shared/agent';
import { Dialog } from './Dialog';
import { useFeedback } from './FeedbackProvider';
import type { ShellProject } from './shell-types';

export function GeminiMcpApprovalDialog({ project, onOpenSettings }: {
  project: ShellProject | null;
  onOpenSettings(): void;
}): React.ReactElement | null {
  const api = window.hairuiboAgent;
  const { toast } = useFeedback();
  const [config, setConfig] = useState<AgentStatus['geminiMcp']>();
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(new Set());
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!api?.approveGeminiMcp) return;
    let active = true;
    let changed = false;
    const off = api.onSettingsChanged?.((update) => {
      if (Object.hasOwn(update, 'geminiMcp')) {
        changed = true;
        setNow(Date.now());
        setConfig(update.geminiMcp);
      }
    });
    void api.status().then((status) => {
      if (active && !changed) {
        setNow(Date.now());
        setConfig(status.geminiMcp);
      }
    }).catch(() => undefined);
    return () => { active = false; off?.(); };
  }, [api]);
  const approvals = config?.running ? config.approvals : undefined;
  useEffect(() => {
    if (!approvals?.length) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [approvals]);
  if (!api?.approveGeminiMcp || !config?.running) return null;
  const request = approvals?.find(({ id, expiresAt }) => !ignored.has(id) && expiresAt > now);
  if (!request) return null;
  const matchesProject = project?.projectId === config.projectId;
  const ignore = () => {
    setIgnored((previous) => new Set([...previous, request.id]));
    setProblem('');
  };
  return (
    <Dialog title="收到 Gemini 连接授权请求" dataOdId="gemini-global-approval" busy={busy} onClose={ignore}
      footer={<>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={ignore}>忽略本次</button>
        {matchesProject ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => {
          setBusy(true);
          setProblem('');
          void api.approveGeminiMcp!(request.id).then((status) => {
            setConfig(status.geminiMcp);
            toast('已确认授权，请切回浏览器等待自动返回 Gemini');
          }).catch((error: unknown) => {
            setProblem(error instanceof Error ? error.message : '未能确认授权，请重试。');
          }).finally(() => setBusy(false));
        }}>确认允许连接</button> : <button type="button" className="btn btn-primary" disabled={busy}
          onClick={() => { ignore(); onOpenSettings(); }}>切换到设置查看</button>}
      </>}
    >
      <p>请核对浏览器页面上的 6 位编号，确认是本人操作后再允许连接。</p>
      <code className="gmcp-approval-code">{request.id.slice(-6)}</code>
      <small>剩余 {Math.ceil((request.expiresAt - now) / 1000)}s</small>
      <p>{matchesProject ? '授权项目 · ' + (project?.name ?? '当前项目') : '此请求绑定在另一个项目，请先切换到已授权的项目。'}</p>
      <p>{config.production ? '授权范围包含文字创作、提示词、图片和声纹生成。' : '授权范围为文字创作。'}</p>
      {problem && <p role="alert">{problem}</p>}
    </Dialog>
  );
}
