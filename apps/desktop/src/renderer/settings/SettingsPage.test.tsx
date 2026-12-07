/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { AgentSettingsChange } from '../../shared/agent';
import { ApiSettingsProvider } from '../api-settings/ApiSettingsProvider';
import { createFakeSettingsApi, rejection } from '../api-settings/testing/fake-settings-api';
import { FeedbackProvider } from '../shell/FeedbackProvider';
import { CODEX_PLANNING_MODEL_ID } from '../../shared/prompt-planning';
import { ThemeProvider } from '../shell/ThemeProvider';
import type { ShellProject } from '../shell/shell-types';
import { byText, press, selectOption, settle, typeInto } from '../testing/dom-helpers';
import { createScriptShortcutStore } from '../shared/script-shortcuts';
import { SettingsPage } from './SettingsPage';

const project: ShellProject = {
  projectId: 'p-1',
  name: '雾港纪事',
  type: 'SHORT_DRAMA',
  readOnly: false,
  sessionId: 's-1',
};

let host: HTMLDivElement;
let root: Root;
let fake: ReturnType<typeof createFakeSettingsApi>;
const preferences: Record<string, unknown> = {};
const navigate = vi.fn();

async function mount(
  options: { project?: ShellProject | null; secure?: boolean } = {},
): Promise<void> {
  fake = createFakeSettingsApi({ secureStorage: options.secure });
  Object.assign(window, {
    hairuiboPreferences: preferences,
    hairuiboAPI: {
      ...fake.api,
      getAppVersion: async () => ({ version: '0.0.0-test' }),
    },
  });
  const slotProject = options.project === undefined ? project : options.project;
  await act(async () => {
    root.render(
      createElement(
        ThemeProvider,
        null,
        createElement(
          FeedbackProvider,
          null,
          createElement(
            ApiSettingsProvider,
            null,
            createElement(SettingsPage, {
              project: slotProject,
              readOnly: slotProject?.readOnly ?? false,
              active: true,
              subRoute: null,
              navigate,
            }),
          ),
        ),
      ),
    );
  });
  await settle();
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  Element.prototype.scrollTo = vi.fn();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('总设置 page', () => {
  it('finds the shared-materials instructions in the in-app manual', async () => {
    await mount();
    const manual = host.querySelector('[data-od-id="set-help-manual"]');
    await typeInto(manual?.querySelector('[aria-label="搜索帮助"]'), '项目事实');
    expect(manual?.querySelector('article')?.id).toBe('guide-database-facs');
    await press(manual?.querySelector('#guide-database-facs button'));
    expect(manual?.querySelector('#guide-database-facs-content')?.textContent).toContain(
      '复制到作品…',
    );
    expect(manual?.querySelector('#guide-database-facs-content tr:nth-child(6)')?.children)
      .toHaveLength(4);
  });

  it('renders the Opus two-column layout, preserves Account/Subscription placeholders, and wires Base/Update/About sections', async () => {
    await mount();
    const pills = [...host.querySelectorAll('.pill')].map((pill) => pill.textContent);
    expect(pills).toEqual([
      '基础',
      '外观',
      'AI 助手',
      '提示词',
      '视频生成',
      '图片生成',
      'API / CLI / MCP',
      'Prompt / Token',
      '视频模型',
      'ComfyUI',
      '角色库',
      '存储路径',
      '缓存',
      '快捷键',
      '账号 · 暂未开放',
      '订阅 · 暂未开放',
      '版本与本地升级',
      '日志与诊断',
      '关于 / 帮助',
    ]);
    for (const id of ['s-acct', 's-sub']) {
      expect(host.querySelector(`#${id} .tag`)?.textContent).toBe('暂未开放');
    }
    // No sample storage paths and no sample provider.
    expect(host.textContent).not.toContain('%USERPROFILE%');
    expect(host.textContent).not.toContain('原型示例');
    expect(host.textContent).not.toContain('MiniMax');

    // Wired Base section controls: startup module, floating orb visibility (no duplicate AI engine switcher)
    await selectOption(
      host.querySelector<HTMLSelectElement>('[data-od-id="set-base-startup-module"]'),
      'workflow',
    );
    expect(window.localStorage.getItem('hairuibo.shell.startupModule')).toBe('workflow');

    expect(host.querySelector('#s-base [data-od-id="set-base-assistant-provider"]')).toBeNull();

    await press(host.querySelector('[data-od-id="set-base-floating-orb"]'));
    expect(window.localStorage.getItem('hairuibo.assistant.floatingOrbVisible')).toBe('false');

    // Search filters nav pills cleanly
    await typeInto(host.querySelector<HTMLInputElement>('[data-od-id="settings-search"]'), 'MCP');
    const filteredPills = [...host.querySelectorAll('.pill')].map((pill) => pill.textContent);
    expect(filteredPills).toEqual(['API / CLI / MCP']);
    await press(host.querySelector('[aria-label="清除筛选"]'));
    expect(host.querySelectorAll('.pill')).toHaveLength(19);

    // About quick-start workflow step jumps directly to that module
    await press(host.querySelector('[data-od-id="set-help-step-writing"]'));
    expect(navigate).toHaveBeenCalledWith('writing');
  });

  it('scrolls to a section from its pill and highlights it', async () => {
    await mount();
    await press(host.querySelector('.pill[data-s="s-keys"]'));
    expect(Element.prototype.scrollTo).toHaveBeenCalled();
    expect(host.querySelector('.pill[data-s="s-keys"]')?.getAttribute('aria-current')).toBe('true');
  });

  it('applies and stores the chosen appearance immediately', async () => {
    await mount();
    await press(host.querySelector('[data-theme-pick="dark"]'));
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(host.querySelector('[data-theme-pick="dark"]')?.getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(host.querySelector('[data-theme-pick="light"]')?.getAttribute('aria-checked')).toBe(
      'false',
    );
    expect(window.localStorage.getItem('hairuibo.shell.theme')).toBe('dark');
  });

  it('stores the default Token strategy on this device', async () => {
    await mount();
    const select = host.querySelector<HTMLSelectElement>('#s-token select');
    expect(select?.value).toBe('balanced');
    await selectOption(select, 'economy');
    expect(window.localStorage.getItem('hairuibo.settings.tokenMode')).toBe('economy');
    expect(document.body.textContent).toContain('已保存默认 Token 策略');
  });

  it('shows the real software version and no persisted ComfyUI address or token input', async () => {
    await mount();
    expect(host.querySelector('#s-about')?.textContent).toContain('0.0.0-test');
    expect(host.querySelector('#s-comfy input, #s-comfy textarea')).toBeNull();
    await press(host.querySelector('[data-od-id="set-comfyui-goto"]'));
    expect(navigate).toHaveBeenCalledWith('comfyui');
  });
});

describe('快捷键', () => {
  const press_ = (code: string, modifiers: Partial<KeyboardEventInit> = {}): Promise<void> =>
    act(async () => {
      host.querySelector('[aria-label="请按下新的快捷键"]')?.dispatchEvent(
        new KeyboardEvent('keydown', {
          code,
          key: code,
          bubbles: true,
          cancelable: true,
          ...modifiers,
        }),
      );
    });

  it('captures a new element shortcut, validates it and can restore the default', async () => {
    await mount();
    const row = (): Element | null => host.querySelector('[data-od-id="key-row-heading"]');
    expect(row()?.textContent).toContain('Alt');
    await press(byText(row() ?? host, 'button', '修改'));
    await press_('KeyA', { ctrlKey: true }); // reserved (Select all)
    expect(row()?.textContent).toContain('此快捷键与系统操作冲突，无法使用。');
    await press_('Digit2', { altKey: true }); // already used by 动作
    expect(row()?.textContent).toContain('此快捷键已被“动作”使用，请选择其他组合。');
    await press_('KeyQ', { altKey: true });
    expect(row()?.textContent).toContain('已自定义 · 默认 Alt+1');
    expect(row()?.textContent).toContain('Q');
    await press(byText(row() ?? host, 'button', '恢复默认'));
    expect(row()?.textContent).not.toContain('已自定义');
  });

  it('ignores IME composition and cancels with Escape', async () => {
    await mount();
    const row = (): Element | null => host.querySelector('[data-od-id="key-row-action"]');
    await press(byText(row() ?? host, 'button', '修改'));
    await press_('KeyQ', { altKey: true, isComposing: true });
    expect(row()?.textContent).toContain('请按下新的快捷键');
    await press_('Escape');
    expect(row()?.textContent).not.toContain('请按下新的快捷键');
  });

  it('lists the fixed edit actions and asks before restoring all shortcuts', async () => {
    await mount();
    expect(host.querySelector('#s-keys')?.textContent).toContain('当前元素上移');
    const all = byText(host, '#s-keys button', '恢复默认快捷键') as HTMLButtonElement;
    expect(all.disabled).toBe(true);
    const store = createScriptShortcutStore(null);
    expect(store.anyCustom()).toBe(false);
  });
});

describe('API 管理', () => {
  const openPrompt = async (): Promise<void> => {
    await press(host.querySelector('[data-od-id="api-prompt-config"]'));
  };
  const dialog = (): Element | null => document.querySelector('[data-od-id="api-dialog-prompt"]');

  it('shows the Prompt API as unconfigured and the Video API as empty', async () => {
    await mount();
    expect(host.querySelector('[data-od-id="api-area-prompt"]')?.textContent).toContain(
      '尚未配置：填写 API 地址、API Key 和模型',
    );
    expect(host.querySelector('[data-od-id="api-area-video"]')?.textContent).toContain(
      '尚未配置 Video API。',
    );
  });

  it('saves the Prompt API and sends the key once, never showing it again', async () => {
    await mount();
    await openPrompt();
    await typeInto(document.querySelector('#pa-base'), 'https://api.example.com/v1');
    await typeInto(document.querySelector('#pa-model'), 'demo-model');
    await typeInto(document.querySelector('#pa-key'), 'sk-secret-123');
    await press(byText(dialog() ?? document, '.foot button', '保存'));
    await settle();
    expect(fake.api.savePromptApiConfig).toHaveBeenCalledWith({
      baseUrl: 'https://api.example.com/v1',
      modelName: 'demo-model',
      local: false,
    });
    expect(fake.api.setAiCredential).toHaveBeenCalledWith({
      providerId: 'prompt-1',
      secret: 'sk-secret-123',
    });
    // the dialog stays open and says plainly that the save worked, apart from any connection test
    expect(dialog()).not.toBeNull();
    expect(dialog()?.querySelector('[data-od-id="api-save-status"]')?.textContent).toContain(
      '已保存',
    );
    expect(
      dialog()?.querySelector('[data-od-id="api-connection-status"] .api-st')?.textContent,
    ).toBe('未测试');
    expect(host.querySelector('[data-od-id="api-area-prompt"]')?.textContent).toContain(
      'api.example.com · demo-model · 已保存',
    );
    expect(document.body.textContent).not.toContain('sk-secret-123');
    await press(byText(dialog() ?? document, '.foot button', '关闭'));
    await settle();
    expect(dialog()).toBeNull();
    await openPrompt();
    // reopened: the saved state is shown again
    expect(dialog()?.querySelector('[data-od-id="api-save-status"]')?.textContent).toContain(
      '已保存',
    );
    expect(document.querySelector<HTMLInputElement>('#pa-key')?.value).toBe('');
    const key = document.querySelector<HTMLInputElement>('#pa-key');
    expect(key?.placeholder).toContain('已保存');
    await typeInto(document.querySelector('#pa-base'), 'https://api.example.com/v2');
    expect(key?.placeholder).toContain('已保存');
    await typeInto(document.querySelector('#pa-base'), 'https://other.example.com/v1');
    expect(key?.placeholder).not.toContain('已保存');
  });

  it('treats a plain-http loopback address as a local model', async () => {
    await mount();
    await openPrompt();
    await typeInto(document.querySelector('#pa-base'), 'http://127.0.0.1:11434/v1');
    await typeInto(document.querySelector('#pa-model'), 'qwen2.5:7b');
    await press(byText(dialog() ?? document, '.foot button', '保存'));
    await settle();
    expect(fake.api.savePromptApiConfig).toHaveBeenCalledWith(
      expect.objectContaining({ local: true }),
    );
    expect(fake.api.setAiCredential).not.toHaveBeenCalled();
  });

  it('asks for the missing address and model before calling the service', async () => {
    await mount();
    await openPrompt();
    await press(byText(dialog() ?? document, '.foot button', '保存'));
    expect(dialog()?.textContent).toContain('请先填写 API 地址');
    await typeInto(document.querySelector('#pa-base'), 'https://api.example.com/v1');
    await press(byText(dialog() ?? document, '.foot button', '保存'));
    expect(dialog()?.textContent).toContain('请先填写模型名称');
    expect(fake.api.savePromptApiConfig).not.toHaveBeenCalled();
  });

  it('shows the main-process refusal for a non-https cloud address', async () => {
    await mount();
    await openPrompt();
    await typeInto(document.querySelector('#pa-base'), 'http://api.example.com/v1');
    await typeInto(document.querySelector('#pa-model'), 'm');
    await press(byText(dialog() ?? document, '.foot button', '保存'));
    await settle();
    expect(dialog()?.textContent).toContain('云端服务必须使用 https 地址');
    expect(dialog()).not.toBeNull();
  });

  it('saves first, then tests, and shows the real status with its hint', async () => {
    await mount();
    await openPrompt();
    await typeInto(document.querySelector('#pa-base'), 'https://api.example.com/v1');
    await typeInto(document.querySelector('#pa-model'), 'demo-model');
    await typeInto(document.querySelector('#pa-key'), 'bad-key');
    await press(byText(dialog() ?? document, '.statusrow button', '保存并测试'));
    await settle();
    expect(fake.api.savePromptApiConfig).toHaveBeenCalled();
    expect(fake.api.testAiProvider).toHaveBeenCalledWith({ providerId: 'prompt-1' });
    expect(
      dialog()?.querySelector('[data-od-id="api-connection-status"] .api-st')?.textContent,
    ).toBe('API Key 无效');
    expect(dialog()?.querySelector('.why')?.textContent).toContain('请检查 API Key 是否填写完整');
    // a failed test does not undo the save, and the dialog says so
    expect(dialog()?.querySelector('[data-od-id="api-save-status"]')?.textContent).toContain(
      '已保存',
    );
  });

  it('warns when the system cannot encrypt a key', async () => {
    await mount({ secure: false });
    await openPrompt();
    expect(dialog()?.textContent).toContain('当前系统无法加密保存 API Key');
  });

  it('adds a custom video provider with a key and a default model, and lists it as default', async () => {
    await mount();
    await press(host.querySelector('[data-od-id="api-add-video"]'));
    const video = (): Element | null => document.querySelector('[data-od-id="api-dialog-video"]');
    await typeInto(document.querySelector('#ap-name'), '公司网关');
    await typeInto(document.querySelector('#ap-base'), 'https://gateway.example.com/v1');
    await typeInto(document.querySelector('#ap-key'), 'sk-video');
    await typeInto(document.querySelector('#ap-model'), 'video-v1');
    await press(byText(video() ?? document, '.foot button', '保存'));
    await settle();
    expect(fake.api.saveAiVideoProvider).toHaveBeenCalledWith({
      providerType: 'CUSTOM_VIDEO',
      displayName: '公司网关',
      baseUrl: 'https://gateway.example.com/v1',
      providerMode: 'CUSTOM',
    });
    expect(fake.api.setAiCredential).toHaveBeenCalledWith({
      providerId: 'video-1',
      secret: 'sk-video',
    });
    expect(fake.api.saveAiModel).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: 'video-1',
        modelId: 'video-v1',
        capabilities: ['VIDEO_GENERATION'],
      }),
    );
    const row = host.querySelector('[data-od-id="api-video-video-1"]');
    expect(row?.textContent).toContain('公司网关');
    expect(row?.textContent).toContain('默认');
    expect(row?.textContent).toContain('默认模型 · video-v1');
    // The same model is now the "currently connected" list in 视频模型.
    expect(host.querySelector('#s-video')?.textContent).toContain('video-v1');
    await press(row?.querySelector('button') ?? row);
    await settle();
    const key = document.querySelector<HTMLInputElement>('#ap-key');
    expect(key?.placeholder).toContain('已保存');
    await typeInto(document.querySelector('#ap-base'), 'https://different.example.com/v1');
    expect(key?.placeholder).not.toContain('已保存');
  });

  it('tells the truth when a video provider is tested: the probe only supports OpenAI-compatible protocols', async () => {
    await mount();
    await press(host.querySelector('[data-od-id="api-add-video"]'));
    await typeInto(document.querySelector('#ap-name'), '公司网关');
    await typeInto(document.querySelector('#ap-base'), 'https://gateway.example.com/v1');
    await typeInto(document.querySelector('#ap-key'), 'sk-video');
    const video = (): Element | null => document.querySelector('[data-od-id="api-dialog-video"]');
    await press(byText(video() ?? document, '.statusrow button', '保存并测试'));
    await settle();
    expect(fake.api.testAiProvider).toHaveBeenCalledWith({ providerId: 'video-1' });
    expect(video()?.querySelector('.api-st')?.textContent).toBe('该类型暂不支持自动连接测试');
    expect(video()?.querySelector('.why')?.textContent).toContain('该接口协议暂不受支持');
    expect(video()?.textContent).not.toContain('已连接');
  });

  it('never duplicates a provider when 保存并测试 is followed by 保存', async () => {
    await mount();
    await press(host.querySelector('[data-od-id="api-add-video"]'));
    const video = (): Element | null => document.querySelector('[data-od-id="api-dialog-video"]');
    await typeInto(document.querySelector('#ap-name'), '公司网关');
    await typeInto(document.querySelector('#ap-base'), 'https://gateway.example.com/v1');
    await typeInto(document.querySelector('#ap-key'), 'sk-video');
    await typeInto(document.querySelector('#ap-model'), 'video-v1');
    await press(byText(video() ?? document, '.statusrow button', '保存并测试'));
    await settle();
    await press(byText(video() ?? document, '.foot button', '保存'));
    await settle();
    expect(fake.api.saveAiVideoProvider).toHaveBeenCalledTimes(2);
    expect(fake.api.saveAiVideoProvider).toHaveBeenLastCalledWith(
      expect.objectContaining({ providerId: 'video-1' }),
    );
    expect(fake.records.filter((record) => record.purpose === 'VIDEO')).toHaveLength(1);
    expect(fake.records[0]?.models).toHaveLength(1);
    expect(host.querySelectorAll('[data-od-id^="api-video-video-"]')).toHaveLength(1);
  });

  it('offers a local video service that must be on this machine', async () => {
    await mount();
    await press(host.querySelector('[data-od-id="api-add-video"]'));
    await selectOption(document.querySelector('#ap-kind'), 'LOCAL');
    await typeInto(document.querySelector('#ap-name'), '本机服务');
    await typeInto(document.querySelector('#ap-base'), 'http://192.168.1.5:8188');
    await press(
      byText(
        document.querySelector('[data-od-id="api-dialog-video"]') ?? document,
        '.foot button',
        '保存',
      ),
    );
    await settle();
    expect(document.querySelector('[data-od-id="api-dialog-video"]')?.textContent).toContain(
      '本地模型的地址必须指向本机',
    );
  });

  it('enables, disables, sets the default and deletes with confirmation', async () => {
    await mount();
    for (const [name, base] of [
      ['甲', 'https://a.example.com'],
      ['乙', 'https://b.example.com'],
    ] as const) {
      await press(host.querySelector('[data-od-id="api-add-video"]'));
      await typeInto(document.querySelector('#ap-name'), name);
      await typeInto(document.querySelector('#ap-base'), base);
      await press(
        byText(
          document.querySelector('[data-od-id="api-dialog-video"]') ?? document,
          '.foot button',
          '保存',
        ),
      );
      await settle();
    }
    const rows = (): Element[] => [...host.querySelectorAll('[data-od-id^="api-video-video-"]')];
    expect(rows()[0]?.textContent).toContain('默认');
    await press(byText(rows()[1] ?? host, 'button', '设为默认'));
    await settle();
    expect(fake.api.setAiDefaultVideoProvider).toHaveBeenCalledWith({ providerId: 'video-2' });
    expect(rows()[1]?.textContent).toContain('默认');
    await press(rows()[0]?.querySelector('.switch input') ?? null);
    await settle();
    expect(fake.api.setAiProviderEnabled).toHaveBeenCalledWith({
      providerId: 'video-1',
      enabled: false,
    });
    expect(rows()[0]?.className).toContain('off');
    // Manage -> delete needs a second confirmation.
    await press(byText(rows()[0] ?? host, 'button', '管理'));
    const video = (): Element | null => document.querySelector('[data-od-id="api-dialog-video"]');
    await press(byText(video() ?? document, '.danger-t', '删除配置'));
    expect(fake.api.deleteAiProvider).not.toHaveBeenCalled();
    await press(byText(video() ?? document, '.danger-t', '确认删除这条配置？'));
    await settle();
    expect(fake.api.deleteAiProvider).toHaveBeenCalledWith({
      providerId: 'video-1',
      confirm: true,
    });
    expect(rows()).toHaveLength(1);
  });

  it('offers a retry when the configuration cannot be read', async () => {
    fake = createFakeSettingsApi();
    fake.api.getPromptApiConfig.mockRejectedValueOnce(rejection('无法读取配置'));
    Object.assign(window, {
      hairuiboAPI: { ...fake.api, getAppVersion: async () => ({ version: 'x' }) },
    });
    await act(async () => {
      root.render(
        createElement(
          ThemeProvider,
          null,
          createElement(
            FeedbackProvider,
            null,
            createElement(
              ApiSettingsProvider,
              null,
              createElement(SettingsPage, {
                project: null,
                readOnly: false,
                active: true,
                subRoute: null,
                navigate,
              }),
            ),
          ),
        ),
      );
    });
    await settle();
    expect(host.querySelector('#s-api')?.textContent).toContain('无法读取 API 配置');
    await press(byText(host, '#s-api button', '重试'));
    await settle();
    expect(host.querySelector('[data-od-id="api-area-prompt"]')).not.toBeNull();
  });
});

describe('角色库 preferences', () => {
  it('configures default grouping, density and preset mode and persists across mounts', async () => {
    await mount();
    expect(host.querySelector('#s-chars [data-char-group="tier"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('#s-chars [data-char-density="two-line"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('#s-chars [data-char-preset="ENSEMBLE"]')?.getAttribute('aria-pressed')).toBe('true');

    await press(host.querySelector('#s-chars [data-char-group="group"]'));
    await press(host.querySelector('#s-chars [data-char-density="compact"]'));
    await press(host.querySelector('#s-chars [data-char-preset="PROTAGONIST"]'));
    await settle();

    expect(window.localStorage.getItem('hairuibo.settings.charListGroupMode')).toBe('group');
    expect(window.localStorage.getItem('hairuibo.settings.charListDensity')).toBe('compact');
    expect(window.localStorage.getItem('hairuibo.settings.charTagPresetMode')).toBe('PROTAGONIST');

    await act(async () => root.unmount());
    root = createRoot(host);
    await mount();
    expect(host.querySelector('#s-chars [data-char-group="group"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('#s-chars [data-char-density="compact"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('#s-chars [data-char-preset="PROTAGONIST"]')?.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('Prompt / Token segmentation preferences', () => {
  it('configures script auto-segmentation mode, custom max seconds and existing segment policy and persists across mounts', async () => {
    await mount();
    await selectOption(host.querySelector('#s-token [data-od-id="set-seg-mode"]'), 'fixed_duration');
    await press(host.querySelector('#s-token [data-seg-cap-mode="custom"]'));
    await settle();
    await typeInto(host.querySelector('#s-token [data-od-id="set-seg-cap-seconds"]'), '12');
    await selectOption(
      host.querySelector('#s-token [data-od-id="set-seg-existing-policy"]'),
      'overwrite',
    );
    await settle();

    expect(window.localStorage.getItem('hairuibo.settings.promptSegmentationMode')).toBe('fixed_duration');
    expect(window.localStorage.getItem('hairuibo.settings.maxSegmentSecondsMode')).toBe('custom');
    expect(window.localStorage.getItem('hairuibo.settings.customMaxSegmentSeconds')).toBe('12');
    expect(window.localStorage.getItem('hairuibo.settings.existingSegmentPolicy')).toBe('overwrite');

    await act(async () => root.unmount());
    root = createRoot(host);
    await mount();
    expect(
      host.querySelector<HTMLSelectElement>('#s-token [data-od-id="set-seg-mode"]')?.value,
    ).toBe('fixed_duration');
    expect(
      host.querySelector<HTMLInputElement>('#s-token [data-od-id="set-seg-cap-seconds"]')?.value,
    ).toBe('12');
    expect(
      host.querySelector<HTMLSelectElement>('#s-token [data-od-id="set-seg-existing-policy"]')?.value,
    ).toBe('overwrite');
  });
});

describe('存储路径与缓存管理 sections', () => {
  it('displays portable storage locations, opens folders, and clears caches with inline confirmation', async () => {
    await mount();
    let totalBytes = 1200 + 370 * 1024 * 1024;
    let codexCacheBytes = 370 * 1024 * 1024;
    let codexCacheFiles = 158;
    const getStorageOverview = vi.fn(async () => ({
      mode: 'portable' as const,
      softwareDir: 'E:\\dsh\\Hairuibo',
      userDataDir: 'E:\\dsh\\Hairuibo\\user-data',
      totalUserDataBytes: totalBytes,
      locations: [
        {
          key: 'userData' as const,
          label: '应用数据根目录',
          description: '统一存放目录',
          path: 'E:\\dsh\\Hairuibo\\user-data',
          exists: true,
          sizeBytes: totalBytes,
          fileCount: 1200,
        },
        {
          key: 'referenceLibrary' as const,
          label: '参考素材库',
          description: '内置参考数据包',
          path: 'E:\\dsh\\Hairuibo\\user-data\\reference-library',
          exists: true,
          sizeBytes: 5 * 1024 ** 3,
          fileCount: 5500,
        },
      ],
      caches: [
        {
          key: 'chromium' as const,
          label: '浏览器与渲染缓存',
          description: '界面缓存',
          path: 'E:\\dsh\\Hairuibo\\user-data\\Cache',
          exists: true,
          sizeBytes: 0,
          fileCount: 0,
        },
        {
          key: 'codexImages' as const,
          label: 'Codex 助手预览图缓存',
          description: '中间生成图片',
          path: 'E:\\dsh\\Hairuibo\\user-data\\codex-assistant\\images',
          exists: true,
          sizeBytes: codexCacheBytes,
          fileCount: codexCacheFiles,
        },
      ],
    }));
    const openStoragePath = vi.fn(async () => ({
      ok: true,
      path: 'E:\\dsh\\Hairuibo\\user-data',
    }));
    const clearCacheCategory = vi.fn(async () => {
      const result = {
        key: 'codexImages' as const,
        removedFiles: codexCacheFiles,
        freedBytes: codexCacheBytes,
        skippedFiles: 0,
      };
      totalBytes -= codexCacheBytes;
      codexCacheBytes = 0;
      codexCacheFiles = 0;
      return result;
    });

    await act(async () => root.unmount());
    root = createRoot(host);
    Object.assign(preferences, { getStorageOverview, openStoragePath, clearCacheCategory });
    await act(async () => {
      root.render(
        createElement(
          ThemeProvider,
          null,
          createElement(
            FeedbackProvider,
            null,
            createElement(
              ApiSettingsProvider,
              null,
              createElement(SettingsPage, {
                project,
                readOnly: false,
                active: true,
                subRoute: null,
                navigate,
              }),
            ),
          ),
        ),
      );
    });
    await settle();

    try {
      expect(host.querySelector('[data-od-id="set-storage-mode-tag"]')?.textContent).toBe(
        '便携模式 · 与软件同目录',
      );
      expect(host.querySelector('[data-od-id="set-storage-path-userData"]')?.textContent).toBe(
        'E:\\dsh\\Hairuibo\\user-data',
      );
      expect(host.querySelector('#s-path')?.textContent).toContain('5.00 GB');

      await press(host.querySelector('[data-od-id="set-storage-open-userData"]'));
      await settle();
      expect(openStoragePath).toHaveBeenCalledWith('userData');

      const chromiumBtn = host.querySelector<HTMLButtonElement>(
        '[data-od-id="set-cache-clear-chromium"]',
      );
      expect(chromiumBtn?.disabled).toBe(true);

      await press(host.querySelector('[data-od-id="set-cache-clear-codexImages"]'));
      await settle();
      expect(
        host.querySelector('[data-od-id="set-cache-confirm-bar-codexImages"]'),
      ).not.toBeNull();
      expect(clearCacheCategory).not.toHaveBeenCalled();

      await press(host.querySelector('[data-od-id="set-cache-confirm-codexImages"]'));
      await settle();
      expect(clearCacheCategory).toHaveBeenCalledWith('codexImages');
      expect(document.body.textContent).toContain('已清理 158 个文件');
      expect(document.body.textContent).toContain('370.00 MB');
    } finally {
      delete (preferences as Record<string, unknown>)['getStorageOverview'];
      delete (preferences as Record<string, unknown>)['openStoragePath'];
      delete (preferences as Record<string, unknown>)['clearCacheCategory'];
    }
  });
});

describe('日志与诊断、助手直连 API 与 ComfyUI 实时状态', () => {
  it('displays live nativeDb health, log tail preview, and supports clearing logs', async () => {
    let files = [
      { name: 'startup-diagnostics.log', sizeBytes: 128, updatedAt: '2026-11-28T07:00:00.000Z' },
    ];
    let tail = '[2026-11-28] database addon OK';
    const getLogsOverview = vi.fn(async () => ({
      logsDir: 'E:\\dsh\\Hairuibo\\user-data\\logs',
      totalBytes: files.length ? 128 : 0,
      files,
      latestFileName: files[0]?.name ?? null,
      latestTail: tail,
      truncated: false,
      nativeDb: { ok: true, detail: null },
      runtime: {
        appVersion: '0.1.79',
        electron: '33.4.11',
        chrome: '130.0.0',
        node: '20.18.0',
        platform: 'win32',
        storageMode: 'portable' as const,
      },
    }));
    const clearLogs = vi.fn(async () => {
      files = [];
      tail = '';
      return { removedFiles: 1, freedBytes: 128, skippedFiles: 0 };
    });

    Object.assign(preferences, { getLogsOverview, clearLogs });
    try {
      await mount();
      expect(host.querySelector('[data-od-id="set-log-native-status"]')?.textContent).toBe('运行正常');
      expect(host.querySelector('[data-od-id="set-log-viewer"]')?.textContent).toContain(
        'database addon OK',
      );

      await press(host.querySelector('[data-od-id="set-log-clear"]'));
      await settle();
      await press(host.querySelector('[data-od-id="set-log-confirm-clear"]'));
      await settle();
      expect(clearLogs).toHaveBeenCalledTimes(1);
    } finally {
      delete (preferences as Record<string, unknown>)['getLogsOverview'];
      delete (preferences as Record<string, unknown>)['clearLogs'];
    }
  });

  it('wires Assistant API save & connection test inside API 管理 and live ComfyUI status', async () => {
    const baseAgentStatus = {
      address: null,
      hosts: ['127.0.0.1'],
      port: 43127,
      clients: [],
      image: { baseUrl: 'https://api.openai.com/v1', model: '', configured: false },
      assistantApi: {
        provider: 'deepseek' as const,
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
        configured: true,
      },
      projectId: null,
      codexStdioConfig: 'cfg',
    };
    const listeners = new Set<(change: AgentSettingsChange) => void>();
    const notifyChange = (change: AgentSettingsChange): void => {
      for (const listener of listeners) listener(change);
    };
    const saveAssistantApi = vi.fn(async () => baseAgentStatus);
    const testAssistantApi = vi.fn(async () => ({
      ok: true,
      status: 200,
      message: '助手接口连通正常',
    }));
    const comfyuiMock = {
      STATE: vi.fn(async () => ({
        status: 'CONNECTED' as const,
        endpoint: 'http://127.0.0.1:8188',
        source: 'SESSION' as const,
        revision: 1,
        frontendReady: true,
        frontendVersion: '1.0.0',
        message: null,
      })),
      COLAB: vi.fn(async () => ({
        environment: { checked: true },
        auth: { loggedIn: true, email: 'creator@example.com' },
        config: { gpu: 'A100' },
        stageLabel: '已就绪',
      })),
      onStateChanged: () => () => undefined,
    };

    Object.assign(window, {
      hairuiboAgent: {
        status: vi.fn(async () => baseAgentStatus),
        onSettingsChanged: (listener: (change: AgentSettingsChange) => void) => {
          listeners.add(listener);
          return () => { listeners.delete(listener); };
        },
        start: vi.fn(),
        stop: vi.fn(),
        issue: vi.fn(),
        revoke: vi.fn(),
        saveImage: vi.fn(),
        saveAssistantApi,
        testAssistantApi,
        onAssetsChanged: () => () => undefined,
      },
    });
    await mount();
    // Re-attach comfyui onto window.hairuiboAPI and remount once to observe live ComfyUI/Colab status
    Object.assign(window.hairuiboAPI, { comfyui: comfyuiMock });
    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => {
      root.render(
        createElement(
          ThemeProvider,
          null,
          createElement(
            FeedbackProvider,
            null,
            createElement(
              ApiSettingsProvider,
              null,
              createElement(SettingsPage, {
                project,
                readOnly: false,
                active: true,
                subRoute: null,
                navigate,
              }),
            ),
          ),
        ),
      );
    });
    await settle();

    expect(host.querySelector('[data-od-id="set-api-assistant"]')).not.toBeNull();
    expect(host.querySelector('[data-od-id="api-area-image"]')).not.toBeNull();
    expect(host.querySelector('.wf-fallback-image-api')).toBeNull();
    const updated = { provider: 'custom' as const, baseUrl: 'http://127.0.0.1:11434/v1', model: 'local-model', configured: false };
    await act(async () => notifyChange({ assistantApi: updated }));
    await press(host.querySelector('[data-od-id="set-api-assistant-test"]'));
    await settle();
    expect(saveAssistantApi).toHaveBeenCalledWith({ provider: updated.provider, baseUrl: updated.baseUrl, model: updated.model });
    expect(testAssistantApi).toHaveBeenCalled();
    expect(host.querySelector('[data-od-id="set-comfyui-status"]')?.textContent).toBe('已连接');

    // Unified API modal: selecting OpenAI + typing gpt-image-1.5 auto-classifies as 生图 API and syncs to 图片生成
    const saveImageSpy = vi.fn(async (baseUrl: string, model: string) => {
      const next = {
        ...baseAgentStatus,
        image: { baseUrl, model, configured: true },
      };
      notifyChange({ image: next.image });
      return next;
    });
    Object.assign(window.hairuiboAgent!, { saveImage: saveImageSpy });
    await press(host.querySelector('[data-od-id="api-add-unified"]'));
    await settle();
    await press(document.querySelector('[data-od-id="ua-preset-openai"]'));
    await typeInto(document.querySelector('#ua-model'), 'gpt-image-1.5');
    expect(document.querySelector('[data-od-id="ua-kind-badge"]')?.textContent).toContain(
      '自动识别：生图 API',
    );
    await press(document.querySelector('[data-od-id="ua-save"]'));
    await settle();
    expect(saveImageSpy).toHaveBeenCalledWith('https://api.openai.com/v1', 'gpt-image-1.5', undefined);
    const imageOptionText =
      host.querySelector('#s-cap-image select option[value="api:image"]')?.textContent ?? '';
    expect(imageOptionText).toContain('gpt-image-1.5');

    delete (window as { hairuiboAgent?: unknown }).hairuiboAgent;
  });
});

describe('能力渠道配置（AI 助手 / 提示词 / 视频生成 / 图片生成）', () => {
  it('separates the 4 domains cleanly with CLI/API/MCP dropdowns, syncs selections, and leaves CLI/API/MCP cards untouched', async () => {
    await mount();

    // Only the 4 capability sections exist under 能力渠道 (no "全部" pill or section)
    expect(host.querySelector('#s-cap-assistant')).not.toBeNull();
    expect(host.querySelector('#s-cap-prompt')).not.toBeNull();
    expect(host.querySelector('#s-cap-video')).not.toBeNull();
    expect(host.querySelector('#s-cap-image')).not.toBeNull();
    const capPills = [...host.querySelectorAll('.set-nav-group')]
      .find((g) => g.querySelector('.set-nav-group-title')?.textContent === '能力渠道')
      ?.querySelectorAll('.pill');
    expect([...(capPills ?? [])].map((el) => el.textContent)).toEqual([
      'AI 助手',
      '提示词',
      '视频生成',
      '图片生成',
    ]);

    // Merged API / CLI / MCP section replaces "全部" tab with "API" and defaults to API view
    const agentSection = host.querySelector('[data-od-id="set-agent"]');
    expect(agentSection).not.toBeNull();
    expect(host.querySelector('[data-od-id="set-api-management"]')).not.toBeNull();
    const agentTabs = [...(agentSection?.querySelectorAll('[role="tab"]') ?? [])];
    expect(agentTabs.map((el) => el.textContent)).toEqual([
      'API',
      'CLI 渠道',
      'MCP 渠道（外部 AI）',
      '本地引擎（Nano · 声纹）',
    ]);
    expect(agentTabs[0]?.getAttribute('aria-selected')).toBe('true');

    // Quick jump buttons in capability sections switch tabs inside #s-agent
    await press(byText(host, '#s-cap-assistant button', '配置 CLI / MCP'));
    expect(agentTabs[1]?.getAttribute('aria-selected')).toBe('true');
    expect(host.textContent).toContain('OpenCode CLI');
    expect(host.textContent).toContain('Cursor CLI');
    expect(host.textContent).toContain('Kimi CLI');
    expect(host.textContent).not.toContain('Gemini CLI');
    expect(host.querySelector('[data-od-id="cli-placeholder-custom"]')).not.toBeNull();
    await press(byText(host, '#s-cap-assistant button', '配置 API'));
    expect(agentTabs[0]?.getAttribute('aria-selected')).toBe('true');

    // Clicking Ollama card opens unified API modal prefilled with loopback Ollama URL
    await press(host.querySelector('[data-od-id="api-ollama-config"]'));
    await settle();
    expect(document.querySelector('[data-od-id="api-dialog-unified"]')).not.toBeNull();
    expect(document.querySelector<HTMLInputElement>('#ua-base')?.value).toBe(
      'http://127.0.0.1:11434/v1',
    );
    await press(byText(document.querySelector('[data-od-id="api-dialog-unified"]') ?? document, '.foot button', '取消'));
    await settle();

    // AI 助手 -> Antigravity CLI syncs default assistant provider & persists route
    const assistantSelect = host.querySelector<HTMLSelectElement>('#s-cap-assistant select');
    expect([...(assistantSelect?.querySelectorAll('optgroup') ?? [])].map((g) => g.label)).toEqual([
      'CLI',
      'API',
      'MCP',
    ]);
    await selectOption(assistantSelect, 'cli:antigravity');
    expect(window.localStorage.getItem('hairuibo.assistant.provider')).toBe('gemini');
    await selectOption(assistantSelect, 'api:ollama');
    expect(window.localStorage.getItem('hairuibo.assistant.provider')).toBe('ollama');
    await selectOption(assistantSelect, 'mcp:gemini');

    // 提示词 -> Codex CLI syncs prompt source preference
    const promptSelect = host.querySelector<HTMLSelectElement>('#s-cap-prompt select');
    await selectOption(promptSelect, 'cli:codex');
    expect(window.localStorage.getItem('hairuibo.prompt.source.p-1')).toBe(
      CODEX_PLANNING_MODEL_ID,
    );

    // Nav corner preference defaults to top-left and persists bottom-left choice
    const cornerBottom = host.querySelector<HTMLButtonElement>('[data-od-id="set-base-nav-corner-bottom-left"]');
    const cornerTop = host.querySelector<HTMLButtonElement>('[data-od-id="set-base-nav-corner-top-left"]');
    expect(cornerTop?.getAttribute('aria-pressed')).toBe('true');
    expect(cornerBottom?.getAttribute('aria-pressed')).toBe('false');
    await press(cornerBottom);
    expect(cornerBottom?.getAttribute('aria-pressed')).toBe('true');
    expect(window.localStorage.getItem('hairuibo.shell.navCorner')).toBe('bottom-left');

    // Add 2 Video APIs then switch default via #s-cap-video select
    for (const [name, base] of [
      ['视频网关甲', 'https://va.example.com'],
      ['视频网关乙', 'https://vb.example.com'],
    ] as const) {
      await press(host.querySelector('[data-od-id="api-add-video"]'));
      await typeInto(document.querySelector('#ap-name'), name);
      await typeInto(document.querySelector('#ap-base'), base);
      await press(
        byText(
          document.querySelector('[data-od-id="api-dialog-video"]') ?? document,
          '.foot button',
          '保存',
        ),
      );
      await settle();
    }
    const videoSelect = host.querySelector<HTMLSelectElement>('#s-cap-video select');
    await selectOption(videoSelect, 'api:video:video-2');
    expect(fake.api.setAiDefaultVideoProvider).toHaveBeenCalledWith({ providerId: 'video-2' });

    // 图片生成 -> Independent Image API selection persists
    const imageSelect = host.querySelector<HTMLSelectElement>('#s-cap-image select');
    await selectOption(imageSelect, 'api:image');
    const savedRaw = window.localStorage.getItem('hairuibo.settings.capabilityRouting') ?? '';
    expect(JSON.parse(savedRaw)).toMatchObject({
      assistant: { channel: 'mcp', targetId: 'gemini' },
      prompt: { channel: 'cli', targetId: 'codex' },
      video: { channel: 'api', targetId: 'video:video-2' },
      image: { channel: 'api', targetId: 'image' },
    });
  });
});
