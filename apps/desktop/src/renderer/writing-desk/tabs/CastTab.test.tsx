/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { byText, press, selectOption, settle, typeInto } from '../../testing/dom-helpers';
import { setupDesk } from '../testing/desk-harness';
import type { DeskSeed } from '../testing/desk-harness';
import { writeCharacterPrefs } from '../../settings/settings-preferences';

const desk = setupDesk('cast');

const withLibrary: DeskSeed = (fake) => {
  fake.seedWork('潮汐之下', 'MOVIE');
  fake.characters.push(
    { id: 'c-1', name: '林见月', roleLabel: '主角' },
    { id: 'c-2', name: '阿岚', roleLabel: null },
  );
};
const storyIdOf = (): string => desk.fake.works[0]?.storyId ?? '';

const dialogEl = (): Element | null => document.querySelector('.dialog');
const submit = (label: string): Promise<void> =>
  press(byText(document, '.dialog .foot button', label));
const navNames = (): (string | undefined)[] =>
  [...desk.host.querySelectorAll('.pnav .nav-row.char .grow')].map((el) => el.textContent ?? '');
const saveAfterTyping = async (): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(700);
  });
  await settle();
};

describe('人物', () => {
  it('follows the shared character-library order and identifies the selected character in its link', async () => {
    await desk.mount((fake) => {
      withLibrary(fake);
      const storyId = fake.works[0]!.storyId;
      fake.seedCast(storyId, 'c-2');
      fake.seedCast(storyId, 'c-1');
    });
    expect(navNames()).toEqual(['林见月', '阿岚']);
    const link = desk.host.querySelector<HTMLAnchorElement>('[data-od-id="cast-detail"] a');
    expect(link?.getAttribute('href')).toBe(`#characters/work/${storyIdOf()}/character/c-1`);
    await act(async () => { writeCharacterPrefs({ listGroupMode: 'flat' }); });
    expect(navNames()).toEqual(['阿岚', '林见月']);
  });
  it('starts empty with the approved wording and a note that the library owns the people', async () => {
    await desk.mount(withLibrary);
    expect(desk.host.querySelector('.pnav .u2-title')?.textContent).toBe('人物');
    expect(desk.host.querySelector('.pnav .u2-foot')?.textContent).toBe(
      '人物来自角色库，正式角色资产在角色库中管理。',
    );
    expect(desk.host.querySelector('.pnav')?.textContent).toContain('还没有人物');
    expect(desk.host.querySelector('.pending')?.textContent).toContain('还没有人物');
    expect(desk.fake.api.listStoryCast).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: storyIdOf(),
    });
  });

  it('offers only the characters of the work’s own platform (电影台 and 短剧台 are independent)', async () => {
    await desk.mount((fake) => {
      fake.seedWork('潮汐之下', 'MOVIE');
      fake.extraCollections.push({ id: 'col-drama', name: '短剧合集', platform: 'SHORT_DRAMA' });
      fake.characters.push(
        { id: 'c-1', name: '沈昭', roleLabel: null },
        { id: 'c-9', name: '林见月', roleLabel: null, collectionId: 'col-drama' },
      );
    });
    await press(desk.host.querySelector('[data-od-id="add-person"]'));
    const offered = [...document.querySelectorAll('.dialog select option')].map(
      (option) => option.textContent,
    );
    expect(offered).toEqual(['沈昭']);
  });

  it('adds a person by picking a library character and selects them', async () => {
    await desk.mount(withLibrary);
    await press(desk.host.querySelector('[data-od-id="add-person"]'));
    const offered = [...document.querySelectorAll('.dialog select option')].map(
      (option) => option.textContent,
    );
    expect(offered).toEqual(['林见月', '阿岚']);
    await selectOption(document.querySelector('.dialog select'), 'c-2');
    await submit('添加');
    await settle();
    expect(desk.fake.api.addStoryCastMember).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: storyIdOf(),
      characterId: 'c-2',
    });
    expect(navNames()).toEqual(['阿岚']);
    expect(desk.host.querySelector('.h-page')?.textContent).toBe('阿岚');
    expect(desk.host.querySelector('[data-od-id="cast-detail"] .tag')?.textContent).toBe('未设置');

    // A person already in the Work is not offered again.
    await press(desk.host.querySelector('[data-od-id="add-person"]'));
    expect(
      [...document.querySelectorAll('.dialog select option')].map((option) => option.textContent),
    ).toEqual(['林见月']);
  });

  it('says so when the library has nobody left to add', async () => {
    await desk.mount((fake) => {
      fake.seedWork('潮汐之下', 'MOVIE');
    });
    await press(desk.host.querySelector('[data-od-id="add-person"]'));
    expect(dialogEl()?.textContent).toContain('角色库中没有可以添加的角色');
  });

  it('shows name and 身份标签 from the library read-only and autosaves the story-side notes', async () => {
    vi.useFakeTimers();
    await desk.mount((fake) => {
      withLibrary(fake);
      fake.seedCast(fake.works[0]?.storyId ?? '', 'c-1', { positioning: '追查真相的人' });
    });
    const memberId = desk.fake.castRows[0]?.id ?? '';
    const name = desk.host.querySelector<HTMLInputElement>(`#cast-${memberId}-name`);
    const label = desk.host.querySelector<HTMLInputElement>(`#cast-${memberId}-label`);
    expect([name?.value, name?.readOnly]).toEqual(['林见月', true]);
    expect([label?.value, label?.readOnly]).toEqual(['主角', true]);
    expect(desk.field(`cast-${memberId}-positioning`).value).toBe('追查真相的人');

    await typeInto(desk.field(`cast-${memberId}-goal`), '找到失踪的姐姐');
    await saveAfterTyping();
    expect(desk.fake.api.updateStoryCastMember).toHaveBeenCalledWith({
      projectId: 'p-1',
      castId: memberId,
      goal: '找到失踪的姐姐',
    });
    expect(desk.fake.castRows[0]?.goal).toBe('找到失踪的姐姐');

    await typeInto(desk.field(`cast-${memberId}-positioning`), '');
    await saveAfterTyping();
    expect(desk.fake.castRows[0]?.positioning).toBeNull();
    expect(desk.host.querySelector('#save')?.textContent).toBe('已自动保存');
  });

  it('refuses an over-long note and keeps the text instead of writing it', async () => {
    vi.useFakeTimers();
    await desk.mount((fake) => {
      withLibrary(fake);
      fake.seedCast(fake.works[0]?.storyId ?? '', 'c-1');
    });
    const memberId = desk.fake.castRows[0]?.id ?? '';
    await typeInto(desk.field(`cast-${memberId}-goal`), '长'.repeat(2001));
    await saveAfterTyping();
    expect(desk.host.querySelector('.dlg-note')?.textContent).toContain('最多 2000');
    expect(desk.fake.api.updateStoryCastMember).not.toHaveBeenCalled();
  });

  it('lists the scenes that use the person and opens the scene in the 大纲', async () => {
    await desk.mount((fake) => {
      withLibrary(fake);
      const storyId = fake.works[0]?.storyId ?? '';
      fake.seedOutline(storyId, [
        {
          title: '第一幕',
          scenes: [
            { title: '场 1 · 渡轮站 清晨', location: '渡轮站', timeOfDay: '清晨' },
            { title: '场 2 · 档案馆 夜' },
            { title: '场 3 · 旧码头 黎明', location: '旧码头' },
          ],
        },
      ]);
      fake.seedCast(storyId, 'c-1');
      const [first, , third] = fake.scenes;
      fake.sceneRefs.push(
        { id: 'r-1', sceneId: first?.id ?? '', characterId: 'c-1' },
        { id: 'r-2', sceneId: third?.id ?? '', characterId: 'c-1' },
      );
    });
    expect(desk.host.querySelector('.sect-head .muted')?.textContent).toBe('2 场');
    const items = [...desk.host.querySelectorAll('[data-goto-scene]')];
    expect(items.map((item) => item.querySelector('.tag')?.textContent)).toEqual(['1', '3']);
    expect(items[0]?.querySelector('.t')?.textContent).toContain('渡轮站 清晨');
    expect(items[0]?.querySelector('small')?.textContent).toContain('渡轮站 · 清晨');

    const target = desk.fake.scenes[2]?.id ?? '';
    await press(items[1]);
    await settle(6);
    expect(desk.host.querySelector('.tab[data-v="outline"]')?.getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(desk.host.querySelector(`[data-oc="${target}"]`)?.className).toContain('open');
  });

  it('removes a person only after confirmation and leaves the library alone', async () => {
    await desk.mount((fake) => {
      withLibrary(fake);
      fake.seedCast(fake.works[0]?.storyId ?? '', 'c-1');
    });
    const row = desk.host.querySelector('.pnav .nav-row.char');
    await act(async () => {
      row?.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 20,
          clientY: 20,
        }),
      );
    });
    await press(byText(document, '.menu button', '从本作品移除'));
    expect(dialogEl()?.textContent).toContain('林见月');
    await press(byText(document, '.dialog .foot button', '取消'));
    expect(desk.fake.castRows).toHaveLength(1);

    await act(async () => {
      row?.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 20,
          clientY: 20,
        }),
      );
    });
    await press(byText(document, '.menu button', '从本作品移除'));
    await submit('移除');
    await settle();
    expect(desk.fake.castRows).toHaveLength(0);
    expect(desk.fake.characters).toHaveLength(2);
    expect(desk.host.querySelector('.pending')?.textContent).toContain('还没有人物');
  });

  it('disables adding and editing in a read-only project', async () => {
    await desk.mount(
      (fake) => {
        withLibrary(fake);
        fake.seedCast(fake.works[0]?.storyId ?? '', 'c-1');
      },
      { readOnly: true },
    );
    const memberId = desk.fake.castRows[0]?.id ?? '';
    expect(desk.host.querySelector('[data-od-id="add-person"]')?.hasAttribute('disabled')).toBe(
      true,
    );
    expect(desk.field(`cast-${memberId}-goal`).readOnly).toBe(true);
  });

  it('reports a failed read instead of an empty list', async () => {
    await desk.mount((fake) => {
      fake.seedWork('潮汐之下', 'MOVIE');
      fake.api.listStoryCast.mockRejectedValueOnce(
        new Error(JSON.stringify({ code: 'IPC', message: '人物读取失败' })),
      );
    });
    expect(desk.host.querySelector('.pstate.bad')?.textContent).toContain('人物读取失败');
    expect(desk.host.querySelector('.pending')).toBeNull();
  });
});
