import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { GeminiSession, type GeminiSessionPorts } from './gemini-session';
import type { GeminiRpc } from './gemini-rpc';

function fixture(saved: ReturnType<GeminiSessionPorts['read']> = null) {
  const rpc: GeminiRpc = {
    call: vi.fn(async (method: string) => {
      if (method === 'initialize')
        return {
          protocolVersion: 1,
          agentCapabilities: { loadSession: true, mcpCapabilities: { http: true } },
        };
      if (method === 'session/new' || method === 'session/load')
        return {
          sessionId: 'session-1',
          models: {
            currentModelId: 'gemini-flash',
            availableModels: [{ modelId: 'gemini-flash', name: 'Auto' }],
          },
        };
      return {};
    }),
    notify: vi.fn(),
    respond: vi.fn(),
    close: vi.fn(),
    onNotification: () => undefined,
    onRequest: () => undefined,
    onClose: () => undefined,
  };
  const ports: GeminiSessionPorts = {
    open: (projectId) => ({ projectId, cwd: 'isolated-workspace', check: vi.fn() }),
    launch: () => rpc,
    read: () => saved,
    save: vi.fn(),
    changed: vi.fn(),
    tools: vi.fn(async () => ({
      servers: [
        {
          name: 'hairuibo',
          command: 'installed-electron',
          args: ['agent-stdio.cjs', 'application'],
          env: [],
        },
      ],
      close: vi.fn(async () => undefined),
    })),
  };
  const session = new GeminiSession(ports);
  return { session, rpc, ports };
}

describe('local Antigravity ACP session', () => {
  it('aggregates reads, reports acknowledged saves, and separates public phase replies', async () => {
    const f = fixture();
    await f.session.connect('project');
    let complete!: (result: unknown) => void;
    f.rpc.activity = vi.fn();
    vi.mocked(f.rpc.call).mockImplementation(
      async () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const requestId = randomUUID();
    await f.session.send(requestId, '建立角色并写剧本');
    const reply = (value: string) =>
      f.rpc.onNotification('session/update', {
        sessionId: 'session-1',
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: value } },
      });
    reply('先建立角色，再写正文。');
    for (let i = 0; i < 100; i++) {
      f.session.toolActivity('read_writing', 'start');
      f.session.toolActivity('read_writing', 'complete');
    }
    expect(
      f.session.snapshot().messages.filter((message) => message.role === 'activity'),
    ).toHaveLength(1);
    for (let i = 0; i < 7; i++)
      f.session.toolActivity(
        'execute_creative_action',
        'complete',
        { action: 'createCharacter' },
        { completed: true, result: { id: `role-${i}` } },
      );
    reply('7名角色已保存，开始正文。');
    f.session.toolActivity('write_screenplay', 'start');
    f.session.toolActivity('write_screenplay', 'complete', {}, { saved: true, totalBlocks: 120 });
    complete({ stopReason: 'end_turn' });
    await vi.waitFor(() => expect(f.session.snapshot().status).toBe('ready'));
    const messages = f.session.snapshot().messages;
    expect(
      messages.filter((message) => message.role === 'assistant').map((message) => message.text),
    ).toEqual(['先建立角色，再写正文。', '7名角色已保存，开始正文。']);
    expect(
      messages.filter((message) => message.role === 'activity').map((message) => message.text),
    ).toEqual(['已建立角色：7 名', '剧本已保存：120 段']);
    expect(f.rpc.activity).toHaveBeenCalled();
    await f.session.disconnect();
  });
  it('keeps separate failures and clears stopped status after a delayed model switch', async () => {
    const f = fixture();
    await f.session.connect('project');
    let switchDone!: (result: unknown) => void;
    vi.mocked(f.rpc.call).mockImplementation(
      async () =>
        new Promise((resolve) => {
          switchDone = resolve;
        }),
    );
    // Use an advertised model that differs from the current selection.
    f.session['view'].model = null;
    await f.session.send(randomUUID(), '继续创作', 'gemini-flash');
    f.session.toolActivity('execute_creative_action', 'failed', {}, undefined, '第一次验证失败');
    f.session.toolActivity('execute_creative_action', 'failed', {}, undefined, '第二次验证失败');
    await f.session.cancel();
    switchDone({});
    await vi.waitFor(() => expect(f.session.snapshot().status).toBe('ready'));
    const messages = f.session.snapshot().messages;
    expect(messages.filter((message) => message.id.includes(':error:'))).toHaveLength(2);
    expect(messages.some((message) => message.id.endsWith(':status'))).toBe(false);
    await f.session.disconnect();
  });
  it('accepts acknowledged tool-only turns and removes stale running status on errors', async () => {
    const f = fixture();
    await f.session.connect('project');
    let complete!: (result: unknown) => void;
    let fail!: (error: Error) => void;
    vi.mocked(f.rpc.call).mockImplementation(
      async () =>
        new Promise((resolve, reject) => {
          complete = resolve;
          fail = reject;
        }),
    );
    await f.session.send(randomUUID(), '保存剧本');
    f.session.toolActivity('write_screenplay', 'complete', {}, { saved: true, totalBlocks: 12 });
    complete({ stopReason: 'end_turn' });
    await vi.waitFor(() => expect(f.session.snapshot().status).toBe('ready'));
    await f.session.send(randomUUID(), '继续');
    fail(new Error('private provider body'));
    await vi.waitFor(() => expect(f.session.snapshot().status).toBe('error'));
    expect(f.session.snapshot().messages.some((message) => message.id.endsWith(':status'))).toBe(
      false,
    );
    expect(
      f.session.snapshot().messages.some((message) => message.text === '剧本已保存：12 段'),
    ).toBe(true);
    await f.session.disconnect();
  });
  it('keeps every advertised model and the CLI selection while leaving plan mode', async () => {
    const f = fixture();
    const original = f.rpc.call;
    f.rpc.call = vi.fn(async (method, params) => {
      if (method === 'session/new')
        return {
          sessionId: 'session-1',
          models: {
            currentModelId: 'claude-example',
            availableModels: [
              { modelId: 'claude-example', name: 'Claude' },
              { modelId: 'gemini-flash', name: 'Gemini' },
              { modelId: 'gpt-example', name: 'GPT' },
              { modelId: '', name: 'Invalid model entry' },
            ],
          },
          modes: { availableModes: [{ id: 'plan' }, { id: 'default' }] },
        };
      return original(method, params);
    });
    const v = await f.session.connect('project');
    expect(v.status).toBe('ready');
    expect(v.models).toEqual([
      { id: 'claude-example', label: 'Claude' },
      { id: 'gemini-flash', label: 'Gemini' },
      { id: 'gpt-example', label: 'GPT' },
    ]);
    expect(v.model).toBe('claude-example');
    expect(f.rpc.call).not.toHaveBeenCalledWith('session/set_model', expect.anything());
    expect(f.rpc.call).toHaveBeenCalledWith('session/set_mode', {
      sessionId: 'session-1',
      modeId: 'default',
    });
    await expect(f.session.send(randomUUID(), '写剧本', 'not-advertised')).rejects.toMatchObject({
      code: 'GEMINI_MODEL_INVALID',
    });
    await f.session.disconnect();
  });
  it('uses stdio application tools when HTTP MCP is unavailable', async () => {
    const f = fixture();
    const original = f.rpc.call;
    f.rpc.call = vi.fn(async (method, params) => {
      if (method === 'initialize')
        return { protocolVersion: 1, agentCapabilities: { loadSession: true } };
      return original(method, params);
    });
    expect((await f.session.connect('project')).status).toBe('ready');
    expect(f.rpc.call).toHaveBeenCalledWith('session/new', {
      cwd: 'isolated-workspace',
      mcpServers: [
        {
          name: 'hairuibo',
          command: 'installed-electron',
          args: ['agent-stdio.cjs', 'application'],
          env: [],
        },
      ],
    });
    await f.session.disconnect();
  });
  it('does not send a stale prompt or change a new connection after a delayed model switch', async () => {
    const f = fixture();
    const original = f.rpc.call;
    let complete!: (result: unknown) => void;
    f.rpc.call = vi.fn(async (method, params) => {
      if (method === 'session/new')
        return {
          sessionId: 'session-1',
          models: {
            currentModelId: 'gemini-flash',
            availableModels: [
              { modelId: 'gemini-flash', name: 'Auto' },
              { modelId: 'gemini-other', name: 'Other' },
            ],
          },
        };
      if (method === 'session/set_model')
        return new Promise((resolve) => {
          complete = resolve;
        });
      return original(method, params);
    });
    await f.session.connect('project');
    await f.session.send(randomUUID(), '任务', 'gemini-other');
    await f.session.disconnect();
    await f.session.connect('project');
    complete({});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(f.session.snapshot().model).toBe('gemini-flash');
    expect(f.rpc.call).not.toHaveBeenCalledWith('session/prompt', expect.anything());
    await f.session.disconnect();
  });
  it('restores its own history and lists actual returned Gemini models', async () => {
    const f = fixture({
      threadId: 'session-1',
      messages: [{ id: 'old', role: 'user', text: '旧对话' }],
    });
    const v = await f.session.connect('project');
    expect(v.status).toBe('ready');
    expect(v.models).toEqual([{ id: 'gemini-flash', label: 'Auto' }]);
    expect(v.messages[0]?.text).toBe('旧对话');
    expect(f.rpc.call).toHaveBeenCalledWith(
      'session/load',
      expect.objectContaining({ sessionId: 'session-1' }),
    );
    await f.session.disconnect();
  });

  it('streams replies once, cancels tool work, and never accepts foreign session events', async () => {
    const f = fixture();
    await f.session.connect('project');
    let complete!: (result: unknown) => void;
    vi.mocked(f.rpc.call).mockImplementation(async (method) => {
      if (method === 'session/prompt')
        return new Promise((resolve) => {
          complete = resolve;
        });
      return {};
    });
    const id = randomUUID();
    await f.session.send(id, '查当前角色');
    await vi.waitFor(() => expect(complete).toBeTypeOf('function'));
    f.rpc.onNotification('session/update', {
      sessionId: 'gemini-other',
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '不该出现' } },
    });
    f.rpc.onNotification('session/update', {
      sessionId: 'session-1',
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '韩立' } },
    });
    expect(
      f.session
        .snapshot()
        .messages.filter((m) => m.role === 'assistant')
        .map((m) => m.text),
    ).toEqual(['韩立']);
    await f.session.cancel();
    expect(f.rpc.notify).toHaveBeenCalledWith('session/cancel', { sessionId: 'session-1' });
    complete({ stopReason: 'cancelled' });
    await vi.waitFor(() => expect(f.session.snapshot().status).toBe('ready'));
    await f.session.send(id, '查当前角色');
    expect(vi.mocked(f.rpc.call).mock.calls.filter(([m]) => m === 'session/prompt')).toHaveLength(
      1,
    );
    await f.session.disconnect();
  });

  it('provides the user manual for a how-to request and preserves the visible question', async () => {
    const f = fixture();
    await f.session.connect('project');
    const question = '旧版项目事实在哪里？';
    await f.session.send(randomUUID(), question);
    await vi.waitFor(() => expect(f.rpc.call).toHaveBeenCalledWith(
      'session/prompt',
      expect.objectContaining({
        prompt: [
          { type: 'text', text: expect.any(String) },
          { type: 'text', text: expect.stringContaining('项目共享资料') },
          { type: 'text', text: question },
        ],
      }),
    ));
    expect(f.session.snapshot().messages.filter((message) => message.role === 'user'))
      .toEqual([expect.objectContaining({ text: question })]);
    await f.session.disconnect();
  });

  it('rejects terminal/file permissions', async () => {
    const f = fixture();
    await f.session.connect('project');
    f.rpc.onRequest(9, 'session/request_permission', {
      sessionId: 'session-1',
      options: [{ optionId: 'yes', kind: 'allow_once' }],
    });
    expect(f.rpc.respond).toHaveBeenCalledWith(9, { outcome: { outcome: 'cancelled' } });
    await f.session.disconnect();
  });

  it('does not erase saved messages or silently start over if resume fails', async () => {
    const f = fixture({ threadId: 'saved', messages: [{ id: 'old', role: 'user', text: '保留' }] });
    const original = f.rpc.call;
    f.rpc.call = vi.fn(async (method, params) => {
      if (method === 'session/load') throw new Error('provider body with private data');
      return original(method, params);
    });
    const v = await f.session.connect('project');
    expect(v.status).toBe('error');
    expect(v.messages[0]?.text).toBe('保留');
    expect(v.error).not.toContain('private data');
    expect(f.rpc.call).not.toHaveBeenCalledWith('session/new', expect.anything());
  });
  it('allows only known Hairuibo tools in the active authorized turn', async () => {
    const f = fixture();
    await f.session.connect('project');
    let complete!: (result: unknown) => void;
    vi.mocked(f.rpc.call).mockImplementation(
      async () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    await f.session.send(randomUUID(), '查询角色');
    f.rpc.onRequest(1, 'session/request_permission', {
      sessionId: 'session-1',
      toolCall: {
        _meta: { 'gemini-cli': { mcp: { server_name: 'hairuibo', tool_name: 'agent_context' } } },
      },
      options: [{ optionId: 'allow', kind: 'allow_once' }],
    });
    expect(f.rpc.respond).toHaveBeenCalledWith(1, {
      outcome: { outcome: 'selected', optionId: 'allow' },
    });
    f.rpc.onRequest(3, 'session/request_permission', {
      sessionId: 'session-1',
      toolCall: {
        name: 'mcp_hairuibo_write_screenplay',
        title: 'Run mcp_hairuibo_write_screenplay',
      },
      options: [{ optionId: 'once', kind: 'allow_once' }],
    });
    expect(f.rpc.respond).toHaveBeenCalledWith(3, {
      outcome: { outcome: 'selected', optionId: 'once' },
    });
    f.rpc.onRequest(4, 'session/request_permission', {
      sessionId: 'session-1',
      toolCall: { name: 'mcp_other_write_screenplay' },
      options: [{ optionId: 'once', kind: 'allow_once' }],
    });
    expect(f.rpc.respond).toHaveBeenCalledWith(4, { outcome: { outcome: 'cancelled' } });
    f.rpc.onRequest(2, 'session/request_permission', {
      sessionId: 'gemini-other',
      toolCall: {
        _meta: { 'gemini-cli': { mcp: { server_name: 'hairuibo', tool_name: 'agent_context' } } },
      },
      options: [{ optionId: 'allow', kind: 'allow_once' }],
    });
    expect(f.rpc.respond).toHaveBeenCalledWith(2, { outcome: { outcome: 'cancelled' } });
    f.rpc.onNotification('session/update', {
      sessionId: 'session-1',
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '已完成' } },
    });
    complete({ stopReason: 'end_turn' });
    await vi.waitFor(() => expect(f.session.snapshot().status).toBe('ready'));
    await f.session.disconnect();
  });
});
