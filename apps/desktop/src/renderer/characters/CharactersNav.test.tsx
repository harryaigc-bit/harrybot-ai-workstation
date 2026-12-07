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
    const transfer = vi.fn(async () => ({ copies: [{ characterId: 'new-role', name: '作品角色' }] }));
    let selected = '';
    let masters: string[] = [];
    await rig.mount((fake) => {
      const work = fake.seedCollection('雾港纪事', 'SHORT_DRAMA', '雾港纪事');
      const general = fake.seedCollection('个人 IP', 'MOVIE');
      const actors = [fake.seedCharacter(general.id, '林见月', '主角'), fake.seedCharacter(general.id, '陆沉舟', '男二')];
      selected = work.id;
      masters = actors.map(({ id }) => id);
      Object.assign(fake.api, {
        listCharactersByProject: vi.fn(async ({ projectId }: { projectId: string }) => ({
          characters: projectId === GENERAL_LIBRARY_PROJECT_ID ? actors : [], total: projectId === GENERAL_LIBRARY_PROJECT_ID ? 2 : 0,
        })),
        transferCharacterBetweenProjects: transfer,
      });
      window.localStorage.setItem('hairuibo.characters.selection.p-1', JSON.stringify({
        platform: 'SHORT_DRAMA', collectionId: selected, characterId: null, section: 'base',
      }));
    });
    await press(u3().querySelector('[data-od-id="char-wall-add"]'));
    await press(document.querySelector('[data-od-id="char-create-mode-import"]'));
    const picker = document.querySelector('[data-od-id="import-ip-to-collection"]')!;
    for (const checkbox of picker.querySelectorAll('input[type="checkbox"]')) await press(checkbox);
    await press(picker.querySelectorAll('input[name="ip-mode"]')[0]);
    await press(document.querySelector('[data-od-id="char-import-submit"]'));
    expect(transfer.mock.calls).toEqual(masters.map((id) => [{
      projectId: 'p-1', direction: 'to_work', characterId: id, mode: 'skeleton_link', targetCollectionIds: [selected],
    }]));
    expect(document.querySelector('[data-od-id="add-character-dialog"]')).toBeNull();
    expect(u2().querySelector('.u2-title')?.textContent).toContain('雾港纪事');
  });
  it.each(['渡口三部曲：第02部·水门疑云', '水门疑云'])('opens the editable local role in %s without leaving the sequel collection', async (sequelTitle) => {
    await rig.mount((fake) => {
      const first = fake.seedCollection('渡口三部曲：第01部·渡口初遇', 'MOVIE', '渡口三部曲：第01部·渡口初遇');
      const second = fake.seedCollection(sequelTitle, 'MOVIE', sequelTitle);
      fake.seedCharacter(first.id, '纪朔', '男主');
      fake.seedCharacter(second.id, '纪朔', '男主');
      fake.seedCharacter(second.id, '无妄', '配角');
      window.localStorage.setItem('hairuibo.characters.selection.p-1', JSON.stringify({
        platform: 'MOVIE', collectionId: second.id, characterId: null, section: 'base',
      }));
    });
    expect(u2().textContent).toContain('无妄');
    expect(u2().querySelector('[aria-label="复用角色"]')).toBeNull();
    await press(byText(u2(), '.nav-row', '纪朔'));
    expect(u2().querySelector('.u2-title')?.textContent).toContain('水门疑云');
    expect(u3().querySelector('.chead h1')?.textContent).toBe('纪朔');
    expect(u3().querySelector('[data-profile-section="base"]')?.getAttribute('aria-label')).toContain('编辑');
  });
  it('opens the exact work character instead of the remembered collection', async () => {
    await rig.mount((fake) => {
      seed(fake);
      window.localStorage.setItem('hairuibo.characters.selection.p-1', JSON.stringify({
        platform: 'SHORT_DRAMA', collectionId: fake.works.at(-1)?.collectionId, characterId: null, section: 'base',
      }));
    }, { subRoute: (fake) => `work/${fake.works[0]!.storyId}/character/${fake.characters.find(({ name }) => name === '顾远')!.id}` });
    expect(u2().querySelector('[aria-selected="true"]')?.textContent).toContain('顾远');
    expect(u3().textContent).toContain('顾远');
  });
  it('starts at 功能 with 通用角色库 pinned first, then 电影台 and 短剧台, and no 创意广告', async () => {
    await rig.mount(seed);
    expect(u2().querySelector('.u2-title')?.textContent).toBe('角色库');
    const [general, movie, drama, ...rest] = rows();
    expect(rest).toEqual([]);
    expect(general).toContain('通用角色库');
    expect(general).toContain('全局');
    expect(movie).toContain('电影台');
    expect(movie).toContain('2');
    expect(drama).toContain('短剧台');
    expect(drama).toContain('1');
    expect(u2().textContent).not.toContain('创意广告');
    expect(u2().textContent).not.toContain('即将上线');
    expect(u2().querySelector('.soon')).toBeNull();
    expect(u2().querySelector('.u2-foot')).toBeNull();
    expect(u3().textContent).toContain('选择一个功能');
  });

  it('a 合集 row has the 写作台 row form: a thumbnail square (letter without a poster) and the name only', async () => {
    await rig.mount(seed);
    await press(u2().querySelector('[data-od-id="plat-film"]'));
    const bound = u2().querySelector('[data-od-id^="collection-"]') as Element;
    expect(bound.classList.contains('work')).toBe(true);
    expect(bound.querySelector('.cover')?.textContent).toBe('潮');
    expect(bound.querySelector('.grow')?.textContent).toBe('潮汐之下');
    expect(bound.querySelector('.sub')).toBeNull();
    expect(bound.querySelector('svg')).toBeNull();
    expect(bound.textContent).not.toMatch(/电影|短剧/u);
    // a 合集 without a work gets the same form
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
    await press(u2().querySelector('[data-od-id="plat-film"]'));
    await settle(8);
    const bound = u2().querySelector('[data-od-id^="collection-"]') as Element;
    expect(bound.querySelector('.cover img')?.getAttribute('src')).toBe('blob:collection-poster');
  });

  it('goes 功能 → 合集 → 角色 and back, showing only the chosen platform’s data', async () => {
    await rig.mount(seed);
    await press(u2().querySelector('[data-od-id="plat-film"]'));
    expect(u2().querySelector('.u2-title')?.textContent).toBe('电影台');
    expect(rows().join('|')).toContain('潮汐之下');
    expect(rows().join('|')).toContain('预备合集');
    expect(rows().join('|')).not.toContain('雾港纪事');
    expect(u3().textContent).toContain('选择一个合集');

    await press(byText(u2(), '.nav-row', '潮汐之下'));
    expect(u2().querySelector('.u2-title')?.textContent).toBe('潮汐之下');
    expect(rows().join('|')).toContain('沈昭');
    expect(rows().join('|')).toContain('顾远');
    expect(rows().join('|')).not.toContain('林见月');
    expect(u3().querySelector('[data-od-id="character-collection-wall"]')).not.toBeNull();
    expect(u3().querySelector('[data-od-id="char-wall-add"]')?.textContent).toContain('添加角色');
    expect(u3().textContent).toContain('共 2 个角色');

    await press(byText(u2(), '.nav-row', '沈昭'));
    expect(u3().querySelector('.chead h1')?.textContent).toBe('沈昭');
    expect(u3().querySelectorAll('.ctabs .tab')).toHaveLength(4);

    await press(u2().querySelector('.u2-back'));
    expect(u2().querySelector('.u2-title')?.textContent).toBe('电影台');
    await press(u2().querySelector('.u2-back'));
    expect(u2().querySelector('.u2-title')?.textContent).toBe('角色库');
  });

  it.each([
    ['a bound work’s collection', '潮汐之下', ['沈昭', '顾远']],
    ['an unbound collection', '预备合集', []],
  ])(
    'lands on the character page for %s: 添加角色 + the list, no 幕 / 集 management',
    async (_label, name, names) => {
      await rig.mount(seed);
      await press(u2().querySelector('[data-od-id="plat-film"]'));
      await press(byText(u2(), '.nav-row', name));
      // U3 hosts the top-right 添加角色 entry and character cards; U2 lists only the characters
      expect(u3().querySelector('[data-od-id="char-wall-add"]')?.textContent).toContain('添加角色');
      expect(u2().querySelector('[data-od-id="add-character"]')).toBeNull();
      const charRows = rows().filter((row) => !row.includes('合集内还没有角色'));
      expect(charRows).toHaveLength(names.length);
      for (const character of names) expect(rows().join('|')).toContain(character);
      // no act / episode section and no affordance to create, rename, move or remove one
      expect(u2().querySelector('[data-od-id="add-unit"]')).toBeNull();
      expect(u2().querySelector('[data-od-id^="unit-"]')).toBeNull();
      expect(u2().querySelector('[aria-label*="幕"], [aria-label*="集"]')).toBeNull();
      expect((u2().textContent ?? '').replaceAll('合集', '')).not.toMatch(/[幕集]/u);
      expect(u2().textContent).not.toContain('添加幕');
      expect(u2().textContent).not.toContain('添加集');
      expect(u2().textContent).not.toContain('在作品里管理');
    },
  );

  it('opens the series package and returns to it from a bound character collection', async () => {
    await rig.mount((fake) => {
      const later = fake.seedCollection('四时巡记：第07部·立夏修桥', 'MOVIE', '四时巡记：第07部·立夏修桥');
      fake.seedCollection('四时巡记: 第二部·雨水', 'MOVIE', '四时巡记: 第二部·雨水');
      fake.seedCollection('四时巡记：第三部·惊蛰', 'SHORT_DRAMA', '四时巡记：第三部·惊蛰');
      fake.seedCharacter(later.id, '沈昭', '女主');
    });
    await press(u2().querySelector('[data-od-id="plat-film"]'));
    await press(u2().querySelector('[data-od-id="work-package"]'));
    expect([...u2().querySelectorAll('.nav-row.work .grow')].map((el) => el.textContent))
      .toEqual(['第二部·雨水', '第七部·立夏修桥']);
    await press(byText(u2(), '.nav-row', '第七部·立夏修桥'));
    expect(rows().join('|')).toContain('沈昭');
    await press(u2().querySelector('.u2-back'));
    expect(u2().querySelector('.u2-title')?.textContent).toBe('四时巡记');
    await press(u2().querySelector('.u2-back'));
    expect(u2().querySelector('.u2-title')?.textContent).toBe('电影台');
  });

  it('renders U3 collection cards on opening a bound or unbound collection', async () => {
    await rig.mount(seed);
    await press(u2().querySelector('[data-od-id="plat-film"]'));
    await press(byText(u2(), '.nav-row', '潮汐之下'));
    expect(u3().querySelector('[data-od-id="character-collection-wall"]')).not.toBeNull();
    expect(u3().querySelectorAll('.char-wall-card')).toHaveLength(2);
    await press(u2().querySelector('.u2-back'));
    await press(byText(u2(), '.nav-row', '预备合集'));
    expect(u3().querySelector('[data-od-id="character-collection-wall"]')).not.toBeNull();
    expect(u3().textContent).toContain('合集内还没有角色');
  });

  it('remembers the last position per project and shows the first level for a project with none', async () => {
    await rig.mount(seed);
    await press(u2().querySelector('[data-od-id="plat-drama"]'));
    await press(byText(u2(), '.nav-row', '雾港纪事'));
    await press(byText(u2(), '.nav-row', '林见月'));
    await press(byText(u3(), '.tab', '角色资产'));
    await rig.unmount();

    await rig.mount(seed);
    expect(u2().querySelector('.u2-title')?.textContent).toBe('雾港纪事');
    expect(u3().querySelector('.chead h1')?.textContent).toBe('林见月');
    expect(u3().querySelector('.tab[aria-selected="true"]')?.textContent).toBe('角色资产');

    await rig.switchProject('p-2', 's-2');
    expect(u2().querySelector('.u2-title')?.textContent).toBe('角色库');
    expect(u3().textContent).toContain('选择一个功能');
  });

  it('falls back to the nearest valid level when the remembered character no longer exists', async () => {
    window.localStorage.setItem(
      'hairuibo.characters.selection.p-1',
      JSON.stringify({
        platform: 'MOVIE',
        collectionId: 'gone',
        characterId: 'gone',
        section: 'tl',
      }),
    );
    await rig.mount(seed);
    expect(u2().querySelector('.u2-title')?.textContent).toBe('电影台');
    expect(u3().textContent).toContain('选择一个合集');
  });
});

describe('角色库 collections', () => {
  it('adds a collection under the chosen platform only', async () => {
    await rig.mount(seed);
    await press(u2().querySelector('[data-od-id="plat-drama"]'));
    await press(u2().querySelector('[data-od-id="add-collection"]'));
    await fillAndSubmit('备用角色', '添加');
    // a collection added here is a 作品 made through the one creation entry, with the chosen platform
    expect(rig.fake.api.createWork).toHaveBeenCalledWith({
      projectId: 'p-1',
      title: '备用角色',
      category: 'SHORT_DRAMA',
    });
    expect(rig.fake.api.createCharacterCollection).not.toHaveBeenCalled();
    expect(rows().join('|')).toContain('备用角色');
    await press(u2().querySelector('.u2-back'));
    await press(u2().querySelector('[data-od-id="plat-film"]'));
    expect(rows().join('|')).not.toContain('备用角色');
  });

  it('keeps the dialog open with the engine’s Chinese message when the name is taken', async () => {
    await rig.mount(seed);
    await press(u2().querySelector('[data-od-id="plat-drama"]'));
    await press(u2().querySelector('[data-od-id="add-collection"]'));
    await fillAndSubmit('潮汐之下', '添加');
    expect(dialog()?.textContent).toContain('已有同名合集');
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
    // the other work's character is untouched
    expect(rig.fake.characters.map((item) => item.name)).toEqual(['林见月']);
    expect(rows().join('|')).not.toContain('潮汐之下');
  });

  it('deletes a collection that holds characters after the warning, and the characters go with it', async () => {
    await rig.mount((fake) => {
      const spareCollection = fake.seedCollection('预备合集', 'MOVIE');
      fake.seedCharacter(spareCollection.id, '临时角色', '配角');
    });
    await press(u2().querySelector('[data-od-id="plat-film"]'));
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
    await press(u2().querySelector('[data-od-id="plat-film"]'));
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
    await press(u2().querySelector('[data-od-id="plat-film"]'));
    const labels = (): string[] =>
      [...document.querySelectorAll('.menu button, .menu [role="menuitem"]')].map(
        (el) => el.textContent ?? '',
      );
    await contextMenu(rig.host.querySelector('.nav-row[data-od-id^="collection-"]'));
    await settle();
    expect(labels()).toEqual(['打开', '重命名', '删除作品…']);
    await press(byText(document, '.menu button', '打开'));
    expect(u3().querySelector('[data-od-id="char-wall-add"]')).not.toBeNull();
    await press(u2().querySelector('.u2-back'));
    await contextMenu(byText(u2(), '.nav-row', '预备合集'));
    await settle();
    expect(labels()).toEqual(['打开', '重命名', '删除合集']);
  });

  it('deletes a bound work only after the warning and the confirmation, and takes its collection with it', async () => {
    await rig.mount((fake) => {
      fake.seedCollection('空作品', 'MOVIE', '空作品');
    });
    await press(u2().querySelector('[data-od-id="plat-film"]'));
    await contextMenu(rig.host.querySelector('.nav-row[data-od-id^="collection-"]'));
    await settle();
    await press(byText(document, '.menu button', '删除作品…'));
    await settle();
    // the check ran, nothing is deleted yet, and the warning lists what goes together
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
  it('blocks adding, renaming and deleting with the stated reason', async () => {
    await rig.mount(seed, { readOnly: true });
    await press(u2().querySelector('[data-od-id="plat-film"]'));
    const add = u2().querySelector<HTMLButtonElement>('[data-od-id="add-collection"]');
    expect(add?.disabled).toBe(true);
    expect(add?.title).toContain('只读');
    await press(byText(u2(), '.nav-row', '潮汐之下'));
    expect(u3().querySelector<HTMLButtonElement>('[data-od-id="char-wall-add"]')?.disabled).toBe(
      true,
    );
    expect(u2().querySelector<HTMLButtonElement>('.row-act.danger')?.disabled).toBe(true);
  });
});
