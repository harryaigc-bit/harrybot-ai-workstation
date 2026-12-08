import { expect, it, vi } from 'vitest';
import { synthesizeWithVolcengine } from './volcengine-voice-provider';
import { encodeMono16Wav } from './wav-dsp';
const credentials = { enabled: true, appId: 'app', accessToken: 'key', cluster: '', resourceId: '' };
const item = { text: 'test', speakerName: 'test', gender: 'male' as const };
it.each(['https://user:pass@openspeech.bytedance.com/api/v1/tts?x=1', 'https://openspeech.bytedance.com/api/v1/tts?x=1', 'https://openspeech.bytedance.com/api/v1/tts#frag'])('rejects unsafe endpoint %s before network access', async (endpoint) => {
 const fetchImpl = vi.fn(async () => new Response('{}')) as unknown as typeof fetch;
 await expect(synthesizeWithVolcengine({ ...credentials, endpoint }, item, fetchImpl)).rejects.toThrow(/地址/);
 expect(fetchImpl).not.toHaveBeenCalled();
});
it('allows a normal official endpoint', async () => {
 const wav = encodeMono16Wav(new Float32Array(2400), 24000);
 const fetchImpl = vi.fn(async () => Response.json({ data: wav.toString('base64'), code: 3000 })) as unknown as typeof fetch;
 expect((await synthesizeWithVolcengine({ ...credentials, endpoint: 'https://openspeech.bytedance.com/api/v1/tts' }, item, fetchImpl)).wavBytes).toEqual(wav);
});
