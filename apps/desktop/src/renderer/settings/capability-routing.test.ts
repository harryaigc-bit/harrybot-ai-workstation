// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ANTIGRAVITY_PLANNING_MODEL_ID,
  CODEX_PLANNING_MODEL_ID,
} from '../../shared/prompt-planning';
import {
  buildCapabilityRouteGroups,
  CAPABILITY_DOMAIN_IDS,
  decodeCapabilityRouteValue,
  encodeCapabilityRouteValue,
  readCapabilityRoute,
  readCapabilityRouting,
  resolvePromptPlanningModelFromRoute,
  resolveSelectedRouteValue,
  writeCapabilityRoute,
  type CapabilityRouteSources,
} from './capability-routing';

function makeSources(): CapabilityRouteSources {
  return {
    agentStatus: {
      address: 'http://127.0.0.1:43127/mcp',
      hosts: ['127.0.0.1'],
      port: 43127,
      clients: [{ id: 'cli-cursor', name: 'Cursor', tools: ['read_writing'], projectId: 'p1' }],
      image: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-image-1.5', configured: true },
      assistantApi: {
        provider: 'deepseek',
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
        configured: true,
      },
      nanoRefine: { available: true, autoAfterSheet: true, mode: 'sheet_and_closeup' },
      cli: {
        codex: { installed: true, label: 'Codex CLI 已安装' },
        antigravity: { installed: true, label: 'Antigravity CLI 已安装' },
        claude: { installed: false, label: '未安装' },
        qwen: { installed: true, label: 'Qwen Code 已安装' },
        npmAvailable: true,
        wingetAvailable: true,
      },
      geminiMcp: {
        address: 'https://gemini.ts.net/mcp',
        projectId: 'p1',
        production: true,
        running: true,
      },
      projectId: 'p1',
      codexStdioConfig: '{}',
    },
    promptProvider: {
      providerId: 'prompt-1',
      purpose: 'PROMPT',
      providerType: 'CUSTOM_LLM',
      displayName: 'DeepSeek Prompt',
      baseUrl: 'https://api.deepseek.com/v1',
      providerMode: 'CLOUD',
      credential: { configured: true, status: 'PENDING', updatedAt: null },
      credentialRequired: true,
      updatedAt: '2026-12-06T00:00:00.000Z',
      connection: { status: 'CONNECTED', label: '已连接', testedAt: null },
      enabled: true,
      isDefault: true,
      defaultModelId: 'pm-1',
      models: [
        {
          modelProfileId: 'pm-1',
          modelId: 'deepseek-reasoner',
          displayName: 'deepseek-reasoner',
          capabilities: ['TEXT_PLANNING'],
          enabled: true,
        },
      ],
    },
    videoProviders: [
      {
        providerId: 'vid-1',
        purpose: 'VIDEO',
        providerType: 'CUSTOM_VIDEO',
        displayName: 'Runway Gateway',
        baseUrl: 'https://vid1.example.com',
        providerMode: 'CLOUD',
      credential: { configured: true, status: 'PENDING', updatedAt: null },
      credentialRequired: true,
      updatedAt: '2026-12-06T00:00:00.000Z',
        connection: { status: 'UNTESTED', label: '待测', testedAt: null },
        enabled: true,
        isDefault: true,
        defaultModelId: 'vm-1',
        models: [
          {
            modelProfileId: 'vm-1',
            modelId: 'gen4',
            displayName: 'gen4',
            capabilities: ['VIDEO_GENERATION'],
            enabled: true,
          },
        ],
      },
      {
        providerId: 'vid-2',
        purpose: 'VIDEO',
        providerType: 'CUSTOM_VIDEO',
        displayName: 'Veo Gateway',
        baseUrl: 'https://vid2.example.com',
        providerMode: 'CLOUD',
      credential: { configured: true, status: 'PENDING', updatedAt: null },
      credentialRequired: true,
      updatedAt: '2026-12-06T00:00:00.000Z',
        connection: { status: 'CONNECTED', label: '已连接', testedAt: null },
        enabled: true,
        isDefault: false,
        defaultModelId: 'vm-2',
        models: [
          {
            modelProfileId: 'vm-2',
            modelId: 'veo_3_1',
            displayName: 'veo_3_1',
            capabilities: ['VIDEO_GENERATION'],
            enabled: true,
          },
        ],
      },
    ],
    colab: {
      auth: { loggedIn: true, email: 'creator@example.com' },
      environment: { checked: true },
      config: { gpu: 'A100' },
      stageLabel: '已就绪',
    } as CapabilityRouteSources['colab'],
    comfy: {
      status: 'CONNECTED',
      endpoint: 'http://127.0.0.1:8188',
      source: 'SESSION',
      revision: 1,
      frontendReady: true,
      frontendVersion: '1.0.0',
      message: null,
    },
    hasOllama: true,
  };
}

describe('capability-routing', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('defines strictly the 4 domains and 3 channel groups (CLI/API/MCP) without any all category', () => {
    expect(CAPABILITY_DOMAIN_IDS).toEqual(['assistant', 'prompt', 'video', 'image']);
    const sources = makeSources();
    for (const domain of CAPABILITY_DOMAIN_IDS) {
      const groups = buildCapabilityRouteGroups(domain, sources);
      expect(groups.map((g) => g.channel)).toEqual(['cli', 'api', 'mcp']);
      expect(groups.map((g) => g.label)).toEqual(['CLI', 'API', 'MCP']);
    }
  });

  it('populates configured CLI, API, and MCP options for every domain', () => {
    const sources = makeSources();
    const assistant = buildCapabilityRouteGroups('assistant', sources);
    expect(assistant[0]?.options.map((o) => o.targetId)).toContain('ollama');
    expect(assistant[0]?.options.map((o) => o.targetId)).toEqual(
      expect.arrayContaining(['opencode', 'cursor', 'kimi']),
    );
    expect(assistant[1]?.options[0]?.label).toContain('deepseek-chat');
    expect(assistant[1]?.options.map((o) => o.targetId)).toContain('ollama');
    expect(assistant[2]?.options.map((o) => o.targetId)).toEqual(['gemini', 'client:cli-cursor', 'local']);

    const prompt = buildCapabilityRouteGroups('prompt', sources);
    expect(prompt[1]?.options[0]?.label).toContain('deepseek-reasoner');

    const video = buildCapabilityRouteGroups('video', sources);
    expect(video[1]?.options.map((o) => o.targetId)).toEqual(['video:vid-1', 'video:vid-2']);
    expect(resolveSelectedRouteValue({ channel: 'api', targetId: 'video-default' }, video)).toBe(
      'api:video:vid-1',
    );

    const image = buildCapabilityRouteGroups('image', sources);
    expect(image[0]?.options.map((o) => o.targetId)).toEqual(['codex', 'antigravity', 'comfyui']);
    expect(image[1]?.options[0]?.label).toContain('gpt-image-1.5');
  });

  it('persists per-domain selection and resolves prompt planning model route', () => {
    const defaults = readCapabilityRouting();
    expect(defaults.prompt).toEqual({ channel: 'api', targetId: 'prompt' });

    writeCapabilityRoute('assistant', { channel: 'mcp', targetId: 'gemini' });
    writeCapabilityRoute('prompt', { channel: 'cli', targetId: 'antigravity' });
    writeCapabilityRoute('image', { channel: 'api', targetId: 'image' });

    expect(readCapabilityRoute('assistant')).toEqual({ channel: 'mcp', targetId: 'gemini' });
    expect(readCapabilityRoute('image')).toEqual({ channel: 'api', targetId: 'image' });
    expect(decodeCapabilityRouteValue(encodeCapabilityRouteValue({ channel: 'api', targetId: 'video:v2' }))).toEqual({
      channel: 'api',
      targetId: 'video:v2',
    });

    const models = {
      planning: [
        { id: 'api-p1', label: 'API', available: true },
        { id: CODEX_PLANNING_MODEL_ID, label: 'Codex', available: true },
        { id: ANTIGRAVITY_PLANNING_MODEL_ID, label: 'AGY', available: true },
      ],
      execution: [],
    };
    expect(resolvePromptPlanningModelFromRoute(models as never)).toBe(ANTIGRAVITY_PLANNING_MODEL_ID);
  });
});
