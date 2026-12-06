import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CodexSession, TOOLSET_VERSION, type CodexSessionPorts } from './codex-session';
import type { CodexRpc } from './codex-rpc';
import type { CodexView } from '../../shared/codex';
import { AgentError } from './contracts';
import { ConversationStore, handleConversationCommand } from './conversation-store';
import { listImageTasks } from './workflow-image-tasks';

function fixture(initialSaved: ReturnType<CodexSessionPorts['read']> = null, store?: ConversationStore) {
  const rpc: CodexRpc = {
    call: vi.fn(async (method: string) => {
      if (method === 'account/read') return { account: { type: 'chatgpt' } };
      if (method === 'model/list') return { data: [{ model: 'test-model', displayName: 'Test' }] };
      if (method === 'thread/start') return { thread: { id: 'thread-1' }, model: 'test-model' };
      if (method === 'turn/start') return { turn: { id: 'turn-1' } };
      return {};
    }),
    notify: vi.fn(),
    respond: vi.fn(),
    close: vi.fn(),
    onNotification: () => undefined,
    onRequest: () => undefined,
    onClose: () => undefined,
  };
  const toolCall = vi.fn(
    async (_name: string, _args: Record<string, unknown>, _signal: AbortSignal) => ({
      content: [{ type: 'text' as const, text: 'result' }],
      isError: false,
    }),
  );
  const events: CodexView[] = [];
  let saved: ReturnType<CodexSessionPorts['read']> = initialSaved
    ? structuredClone(initialSaved)
    : null;
  const check = vi.fn();
  const ports: CodexSessionPorts = {
    open: (projectId) => ({ projectId, cwd: 'test-project', check }),
    launch: () => rpc,
    image: vi.fn(() => 'generated-image-id'),
    tools: async () => ({
      definitions: [
        {
          type: 'function',
          name: 'query_reference_db',
          description: 'query',
          inputSchema: { type: 'object' },
        },
      ],
      call: toolCall,
      close: vi.fn(async () => undefined),
    }),
    read: (projectId) => store ? store.readActive(projectId).data : saved,
    save: (projectId, value) => {
      if (store) store.saveActive(projectId, value);
      else saved = structuredClone(value);
    },
    changed: (value) => events.push(value),
  };
  const session = new CodexSession(ports);
  return { session, rpc, toolCall, events, check, saved: () => saved };
}
describe('embedded Codex task lifecycle', () => {
  it('reopens the selected history, never overwriting an empty or different conversation during reconnect', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hairuibo-conversations-'));
    const store = new ConversationStore(dir, (id) => join(dir, id + '.legacy.json'));
    const projectId = randomUUID();
    const previous = [{ id: 'old-message', role: 'user' as const, text: '旧对话正文' }];
    const first = store.saveActive(projectId, { messages: previous, threadId: null });
    const { session } = fixture(null, store);
    try {
      await session.connect(projectId);
      const fresh = await handleConversationCommand(
        store, 'CODEX_BUSY', { action: 'newConversation', projectId }, session,
      );
      expect(fresh.status).toBe('ready');
      expect(fresh.messages).toEqual([]);
      const secondId = fresh.conversationId!;
      expect(secondId).not.toBe(first.id);

      const restored = await handleConversationCommand(
        store, 'CODEX_BUSY', { action: 'selectConversation', projectId, conversationId: first.id }, session,
      );
      expect(restored.messages).toEqual(previous);
      const afterDelete = await handleConversationCommand(
        store, 'CODEX_BUSY', { action: 'deleteConversation', projectId, conversationId: first.id }, session,
      );
      expect(afterDelete.conversationId).toBe(secondId);
      expect(afterDelete.messages).toEqual([]);
    } finally {
      await session.disconnect();
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('retries only stop when App Server acknowledges a turn before registering its active handle', async () => {
    const f = fixture();
    await f.session.connect('project');
    await f.session.send(randomUUID(), '任务');
    const original = f.rpc.call;
    let attempts = 0;
    f.rpc.call = vi.fn((method, params) => {
      if (method !== 'turn/interrupt') return original(method, params);
      if (++attempts === 1)
        return Promise.reject(new AgentError('CODEX_TURN_NOT_ACTIVE', 'not active'));
      f.rpc.onNotification('turn/completed', {
        threadId: 'thread-1',
        turn: { id: 'turn-1', status: 'interrupted' },
      });
      return Promise.resolve({});
    });
    await f.session.cancel();
    expect(attempts).toBe(2);
    expect(f.session.snapshot().status).toBe('ready');
    expect(vi.mocked(f.rpc.call).mock.calls.every(([method]) => method === 'turn/interrupt')).toBe(
      true,
    );
    await f.session.disconnect();
  });
  it('keeps a confirmed interrupted turn ready when its late interrupt RPC is rejected', async () => {
    const f = fixture();
    await f.session.connect('project');
    const original = f.rpc.call;
    let complete!: (value: unknown) => void;
    f.rpc.call = vi.fn((method, params) => {
      if (method === 'turn/start')
        return new Promise((resolve) => {
          complete = resolve;
        });
      if (method === 'turn/interrupt') {
        f.rpc.onNotification('turn/completed', {
          threadId: 'thread-1',
          turn: { id: 'turn-1', status: 'interrupted' },
        });
        return Promise.reject(new Error('turn is already interrupted'));
      }
      return original(method, params);
    });
    const pending = f.session.send(randomUUID(), '任务');
    await vi.waitFor(() => expect(complete).toBeTypeOf('function'));
    await f.session.cancel();
    complete({ turn: { id: 'turn-1' } });
    await pending;
    expect(f.session.snapshot().status).toBe('ready');
    expect(f.session.snapshot().error).toBeNull();
    await f.session.disconnect();
  });
  it('imports one completed image and persists its ID without persisting base64', async () => {
    const f = fixture();
    await f.session.connect('project');
    await f.session.send(randomUUID(), '生成图片');
    const params = {
      threadId: 'thread-1',
      turnId: 'turn-1',
      item: {
        type: 'imageGeneration',
        id: 'image-item',
        status: 'completed',
        result: 'encoded-image',
        savedPath: 'managed.png',
      },
    };
    f.rpc.onNotification('item/started', params);
    expect(listImageTasks('project')).toContainEqual(expect.objectContaining({
      id: 'codex:thread-1:image-item', status: 'running',
    }));
    f.rpc.onNotification('item/completed', params);
    f.rpc.onNotification('item/completed', params);
    expect(f.session.snapshot().messages.filter((message) => message.imageId)).toEqual([
      { id: 'image-item', role: 'assistant', text: 'GPT Image', imageId: 'generated-image-id' },
    ]);
    expect(JSON.stringify(f.saved())).not.toContain('encoded-image');
    expect(listImageTasks('project')).toContainEqual(expect.objectContaining({
      id: 'codex:thread-1:image-item', status: 'done', imageId: 'generated-image-id',
    }));
    await f.session.disconnect();
  });
  it('creates one conversation, streams actual replies and composes the same message exactly once', async () => {
    const f = fixture();
    await f.session.connect('project');
    const id = randomUUID();
    await f.session.send(id, '查询微笑');
    const params = { threadId: 'thread-1', turnId: 'turn-1', itemId: 'reply' };
    f.rpc.onNotification('item/agentMessage/delta', { ...params, delta: '共有' });
    f.rpc.onNotification('item/agentMessage/delta', { ...params, delta: '42 条' });
    f.rpc.onNotification('item/completed', {
      ...params,
      item: { type: 'agentMessage', id: 'reply', text: '共有42 条' },
    });
    f.rpc.onNotification('turn/completed', { threadId: 'thread-1', turn: { status: 'completed' } });
    expect(f.session.snapshot().status).toBe('ready');
    expect(f.session.snapshot().messages.filter((m) => m.role === 'assistant')).toEqual([
      { id: 'reply', role: 'assistant', text: '共有42 条' },
    ]);
    expect(f.events.map((e) => e.revision)).toEqual(
      [...f.events.map((e) => e.revision)].sort((a, b) => a - b),
    );
    await f.session.send(id, '查询微笑');
    expect(vi.mocked(f.rpc.call).mock.calls.filter((c) => c[0] === 'turn/start')).toHaveLength(1);
    await expect(f.session.send(id, '其他内容')).rejects.toMatchObject({
      code: 'REQUEST_ID_CONFLICT',
    });
    await f.session.disconnect();
    await f.session.connect('project');
    expect(f.rpc.call).toHaveBeenCalledWith(
      'thread/resume',
      expect.objectContaining({ threadId: 'thread-1' }),
    );
    expect(f.saved()?.messages).toHaveLength(2);
  });
  it('dispatches validated app tools and cancels their signal together with the Codex turn', async () => {
    const f = fixture();
    await f.session.connect('project');
    await f.session.send(randomUUID(), '查询');
    let toolSignal: AbortSignal | undefined;
    f.toolCall.mockImplementation(async (_name, _args, signal) => {
      toolSignal = signal;
      return new Promise((resolve) =>
        signal.addEventListener('abort', () => resolve({ content: [], isError: true }), {
          once: true,
        }),
      );
    });
    f.rpc.onRequest(10, 'item/tool/call', {
      threadId: 'thread-1',
      turnId: 'turn-1',
      tool: 'query_reference_db',
      arguments: { query: '微笑' },
    });
    await vi.waitFor(() => expect(f.toolCall).toHaveBeenCalledOnce());
    await f.session.cancel();
    expect(toolSignal?.aborted).toBe(true);
    expect(f.rpc.call).toHaveBeenCalledWith('turn/interrupt', {
      threadId: 'thread-1',
      turnId: 'turn-1',
    });
    f.rpc.onNotification('turn/completed', {
      threadId: 'thread-1',
      turn: { status: 'interrupted' },
    });
    expect(f.session.snapshot().status).toBe('ready');
    expect(f.session.snapshot().messages.some((m) => m.text === '任务已停止')).toBe(true);
    await f.session.disconnect();
  });
  it('cancels before thread creation finishes without issuing a model turn', async () => {
    const f = fixture();
    await f.session.connect('project');
    const original = f.rpc.call;
    let complete!: (v: unknown) => void;
    f.rpc.call = vi.fn((method, params) =>
      method === 'thread/start'
        ? new Promise((resolve) => {
            complete = resolve;
          })
        : original(method, params),
    );
    const pending = f.session.send(randomUUID(), '任务');
    await f.session.cancel();
    complete({ thread: { id: 'thread-1' } });
    await pending;
    expect(vi.mocked(f.rpc.call).mock.calls.some((c) => c[0] === 'turn/start')).toBe(false);
    expect(f.session.snapshot().status).toBe('ready');
    await f.session.disconnect();
  });
  it('rejects foreign thread tool requests and stops on a closed project', async () => {
    const f = fixture();
    await f.session.connect('project');
    await f.session.send(randomUUID(), '任务');
    f.rpc.onRequest(1, 'item/tool/call', {
      threadId: 'another-thread',
      turnId: 'turn-1',
      tool: 'query_reference_db',
      arguments: {},
    });
    expect(f.toolCall).not.toHaveBeenCalled();
    f.check.mockImplementation(() => {
      throw new Error('project closed');
    });
    f.rpc.onRequest(2, 'item/tool/call', {
      threadId: 'thread-1',
      turnId: 'turn-1',
      tool: 'query_reference_db',
      arguments: {},
    });
    await vi.waitFor(() =>
      expect(f.rpc.respond).toHaveBeenCalledWith(2, expect.objectContaining({ success: false })),
    );
    expect(f.toolCall).not.toHaveBeenCalled();
    await f.session.disconnect();
  });
  it('does not start turns when the Codex account is signed out', async () => {
    const f = fixture();
    f.rpc.call = vi.fn(async () => ({ account: null }));
    expect((await f.session.connect('project')).error).toContain('CODEX_LOGIN_REQUIRED');
    expect(f.session.snapshot().status).toBe('error');
    await f.session.disconnect();
  });
  it('uses the account-advertised default instead of an unavailable CLI configuration', async () => {
    const f = fixture();
    await f.session.connect('project');
    await f.session.send(randomUUID(), '任务');
    expect(f.rpc.call).toHaveBeenCalledWith(
      'thread/start',
      expect.objectContaining({ model: 'test-model' }),
    );
    expect(f.rpc.call).toHaveBeenCalledWith(
      'turn/start',
      expect.objectContaining({ model: 'test-model' }),
    );
    await f.session.disconnect();
  });
  it('provides the user manual for a how-to request and preserves the visible question', async () => {
    const f = fixture();
    await f.session.connect('project');
    const question = '旧版项目事实在哪里？';
    await f.session.send(randomUUID(), question);
    expect(f.rpc.call).toHaveBeenCalledWith(
      'turn/start',
      expect.objectContaining({
        input: [
          { type: 'text', text: expect.stringContaining('项目共享资料') },
          { type: 'text', text: question },
        ],
      }),
    );
    expect(f.session.snapshot().messages.filter((message) => message.role === 'user'))
      .toEqual([expect.objectContaining({ text: question })]);
    await f.session.disconnect();
  });

  it('deduplicates simultaneous connection requests', async () => {
    const f = fixture();
    await Promise.all([f.session.connect('project'), f.session.connect('project')]);
    expect(vi.mocked(f.rpc.call).mock.calls.filter((c) => c[0] === 'initialize')).toHaveLength(1);
    await f.session.disconnect();
  });
  it('ignores a late completion and tool invocation from an earlier turn', async () => {
    const f = fixture();
    await f.session.connect('project');
    await f.session.send(randomUUID(), '任务');
    f.rpc.onNotification('turn/completed', {
      threadId: 'thread-1',
      turn: { id: 'old-turn', status: 'completed' },
    });
    expect(f.session.snapshot().status).toBe('running');
    f.rpc.onRequest(99, 'item/tool/call', {
      threadId: 'thread-1',
      turnId: 'old-turn',
      tool: 'query_reference_db',
      arguments: { query: 'test' },
    });
    expect(f.toolCall).not.toHaveBeenCalled();
    await f.session.disconnect();
  });
  it('keeps the session ready after a failed turn so the user can switch model and continue', async () => {
    const f = fixture();
    await f.session.connect('project');
    await f.session.send(randomUUID(), '先生成角色图');
    f.rpc.onNotification('turn/completed', {
      threadId: 'thread-1',
      turn: { id: 'turn-1', status: 'failed' },
    });
    expect(f.session.snapshot().status).toBe('ready');
    expect(f.session.snapshot().error).toContain('CODEX_TURN_FAILED');
    await f.session.send(randomUUID(), '换模型继续');
    expect(f.session.snapshot().status).toBe('running');
    expect(f.session.snapshot().error).toBeNull();
    await f.session.disconnect();
  });
  it('does not count tool activity rows against the 400-message cap and compacts excess old activity while preserving images', async () => {
    const activityMessages = Array.from({ length: 450 }, (_, index) => ({
      id: `act-${index}`,
      role: 'activity' as const,
      text: `步骤 ${index}`,
    }));
    const f = fixture({
      toolsetVersion: TOOLSET_VERSION,
      threadId: 'thread-1',
      messages: [
        { id: 'user-1', role: 'user', text: '生成全部角色' },
        ...activityMessages,
        { id: 'img-1', role: 'assistant', text: 'GPT Image', imageId: 'kept-image-id' },
        { id: 'reply-1', role: 'assistant', text: '已保存 22 套' },
      ],
    });
    await f.session.connect('project');
    await f.session.send(randomUUID(), '继续处理最后一套');
    const savedMessages = f.saved()?.messages ?? [];
    expect(savedMessages.filter((m) => m.role === 'activity')).toHaveLength(200);
    expect(savedMessages.find((m) => m.role === 'activity')?.id).toBe('act-250');
    expect(savedMessages.some((m) => m.id === 'user-1')).toBe(true);
    expect(savedMessages.some((m) => m.imageId === 'kept-image-id')).toBe(true);
    expect(savedMessages.some((m) => m.id === 'reply-1')).toBe(true);
    expect(savedMessages.some((m) => m.role === 'user' && m.text === '继续处理最后一套')).toBe(
      true,
    );
    await f.session.disconnect();
  });
  it('falls back to a fresh thread while preserving chat history and generated images when thread/resume fails', async () => {
    const f = fixture({
      toolsetVersion: TOOLSET_VERSION,
      threadId: 'old-account-thread',
      messages: [
        { id: 'user-1', role: 'user', text: '生成角色图' },
        { id: 'img-1', role: 'assistant', text: 'GPT Image', imageId: 'preserved-image-id' },
      ],
    });
    const original = f.rpc.call;
    f.rpc.call = vi.fn((method, params) => {
      if (method === 'thread/resume')
        return Promise.reject(new AgentError('CODEX_RPC_FAILED', 'thread belongs to another user'));
      return original(method, params);
    });
    const view = await f.session.connect('project');
    expect(view.status).toBe('ready');
    expect(view.threadId).toBeNull();
    expect(view.messages.some((m) => m.imageId === 'preserved-image-id')).toBe(true);
    expect(
      view.messages.some(
        (m) => m.role === 'activity' && m.text.includes('未能续接旧会话'),
      ),
    ).toBe(true);
    await f.session.send(randomUUID(), '继续导入已生成的图片');
    expect(f.rpc.call).toHaveBeenCalledWith('thread/start', expect.any(Object));
    expect(f.session.snapshot().threadId).toBe('thread-1');
    await f.session.disconnect();
  });
  it('recovers reset() out of error state', async () => {
    const f = fixture();
    f.rpc.call = vi.fn(async () => ({ account: null }));
    await f.session.connect('project');
    expect(f.session.snapshot().status).toBe('error');
    const resetView = f.session.reset();
    expect(resetView.status).toBe('disconnected');
    expect(resetView.error).toBeNull();
    expect(resetView.messages).toEqual([]);
  });
  it('prefers a valid configured model from config/read over isDefault, while ignoring unavailable configured models', async () => {
    const f = fixture();
    let configuredModel = 'gpt-6.2-astra';
    const original = f.rpc.call;
    f.rpc.call = vi.fn(async (method, params) => {
      if (method === 'model/list')
        return {
          data: [
            { model: 'gpt-6.2-sol', displayName: 'GPT-6.2-Sol', isDefault: true },
            { model: 'gpt-6.2-astra', displayName: 'GPT-6.2-Astra', isDefault: false },
          ],
        };
      if (method === 'config/read') return { config: { model: configuredModel } };
      return original(method, params);
    });
    const preferred = await f.session.connect('project');
    expect(preferred.model).toBe('gpt-6.2-astra');
    await f.session.disconnect();

    configuredModel = 'non-existent-model';
    const fallback = await f.session.connect('project');
    expect(fallback.model).toBe('gpt-6.2-sol');
    await f.session.disconnect();
  });
  it('newThread() detaches the old thread while preserving messages and generated images, and next send() starts a fresh thread', async () => {
    const f = fixture({
      toolsetVersion: TOOLSET_VERSION,
      threadId: 'bloated-old-thread',
      messages: [
        { id: 'user-1', role: 'user', text: '补齐角色库图片' },
        { id: 'img-23', role: 'assistant', text: 'GPT Image', imageId: 'unsaved-image-23' },
      ],
    });
    const original = f.rpc.call;
    f.rpc.call = vi.fn(async (method, params) => {
      if (method === 'thread/start') return { thread: { id: 'fresh-thread-2' }, model: 'test-model' };
      return original(method, params);
    });
    await f.session.connect('project');
    expect(f.session.snapshot().threadId).toBe('bloated-old-thread');
    const detached = f.session.newThread();
    expect(detached.status).toBe('ready');
    expect(detached.threadId).toBeNull();
    expect(detached.messages.some((m) => m.imageId === 'unsaved-image-23')).toBe(true);
    expect(detached.messages.some((m) => m.role === 'user' && m.text === '补齐角色库图片')).toBe(
      true,
    );
    await f.session.send(randomUUID(), '导入未入库图片并继续剩余角色');
    expect(f.rpc.call).toHaveBeenCalledWith(
      'thread/start',
      expect.objectContaining({
        developerInstructions: expect.stringMatching(/场景目的[\s\S]*节拍[\s\S]*回复表达规范/),
      }),
    );
    expect(f.session.snapshot().threadId).toBe('fresh-thread-2');
    await f.session.disconnect();
  });
});
