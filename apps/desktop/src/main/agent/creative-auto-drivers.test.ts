import { expect, it, vi } from 'vitest';
import { inferCreativeWithApi } from './creative-auto-drivers';
const connection = { provider: 'openai' as const, baseUrl: 'https://test.example/v1', model: 'test', secret: 'test' };
const request = { driver: 'assistant_api' as const, systemPrompt: 'system', prompt: 'prompt', signal: new AbortController().signal };

it.each([200, 400, 422])('stops oversized streamed API responses for HTTP %s', async (status) => {
  let emitted = 0;
  let cancelled = false;
  const chunk = new TextEncoder().encode('x'.repeat(16 * 1024));
  const response = new Response(new ReadableStream<Uint8Array>({
    pull(controller) {
      if (++emitted > 512) controller.close();
      else controller.enqueue(chunk);
    },
    cancel() { cancelled = true; },
  }), { status });
  await expect(inferCreativeWithApi(connection, request, vi.fn(async () => response))).rejects.toThrow('上限');
  expect(cancelled).toBe(true);
  expect(emitted).toBeLessThanOrEqual(status === 200 ? 258 : 6);
});

it('rejects oversized declared length before reading and keeps JSON-mode retry working', async () => {
  let cancelled = false;
  const oversized = new Response(new ReadableStream({ cancel() { cancelled = true; } }), {
    headers: { 'Content-Length': String(8 * 1024 * 1024) },
  });
  await expect(inferCreativeWithApi(connection, request, vi.fn(async () => oversized))).rejects.toThrow('上限');
  expect(cancelled).toBe(true);
  const send = vi.fn().mockResolvedValueOnce(new Response('response_format is unsupported', { status: 400 }))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '正常回复' } }] }));
  expect(await inferCreativeWithApi(connection, request, send)).toBe('正常回复');
  expect(JSON.parse(send.mock.calls[1]![1].body)).not.toHaveProperty('response_format');
});
