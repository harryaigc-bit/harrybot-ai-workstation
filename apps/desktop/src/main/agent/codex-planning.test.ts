import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CodexRpc } from './codex-rpc';
import { createCodexPlanningAdapter } from './codex-planning';

const request = {
  purpose: 'quick_generate' as const,
  responseFormat: 'json' as const,
  systemPrompt: 'Skill system contract',
  prompt: 'Authored scene',
  metadata: { stage: 'semantic_envelope' },
};
function fixture() {
  let threads = 0;
  let response = '{"accepted":true}';
  let complete = true;
  const rpc: CodexRpc = {
    notify: vi.fn(),
    respond: vi.fn(),
    close: vi.fn(),
    onNotification: () => undefined,
    onRequest: () => undefined,
    onClose: () => undefined,
    call: vi.fn(async (method, params) => {
      if (method === 'account/read') return { account: { type: 'chatgpt' } };
      if (method === 'model/list')
        return {
          data: [
            { model: 'default-model', isDefault: true },
            {
              model: 'preferred-model',
              defaultReasoningEffort: 'medium',
              supportedReasoningEfforts: [{ reasoningEffort: 'medium' }],
            },
          ],
        };
      if (method === 'thread/start') return { thread: { id: 'thread-' + ++threads } };
      if (method === 'turn/start' && complete) {
        const threadId = (params as { threadId: string }).threadId;
        rpc.onNotification('item/completed', {
          threadId: 'foreign',
          item: { type: 'agentMessage', text: 'wrong thread' },
        });
        rpc.onNotification('item/completed', {
          threadId,
          item: { type: 'agentMessage', text: response, phase: 'final_answer' },
        });
        rpc.onNotification('turn/completed', {
          threadId,
          turn: { id: 'turn-1', status: 'completed' },
        });
      }
      return { turn: { id: 'turn-1' } };
    }),
  };
  const controller = new AbortController();
  const events: { level: string; text: string }[] = [];
  const open = () =>
    createCodexPlanningAdapter({
      launch: () => rpc,
      cwd: 'isolated-planning',
      signal: controller.signal,
      preferredModel: 'preferred-model',
      onEvent: (event) => events.push(event),
    });
  return {
    rpc,
    controller,
    events,
    open,
    pending: () => {
      complete = false;
    },
    reply: (value: string) => {
      response = value;
    },
  };
}
afterEach(() => vi.useRealTimers());
describe('Codex Director Skill inference transport', () => {
  it('sends actual character sheet bytes as image input and rejects local paths without wedging later calls', async () => {
    const f = fixture(),
      adapter = await f.open();
    await adapter.generate({
      ...request,
      attachments: [{ kind: 'image', mimeType: 'image/png', data: 'aGVsbG8=' }],
    });
    expect(
      vi.mocked(f.rpc.call).mock.calls.find(([method]) => method === 'turn/start')?.[1],
    ).toMatchObject({
      input: expect.arrayContaining([{ type: 'image', url: 'data:image/png;base64,aGVsbG8=' }]),
    });
    await expect(
      adapter.generate({
        ...request,
        attachments: [{ kind: 'image', mimeType: 'image/png', url: 'C:/private/reference.png' }],
      }),
    ).rejects.toThrow('有效图片内容');
    await expect(adapter.generate(request)).resolves.toEqual({ text: '{"accepted":true}' });
    adapter.dispose();
  });
  it('uses the logged-in account and preferred model, isolates every Skill phase, and accepts completion before acknowledgement', async () => {
    const f = fixture(),
      adapter = await f.open();
    expect(await adapter.generate(request)).toEqual({ text: '{"accepted":true}' });
    expect(await adapter.generate({ ...request, metadata: {} })).toEqual({
      text: '{"accepted":true}',
    });
    const calls = vi.mocked(f.rpc.call).mock.calls;
    expect(calls.filter(([method]) => method === 'account/read')).toHaveLength(1);
    const starts = calls.filter(([method]) => method === 'thread/start');
    expect(starts).toHaveLength(2);
    expect(starts[0]?.[1]).toMatchObject({
      ephemeral: true,
      sandbox: 'read-only',
      approvalPolicy: 'never',
      model: 'preferred-model',
    });
    expect(starts[0]?.[1]).not.toHaveProperty('dynamicTools');
    const input = calls.find(([method]) => method === 'turn/start')?.[1];
    expect(input).toMatchObject({ model: 'preferred-model', effort: 'medium' });
    expect(JSON.stringify(input)).toContain('HOST GUIDANCE for this envelope');
    expect(f.events.map((e) => e.text).join('\n')).toContain('理解创作需求已返回');
    adapter.dispose();
    adapter.dispose();
    expect(f.rpc.close).toHaveBeenCalledTimes(1);
  });
  it('reports login failure without using an API profile or exposing account data', async () => {
    const f = fixture();
    vi.mocked(f.rpc.call).mockImplementation(async (method) =>
      method === 'account/read' ? { account: null } : {},
    );
    await expect(f.open()).rejects.toThrow('尚未登录');
    expect(f.rpc.close).toHaveBeenCalledOnce();
  });
  it('cancels pending inference and closes its process', async () => {
    const f = fixture(),
      adapter = await f.open();
    f.pending();
    const result = adapter.generate(request);
    await vi.waitFor(() => expect(f.events).toHaveLength(1));
    const failed = expect(result).rejects.toThrow('停止');
    f.controller.abort();
    await failed;
    expect(f.rpc.close).toHaveBeenCalledOnce();
  });
  it('bounds long inference without retrying a possibly completed model task', async () => {
    vi.useFakeTimers();
    const f = fixture(),
      adapter = await f.open();
    f.pending();
    const result = adapter.generate(request),
      failed = expect(result).rejects.toThrow('600 秒');
    await vi.advanceTimersByTimeAsync(600_001);
    await failed;
    expect(
      vi.mocked(f.rpc.call).mock.calls.filter(([method]) => method === 'turn/start'),
    ).toHaveLength(1);
    expect(f.rpc.close).toHaveBeenCalledOnce();
  });
  it('rejects empty output and sanitizes failed-turn provider details', async () => {
    const f = fixture(),
      adapter = await f.open();
    f.reply('');
    await expect(adapter.generate(request)).rejects.toThrow('未返回');
    const g = fixture(),
      other = await g.open();
    g.pending();
    const result = other.generate(request);
    await vi.waitFor(() => expect(g.events).toHaveLength(1));
    g.rpc.onNotification('turn/completed', {
      threadId: 'thread-1',
      turn: {
        id: 'turn-1',
        status: 'failed',
        error: { message: 'usage_limit private-provider-secret' },
      },
    });
    await expect(result).rejects.toThrow('额度');
    expect(JSON.stringify(g.events)).not.toContain('private-provider-secret');
  });

  it('refreshes the 600s inactivity timer on matching thread notifications past 600s total runtime', async () => {
    vi.useFakeTimers();
    const f = fixture(),
      adapter = await f.open();
    f.pending();
    const pending = adapter.generate(request);
    await vi.waitFor(() => expect(f.events).toHaveLength(1));

    await vi.advanceTimersByTimeAsync(450_000);
    f.rpc.onNotification('item/agentMessage/delta', {
      threadId: 'thread-1',
      turnId: 'turn-1',
      delta: 'working...',
    });
    await vi.advanceTimersByTimeAsync(450_000);
    expect(f.rpc.close).not.toHaveBeenCalled();

    f.rpc.onNotification('item/completed', {
      threadId: 'thread-1',
      item: { type: 'agentMessage', text: '{"ok":true}', phase: 'final_answer' },
    });
    f.rpc.onNotification('turn/completed', {
      threadId: 'thread-1',
      turn: { id: 'turn-1', status: 'completed' },
    });
    expect(await pending).toEqual({ text: '{"ok":true}' });
    adapter.dispose();
  });
});
