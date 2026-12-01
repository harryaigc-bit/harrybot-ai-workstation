import { useEffect, useState } from 'react';
import type { AssistantProvider, CodexView } from '../../shared/codex';
import { notifyWorkflowTasks, onWorkflowTasks } from '../shell/workflow-task-events';

export const bareCreativeRequest = /^(?:你好[，, ]*)?(?:请|能|可以)?(?:你)?(?:帮我|给我|替我|我想|我要|我们来)?(?:开始|做|写|创作|策划|准备|生成|制作)(?:一下|一个|一部|一份)?(?:剧本|电影|短剧|短片|故事|创作)(?:吧|吗|好吗)?[。！!？?]*$/u;

export function shouldOpenCreativeBrief(text: string): boolean {
  if (bareCreativeRequest.test(text)) return true;
  if (/^(?:先)?(?:不要|不用|别|只想|只需要|仅需)|^(?:能否|可以)?(?:解释|介绍|比较|检查|审查|总结|翻译)|^(?:如何|怎么|为什么)/u.test(text)) return false;
  const clauses = text.split(/[，。；！？\n]/u).map((clause) => clause.trim())
    .filter((clause) => !/^(?:先)?(?:不要|不用|别|只改|仅改)/u.test(clause));
  const projectPattern = /(?:^|请|我想|我打算|我要|计划|准备|帮我|我们|希望|想要)(?:先|一起|从零开始)?(?:做|写|创作|策划|准备|制作|拍|开发)(?:出|成|一[个部份套个])?[^，。；！？\n]{0,48}(?:剧本|电影|短剧|短片|故事)/u;
  const hasNewProject = clauses.some((clause) => projectPattern.test(clause) &&
    !/(?:修改|润色|优化|修订)(?:这|现有|已有)|(?:第[一二三四五六七八九十0-9]+场|这一段|这段)/u.test(clause));
  const production = clauses.filter((clause) => /(?:写|做|生成|设计|整理|补齐|完善|创作|拆解|规划|建立|创建|制作)/u.test(clause)).join(' ');
  const stages = [
    /简介|大纲|世界观|剧本/u, /角色(?:资产|库|设定)|场景图|道具图/u, /分段|提示词|分镜/u,
  ].filter((pattern) => pattern.test(production)).length;
  return hasNewProject || stages >= 2;
}

type Provider = AssistantProvider;
type Flow = {
  readonly provider: Provider;
  readonly workId?: string;
  readonly threadId: string | null;
  readonly after?: string;
  readonly lastMessage?: string;
  readonly question?: string;
};
const key = (projectId: string, provider: Provider) => `hairuibo.creative-brief.v1.${projectId}.${provider}`;

function readFlow(projectId: string, provider: Provider): Flow | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(key(projectId, provider)) ?? 'null') as Flow | null;
    return value?.provider === provider ? value : undefined;
  } catch { return undefined; }
}

function saveFlow(projectId: string, flow: Flow): void {
  try { localStorage.setItem(key(projectId, flow.provider), JSON.stringify(flow)); }
  catch { return; }
  notifyWorkflowTasks(projectId);
}

export function followCreativeBrief(
  projectId: string, provider: Provider, view: CodexView, workId: string | undefined, newBrief: boolean,
): void {
  const existing = readFlow(projectId, provider);
  const sameThread = Boolean(existing && (!existing.threadId || existing.threadId === view.threadId));
  if (!newBrief && !sameThread) return;
  saveFlow(projectId, {
    provider,
    workId: newBrief ? workId : existing?.workId ?? workId,
    threadId: view.threadId,
    after: view.messages.at(-1)?.id,
    question: newBrief ? undefined : existing?.question,
  });
}

export function syncCreativeBrief(projectId: string, provider: Provider, view: CodexView): void {
  if (view.projectId !== projectId || view.status !== 'ready') return;
  const flow = readFlow(projectId, provider);
  if (!flow || (flow.threadId && flow.threadId !== view.threadId)) return;
  const latest = view.messages.filter((message) => message.role !== 'activity').at(-1);
  if (latest?.role !== 'assistant' || latest.id === flow.lastMessage || latest.id === flow.after) return;
  const previous = flow.after ? view.messages.findIndex((message) => message.id === flow.after) : -1;
  if (!view.messages.slice(previous + 1, -1).some((message) => message.role === 'user')) return;
  const question = /^\s*【制作待确认】\s*([^\r\n]+)$/mu.exec(latest.text)?.[1]?.trim().slice(0, 400);
  const workId = /^\s*【制作作品】\s*([\da-f-]{36})\s*$/imu.exec(latest.text)?.[1];
  const continued = /^\s*【制作已继续】\s*$/mu.test(latest.text);
  saveFlow(projectId, {
    ...flow,
    threadId: view.threadId,
    workId: flow.workId ?? workId,
    lastMessage: latest.id,
    question: question ?? (continued ? undefined : flow.question),
  });
}

export function useCreativeBriefConfirmations(projectId?: string, workId?: string) {
  const [flows, setFlows] = useState<Flow[]>([]);
  useEffect(() => {
    if (!projectId) { setFlows([]); return; }
    const refresh = () => setFlows((['codex', 'gemini', 'ollama'] as const).flatMap((provider) => {
      const flow = readFlow(projectId, provider);
      return flow?.question && (!flow.workId || flow.workId === workId) ? [flow] : [];
    }));
    refresh();
    return onWorkflowTasks(projectId, refresh);
  }, [projectId, workId]);
  return flows;
}
