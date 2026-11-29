/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { press, settle } from '../testing/dom-helpers';
import { shellFocus } from '../shell/shell-focus';
import { setupDesk } from './testing/desk-harness';
import type { DeskSeed } from './testing/desk-harness';

const desk = setupDesk('story');
const withWork: DeskSeed = (fake) => {
  fake.seedWork('潮汐之下', 'MOVIE');
};
const storyId = (): string => desk.fake.works[0]?.storyId ?? '';
const focusButton = (): HTMLElement | null => desk.host.querySelector('#focusbtn');

describe('专注模式', () => {
  it('hides U1 and U2 while the 写作台 is visible and remembers it per work on this device', async () => {
    await desk.mount(withWork);
    expect(focusButton()?.getAttribute('aria-pressed')).toBe('false');
    expect(shellFocus.get()).toBe(false);

    await press(focusButton());
    await settle();
    expect(focusButton()?.getAttribute('aria-pressed')).toBe('true');
    expect(focusButton()?.getAttribute('aria-label')).toBe('恢复侧边栏，退出专注模式');
    expect(shellFocus.get()).toBe(true);
    expect(desk.fake.workspace.get(storyId())).toMatchObject({ focusMode: true });

    await press(focusButton());
    await settle();
    expect(shellFocus.get()).toBe(false);
  });

  it('reopens in focus mode and leaves it when the desk goes away', async () => {
    await desk.mount((fake) => {
      withWork(fake);
      fake.workspace.set(fake.works[0]?.storyId ?? '', { tab: 'story', focusMode: true });
    });
    expect(focusButton()?.getAttribute('aria-pressed')).toBe('true');
    expect(shellFocus.get()).toBe(true);
    await desk.mount(withWork);
    expect(shellFocus.get()).toBe(false);
  });
});

describe('滚动位置', () => {
  const scroller = (): HTMLElement => {
    const element = desk.host.querySelector<HTMLElement>('#body');
    if (!element) throw new Error('no body');
    return element;
  };
  const scrollTo = (top: number): Promise<void> =>
    act(async () => {
      scroller().scrollTop = top;
      scroller().dispatchEvent(new Event('scroll'));
    });

  it('saves the scroll position of a tab after the scrolling stops', async () => {
    vi.useFakeTimers();
    await desk.mount(withWork);
    await scrollTo(320);
    expect(desk.fake.api.setWritingWorkspaceState).not.toHaveBeenCalledWith(
      expect.objectContaining({ state: { scroll: { story: 320 } } }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(desk.fake.workspace.get(storyId())).toMatchObject({ scroll: { story: 320 } });
  });

  it('ignores tiny movements', async () => {
    vi.useFakeTimers();
    await desk.mount(withWork);
    await scrollTo(3);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(desk.fake.workspace.get(storyId())).not.toHaveProperty('scroll');
  });

  it('scrolls back to the saved position when the tab opens', async () => {
    await desk.mount((fake) => {
      withWork(fake);
      fake.workspace.set(fake.works[0]?.storyId ?? '', { tab: 'story', scroll: { story: 240 } });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    expect(scroller().scrollTop).toBe(240);
  });
});
