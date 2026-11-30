/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { byText, press, selectOption, settle, typeInto } from '../testing/dom-helpers';
import type { PromptFake } from './testing/fake-prompt-api';
import { CODEX_PLANNING_MODEL_ID, CODEX_PLANNING_PROVIDER_ID } from '../../shared/prompt-planning';
import { setupPrompt } from './testing/prompt-harness';

const rig = setupPrompt();

const u2 = (): Element => rig.host.querySelector('.u2') ?? document.body;
const u3 = (): Element => rig.host.querySelector('.u3') ?? document.body;
const brief = (): HTMLTextAreaElement | null => u3().querySelector('#brief');
const generate = (): HTMLButtonElement | null => u3().querySelector('#gen');
const menuItems = (): string[] =>
  [...document.querySelectorAll('.menu button')].map((el) => el.textContent ?? '');
const menuItem = (label: string): Promise<void> => press(byText(document, '.menu button', label));
const refPicker = (): Element | null => document.querySelector('[data-od-id="ref-asset-picker"]');
const refPickerLabels = (): string[] =>
  [...document.querySelectorAll('[data-od-id="ref-asset-picker"] .ref-picker-meta strong')].map(
    (el) => el.textContent ?? '',
  );
const pickProjectAsset = async (label: string): Promise<void> => {
  await press(byText(document, '[data-od-id="ref-asset-picker"] .ref-picker-card', label));
  await press(document.querySelector('[data-od-id="ref-picker-confirm"]'));
};
const clickImportLocal = (): Promise<void> =>
  press(document.querySelector('[data-od-id="ref-picker-import-local"]'));
const mentionPicker = (): Element | null =>
  document.querySelector('[data-od-id="mention-picker"]');
const mentionLabels = (): string[] =>
  [...document.querySelectorAll('[data-od-id="mention-picker"] [data-od-id="mention-item"]')].map(
    (el) =>
      `${el.getAttribute('data-mention-group') ?? ''} · ${el.querySelector('.pw-mention-label')?.textContent ?? ''}`,
  );
const pickMention = (label: string): Promise<void> =>
  press(byText(document, '[data-od-id="mention-picker"] [data-od-id="mention-item"]', label));
const dialogButton = (label: string): Promise<void> =>
  press(byText(document, '.dialog .foot button', label));

const badge = (): HTMLElement | null =>
  u3().querySelector('[data-od-id="prompt-version-badge"][aria-pressed="true"]');
const copyButton = (): Element | null => u3().querySelector('[data-od-id="btn-copy-prompt"]');
const clearButton = (): HTMLButtonElement | null =>
  u3().querySelector('[data-od-id="btn-clear-versions"]');
const box = (): HTMLTextAreaElement | null => u3().querySelector('textarea#fin');

const advance = async (milliseconds: number): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
  await settle();
};

/** Types `@` into the brief the way a keyboard does (an input event carrying the character). */
async function typeAt(text: string): Promise<void> {
  const element = brief();
  if (!element) throw new Error('no brief');
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(element, text);
    element.setSelectionRange(text.length, text.length);
    element.dispatchEvent(
      new InputEvent('input', { bubbles: true, data: '@', inputType: 'insertText' }),
    );
  });
  await settle();
}

describe('提示词 page', () => {
  it('starts on 电影台 with the independent platforms, the default ratio and the design’s controls', async () => {
    await rig.mount();
    expect(u2().querySelector('.u2-title')?.textContent).toBe('提示词');
    expect([...u2().querySelectorAll('.nav-row .grow')].map((el) => el.textContent)).toEqual([
      '电影台',
      '短剧台',
      '短视频',
      '创意广告',
    ]);
    expect(u2().querySelectorAll('.nav-row.soon')).toHaveLength(2);
    expect(u2().querySelector('.u2-foot')).toBeNull();
    expect(u2().querySelector('[data-od-id="platform-film"]')?.getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(u3().querySelector('.u3-top h1')?.textContent).toBe('电影台');
    expect(u3().querySelector('.u3-top .tag')?.textContent).toBe('默认画幅 21:9');
    for (const id of ['ref-materials', 'creative-brief', 'control-bar', 'output-area']) {
      expect(u3().querySelector(`[data-od-id="${id}"]`)).not.toBeNull();
    }
    const bodyChildren = [...(u3().querySelector('.u3-body.fill')?.children ?? [])].map((el) =>
      el.getAttribute('data-od-id'),
    );
    expect(bodyChildren).toEqual(['output-area', 'prompt-composer']);
    const composer = u3().querySelector('[data-od-id="prompt-composer"]');
    expect(composer?.querySelector('[data-od-id="grok-mode-bar"]')).toBeNull();
    expect(composer?.querySelector('[data-od-id="grok-active-mode"]')?.textContent).toBe('文生视频');
    const cardChildren = [...(composer?.querySelector('.pw-grok-card')?.children ?? [])].map((el) =>
      el.getAttribute('data-od-id'),
    );
    expect(cardChildren).toEqual(['ref-materials', 'creative-brief', 'control-bar']);
    expect(u3().textContent).toContain('填写创作需求后，点击“生成提示词”。');
  });

  it('shows the six frozen models; the registry decides which can be chosen, the rest say why (D-2)', async () => {
    await rig.mount(undefined, {
      registered: ['minimax_h3', 'seedance_2_5', 'kling_3_0', 'runway_gen_4_5'],
      unavailableModels: { kling_3_0: '编译器未实现' },
    });
    const options = [...u3().querySelectorAll<HTMLOptionElement>('#model option')];
    expect(options.map((option) => option.textContent?.split('（')[0])).toEqual([
      'MiniMax H3',
      'Seedance 2.5',
      'Seedance 2.0',
      'Kling 3.0',
      'Veo 3.1',
      'Gemini Omni 1.2 Flash',
    ]);
    expect(options.map((option) => option.disabled)).toEqual([false, false, true, true, true, true]);
    expect(options[2]?.textContent).toContain('当前版本没有登记这个模型');
    expect(options[3]?.textContent).toContain('编译器未实现');
    expect(options.some((option) => option.textContent?.includes('Runway'))).toBe(false);
    await selectOption(u3().querySelector('#model'), 'seedance_2_5');
    expect(rig.host.querySelector<HTMLSelectElement>('#model')?.value).toBe('seedance_2_5');
  });

  it('the middle row has no 视频模型 / 专业程度 label words; the two dropdowns and the three buttons stay, and still work', async () => {
    await rig.mount(undefined, { planning: true });
    const bar = u3().querySelector('[data-od-id="control-bar"]');
    expect(bar?.querySelectorAll('label')).toHaveLength(0);
    expect(bar?.textContent).not.toContain('视频模型');
    expect(bar?.textContent).not.toContain('专业程度');
    // the dropdowns keep their accessible names
    expect(bar?.querySelector('#model')?.getAttribute('aria-label')).toBe('视频模型');
    expect(bar?.querySelector('#skill')?.getAttribute('aria-label')).toBe('专业程度');
    expect(
      [...(bar?.querySelectorAll('button') ?? [])].map((button) => button.textContent?.trim()),
    ).toEqual(['设置', '生成来源', '生成提示词']);
    // selections work as before
    await selectOption(u3().querySelector('#model'), 'seedance_2_5');
    expect(rig.host.querySelector<HTMLSelectElement>('#model')?.value).toBe('seedance_2_5');
    await selectOption(u3().querySelector('#skill'), 'professional');
    expect(rig.host.querySelector<HTMLSelectElement>('#skill')?.value).toBe('professional');
  });

  it('offers the four professional levels of the design', async () => {
    await rig.mount();
    expect([...u3().querySelectorAll('#skill option')].map((option) => option.textContent)).toEqual(
      ['快速生成', '导演增强', '专业导演', '精准控制'],
    );
  });
});

describe('生成提示词 availability', () => {
  it('says what is missing: a brief, then a configured prompt API', async () => {
    await rig.mount();
    expect(generate()?.disabled).toBe(true);
    expect(generate()?.title).toBe('请先填写创作需求。');
    await typeInto(brief(), '清晨的渡轮站');
    expect(generate()?.disabled).toBe(true);
    expect(generate()?.title).toBe('请先配置并保存提示词 API。');
  });

  it('an open page follows a Prompt API saved in 总设置: generation becomes available and its 调用 API shows the saved config', async () => {
    await rig.mount();
    await typeInto(brief(), '清晨的渡轮站');
    expect(generate()?.title).toBe('请先配置并保存提示词 API。');
    const modelReads = rig.fake.api.promptWorkspace.MODEL_OPTIONS.mock.calls.length;
    // saved in 总设置 while this page stays open (same shared settings, a different module)
    rig.fake.setPlanning(true);
    rig.fake.setPromptApi('http://127.0.0.1:8080/v1', 'stub-model');
    await rig.reloadApiSettingsElsewhere();
    expect(rig.fake.api.promptWorkspace.MODEL_OPTIONS.mock.calls.length).toBeGreaterThan(
      modelReads,
    );
    expect(generate()?.disabled).toBe(false);
    await press(u3().querySelector('[data-od-id="btn-prompt-api"]'));
    expect(document.querySelector<HTMLInputElement>('#pa-base')?.value).toBe(
      'http://127.0.0.1:8080/v1',
    );
    expect(document.querySelector<HTMLInputElement>('#pa-model')?.value).toBe('stub-model');
  });

  it('is available with a brief, a planning model and a compilable target model', async () => {
    await rig.mount(undefined, { planning: true });
    await typeInto(brief(), '清晨的渡轮站');
    expect(generate()?.disabled).toBe(false);
    expect(u3().querySelector('.api-dot')?.className).toContain('ok');
  });

  it('refuses in a read-only project and the brief cannot be edited', async () => {
    await rig.mount(undefined, { planning: true, readOnly: true });
    expect(brief()?.readOnly).toBe(true);
    expect(generate()?.title).toContain('只读');
    expect(u3().querySelector<HTMLButtonElement>('[data-od-id="btn-save"]')?.disabled).toBe(true);
    expect(u3().querySelector<HTMLButtonElement>('#model')?.disabled).toBe(true);
  });

  it('调用 API opens the shared Prompt API configuration', async () => {
    await rig.mount();
    await press(u3().querySelector('#btn-papi'));
    expect(document.querySelector('.dialog')?.textContent).toContain('生成来源');
  });
});

describe('生成来源 API / CLI', () => {
  it('selects a CLI provider, exposes Antigravity sub-model picker defaulting to Gemini 4 Neon (Medium), and forwards selection', async () => {
    window.localStorage.removeItem('hairuibo.prompt.antigravityModel');
    await rig.mount(
      (fake) => {
        const original = fake.promptWorkspace.MODEL_OPTIONS.getMockImplementation();
        if (!original) throw new Error('Missing fixture');
        fake.promptWorkspace.MODEL_OPTIONS.mockImplementation(async () => ({
          ...(await original()),
          planning: [
            {
              id: CODEX_PLANNING_MODEL_ID,
              providerId: CODEX_PLANNING_PROVIDER_ID,
              label: 'Codex',
              available: true,
            },
            {
              id: 'c0de0000-0000-5000-8000-000000000003',
              providerId: 'c0de0000-0000-5000-8000-000000000004',
              label: 'Antigravity',
              available: true,
            },
          ],
          antigravityModels: [
            { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
            { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)' },
            { id: 'gemini-3.8-flash-medium', label: 'Gemini 3.8 Flash (Medium)' },
            { id: 'gemini-3.8-flash-low', label: 'Gemini 3.8 Flash (Low)' },
          ],
        }));
      },
      { planning: true },
    );
    await typeInto(brief(), '清晨的渡轮站');
    await press(u3().querySelector('#btn-papi'));
    expect(document.querySelector('[data-od-id="planning-cli-providers"]')).not.toBeNull();
    const readOptions = rig.fake.promptWorkspace.MODEL_OPTIONS;
    expect(readOptions).not.toHaveBeenCalledWith(expect.objectContaining({ discoverCliModels: true }));
    await press(byText(document, '.dialog button', 'Antigravity'));
    expect(readOptions).toHaveBeenLastCalledWith(expect.objectContaining({ discoverCliModels: true }));
    expect(document.querySelector('[data-od-id="planning-antigravity-model-picker"]')).not.toBeNull();
    await dialogButton('完成');
    await press(generate());
    await settle();
    expect(rig.fake.promptWorkspace.GENERATE).toHaveBeenCalledWith(
      expect.objectContaining({
        planningModelProfileId: 'c0de0000-0000-5000-8000-000000000003',
        antigravityModelId: 'gemini-4-neon-medium',
      }),
    );

    await press(u3().querySelector('#btn-papi'));
    const modelSelect = document.querySelector<HTMLSelectElement>('select[aria-label="Antigravity 模型"]');
    expect(modelSelect).not.toBeNull();
    await selectOption(modelSelect, 'Gemini:Gemini 3.8 Flash');
    await dialogButton('完成');
    await press(generate());
    await settle();
    expect(rig.fake.promptWorkspace.GENERATE).toHaveBeenLastCalledWith(
      expect.objectContaining({
        planningModelProfileId: 'c0de0000-0000-5000-8000-000000000003',
        antigravityModelId: 'gemini-3.8-flash-medium',
      }),
    );
    window.localStorage.removeItem('hairuibo.prompt.antigravityModel');
  });
});

describe('creative brief and autosave', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves the draft in the background after the author stops typing', async () => {
    await rig.mount();
    await typeInto(brief(), '清晨的渡轮站');
    expect(rig.fake.promptWorkspace.BUILD_CONTEXT).not.toHaveBeenCalled();
    await advance(1400);
    expect(rig.fake.promptWorkspace.BUILD_CONTEXT).toHaveBeenCalledTimes(1);
    expect(rig.fake.promptWorkspace.SAVE).toHaveBeenCalledTimes(1);
    expect(rig.fake.state.input).toEqual({ kind: 'NATURAL_LANGUAGE', text: '清晨的渡轮站' });
    expect(brief()?.value).toBe('清晨的渡轮站');
  });

  it('shows autosave error banner with retry and dismiss controls at the bottom of the output area', async () => {
    await rig.mount();
    rig.fake.promptWorkspace.SAVE.mockRejectedValueOnce(new Error('disk offline'));
    await typeInto(brief(), '需要自动保存的内容');
    await advance(1400);
    const banner = u3().querySelector('[data-od-id="prompt-error-banner"]');
    expect(banner?.textContent).toContain('自动保存没有成功，请稍后重试。');
    expect(u3().querySelector('[data-od-id="btn-retry-autosave"]')).not.toBeNull();
    await press(u3().querySelector('[data-od-id="btn-dismiss-error"]'));
    expect(u3().querySelector('[data-od-id="prompt-error-banner"]')).toBeNull();
  });

  it('typing @ offers the reference images, characters and scenes, and choosing one selects it', async () => {
    await rig.mount((fake) => {
      fake.characters.push({ id: 'c-1', label: '林见月', states: [] });
      fake.scenes.push({ id: 'sc-1', label: '渡轮站' });
    });
    await typeAt('走向@');
    expect(mentionLabels()).toEqual(['角色 · 林见月', '场景 · 渡轮站']);
    expect(mentionPicker()?.querySelector('[data-od-id="mention-library-search"]')?.textContent).toBe(
      '资料库 · 搜索并引用条目…',
    );
    await pickMention('林见月');
    expect(brief()?.value).toBe('走向@林见月 ');
    await typeAt('走向@林见月 到@');
    await pickMention('渡轮站');
    expect(brief()?.value).toBe('走向@林见月 到@渡轮站 ');
    await advance(1400);
    expect(rig.fake.state.selection).toMatchObject({
      characters: [{ characterId: 'c-1' }],
      sceneId: 'sc-1',
    });
  });

  it('typing @ also offers the user’s own expressions, actions, dialogue cases and idioms, and fills their selections', async () => {
    const id = (n: number): string => `00000000-0000-4000-8000-00000000000${n}`;
    await rig.mount((fake) => {
      fake.own.expressions.push({ id: id(1), label: '克制的笑' });
      fake.own.actionSequences.push({ id: id(2), label: '转身离开' });
      fake.own.dialogueCases.push({ id: id(3), label: '雨夜告别' });
      fake.own.idioms.push({ id: id(4), label: '躺平' });
    });
    await typeAt('她@');
    expect(mentionLabels()).toEqual([
      '表情 · 克制的笑',
      '动作 · 转身离开',
      '对话 · 雨夜告别',
      '俗语 · 躺平',
    ]);
    await pickMention('克制的笑');
    await typeAt('她@克制的笑 然后@');
    await pickMention('转身离开');
    await typeAt('她@克制的笑 然后@转身离开 说@');
    await pickMention('雨夜告别');
    await typeAt('她@克制的笑 然后@转身离开 说@雨夜告别 像@');
    await pickMention('躺平');
    await advance(1400);
    expect(rig.fake.state.selection).toMatchObject({
      expressionIds: [id(1)],
      actionSequenceIds: [id(2)],
      dialogueCaseIds: [id(3)],
      idiomEntryIds: [id(4)],
    });
  });

  it('categorizes many @ characters, caps 全部 preview, and filters with search', async () => {
    await rig.mount((fake) => {
      for (let i = 1; i <= 15; i += 1) {
        fake.characters.push({ id: `c-${i}`, label: `角色${i}`, states: [] });
      }
      fake.scenes.push({ id: 'sc-1', label: '港口夜雨' });
    });
    await typeAt('@');
    const picker = mentionPicker();
    expect(picker).not.toBeNull();
    // 全部 caps 角色 preview at 8 so 场景 stays visible immediately.
    expect(
      picker?.querySelectorAll('[data-mention-group="角色"][data-od-id="mention-item"]'),
    ).toHaveLength(8);
    expect(
      picker?.querySelectorAll('[data-mention-group="场景"][data-od-id="mention-item"]'),
    ).toHaveLength(1);

    // Expanding 角色 reveals all 15 characters cleanly.
    await press(picker?.querySelector('[data-od-id="mention-expand-角色"]'));
    expect(
      picker?.querySelectorAll('[data-mention-group="角色"][data-od-id="mention-item"]'),
    ).toHaveLength(15);

    // Searching filters directly and inserts the picked character.
    await typeInto(picker?.querySelector('[data-od-id="mention-search"]'), '角色14');
    expect(mentionLabels()).toEqual(['角色 · 角色14']);
    await pickMention('角色14');
    expect(brief()?.value).toBe('@角色14 ');
  });

  it('shows the 数据库命中 of the brief: the reference library entries the generation will use', async () => {
    await rig.mount((fake) => {
      fake.seedLibrary({
        table: 'actions',
        id: 308,
        library: 'ACTION',
        title: '白鹤亮翅',
        matched: '白鹤亮翅',
      });
    });
    await typeInto(brief(), '雨夜码头，打一式白鹤亮翅');
    await advance(500);
    const hits = u3().querySelector('[data-od-id="brief-library-hits"]');
    expect(hits?.querySelector('.dbhits-h')?.textContent).toBe('数据库命中1 条');
    // a block of its own, the sibling to the right of the 调用日志 block; neither holds the other, and the
    // 创作需求 panel holds only the brief
    const log = u3().querySelector('[data-od-id="call-log"]');
    expect(hits?.parentElement?.getAttribute('data-od-id')).toBe('log-row');
    expect(hits?.previousElementSibling).toBe(log);
    expect(log?.querySelector('[data-od-id="brief-library-hits"]')).toBeNull();
    expect(log?.querySelector('.calllog-h')?.textContent).not.toContain('数据库命中');
    expect(hits?.querySelector('.dbhits-body [data-od-id="brief-hit-actions-308"]')).not.toBeNull();
    expect(
      u3().querySelector('[data-od-id="creative-brief"] [data-od-id="brief-library-hits"]'),
    ).toBeNull();
    expect(hits?.querySelector('[data-od-id="brief-hit-actions-308"]')?.textContent).toContain(
      '白鹤亮翅',
    );
    expect(hits?.textContent).toContain('动作库');
    expect(rig.fake.api.referenceLibrary.BRIEF_HITS).toHaveBeenLastCalledWith({
      brief: '雨夜码头，打一式白鹤亮翅',
      creativeProfile: 'MOVIE',
    });
  });

  it('@ → 资料库 searches the reference library and references the chosen entry in the brief and the selection', async () => {
    await rig.mount((fake) => {
      fake.seedLibrary({
        table: 'visual_styles',
        id: 1,
        library: 'LIGHTING',
        title: '黑色电影',
        matched: '（只能通过 @ 引用）',
      });
    });
    await typeAt('风格：@');
    await press(document.querySelector('[data-od-id="mention-library-search"]'));
    await typeInto(document.querySelector('#library-reference-query'), '黑色');
    await advance(300);
    await press(document.querySelector('[data-od-id="library-reference-visual_styles-1"]'));
    expect(brief()?.value).toBe('风格：@黑色电影 ');
    await advance(1400);
    expect(rig.fake.state.selection).toMatchObject({
      libraryRefs: [{ table: 'visual_styles', id: 1 }],
    });
    await advance(500);
    expect(u3().querySelector('[data-od-id="brief-hit-visual_styles-1"]')?.textContent).toContain(
      '黑色电影',
    );
  });
});

describe('参考素材', () => {
  const withAssets = (fake: PromptFake): void => {
    fake.seedAsset('a-1', '渡轮站.png', 'image/png');
    fake.seedAsset('a-2', '航拍.png', 'image/png');
    fake.seedAsset('v-1', '雾港.mp4', 'video/mp4');
  };

  it('t2v directly shows inline image/video add tiles, auto-switches on add and returns to t2v when cleared; i2v disables video', async () => {
    await rig.mount(withAssets);
    expect(u3().querySelector('[data-od-id="grok-mode-bar"]')).toBeNull();
    expect(u3().querySelectorAll('.rgroup[data-k="image"] [data-add="image"]')).toHaveLength(1);
    expect(u3().querySelectorAll('.rgroup[data-k="video"] [data-add="video"]')).toHaveLength(1);
    await press(u3().querySelector('[data-add="image"]'));
    await pickProjectAsset('渡轮站.png');
    expect(u3().querySelector<HTMLSelectElement>('[data-od-id="generation-mode"]')?.value).toBe(
      'r2v',
    );
    await press(u3().querySelector('.rtile.filled .rx'));
    expect(u3().querySelector<HTMLSelectElement>('[data-od-id="generation-mode"]')?.value).toBe(
      't2v',
    );

    await selectOption(u3().querySelector('[data-od-id="generation-mode"]'), 'i2v');
    expect(u3().querySelectorAll('.rgroup[data-k="image"] [data-add="image"]')).toHaveLength(1);
    expect(u3().querySelector('.rgroup[data-k="image"] .cnt')?.textContent).toBe('0/9');
    expect(u3().querySelectorAll('.rgroup[data-k="video"] [data-add="video"]')).toHaveLength(0);
    const videoOff = u3().querySelector('[data-od-id="ref-video-off"]');
    expect(videoOff?.getAttribute('title')).toBe('当前模式不支持视频素材');
  });

  it('adds a project asset from the visual picker dialog, shows it with order and name, and supports local import inside the dialog', async () => {
    await rig.mount(withAssets);
    await selectOption(u3().querySelector('[data-od-id="generation-mode"]'), 'r2v');
    await press(u3().querySelector('[data-add="image"]'));
    expect(refPicker()).not.toBeNull();
    expect(refPickerLabels()).toEqual(['渡轮站.png', '航拍.png']);
    expect(document.querySelector('[data-od-id="ref-picker-import-local"]')).not.toBeNull();
    await pickProjectAsset('渡轮站.png');
    const tile = u3().querySelector('.rtile.filled');
    expect(tile?.querySelector('.rnum')?.textContent).toBe('图1');
    expect(tile?.querySelector('.rname')?.textContent).toBe('渡轮站.png');
    expect(u3().querySelector('.rgroup[data-k="image"] .cnt')?.textContent).toBe('1/9');
    await press(u3().querySelector('[data-add="video"]'));
    expect(refPickerLabels()).toContain('雾港.mp4');
    await press(byText(document, '[data-od-id="ref-asset-picker"] .foot button', '取消'));
  });

  it('a role is chosen from the material’s own menu and shown in place of the number', async () => {
    await rig.mount(withAssets);
    await selectOption(u3().querySelector('[data-od-id="generation-mode"]'), 'rv2v');
    await press(u3().querySelector('[data-add="image"]'));
    await pickProjectAsset('渡轮站.png');
    await act(async () => {
      u3()
        .querySelector('.rtile.filled')
        ?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
    await settle();
    expect(menuItems()).toEqual(
      expect.arrayContaining(['角色参考', '场景参考', '其他参考', '取消用途绑定']),
    );
    await menuItem('场景参考');
    expect(u3().querySelector('.rtile.filled .rnum')?.textContent).toBe('场景参考');
  });

  it('switching to a mode that cannot keep the materials asks first, then clears them and fixes @图片N', async () => {
    await rig.mount(withAssets);
    await selectOption(u3().querySelector('[data-od-id="generation-mode"]'), 'r2v');
    for (const name of ['渡轮站.png', '航拍.png']) {
      await press(u3().querySelector('[data-add="image"]'));
      await pickProjectAsset(name);
    }
    await typeInto(brief(), '@图片1 走向 @图片2');
    await selectOption(u3().querySelector('[data-od-id="generation-mode"]'), 'v2v');
    expect(document.querySelector('.dialog')?.textContent).toContain(
      '切换到视频转视频后，当前参考图片将不再适用',
    );
    await dialogButton('取消');
    expect(u3().querySelectorAll('.rtile.filled')).toHaveLength(2);
    expect(u3().querySelector<HTMLSelectElement>('[data-od-id="generation-mode"]')?.value).toBe(
      'r2v',
    );

    await selectOption(u3().querySelector('[data-od-id="generation-mode"]'), 'v2v');
    await dialogButton('清空不兼容素材并切换');
    expect(u3().querySelectorAll('.rtile.filled')).toHaveLength(0);
    expect(brief()?.value).toBe('走向');
    expect(u3().querySelector<HTMLSelectElement>('[data-od-id="generation-mode"]')?.value).toBe(
      'v2v',
    );
  });

  it('uploads a new file through the main-process dialog and adds it', async () => {
    await rig.mount((fake) =>
      fake.queueImport({ id: 'new-1', name: '新素材.png', mimeType: 'image/png' }),
    );
    await selectOption(u3().querySelector('[data-od-id="generation-mode"]'), 'i2v');
    await press(u3().querySelector('[data-add="image"]'));
    await clickImportLocal();
    await settle();
    expect(rig.fake.api.importAsset).toHaveBeenCalledWith({ projectId: 'p-1' });
    expect(u3().querySelector('.rtile.filled .rname')?.textContent).toBe('新素材.png');
  });

  it('an identical file asks what to do before it is added', async () => {
    await rig.mount((fake) =>
      fake.queueImport({ id: 'new-2', name: '重复.png', mimeType: 'image/png' }, true),
    );
    await selectOption(u3().querySelector('[data-od-id="generation-mode"]'), 'i2v');
    await press(u3().querySelector('[data-add="image"]'));
    await clickImportLocal();
    await settle();
    expect(document.querySelector('.dialog')?.textContent).toContain('已有相同的文件');
    await dialogButton('继续');
    await settle();
    expect(rig.fake.api.importAsset).toHaveBeenLastCalledWith({
      projectId: 'p-1',
      stagingId: 'st-1',
      duplicateDecision: 'SKIP',
    });
    expect(u3().querySelector('.rtile.filled .rname')?.textContent).toBe('重复.png');
  });

  it('fl2v hides the add button once 2 frames are filled and r2v re-enables adding more', async () => {
    await rig.mount(withAssets);
    await selectOption(u3().querySelector('[data-od-id="generation-mode"]'), 'fl2v');
    for (const name of ['渡轮站.png', '航拍.png']) {
      await press(u3().querySelector('[data-add="image"]'));
      await pickProjectAsset(name);
    }
    expect(u3().querySelector('.rgroup[data-k="image"] .cnt')?.textContent).toBe('2/2');
    expect(u3().querySelector('[data-add="image"]')).toBeNull();

    await selectOption(u3().querySelector('[data-od-id="generation-mode"]'), 'r2v');
    expect(u3().querySelector('.rgroup[data-k="image"] .cnt')?.textContent).toBe('2/9');
    expect(u3().querySelector('[data-add="image"]')).not.toBeNull();
    expect(u3().querySelector('.rgroup[data-k="video"] .cnt')?.textContent).toBe('0/3');
    expect(u3().querySelector('[data-add="video"]')).not.toBeNull();
  });

  it('starts in t2v without a separate mode bar, adds an image directly, and lets thumbnail ··· choose the reference type', async () => {
    await rig.mount(withAssets);
    await press(u3().querySelector('[data-add="image"]'));
    await pickProjectAsset('渡轮站.png');
    expect(u3().querySelector<HTMLSelectElement>('[data-od-id="generation-mode"]')?.value).toBe(
      'r2v',
    );
    await press(u3().querySelector('[data-od-id="ref-role-trigger"]'));
    const pop = document.querySelector('[data-od-id="grok-role-popover"]');
    expect(pop).not.toBeNull();
    expect(pop?.textContent).toContain('首帧');
    expect(pop?.textContent).toContain('尾帧');
    expect(pop?.textContent).toContain('基础图');
    expect(pop?.textContent).toContain('主体参考');
    expect(pop?.textContent).toContain('综合参考');
    await press(byText(document, '[data-od-id="grok-role-popover"] .grok-role-opt', '首帧'));
    expect(document.querySelector('[data-od-id="grok-role-popover"]')).toBeNull();
    expect(u3().querySelector<HTMLSelectElement>('[data-od-id="generation-mode"]')?.value).toBe(
      'fl2v',
    );
    expect(u3().querySelector('.rtile.filled .rnum')?.textContent).toBe('首帧');
    expect(u3().querySelector('[data-od-id="grok-active-mode"]')?.textContent).toBe('首尾帧');
  });

  it('asks for confirmation when switching via thumbnail ··· with 3 images to fl2v', async () => {
    await rig.mount((fake) => {
      withAssets(fake);
      fake.seedAsset('a-3', '码头.png', 'image/png');
    });
    for (const name of ['渡轮站.png', '航拍.png', '码头.png']) {
      await press(u3().querySelector('[data-add="image"]'));
      await pickProjectAsset(name);
    }
    expect(u3().querySelectorAll('.rtile.filled')).toHaveLength(3);
    await press(u3().querySelector('[data-od-id="ref-role-trigger"]'));
    await press(byText(document, '[data-od-id="grok-role-popover"] .grok-role-opt', '首帧'));
    expect(document.querySelector('.dialog')?.textContent).toContain('清空不兼容素材并切换');
    await dialogButton('清空不兼容素材并切换');
    expect(u3().querySelector<HTMLSelectElement>('[data-od-id="generation-mode"]')?.value).toBe(
      'fl2v',
    );
    expect(u3().querySelectorAll('.rtile.filled')).toHaveLength(2);
    expect(u3().querySelector('.rtile.filled .rnum')?.textContent).toBe('首帧');
  });
});

describe('platforms are independent', () => {
  it('each platform keeps its own brief and materials and the project’s configuration carries the platform', async () => {
    await rig.mount((fake) => fake.seedAsset('a-1', '渡轮站.png', 'image/png'));
    await selectOption(u3().querySelector('[data-od-id="generation-mode"]'), 'i2v');
    await press(u3().querySelector('[data-add="image"]'));
    await pickProjectAsset('渡轮站.png');
    await typeInto(brief(), '电影台的需求');

    await press(u2().querySelector('[data-od-id="platform-drama"]'));
    expect(u3().querySelector('.u3-top h1')?.textContent).toBe('短剧台');
    expect(u3().querySelector('.u3-top .tag')?.textContent).toBe('默认画幅 16:9');
    expect(brief()?.value).toBe('');
    expect(u3().querySelectorAll('.rtile.filled')).toHaveLength(0);
    await typeInto(brief(), '短剧台的需求');

    await press(u2().querySelector('[data-od-id="platform-film"]'));
    expect(brief()?.value).toBe('电影台的需求');
    expect(u3().querySelectorAll('.rtile.filled')).toHaveLength(1);
    await press(u2().querySelector('[data-od-id="platform-drama"]'));
    expect(brief()?.value).toBe('短剧台的需求');
  });
});

describe('生成 and the output area', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function generated(): Promise<void> {
    await rig.mount(undefined, { planning: true });
    await typeInto(brief(), '清晨的渡轮站');
    await press(generate());
    await settle();
  }

  it('generates with the chosen platform, the planning model and the draft, then shows the final prompt', async () => {
    await generated();
    expect(rig.fake.promptWorkspace.GENERATE).toHaveBeenCalledWith(
      expect.objectContaining({
        planningModelProfileId: 'plan-1',
        draft: expect.objectContaining({
          configuration: expect.objectContaining({
            creativeProfile: 'MOVIE',
            targetModel: 'minimax_h3',
          }),
        }),
      }),
    );
    expect(u3().querySelector<HTMLTextAreaElement>('#fin')?.value).toBe(
      '生成的提示词：清晨的渡轮站',
    );
    // the version area of the tab row: the numbered pill, with 清除 and 导出 tucked in the ⋯ more menu
    expect(u3().querySelectorAll('.chip')).toHaveLength(0);
    expect(u3().querySelector('[data-od-id="prompt-versions"]')).toBeNull();
    expect(badge()?.textContent).toBe('1');
    expect(badge()?.className).toContain('ver-badge');
    expect(badge()?.parentElement?.closest('.panel-h')).not.toBeNull();
    const moreBtn = u3().querySelector<HTMLButtonElement>('[data-od-id="btn-output-more"]');
    const moreMenu = u3().querySelector<HTMLElement>('[data-od-id="output-more-menu"]');
    expect(moreBtn).not.toBeNull();
    expect(moreMenu?.hidden).toBe(true);
    await press(moreBtn);
    expect(moreMenu?.hidden).toBe(false);
    expect(moreMenu?.contains(clearButton())).toBe(true);
    expect(moreMenu?.contains(u3().querySelector('[data-od-id="btn-export"]'))).toBe(true);
    expect(clearButton()?.textContent).toBe('清除');
  });

  it('the tab row has no 复制提示词 button; the small square copy control is pinned to the prompt box corner', async () => {
    await generated();
    const header = u3().querySelector('[data-od-id="output-area"] .panel-h');
    expect(header?.textContent).not.toContain('复制提示词');
    expect(header?.querySelector('[data-od-id="btn-copy-prompt"]')).toBeNull();
    // the tab row keeps 手动组装 and 保存
    expect(header?.querySelector('[data-od-id="btn-manual"]')).not.toBeNull();
    expect(header?.querySelector('[data-od-id="btn-save"]')).not.toBeNull();
    // the square sits in the wrapper of the prompt box, beside (not inside) the scrolling textarea
    const square = copyButton();
    expect(square?.className).toBe('copy-square');
    expect(square?.getAttribute('aria-label')).toBe('复制提示词');
    expect(square?.parentElement?.className).toBe('final-wrap');
    expect(square?.parentElement).toBe(box()?.parentElement);
    expect(box()?.contains(square)).toBe(false);
    expect(square?.textContent).toBe('');
  });

  it('the 最终提示词 tab and the prompt box stay; the notice, adopt control and segment strip between them are gone', async () => {
    await generated();
    expect(u3().querySelector('.out-tabs .tab')?.textContent).toBe('最终提示词');
    const box = u3().querySelector('textarea#fin');
    expect(box).not.toBeNull();
    expect(u3().querySelector('[data-od-id="btn-adopt"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="prompt-segments"]')).toBeNull();
    // nothing but the prompt box (with its copy square) follows the tab bar in the pane
    expect(u3().querySelector('#opane')?.firstElementChild).toBe(box?.parentElement);
  });

  it('copy still copies the current prompt', async () => {
    await generated();
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await press(copyButton());
    await settle();
    expect(writeText).toHaveBeenCalledWith('生成的提示词：清晨的渡轮站');
  });

  it('shows every result number in the middle row; choosing an older one and clearing keeps exactly that text as 1', async () => {
    await rig.mount(
      (fake) => {
        fake.seedVersion({ prompt: '第一份', profile: 'MOVIE' });
        fake.seedVersion({ prompt: '第二份', profile: 'MOVIE' });
        fake.seedVersion({ prompt: '第三份', profile: 'MOVIE' });
      },
      { planning: true },
    );
    const buttons = () => [
      ...u3().querySelectorAll<HTMLButtonElement>('[data-od-id="prompt-version-badge"]'),
    ];
    expect(buttons().map((b) => b.textContent)).toEqual(['1', '2', '3']);
    await press(buttons()[0]);
    expect(box()?.value).toBe('第一份');
    await typeInto(box(), '保留框内尚未保存的编辑');
    await press(clearButton());
    await settle();
    expect(box()?.value).toBe('保留框内尚未保存的编辑');
    expect(buttons().map((b) => b.textContent)).toEqual(['1']);
    expect(badge()?.textContent).toBe('1');
  });

  it('清除 keeps only the shown version, deletes the others and renumbers it 1', async () => {
    await rig.mount(
      (fake) => {
        fake.seedVersion({ prompt: '第一版', profile: 'MOVIE' });
        fake.seedVersion({ prompt: '第二版', profile: 'MOVIE' });
        fake.seedVersion({ prompt: '第三版', profile: 'MOVIE' });
      },
      { planning: true },
    );
    // three versions: the circle shows the newest, 3; 清除 is available
    expect(badge()?.textContent).toBe('3');
    expect(box()?.value).toBe('第三版');
    expect(clearButton()?.disabled).toBe(false);
    await press(clearButton());
    await settle();
    expect(rig.fake.promptWorkspace.CLEAR_VERSIONS).toHaveBeenCalledTimes(1);
    const keep = rig.fake.promptWorkspace.CLEAR_VERSIONS.mock.calls[0]?.[0]
      .keepVersionIds as string[];
    expect(keep).toHaveLength(1);
    // the kept version is the one that was shown, now version 1; the other two are gone
    expect(badge()?.textContent).toBe('1');
    expect(box()?.value).toBe('第三版');
    expect(document.body.textContent).toContain('已清除 2 个其他版本，当前版本重新编号为 1');
    // nothing left to clear
    expect(clearButton()?.disabled).toBe(true);
    expect(clearButton()?.title).toBe('没有其他版本可清除。');
    // the next generation continues from it
    await typeInto(brief(), '清晨的渡轮站');
    await press(generate());
    await settle();
    expect(badge()?.textContent).toBe('2');
  });

  it('清除 on a single version only has nothing to do (disabled); in a read-only project it is disabled', async () => {
    await generated();
    expect(badge()?.textContent).toBe('1');
    expect(clearButton()?.disabled).toBe(true);
    await rig.mount(
      (fake) => {
        fake.seedVersion({ prompt: '第一版', profile: 'MOVIE' });
        fake.seedVersion({ prompt: '第二版', profile: 'MOVIE' });
      },
      { planning: true, readOnly: true },
    );
    expect(clearButton()?.disabled).toBe(true);
  });

  it('清除 keeps the other platform’s versions', async () => {
    await rig.mount(
      (fake) => {
        fake.seedVersion({ prompt: '短剧台的版本', profile: 'SHORT_DRAMA' });
        fake.seedVersion({ prompt: '电影台第一版', profile: 'MOVIE' });
        fake.seedVersion({ prompt: '电影台第二版', profile: 'MOVIE' });
      },
      { planning: true },
    );
    expect(badge()?.textContent).toBe('2');
    await press(clearButton());
    await settle();
    expect(badge()?.textContent).toBe('1');
    expect(document.body.textContent).toContain('已清除 1 个其他版本');
    await press(u2().querySelector('[data-od-id="platform-drama"]'));
    expect(box()?.value).toBe('短剧台的版本');
  });

  it('the other platform does not see the result of this one', async () => {
    await generated();
    await press(u2().querySelector('[data-od-id="platform-drama"]'));
    expect(u3().querySelector('#fin')).toBeNull();
    expect(u3().textContent).toContain('填写创作需求后，点击“生成提示词”。');
  });

  it('movie dimensions and emotion curves show saved planning content', async () => {
    await generated();
    await press(byText(u3(), '.out-tabs .tab', '八维公式'));
    expect(u3().querySelectorAll('[data-dimension]')).toHaveLength(8);
    expect(u3().textContent).toContain('叙事目标（计划 1）');
    await selectOption(u3().querySelector('#skill'), 'quick');
    await press(byText(u3(), '.out-tabs .tab', '八维公式'));
    expect(u3().textContent).toContain('叙事目标（计划 1）');
    await press(byText(u3(), '.out-tabs .tab', '情绪弧线'));
    expect(u3().querySelector('svg[aria-label="林见月的情绪弧线"]')).not.toBeNull();
    const arc = u3().querySelector('svg[aria-label="林见月的情绪弧线"]');
    expect(arc?.textContent).toContain('警觉');
    expect(arc?.textContent).toContain('0–3s');
  });

  it('short drama only shows the final prompt even when its skill generates dimensions and emotion curves', async () => {
    await generated();
    await press(byText(u3(), '.out-tabs .tab', '八维公式'));
    await press(u2().querySelector('[data-od-id="platform-drama"]'));
    expect(u3().querySelector('.out-tabs')).toBeNull();
    expect(u3().querySelector('[data-od-id="output-area"] h2')?.textContent).toBe('最终提示词');
    await typeInto(brief(), '短剧开场');
    await press(generate());
    await settle();
    expect(box()).not.toBeNull();
    expect(rig.fake.versions.at(-1)?.sourceDirectorIR?.legacy).toEqual(
      expect.objectContaining({
        globalDirection: expect.objectContaining({
          narrativePriority: expect.objectContaining({ objective: '叙事目标（计划 2）' }),
        }),
        emotionArcs: expect.arrayContaining([expect.objectContaining({ subjectId: 's1' })]),
      }),
    );
    expect(u3().querySelector('.out-tabs')).toBeNull();
    expect(u3().querySelector('[data-dimension]')).toBeNull();
    expect(u3().querySelector('svg.arc')).toBeNull();
    await press(u2().querySelector('[data-od-id="platform-film"]'));
    expect(u3().querySelectorAll('.out-tabs [role="tab"]')).toHaveLength(3);
    expect(u3().querySelector('.out-tabs [aria-selected="true"]')?.textContent).toBe('八维公式');
  });

  it('short drama also hides auxiliary tabs for an older saved result with dimensions', async () => {
    await rig.mount((fake) => {
      fake.seedVersion({
        prompt: '短剧版本',
        profile: 'SHORT_DRAMA',
        sourceDirectorIR: {
          legacy: {
            metadata: { contentFingerprint: 'short-saved' },
            globalDirection: { narrativePriority: { objective: '短剧的冲突' } },
            emotionArcs: [],
          },
        },
      });
    });
    await press(u2().querySelector('[data-od-id="platform-drama"]'));
    expect(u3().querySelector('.out-tabs')).toBeNull();
    expect(u3().querySelector('[data-dimension]')).toBeNull();
    expect(box()?.value).toBe('短剧版本');
  });

  it('dimensions follow the selected result instead of the latest draft or generation', async () => {
    await generated();
    await typeInto(brief(), '下一次规划');
    await press(generate());
    await settle();
    await press(byText(u3(), '.out-tabs .tab', '八维公式'));
    expect(u3().textContent).toContain('叙事目标（计划 2）');
    await press(u3().querySelector('[data-od-id="prompt-version-badge"]'));
    expect(u3().textContent).toContain('叙事目标（计划 1）');
    expect(u3().textContent).not.toContain('叙事目标（计划 2）');
  });

  it('an older imported version without a saved plan does not borrow dimensions from a newer result', async () => {
    await rig.mount((fake) => fake.seedVersion({ prompt: '旧的导入版本', profile: 'MOVIE' }), {
      planning: true,
    });
    await typeInto(brief(), '新的规划');
    await press(generate());
    await settle();
    await press(byText(u3(), '.out-tabs .tab', '八维公式'));
    expect(u3().querySelectorAll('[data-dimension]')).toHaveLength(8);
    await press(u3().querySelector('[data-od-id="prompt-version-badge"]'));
    expect(u3().querySelector('[data-dimension]')).toBeNull();
    expect(u3().textContent).toContain('当前版本没有保存八维规划内容');
  });

  it('restores an old short-drama dimensions tab memory to the final prompt', async () => {
    await rig.mount((fake) => {
      window.localStorage.setItem(
        'hairuibo.prompts.platformMemory.p-1',
        JSON.stringify({
          SHORT_DRAMA: {
            input: { kind: 'NATURAL_LANGUAGE', text: '旧需求' },
            selection: { characters: [], assets: [] },
            controls: {},
            assetSelections: [],
            materialPlacements: [],
            roles: {},
            generationMode: 't2v',
            tab: 'dims',
          },
        }),
      );
      fake.seedVersion({ prompt: '短剧提示词', profile: 'SHORT_DRAMA' });
    });
    await press(u2().querySelector('[data-od-id="platform-drama"]'));
    expect(box()?.value).toBe('短剧提示词');
    expect(u3().querySelector('.out-tabs')).toBeNull();
  });

  it('a hand edit becomes a new protected version; 保存 opens the portfolio position dialog for it', async () => {
    await generated();
    await typeInto(u3().querySelector('#fin'), '我改过的提示词');
    await press(u3().querySelector('[data-od-id="btn-save"]'));
    await settle();
    expect(rig.fake.promptWorkspace.EDIT).toHaveBeenCalledWith(
      expect.objectContaining({ text: '我改过的提示词' }),
    );
    expect(badge()?.textContent).toBe('2');
    expect(badge()?.getAttribute('aria-label')).toBe('提示词版本 V2 · 人工编辑');
    expect(document.querySelector('.dialog')?.textContent).toContain('保存到作品集');
  });

  it('the version circle shows the number and state of the shown version; the stale-source notice is not shown', async () => {
    await rig.mount(
      (fake) => {
        fake.seedVersion({ prompt: '第一版', profile: 'MOVIE' });
        fake.seedVersion({
          prompt: '受到保护的人工提示词',
          profile: 'MOVIE',
          userEdited: true,
          stale: true,
        });
        fake.setNeedsRegeneration(true);
      },
      { planning: true },
    );
    expect(badge()?.textContent).toBe('2');
    expect(badge()?.getAttribute('aria-label')).toBe('提示词版本 V2 · 已过期 · 人工编辑');
    // the needs-regeneration notice no longer sits above the prompt box
    expect(u3().textContent).not.toContain('来源或创作类型已变化，需要重新生成');
    expect(u3().querySelector('[data-od-id="btn-adopt"]')).toBeNull();
    expect(u3().querySelectorAll('.chip')).toHaveLength(0);
    expect(u3().querySelector<HTMLTextAreaElement>('#fin')?.value).toBe('受到保护的人工提示词');
  });

  it('before a result there is no copy square and no version area; export is disabled with the reason', async () => {
    await rig.mount();
    expect(copyButton()).toBeNull();
    expect(u3().querySelector('[data-od-id="prompt-version-area"]')).toBeNull();
    const exp = u3().querySelector<HTMLButtonElement>('[data-od-id="btn-export"]');
    expect(exp?.disabled).toBe(true);
    expect(exp?.title).toContain('尚未开放');
  });
});

describe('设置', () => {
  it('keeps an existing result in its original language until the user starts the next generation', async () => {
    await rig.mount(undefined, { planning: true });
    await typeInto(brief(), '等待消息');
    await press(generate());
    await settle();
    await press(u3().querySelector('#btn-params'));
    await selectOption(document.querySelector('select[aria-label="八维公式输出语言"]'), 'en');
    await dialogButton('完成');
    await press(byText(u3(), '.out-tabs .tab', '八维公式'));
    expect(u3().querySelector('[data-dimension="narrative"] h3')?.textContent).toBe('叙事');
    expect(rig.fake.promptWorkspace.GENERATE).toHaveBeenCalledTimes(1);
    await press(generate());
    await settle();
    await press(byText(u3(), '.out-tabs .tab', '八维公式'));
    expect(u3().querySelector('[data-dimension="narrative"] h3')?.textContent).toBe('Narrative');
    expect(rig.fake.promptWorkspace.GENERATE).toHaveBeenCalledTimes(2);
    await press(u3().querySelector('[data-od-id="prompt-version-badge"]'));
    expect(u3().querySelector('[data-dimension="narrative"] h3')?.textContent).toBe('叙事');
  });
  it('sets independent future output languages and synchronizes them without translating or regenerating the displayed result', async () => {
    await rig.mount((fake) => fake.seedVersion({ prompt: '原有 English 版本', profile: 'MOVIE' }), {
      planning: true,
    });
    await press(u3().querySelector('#btn-params'));
    const settings = () => document.querySelector('.dialog');
    const language = (name: string) =>
      settings()?.querySelector<HTMLSelectElement>(`select[aria-label="${name}输出语言"]`) ?? null;
    expect(language('最终提示词')?.value).toBe('zh');
    expect(language('八维公式')?.value).toBe('zh');
    expect(language('情绪弧线')?.value).toBe('zh');
    await selectOption(language('最终提示词'), 'en');
    expect(language('八维公式')?.value).toBe('zh');
    await selectOption(
      settings()?.querySelector('select[aria-label="统一输出语言"]') ?? null,
      'en',
    );
    await press(byText(document, '.dialog button', '一键同步'));
    expect([
      language('最终提示词')?.value,
      language('八维公式')?.value,
      language('情绪弧线')?.value,
    ]).toEqual(['en', 'en', 'en']);
    await dialogButton('完成');
    expect(box()?.value).toBe('原有 English 版本');
    expect(rig.fake.promptWorkspace.GENERATE).not.toHaveBeenCalled();
    expect(rig.fake.promptWorkspace.COMPILE).not.toHaveBeenCalled();
    expect(rig.fake.promptWorkspace.EDIT).not.toHaveBeenCalled();
    await typeInto(brief(), '下一次生成');
    await press(generate());
    await settle();
    expect(rig.fake.promptWorkspace.GENERATE).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          configuration: expect.objectContaining({
            outputLanguages: { final: 'en', dimensions: 'en', emotion: 'en' },
          }),
        }),
      }),
    );
  });

  it('remembers movie and short-drama output languages independently and shows only one short-drama language control', async () => {
    await rig.mount();
    await press(u3().querySelector('#btn-params'));
    await selectOption(document.querySelector('select[aria-label="最终提示词输出语言"]'), 'en');
    await dialogButton('完成');
    await press(u2().querySelector('[data-od-id="platform-drama"]'));
    await press(u3().querySelector('#btn-params'));
    expect(
      document.querySelector<HTMLSelectElement>('select[aria-label="最终提示词输出语言"]')?.value,
    ).toBe('zh');
    expect(document.querySelector('select[aria-label="八维公式输出语言"]')).toBeNull();
    expect(document.querySelector('select[aria-label="情绪弧线输出语言"]')).toBeNull();
    expect(document.querySelector('select[aria-label="统一输出语言"]')).toBeNull();
    await dialogButton('完成');
    await press(u2().querySelector('[data-od-id="platform-film"]'));
    await press(u3().querySelector('#btn-params'));
    expect(
      document.querySelector<HTMLSelectElement>('select[aria-label="最终提示词输出语言"]')?.value,
    ).toBe('en');
    expect(
      document.querySelector<HTMLSelectElement>('select[aria-label="八维公式输出语言"]')?.value,
    ).toBe('zh');
  });

  it('shows the platform aspect ratio and changes the real token strategy, 智能分段 and work focus', async () => {
    const source = {
      id: 'script-1',
      projectId: 'p-1',
      storyId: 'st-1',
      title: '雾港主剧本',
      status: 'ACTIVE',
      documentType: 'MAIN',
    };
    const listScripts = vi.fn(async () => ({
      records: [source, { ...source, id: 'foreign', storyId: 'st-2', title: '另一部作品' }],
    }));
    const readScript = vi.fn(async () => ({
      document: source,
      blocks: [
        { id: 'body-1', type: 'ACTION', index: 1, text: '林舟推门而入。' },
        { id: 'heading-1', type: 'SCENE_HEADING', index: 0, text: '第1场 渡轮站 日 外' },
      ],
      references: [],
    }));
    await rig.mount((fake) => {
      fake.stories.push({ id: 'st-1', label: '雾港纪事' });
      Object.assign(fake.api, { listScriptDocuments: listScripts, getScriptDocument: readScript });
    });
    expect(u3().querySelector('[data-od-id="prompt-mode-switch"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="prompt-mode-script"]')).toBeNull();
    await press(u3().querySelector('#btn-params'));
    const dialog = document.querySelector('.dialog');
    expect(dialog?.querySelector('[data-od-id="prompt-default-aspect"]')?.textContent).toBe('21:9');
    // 智能分段 is a real control now (it was shown disabled: "not connected")
    expect(dialog?.querySelector<HTMLInputElement>('input[aria-label="智能分段"]')?.disabled).toBe(
      false,
    );
    expect(dialog?.textContent).toContain('固定规则');

    await selectOption(dialog?.querySelector('select[aria-label="Token 策略"]') ?? null, 'economy');
    expect(rig.host.querySelector<HTMLSelectElement>('#model')).not.toBeNull();

    const focus = dialog?.querySelector<HTMLInputElement>('#focus-on');
    await act(async () => focus?.click());
    await settle();
    expect(rig.fake.promptWorkspace.SOURCE_OPTIONS).toHaveBeenLastCalledWith(
      expect.objectContaining({ storyId: 'st-1' }),
    );
    await dialogButton('完成');
    const chip = u3().querySelector('.u3-top [data-od-id="focus-indicator"]');
    expect(chip?.textContent).toContain('雾港纪事');
    expect(chip?.previousElementSibling?.textContent).toBe('电影台');
    expect(u3().querySelector('.ctrl [data-od-id="focus-indicator"]')).toBeNull();
    await typeInto(brief(), '雨夜街头草稿');
    await press(u3().querySelector('[data-od-id="prompt-mode-script"]'));
    await settle();
    expect(document.querySelector('[data-od-id="script-to-prompt-dialog"]')).toBeNull();
    const preview = u3().querySelector<HTMLElement>('[aria-label="剧本预览"]');
    expect(preview?.getAttribute('data-od-id')).toBe('script-rich-preview');
    const previewPanel = u3().querySelector('[data-od-id="script-preview-panel"]');
    expect(previewPanel?.textContent).not.toMatch(/角色·对白|镜头·转场/);
    expect(preview?.textContent).toContain('第1场 渡轮站 日 外');
    expect(preview?.textContent).toContain('林舟推门而入。');
    expect(preview?.querySelector('[data-block-type="SCENE_HEADING"]')).not.toBeNull();
    expect(preview?.querySelector('[data-block-type="ACTION"]')).not.toBeNull();
    expect(listScripts).toHaveBeenCalledWith({ projectId: 'p-1', storyId: 'st-1' });
    expect(readScript).toHaveBeenCalledWith({ projectId: 'p-1', documentId: 'script-1' });
    expect(u3().querySelector('[aria-label="选择剧本"]')).toBeNull();
    expect(u3().querySelector('.script-prompt-source')).toBeNull();
    expect(rig.fake.promptWorkspace.GENERATE).not.toHaveBeenCalled();

    // Switching back to 文字创作 preserves the written brief.
    await press(u3().querySelector('[data-od-id="prompt-mode-text"]'));
    await settle();
    expect(brief()?.value).toBe('雨夜街头草稿');

    await press(u3().querySelector('#btn-params'));
    await act(async () => document.querySelector<HTMLInputElement>('#focus-on')?.click());
    await settle();
    await dialogButton('完成');
    expect(u3().querySelector('[data-od-id="focus-indicator"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="prompt-mode-switch"]')).toBeNull();
  });

  it('generates from the selected scene without requiring a second creative brief, and clears the source on focus exit', async () => {
    const first = '11111111-1111-4111-8111-111111111111';
    const second = '22222222-2222-4222-8222-222222222222';
    const scriptDocument = {
      id: 'script-1',
      projectId: 'p-1',
      storyId: 'st-1',
      title: '雾港剧本',
      status: 'ACTIVE',
      documentType: 'MAIN',
    };
    await rig.mount(
      (fake) => {
        const originalModels = fake.promptWorkspace.MODEL_OPTIONS.getMockImplementation();
        if (!originalModels) throw new Error('Missing model fixture');
        fake.promptWorkspace.MODEL_OPTIONS.mockImplementation(async () => ({
          ...(await originalModels()),
          planning: [
            {
              id: CODEX_PLANNING_MODEL_ID,
              providerId: CODEX_PLANNING_PROVIDER_ID,
              label: 'Codex',
              available: true,
            },
          ],
        }));
        fake.stories.push({ id: 'st-1', label: '雾港纪事' });
        Object.assign(fake.api, {
          listScriptDocuments: vi.fn(async () => ({ records: [scriptDocument] })),
          getScriptDocument: vi.fn(async () => ({
            document: scriptDocument,
            references: [],
            blocks: [
              { id: first, index: 0, type: 'SCENE_HEADING', text: '第1场 天井' },
              { id: 'body-1', index: 1, type: 'ACTION', text: '林岚收起手机。' },
              { id: second, index: 2, type: 'SCENE_HEADING', text: '第2场 渡轮站' },
              { id: 'body-2', index: 3, type: 'DIALOGUE', text: '末班车还没来。' },
            ],
          })),
        });
      },
      { planning: true },
    );
    await press(u3().querySelector('#btn-params'));
    await act(async () => document.querySelector<HTMLInputElement>('#focus-on')?.click());
    await settle();
    await dialogButton('完成');
    await press(u3().querySelector('[data-od-id="prompt-mode-script"]'));
    await settle();
    await selectOption(u3().querySelector('[aria-label="选择场次"]'), second);
    await settle();
    const secondPreview = u3().querySelector<HTMLElement>('[aria-label="剧本预览"]');
    expect(secondPreview?.textContent).toContain('第2场 渡轮站');
    expect(secondPreview?.textContent).toContain('末班车还没来。');
    expect(secondPreview?.querySelector('[data-block-type="DIALOGUE"]')).not.toBeNull();
    expect(generate()?.disabled).toBe(true);
    await press(u3().querySelector('[data-od-id="script-btn-enable-smart-seg"]'));
    await settle();
    expect(generate()?.disabled).toBe(false);
    await press(generate());
    await settle();
    expect(rig.fake.promptWorkspace.GENERATE).toHaveBeenCalledWith(
      expect.objectContaining({
        planningModelProfileId: CODEX_PLANNING_MODEL_ID,
        draft: expect.objectContaining({
          input: { kind: 'SCRIPT', sceneHeadingBlockId: second, direction: '' },
          selection: expect.objectContaining({ storyId: 'st-1', scriptId: 'script-1' }),
        }),
      }),
    );
    await press(u3().querySelector('#btn-params'));
    await act(async () => document.querySelector<HTMLInputElement>('#focus-on')?.click());
    await settle();
    await dialogButton('完成');
    expect(generate()?.disabled).toBe(true);
    expect(u3().querySelector('[data-od-id="prompt-mode-switch"]')).toBeNull();
  });

  it('provides a focus-mode switch for realtime Portfolio import that defaults on when focus mode is enabled', async () => {
    await rig.mount((fake) => {
      fake.stories.push({ id: 'st-1', label: '雾港纪事' });
    }, { planning: true });

    await press(u3().querySelector('#btn-params'));
    const focusSection = document.querySelector('[data-od-id="focus-mode-section"]');
    const autoImport = focusSection?.querySelector<HTMLInputElement>('#focus-auto-import');
    expect(autoImport).not.toBeNull();
    expect(autoImport?.disabled).toBe(true);
    expect(focusSection?.textContent).toContain('生成后实时一键导入作品集');

    // Enabling focus mode enables & checks realtime import by default.
    await act(async () => focusSection?.querySelector<HTMLInputElement>('#focus-on')?.click());
    await settle();
    expect(autoImport?.disabled).toBe(false);
    expect(autoImport?.checked).toBe(true);
    expect(rig.host.ownerDocument.body.textContent).toContain('来多少导入多少');

    // Toggling off sets controls.autoImportPortfolio = false.
    await act(async () => autoImport?.click());
    await settle();
    expect(autoImport?.checked).toBe(false);
    await dialogButton('完成');
    await typeInto(brief(), '雨夜测试');
    await press(generate());
    await settle();
    expect(rig.fake.promptWorkspace.GENERATE).toHaveBeenLastCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          controls: expect.objectContaining({ autoImportPortfolio: false }),
        }),
      }),
    );
  });
});

describe('提示词 result page — result box and collapsible generation details', () => {
  const detailsBox = (): Element | null =>
    u3().querySelector('[data-od-id="output-area"] [data-od-id="generation-details"]');
  const detailsToggle = (): HTMLButtonElement | null =>
    u3().querySelector('[data-od-id="btn-toggle-details"]');
  const logRow = (): HTMLElement | null =>
    u3().querySelector('[data-od-id="output-area"] [data-od-id="log-row"]');
  const logBox = (): Element | null =>
    u3().querySelector('[data-od-id="output-area"] [data-od-id="call-log"]');

  it('starts with 生成详情 collapsed and localized Token 策略, and toggles open cleanly', async () => {
    await rig.mount();
    expect(detailsBox()).not.toBeNull();
    expect(detailsToggle()?.getAttribute('aria-expanded')).toBe('false');
    expect(logRow()?.hidden).toBe(true);
    expect(detailsToggle()?.textContent).toContain('调用日志 · 尚未生成');
    expect(detailsToggle()?.textContent).toContain('数据库命中 0 条');
    expect(detailsToggle()?.textContent).toContain('Token 策略 · 均衡');
    expect(u3().textContent).not.toContain('balanced');
    expect(logBox()).not.toBeNull();
    expect(logBox()?.getAttribute('data-status')).toBe('idle');

    await press(detailsToggle());
    expect(detailsToggle()?.getAttribute('aria-expanded')).toBe('true');
    expect(logRow()?.hidden).toBe(false);
  });

  it('auto-expands 生成详情 during generation, sits below prompt box, and stays across tabs', async () => {
    await rig.mount(undefined, { planning: true });
    expect(detailsToggle()?.getAttribute('aria-expanded')).toBe('false');
    await typeInto(brief(), '清晨的渡轮站');
    await press(generate());
    await settle();
    expect(box()).not.toBeNull();
    // Auto-expanded when generation ran; directly below `.final-wrap`, keeping call-log and hits siblings
    expect(detailsToggle()?.getAttribute('aria-expanded')).toBe('true');
    expect(logRow()?.hidden).toBe(false);
    expect(box()?.parentElement?.nextElementSibling).toBe(detailsBox());
    expect(logBox()?.parentElement?.getAttribute('data-od-id')).toBe('log-row');
    expect(logBox()?.parentElement?.firstElementChild).toBe(logBox());
    await press(byText(u3(), '.out-tabs .tab', '八维公式'));
    expect(detailsBox()).not.toBeNull();
    expect(logBox()).not.toBeNull();
    await press(byText(u3(), '.out-tabs .tab', '最终提示词'));
    expect(box()?.parentElement?.nextElementSibling).toBe(detailsBox());
  });
});

describe('智能分段', () => {
  const smartSwitch = (): HTMLInputElement =>
    document.querySelector<HTMLInputElement>(
      '.dialog input[aria-label="智能分段"]',
    ) as HTMLInputElement;
  const openSettings = async (): Promise<void> => {
    await press(u3().querySelector('#btn-params'));
  };
  const toggle = async (): Promise<void> => {
    await act(async () => smartSwitch().click());
    await settle();
  };

  it('can be turned on and off (it could not before), and the choice goes into the generation request', async () => {
    await rig.mount(undefined, { planning: true });
    await openSettings();
    expect(smartSwitch().disabled).toBe(false);
    expect(smartSwitch().checked).toBe(false);
    await toggle();
    expect(smartSwitch().checked).toBe(true);
    expect(document.querySelector('[data-od-id="smart-segmentation-note"]')?.textContent).toContain(
      'Story Beat',
    );
    await dialogButton('完成');
    await typeInto(brief(), '清晨的渡轮站');
    await press(generate());
    await settle();
    expect(rig.fake.promptWorkspace.GENERATE).toHaveBeenLastCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          controls: expect.objectContaining({ smartSegmentation: true }),
        }),
      }),
    );
    // off again: the key is absent, like every other optional control
    await openSettings();
    expect(smartSwitch().checked).toBe(true);
    await toggle();
    expect(smartSwitch().checked).toBe(false);
    await dialogButton('完成');
    await press(generate());
    await settle();
    const last = rig.fake.promptWorkspace.GENERATE.mock.lastCall?.[0] as unknown as {
      draft: { controls: Record<string, unknown> };
    };
    expect(last.draft.controls).not.toHaveProperty('smartSegmentation');
  });

  it('says what it does for the skill in use: narrative boundaries, or a program-owned layout for 精准', async () => {
    await rig.mount(undefined, { planning: true });
    await openSettings();
    await toggle();
    expect(document.querySelector('[data-od-id="smart-segmentation-note"]')?.textContent).toContain(
      '剧情节拍',
    );
    await dialogButton('完成');
    await selectOption(u3().querySelector('#skill'), 'precision');
    await openSettings();
    expect(document.querySelector('[data-od-id="smart-segmentation-note"]')?.textContent).toContain(
      '精准档位',
    );
  });

  it('is disabled with the project read-only', async () => {
    await rig.mount(undefined, { readOnly: true });
    await openSettings();
    expect(smartSwitch().disabled).toBe(true);
  });

  it('with several planned segments the prompt box shows the COMPLETE prompt: every segment, in order', async () => {
    await rig.mount(undefined, { planning: true });
    await openSettings();
    await toggle();
    await dialogButton('完成');
    await typeInto(brief(), '清晨的渡轮站');
    await press(generate());
    await settle();
    // the segment strip (chips and boundary reason) is gone; the segments are in the prompt itself
    expect(u3().querySelector('[data-od-id="prompt-segments"]')).toBeNull();
    // every shot was compiled (no model call), the first one by the generation itself
    const compiled = rig.fake.promptWorkspace.COMPILE.mock.calls.map((call) => call[0].shotId);
    expect(compiled).toEqual([undefined, 'shot-2', 'shot-3']);
    const prompt = (): string => u3().querySelector<HTMLTextAreaElement>('#fin')?.value ?? '';
    const all = prompt();
    expect(all).toContain('===== 片段 1 / 3 · 0–11 秒 =====');
    expect(all).toContain('===== 片段 2 / 3 · 11–23 秒 =====');
    expect(all).toContain('===== 片段 3 / 3 · 23–36 秒 =====');
    expect(all).toContain('生成的提示词：清晨的渡轮站');
    expect(all).toContain('片段提示词：shot-2（计划 1）');
    expect(all).toContain('片段提示词：shot-3（计划 1）');
    // in order
    expect(all.indexOf('片段 1 / 3')).toBeLessThan(all.indexOf('片段提示词：shot-2（计划 1）'));
    expect(all.indexOf('片段提示词：shot-2（计划 1）')).toBeLessThan(
      all.indexOf('片段提示词：shot-3（计划 1）'),
    );
    // nothing is compiled again by looking around
    expect(rig.fake.promptWorkspace.COMPILE).toHaveBeenCalledTimes(3);
  });

  it('an edit made in the complete prompt goes to the segment it belongs to, and only that one', async () => {
    await rig.mount(undefined, { planning: true });
    await openSettings();
    await toggle();
    await dialogButton('完成');
    await typeInto(brief(), '清晨的渡轮站');
    await press(generate());
    await settle();
    const box = (): HTMLTextAreaElement =>
      u3().querySelector<HTMLTextAreaElement>('#fin') as HTMLTextAreaElement;
    await typeInto(
      box(),
      box().value.replace('片段提示词：shot-2（计划 1）', '片段提示词：shot-2（计划 1）（改过）'),
    );
    await press(u3().querySelector('[data-od-id="btn-save"]'));
    await settle();
    expect(rig.fake.promptWorkspace.EDIT).toHaveBeenCalledTimes(1);
    expect(rig.fake.promptWorkspace.EDIT).toHaveBeenCalledWith(
      expect.objectContaining({ text: '片段提示词：shot-2（计划 1）（改过）' }),
    );
    // the box shows the edited version in its place, the others unchanged
    expect(box().value).toContain('片段提示词：shot-2（计划 1）（改过）');
    expect(box().value).toContain('片段提示词：shot-3（计划 1）');
    expect(document.querySelector('.dialog')?.textContent).toContain('保存到作品集');
    expect(rig.fake.promptWorkspace.GENERATE).toHaveBeenCalledTimes(1);
  });

  it('a second plan reuses the positional shot ids: the box never shows a version of the previous plan, it compiles the new one', async () => {
    await rig.mount(undefined, { planning: true });
    await openSettings();
    await toggle();
    await dialogButton('完成');
    await typeInto(brief(), '清晨的渡轮站');
    await press(generate());
    await settle();
    await press(generate());
    await settle();
    const compiled = rig.fake.promptWorkspace.COMPILE.mock.calls.map((call) => call[0].shotId);
    // plan 1: shot 1 by the generation, 2 and 3 completed; plan 2: the same ids again, all of them for the NEW plan
    expect(compiled).toEqual([undefined, 'shot-2', 'shot-3', undefined, 'shot-2', 'shot-3']);
    const all = u3().querySelector<HTMLTextAreaElement>('#fin')?.value ?? '';
    expect(all).toContain('片段提示词：shot-2（计划 2）');
    expect(all).toContain('片段提示词：shot-3（计划 2）');
    expect(all).not.toContain('计划 1');
    expect(all).not.toContain('还没有编译');
  });

  it('switches complete segmented results and clearing an older edited result does not recompile the newer plan', async () => {
    await rig.mount(undefined, { planning: true });
    await typeInto(brief(), '第一份完整结果');
    await openSettings();
    await toggle();
    await dialogButton('完成');
    await press(generate());
    await settle();
    const first = box()!.value;
    await typeInto(brief(), '第二份完整结果');
    await press(generate());
    await settle();
    expect(box()!.value).toContain('计划 2');
    const buttons = () => [
      ...u3().querySelectorAll<HTMLButtonElement>('[data-od-id="prompt-version-badge"]'),
    ];
    expect(buttons().map((b) => b.textContent)).toEqual(['1', '2']);
    await press(buttons()[0]);
    expect(box()!.value).toBe(first);
    await typeInto(box(), first.replace('计划 1', '保留编辑'));
    const wanted = box()!.value;
    await press(clearButton());
    await settle();
    const compiled = rig.fake.promptWorkspace.COMPILE.mock.calls.length;
    await act(async () => {
      await new Promise((done) => setTimeout(done, 1500));
    });
    await settle();
    expect(box()!.value).toBe(wanted);
    expect(buttons().map((b) => b.textContent)).toEqual(['1']);
    expect(rig.fake.promptWorkspace.COMPILE.mock.calls.length).toBe(compiled);
  });

  it('refuses to save when the segment / shot marker lines were removed, and changes nothing', async () => {
    await rig.mount(undefined, { planning: true });
    await openSettings();
    await toggle();
    await dialogButton('完成');
    await typeInto(brief(), '清晨的渡轮站');
    await press(generate());
    await settle();
    const box = u3().querySelector<HTMLTextAreaElement>('#fin') as HTMLTextAreaElement;
    await typeInto(box, box.value.replace('===== 片段 2 / 3 · 11–23 秒 =====\n', ''));
    await press(u3().querySelector('[data-od-id="btn-save"]'));
    await settle();
    expect(rig.fake.promptWorkspace.EDIT).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('请保留每个“=====片段”和“---镜头”分隔行');
  });

  it('a single planned segment shows no segment strip', async () => {
    await rig.mount(undefined, { planning: true });
    await typeInto(brief(), '清晨的渡轮站');
    await press(generate());
    await settle();
    expect(u3().querySelector('[data-od-id="prompt-segments"]')).toBeNull();
  });

  it('scopes focus-mode stories to the selected creative platform (MOVIE vs SHORT_DRAMA)', async () => {
    await rig.mount(
      (fake) => {
        fake.stories.push(
          { id: 'st-m', label: '长街灯火', category: 'MOVIE' },
          { id: 'st-s', label: '短剧测试', category: 'SHORT_DRAMA' },
        );
      },
      { planning: true },
    );

    await press(u3().querySelector('#btn-params'));
    const dialog = document.querySelector('[data-od-id="prompt-settings"]');
    const focusWork = dialog?.querySelector<HTMLSelectElement>('select[aria-label="绑定作品"]') ?? null;
    const focusPlatform =
      dialog?.querySelector<HTMLSelectElement>('select[aria-label="创作平台"]') ?? null;

    expect(focusPlatform?.value).toBe('MOVIE');
    expect([...(focusWork?.options ?? [])].map((o) => o.text)).toEqual(['未开启', '长街灯火']);

    await act(async () => dialog?.querySelector<HTMLInputElement>('#focus-on')?.click());
    await settle();
    expect(focusWork?.value).toBe('st-m');

    await selectOption(focusPlatform, 'SHORT_DRAMA');
    await settle();
    expect(dialog?.querySelector('[data-od-id="prompt-default-aspect"]')?.textContent).toBe('16:9');
    expect([...(focusWork?.options ?? [])].map((o) => o.text)).toEqual(['未开启', '短剧测试']);

    await act(async () => dialog?.querySelector<HTMLInputElement>('#focus-on')?.click());
    await settle();
    expect(focusWork?.value).toBe('st-s');

    await selectOption(focusPlatform, 'MOVIE');
    await settle();
    expect(focusWork?.value).toBe('st-m');
    await dialogButton('完成');
    expect(u3().querySelector('[data-od-id="focus-indicator"]')?.textContent).toContain('长街灯火');
  });
});
