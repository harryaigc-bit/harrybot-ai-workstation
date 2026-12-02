import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { commandSchema } from './contracts';
import { AgentSettings } from './settings';
describe('agent encrypted settings', () => {
  function fixture() {
    let raw: string | null = null;
    const secrets = new Map<string, string>();
    const vault = {
      isAvailable: () => true,
      store: (value: string) => {
        const h = `hairuibo-safe-storage:${randomUUID()}`;
        secrets.set(h, value);
        return h;
      },
      read: (h: string) => secrets.get(h) ?? null,
      remove: (h: string) => {
        secrets.delete(h);
      },
    };
    const storage = {
      read: () => raw,
      write: (value: string) => {
        raw = value;
      },
    };
    return { settings: new AgentSettings(storage, vault), vault, storage, raw: () => raw };
  }
  it('persists handles only; retains per-client scopes after reload and revokes immediately', () => {
    const f = fixture();
    const projectId = randomUUID();
    const a = f.settings.issue('a', ['query_reference_db'], projectId);
    const b = f.settings.issue('b', ['generate_three_view'], 'general-character-library');
    expect(f.raw()).not.toContain(a);
    expect(f.raw()).not.toContain(b);
    const restored = new AgentSettings(f.storage, f.vault);
    expect(restored.authenticate(a)).toMatchObject({ tools: ['query_reference_db'], projectId });
    restored.revoke(restored.view().clients[0]!.id);
    expect(restored.authenticate(a)).toBeNull();
    expect(restored.authenticate(b)).not.toBeNull();
    expect(restored.authenticate('invalid')).toBeNull();
  });
  it('does not reuse saved API key for a changed origin or accept credential-bearing URLs', () => {
    const f = fixture();
    f.settings.saveImage({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-image-1',
      apiKey: 'test-only-secret',
    });
    expect(f.raw()).not.toContain('test-only-secret');
    expect(JSON.stringify(f.settings.view())).not.toContain('test-only-secret');
    expect(() =>
      f.settings.saveImage({ baseUrl: 'https://other.test/v1', model: 'model' }),
    ).toThrow('重新填写');
    expect(() =>
      f.settings.saveImage({ baseUrl: 'https://name:password@example.test/v1', model: 'model' }),
    ).toThrow();
    expect(() =>
      f.settings.saveImage({ baseUrl: 'http://example.test/v1', model: 'model' }),
    ).toThrow();
    f.settings.saveImage({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-image-1.5' });
    expect(f.settings.imageConnection().secret).toBe('test-only-secret');
  });
  it('defaults nanoRefine settings and persists toggles across reload', () => {
    const f = fixture();
    expect(f.settings.nanoRefine()).toEqual({ autoAfterSheet: true, mode: 'sheet_and_closeup' });
    f.settings.saveNanoRefine({ autoAfterSheet: false, mode: 'all_views' });
    const restored = new AgentSettings(f.storage, f.vault);
    expect(restored.nanoRefine()).toEqual({ autoAfterSheet: false, mode: 'all_views' });
  });
  it.each(['assistant', 'prompt_config'])('loads the retired %s prompt route from older installations', (route) => {
    const f = fixture();
    f.settings.saveAssistantApi({
      provider: 'custom',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'qwen3:8b',
    });
    f.storage.write(JSON.stringify({ ...JSON.parse(f.raw()!), assistantPromptRoute: route }));

    const restored = new AgentSettings(f.storage, f.vault);
    expect(restored.assistantApiConnection()).toMatchObject({
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'qwen3:8b',
    });
    expect(f.raw()).toContain('assistantPromptRoute');
    restored.setPort(43128);
    expect(f.raw()).not.toContain('assistantPromptRoute');
  });
  it('validates installCli and assistantApi agent commands strictly', () => {
    for (const provider of ['codex', 'antigravity', 'claude', 'qwen'] as const) {
      expect(commandSchema.parse({ action: 'installCli', provider })).toEqual({
        action: 'installCli',
        provider,
      });
    }
    expect(() => commandSchema.parse({ action: 'installCli', provider: 'gemini' })).toThrow();
    expect(() => commandSchema.parse({ action: 'installCli', provider: 'other' })).toThrow();
    expect(
      commandSchema.parse({
        action: 'saveAssistantApi',
        provider: 'deepseek',
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
        apiKey: 'secret',
      }),
    ).toMatchObject({ provider: 'deepseek', model: 'deepseek-chat' });
    expect(commandSchema.parse({ action: 'testAssistantApi' })).toEqual({
      action: 'testAssistantApi',
    });
    const projectId = randomUUID();
    const characterId = randomUUID();
    const stateId = randomUUID();
    expect(
      commandSchema.parse({
        action: 'generateVoiceprint',
        input: { projectId, characterId, stateId },
      }),
    ).toEqual({
      action: 'generateVoiceprint',
      input: { projectId, characterId, stateId },
    });
    expect(() =>
      commandSchema.parse({
        action: 'generateVoiceprint',
        input: { projectId, characterId: 'not-a-uuid' },
      }),
    ).toThrow();
  });
  it('stores encrypted assistantApi keys and supports loopback local endpoints without keys', () => {
    const f = fixture();
    f.settings.saveAssistantApi({
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4.1',
      apiKey: 'assistant-secret',
    });
    expect(f.raw()).not.toContain('assistant-secret');
    expect(f.settings.view().assistantApi).toEqual({
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4.1',
      configured: true,
    });
    expect(() =>
      f.settings.saveAssistantApi({
        provider: 'deepseek',
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
      }),
    ).toThrow('重新填写');
    f.settings.saveAssistantApi({
      provider: 'custom',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'qwen2.5',
    });
    expect(f.settings.assistantApiConnection()).toEqual({
      provider: 'custom',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'qwen2.5',
      secret: null,
    });
    const restored = new AgentSettings(f.storage, f.vault);
    restored.saveAssistantApi({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1' });
    expect(restored.assistantApiConnection().secret).toBe('assistant-secret');
    expect(f.raw()).not.toContain('assistant-secret');
  });
});
