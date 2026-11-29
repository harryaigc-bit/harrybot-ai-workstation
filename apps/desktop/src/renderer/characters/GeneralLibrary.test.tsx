/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { GENERAL_LIBRARY_PROJECT_ID as G } from '@hairuibo/ipc-contracts';
import { byText, press, settle } from '../testing/dom-helpers';
import { freeName, transferCharacter } from './general-transfer';
import { setupCharacters } from './testing/characters-harness';
import type { CharactersSeed } from './testing/characters-harness';

const rig = setupCharacters();

const seed: CharactersSeed = (fake) => {
  const film = fake.seedCollection('潮汐之下', 'MOVIE', '潮汐之下');
  const hero = fake.seedCharacter(film.id, '沈昭', '女主');
  fake.seedCharacter(film.id, '顾远', '男主');
  void hero;
};

const u2 = (): Element => rig.host.querySelector('.u2') ?? document.body;
const u3 = (): Element => rig.host.querySelector('.u3') ?? document.body;
const rows = (): string[] =>
  [...u2().querySelectorAll('.nav-row')].map((row) => row.textContent ?? '');
const openGeneral = async (): Promise<void> => {
  await press(u2().querySelector('[data-od-id="plat-general"]'));
  await settle();
};

describe('通用角色库 entrance and page', () => {
  it('opens straight on the character page (添加角色 + the list), with no 功能 / 合集 levels, and goes back', async () => {
    await rig.mount(seed);
    await openGeneral();
    expect(u2().querySelector('.u2-title')?.textContent).toBe('通用角色库');
    const [first] = rows();
    expect(first).toContain('添加角色');
    expect(rows().join('|')).toContain('沈昭');
    // the same character page as a 作品's: no act UI, no 作品 structure
    expect(u2().querySelector('[data-od-id="add-unit"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="general-library-note"]')?.textContent).toContain(
      '不属于任何作品',
    );
    expect(u3().textContent).not.toContain('作品绑定');
    // it reads and writes through the reserved general id, never the open 作品's id
    expect(rig.fake.api.listCharactersByProject).toHaveBeenLastCalledWith({ projectId: G });
    expect(rig.fake.api.listWorks).not.toHaveBeenCalledWith({ projectId: G });

    await press(u2().querySelector('.u2-back'));
    expect(u2().querySelector('.u2-title')?.textContent).toBe('角色库');
    expect(rows().join('|')).toContain('电影台');
  });

  it('shows the same four tabs and header actions for a general character, plus 导入到作品', async () => {
    await rig.mount(seed);
    await openGeneral();
    await press(byText(u2(), '.nav-row', '沈昭'));
    expect(u3().querySelector('.chead h1')?.textContent).toBe('沈昭');
    expect([...u3().querySelectorAll('.ctabs .tab')].map((tab) => tab.textContent)).toEqual([
      '基础资料',
      '角色资产',
      '特征行为',
      '角色时间线',
    ]);
    expect(u3().querySelector('[data-act="copy"]')?.textContent).toContain('复制为独立副本');
    expect(u3().querySelector('[data-act="sync"]')?.textContent).toContain('一键同步');
    expect(u3().querySelector('[data-act="import"]')?.textContent).toContain('导入到作品');
  });

  it('a 作品’s character page has no 导入到作品 (it is only for general characters)', async () => {
    await rig.mount(seed);
    await press(u2().querySelector('[data-od-id="plat-film"]'));
    await press(byText(u2(), '.nav-row', '潮汐之下'));
    await press(byText(u2(), '.nav-row', '沈昭'));
    expect(u3().querySelector('[data-act="import"]')).toBeNull();
  });

  it('inside the library, 复制为独立副本 makes a copy beside the original through the same project id', async () => {
    await rig.mount(seed);
    await openGeneral();
    await press(byText(u2(), '.nav-row', '沈昭'));
    await press(u3().querySelector('[data-act="copy"]'));
    await settle();
    expect(rig.fake.api.copyCharacter).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: G, sourceCharacterId: expect.any(String) }),
    );
    expect(document.body.textContent).toContain('已创建独立副本');
  });

  it('导入到作品 copies the character into the chosen 合集 of the open 作品 and says so', async () => {
    await rig.mount(seed);
    await openGeneral();
    await press(byText(u2(), '.nav-row', '沈昭'));
    await press(u3().querySelector('[data-act="import"]'));
    await settle();
    const dialog = document.querySelector('[data-od-id="import-to-work-dialog"]') as Element;
    expect(dialog.textContent).toContain('潮汐之下');
    await press(byText(document, '.dialog .foot button', '导入'));
    await settle();
    // (the stand-in API shows the same character on both sides, so the copy takes the next free name)
    expect(rig.fake.api.createCharacter).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p-1', name: expect.stringContaining('沈昭') }),
    );
    expect(document.body.textContent).toMatch(/已把「沈昭[^」]*」导入到合集「潮汐之下」/u);
    expect(document.querySelector('[data-od-id="import-to-work-dialog"]')).toBeNull();
  });

  it('导入到作品 is unavailable when the 作品 is read-only, and says why', async () => {
    await rig.mount(seed, { readOnly: true });
    await openGeneral();
    await press(byText(u2(), '.nav-row', '沈昭'));
    const button = u3().querySelector<HTMLButtonElement>('[data-act="import"]');
    expect(button?.disabled).toBe(true);
    expect(button?.title).toContain('只读');
    // the general library itself stays writable while a 作品 is read-only
    expect(u2().querySelector<HTMLButtonElement>('[data-od-id="add-character"]')?.disabled).toBe(
      false,
    );
    void act;
  });
});

describe('transferCharacter (an independent copy between a 作品 and the 通用角色库)', () => {
  const state = (over: Record<string, unknown> = {}): never =>
    ({
      id: 's-default',
      characterId: 'c-1',
      name: '默认',
      ageLabel: '28',
      aliasesOverride: null,
      coreBiographyOverride: '观测员',
      profileFields: { gender: '女', height: '168cm' },
      actionLinks: [
        {
          id: 'l-1',
          actionId: 'a-1',
          name: '回头',
          category: '日常',
          bodyRegion: '头部',
          promptDescription: '缓缓回头',
        },
      ],
      ...over,
    }) as never;

  function install(failOn?: 'update'): ReturnType<typeof vi.fn>[] {
    const character = {
      id: 'c-1',
      name: '沈昭',
      aliases: '阿昭',
      roleLabel: '女主',
      collectionId: 'col-1',
      defaultStateId: 's-default',
    };
    const createCharacter = vi.fn(async () => ({
      character: { ...character, id: 'c-new', defaultStateId: 's-new-default' },
    }));
    const createCharacterState = vi.fn(async () => ({ state: { id: 's-new-2' } }));
    const updateCharacterState = vi.fn(async () => {
      if (failOn === 'update') throw new Error('写入失败');
      return { state: {} };
    });
    const deleteCharacter = vi.fn(async () => ({ deleted: true }));
    Object.assign(window, {
      hairuiboAPI: {
        getCharacterWithStates: vi.fn(async () => ({
          character,
          states: [
            state(),
            state({ id: 's-2', name: '少年', profileFields: null, actionLinks: [] }),
          ],
        })),
        createCharacter,
        createCharacterState,
        updateCharacterState,
        deleteCharacter,
      },
    });
    return [createCharacter, createCharacterState, updateCharacterState, deleteCharacter];
  }
  const input = {
    fromProjectId: 'p-1',
    toProjectId: G,
    characterId: 'c-1',
    toCollectionId: 'g-col',
    takenNames: [] as string[],
  };

  it('makes the copy in the target with the same name, role and aliases and carries every state', async () => {
    const [createCharacter, createCharacterState, updateCharacterState] = install();
    const made = await transferCharacter(input);
    expect(made).toEqual({ characterId: 'c-new', name: '沈昭' });
    expect(createCharacter).toHaveBeenCalledWith({
      projectId: G,
      collectionId: 'g-col',
      name: '沈昭',
      aliases: '阿昭',
      roleLabel: '女主',
    });
    // the default state is written into the new default state, the other one is created first
    expect(createCharacterState).toHaveBeenCalledWith({
      projectId: G,
      characterId: 'c-new',
      name: '少年',
    });
    expect(updateCharacterState).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: G,
        stateId: 's-new-default',
        coreBiographyOverride: '观测员',
        profileFields: { gender: '女', height: '168cm' },
        actionLinks: {
          add: [
            {
              actionId: 'a-1',
              name: '回头',
              category: '日常',
              bodyRegion: '头部',
              promptDescription: '缓缓回头',
            },
          ],
        },
      }),
    );
    expect(updateCharacterState).toHaveBeenCalledWith(
      expect.objectContaining({ stateId: 's-new-2', name: '少年' }),
    );
  });

  it('removes the copy again when it cannot be finished, and rethrows', async () => {
    const [, , , deleteCharacter] = install('update');
    await expect(transferCharacter(input)).rejects.toThrow('写入失败');
    expect(deleteCharacter).toHaveBeenCalledWith({
      projectId: G,
      characterId: 'c-new',
      force: true,
    });
  });

  it('gives the copy the next free name when its own is taken', async () => {
    expect(freeName('沈昭', [])).toBe('沈昭');
    expect(freeName('沈昭', ['沈昭'])).toBe('沈昭 副本');
    expect(freeName('沈昭', ['沈昭', '沈昭 副本'])).toBe('沈昭 副本 2');
    expect(freeName('沈昭', ['沈昭', '沈昭 副本', '沈昭 副本 2'])).toBe('沈昭 副本 3');
    const [createCharacter] = install();
    await transferCharacter({ ...input, takenNames: ['沈昭'] });
    expect(createCharacter).toHaveBeenCalledWith(expect.objectContaining({ name: '沈昭 副本' }));
  });
});
