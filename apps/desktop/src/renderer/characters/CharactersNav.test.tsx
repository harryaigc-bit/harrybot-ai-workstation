/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { GENERAL_LIBRARY_PROJECT_ID } from '@hairuibo/ipc-contracts';
import { byText, press, settle, typeInto } from '../testing/dom-helpers';
import { setupCharacters } from './testing/characters-harness';
import { fakeAssets } from '../work-intro/testing/fake-poster-assets';
import { clearPictureCache } from '../work-intro/use-work-poster';
import type { CharactersSeed } from './testing/characters-harness';

const rig = setupCharacters();

const seed: CharactersSeed = (fake) => {
  const film = fake.seedCollection('潮汐之下', 'MOVIE', '潮汐之下');
  fake.seedCollection('预备合集', 'MOVIE');
  const drama = fake.seedCollection('雾港纪事', 'SHORT_DRAMA', '雾港纪事');
  fake.seedCharacter(film.id, '沈昭', '女主');
  fake.seedCharacter(film.id, '顾远', '男主');
  fake.seedCharacter(drama.id, '林见月', '主角');
};

const u2 = (): Element => rig.host.querySelector('.u2') ?? document.body;
const u3 = (): Element => rig.host.querySelector('.u3') ?? document.body;
const rows = (): string[] =>
  [...u2().querySelectorAll('.nav-row')].map((row) => row.textContent ?? '');
const contextMenu = (element: Element | null | undefined): Promise<void> =>
  act(async () => {
    element?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  });
const dialog = (): Element | null => document.querySelector('.dialog');
const submit = (label: string): Promise<void> =>
  press(byText(document, '.dialog .foot button', label));
const fillAndSubmit = async (value: string, label: string): Promise<void> => {
  await typeInto(document.querySelector('.dialog input'), value);
  await submit(label);
  await settle();
};

describe('角色库 U2 navigation', () => {
  it('imports multiple personal IPs as independent skeletons into the current work collection', async () => {
    const transfer = vi.fn(async () => ({
      copies: [{ characterId: 'new-role', name: '作品角色' }],
    }));
    let selected = '';
    let masters: string[] = [];
    await rig.mount((fake) => {
      const work = fake.seedCollection('雾港纪事', 'SHORT_DRAMA', '雾港纪事');
      const general = fake.seedCollection('个人 IP', 'MOVIE');
      const actors = [
        fake.seedCharacter(general.id, '林见月', '主角'),
        fake.seedCharacter(general.id, '陆沉舟', '男二'),
      ];
      selected = work.id;
      masters = actors.map(({ id }) => id);
      Object.assign(fake.api, {
        listCharactersByProject: vi.fn(async ({ projectId }: { projectId: string }) => ({
          characters: projectId === GENERAL_LIBRARY_PROJECT_ID ? actors : [],
          total: projectId === GENERAL_LIBRARY_PROJECT_ID ? 2 : 0,
        })),
        transferCharacterBetweenProjects: transfer,
      });
      window.localStorage.setItem(
        'hairuibo.characters.selection.p-1',
        JSON.stringify({
          platform: 'SHORT_DRAMA',
          collectionId: selected,
          characterId: null,
          section: 'base',
        }),
      );
    });
    await press(u3().querySelector('[data-od-id="char-wall-add"]'));
    await press(document.querySelector('[data-od-id="char-create-mode-import"]'));
    const picker = document.querySelector('[data-od-id="import-ip-to-collection"]')!;
    for (const checkbox of picker.querySelectorAll('input[type="checkbox"]')) await press(checkbox);
    await press(picker.querySelectorAll('input[name="ip-mode"]')[0]);
    await press(document.querySelector('[data-od-id="char-import-submit"]'));
    expect(transfer.mock.calls).toEqual(
      masters.map((id) => [
        {
          projectId: 'p-1',
          direction: 'to_work',
          characterId: id,
          mode: 'skeleton_link',
          targetCollectionIds: [selected],
        },
      ]),
    );
    expect(document.querySelector('[data-od-id="add-character-dialog"]')).toBeNull();
    expect(u3().querySelector('.char-wall-top-title h1')?.textContent).toBe('雾港纪事');
    expect(u2().querySelector('.nav-row[aria-selected="true"]')?.textContent).toContain('雾港纪事');
  });

  it.each(['渡口三部曲：第02部·水门疑云', '水门疑云'])(
    'opens the editable local role in %s without leaving the sequel collection',
    async (sequelTitle) => {
      await rig.mount((fake) => {
        const first = fake.seedCollection(
          '渡口三部曲：第01部·渡口初遇',
          'MOVIE',
          '渡口三部曲：第01部·渡口初遇',
        );
        const second = fake.seedCollection(sequelTitle, 'MOVIE', sequelTitle);
        fake.seedCharacter(first.id, '纪朔', '男主');
        fake.seedCharacter(second.id, '纪朔', '男主');
        fake.seedCharacter(second.id, '无妄', '配角');
        window.localStorage.setItem(
          'hairuibo.characters.selection.p-1',
          JSON.stringify({
            platform: 'MOVIE',
            collectionId: second.id,
            characterId: null,
            section: 'base',
          }),
        );
      });
      expect(u3().textContent).toContain('无妄');
      await press(byText(u3(), '.char-wall-card-open', '纪朔'));
      expect(u3().querySelector('.chead h1')?.textContent).toBe('纪朔');
      expect(
        u3().querySelector('[data-profile-section="base"]')?.getAttribute('aria-label'),
      ).toContain('编辑');
    },
  );

  it('opens the exact work character instead of the remembered collection', async () => {
    await rig.mount(
      (fake) => {
        seed(fake);
        window.localStorage.setItem(
          'hairuibo.characters.selection.p-1',
          JSON.stringify({
            platform: 'SHORT_DRAMA',
            collectionId: fake.works.at(-1)?.collectionId,
            characterId: null,
            section: 'base',
          }),
        );
      },
      {
        subRoute: (fake) =>
          `work/${fake.works[0]!.storyId}/character/${fake.characters.find(({ name }) => name === '顾远')!.id}`,
      },
    );
    expect(u2().querySelector('.nav-row[aria-selected="true"]')?.textContent).toContain('潮汐之下');
    expect(u3().textContent).toContain('顾远');
  });

  it('starts flat with 通用角色库 card + same-row 电影台/短剧台 cards, flat list, and blank onboarding U3', async () => {
    await rig.mount(seed);
    expect(u2().querySelector('.u2-title')?.textContent).toBe('角色库');
    expect(u2().querySelector('.u2-back')).toBeNull();
    const generalBtn = u2().querySelector('[data-od-id="plat-general"]');
    const filmBtn = u2().querySelector('[data-od-id="plat-film"]');
    const dramaBtn = u2().querySelector('[data-od-id="plat-drama"]');
    expect(generalBtn?.textContent).toContain('通用角色库');
    expect(generalBtn?.textContent).toContain('全局');
    expect(filmBtn?.textContent).toContain('电影台');
    expect(filmBtn?.textContent).toContain('2');
    expect(filmBtn?.getAttribute('aria-selected')).toBe('true');
    expect(dramaBtn?.textContent).toContain('短剧台');
    expect(dramaBtn?.textContent).toContain('1');
    expect(dramaBtn?.getAttribute('aria-selected')).toBe('false');
    expect(rows().join('|')).toContain('潮汐之下');
    expect(rows().join('|')).toContain('预备合集');
    expect(rows().join('|')).not.toContain('雾港纪事');
    expect(u2().textContent).not.toContain('创意广告');
    expect(u2().querySelector('.soon')).toBeNull();
    expect(u2().querySelector('.u2-foot')).toBeNull();
    expect(u3().textContent).toContain('选择一个功能');
  });

  it('a 合集 row has the 写作台 row form: a thumbnail square (letter without a poster) and the name only', async () => {
    await rig.mount(seed);
    const bound = u2().querySelector('[data-od-id^="collection-"]') as Element;
    expect(bound.classList.contains('work')).toBe(true);
    expect(bound.querySelector('.cover')?.textContent).toBe('潮');
    expect(bound.querySelector('.grow')?.textContent).toBe('潮汐之下');
    expect(bound.querySelector('.sub')).toBeNull();
    expect(bound.querySelector('svg')).toBeNull();
    expect(bound.textContent).not.toMatch(/电影|短剧/u);
    const spare = byText(u2(), '.nav-row', '预备合集') as Element;
    expect(spare.classList.contains('work')).toBe(true);
    expect(spare.querySelector('.cover')?.textContent).toBe('预');
  });

  it('shows the bound work’s poster in the 合集 row', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:collection-poster');
    URL.revokeObjectURL = vi.fn();
    clearPictureCache();
    const assets = fakeAssets();
    await rig.mount((fake) => {
      seed(fake);
      Object.assign(fake.api, assets.api);
      assets.withPoster(fake.works[0]?.storyId ?? '');
    });
    await settle(8);
    const bound = u2().querySelector('[data-od-id^="collection-"]') as Element;
    expect(bound.querySelector('.cover img')?.getAttribute('src')).toBe('blob:collection-poster');
  });

  it('switches U2 电影台/短剧台 list without altering U3, and keeps U2 flat on selection', async () => {
    await rig.mount(seed);
    await press(u2().querySelector('[data-od-id="plat-drama"]'));
    expect(rows().join('|')).toContain('雾港纪事');
    expect(rows().join('|')).not.toContain('潮汐之下');
    // Switching U2 platform tab never alters U3
    expect(u3().textContent).toContain('选择一个功能');

    await press(byText(u2(), '.nav-row', '雾港纪事'));
    expect(u2().querySelector('.u2-back')).toBeNull();
    expect(u3().querySelector('[data-od-id="character-collection-wall"]')).not.toBeNull();
    expect(u3().querySelector('[data-od-id="char-wall-add"]')?.textContent).toContain('添加角色');
    expect(u3().textContent).toContain('共 1 个角色');

    // Switching back to 电影台 in U2 leaves the active U3 collection intact
    await press(u2().querySelector('[data-od-id="plat-film"]'));
    expect(rows().join('|')).toContain('潮汐之下');
    expect(u3().querySelector('.char-wall-top-title h1')?.textContent).toBe('雾港纪事');

    await press(byText(u3(), '.char-wall-card-open', '林见月'));
    expect(u3().querySelector('.chead h1')?.textContent).toBe('林见月');
    expect(u3().querySelectorAll('.ctabs .tab')).toHaveLength(4);
    await press(u3().querySelector('.character-ip-overview-back'));
    expect(u3().querySelector('[data-od-id="character-collection-wall"]')).not.toBeNull();
  });

  it.each([
    ['a bound work’s collection', '潮汐之下', ['沈昭', '顾远']],
    ['an unbound collection', '预备合集', []],
  ])(
    'lands on the character wall for %s: 添加角色 + cards, no 幕 / 集 management in U2',
    async (_label, name, names) => {
      await rig.mount(seed);
      await press(u2().querySelector('[data-od-id="plat-film"]'));
      await press(byText(u2(), '.nav-row', name));
      expect(u3().querySelector('[data-od-id="char-wall-add"]')?.textContent).toContain('添加角色');
      expect(u2().querySelector('[data-od-id="add-character"]')).toBeNull();
      expect(u3().querySelectorAll('.char-wall-card')).toHaveLength(names.length);
      for (const character of names) expect(u3().textContent).toContain(character);
      expect(u2().querySelector('[data-od-id="add-unit"]')).toBeNull();
      expect(u2().querySelector('[data-od-id^="unit-"]')).toBeNull();
      expect(u2().querySelector('[aria-label*="添加幕"], [aria-label*="添加集"]')).toBeNull();
      expect((u2().textContent ?? '').replaceAll('合集', '')).not.toMatch(/[幕集]/u);
    },
  );

  it('opens a series pack film wall in U3 aligned with portfolio, toggles to relationship graph, and enters a film with a back button', async () => {
    await rig.mount((fake) => {
      const later = fake.seedCollection(
        '四时巡记：第07部·立夏修桥',
        'MOVIE',
        '四时巡记：第07部·立夏修桥',
      );
      const earlier = fake.seedCollection(
        '四时巡记: 第二部·雨水',
        'MOVIE',
        '四时巡记: 第二部·雨水',
      );
      fake.seedCollection('四时巡记：第三部·惊蛰', 'SHORT_DRAMA', '四时巡记：第三部·惊蛰');
      const j = fake.seedCharacter(later.id, '沈昭', '女主');
      const w = fake.seedCharacter(earlier.id, '无妄', '配角');
      Object.assign(fake.api, {
        listCharacterRelations: vi.fn(async () => ({
          records: [
            {
              id: 'rel-1',
              projectId: 'p-1',
              fromCharacterId: j.id,
              fromName: '沈昭',
              toCharacterId: w.id,
              toName: '无妄',
              label: '故人',
              tone: 'POSITIVE',
              note: null,
              createdAt: '',
              updatedAt: '',
            },
          ],
        })),
        listWritingWorld: vi.fn(async () => ({ records: [] })),
      });
    });

    await press(byText(u2(), '[data-od-id="work-package"]', '四时巡记'));
    await settle();
    expect(u2().querySelector('.u2-back')).toBeNull();
    expect(u2().querySelector('[data-od-id="work-package"]')?.getAttribute('aria-selected')).toBe(
      'true',
    );

    // U3 defaults to the aligned film cards wall
    expect(u3().querySelector('[data-od-id="char-pack-wall"]')).not.toBeNull();
    expect([...u3().querySelectorAll('.pf-wall-card strong')].map((el) => el.textContent)).toEqual([
      '第02部·雨水',
      '第07部·立夏修桥',
    ]);

    // Can toggle to relationship graph view and back to film cards
    await press(u3().querySelector('[data-od-id="char-pack-view-graph"]'));
    await settle();
    expect(u3().querySelector('[data-od-id="char-pack-graph"]')).not.toBeNull();
    expect(u3().querySelector('[data-od-id="rg-galaxy-space"]')).not.toBeNull();
    await press(u3().querySelector('[data-od-id="char-pack-view-cards"]'));
    expect(u3().querySelector('[data-od-id="char-pack-wall"]')).not.toBeNull();

    // Clicking a film card opens that film's character collection wall with a back-to-pack button
    await press(byText(u3(), '.pf-wall-card-open', '第07部·立夏修桥'));
    expect(u3().querySelector('[data-od-id="character-collection-wall"]')).not.toBeNull();
    expect(u3().textContent).toContain('沈昭');
    const backToPack = u3().querySelector('[data-od-id="char-wall-back-pack"]');
    expect(backToPack?.textContent).toContain('四时巡记');
    await press(backToPack);
    expect(u3().querySelector('[data-od-id="char-pack-wall"]')).not.toBeNull();
  });

  it('renders U3 collection cards on opening a bound or unbound collection', async () => {
    await rig.mount(seed);
    await press(byText(u2(), '.nav-row', '潮汐之下'));
    expect(u3().querySelector('[data-od-id="character-collection-wall"]')).not.toBeNull();
    expect(u3().querySelectorAll('.char-wall-card')).toHaveLength(2);
    await press(byText(u2(), '.nav-row', '预备合集'));
    expect(u3().querySelector('[data-od-id="character-collection-wall"]')).not.toBeNull();
    expect(u3().textContent).toContain('合集内还没有角色');
  });

  it('remembers the last position per project and shows the blank workspace for a brand new project', async () => {
    await rig.mount(seed);
    await press(u2().querySelector('[data-od-id="plat-drama"]'));
    await press(byText(u2(), '.nav-row', '雾港纪事'));
    await press(byText(u3(), '.char-wall-card-open', '林见月'));
    await press(byText(u3(), '.tab', '角色资产'));
    await rig.unmount();

    await rig.mount(seed);
    expect(u2().querySelector('[data-od-id="plat-drama"]')?.getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(u2().querySelector('.nav-row[aria-selected="true"]')?.textContent).toContain('雾港纪事');
    expect(u3().querySelector('.chead h1')?.textContent).toBe('林见月');
    expect(u3().querySelector('.tab[aria-selected="true"]')?.textContent).toBe('角色资产');

    await rig.switchProject('p-2', 's-2');
    expect(u2().querySelector('.u2-title')?.textContent).toBe('角色库');
    expect(u3().textContent).toContain('选择一个功能');
  });

  it('falls back to the nearest valid level when the remembered character/collection no longer exists', async () => {
    window.localStorage.setItem(
      'hairuibo.characters.selection.p-1',
      JSON.stringify({
        u2Platform: 'MOVIE',
        view: 'collection',
        platform: 'MOVIE',
        collectionId: 'gone',
        characterId: 'gone',
        section: 'tl',
      }),
    );
    await rig.mount(seed);
    expect(u2().querySelector('[data-od-id="plat-film"]')?.getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(u3().textContent).toContain('选择一个功能');
  });
});

describe('角色库 collections & CreateWorkDialog + button', () => {
  it('adds a work via the + button with CreateWorkDialog under the chosen platform', async () => {
    await rig.mount(seed);
    await press(u2().querySelector('[data-od-id="plat-drama"]'));
    await press(u2().querySelector('[data-od-id="add-collection"]'));
    await settle();
    await typeInto(document.querySelector('#work-create-title'), '备用角色');
    await press(document.querySelector('[data-od-id="manual-create-submit"]'));
    await settle();
    expect(rig.fake.api.createWork).toHaveBeenCalledWith({
      projectId: 'p-1',
      title: '备用角色',
      category: 'SHORT_DRAMA',
    });
    expect(rig.fake.api.createCharacterCollection).not.toHaveBeenCalled();
    expect(rows().join('|')).toContain('备用角色');
    await press(u2().querySelector('[data-od-id="plat-film"]'));
    expect(rows().join('|')).not.toContain('备用角色');
  });

  it('renames a bound collection and tells the author the work follows', async () => {
    await rig.mount(seed);
    await press(u2().querySelector('[data-od-id="plat-film"]'));
    await contextMenu(rig.host.querySelector('.nav-row[data-od-id^="collection-"]'));
    await settle();
    await press(byText(document, '.menu button', '重命名'));
    expect(dialog()?.textContent).toContain('重命名作品');
    await fillAndSubmit('潮汐之下 终版', '保存');
    expect(rig.fake.api.renameWork).toHaveBeenCalledWith(
      expect.objectContaining({ title: '潮汐之下 终版' }),
    );
    expect(rig.fake.works[0]?.title).toBe('潮汐之下 终版');
    expect(document.body.textContent).toContain('已重命名作品');
  });

  it('a work whose collection has characters is deletable: the warning lists them, 取消 keeps everything, 确认删除 removes them with the work', async () => {
    await rig.mount(seed);
    await press(u2().querySelector('[data-od-id="plat-film"]'));
    await contextMenu(rig.host.querySelector('.nav-row[data-od-id^="collection-"]'));
    await settle();
    await press(byText(document, '.menu button', '删除作品…'));
    await settle();
    expect(dialog()?.textContent).toContain('确认删除作品「潮汐之下」？');
    expect(dialog()?.textContent).toContain('2 个角色');
    expect(dialog()?.textContent).toContain('无法恢复');
    expect(dialog()?.textContent).not.toContain('知道了');
    await submit('取消');
    expect(rig.fake.api.deleteWork).not.toHaveBeenCalled();
    expect(rig.fake.characters).toHaveLength(3);
    await contextMenu(rig.host.querySelector('.nav-row[data-od-id^="collection-"]'));
    await settle();
    await press(byText(document, '.menu button', '删除作品…'));
    await settle();
    await submit('确认删除');
    await settle();
    expect(rig.fake.api.deleteWork).toHaveBeenCalledWith(
      expect.objectContaining({ acknowledgeImpact: true }),
    );
    expect(rig.fake.characters.map((item) => item.name)).toEqual(['林见月']);
    expect(rows().join('|')).not.toContain('潮汐之下');
  });

  it('deletes a collection that holds characters after the warning, and the characters go with it', async () => {
    await rig.mount((fake) => {
      const spareCollection = fake.seedCollection('预备合集', 'MOVIE');
      fake.seedCharacter(spareCollection.id, '临时角色', '配角');
    });
    const spare = byText(u2(), '.nav-row', '预备合集') as Element;
    expect(rig.fake.characters).toHaveLength(1);
    await contextMenu(spare);
    await settle();
    await press(byText(document, '.menu button', '删除合集'));
    expect(dialog()?.textContent).toContain('确认删除合集「预备合集」？');
    expect(dialog()?.textContent).toContain('1 个角色');
    await submit('确认删除');
    await settle();
    expect(rig.fake.api.deleteCharacterCollection).toHaveBeenCalledWith(
      expect.objectContaining({ force: true }),
    );
    expect(rows().join('|')).not.toContain('预备合集');
    expect(rig.fake.characters).toHaveLength(0);
  });

  it('deletes an empty unbound collection after confirmation', async () => {
    await rig.mount(seed);
    const spare = byText(u2(), '.nav-row', '预备合集') as Element;
    await contextMenu(spare);
    await settle();
    await press(byText(document, '.menu button', '删除合集'));
    expect(dialog()?.textContent).toContain('确认删除合集「预备合集」？');
    expect(dialog()?.textContent).toContain('该合集目前没有角色');
    await submit('确认删除');
    await settle();
    expect(rows().join('|')).not.toContain('预备合集');
  });

  it('the right-click of a work is the same three entries as in the 写作台 and the 作品集; a plain collection keeps 删除合集', async () => {
    await rig.mount(seed);
    const labels = (): string[] =>
      [...document.querySelectorAll('.menu button, .menu [role="menuitem"]')].map(
        (el) => el.textContent ?? '',
      );
    await contextMenu(rig.host.querySelector('.nav-row[data-od-id^="collection-"]'));
    await settle();
    expect(labels()).toEqual(['打开', '重命名', '删除作品…']);
    await press(byText(document, '.menu button', '打开'));
    expect(u3().querySelector('[data-od-id="char-wall-add"]')).not.toBeNull();
    await contextMenu(byText(u2(), '.nav-row', '预备合集'));
    await settle();
    expect(labels()).toEqual(['打开', '重命名', '删除合集']);
  });

  it('deletes a bound work only after the warning and the confirmation, and takes its collection with it', async () => {
    await rig.mount((fake) => {
      fake.seedCollection('空作品', 'MOVIE', '空作品');
    });
    await contextMenu(rig.host.querySelector('.nav-row[data-od-id^="collection-"]'));
    await settle();
    await press(byText(document, '.menu button', '删除作品…'));
    await settle();
    expect(rig.fake.api.checkWorkDelete).toHaveBeenCalledOnce();
    expect(rig.fake.api.deleteWork).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain('一起删除');
    expect(dialog()?.textContent).toContain('无法恢复');
    await submit('取消');
    expect(rig.fake.api.deleteWork).not.toHaveBeenCalled();
    expect(rows().join('|')).toContain('空作品');
    await contextMenu(rig.host.querySelector('.nav-row[data-od-id^="collection-"]'));
    await settle();
    await press(byText(document, '.menu button', '删除作品…'));
    await settle();
    await submit('确认删除');
    await settle();
    expect(rig.fake.api.deleteWork).toHaveBeenCalledWith(
      expect.objectContaining({ acknowledgeImpact: true }),
    );
    expect(rows().join('|')).not.toContain('空作品');
  });
});

describe('角色库 read-only project', () => {
  it('blocks adding in a read-only project with the stated reason', async () => {
    await rig.mount(seed, { readOnly: true });
    const add = u2().querySelector<HTMLButtonElement>('[data-od-id="add-collection"]');
    expect(add?.disabled).toBe(true);
    expect(add?.title).toContain('只读');
    await press(byText(u2(), '.nav-row', '潮汐之下'));
    expect(u3().querySelector<HTMLButtonElement>('[data-od-id="char-wall-add"]')?.disabled).toBe(
      true,
    );
  });
});
