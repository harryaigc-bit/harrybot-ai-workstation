import { afterEach, describe, expect, it, vi } from 'vitest';
import { probeGeminiMcp } from './gemini-mcp-connectivity';

const origin = 'https://workstation.example.com';
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

function mockDeadlineClock() {
  vi.useFakeTimers();
  return vi.spyOn(AbortSignal, 'timeout').mockImplementation((duration) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), duration);
    return controller.signal;
  });
}

describe('Gemini MCP public HTTPS probe', () => {
  it('accepts matching metadata on a slow HTTPS connection', async () => {
    const deadline = mockDeadlineClock();
    const request = vi.fn<typeof fetch>((_url, options) => new Promise((resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true });
      setTimeout(() => resolve(Response.json({ resource: origin + '/mcp' })), 9_200);
    }));
    const probe = probeGeminiMcp(origin, request);
    await vi.advanceTimersByTimeAsync(9_200);
    await expect(probe).resolves.toMatchObject({ ok: true });
    expect(deadline).toHaveBeenCalledWith(20_000);
    expect(request).toHaveBeenCalledWith(origin + '/.well-known/oauth-protected-resource/mcp', {
      redirect: 'error', signal: expect.any(AbortSignal),
    });
  });

  it('reports a probe timeout separately from an HTTP or metadata error', async () => {
    mockDeadlineClock();
    const request = vi.fn<typeof fetch>((_url, options) => new Promise((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true });
    }));
    const probe = probeGeminiMcp(origin, request);
    await vi.advanceTimersByTimeAsync(20_000);
    await expect(probe).resolves.toMatchObject({ ok: false, message: expect.stringContaining('超时') });
  });

  it.each([
    [() => new Response(null, { status: 502 }), 'HTTP 502'],
    [() => Response.json({ resource: 'https://elsewhere.example.com/mcp' }), '不一致'],
    [() => new Response('<html>Gateway</html>'), 'JSON'],
  ])('reports invalid gateway responses without treating them as connected', async (response, detail) => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(response());
    await expect(probeGeminiMcp(origin, request)).resolves.toMatchObject({
      ok: false, message: expect.stringContaining(detail),
    });
  });
});
