// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AgentSection } from './AgentSection';
import { ThreeViewControl } from '../characters/ThreeViewControl';
import type { HairuiboAgentApi } from '../../shared/agent';
import { FeedbackProvider } from '../shell/FeedbackProvider';

vi.mock('../characters/AssetMedia', () => ({ AssetMedia: () => null }));
describe('agent user controls', () => {
  afterEach(() => {
    cleanup();
    delete window.hairuiboAgent;
  });
  function setup() {
    const status = {
      address: null,
      hosts: ['127.0.0.1'],
      port: 43127,
      clients: [],
      image: { baseUrl: 'https://api.openai.com/v1', model: '', configured: false },
      projectId: null,
      codexStdioConfig: 'test configuration',
    };
    const generated = {
      sheetAssetId: 'sheet',
      views: [{}, {}, {}, {}],
      upscale: { status: 'complete' },
    };
    const api = {
      status: vi.fn().mockResolvedValue(status),
      start: vi.fn().mockResolvedValue({ ...status, address: 'http://127.0.0.1:43127/mcp' }),
      stop: vi.fn().mockResolvedValue(status),
      issue: vi.fn().mockResolvedValue({ token: 'test-token', status }),
      revoke: vi.fn().mockResolvedValue(status),
      saveImage: vi.fn().mockResolvedValue(status),
      generate: vi.fn().mockResolvedValue(generated),
      onAssetsChanged: () => () => undefined,
    } satisfies HairuiboAgentApi;
    window.hairuiboAgent = api;
    return api;
  }
  it('uses explicit scopes, MCP presets, CLI 4-platform cards and masks the newly issued token', async () => {
    const api = setup();
    const base = await api.status();
    const installCli = vi.fn().mockResolvedValue({
      launched: true,
      method: 'npm' as const,
      message: '已启动 Claude Code CLI 安装程序',
    });
    window.hairuiboAgent = {
      ...api,
      status: vi.fn().mockResolvedValue({
        ...base,
        cli: {
          codex: { installed: true, label: '已检测到本机 Codex CLI' },
          antigravity: { installed: true, label: '已检测到本机反重力 CLI' },
          claude: { installed: false, label: '未检测到本机 Claude Code CLI' },
          qwen: { installed: false, label: '未检测到本机 Qwen Code CLI' },
          npmAvailable: true,
          wingetAvailable: true,
        },
      }),
      installCli,
    };
    render(<AgentSection />);
    await waitFor(() => expect(screen.getByText('已检测 2/4 个 CLI')).toBeTruthy());

    // Test preset switching to readonly & issuing masked token
    fireEvent.click(screen.getByText('只读查看（安全模式）'));
    fireEvent.change(screen.getByLabelText('客户端名称'), { target: { value: 'phone' } });
    fireEvent.click(screen.getByText('创建客户端令牌'));
    await waitFor(() =>
      expect(api.issue).toHaveBeenCalledWith(
        'phone',
        ['agent_context', 'query_reference_db', 'read_writing', 'list_creative_actions'],
        'general-character-library',
      ),
    );
    expect(screen.getByLabelText('新令牌（仅本次可复制）').getAttribute('type')).toBe('password');
    expect(document.body.textContent).not.toContain('test-token');

    // Trigger secondary CLI installation
    fireEvent.click(screen.getByText('一键安装 Claude Code'));
    await waitFor(() => expect(installCli).toHaveBeenCalledWith('claude'));
  });
  it('sends reference asset and description to one generation action', async () => {
    const api = setup();
    render(
      <ThreeViewControl
        projectId="project"
        stateId="state"
        referenceAsset={{
          referenceId: 'ref',
          assetId: 'portrait',
          name: '角色特写.png',
          role: 'FACE_CLOSEUP',
          versionId: null,
          mimeType: 'image/png',
        }}
        readOnly={false}
      />,
      { wrapper: FeedbackProvider },
    );
    fireEvent.click(screen.getByText('一键生成四视图'));
    fireEvent.change(screen.getByLabelText('补充要求'), { target: { value: '黑色短发' } });
    fireEvent.click(screen.getByText('开始生成'));
    await waitFor(() => expect(screen.getByText('四视图已保存')).toBeTruthy());
    expect(api.generate).toHaveBeenCalledTimes(1);
    expect(api.generate.mock.calls[0]?.[0]).toMatchObject({
      referenceAssetId: 'portrait',
      description: '黑色短发',
    });
  });
  it('saves Nano CLI auto-refine preference from AgentSection when supported', async () => {
    const api = setup();
    const saveNanoRefine = vi.fn().mockResolvedValue({
      ...(await api.status()),
      nanoRefine: { available: true, autoAfterSheet: false, mode: 'all_views' as const },
    });
    window.hairuiboAgent = {
      ...api,
      status: vi.fn().mockResolvedValue({
        ...(await api.status()),
        nanoRefine: { available: true, autoAfterSheet: true, mode: 'sheet_and_closeup' as const },
      }),
      saveNanoRefine,
    };
    render(<AgentSection />);
    await waitFor(() => expect(screen.getByText('本机 Antigravity CLI 已就绪（免 API Key）')).toBeTruthy());
    fireEvent.click(screen.getByLabelText('Codex 生成底图后自动 Nano 精修'));
    await waitFor(() => expect(saveNanoRefine).toHaveBeenCalledWith(false, 'sheet_and_closeup'));
    fireEvent.change(screen.getByLabelText('Nano 默认精修模式'), { target: { value: 'all_views' } });
    await waitFor(() => expect(saveNanoRefine).toHaveBeenCalledWith(false, 'all_views'));
  });
  it('shows Kokoro voiceprint engine status and triggers installation from AgentSection', async () => {
    const api = setup();
    const base = await api.status();
    const installVoiceprintEngine = vi.fn().mockResolvedValue({
      ...base,
      voiceprintEngine: {
        installed: true,
        installing: false,
        engineName: 'sherpa-onnx-kokoro-v1.1-zh' as const,
        engineLabel: 'Kokoro v1.1-zh 本地开源真人语音（免费离线）',
        modelDir: 'C:\\voiceprint-tts\\models\\kokoro-v1_1-zh',
        sizeHintMb: 155,
        speakerCounts: { male: 45, female: 55 },
        stage: null,
        progressPct: 100,
        error: null,
      },
    });
    window.hairuiboAgent = {
      ...api,
      status: vi.fn().mockResolvedValue({
        ...base,
        voiceprintEngine: {
          installed: false,
          installing: false,
          engineName: 'sherpa-onnx-kokoro-v1.1-zh' as const,
          engineLabel: 'Kokoro v1.1-zh 本地开源真人语音（免费离线）',
          modelDir: null,
          sizeHintMb: 155,
          speakerCounts: { male: 45, female: 55 },
          stage: null,
          progressPct: null,
          error: null,
        },
      }),
      installVoiceprintEngine,
    };
    render(<AgentSection />);
    await waitFor(() => expect(screen.getByText('一键下载开源语音包（约 155 MB）')).toBeTruthy());
    fireEvent.click(screen.getByText('一键下载开源语音包（约 155 MB）'));
    await waitFor(() => expect(installVoiceprintEngine).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText(/Kokoro v1\.1-zh 已就绪/)).toBeTruthy());
  });
});
