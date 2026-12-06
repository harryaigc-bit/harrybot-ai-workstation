import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createCodexTools } from './codex-tools';
describe('embedded tool bridge uses existing MCP validation', () => {
  it('advertises scoped tools and rejects invalid arguments before invoking application services', async () => {
    const invoke = vi.fn(async () => ({ total: 42 }));
    const bridge = await createCodexTools(
      { id: 'embedded', projectId: randomUUID(), tools: ['query_reference_db'] },
      invoke,
    );
    try {
      expect(bridge.definitions.map((d) => d.name)).toEqual(['query_reference_db']);
      expect(
        (await bridge.call('query_reference_db', { keywords: [] }, new AbortController().signal)).isError,
      ).toBe(true);
      expect(invoke).not.toHaveBeenCalled();
      expect(
        (await bridge.call('query_reference_db', { query: '微笑' }, new AbortController().signal))
          .isError,
      ).not.toBe(true);
      expect(invoke).toHaveBeenCalledOnce();
    } finally {
      await bridge.close();
    }
  });
  it('SDK cancellation reaches the active business operation', async () => {
    let activeSignal: AbortSignal | undefined;
    let started!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const bridge = await createCodexTools(
      { id: 'embedded', projectId: randomUUID(), tools: ['query_reference_db'] },
      async (_owner, _tool, _input, signal) => {
        activeSignal = signal;
        started();
        return new Promise((resolve) =>
          signal.addEventListener('abort', () => resolve({ stopped: true }), { once: true }),
        );
      },
    );
    try {
      const controller = new AbortController();
      const pending = bridge.call('query_reference_db', { query: 'test' }, controller.signal);
      const rejected = expect(pending).rejects.toThrow();
      await ready;
      controller.abort();
      await rejected;
      await vi.waitFor(() => expect(activeSignal?.aborted).toBe(true));
    } finally {
      await bridge.close();
    }
  });
});
