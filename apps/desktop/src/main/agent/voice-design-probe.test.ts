import { expect, it, vi } from 'vitest';
import { testCloudVoiceDesignConnection } from './voice-design-provider';
it('checks MiniMax reachability with one free OPTIONS request and no synthesis body', async () => {
 const fetchImpl = vi.fn(async () => new Response(null, { status: 405 })) as unknown as typeof fetch;
 const result = await testCloudVoiceDesignConnection({ enabled: true, providerKind: 'minimax_voice_design', apiKey: 'key', endpoint: 'https://api.minimaxi.com/v1/voice_design', groupId: 'group' }, fetchImpl);
 expect(fetchImpl).toHaveBeenCalledOnce();
 const init = vi.mocked(fetchImpl).mock.calls[0]![1]!;
 expect(init.method).toBe('OPTIONS');
 expect(init.body).toBeUndefined();
 expect(result.ok).toBe(true);
 expect(result.message).toContain('可达');
});
