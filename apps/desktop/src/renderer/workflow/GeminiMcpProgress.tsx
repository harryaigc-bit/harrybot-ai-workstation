import { useEffect, useState } from 'react';
import type { GeminiMcpActivity, GeminiMcpActivityEntry } from '../../shared/gemini-mcp-activity';
import { openInWritingDesk } from '../portfolio/overview/jump-to-writing';
import { ExchangeDialog } from '../writing-desk/creative-pack/ExchangeDialog';
import { RailDot, RailRow, RailSection } from './RailStack';
import { useWorkflow } from './WorkflowProvider';
import { GeminiCreativeRuns } from './GeminiCreativeRuns';

const labels: Record<GeminiMcpActivityEntry['status'], string> = {
  running: '处理中', done: '调用完成', failed: '调用失败', review: '待审修订', saved: '已写入作品',
  partial: '部分已写入', reported: '进行中',
};
const tones = { running: 'warn', done: 'idle', failed: 'bad', review: 'warn', saved: 'ok', partial: 'warn', reported: 'idle' } as const;
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function GeminiMcpProgress(): React.ReactElement | null {
  const { project, readOnly, navigate } = useWorkflow();
  const projectId = project?.projectId;
  const api = window.hairuiboAgent;
  const [snapshot, setSnapshot] = useState<{ projectId: string; activity: GeminiMcpActivity | null }>();
  const [candidate, setCandidate] = useState<{ projectId: string; storyId: string; id: string; archived?: boolean }>();
  const [problem, setProblem] = useState('');
  const activity = snapshot?.projectId === projectId ? snapshot?.activity : null;

  useEffect(() => {
    if (!projectId || !api?.geminiActivity) return;
    let revision = 0;
    let active = true;
    const refresh = (): void => {
      const requested = ++revision;
      void api.geminiActivity!(projectId).then((next) => {
        if (active && requested === revision) setSnapshot({ projectId, activity: next });
      }).catch(() => {
        if (active && requested === revision) setSnapshot({ projectId, activity: null });
      });
    };
    const offActivity = api.onGeminiActivityChanged?.((id) => { if (id === projectId) refresh(); });
    const offSettings = api.onSettingsChanged?.((change) => { if (Object.hasOwn(change, 'geminiMcp')) refresh(); });
    const offCreative = api.onCreativeChanged?.((change) => {
      if (change.projectId === projectId &&
          ['importGeminiReply', 'removeCreativeCandidate'].includes(change.action)) refresh();
    });
    refresh();
    return () => { active = false; offActivity?.(); offSettings?.(); offCreative?.(); };
  }, [api, projectId]);

  if (!projectId || !activity) return null;
  const currentCandidate = candidate?.projectId === projectId ? candidate : undefined;
  return (
    <RailSection title="Gemini MCP 协作进度" odId="wf-rail-gemini-progress">
      {activity.state === 'offline' && <p className="wf-insp-note">MCP 服务未启动。</p>}
      {activity.state === 'waiting-for-link' && <p className="wf-insp-note">等待 Gemini 完成授权。</p>}
      {activity.state === 'linked' && <p className="wf-insp-note">
        {activity.entries.some(({ status }) => status === 'running')
          ? '工作站正在处理 Gemini 发来的请求。'
          : '等待 Gemini 发来请求。下方仅显示工作站收到的调用和写入结果。'}
      </p>}
      {activity.runs?.length && api?.controlGeminiRun ? (
        <GeminiCreativeRuns runs={activity.runs} disabled={readOnly} control={(command) => api.controlGeminiRun!(projectId, command)} />
      ) : null}
      <div className="wf-insp-list">
        {activity.entries.map((entry) => {
          const storyId = entry.storyId;
          const revisionId = entry.revisionId ?? entry.candidateId;
          const action = storyId && revisionId ? () => setCandidate({
            projectId, storyId, id: revisionId, archived: Boolean(entry.revisionId),
          }) :
            storyId && entry.status === 'saved' ? () => {
              setProblem('');
              const tab = entry.details[0]?.includes('分场剧本') ? 'script' : 'story';
              void openInWritingDesk(projectId, storyId, undefined, tab)
                .then((route) => navigate('writing', route), () => setProblem('暂时无法打开作品。'));
            } : undefined;
          return (
            <RailRow key={entry.id}
              className="wf-gemini-activity-row"
              leading={<RailDot tone={tones[entry.status]} />}
              title={`${labels[entry.status]} · ${entry.title}`}
              titleAttr={revisionId ? `查看《${entry.title}》的修订记录` : undefined}
              subtitle={[`${clock.format(new Date(entry.updatedAt))}`, ...entry.details].join(' · ')}
              chevron={action ? 'push' : undefined}
              onClick={action}
            />
          );
        })}
      </div>
      {problem && <p role="alert" className="wf-insp-note">{problem}</p>}
      {currentCandidate && (
        <ExchangeDialog projectId={projectId} mode="import" readOnly={readOnly}
          initialCandidate={currentCandidate} onClose={() => setCandidate(undefined)}
          onSaved={() => setCandidate(undefined)} />
      )}
    </RailSection>
  );
}
