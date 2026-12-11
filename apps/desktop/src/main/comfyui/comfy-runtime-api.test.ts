import { expect, it } from 'vitest';
import { ExecutionFailureError } from '@hairuibo/execution-domain';
import { endpointUrl, findTrackedVideoPrompt, readQueue, readRuntimeVersion } from './comfy-runtime-api';

const endpoint = { baseUrl: 'http://127.0.0.1:8188/' } as never;
for (const operation of [readQueue, readRuntimeVersion]) {
  it(`report-06: ${operation.name} cancels chunked JSON above 8 MiB`, async () => {
    let chunks = 0;
    let cancelled = false;
    const response = new Response(new ReadableStream({
      pull(controller) {
        if (++chunks > 1024) return controller.close();
        controller.enqueue(new Uint8Array(64 * 1024).fill(32));
      },
      cancel() { cancelled = true; },
    }));
    await expect(operation(async () => response, endpoint, new AbortController().signal))
      .rejects.toThrow(/8 MiB/u);
    expect(cancelled).toBe(true);
    expect(chunks).toBeLessThanOrEqual(130);
  });
}
it('report-06: accepts a small queue JSON', async () => {
  const value = await readQueue(async () => Response.json({ queue_running: [[0, 'job-1']], queue_pending: [] }), endpoint, new AbortController().signal);
  expect(value).toEqual({ running: ['job-1'], pending: [] });
});

it('preserves reverse-proxy subpaths and falls back to max_items=20 when history(100) exceeds 8 MiB', async () => {
  expect(endpointUrl('https://proxy.example.com/comfy', '/api/prompt').toString()).toBe(
    'https://proxy.example.com/comfy/api/prompt',
  );
  const subEndpoint = { baseUrl: 'https://proxy.example.com/comfy' } as never;
  const seenUrls: string[] = [];
  const found = await findTrackedVideoPrompt(
    async (url) => {
      seenUrls.push(String(url));
      if (String(url).endsWith('/api/queue')) {
        return Response.json({ queue_running: [], queue_pending: [] });
      }
      if (String(url).includes('max_items=100')) {
        return new Response('{}', { headers: { 'content-length': String(9 * 1024 * 1024) } });
      }
      return Response.json({
        'prompt-42': { prompt: [0, 'prompt-42', {}, { hairuibo_video_job: 'track-1' }] },
      });
    },
    subEndpoint,
    'track-1',
    new AbortController().signal,
  );
  expect(found).toBe('prompt-42');
  expect(seenUrls).toEqual([
    'https://proxy.example.com/comfy/api/queue',
    'https://proxy.example.com/comfy/api/history?max_items=100',
    'https://proxy.example.com/comfy/api/history?max_items=20',
  ]);

  await expect(
    findTrackedVideoPrompt(
      async (url) => {
        if (String(url).endsWith('/api/queue')) return Response.json({});
        return new Response('{}', { headers: { 'content-length': String(9 * 1024 * 1024) } });
      },
      subEndpoint,
      'track-1',
      new AbortController().signal,
    ),
  ).rejects.toBeInstanceOf(ExecutionFailureError);
});
