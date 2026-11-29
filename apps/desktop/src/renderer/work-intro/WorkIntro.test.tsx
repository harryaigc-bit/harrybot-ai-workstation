/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { FeedbackProvider } from '../shell/FeedbackProvider';
import { emitStructureChanged } from '../shell/structure-events';
import { settle, typeInto } from '../testing/dom-helpers';
import { IntroPane } from '../portfolio/overview/IntroPane';
import { createFakeWritingApi } from '../writing-desk/testing/fake-writing-api';
import { WorkIntroPage } from './WorkIntroPage';
import { fakeAssets } from './testing/fake-poster-assets';
import { WorkCover } from './WorkCover';
import { clearPictureCache } from './use-work-poster';

/**
 * One page, two entrances: the 作品集 and the 写作台 mount the SAME component over the SAME stored data. Both are
 * mounted here at once (as the shell keeps every module mounted) and what one saves must show in the other.
 */
let hosts: HTMLDivElement[] = [];
let roots: Root[] = [];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  clearPictureCache();
  URL.createObjectURL = vi.fn(() => 'blob:poster');
  URL.revokeObjectURL = vi.fn();
});
afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount());
  for (const host of hosts) host.remove();
  hosts = [];
  roots = [];
  vi.unstubAllGlobals();
});

async function mountBoth(): Promise<{
  fake: ReturnType<typeof createFakeWritingApi>;
  storyId: string;
  portfolio: HTMLDivElement;
  writing: HTMLDivElement;
  assets: ReturnType<typeof fakeAssets>;
}> {
  const fake = createFakeWritingApi({ projectId: 'p-1' });
  const work = fake.seedWork('潮汐之下', 'MOVIE', {
    logline: '观测员追寻失踪的父亲',
    synopsis: '她循着线索回到故乡。',
    genre: '悬疑',
  });
  const assets = fakeAssets();
  Object.assign(window, { hairuiboAPI: { ...fake.api, ...assets.api } });
  const make = (): HTMLDivElement => {
    const element = document.createElement('div');
    document.body.appendChild(element);
    hosts.push(element);
    roots.push(createRoot(element));
    return element;
  };
  const portfolio = make();
  const writing = make();
  const saved = { current: 0 };
  await act(async () => {
    roots[0]?.render(
      createElement(
        FeedbackProvider,
        null,
        createElement(IntroPane, {
          projectId: 'p-1',
          storyId: work.storyId,
          onOpenWriting: vi.fn(),
        }),
      ),
    );
    roots[1]?.render(
      createElement(
        FeedbackProvider,
        null,
        createElement(WorkIntroPage, {
          host: 'writing',
          projectId: 'p-1',
          storyId: work.storyId,
          readOnly: false,
          trackSave: (write) => {
            saved.current += 1;
            return write;
          },
          renameWork: async (title) => {
            await window.hairuiboAPI.renameWork({ projectId: 'p-1', storyId: work.storyId, title });
            emitStructureChanged({
              projectId: 'p-1',
              storyId: work.storyId,
              scope: 'work',
              source: 'writing',
            });
          },
        }),
      ),
    );
  });
  await settle(8);
  return { fake, storyId: work.storyId, portfolio, writing, assets };
}

const bind = (host: Element, name: string): HTMLInputElement | HTMLTextAreaElement =>
  host.querySelector(`[data-bind="${name}"]`) as HTMLInputElement | HTMLTextAreaElement;
const blur = (element: Element): Promise<void> =>
  act(async () => {
    element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });

describe('作品简介: one page, two entrances, one stored copy', () => {
  it('both entrances show the same fields with the same content', async () => {
    const { portfolio, writing } = await mountBoth();
    const labels = (host: Element): string[] =>
      [...host.querySelectorAll('.field label')].map((label) => label.textContent ?? '');
    expect(labels(portfolio)).toEqual(labels(writing));
    for (const name of ['story|title', 'genre', 'tone', 'synopsis', 'theme', 'conflict']) {
      expect(bind(portfolio, name).value).toBe(bind(writing, name).value);
    }
    expect(bind(writing, 'story|title').value).toBe('潮汐之下');
    // only the 作品集 offers the jump to the 写作台
    expect(portfolio.querySelector('[data-od-id="open-in-writing"]')).not.toBeNull();
    expect(writing.querySelector('[data-od-id="open-in-writing"]')).toBeNull();
  });

  it('a field saved in the 作品集 shows in the 写作台 (and the other way round), from the one stored story', async () => {
    const { fake, storyId, portfolio, writing } = await mountBoth();
    await typeInto(bind(portfolio, 'tone'), '冷峻');
    await blur(bind(portfolio, 'tone'));
    await settle(8);
    expect(fake.stories.get(storyId)?.tone).toBe('冷峻');
    expect(bind(writing, 'tone').value).toBe('冷峻');

    await typeInto(bind(writing, 'theme'), '救赎');
    await blur(bind(writing, 'theme'));
    await settle(8);
    expect(fake.profiles.get(storyId)?.theme).toBe('救赎');
    expect(bind(portfolio, 'theme').value).toBe('救赎');
  });

  it('a rename in either entrance (or the bound 角色库合集) shows in the other', async () => {
    const { fake, storyId, portfolio, writing } = await mountBoth();
    await typeInto(bind(writing, 'story|title'), '潮汐之下（修订）');
    await blur(bind(writing, 'story|title'));
    await settle(8);
    expect(fake.stories.get(storyId)?.title).toBe('潮汐之下（修订）');
    expect(bind(portfolio, 'story|title').value).toBe('潮汐之下（修订）');

    // renamed from the 角色库 side: announced as a work change, both pages re-read the stored title
    const stored = fake.stories.get(storyId);
    if (stored) stored.title = '潮汐之下 · 定稿';
    await act(async () => {
      emitStructureChanged({ projectId: 'p-1', storyId, scope: 'work', source: 'characters' });
    });
    await settle(8);
    expect(bind(portfolio, 'story|title').value).toBe('潮汐之下 · 定稿');
    expect(bind(writing, 'story|title').value).toBe('潮汐之下 · 定稿');
  });

  it('existing story content carries over: nothing stored is lost and nothing is written just by opening', async () => {
    const { fake, storyId, writing } = await mountBoth();
    // the Logline is not shown, and its stored value is untouched
    expect(writing.querySelector('[data-bind="logline"]')).toBeNull();
    expect(fake.stories.get(storyId)?.logline).toBe('观测员追寻失踪的父亲');
    expect(bind(writing, 'synopsis').value).toBe('她循着线索回到故乡。');
    expect(bind(writing, 'genre').value).toBe('悬疑');
    expect(fake.api.updateStory).not.toHaveBeenCalled();
    expect(fake.api.setStoryProfile).not.toHaveBeenCalled();
    expect(fake.stories.get(storyId)?.synopsis).toBe('她循着线索回到故乡。');
  });

  it('the poster uploaded in one entrance shows in the other', async () => {
    const { portfolio, writing, assets } = await mountBoth();
    assets.choose({ assetId: 'a-1', type: 'IMAGE' });
    await act(async () => {
      portfolio.querySelector<HTMLButtonElement>('[data-od-id="work-poster"]')?.click();
    });
    await settle(8);
    expect(portfolio.querySelector('.poster img')).not.toBeNull();
    expect(writing.querySelector('.poster img')).not.toBeNull();
  });

  it('renders multi-line auto-expanding textareas for long prose fields inside .intro .grid2 and syncs long values across both entrances', async () => {
    const { fake, storyId, portfolio, writing } = await mountBoth();

    for (const key of ['genre', 'audience', 'tone', 'theme', 'conflict', 'synopsis']) {
      const el = writing.querySelector(`[data-bind="${key}"]`);
      expect(el?.tagName).toBe('TEXTAREA');
      expect(el?.classList.contains('is-auto-resize')).toBe(true);
    }

    for (const key of ['tone', 'theme', 'conflict']) {
      const fieldWrapper = writing.querySelector(`.intro .grid2 .field:has([data-bind="${key}"])`);
      expect(fieldWrapper?.classList.contains('span2')).toBe(true);
    }

    expect(writing.querySelector('[data-bind="story|title"]')?.tagName).toBe('INPUT');
    expect(writing.querySelector('[data-bind="minutes"]')?.tagName).toBe('INPUT');

    const longTone = '当代江南老城温情现实主义长句，冷灰青砖与暖红灯笼强烈对比，锅铲表针与大提琴多声部生活交响，情绪在具体互助行动中递进显露。'.repeat(2);
    const longConflict = '外在冲突是百日腾退倒计时与七人迫在眉睫的生存危机；内在冲突是刺猬外壳般的自我防御与渴望被理解、被接纳之间的长期拉扯。'.repeat(2);

    await typeInto(bind(writing, 'tone'), longTone);
    await blur(bind(writing, 'tone'));
    await settle(8);
    expect(fake.stories.get(storyId)?.tone).toBe(longTone);
    expect(bind(portfolio, 'tone').value).toBe(longTone);

    await typeInto(bind(portfolio, 'conflict'), longConflict);
    await blur(bind(portfolio, 'conflict'));
    await settle(8);
    expect(fake.profiles.get(storyId)?.coreConflict).toBe(longConflict);
    expect(bind(writing, 'conflict').value).toBe(longConflict);
  });
});

describe('work covers read their posters one at a time (the main process refuses concurrent reads)', () => {
  it('never reads two pictures at once, and reads a picture shared by several works only once', async () => {
    const assets = fakeAssets();
    for (let index = 0; index < 6; index += 1)
      assets.withPoster(`story-${index}`, index < 4 ? 'shared' : `own-${index}`);
    let running = 0;
    let busiest = 0;
    const read = assets.api.readAssetVersionBytes.getMockImplementation();
    assets.api.readAssetVersionBytes.mockImplementation(async (request) => {
      running += 1;
      busiest = Math.max(busiest, running);
      await new Promise((done) => setTimeout(done, 5));
      running -= 1;
      return read ? read(request) : { bytes: new Uint8Array([1]), mimeType: 'image/png' };
    });
    Object.assign(window, { hairuiboAPI: { ...assets.api } });
    const element = document.createElement('div');
    document.body.appendChild(element);
    hosts.push(element);
    const root = createRoot(element);
    roots.push(root);
    await act(async () => {
      root.render(
        createElement(
          'div',
          null,
          [0, 1, 2, 3, 4, 5].map((index) =>
            createElement(WorkCover, {
              key: index,
              projectId: 'p-1',
              storyId: `story-${index}`,
              title: `作品${index}`,
            }),
          ),
        ),
      );
    });
    await act(async () => {
      await new Promise((done) => setTimeout(done, 300));
    });
    expect(element.querySelectorAll('img')).toHaveLength(6);
    expect(busiest).toBe(1);
    // four works share one Asset: 1 read for it + 2 for the others
    expect(assets.api.readAssetVersionBytes).toHaveBeenCalledTimes(3);
  });
});
