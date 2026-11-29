/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { blur, byText, press, selectOption, settle, typeInto } from '../../testing/dom-helpers';
import { setupDesk } from '../testing/desk-harness';
import type { DeskSeed } from '../testing/desk-harness';

const desk = setupDesk('world');

const withWork: DeskSeed = (fake) => {
  fake.seedWork('潮汐之下', 'MOVIE');
};
const withLibrary: DeskSeed = (fake) => {
  withWork(fake);
  fake.characters.push({ id: 'c-1', name: '林见月' }, { id: 'c-2', name: '阿岚' });
};

const navRow = (pick: string): HTMLElement | null =>
  desk.host.querySelector<HTMLElement>(`.pnav [data-pick="${pick}"]`);
const dialogEl = (): Element | null => document.querySelector('.dialog');
const submit = (label: string): Promise<void> =>
  press(byText(document, '.dialog .foot button', label));
const addEntry = async (button: string, name: string): Promise<void> => {
  await press(byText(desk.host, 'button', button));
  await typeInto(document.querySelector('#text-prompt-input'), name);
  await submit('添加');
  await settle();
};
const saveAfterTyping = async (): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(700);
  });
  await settle();
};
const firstId = (): string => desk.fake.world[0]?.id ?? '';

describe('世界观', () => {
  it('opens on 世界规则 with real counts and an honest empty state', async () => {
    await desk.mount(withWork);
    expect(desk.host.querySelector('.pnav .u2-title')?.textContent).toBe('世界观');
    expect(navRow('rules')?.getAttribute('aria-selected')).toBe('true');
    expect(navRow('rules')?.textContent).toContain('世界设定');
    expect(navRow('rules')?.querySelector('.sub')?.textContent).toBe('0');
    expect(desk.host.querySelector('.h-page')?.textContent).toBe('世界设定');
    expect(desk.host.querySelectorAll('[data-world-section]')).toHaveLength(7);
    expect(desk.host.querySelector('.pending')?.textContent).toContain('还没有世界规则');
    expect(desk.fake.api.listWritingWorld).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: desk.fake.works[0]?.storyId,
    });
  });

  it('saves a setting through the real world entry contract and reopens its fields', async () => {
    await desk.mount(withWork);
    await press(desk.host.querySelector('[data-world-section="time-place"]'));
    await typeInto(document.querySelector('#world-era'), '2026年秋，故事覆盖三天');
    await typeInto(document.querySelector('#world-scope'), '一座旧城的街区与河岸');
    await submit('保存');
    await settle();
    const entry = desk.fake.world[0];
    expect(entry?.kind).toBe('SETTING');
    expect(entry?.subtype).toBe('world-bible:time-place');
    expect(entry?.status).toBe('DRAFT');
    expect(JSON.parse(entry?.body ?? '{}').fields.era).toBe('2026年秋，故事覆盖三天');
    await press(desk.host.querySelector('[data-world-section="time-place"]'));
    expect((document.querySelector('#world-era') as HTMLTextAreaElement).value).toBe(
      '2026年秋，故事覆盖三天',
    );
  });

  it('keeps an incomplete canon proposal in the dialog and preserves the draft', async () => {
    await desk.mount(withWork);
    await press(desk.host.querySelector('[data-world-section="time-place"]'));
    await typeInto(document.querySelector('#world-era'), '当代');
    await selectOption(document.querySelector('#world-status'), 'CANONICAL');
    await submit('保存');
    expect(dialogEl()?.textContent).toContain('地域与活动范围');
    expect((document.querySelector('#world-era') as HTMLTextAreaElement).value).toBe('当代');
    expect(desk.fake.api.createWritingWorldEntry).not.toHaveBeenCalled();
  });

  it('adds a rule through the service and shows it in the list and the nav count', async () => {
    await desk.mount(withWork);
    await addEntry('添加规则', '魔法有代价');
    expect(desk.fake.api.createWritingWorldEntry).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: desk.fake.works[0]?.storyId,
      kind: 'RULE',
      title: '魔法有代价',
    });
    expect(desk.host.querySelectorAll('.rowed')).toHaveLength(1);
    expect(desk.field(`rule-${firstId()}-title`).value).toBe('魔法有代价');
    expect(navRow('rules')?.querySelector('.sub')?.textContent).toBe('1');
  });

  it('keeps the dialog open and says why when the name is blank', async () => {
    await desk.mount(withWork);
    await press(byText(desk.host, 'button', '添加规则'));
    await typeInto(document.querySelector('#text-prompt-input'), '   ');
    await submit('添加');
    expect(dialogEl()?.textContent).toContain('请填写内容');
    expect(desk.fake.api.createWritingWorldEntry).not.toHaveBeenCalled();
  });

  it('autosaves the name and content; an emptied name is restored and never written', async () => {
    vi.useFakeTimers();
    await desk.mount(withWork);
    await addEntry('添加规则', '魔法有代价');
    const id = firstId();

    await typeInto(desk.field(`rule-${id}-body`), '每次施法消耗一段记忆');
    await saveAfterTyping();
    expect(desk.fake.world[0]?.body).toBe('每次施法消耗一段记忆');

    await typeInto(desk.field(`rule-${id}-title`), '');
    await blur(desk.field(`rule-${id}-title`));
    await saveAfterTyping();
    expect(desk.field(`rule-${id}-title`).value).toBe('魔法有代价');
    expect(desk.fake.world[0]?.title).toBe('魔法有代价');

    await typeInto(desk.field(`rule-${id}-title`), '魔法必有代价');
    await saveAfterTyping();
    expect(desk.fake.world[0]?.title).toBe('魔法必有代价');
    expect(desk.host.querySelector('#save')?.textContent).toBe('已自动保存');
  });

  it('clears the content with null when the text is emptied', async () => {
    vi.useFakeTimers();
    await desk.mount(withWork);
    await addEntry('添加规则', '魔法有代价');
    const id = firstId();
    await typeInto(desk.field(`rule-${id}-body`), '内容');
    await saveAfterTyping();
    await typeInto(desk.field(`rule-${id}-body`), '');
    await saveAfterTyping();
    expect(desk.fake.world[0]?.body).toBeNull();
  });

  it('asks before deleting and removes the entry only after confirmation', async () => {
    await desk.mount(withWork);
    await addEntry('添加规则', '魔法有代价');
    await press(desk.host.querySelector('button[aria-label="删除规则"]'));
    expect(dialogEl()?.textContent).toContain('魔法有代价');
    await press(byText(document, '.dialog .foot button', '取消'));
    expect(desk.fake.world).toHaveLength(1);

    await press(desk.host.querySelector('button[aria-label="删除规则"]'));
    await submit('删除');
    await settle();
    expect(desk.fake.world).toHaveLength(0);
    expect(desk.host.querySelector('.pending')?.textContent).toContain('还没有世界规则');
  });

  it('adds a faction, edits its 性质 and links member characters from the library', async () => {
    vi.useFakeTimers();
    await desk.mount(withLibrary);
    await press(navRow('factions'));
    expect(desk.host.querySelector('.h-page')?.textContent).toBe('阵营 / 组织');
    expect(desk.host.querySelector('.pending')?.textContent).toContain('还没有阵营 / 组织');

    await addEntry('添加阵营 / 组织', '潮汐会');
    const id = firstId();
    expect(desk.fake.world[0]?.kind).toBe('FACTION');
    expect(desk.host.querySelector('.world-faction-card')).not.toBeNull();
    await press(desk.host.querySelector('.world-faction-toggle'));

    await typeInto(desk.field(`fac-${id}-kind`), '秘密结社');
    await saveAfterTyping();
    expect(desk.fake.world[0]?.subtype).toBe('秘密结社');

    await press(byText(desk.host, '.world-faction-card .chip', '成员'));
    await selectOption(document.querySelector('.dialog select'), 'c-2');
    await submit('添加');
    await settle();
    expect(desk.fake.api.addWritingWorldLink).toHaveBeenCalledWith({
      projectId: 'p-1',
      entryId: id,
      characterId: 'c-2',
    });
    expect(desk.host.querySelector('.world-faction-card .chips')?.textContent).toContain('阿岚');

    // The member already in the faction is not offered again.
    await press(byText(desk.host, '.world-faction-card .chip', '成员'));
    const offered = [...document.querySelectorAll('.dialog select option')].map(
      (option) => option.textContent,
    );
    expect(offered).toEqual(['林见月']);
    await press(byText(document, '.dialog .foot button', '取消'));

    await press(desk.host.querySelector('button[aria-label="移除 阿岚"]'));
    await settle();
    expect(desk.fake.world[0]?.links).toHaveLength(0);
  });

  it('tells the author when the library has no character left to add', async () => {
    await desk.mount(withWork);
    await press(navRow('factions'));
    await addEntry('添加阵营 / 组织', '潮汐会');
    await press(desk.host.querySelector('.world-faction-toggle'));
    await press(byText(desk.host, '.world-faction-card .chip', '成员'));
    expect(dialogEl()?.textContent).toContain('角色库中没有可以添加的角色');
  });

  it('keeps the open pane as a device preference and reopens on it', async () => {
    await desk.mount(withWork);
    await press(navRow('factions'));
    await settle();
    const storyId = desk.fake.works[0]?.storyId ?? '';
    expect(desk.fake.workspace.get(storyId)).toMatchObject({
      tab: 'world',
      subView: { world: 'factions' },
    });

    await desk.mount((fake) => {
      withWork(fake);
      fake.workspace.set(fake.works[0]?.storyId ?? '', {
        tab: 'world',
        subView: { world: 'factions' },
      });
    });
    expect(desk.host.querySelector('.h-page')?.textContent).toBe('阵营 / 组织');
    expect(navRow('factions')?.getAttribute('aria-selected')).toBe('true');
  });

  it('disables every write in a read-only project', async () => {
    await desk.mount(withWork, { readOnly: true });
    expect(byText(desk.host, 'button', '添加规则')?.hasAttribute('disabled')).toBe(true);
  });

  it('reports a failed read instead of showing an empty list', async () => {
    await desk.mount((fake) => {
      withWork(fake);
      fake.api.listWritingWorld.mockRejectedValueOnce(
        new Error(JSON.stringify({ code: 'IPC', message: '世界观读取失败' })),
      );
    });
    expect(desk.host.querySelector('.pstate.bad')?.textContent).toContain('世界观读取失败');
    expect(desk.host.querySelector('.pending')).toBeNull();
  });
});
