import { describe, expect, it, vi } from 'vitest';
import type { GeminiRpc } from './gemini-rpc';
import { createAntigravityPlanningAdapter } from './antigravity-planning';

function fixture() {
  let sequence = 0;
  let pending: ((value: unknown) => void) | undefined;
  let hold = false;
  const rpc: GeminiRpc = {
    notify: vi.fn(),
    respond: vi.fn(),
    onNotification: () => undefined,
    onRequest: () => undefined,
    onClose: () => undefined,
    close: vi.fn(() => pending?.({ stopReason: 'cancelled' })),
    call: vi.fn(async (method, raw) => {
      if (method === 'initialize') return { protocolVersion: 1 };
      if (method === 'session/new') return { sessionId: 'planning-' + ++sequence };
      if (method === 'session/prompt') {
        if (hold)
          return new Promise((resolve) => {
            pending = resolve;
          });
        const params = raw as { sessionId: string };
        rpc.onNotification('session/update', {
          sessionId: 'foreign',
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'wrong' },
          },
        });
        rpc.onNotification('session/update', {
          sessionId: params.sessionId,
          update: {
            sessionUpdate: 'agent_thought_chunk',
            content: { type: 'text', text: 'private reasoning' },
          },
        });
        rpc.onNotification('session/update', {
          sessionId: params.sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: '{"plan":{}}' },
          },
        });
        return { stopReason: 'end_turn' };
      }
      return {};
    }),
  };
  const controller = new AbortController();
  return {
    rpc,
    controller,
    hold: () => {
      hold = true;
    },
    open: () =>
      createAntigravityPlanningAdapter({
        launch: () => rpc,
        cwd: 'isolated',
        signal: controller.signal,
      }),
  };
}
const request = {
  purpose: 'quick_generate' as const,
  responseFormat: 'json' as const,
  systemPrompt: 'Skill contract',
  prompt: 'script',
  metadata: { stage: 'semantic_envelope' },
};
describe('Antigravity planning ACP transport', () => {
  it('uses separate sessions with no MCP tools and returns only the matching public reply', async () => {
    const f = fixture(),
      adapter = await f.open();
    expect(await adapter.generate(request)).toEqual({ text: '{"plan":{}}' });
    expect(await adapter.generate(request)).toEqual({ text: '{"plan":{}}' });
    expect(vi.mocked(f.rpc.call).mock.calls.filter(([m]) => m === 'session/new')).toHaveLength(2);
    expect(f.rpc.call).toHaveBeenCalledWith('session/new', { cwd: 'isolated', mcpServers: [] });
    f.rpc.onRequest(1, 'session/request_permission', {});
    expect(f.rpc.respond).toHaveBeenCalledWith(1, { outcome: { outcome: 'cancelled' } });
    adapter.dispose();
    adapter.dispose();
    expect(f.rpc.close).toHaveBeenCalledOnce();
  });
  it('closes pending inference on cancellation without publishing a result', async () => {
    const f = fixture(),
      adapter = await f.open();
    f.hold();
    const run = adapter.generate(request),
      rejected = expect(run).rejects.toThrow('停止');
    await vi.waitFor(() =>
      expect(f.rpc.call).toHaveBeenCalledWith('session/prompt', expect.anything()),
    );
    f.controller.abort();
    await rejected;
    expect(f.rpc.close).toHaveBeenCalledOnce();
  });
  it('rejects unsupported protocol and sanitizes account failures', async () => {
    const f = fixture();
    vi.mocked(f.rpc.call).mockRejectedValue(new Error('private-key-provider-body'));
    await expect(f.open()).rejects.toThrow('本机登录');
    const g = fixture();
    vi.mocked(g.rpc.call).mockResolvedValue({ protocolVersion: 2 });
    await expect(g.open()).rejects.toThrow('ACP 协议');
  });

  it('keeps long inference alive past 15 minutes while streaming updates, then times out after 15 minutes of silence', async () => {
    vi.useFakeTimers();
    try {
      let finishCall: ((v: unknown) => void) | undefined;
      let capturedSessionId = '';
      const rpc: GeminiRpc = {
        notify: vi.fn(),
        respond: vi.fn(),
        onNotification: () => undefined,
        onRequest: () => undefined,
        onClose: () => undefined,
        close: vi.fn(() => finishCall?.({ stopReason: 'cancelled' })),
        call: vi.fn(async (method) => {
          if (method === 'initialize') return { protocolVersion: 1 };
          if (method === 'session/new') {
            capturedSessionId = 'long-session-1';
            return { sessionId: capturedSessionId };
          }
          if (method === 'session/prompt') {
            return await new Promise((resolve) => {
              finishCall = resolve;
            });
          }
          return {};
        }),
      };
      const controller = new AbortController();
      const adapter = await createAntigravityPlanningAdapter({
        launch: () => rpc,
        cwd: 'isolated',
        signal: controller.signal,
      });

      const pending = adapter.generate(request);
      await vi.waitFor(() => expect(finishCall).toBeDefined());

      // Simulate active streaming over 20 minutes (chunks every 5 minutes).
      for (let i = 0; i < 4; i += 1) {
        await vi.advanceTimersByTimeAsync(300_000);
        rpc.onNotification('session/update', {
          sessionId: capturedSessionId,
          update: {
            sessionUpdate: 'agent_thought_chunk',
            content: { type: 'text', text: 'thinking...' },
          },
        });
      }
      expect(rpc.close).not.toHaveBeenCalled();

      rpc.onNotification('session/update', {
        sessionId: capturedSessionId,
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: '{"ok":true}' },
        },
      });
      finishCall!({ stopReason: 'end_turn' });
      expect(await pending).toEqual({ text: '{"ok":true}' });

      // Now simulate complete silence for 15 minutes -> idle timeout fires and disposes.
      finishCall = undefined;
      const stalled = adapter.generate(request).catch((err) => err);
      await vi.advanceTimersByTimeAsync(1);
      expect(finishCall).toBeDefined();
      await vi.advanceTimersByTimeAsync(899_998);
      expect(rpc.close).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      const err = await stalled;
      expect(err).toMatchObject({ message: expect.stringContaining('连续 15 分钟') });
      expect(rpc.close).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('defaults to gemini-4-neon-medium via session/set_model and respects explicit overrides', async () => {
    const callHistory: Array<{ method: string; params: unknown }> = [];
    const events: string[] = [];
    let rpcRef!: GeminiRpc;
    const makeRpc = (currentModelId: string): GeminiRpc => {
      const rpc: GeminiRpc = {
        notify: vi.fn(),
        respond: vi.fn(),
        onNotification: () => undefined,
        onRequest: () => undefined,
        onClose: () => undefined,
        close: vi.fn(),
        call: vi.fn(async (method, params) => {
          callHistory.push({ method, params });
          if (method === 'initialize') return { protocolVersion: 1 };
          if (method === 'session/new') {
            return {
              sessionId: 'sess-model-1',
              models: {
                currentModelId,
                availableModels: [
                  { modelId: 'gemini-4-neon-high', name: 'Gemini 4 Neon (High)' },
                  { modelId: 'gemini-4-neon-medium', name: 'Gemini 4 Neon (Medium)' },
                  { modelId: 'gemini-pro-orchestrator-neon', name: 'Orchestrator (Neon)' },
                  { modelId: 'gemini-3.8-flash-medium', name: 'Gemini 3.8 Flash (Medium)' },
                ],
              },
            };
          }
          if (method === 'session/prompt') {
            rpc.onNotification('session/update', {
              sessionId: 'sess-model-1',
              update: {
                sessionUpdate: 'agent_message_chunk',
                content: { type: 'text', text: '{"ok":true}' },
              },
            });
            return { stopReason: 'end_turn' };
          }
          return {};
        }),
      };
      rpcRef = rpc;
      return rpc;
    };

    const controller = new AbortController();
    const defaultAdapter = await createAntigravityPlanningAdapter({
      launch: () => makeRpc('gemini-4-neon-high'),
      cwd: 'isolated',
      signal: controller.signal,
      onEvent: (event) => events.push(event.text),
    });
    expect(await defaultAdapter.generate(request)).toEqual({ text: '{"ok":true}' });
    expect(rpcRef.call).toHaveBeenCalledWith('session/set_model', {
      sessionId: 'sess-model-1',
      modelId: 'gemini-4-neon-medium',
    });
    expect(events.some((line) => line.includes('Gemini 4 Neon (Medium)'))).toBe(true);

    callHistory.length = 0;
    const overrideAdapter = await createAntigravityPlanningAdapter({
      launch: () => makeRpc('gemini-4-neon-high'),
      cwd: 'isolated',
      signal: controller.signal,
      preferredModel: 'gemini-3.8-flash-medium',
    });
    await overrideAdapter.generate(request);
    expect(callHistory).toContainEqual({
      method: 'session/set_model',
      params: { sessionId: 'sess-model-1', modelId: 'gemini-3.8-flash-medium' },
    });

    callHistory.length = 0;
    const fallbackEvents: string[] = [];
    const fallbackAdapter = await createAntigravityPlanningAdapter({
      launch: () => makeRpc('gemini-4-neon-high'),
      cwd: 'isolated',
      signal: controller.signal,
      preferredModel: 'nonexistent-model',
      onEvent: (event) => fallbackEvents.push(event.text),
    });
    await fallbackAdapter.generate(request);
    expect(callHistory.some((entry) => entry.method === 'session/set_model')).toBe(false);
    expect(fallbackEvents.some((line) => line.includes('回退默认模型'))).toBe(true);
  });

  it('advertises supportsImages and forwards image content blocks when ACP initialize reports promptCapabilities.image', async () => {
    const sentPrompts: unknown[] = [];
    const makeVisionRpc = (withImageCap: boolean): GeminiRpc => ({
      notify: vi.fn(),
      respond: vi.fn(),
      onNotification: () => undefined,
      onRequest: () => undefined,
      onClose: () => undefined,
      close: vi.fn(),
      call: vi.fn(async (method, params) => {
        if (method === 'initialize') {
          return {
            protocolVersion: 1,
            agentCapabilities: withImageCap ? { promptCapabilities: { image: true } } : {},
          };
        }
        if (method === 'session/new') return { sessionId: 'sess-img' };
        if (method === 'session/prompt') {
          sentPrompts.push((params as { prompt: unknown[] }).prompt);
          visionRpc.onNotification('session/update', {
            sessionId: 'sess-img',
            update: {
              sessionUpdate: 'agent_message_chunk',
              content: { type: 'text', text: '{"ok":true}' },
            },
          });
          return { stopReason: 'end_turn' };
        }
        return {};
      }),
    });
    const visionRpc = makeVisionRpc(true);
    const controller = new AbortController();
    const visionAdapter = await createAntigravityPlanningAdapter({
      launch: () => visionRpc,
      cwd: 'isolated',
      signal: controller.signal,
    });
    expect(visionAdapter.capabilities).toEqual({ multimodal: true, supportsImages: true });
    await visionAdapter.generate({
      ...request,
      attachments: [
        {
          kind: 'image',
          mimeType: 'image/png',
          data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+afo0AAAAASUVORK5CYII=',
        },
      ],
    });
    expect(sentPrompts[0]).toEqual([
      {
        type: 'image',
        mimeType: 'image/png',
        data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+afo0AAAAASUVORK5CYII=',
      },
      expect.objectContaining({ type: 'text' }),
    ]);

    const textOnlyRpc = makeVisionRpc(false);
    const textOnlyAdapter = await createAntigravityPlanningAdapter({
      launch: () => textOnlyRpc,
      cwd: 'isolated',
      signal: controller.signal,
    });
    expect(textOnlyAdapter.capabilities).toEqual({ multimodal: false, supportsImages: false });
  });
});
