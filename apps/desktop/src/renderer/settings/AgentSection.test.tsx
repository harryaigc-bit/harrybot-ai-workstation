// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AgentSection } from './AgentSection';
import { ThreeViewControl } from '../characters/ThreeViewControl';
import type { HairuiboAgentApi } from '../../shared/agent';
import { READONLY_AGENT_TOOLS } from '../../shared/agent';
import { FeedbackProvider } from '../shell/FeedbackProvider';
import { WorkflowAssistantSettingsView } from '../workflow/WorkflowAssistantSettingsView';

vi.mock('../characters/AssetMedia', () => ({ AssetMedia: () => null }));
vi.mock('../workflow/WorkflowProvider', () => ({
  useWorkflow: () => ({ setView: vi.fn(), navigate: vi.fn() }),
}));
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
  it('binds the token to the active project without a scope selector and masks the new token', async () => {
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
        projectId: 'open-project',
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
    await waitFor(() => expect(screen.getByText('已检测 2/7 个 CLI')).toBeTruthy());
    expect(screen.queryByRole('tab', { name: '全部' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'API' }).getAttribute('aria-selected')).toBe('true');

    fireEvent.click(screen.getByRole('tab', { name: 'MCP 渠道（外部 AI）' }));
    expect(screen.queryByLabelText('授权项目')).toBeNull();

    // Test preset switching to readonly & issuing masked token via compact <select>
    fireEvent.change(screen.getByLabelText('MCP 权限预设'), { target: { value: 'readonly' } });
    fireEvent.change(screen.getByLabelText('客户端名称'), { target: { value: 'phone' } });
    fireEvent.click(screen.getByText('创建客户端令牌'));
    await waitFor(() =>
      expect(api.issue).toHaveBeenCalledWith(
        'phone',
        [...READONLY_AGENT_TOOLS],
        'open-project',
      ),
    );
    expect(screen.getByLabelText('新令牌（仅本次可复制）').getAttribute('type')).toBe('password');
    expect(document.body.textContent).not.toContain('test-token');

    // Trigger secondary CLI installation and verify 7 CLIs + placeholder card (no Gemini CLI)
    fireEvent.click(screen.getByRole('tab', { name: 'CLI 渠道' }));
    expect(screen.getByText('OpenCode CLI')).toBeTruthy();
    expect(screen.getByText('Cursor CLI')).toBeTruthy();
    expect(screen.getByText('Kimi CLI')).toBeTruthy();
    expect(screen.queryByText('Gemini CLI')).toBeNull();
    expect(document.querySelector('[data-od-id="cli-placeholder-custom"]')).not.toBeNull();
    fireEvent.click(screen.getByText('一键安装 Claude Code'));
    await waitFor(() => expect(installCli).toHaveBeenCalledWith('claude'));
  });
  it('requires an open project before issuing an external token', async () => {
    const api = setup();
    render(<AgentSection />);
    await waitFor(() => expect(api.status).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('tab', { name: 'MCP 渠道（外部 AI）' }));
    fireEvent.change(screen.getByLabelText('客户端名称'), { target: { value: 'phone' } });
    const button = screen.getByRole('button', { name: '创建客户端令牌' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(api.issue).not.toHaveBeenCalled();
  });
  it('pairs Gemini only with the open project and requires opting into production engines', async () => {
    const api = setup();
    const base = { ...(await api.status()), projectId: 'open-project' };
    const address = 'https://workstation.example.org/mcp';
    const request = { id: 'A'.repeat(37) + 'XYZABC', expiresAt: Date.now() + 60_000 };
    const geminiMcp = { address, projectId: 'open-project', running: true, production: false };
    const startGeminiMcp = vi.fn().mockResolvedValue({ ...base, geminiMcp: { ...geminiMcp, approvals: [request] } });
    const approveGeminiMcp = vi.fn().mockResolvedValue({ ...base, geminiMcp: { ...geminiMcp, waitingForToken: true } });
    const stopGeminiMcp = vi.fn().mockResolvedValue(base);
    api.status.mockResolvedValue(base);
    window.hairuiboAgent = { ...api, startGeminiMcp, approveGeminiMcp, stopGeminiMcp };
    render(<AgentSection />);
    fireEvent.click(screen.getByRole('tab', { name: 'MCP 渠道（外部 AI）' }));
    fireEvent.click(screen.getByRole('button', { name: '配置向导' }));
    expect(screen.getByRole('checkbox', { name: '允许生成提示词、图片和声纹' })).toHaveProperty('checked', false);
    fireEvent.click(screen.getByText('高级：自定义 HTTPS 域名 / 手动命令行'));
    fireEvent.change(screen.getByLabelText('自定义 HTTPS 地址'), { target: { value: address } });
    const start = screen.getByRole('button', { name: '启用 Gemini MCP' });
    await waitFor(() => expect(start).toHaveProperty('disabled', false));
    fireEvent.click(start);
    fireEvent.click(await screen.findByRole('button', { name: '确认请求 XYZABC' }));
    expect(startGeminiMcp).toHaveBeenCalledWith(address, 'open-project', false);
    expect(approveGeminiMcp).toHaveBeenCalledWith(request.id);
    expect(await screen.findByText('已确认授权，等待 Gemini 完成连接。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '停止并撤销授权' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: '停止并撤销授权' })).toBeNull());
    expect(stopGeminiMcp).toHaveBeenCalledOnce();
  });
  it('guides Funnel consent and enables Gemini with the detected HTTPS address', async () => {
    const api = setup();
    const dnsName = 'fixture.account.ts.net';
    const address = 'https://' + dnsName + '/mcp';
    const tailscale = { installed: true, loggedIn: true, dnsName, funnelReady: false };
    const base = { ...(await api.status()), projectId: 'open-project', tailscale };
    const ready = { ...base, tailscale: { ...tailscale, funnelReady: true, funnelUrl: address } };
    const enableTailscaleFunnel = vi.fn().mockResolvedValueOnce({
      ok: false, needsFunnelConsent: true, message: '请先开启 Funnel 权限。',
      status: { ...base, tailscale: { ...tailscale, funnelEnableUrl: 'https://login.tailscale.com/f/funnel' } },
    }).mockResolvedValueOnce({ ok: true, funnelUrl: address, message: 'HTTPS 通道已就绪。', status: ready });
    const openTailscaleFunnelConsent = vi.fn().mockResolvedValue(undefined);
    const startGeminiMcp = vi.fn().mockResolvedValue({
      ...ready, geminiMcp: { address, projectId: 'open-project', running: true, production: false },
    });
    api.status.mockResolvedValue(base);
    window.hairuiboAgent = { ...api, enableTailscaleFunnel, openTailscaleFunnelConsent, startGeminiMcp };
    render(<AgentSection focusMcp />);
    fireEvent.click(screen.getByRole('button', { name: '配置向导' }));
    fireEvent.click(await screen.findByRole('button', { name: '一键开启 HTTPS 通道' }));
    fireEvent.click(await screen.findByRole('button', { name: '前往 Tailscale 开启 Funnel 权限（仅需一次）' }));
    await waitFor(() => expect(openTailscaleFunnelConsent).toHaveBeenCalledOnce());
    const retry = await screen.findByRole('button', { name: '已开启，重新检测' });
    await waitFor(() => expect(retry).toHaveProperty('disabled', false));
    fireEvent.click(retry);
    expect(await screen.findByText(address)).toBeTruthy();
    const start = screen.getByRole('button', { name: '启用 Gemini MCP' });
    await waitFor(() => expect(start).toHaveProperty('disabled', false));
    fireEvent.click(start);
    await waitFor(() => expect(startGeminiMcp).toHaveBeenCalledWith(address, 'open-project', false));
  });

  it('issues a project-bound token from workflow settings without a scope selector', async () => {
    const api = setup();
    const status = { ...(await api.status()), projectId: 'workflow-project' };
    api.status.mockResolvedValue(status);
    api.issue.mockResolvedValue({ token: 'test-token', status });
    window.hairuiboAgent = {
      ...api,
      startGeminiMcp: vi.fn().mockResolvedValue(status),
      approveGeminiMcp: vi.fn().mockResolvedValue(status),
      stopGeminiMcp: vi.fn().mockResolvedValue(status),
    };
    render(<WorkflowAssistantSettingsView />);
    fireEvent.click(screen.getByRole('tab', { name: 'MCP 渠道（连接外部 AI）' }));
    expect(screen.getByRole('region', { name: 'Gemini 桌面端' })).toBeTruthy();
    expect(screen.queryByLabelText('MCP 授权项目')).toBeNull();
    fireEvent.change(screen.getByLabelText('MCP 客户端名称'), { target: { value: 'Gemini' } });
    const issue = screen.getByRole<HTMLButtonElement>('button', { name: '生成项目钥匙' });
    await waitFor(() => expect(issue.disabled).toBe(false));
    fireEvent.click(issue);
    await waitFor(() =>
      expect(api.issue).toHaveBeenCalledWith('Gemini', expect.any(Array), 'workflow-project'),
    );
  });
  it('restarts the saved Gemini connection from settings without revoking it', async () => {
    const api = setup();
    const address = 'https://workstation.example.org/mcp';
    const projectId = 'open-project';
    const status = { ...(await api.status()), projectId,
      geminiMcp: { address, projectId, running: true, linked: true, production: false } };
    api.status.mockResolvedValue(status);
    const startGeminiMcp = vi.fn().mockResolvedValue(status);
    const stopGeminiMcp = vi.fn().mockResolvedValue(status);
    window.hairuiboAgent = { ...api, startGeminiMcp, stopGeminiMcp };
    render(<AgentSection />);
    fireEvent.click(screen.getByRole('tab', { name: 'MCP 渠道（外部 AI）' }));
    fireEvent.click(await screen.findByRole('button', { name: '重启连接' }));
    await waitFor(() => expect(startGeminiMcp).toHaveBeenCalledWith(address, projectId, false));
    expect(stopGeminiMcp).not.toHaveBeenCalled();
    expect(await screen.findByText('Gemini MCP 已重启。')).toBeTruthy();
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
    fireEvent.click(screen.getByRole('tab', { name: '本地引擎（Nano · 声纹）' }));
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
    fireEvent.click(screen.getByRole('tab', { name: '本地引擎（Nano · 声纹）' }));
    await waitFor(() => expect(screen.getByText('一键下载开源语音包（约 155 MB）')).toBeTruthy());
    fireEvent.click(screen.getByText('一键下载开源语音包（约 155 MB）'));
    await waitFor(() => expect(installVoiceprintEngine).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText(/Kokoro v1\.1-zh 已就绪/)).toBeTruthy());
  });
});
