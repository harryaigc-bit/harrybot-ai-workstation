import { expect, it } from 'vitest';
import { readQueue, readRuntimeVersion } from './comfy-runtime-api';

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
