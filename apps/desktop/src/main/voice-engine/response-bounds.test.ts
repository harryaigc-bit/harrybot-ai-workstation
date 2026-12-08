import { describe, expect, it, vi } from 'vitest';
import { cloneAndSynthesizeOpenSource } from './opensource-zeroshot-provider';
import { synthesizeWithVolcengine } from './volcengine-voice-provider';
const item = { text: 'test', speakerName: 'test', gender: 'male' as const };
const config = { enabled: true, engine: 'cosyvoice2' as const, baseUrl: 'http://localhost:9880', apiMode: 'openai_audio' as const };
const credentials = { enabled: true, appId: 'app', accessToken: 'token', cluster: '', resourceId: '', endpoint: 'https://openspeech.bytedance.com/api/v1/tts' };
describe('voice response bounds', () => {
  it.each(['local-json', 'local-wav', 'volcengine'])('cancels oversized %s while streaming', async (kind) => {
    const cancel = vi.fn();
    let chunks = 0;
    const body = new ReadableStream<Uint8Array>({ pull(controller) { chunks++; controller.enqueue(new Uint8Array(1024 * 1024)); if (chunks === 100) controller.close(); }, cancel });
    const response = new Response(body, { headers: { 'content-type': kind === 'local-wav' ? 'audio/wav' : 'application/json' } });
    const fetchImpl = vi.fn(async () => response) as unknown as typeof fetch;
    const result = kind === 'volcengine' ? synthesizeWithVolcengine(credentials, item, fetchImpl) : cloneAndSynthesizeOpenSource(config, item, fetchImpl);
    await expect(result).rejects.toThrow(/limit|上限/);
    expect(cancel).toHaveBeenCalledOnce();
    expect(chunks).toBeLessThanOrEqual(34);
  });
});
