/** @vitest-environment jsdom */
import { afterEach, expect, it } from 'vitest';
import type { CodexView } from '../../shared/codex';
import { followCreativeBrief, shouldOpenCreativeBrief, syncCreativeBrief } from './creative-brief-flow';

afterEach(() => localStorage.clear());

it('collects new production work while leaving scoped edits and questions in chat', () => {
  expect(shouldOpenCreativeBrief('我想做一部 90 年代的悬疑短剧，先帮我把剧本和角色资产做起来')).toBe(true);
  expect(shouldOpenCreativeBrief('把第一场这一段剧本润色一下')).toBe(false);
  expect(shouldOpenCreativeBrief('怎么给剧本生成分镜？')).toBe(false);
});

it('keeps a work confirmation until the assistant acknowledges that production resumed', () => {
  const base = { projectId: 'p', threadId: 'thread', status: 'ready', messages: [] } as unknown as CodexView;
  const storageKey = 'hairuibo.creative-brief.v1.p.codex';
  const read = () => JSON.parse(localStorage.getItem(storageKey) ?? '{}');
  followCreativeBrief('p', 'codex', base, 'work-a', true);
  const awaiting: CodexView = {
    ...base, messages: [
      { id: 'm1', role: 'user', text: '开始创作' },
      { id: 'm2', role: 'assistant', text: '剧本已保存。\n【制作待确认】智能分段还是手动分段？' },
    ],
  };
  syncCreativeBrief('p', 'codex', awaiting);
  expect(read()).toMatchObject({ workId: 'work-a', question: '智能分段还是手动分段？' });
  followCreativeBrief('p', 'codex', awaiting, 'work-b', false);
  expect(read().question).toBe('智能分段还是手动分段？');
  syncCreativeBrief('p', 'codex', { ...awaiting, messages: [
    ...awaiting.messages,
    { id: 'm3', role: 'user', text: '智能分段' },
    { id: 'm4', role: 'assistant', text: '分段已保存。\n【制作已继续】' },
    { id: 'm5', role: 'activity', text: '已保存' },
  ] });
  expect(read().question).toBeUndefined();
  expect(read().workId).toBe('work-a');
});
