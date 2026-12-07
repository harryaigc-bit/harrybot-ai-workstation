// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CodexAssistant } from './CodexAssistant';
import { registerAssistantDock } from './assistant-dock';
import type { CodexView, HairuiboCodexApi } from '../../shared/codex';
import type { HairuiboExchangeApi } from '../../shared/gemini-exchange';
import { publishCharacterPage, publishWorkflowPage, publishWritingPage, registerWritingFlush } from './page-context';
import type { ShellProject } from '../shell/shell-types';
import { writeDefaultAssistantProvider } from '../shell/shell-preferences';
const view: CodexView = {
  revision: 1,
  projectId: null,
  status: 'disconnected',
  account: null,
  threadId: null,
  model: null,
  models: [],
  messages: [],
  error: null,
};
describe('isolated floating Codex conversation', () => {
  afterEach(() => {
    cleanup();
    delete window.hairuiboCodex;
    delete window.hairuiboGemini;
    delete window.hairuiboOllama;
    delete window.hairuiboExchange;
    localStorage.clear();
  });
  function setup(
    activeModule?: string,
    project: ShellProject | null = null,
    extra: Partial<HairuiboCodexApi> = {},
    provider: 'codex' | 'ollama' = 'codex',
  ) {
    let listener: (v: CodexView) => void = () => undefined;
    const ready: CodexView = {
      ...view,
      revision: 2,
      status: 'ready',
      projectId: 'general-character-library',
      account: 'ChatGPT 已登录',
    };
    const api: HairuiboCodexApi = {
      read: vi.fn(async () => view),
      connect: vi.fn(async () => ready),
      send: vi.fn(async () => ({ ...ready, revision: 3, status: 'running' as const })),
      cancel: vi.fn(async () => ready),
      reset: vi.fn(async () => ready),
      disconnect: vi.fn(async () => view),
      image: vi.fn(async () => 'data:image/png;base64,aW1hZ2U='),
      onChanged: (callback) => {
        listener = callback;
        return () => undefined;
      },
      ...extra,
    };
    if (provider === 'ollama') {
      window.hairuiboOllama = api;
      writeDefaultAssistantProvider(provider);
    } else {
      window.hairuiboCodex = api;
    }
    const rendered = render(<CodexAssistant project={project} activeModule={activeModule} />);
    return {
      api,
      emit: (value: CodexView) => listener(value),
      rerender: rendered.rerender,
    };
  }
  it('exports a continuation package from chat through the local workspace without sending to the provider', async () => {
    const project: ShellProject = {
      projectId: 'exchange-project', sessionId: 'exchange-session', name: '剧本工作区', type: null, readOnly: false,
    };
    const task = {
      taskType: 'screenplay_scenes',
      targetScope: { actIds: [], episodeNumbers: [2], sceneIds: ['next-scene'], characterIds: [] },
      strictBeatCheck: true, targetVideoModel: 'veo_3_1', generationMode: 'r2v',
      directorDepth: 'director', userPrompt: '从当前断点续写',
    } as const;
    const resumeContext = { checkpointLabel: '第 1 集第 3 场', checkpointSceneId: 'previous-scene' };
    const resolveResume = vi.fn(async () => ({ storyId: 'story-moon', title: '夜渡', task, resumeContext }));
    const exportRequest = vi.fn(async () => ({
      fileName: '夜渡-request.hbpack.zip', requestId: 'request-moon', baseRevision: 12,
    }));
    window.hairuiboExchange = { resolveResume, exportRequest } as unknown as HairuiboExchangeApi;
    publishWritingPage({ projectId: project.projectId, module: 'writing', storyId: 'selected-story' });
    const { api } = setup('writing', project);
    fireEvent.click(screen.getByRole('button', { name: '打开 Codex 助手' }));
    const request = '帮我把《夜渡》打包成 Gemini 续写包';
    fireEvent.change(screen.getByLabelText('发送给 Codex 的指令'), { target: { value: request } });
    fireEvent.click(screen.getByLabelText('发送 Codex 指令'));
    await screen.findByText(/夜渡-request\.hbpack\.zip/u);
    expect(resolveResume).toHaveBeenCalledWith({
      projectId: project.projectId, request, currentStoryId: 'selected-story',
    });
    expect(exportRequest).toHaveBeenCalledWith({ storyId: 'story-moon', task, resumeContext, creativeProtocol: true });
    expect(api.send).not.toHaveBeenCalled();
  });

  it('previews a dropped new-work ZIP without a selected story and writes only after confirmation', async () => {
    const project: ShellProject = {
      projectId: 'empty-project', sessionId: 'exchange-session', name: '空工作区', type: null, readOnly: false,
    };
    const file = new File([], '新稿.hbreply.zip');
    const pathForFile = vi.fn(() => 'C:/temp/新稿.hbreply.zip');
    const previewReply = vi.fn(async () => ({
      previewId: 'preview-new', status: 'ready', title: '新作', summary: '检查新作回执',
      targetKind: 'new-work', targetProjectTitle: project.name,
      items: [{ id: 'brief', label: '作品简介', before: '', after: '创作简介', conflict: false }],
      downstreamImpacts: [], previewMarkdown: '创作简介', citations: [],
    }));
    const applyReply = vi.fn(async () => ({ saved: true, appliedPatchIds: ['brief'], storyId: 'new-story' }));
    window.hairuiboExchange = { pathForFile, previewReply, applyReply } as unknown as HairuiboExchangeApi;
    const { api } = setup('writing', project);
    fireEvent.click(screen.getByRole('button', { name: '打开 Codex 助手' }));
    fireEvent.drop(screen.getByRole('dialog', { name: 'Codex 助手' }), { dataTransfer: { files: [file] } });
    await screen.findByText('检查新作回执');
    expect(pathForFile).toHaveBeenCalledWith(file);
    expect(previewReply).toHaveBeenCalledWith({ storyId: undefined, path: 'C:/temp/新稿.hbreply.zip' });
    expect(applyReply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认新建并写入' }));
    await waitFor(() => expect(applyReply).toHaveBeenCalledWith({
      previewId: 'preview-new', selectedPatchIds: ['brief'], conflictStrategy: 'non-conflicting',
    }));
    expect(api.send).not.toHaveBeenCalled();
  });

  it('opens from the orb, sends once and keeps the task alive when collapsed', async () => {
    const { api } = setup();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '打开 Codex 助手' }));
    await waitFor(() => expect(api.connect).toHaveBeenCalledWith('general-character-library'));
    fireEvent.change(screen.getByLabelText('发送给 Codex 的指令'), {
      target: { value: '查询微笑资料' },
    });
    fireEvent.click(screen.getByLabelText('发送 Codex 指令'));
    await waitFor(() => expect(api.send).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByLabelText('收起 Codex 对话'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.cancel).not.toHaveBeenCalled();
    expect(api.disconnect).not.toHaveBeenCalled();
  });
  it('keeps the drawer open across projects and lets the user stop the previous task', async () => {
    const project: ShellProject = {
      projectId: 'project-a', sessionId: 'session-a', name: '作品甲', type: null, readOnly: false,
    };
    let current: CodexView = {
      ...view, projectId: project.projectId, status: 'running',
      messages: [{ id: 'a', role: 'assistant', text: '作品甲专属对白' }],
    };
    const f = setup(undefined, project, {
      read: vi.fn(async () => current),
      cancel: vi.fn(async () => (current = { ...current, revision: 2, status: 'ready' })),
      connect: vi.fn(async (projectId) => (current = {
        ...view, projectId, revision: 3, status: 'ready',
      })),
    });
    fireEvent.click(screen.getByLabelText('打开 Codex 助手'));
    await screen.findByText('作品甲专属对白');
    f.rerender(<CodexAssistant project={{ ...project, projectId: 'project-b', sessionId: 'session-b' }} />);
    const stop = await screen.findByRole('button', { name: '停止上一项目的任务' });
    expect(screen.queryByText('作品甲专属对白')).toBeNull();
    expect(f.api.connect).not.toHaveBeenCalled();
    fireEvent.click(stop);
    await waitFor(() => expect(f.api.connect).toHaveBeenCalledWith('project-b'));
    expect(f.api.cancel).toHaveBeenCalledOnce();
  });
  it('offers Ollama recommendations by GPU capacity while preserving the downloaded model picker', async () => {
    const { api } = setup(undefined, null, {
      getOllamaHardware: vi.fn(async () => ({
        gpuName: 'NVIDIA GeForce RTX 5070 Ti Laptop GPU',
        memoryMiB: 12227,
        freeVramMiB: 360,
        systemRamMiB: 32768,
      })),
      connect: vi.fn(async () => ({
        ...view,
        revision: 2,
        status: 'ready' as const,
        projectId: 'general-character-library',
        model: 'qwen3:8b',
        models: [
          { id: 'qwen3:8b', label: 'qwen3:8b' },
          { id: 'gemma4:12b', label: 'gemma4:12b' },
        ],
      })),
    }, 'ollama');

    fireEvent.click(screen.getByRole('button', { name: '打开 Ollama 助手' }));
    fireEvent.click(await screen.findByText('常用模型 · 12 GB 档 · 检测时空闲 0.4 GiB'));
    expect(api.getOllamaHardware).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: '复制 ollama pull qwen3:14b' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '复制 ollama pull zhihu/zhi-create-dsr1-14b' })).toBeTruthy();
    const picker = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Ollama 执行模型' });
    fireEvent.click(screen.getByRole('button', { name: '选用 gemma4:12b' }));
    expect(picker.value).toBe('gemma4:12b');
    fireEvent.change(picker, { target: { value: 'qwen3:8b' } });
    expect(picker.value).toBe('qwen3:8b');
  });
  it('keeps saved milestones visible and makes old tool chatter expandable', async () => {
    const f = setup();
    fireEvent.click(screen.getByLabelText('打开 Codex 助手'));
    await waitFor(() => expect(f.api.connect).toHaveBeenCalled());
    act(() =>
      f.emit({
        ...view,
        revision: 10,
        status: 'ready' as const,
        messages: [
          { id: 'read-1', role: 'activity', text: '正在读取作品与剧本' },
          { id: 'read-2', role: 'activity', text: '读取作品与剧本完成' },
          { id: 'progress:turn:characters', role: 'activity', text: '已建立角色：7 名' },
          { id: 'failure', role: 'activity', text: '执行创作操作未完成' },
        ],
      }),
    );
    const history = screen.getByText('操作记录（2项）').closest('details');
    expect(history?.open).toBe(false);
    expect(screen.getByText('已建立角色：7 名').closest('details')).toBeNull();
    expect(screen.getByText('执行创作操作未完成').closest('details')).toBeNull();
  });
  it('attaches the current selected character and tab when sending an unqualified character task', async () => {
    publishCharacterPage({
      projectId: 'general-character-library',
      module: 'characters',
      characterId: 'selected-character',
      stateId: 'selected-state',
      section: 'assets',
    });
    const { api } = setup('characters');
    fireEvent.click(screen.getByLabelText('打开 Codex 助手'));
    await waitFor(() => expect(api.connect).toHaveBeenCalledOnce());
    fireEvent.change(screen.getByLabelText('发送给 Codex 的指令'), {
      target: { value: '给这个角色生成三视图' },
    });
    fireEvent.click(screen.getByLabelText('发送 Codex 指令'));
    await waitFor(() =>
      expect(api.send).toHaveBeenCalledWith(expect.any(String), '给这个角色生成三视图', undefined, {
        projectId: 'general-character-library',
        module: 'characters',
        characterId: 'selected-character',
        stateId: 'selected-state',
        section: 'assets',
      }),
    );
  });
  it('a drag moves the orb without opening the conversation', async () => {
    setup();
    await act(async () => undefined);
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
      configurable: true,
      value: () => undefined,
    });
    const orb = screen.getByLabelText('打开 Codex 助手');
    fireEvent(
      orb,
      new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 400, clientY: 500 }),
    );
    fireEvent(orb, new MouseEvent('pointermove', { bubbles: true, clientX: 600, clientY: 450 }));
    fireEvent(orb, new MouseEvent('pointerup', { bubbles: true, clientX: 600, clientY: 450 }));
    fireEvent.click(orb);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('follows the open project and collects partial creative needs in a card', async () => {
    const project = {
      projectId: 'project-1', name: '作品项目', type: null, readOnly: false, sessionId: 'open-1',
    };
    const ready: CodexView = { ...view, revision: 2, projectId: project.projectId, status: 'ready' };
    publishWorkflowPage(project.projectId, 'work-1');
    const { api } = setup('workflow', project, {
      connect: vi.fn(async () => ready),
    });
    fireEvent.click(screen.getByLabelText('打开 Codex 助手'));
    await waitFor(() => expect(api.connect).toHaveBeenCalledWith(project.projectId));
    expect(screen.getByLabelText('当前项目').textContent).toBe('作品项目');
    expect(screen.queryByText('通用角色库')).toBeNull();
    const request = '我想做一部 90 年代的悬疑短剧，先帮我把剧本和角色资产做起来';
    fireEvent.change(screen.getByLabelText('发送给 Codex 的指令'), { target: { value: request } });
    fireEvent.click(screen.getByLabelText('发送 Codex 指令'));
    expect(screen.getByRole('region', { name: '创作需求' })).toBeDefined();
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: /想创作什么/ }).value).toBe(request);
    expect(api.send).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('人物、场景、道具'), { target: { value: '雨夜旅馆，一把旧钥匙' } });
    fireEvent.click(screen.getByRole('button', { name: '提交创作需求' }));
    await waitFor(() =>
      expect(api.send).toHaveBeenCalledWith(
        expect.any(String), expect.stringContaining('雨夜旅馆，一把旧钥匙'), undefined,
        { module: 'workflow', projectId: 'project-1', storyId: 'work-1' },
      ),
    );
  });

  it('restores a brief if saving the pending screenplay blocks submission', async () => {
    const stop = registerWritingFlush(async () => { throw new Error('待保存的剧本写入失败'); });
    try {
      const { api } = setup();
      fireEvent.click(screen.getByLabelText('打开 Codex 助手'));
      await waitFor(() => expect(api.connect).toHaveBeenCalledOnce());
      fireEvent.change(screen.getByLabelText('发送给 Codex 的指令'), { target: { value: '保留旧钥匙' } });
      fireEvent.click(screen.getByLabelText('发送 Codex 指令'));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('写入失败'));
      expect(api.send).not.toHaveBeenCalled();
      expect(screen.getByLabelText<HTMLTextAreaElement>('发送给 Codex 的指令').value).toBe('保留旧钥匙');
    } finally {
      stop();
    }
  });
  it('switches to Antigravity with the same workstation scope and page context', async () => {
    publishCharacterPage({
      projectId: 'general-character-library',
      module: 'characters',
      characterId: 'hanli',
      stateId: 'default',
      section: 'assets',
    });
    const ready: CodexView = {
      ...view,
      revision: 1,
      status: 'ready',
      projectId: 'general-character-library',
      account: 'Google 本机登录',
      messages: [{ id: 'gemini-old', role: 'assistant', text: 'Gemini 旧对话' }],
    };
    const gemini: HairuiboCodexApi = {
      read: vi.fn(async () => ready),
      connect: vi.fn(async () => ready),
      send: vi.fn(async () => ({ ...ready, revision: 2, status: 'running' as const })),
      disconnect: vi.fn(async () => view),
      reset: vi.fn(async () => ready),
      cancel: vi.fn(async () => ready),
      image: vi.fn(),
      onChanged: () => () => undefined,
    };
    window.hairuiboGemini = gemini;
    const { api } = setup('characters');
    fireEvent.click(screen.getByLabelText('打开 Codex 助手'));
    await waitFor(() => expect(api.connect).toHaveBeenCalledOnce());
    fireEvent.change(screen.getByLabelText('智能体'), { target: { value: 'gemini' } });
    await waitFor(() => expect(screen.getByLabelText('发送给 Antigravity 的消息')).toBeDefined());
    await waitFor(() => expect(screen.getByText('Gemini 旧对话')).toBeDefined());
    expect(screen.getByText('已连接')).toBeDefined();
    expect(screen.queryByText(/Google 本机登录/)).toBeNull();
    expect(screen.getByLabelText('当前项目').classList.contains('hrb-sr-only')).toBe(true);
    expect(api.disconnect).toHaveBeenCalledOnce();
    expect(localStorage.getItem('hairuibo.assistant.provider')).toBe('gemini');
    fireEvent.change(screen.getByLabelText('发送给 Antigravity 的消息'), {
      target: { value: '写一场雨夜重逢' },
    });
    fireEvent.click(screen.getByLabelText('发送 Antigravity 消息'));
    await waitFor(() =>
      expect(gemini.send).toHaveBeenCalledWith(
        expect.any(String),
        '写一场雨夜重逢',
        undefined,
        expect.objectContaining({
          module: 'characters',
          projectId: 'general-character-library',
          characterId: 'hanli',
          stateId: 'default',
        }),
      ),
    );
    expect(screen.getByLabelText('当前项目')).toBeDefined();
    expect(api.send).not.toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLSelectElement>('智能体').disabled).toBe(true);
  });
  it('loads generated images by opaque ID and offers the original for download', async () => {
    const { api, emit } = setup();
    fireEvent.click(screen.getByLabelText('打开 Codex 助手'));
    await waitFor(() => expect(api.connect).toHaveBeenCalledOnce());
    act(() =>
      emit({
        ...view,
        revision: 5,
        status: 'ready' as const,
        messages: [
          { id: 'image-item', role: 'assistant', text: 'GPT Image', imageId: 'opaque-id' },
        ],
      }),
    );
    await waitFor(() =>
      expect(screen.getByAltText('Codex 生成的图片').getAttribute('src')).toBe(
        'data:image/png;base64,aW1hZ2U=',
      ),
    );
    expect(api.image).toHaveBeenCalledWith('opaque-id');
    expect(screen.getByText('下载图片').getAttribute('download')).toBe('hairuibo-opaque-id.png');
  });
  it('keeps the selected Antigravity provider when compose omits provider, and switches only when specified', async () => {
    localStorage.setItem('hairuibo.assistant.provider', 'gemini');
    const { api } = setup('characters');
    const gemini: HairuiboCodexApi = {
      ...api,
      connect: vi.fn(async (projectId) => ({
        ...view,
        revision: 2,
        status: 'ready' as const,
        projectId,
        account: 'Google 本机登录',
      })),
    };
    window.hairuiboGemini = gemini;
    act(() => {
      window.dispatchEvent(
        new CustomEvent('hairuibo:assistant:compose', {
          detail: { projectId: 'general-character-library', text: '助手规划换装任务' },
        }),
      );
    });
    await waitFor(() =>
      expect(
        screen.getByLabelText<HTMLTextAreaElement>('发送给 Antigravity 的消息').value,
      ).toBe('助手规划换装任务'),
    );
    expect(screen.getByLabelText<HTMLSelectElement>('智能体').value).toBe('gemini');

    act(() => {
      window.dispatchEvent(
        new CustomEvent('hairuibo:assistant:compose', {
          detail: {
            projectId: 'general-character-library',
            text: '生成四视图任务',
            provider: 'codex',
          },
        }),
      );
    });
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLTextAreaElement>('发送给 Codex 的指令').value).toBe(
        '生成四视图任务',
      ),
    );
  });
  it('offers account switching and keeps the composer enabled after a Codex turn error', async () => {
    const setupAccount = vi.fn(async () => view);
    const { api, emit } = setup(undefined, null, { setup: setupAccount });
    fireEvent.click(screen.getByLabelText('打开 Codex 助手'));
    await waitFor(() => expect(api.connect).toHaveBeenCalledOnce());
    act(() =>
      emit({
        ...view,
        revision: 4,
        status: 'ready',
        projectId: 'general-character-library',
        account: 'ChatGPT 已登录',
        error: 'CODEX_TURN_FAILED：Codex 任务未完成，请检查账号额度、网络与模型后重试。',
      }),
    );
    const textarea = screen.getByLabelText<HTMLTextAreaElement>('发送给 Codex 的指令');
    expect(textarea.disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
    const switchBtn = screen.getByRole('menuitem', { name: '登录／切换账号' });
    fireEvent.click(switchBtn);
    await waitFor(() => expect(setupAccount).toHaveBeenCalledOnce());
  });
  it('renders 新线程续做 for Codex when a threadId is active and calls api.newThread()', async () => {
    const newThread = vi.fn(async () => ({ ...view, status: 'ready' as const, threadId: null }));
    const { api, emit } = setup(undefined, null, { newThread });
    fireEvent.click(screen.getByLabelText('打开 Codex 助手'));
    await waitFor(() => expect(api.connect).toHaveBeenCalledOnce());
    act(() =>
      emit({
        ...view,
        revision: 5,
        status: 'ready',
        projectId: 'general-character-library',
        threadId: 'thread-active',
        account: 'ChatGPT 已登录',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
    const btn = screen.getByRole('menuitem', { name: '新线程续做' });
    fireEvent.click(btn);
    await waitFor(() => expect(newThread).toHaveBeenCalledOnce());
  });
  it('auto-connects and sends once when compose event includes autoSend: true, without interrupting running tasks', async () => {
    const project: ShellProject = {
      projectId: 'p-write',
      name: '新剧本项目',
      type: 'SHORT_DRAMA',
      readOnly: false,
      sessionId: 's-write',
    };
    const { api } = setup('writing', project);
    const geminiReady: CodexView = {
      ...view,
      revision: 2,
      status: 'ready',
      projectId: 'p-write',
      account: 'Google 本机登录',
    };
    const gemini: HairuiboCodexApi = {
      ...api,
      read: vi.fn(async () => view),
      connect: vi.fn(async (projectId) => ({ ...geminiReady, projectId })),
      send: vi.fn(async () => ({ ...geminiReady, revision: 3, status: 'running' as const })),
    };
    window.hairuiboGemini = gemini;

    act(() => {
      window.dispatchEvent(
        new CustomEvent('hairuibo:assistant:compose', {
          detail: {
            projectId: 'p-write',
            text: '为《雪夜回响》补齐全部剧本内容',
            provider: 'gemini',
            autoSend: true,
          },
        }),
      );
    });

    await waitFor(() => expect(gemini.connect).toHaveBeenCalledWith('p-write'));
    await waitFor(() => expect(gemini.send).toHaveBeenCalledTimes(1));
    expect(gemini.send).toHaveBeenCalledWith(
      expect.any(String),
      '为《雪夜回响》补齐全部剧本内容',
      undefined,
      expect.objectContaining({ projectId: 'p-write' }),
    );

    // When a task is actively running and compose arrives, prefill safely without double-sending.
    const busyCodex: HairuiboCodexApi = {
      ...api,
      read: vi.fn(async () => ({
        ...geminiReady,
        status: 'running' as const,
      })),
      send: vi.fn(async () => geminiReady),
    };
    window.hairuiboCodex = busyCodex;

    act(() => {
      window.dispatchEvent(
        new CustomEvent('hairuibo:assistant:compose', {
          detail: {
            projectId: 'p-write',
            text: '排队中的创作指令',
            provider: 'codex',
            autoSend: false,
          },
        }),
      );
    });

    await waitFor(() =>
      expect(screen.getByLabelText<HTMLTextAreaElement>('发送给 Codex 的指令').value).toBe(
        '排队中的创作指令',
      ),
    );
    expect(busyCodex.send).not.toHaveBeenCalled();
  });

  it('uses unified edge-docked orb + right drawer + inline creative brief on 提示词 and other non-workflow modules', async () => {
    const ready: CodexView = {
      ...view,
      revision: 2,
      status: 'ready',
      projectId: 'p-head',
      account: 'ChatGPT 已登录',
    };
    const api: HairuiboCodexApi = {
      read: vi.fn(async () => ready),
      connect: vi.fn(async () => ready),
      send: vi.fn(async () => ({ ...ready, revision: 3, status: 'running' as const })),
      cancel: vi.fn(async () => ready),
      reset: vi.fn(async () => ready),
      disconnect: vi.fn(async () => view),
      image: vi.fn(async () => 'data:image/png;base64,aW1hZ2U='),
      onChanged: () => () => undefined,
    };
    window.hairuiboCodex = api;
    const project: ShellProject = {
      projectId: 'p-head',
      name: '测试项目',
      type: 'MOVIE',
      sessionId: 's-1',
      readOnly: false,
    };
    const { rerender } = render(<CodexAssistant project={project} activeModule="prompts" />);
    const orb = document.querySelector<HTMLButtonElement>('[data-od-id="assistant-orb"]');
    expect(orb).not.toBeNull();
    expect(document.querySelector('[data-od-id="assistant-header-entry"]')).toBeNull();

    fireEvent.click(orb!);
    await waitFor(() =>
      expect(document.querySelector('[data-od-id="assistant-drawer"]')).not.toBeNull(),
    );

    // Pin toggles --assistant-inset on documentElement so modules shrink smoothly instead of overlapping
    const pinBtn = document.querySelector<HTMLButtonElement>('[data-od-id="assistant-pin"]');
    expect(pinBtn).not.toBeNull();
    fireEvent.click(pinBtn!);
    expect(document.documentElement.style.getPropertyValue('--assistant-inset')).not.toBe('');

    // Narrow viewport (< 1000px) drops --assistant-inset (overlay fallback) and restores on widen
    const originalWidth = window.innerWidth;
    try {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 800 });
      fireEvent(window, new Event('resize'));
      expect(document.documentElement.style.getPropertyValue('--assistant-inset')).toBe('');

      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1200 });
      fireEvent(window, new Event('resize'));
      expect(document.documentElement.style.getPropertyValue('--assistant-inset')).not.toBe('');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalWidth });
      fireEvent(window, new Event('resize'));
    }

    // Opening 创作需求 switches inside the drawer (no competing .backdrop modal!)
    fireEvent.click(screen.getByText('✦ 创作需求'));
    const brief = document.querySelector('[data-od-id="assistant-creative-brief"]');
    expect(brief).not.toBeNull();
    expect(brief?.closest('[data-od-id="assistant-drawer"]')).not.toBeNull();
    expect(document.querySelector('.backdrop.open')).toBeNull();

    fireEvent.click(document.querySelector('[data-od-id="assistant-brief-back"]')!);
    expect(document.querySelector('[data-od-id="assistant-creative-brief"]')).toBeNull();

    rerender(<CodexAssistant project={project} activeModule="portfolio" />);
    expect(document.querySelector('[data-od-id="assistant-orb"]')).not.toBeNull();
  });

  it('docks inside workflow without rendering a floating orb while keeping the floating orb on other modules', async () => {
    const ready: CodexView = {
      ...view,
      revision: 2,
      status: 'ready',
      projectId: 'p-dock',
      account: 'ChatGPT 已登录',
    };
    const api: HairuiboCodexApi = {
      read: vi.fn(async () => ready),
      connect: vi.fn(async () => ready),
      send: vi.fn(async () => ({ ...ready, revision: 3, status: 'running' as const })),
      cancel: vi.fn(async () => ready),
      reset: vi.fn(async () => ready),
      disconnect: vi.fn(async () => view),
      image: vi.fn(async () => 'data:image/png;base64,aW1hZ2U='),
      onChanged: () => () => undefined,
    };
    window.hairuiboCodex = api;
    const dockHost = document.createElement('div');
    document.body.appendChild(dockHost);
    act(() => registerAssistantDock(dockHost));

    const project: ShellProject = {
      projectId: 'p-dock',
      name: '测试项目',
      type: 'MOVIE',
      sessionId: 's-1',
      readOnly: false,
    };
    const { rerender } = render(<CodexAssistant project={project} activeModule="workflow" />);
    await waitFor(() => expect(api.read).toHaveBeenCalled());

    const dockedPanel = dockHost.querySelector('.hrb-codex-panel.is-docked');
    expect(dockedPanel).not.toBeNull();
    expect(document.querySelector('.hrb-codex-orb')).toBeNull();
    expect(screen.queryByLabelText('收起 Codex 对话')).toBeNull();

    // Switching away to another module restores the floating orb without unmounting the assistant.
    rerender(<CodexAssistant project={project} activeModule="portfolio" />);
    expect(dockHost.querySelector('.hrb-codex-panel.is-docked')).toBeNull();
    expect(document.querySelector('.hrb-codex-orb')).not.toBeNull();

    act(() => registerAssistantDock(null));
    dockHost.remove();
  });

  it('folds fenced code blocks and humanizes technical jargon and auto-composed ID prompts for creators', async () => {
    const { api, emit } = setup();
    fireEvent.click(screen.getByLabelText('打开 Codex 助手'));
    await waitFor(() => expect(api.connect).toHaveBeenCalledOnce());
    act(() =>
      emit({
        ...view,
        revision: 9,
        status: 'ready' as const,
        projectId: 'general-character-library',
        messages: [
          {
            id: 'u-auto',
            role: 'user',
            text: '请为作品《栖霞里19号》的数据库条目「周建国（声纹）」（workEntryId=233140ae-2187-421f-8843-3c150a9cd988，类型=SOUND）生成并入库声纹图。1) 先用 agent_context 查看作品。',
          },
          {
            id: 'a-tech',
            role: 'assistant',
            text: [
              '已保存 **42套换装**，返回 `saved=true`。',
              '',
              '```json',
              '{"saved": true, "assetId": "6aed5bc9-07f6-4c7f-9d05-8272b02c59c1"}',
              '```',
            ].join('\n'),
          },
        ],
      }),
    );

    expect(screen.getByText(/请为作品《栖霞里19号》的数据库条目「周建国（声纹）」生成并入库声纹图/)).toBeDefined();
    expect(screen.getByText('查看附带任务参数').closest('details')?.open).toBe(false);
    expect(screen.getByText('42套换装').tagName).toBe('STRONG');
    expect(screen.getByText(/已折叠技术内容（JSON 数据 · 1 行）/).closest('details')?.open).toBe(false);
    expect(screen.getByRole('button', { name: '查看原样' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: '查看原样' }));
    expect(screen.getByText(/`saved=true`/)).toBeDefined();
    expect(screen.getByRole('button', { name: '简洁视图' })).toBeDefined();
  });

  it('preselects platform presets, deliverables, and track guidance inside CreativeBriefCard', async () => {
    const project = {
      projectId: 'project-brief',
      name: '短剧测试',
      type: null,
      readOnly: false,
      sessionId: 'open-brief',
    };
    const ready: CodexView = { ...view, revision: 2, projectId: project.projectId, status: 'ready' };
    publishWorkflowPage(project.projectId, 'work-brief');
    const { api } = setup('workflow', project, {
      connect: vi.fn(async () => ready),
    });

    fireEvent.click(screen.getByLabelText('打开 Codex 助手'));
    await waitFor(() => expect(api.connect).toHaveBeenCalledWith(project.projectId));

    const request = '帮我策划一部都市悬疑短剧，先拟大纲';
    fireEvent.change(screen.getByLabelText('发送给 Codex 的指令'), { target: { value: request } });
    fireEvent.click(screen.getByLabelText('发送 Codex 指令'));

    const briefRegion = screen.getByRole('region', { name: '创作需求' });
    expect(briefRegion).toBeDefined();
    // Auto-inferred category from "短剧" -> 抖音短剧台 is active and episode presets appear.
    expect(
      screen.getByRole('button', { name: '抖音短剧台' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.getByRole('button', { name: '精品短剧（12 集）' })).toBeDefined();

    fireEvent.change(screen.getByLabelText('作品名称（可选）'), {
      target: { value: '夜班保安' },
    });
    fireEvent.click(screen.getByRole('button', { name: '悬疑推理' }));
    fireEvent.click(screen.getByRole('button', { name: '强反转快节奏' }));
    fireEvent.click(screen.getByRole('button', { name: '精品短剧（12 集）' }));

    // Open Deliverables fold and choose 仅文字与剧本
    const deliverablesFold = briefRegion.querySelector<HTMLDetailsElement>(
      '[data-od-id="assistant-brief-deliverables"]',
    );
    expect(deliverablesFold).not.toBeNull();
    deliverablesFold!.open = true;
    fireEvent.click(screen.getByRole('button', { name: '仅文字与剧本' }));

    fireEvent.click(screen.getByRole('button', { name: '提交创作需求' }));
    await waitFor(() => expect(api.send).toHaveBeenCalledTimes(1));
    const sentPrompt = (api.send as ReturnType<typeof vi.fn>).mock.calls[0]?.[1] as string;
    expect(sentPrompt).toContain('【作品名称】\n夜班保安');
    expect(sentPrompt).toContain('【创作平台】抖音短剧台（SHORT_DRAMA）');
    expect(sentPrompt).toContain('题材：悬疑推理');
    expect(sentPrompt).toContain('基调：强反转快节奏');
    expect(sentPrompt).toContain('精品短剧（12 集）');
    expect(sentPrompt).toContain('暂不生成图片');
  });

  it('renders upgraded module starter cards, ComfyUI starters, and fills input cleanly', async () => {
    const project = {
      projectId: 'project-starters',
      name: 'Starter Test',
      type: null,
      readOnly: false,
      sessionId: 'open-starters',
    };
    const ready: CodexView = { ...view, revision: 2, projectId: project.projectId, status: 'ready' };
    const connect = vi.fn(async () => ready);
    const { rerender } = setup('portfolio', project, { connect });

    fireEvent.click(screen.getByLabelText('打开 Codex 助手'));
    await waitFor(() => expect(connect).toHaveBeenCalledWith(project.projectId));

    expect(screen.getByText('作品集 · 分场制作')).toBeDefined();
    expect(screen.getByText('补齐分场与提示词')).toBeDefined();
    expect(screen.getByText('核对人景物与换装绑定')).toBeDefined();
    expect(screen.getByText('优化首尾帧与节奏衔接')).toBeDefined();
    expect(screen.getByText('生视频前就绪核验')).toBeDefined();
    expect(screen.queryByText('准备一键合成检查')).toBeNull();

    fireEvent.click(screen.getByText('生视频前就绪核验'));
    const input = screen.getByLabelText('发送给 Codex 的指令') as HTMLTextAreaElement;
    expect(input.value).toContain('未经我明确确认不要自动提交视频生成队列');

    // Empty-state creative brief banner also opens CreativeBriefCard
    fireEvent.click(screen.getByText('发起全流程创作需求'));
    expect(screen.getByRole('region', { name: '创作需求' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '← 返回对话' }));

    // ComfyUI module uses dedicated starters instead of workflow fallback
    rerender(<CodexAssistant project={project} activeModule="comfyui" />);
    expect(screen.getByText('ComfyUI · 本地与云端')).toBeDefined();
    expect(screen.getByText('排查连接与 Colab 算力')).toBeDefined();
    expect(screen.getByText('检查导出工作流与槽位')).toBeDefined();
  });

  it('supports switching, creating, renaming, deleting, and exporting conversations while cleaning IpcRejectionError activity', async () => {
    const project: ShellProject = {
      projectId: 'project-conv',
      name: '对话切换项目',
      type: null,
      readOnly: false,
      sessionId: 'sess-conv',
    };
    const convA = '11111111-1111-4111-8111-111111111111';
    const convB = '22222222-2222-4222-8222-222222222222';
    const convs = [
      { id: convA, title: '世界观讨论', updatedAt: '2026-12-03T10:00:00Z', messageCount: 2, threadId: 't1' },
      { id: convB, title: '剧本细化', updatedAt: '2026-12-03T11:00:00Z', messageCount: 4, threadId: 't2' },
    ];
    const ready: CodexView = {
      ...view,
      revision: 2,
      projectId: project.projectId,
      status: 'ready',
      conversationId: convA,
      conversations: convs,
      messages: [
        { id: 'u1', role: 'user', text: '帮我拆大纲' },
        {
          id: 'progress:req:error:execute_creative_action:1',
          role: 'activity',
          text: "执行创作操作未完成：Error invoking remote method 'hairuibo:writing:world-create': IpcRejectionError: {\"code\":\"ERR\",\"message\":\"请求参数无效：status 不符合要求\"}",
        },
        { id: 'a1', role: 'assistant', text: '大纲已保存。' },
      ],
    };
    const selectConversation = vi.fn(async (conversationId: string) => ({
      ...ready,
      revision: 3,
      conversationId,
      messages: [{ id: 'u2', role: 'user' as const, text: '第二段对话内容' }],
    }));
    const newConversation = vi.fn(async () => ({
      ...ready,
      revision: 4,
      conversationId: '33333333-3333-4333-8333-333333333333',
      conversations: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          title: '新对话',
          updatedAt: '2026-12-03T12:00:00Z',
          messageCount: 0,
          threadId: null,
        },
        ...convs,
      ],
      messages: [],
    }));
    const renameConversation = vi.fn(async (id: string, title: string) => ({
      ...ready,
      revision: 5,
      conversationId: id,
      conversations: convs.map((c) => (c.id === id ? { ...c, title } : c)),
    }));
    const deleteConversation = vi.fn(async () => ({
      ...ready,
      revision: 6,
      conversationId: convB,
      conversations: [convs[1]!],
      messages: [],
    }));
    const { api } = setup('prompts', project, {
      connect: vi.fn(async () => ready),
      selectConversation,
      newConversation,
      renameConversation,
      deleteConversation,
    });

    fireEvent.click(screen.getByLabelText('打开 Codex 助手'));
    await waitFor(() => expect(api.connect).toHaveBeenCalledWith(project.projectId));

    // Activity text strips raw IPC JSON error code
    expect(screen.getByText('执行创作操作未完成：请求参数无效：status 不符合要求')).toBeDefined();
    expect(screen.queryByText(/IpcRejectionError/)).toBeNull();
    fireEvent.click(screen.getByLabelText('更多操作'));
    expect(screen.queryByRole('menuitem', { name: /开启新对话/ })).toBeNull();
    fireEvent.click(screen.getByLabelText('更多操作'));

    // Switch conversation via dropdown
    const select = screen.getByLabelText('切换对话') as HTMLSelectElement;
    expect(select.value).toBe(convA);
    fireEvent.change(select, { target: { value: convB } });
    await waitFor(() => expect(selectConversation).toHaveBeenCalledWith(convB, project.projectId));

    // Rename active conversation inline
    fireEvent.click(screen.getByLabelText('重命名对话'));
    fireEvent.change(screen.getByLabelText('新对话名称'), { target: { value: '世界观终版' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(renameConversation).toHaveBeenCalledWith(convB, '世界观终版', project.projectId));

    // Delete requires second click confirmation
    fireEvent.click(screen.getByLabelText('删除当前对话'));
    expect(deleteConversation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('删除当前对话'));
    await waitFor(() => expect(deleteConversation).toHaveBeenCalledWith(convB, project.projectId));

    // Create new conversation
    fireEvent.change(screen.getByLabelText('发送给 Codex 的指令'), { target: { value: '未发送的旧草稿' } });
    fireEvent.click(screen.getByLabelText('新建对话'));
    await waitFor(() => expect(newConversation).toHaveBeenCalledWith(project.projectId));
    await waitFor(() => expect((screen.getByLabelText('发送给 Codex 的指令') as HTMLTextAreaElement).value).toBe(''));
    expect(screen.queryByText('第二段对话内容')).toBeNull();
  });
});
