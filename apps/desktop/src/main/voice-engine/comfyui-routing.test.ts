import { expect, it, vi } from 'vitest';
import { cloneAndSynthesizeOpenSource, designVoiceByOpenSourcePrompt } from './opensource-zeroshot-provider';
import { VoiceProviderRegistry } from './registry';
import { encodeMono16Wav } from './wav-dsp';
const endpoint = 'http://127.0.0.1:8188/voice/synthesize';
const config = { enabled: true, engine: 'cosyvoice2' as const, baseUrl: 'http://127.0.0.1:9880', apiMode: 'comfyui' as const, comfyEndpointUrl: endpoint };
const wav = encodeMono16Wav(new Float32Array(2400), 24000);
it('routes design and cloned dialogue to the configured ComfyUI endpoint', async () => {
 const urls: string[] = [];
 const fetchImpl = vi.fn(async (url) => { urls.push(String(url)); return new Response(new Uint8Array(wav)); }) as unknown as typeof fetch;
 await designVoiceByOpenSourcePrompt(config, { designPrompt: 'natural', sampleText: 'hello', gender: 'male', speedRatio: 1, pitchShiftSemitones: 0 }, fetchImpl);
 await cloneAndSynthesizeOpenSource(config, { text: 'hello', speakerName: 'speaker', gender: 'male', seedAudioBytes: wav }, fetchImpl);
 expect(urls).toEqual(Array(4).fill(endpoint));
});
it('forwards the configured endpoint through the registry used by audio-first', async () => {
 const fetchImpl = vi.fn(async () => new Response(new Uint8Array(wav))) as unknown as typeof fetch;
 const registry = new VoiceProviderRegistry({ preferredProvider: 'cosyvoice2_local', openSource: { ...config, comfyEndpointUrl: undefined }, comfyEndpointUrl: endpoint,
 volcengine: { enabled: false, appId: '', accessToken: null, cluster: '', resourceId: '', endpoint: '' } }, { fetchImpl });
 await registry.synthesizeDialogueLine({ text: 'hello', speakerName: 'speaker', gender: 'male' });
 expect(fetchImpl).toHaveBeenCalledWith(endpoint, expect.anything());
});
import { AgentSettings } from '../agent/settings';
import type { CredentialVault } from '@hairuibo/database';
it('persists the ComfyUI endpoint through settings save and reload', () => {
 let saved: string | null = null;
 const storage = { read: () => saved, write: (value: string) => { saved = value; } };
 const vault = { read: () => null } as unknown as CredentialVault;
 new AgentSettings(storage, vault).saveVoiceEngine({ openSource: config });
 expect(new AgentSettings(storage, vault).voiceEngineCredentials().openSource.comfyEndpointUrl).toBe(endpoint);
});
