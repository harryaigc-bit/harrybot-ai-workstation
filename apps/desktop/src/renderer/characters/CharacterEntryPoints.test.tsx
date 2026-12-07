/** @vitest-environment jsdom */
import { beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { byText, press, settle, typeInto } from '../testing/dom-helpers';
import { setupCharacters } from './testing/characters-harness';
import type { CharactersSeed } from './testing/characters-harness';

const rig = setupCharacters();
const seed: CharactersSeed = (fake) => {
  const collection = fake.seedCollection('雾港', 'SHORT_DRAMA');
  const character = fake.seedCharacter(collection.id, '林见月');
  fake.seedCharacter(collection.id, '陆沉舟');
  fake.seedAsset('face', 'face.png');
  fake.references.push({
    referenceId: 'ref-face',
    assetId: 'face',
    role: 'FACE_CLOSEUP',
    targetId: character.defaultStateId,
  });
};
const u2 = (): Element => rig.host.querySelector('.u2') ?? document.body;
const u3 = (): Element => rig.host.querySelector('.u3') ?? document.body;
const dialogButton = (name: string): Promise<void> =>
  press(byText(document, '.dialog .foot button', name));
async function open(): Promise<void> {
  await press(u2().querySelector('[data-od-id="plat-drama"]'));
  await press(byText(u2(), '.nav-row', '雾港'));
  await press(byText(u3(), '.char-wall-card-open', '林见月'));
  await settle(10);
}
  beforeEach(() => {
    window.localStorage.clear();
    URL.createObjectURL = vi.fn(() => 'blob:avatar');
    URL.revokeObjectURL = vi.fn();
  });

it('shows the existing face image in both thumbnails and uploads a separate avatar without replacing face references', async () => {
  await rig.mount(seed);
  await open();
  expect(u3().querySelector('.chead img')?.getAttribute('src')).toBe('blob:avatar');
  await press(u3().querySelector('.character-ip-overview-back'));
  expect(u3().querySelector('.char-wall-card img')).not.toBeNull();
  await press(byText(u3(), '.char-wall-card-open', '林见月'));
  await press(u3().querySelector('[data-od-id="character-avatar"]'));
  rig.fake.pickFile('avatar.png');
  await press(byText(document, '.dialog button', '上传图片'));
  await settle(12);
  expect(rig.fake.references.some((item) => item.role === 'AVATAR')).toBe(true);
  expect(
    rig.fake.references.some((item) => item.role === 'FACE_CLOSEUP' && item.assetId === 'face'),
  ).toBe(true);
  expect(u3().querySelector('.chead img')).not.toBeNull();
});

it('edits and clears a custom role label directly from the header and list', async () => {
  await rig.mount(seed);
  await open();
  await press(u3().querySelector('[data-od-id="character-label"]'));
  await typeInto(document.querySelector('.dialog input'), '反派 · 医生');
  await dialogButton('保存');
  expect(u3().querySelector('[data-od-id="character-label"]')?.textContent).toContain(
    '反派 · 医生',
  );
  await press(u3().querySelector('.character-ip-overview-back'));
  expect(u3().querySelector('.char-wall-badge')?.textContent).toBe('反派 · 医生');
  await act(async () => {
    u3()
      .querySelector('[data-od-id^="char-wall-card-"]')
      ?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  });
  await settle();
  await press(byText(document, '.menu button', '编辑标签'));
  await typeInto(document.querySelector('.dialog input'), '');
  await dialogButton('保存');
  expect(rig.fake.characters[0]?.roleLabel).toBeNull();
});

it('previews a full-body fallback, selects an existing image and restores the default without removing source references', async () => {
  await rig.mount((fake) => {
    seed(fake);
    const reference = fake.references[0];
    if (reference) reference.role = 'FULL_BODY';
  });
  await open();
  await press(u3().querySelector('[data-od-id="character-avatar"]'));
  await settle(10);
  expect(document.querySelector('.character-avatar-current img')).not.toBeNull();
  await press(document.querySelector('[aria-label="选择头像 face.png"]'));
  await dialogButton('应用');
  expect(
    rig.fake.references.some((item) => item.role === 'AVATAR' && item.assetId === 'face'),
  ).toBe(true);
  expect(rig.fake.api.importAsset).not.toHaveBeenCalled();
  await press(u3().querySelector('[data-od-id="character-avatar"]'));
  await settle(10);
  await press(byText(document, '.dialog button', '恢复默认'));
  expect(rig.fake.references.map((item) => item.role)).toEqual(['FULL_BODY']);
});

it('creates a node associated with this character, edits it, and removes only this character from a shared node', async () => {
  await rig.mount(seed);
  await open();
  await press(byText(u3(), '.tab', '角色时间线'));
  await press(u3().querySelector('[data-od-id="timeline-add"]'));
  await typeInto(document.querySelector('#fd-title'), '重返雾港');
  await typeInto(document.querySelector('#fd-time'), '第 2 集');
  await dialogButton('添加');
  expect(rig.fake.api.createTimelineEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      characterId: rig.fake.characters[0]?.id,
      title: '重返雾港',
      storyTimeLabel: '第 2 集',
    }),
  );
  expect(u3().textContent).toContain('重返雾港');
  await press(u3().querySelector('[aria-label="编辑节点 重返雾港"]'));
  await typeInto(document.querySelector('#fd-title'), '开始追查');
  await dialogButton('保存');
  expect(u3().textContent).toContain('开始追查');
  const event = rig.fake.events[0];
  if (!event) throw Error('missing test event');
  event.characterIds.push(rig.fake.characters[1]?.id ?? '');
  await press(u3().querySelector('[aria-label="移除节点 开始追查"]'));
  await dialogButton('移除');
  expect(event.characterIds).toEqual([rig.fake.characters[1]?.id]);
  expect(u3().textContent).not.toContain('开始追查');
});

it('keeps a failed timeline draft open and permits retry without creating duplicates', async () => {
  await rig.mount(seed);
  await open();
  await press(byText(u3(), '.tab', '角色时间线'));
  await press(u3().querySelector('[data-od-id="timeline-add"]'));
  await typeInto(document.querySelector('#fd-title'), '重返雾港');
  rig.fake.api.createTimelineEvent.mockRejectedValueOnce(new Error('节点保存失败'));
  await dialogButton('添加');
  expect(document.querySelector('.dialog')?.textContent).toContain('节点保存失败');
  expect((document.querySelector('#fd-title') as HTMLInputElement).value).toBe('重返雾港');
  await dialogButton('添加');
  expect(rig.fake.events).toHaveLength(1);
});

it('offers no avatar, label or timeline writes in a read-only project', async () => {
  await rig.mount(seed, { readOnly: true });
  await open();
  expect(
    (u3().querySelector('[data-od-id="character-avatar"]') as HTMLButtonElement)?.disabled,
  ).toBe(true);
  expect(
    (u3().querySelector('[data-od-id="character-label"]') as HTMLButtonElement)?.disabled,
  ).toBe(true);
  await press(byText(u3(), '.tab', '角色时间线'));
  expect((u3().querySelector('[data-od-id="timeline-add"]') as HTMLButtonElement)?.disabled).toBe(
    true,
  );
  expect(rig.fake.api.createTimelineEvent).not.toHaveBeenCalled();
});

it('creates a separate look, selects its own assets, and composes a state-scoped Codex task', async () => {
  await rig.mount(seed);
  await open();
  await press(byText(u3(), '.tab', '角色时间线'));
  await press(byText(u3(), 'button', '新增形象'));
  await typeInto(document.querySelector('[aria-label="形象名称"]'), '雨夜外套');
  await typeInto(document.querySelector('[aria-label="形象上衣"]'), '黑色防水外套');
  await dialogButton('保存形象');
  await settle(12);
  expect(rig.fake.api.createCharacterState).toHaveBeenCalledWith(
    expect.objectContaining({
      name: '雨夜外套',
      profileFields: expect.objectContaining({ topWear: '黑色防水外套' }),
    }),
  );
  const created = [...rig.fake.states.values()].find((s) => s.name === '雨夜外套');
  expect(created).toBeDefined();
  expect(u3().querySelector('.chead .look-switcher')).toBeNull();
  expect(u3().querySelector('.look-card.is-current')?.textContent).toContain('雨夜外套');
  expect(u3().querySelectorAll('.look-card')).toHaveLength(2);
  const listener = vi.fn();
  window.addEventListener('hairuibo:assistant:compose', listener);
  try {
    const card = [...u3().querySelectorAll('.look-card')].find((item) =>
      item.textContent?.includes('雨夜外套'),
    );
    await press(card?.querySelector('summary') ?? null);
    await act(async () => {
      if (card instanceof HTMLDetailsElement) {
        card.open = true;
        card.dispatchEvent(new Event('toggle'));
      }
    });
    await settle(4);
    await press(byText(card ?? u3(), 'button', 'Codex 生成四视图'));
    expect(listener).toHaveBeenCalledOnce();
    const detail = (listener.mock.calls[0]?.[0] as CustomEvent).detail;
    expect(detail.text).toContain(created?.id);
    expect(detail.text).toContain('保留其他形象');
  } finally {
    window.removeEventListener('hairuibo:assistant:compose', listener);
  }
});

it('edits structured ensemble tags (role, identity, group, traits), switches U2 grouping/density, and splits legacy compound tags', async () => {
  await rig.mount(seed);
  await open();

  await press(u3().querySelector('[data-od-id="character-label"]'));
  await press(byText(document, '.dialog .char-tag-chips button', '核心'));
  await typeInto(document.querySelector('#character-tag-identity'), '退伍修表匠');
  await typeInto(document.querySelector('#character-tag-group'), '栖霞里19号');
  await typeInto(document.querySelector('#character-tag-trait-input'), '守护者');
  await press(byText(document, '.dialog .char-trait-adder button', '添加'));
  await dialogButton('保存');
  await settle(10);

  expect(u3().querySelector('[data-od-id="character-label"]')?.textContent).toContain('核心');
  expect(u3().querySelector('.chead-identity')?.textContent).toBe('退伍修表匠');
  expect(u3().querySelector('.chead-group')?.textContent).toBe('栖霞里19号');
  expect(u3().querySelector('.chead-trait')?.textContent).toBe('守护者');
  await press(u3().querySelector('.character-ip-overview-back'));
  expect(u3().querySelector('.char-wall-bio')?.textContent).toBe('退伍修表匠 · 栖霞里19号');

  await press(u3().querySelector('.u2-char-mode-btn[data-group-mode="group"]'));
  expect(u3().querySelector('.u2-char-mode-btn[data-group-mode="group"]')?.getAttribute('aria-pressed')).toBe('true');
  await press(u3().querySelector('.u2-char-mode-btn[data-group-mode="flat"]'));
  expect(u3().querySelector('.u2-char-mode-btn[data-group-mode="flat"]')?.getAttribute('aria-pressed')).toBe('true');

  // One-click split of a legacy compound label on the second character via card context menu
  const secondCard = u3().querySelectorAll('[data-od-id^="char-wall-card-"]')[1];
  await act(async () => {
    secondCard?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  });
  await settle();
  await press(byText(document, '.menu button', '编辑标签'));
  await typeInto(document.querySelector('#character-tag-role'), '核心群像 / 落魄编剧');
  await press(document.querySelector('.char-tag-split-btn'));
  expect((document.querySelector('#character-tag-role') as HTMLInputElement).value).toBe('核心');
  expect((document.querySelector('#character-tag-identity') as HTMLInputElement).value).toBe(
    '落魄编剧',
  );
  await dialogButton('保存');
  await settle(10);
  expect(rig.fake.characters[1]?.roleLabel).toBe('核心');
  expect(rig.fake.characters[1]?.identity).toBe('落魄编剧');
});
