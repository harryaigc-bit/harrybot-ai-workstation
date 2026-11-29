/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { blur, byText, press, selectOption, settle, typeInto } from '../../testing/dom-helpers';
import { setupDesk } from '../testing/desk-harness';
import type { DeskSeed } from '../testing/desk-harness';

const desk = setupDesk('timeline');

const withWork: DeskSeed = (fake) => {
  fake.seedWork('潮汐之下', 'MOVIE');
};
const withLibrary: DeskSeed = (fake) => {
  withWork(fake);
  fake.characters.push({ id: 'c-1', name: '林见月' }, { id: 'c-2', name: '阿岚' });
};
/** Three scenes in one 幕, the first two named like the outline names them. */
const withScenes: DeskSeed = (fake) => {
  withLibrary(fake);
  fake.seedOutline(fake.works[0]?.storyId ?? '', [
    {
      title: '第一幕',
      scenes: [
        { title: '场 1 · 渡轮站 清晨' },
        { title: '场 2 · 档案馆 夜' },
        { title: '场 3 · 旧码头' },
      ],
    },
  ]);
};

const storyIdOf = (): string => desk.fake.works[0]?.storyId ?? '';
const navRow = (pick: string): HTMLElement | null =>
  desk.host.querySelector<HTMLElement>(`.pnav [data-pick="${pick}"]`);
const dialogEl = (): Element | null => document.querySelector('.dialog');
const submit = (label: string): Promise<void> =>
  press(byText(document, '.dialog .foot button', label));
const addEvent = async (title: string): Promise<void> => {
  await press(desk.host.querySelector('[data-od-id="timeline-add-event"]'));
  await typeInto(document.querySelector('#fd-title'), title);
  await submit('添加');
  await settle();
};
const saveAfterTyping = async (): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(700);
  });
  await settle();
};
const rightClick = (element: Element | null | undefined): Promise<void> =>
  act(async () => {
    element?.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 30 }),
    );
  });
/** The "+ 场" button: the last chip of the event row (scene chips come before it). */
const addSceneButton = (): Element | null =>
  [...desk.host.querySelectorAll('.rowed.evr .chips button.chip')].at(-1) ?? null;
const segments = (): (string | null)[] =>
  [...desk.host.querySelectorAll('.lane .sbar')].map((el) => el.textContent);

describe('时间线 · 故事事件', () => {
  it('opens on 故事事件 with an honest empty state and no axis', async () => {
    await desk.mount(withWork);
    expect(desk.host.querySelector('.pnav .u2-title')?.textContent).toBe('时间线');
    expect(navRow('events')?.getAttribute('aria-selected')).toBe('true');
    expect(desk.host.querySelector('.h-page')?.textContent).toBe('故事事件');
    expect(desk.host.querySelector('.pending')?.textContent).toContain('还没有故事事件');
    expect(desk.host.querySelector('.axis')).toBeNull();
    expect(desk.fake.api.listWritingEvents).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: storyIdOf(),
    });
  });

  it('adds an event, draws it on the axis and counts it in the navigation', async () => {
    await desk.mount(withWork);
    await addEvent('渡轮事故');
    expect(desk.fake.api.createWritingEvent).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: storyIdOf(),
      title: '渡轮事故',
      timeLabel: null,
      description: null,
      consequences: null,
    });
    expect(desk.host.querySelectorAll('.rowed.evr')).toHaveLength(1);
    expect(desk.host.querySelector('.axis .ev b')?.textContent).toBe('渡轮事故');
    expect(navRow('events')?.querySelector('.sub')?.textContent).toBe('1');
    expect(desk.host.querySelector('.sect-head .muted')?.textContent).toBe('1 个事件');
  });

  it('autosaves time and name; an emptied name is restored and the axis follows', async () => {
    vi.useFakeTimers();
    await desk.mount(withWork);
    await addEvent('渡轮事故');
    const id = desk.fake.events[0]?.id ?? '';

    await typeInto(desk.field(`ev-${id}-time`), '二十年前');
    await saveAfterTyping();
    expect(desk.fake.events[0]?.timeLabel).toBe('二十年前');
    expect(desk.host.querySelector('.axis .ev .day')?.textContent).toBe('二十年前');

    await typeInto(desk.field(`ev-${id}-title`), '');
    await blur(desk.field(`ev-${id}-title`));
    await saveAfterTyping();
    expect(desk.field(`ev-${id}-title`).value).toBe('渡轮事故');
    expect(desk.fake.events[0]?.title).toBe('渡轮事故');

    await typeInto(desk.field(`ev-${id}-time`), '');
    await saveAfterTyping();
    expect(desk.fake.events[0]?.timeLabel).toBeNull();
  });

  it('creates the full event from one form and edits content and consequences in place', async () => {
    vi.useFakeTimers();
    await desk.mount(withWork);
    await press(desk.host.querySelector('[data-od-id="timeline-add-event"]'));
    await typeInto(document.querySelector('#fd-title'), '渡轮事故');
    await typeInto(document.querySelector('#fd-timeLabel'), '二十年前');
    await typeInto(document.querySelector('#fd-description'), '渡轮在入港时发生碰撞。');
    await typeInto(document.querySelector('#fd-consequences'), '航线停航，居民被迫迁移。');
    await submit('添加');
    await settle();
    const id = desk.fake.events[0]?.id ?? '';
    expect(desk.fake.events[0]).toMatchObject({
      timeLabel: '二十年前',
      description: '渡轮在入港时发生碰撞。',
      consequences: '航线停航，居民被迫迁移。',
    });
    await typeInto(desk.field(`ev-${id}-description`), '入港碰撞的原因尚未查明。');
    await saveAfterTyping();
    expect(desk.fake.events[0]?.description).toBe('入港碰撞的原因尚未查明。');
    await typeInto(desk.field(`ev-${id}-consequences`), '');
    await saveAfterTyping();
    expect(desk.fake.events[0]?.consequences).toBeNull();
  });

  it('draws the axis for up to seven events and leaves only the list beyond that', async () => {
    await desk.mount((fake) => {
      withWork(fake);
      for (let index = 1; index <= 7; index += 1)
        fake.seedEvent(fake.works[0]?.storyId ?? '', `事件 ${index}`);
    });
    expect(desk.host.querySelectorAll('.axis .ev')).toHaveLength(7);
    await addEvent('第八个事件');
    expect(desk.host.querySelectorAll('.rowed.evr')).toHaveLength(8);
    expect(desk.host.querySelector('.axis')).toBeNull();
  });

  it('links scenes from the outline, shows the first one on the axis and unlinks', async () => {
    await desk.mount((fake) => {
      withScenes(fake);
      fake.seedEvent(fake.works[0]?.storyId ?? '', '渡轮事故');
    });
    await press(addSceneButton());
    const offered = [...document.querySelectorAll('.dialog select option')].map(
      (o) => o.textContent,
    );
    expect(offered).toEqual(['场 1 · 渡轮站 清晨', '场 2 · 档案馆 夜', '场 3 · 旧码头']);
    await selectOption(document.querySelector('.dialog select'), desk.fake.scenes[1]?.id ?? '');
    await submit('关联');
    await settle();
    expect(desk.fake.api.addWritingEventLink).toHaveBeenCalledWith({
      projectId: 'p-1',
      eventId: desk.fake.events[0]?.id,
      sceneId: desk.fake.scenes[1]?.id,
    });
    expect(desk.host.querySelector('.rowed.evr .chips')?.textContent).toContain('场 2 · 档案馆 夜');
    expect(desk.host.querySelector('.axis .ev small')?.textContent).toBe('场 2 · 档案馆 夜');

    // The linked scene is not offered again.
    await press(addSceneButton());
    expect(
      [...document.querySelectorAll('.dialog select option')].map((o) => o.textContent),
    ).toEqual(['场 1 · 渡轮站 清晨', '场 3 · 旧码头']);
    await press(byText(document, '.dialog .foot button', '取消'));

    await press(desk.host.querySelector('button[aria-label="移除 场 2 · 档案馆 夜"]'));
    await settle();
    expect(desk.fake.events[0]?.links).toHaveLength(0);
    expect(desk.host.querySelector('.axis .ev small')?.textContent).toBe('');
  });

  it('says so when the outline has no scene to link', async () => {
    await desk.mount((fake) => {
      withWork(fake);
      fake.seedEvent(fake.works[0]?.storyId ?? '', '渡轮事故');
    });
    await press(addSceneButton());
    expect(dialogEl()?.textContent).toContain('大纲里没有可以关联的场');
  });

  it('deletes an event only after confirmation and detaches the state nodes that used it', async () => {
    await desk.mount((fake) => {
      withLibrary(fake);
      const storyId = fake.works[0]?.storyId ?? '';
      const event = fake.seedEvent(storyId, '渡轮事故');
      const arc = fake.seedArc(storyId, 'c-1', '警觉');
      Object.assign(arc, { eventId: event.id, eventTitle: event.title });
      fake.arcs[0] = { ...arc, eventId: event.id, eventTitle: event.title };
    });
    await press(desk.host.querySelector('button[aria-label="删除事件"]'));
    expect(dialogEl()?.textContent).toContain('渡轮事故');
    await press(byText(document, '.dialog .foot button', '取消'));
    expect(desk.fake.events).toHaveLength(1);

    await press(desk.host.querySelector('button[aria-label="删除事件"]'));
    await submit('删除');
    await settle();
    expect(desk.fake.events).toHaveLength(0);
    expect(desk.fake.arcs[0]?.eventId).toBeNull();
    expect(desk.host.querySelector('.pending')?.textContent).toContain('还没有故事事件');
  });
});

describe('时间线 · 角色状态变化', () => {
  it('shows the empty state and the lane count', async () => {
    await desk.mount(withLibrary);
    await press(navRow('states'));
    expect(desk.host.querySelector('.h-page')?.textContent).toBe('角色状态变化');
    expect(desk.host.querySelector('.pending')?.textContent).toContain('还没有角色轨道');
    expect(desk.host.querySelector('.sect-head .muted')?.textContent).toBe('0 个角色');
  });

  it('starts a lane for a library character with the first state, then adds states', async () => {
    await desk.mount(withLibrary);
    await press(navRow('states'));
    await press(desk.host.querySelector('[data-od-id="timeline-add-lane"]'));
    expect(
      [...(document.querySelectorAll('.dialog select')[0]?.querySelectorAll('option') ?? [])].map(
        (o) => o.textContent,
      ),
    ).toEqual(['林见月', '阿岚']);

    // The first state is required.
    await submit('添加');
    expect(dialogEl()?.textContent).toContain('请填写状态');
    expect(desk.fake.api.createWritingArcPoint).not.toHaveBeenCalled();

    await typeInto(document.querySelector('.dialog input'), '警觉');
    await submit('添加');
    await settle();
    expect(desk.fake.api.createWritingArcPoint).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: storyIdOf(),
      characterId: 'c-1',
      label: '警觉',
      dimension: 'OTHER',
      description: null,
      eventId: null,
    });
    expect(desk.host.querySelector('.lane b')?.textContent).toBe('林见月');
    expect(segments()).toEqual(['警觉']);
    expect(navRow('states')?.querySelector('.sub')?.textContent).toBe('1');

    await press(desk.host.querySelector('.lane [data-act="addstate"]'));
    await typeInto(document.querySelector('.dialog input'), '追查');
    await submit('添加');
    await settle();
    expect(segments()).toEqual(['警觉', '追查']);
    expect(desk.fake.arcs.map((arc) => arc.ordinal)).toEqual([0, 1]);

    // A character that already has a lane is not offered again.
    await press(desk.host.querySelector('[data-od-id="timeline-add-lane"]'));
    expect(
      [...(document.querySelectorAll('.dialog select')[0]?.querySelectorAll('option') ?? [])].map(
        (o) => o.textContent,
      ),
    ).toEqual(['阿岚']);
  });

  it('edits a state node with its dimension, description and the event that caused it', async () => {
    await desk.mount((fake) => {
      withLibrary(fake);
      const storyId = fake.works[0]?.storyId ?? '';
      fake.seedEvent(storyId, '渡轮事故');
      fake.seedArc(storyId, 'c-1', '警觉');
    });
    await press(navRow('states'));
    await press(desk.host.querySelector('.lane .sbar'));
    expect(document.querySelector<HTMLInputElement>('.dialog input')?.value).toBe('警觉');
    await typeInto(document.querySelector('.dialog input'), '动摇');
    const selects = document.querySelectorAll('.dialog select');
    await selectOption(selects[0] ?? null, 'BELIEF');
    await selectOption(selects[1] ?? null, desk.fake.events[0]?.id ?? '');
    await typeInto(document.querySelector('.dialog textarea'), '得知身世后');
    await submit('保存');
    await settle();
    expect(desk.fake.api.updateWritingArcPoint).toHaveBeenCalledWith({
      projectId: 'p-1',
      arcId: desk.fake.arcs[0]?.id,
      label: '动摇',
      dimension: 'BELIEF',
      description: '得知身世后',
      eventId: desk.fake.events[0]?.id,
    });
    expect(segments()).toEqual(['动摇']);
    expect(desk.host.querySelector('.lane .sbar')?.getAttribute('title')).toBe('信念 · 渡轮事故');
  });

  it('deletes a state node from its menu after confirmation', async () => {
    await desk.mount((fake) => {
      withLibrary(fake);
      fake.seedArc(fake.works[0]?.storyId ?? '', 'c-1', '警觉');
    });
    await press(navRow('states'));
    await rightClick(desk.host.querySelector('.lane .sbar'));
    await press(byText(document, '.menu button', '删除状态节点'));
    expect(dialogEl()?.textContent).toContain('警觉');
    await submit('删除');
    await settle();
    expect(desk.fake.arcs).toHaveLength(0);
    expect(desk.host.querySelector('.pending')?.textContent).toContain('还没有角色轨道');
  });

  it('keeps the open pane as a device preference and reopens on it', async () => {
    await desk.mount(withLibrary);
    await press(navRow('states'));
    await settle();
    expect(desk.fake.workspace.get(storyIdOf())).toMatchObject({
      tab: 'timeline',
      subView: { timeline: 'states' },
    });
    await desk.mount((fake) => {
      withLibrary(fake);
      fake.workspace.set(fake.works[0]?.storyId ?? '', {
        tab: 'timeline',
        subView: { timeline: 'states' },
      });
    });
    expect(desk.host.querySelector('.h-page')?.textContent).toBe('角色状态变化');
  });

  it('refuses every write in a read-only project', async () => {
    await desk.mount(
      (fake) => {
        withLibrary(fake);
        fake.seedEvent(fake.works[0]?.storyId ?? '', '渡轮事故');
        fake.seedArc(fake.works[0]?.storyId ?? '', 'c-1', '警觉');
      },
      { readOnly: true },
    );
    expect(
      desk.host.querySelector('[data-od-id="timeline-add-event"]')?.hasAttribute('disabled'),
    ).toBe(true);
    expect(desk.host.querySelector('button[aria-label="删除事件"]')?.hasAttribute('disabled')).toBe(
      true,
    );
    await press(navRow('states'));
    expect(
      desk.host.querySelector('[data-od-id="timeline-add-lane"]')?.hasAttribute('disabled'),
    ).toBe(true);
    await press(desk.host.querySelector('.lane .sbar'));
    expect(dialogEl()).toBeNull();
  });

  it('reports a failed read instead of an empty timeline', async () => {
    await desk.mount((fake) => {
      withWork(fake);
      fake.api.listWritingArcPoints.mockRejectedValueOnce(
        new Error(JSON.stringify({ code: 'IPC', message: '时间线读取失败' })),
      );
    });
    expect(desk.host.querySelector('.pstate.bad')?.textContent).toContain('时间线读取失败');
    expect(desk.host.querySelector('.pending')).toBeNull();
  });
});
