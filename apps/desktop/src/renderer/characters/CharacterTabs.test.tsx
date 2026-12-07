/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { byText, press, selectOption, settle, typeInto } from '../testing/dom-helpers';
import { auCodesOf } from './tabs/ExpressionTab';
import { setupCharacters } from './testing/characters-harness';
import type { CharactersSeed } from './testing/characters-harness';

const rig = setupCharacters();

const seed: CharactersSeed = (fake) => {
  const drama = fake.seedCollection('雾港纪事', 'SHORT_DRAMA', '雾港纪事');
  fake.seedCharacter(drama.id, '林见月', '调查记者');
  fake.seedExpression('x-1', '警觉', '[{"auNumber":"4"},{"auNumber":"5"}]');
  fake.seedExpression('x-2', '惊讶', null);
  fake.seedAction('a-1', '拖行李行走', '行走');
  fake.seedAction('a-2', '转动录音笔', '手部');
};

const u2 = (): Element => rig.host.querySelector('.u2') ?? document.body;
const u3 = (): Element => rig.host.querySelector('.u3') ?? document.body;
const stateId = (): string => rig.fake.characters[0]?.defaultStateId ?? '';

async function open(tab: string): Promise<void> {
  await press(u2().querySelector('[data-od-id="plat-drama"]'));
  await press(byText(u2(), '.nav-row', '雾港纪事'));
  await press(byText(u3(), '.char-wall-card-open', '林见月'));
  await press(byText(u3(), '.tab', tab));
}
const dialogButton = (label: string): Promise<void> =>
  press(byText(document, '.dialog .foot button', label));

describe('角色库 角色资产', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:character-picture');
    URL.revokeObjectURL = vi.fn();
  });
  const button = (label: string): Promise<void> =>
    press(u3().querySelector(`[aria-label="${label}"]`));
  const importSheet = async (filename: string): Promise<void> => {
    rig.fake.pickFile(filename);
    await press(byText(u3(), 'button', '导入'));
    await settle();
  };
  const seedLegacyViews =
    (roles: readonly string[]): CharactersSeed =>
    (fake) => {
      seed(fake);
      for (const role of roles) {
        fake.seedAsset(role, `${role}.png`);
        fake.references.push({
          referenceId: `ref-${role}`,
          assetId: role,
          role,
          targetId: fake.characters[0]?.defaultStateId ?? '',
        });
      }
    };
  const addRelated = async (label: string, filename: string): Promise<void> => {
    const role = label === '服装图' ? 'OUTFIT_DETAIL' : 'PROP';
    let empty = u3().querySelector(`.character-related-card.empty[data-role="${role}"]`);
    if (!empty) {
      await button('添加关联资产');
      const cards = u3().querySelectorAll('.character-related-card.empty');
      const last = cards[cards.length - 1];
      const select = last?.querySelector('select');
      await selectOption(select ?? null, role);
      empty = last ?? null;
    }
    rig.fake.pickFile(filename);
    await press(empty?.querySelector('.character-related-preview') ?? null);
    await settle();
  };

  it('shows a single empty master area and related assets, without fabricating views or explanatory copy', async () => {
    await rig.mount(seed);
    await open('角色资产');
    expect(u3().querySelectorAll('.character-sheet')).toHaveLength(1);
    expect(u3().querySelectorAll('.character-sheet-label')).toHaveLength(0);
    expect(u3().querySelectorAll('.character-sheet img')).toHaveLength(0);
    expect(u3().querySelectorAll('.character-related-card.empty')).toHaveLength(2);
    expect(rig.fake.api.updateCharacterState).not.toHaveBeenCalled();
    expect(u3().querySelector('.character-related-section')).not.toBeNull();
    expect(u3().textContent).not.toContain('Asset Engine');
    expect(u3().textContent).not.toContain('点击添加引用');
  });

  it('reads the exact asset version and opens a saved view on click instead of opening a replace menu', async () => {
    await rig.mount(seed);
    await open('角色资产');
    await importSheet('林见月_四视图.png');
    expect(rig.fake.api.attachAssetReference).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p-1', targetId: stateId(), role: 'TURNAROUND' }),
    );
    expect(rig.fake.api.readAssetVersionBytes).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p-1',
        assetVersionId: expect.stringContaining('version-'),
      }),
    );
    expect(u3().querySelector('img[alt="四视图"]')?.getAttribute('src')).toBe(
      'blob:character-picture',
    );
    await button('查看四视图');
    await settle();
    expect(document.querySelector('.character-asset-viewer img[alt="四视图"]')).not.toBeNull();
    expect(document.querySelector('.menu')).toBeNull();
    await dialogButton('关闭');
    expect(document.querySelector('.character-asset-viewer')).toBeNull();
  });

  it('shows a single original sheet in preference to older individual views, without changing their bindings', async () => {
    await rig.mount(seedLegacyViews(['PORTRAIT']));
    await open('角色资产');
    await button('添加关联资产');
    await importSheet('完整四视图.png');
    expect(u3().querySelectorAll('.character-sheet img')).toHaveLength(1);
    expect(u3().querySelector('.character-sheet img')?.getAttribute('alt')).toBe('四视图');
    expect(rig.fake.references.map((ref) => ref.role).sort()).toEqual(['PORTRAIT', 'TURNAROUND']);
    expect(u3().querySelector('.character-related-card[data-role="PORTRAIT"]')).toBeNull();
    await button('查看四视图');
    await settle();
    expect(document.querySelector('.character-asset-viewer img[alt="四视图"]')).not.toBeNull();
  });

  it('does nothing when the file picker is cancelled', async () => {
    await rig.mount(seed);
    await open('角色资产');
    await press(u3().querySelector('.character-related-card.empty .character-related-preview'));
    expect(rig.fake.api.attachAssetReference).not.toHaveBeenCalled();
  });

  it('keeps duplicate-file handling when importing a view', async () => {
    await rig.mount(seed);
    await open('角色资产');
    rig.fake.pickFile('四视图.png', true);
    await press(byText(u3(), 'button', '导入'));
    expect(document.querySelector('.dialog')?.textContent).toContain('已有相同的文件');
    await dialogButton('继续');
    await settle();
    expect(rig.fake.api.importAsset).toHaveBeenLastCalledWith({
      projectId: 'p-1',
      stagingId: 'stage-1',
      duplicateDecision: 'SKIP',
    });
    expect(rig.fake.api.attachAssetReference).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'TURNAROUND' }),
    );
  });

  it('adds a persistent empty card without importing a file or overwriting other state metadata', async () => {
    await rig.mount((fake) => {
      seed(fake);
      fake.seedCharacter(fake.characters[0]?.collectionId ?? '', '陆沉舟');
    });
    await rig.fake.api.updateCharacterState({
      stateId: stateId(),
      metadata: JSON.stringify({ existing: { keep: true } }),
    });
    await open('角色资产');
    await button('添加关联资产');
    expect(u3().querySelectorAll('.character-related-card')).toHaveLength(3);
    expect(rig.fake.api.importAsset).not.toHaveBeenCalled();
    const saved = await rig.fake.api.getCharacterState({ stateId: stateId() });
    const metadata: unknown = JSON.parse(saved.state.metadata ?? '{}');
    expect(metadata).toMatchObject({ existing: { keep: true } });
    await press(byText(u3(), '.tab', '基础资料'));
    await press(byText(u3(), '.tab', '角色资产'));
    await settle();
    expect(u3().querySelectorAll('.character-related-card.empty')).toHaveLength(3);
    await press(u3().querySelector('.character-ip-overview-back'));
    await press(byText(u3(), '.char-wall-card-open', '陆沉舟'));
    await settle();
    expect(u3().querySelectorAll('.character-related-card.empty')).toHaveLength(2);
    await press(u3().querySelector('.character-ip-overview-back'));
    await press(byText(u3(), '.char-wall-card-open', '林见月'));
    await settle();
    expect(u3().querySelectorAll('.character-related-card.empty')).toHaveLength(3);
    const last = u3().querySelectorAll('.character-related-card.empty')[2];
    await press(last?.querySelector('[aria-label="删除空白卡片"]') ?? null);
    expect(u3().querySelectorAll('.character-related-card')).toHaveLength(2);
  });

  it('replaces only the chosen clothing card and preserves the other image and the original asset file', async () => {
    await rig.mount(seed);
    await open('角色资产');
    await addRelated('服装图', '日常服装.png');
    await addRelated('服装图', '礼服.png');
    const original = rig.fake.references.find((ref) => ref.role === 'OUTFIT_DETAIL');
    rig.fake.pickFile('新服装.png');
    await button('替换日常服装.png');
    await settle();
    expect(rig.fake.references.filter((ref) => ref.role === 'OUTFIT_DETAIL')).toHaveLength(2);
    expect(u3().querySelectorAll('.character-related-card:not(.empty)')).toHaveLength(2);
    expect(u3().textContent).toContain('礼服.png');
    expect(u3().textContent).toContain('新服装.png');
    expect(rig.fake.api.detachAssetReference).toHaveBeenCalledWith({
      projectId: 'p-1',
      referenceId: original?.referenceId,
    });
    expect((await rig.fake.api.getAsset({ assetId: original?.assetId ?? '' })).name).toBe(
      '日常服装.png',
    );
  });

  it('does not overwrite card settings saved after the page was loaded', async () => {
    await rig.mount(seed);
    await open('角色资产');
    const current = [
      { id: 'clothing', role: 'OUTFIT_DETAIL', referenceId: null },
      { id: 'item', role: 'PROP', referenceId: null },
      { id: 'newer-card', role: 'ACCESSORY', referenceId: null },
    ];
    await rig.fake.api.updateCharacterState({
      stateId: stateId(),
      metadata: JSON.stringify({ relatedAssetCards: current }),
    });
    await button('添加关联资产');
    const saved = await rig.fake.api.getCharacterState({ stateId: stateId() });
    const metadata: unknown = JSON.parse(saved.state.metadata ?? '{}');
    expect(metadata).toMatchObject({ relatedAssetCards: current });
    expect(document.body.textContent).toContain('卡片已更新，请重试');
  });

  it('serializes a pending card save across leaving and reopening the tab', async () => {
    await rig.mount(seed);
    await open('角色资产');
    const write = rig.fake.api.updateCharacterState.getMockImplementation();
    if (!write) throw new Error('missing state writer');
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    rig.fake.api.updateCharacterState.mockImplementationOnce(async (request) => {
      await hold;
      return write(request);
    });
    await button('添加关联资产');
    await press(byText(u3(), '.tab', '基础资料'));
    await press(byText(u3(), '.tab', '角色资产'));
    await settle();
    await button('添加关联资产');
    await act(async () => {
      release();
      await settle(12);
    });
    expect(rig.fake.api.updateCharacterState).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain('卡片已更新，请重试');
    expect(u3().querySelectorAll('.character-related-card.empty')).toHaveLength(3);
  });

  it('keeps multiple outfits and removes only the selected reference', async () => {
    await rig.mount(seed);
    await open('角色资产');
    await addRelated('服装图', '日常服装.png');
    await addRelated('服装图', '礼服.png');
    expect(u3().querySelectorAll('.character-related-card:not(.empty)')).toHaveLength(2);
    expect(rig.fake.references.filter((ref) => ref.role === 'OUTFIT_DETAIL')).toHaveLength(2);
    await button('删除日常服装.png卡片');
    await dialogButton('删除');
    await settle();
    expect(u3().querySelectorAll('.character-related-card:not(.empty)')).toHaveLength(1);
    expect(
      u3().querySelector('.character-related-card:not(.empty) .character-related-info b')
        ?.textContent,
    ).toBe('礼服.png');
    expect(rig.fake.api.detachAssetReference).toHaveBeenCalledTimes(1);
    const firstAssetId = rig.fake.api.attachAssetReference.mock.calls[0]?.[0].assetId ?? '';
    expect((await rig.fake.api.getAsset({ assetId: firstAssetId })).name).toBe('日常服装.png');
  });

  it('replaces only the sheet, retaining unrelated assets', async () => {
    await rig.mount(seed);
    await open('角色资产');
    await importSheet('四视图1.png');
    await addRelated('道具 / 物品图', '道具.png');
    rig.fake.pickFile('四视图2.png');
    await press(byText(u3(), 'button', '导入'));
    await settle();
    expect(rig.fake.references.filter((ref) => ref.role === 'TURNAROUND')).toHaveLength(1);
    expect(rig.fake.references.filter((ref) => ref.role === 'PROP')).toHaveLength(1);
    expect(rig.fake.api.detachAssetReference).toHaveBeenCalledTimes(1);
  });

  it('shows a readable failure if image retrieval fails, instead of claiming it is visible', async () => {
    await rig.mount(seed);
    rig.fake.api.readAssetVersionBytes.mockRejectedValue(new Error('图片文件缺失'));
    await open('角色资产');
    await importSheet('四视图.png');
    expect(u3().querySelector('[role="alert"]')?.textContent).toContain('图片文件缺失');
  });

  it('does not assemble separate legacy images into a fake sheet', async () => {
    await rig.mount(seedLegacyViews(['PORTRAIT', 'SIDE_VIEW', 'BACK_VIEW']));
    await open('角色资产');
    expect(u3().querySelectorAll('.character-sheet img')).toHaveLength(0);
    expect(u3().querySelectorAll('.character-related-card:not(.empty)')).toHaveLength(3);
    expect(u3().querySelectorAll('.derived-face,.front-body')).toHaveLength(0);
  });

  it('displays visual brief, preserves AI label/notes and normalizes clothing/item roles in RelatedAssetCards', async () => {
    await rig.mount((fake) => {
      seed(fake);
      const id = fake.characters[0]?.defaultStateId ?? '';
      const existing = fake.states.get(id);
      if (!existing) throw new Error('missing state');
      fake.states.set(id, {
        ...existing,
        visualMetadata: JSON.stringify({
          bodyType: '微驼清瘦',
          costumePalette: '深蓝褪色工服',
        }),
        metadata: JSON.stringify({
          appearanceNotes: '泛白深蓝保洁工服配破损红色双肩包',
          relatedAssetCards: [
            {
              id: 'c1',
              role: 'clothing',
              referenceId: null,
              label: '泛白深蓝保洁工服',
              notes: '袖口磨毛',
            },
            {
              id: 'i1',
              role: 'item',
              referenceId: null,
              label: '破损红色双肩包',
              notes: '装有维权材料',
            },
          ],
        }),
      });
    });
    await open('角色资产');
    const brief = u3().querySelector('.character-visual-brief');
    expect(brief?.textContent).toContain('泛白深蓝保洁工服配破损红色双肩包');
    expect(brief?.textContent).toContain('微驼清瘦');
    expect(u3().querySelectorAll('.character-related-card[data-role="OUTFIT_DETAIL"]')).toHaveLength(
      1,
    );
    expect(u3().querySelectorAll('.character-related-card[data-role="PROP"]')).toHaveLength(1);
    expect(u3().textContent).toContain('泛白深蓝保洁工服');
    expect(u3().textContent).toContain('袖口磨毛');
    expect(u3().textContent).toContain('破损红色双肩包');
    expect(u3().textContent).toContain('装有维权材料');
    expect(u3().textContent).not.toContain('导入clothing图片');

    await button('添加关联资产');
    const saved = await rig.fake.api.getCharacterState({ stateId: stateId() });
    const parsed = JSON.parse(saved.state.metadata ?? '{}') as {
      relatedAssetCards?: { id: string; role: string; label?: string; notes?: string }[];
    };
    expect(parsed.relatedAssetCards?.[0]).toMatchObject({
      id: 'c1',
      role: 'OUTFIT_DETAIL',
      label: '泛白深蓝保洁工服',
      notes: '袖口磨毛',
    });

    // Clicking a card with metadata opens the detail viewer rather than immediately invoking importAsset.
    const spyImport = vi.spyOn(rig.fake.api, 'importAsset');
    await press(u3().querySelector('.character-related-card[data-role="OUTFIT_DETAIL"] button'));
    await settle(4);
    expect(document.querySelector('.character-asset-viewer')).not.toBeNull();
    expect(document.querySelector('.character-asset-viewer')?.textContent).toContain('泛白深蓝保洁工服');
    expect(document.querySelector('.character-asset-viewer')?.textContent).toContain('袖口磨毛');
    expect(spyImport).not.toHaveBeenCalled();
    await press(byText(document.body, '.character-asset-viewer button', '关闭'));
  });

  it('allows preview but disables imports in a read-only project', async () => {
    await rig.mount(
      (fake) => {
        seed(fake);
        fake.seedAsset('existing-sheet', '四视图.png');
        fake.references.push({
          referenceId: 'existing-ref',
          assetId: 'existing-sheet',
          role: 'TURNAROUND',
          targetId: fake.characters[0]?.defaultStateId ?? '',
        });
      },
      { readOnly: true },
    );
    await open('角色资产');
    expect((u3().querySelector('[aria-label="添加关联资产"]') as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((byText(u3(), 'button', '导入') as HTMLButtonElement).disabled).toBe(true);
    await button('查看四视图');
    await settle();
    expect(document.querySelector('.character-asset-viewer img')).not.toBeNull();
  });

  it('displays 待去噪（底图） badge for unrefined base sheets', async () => {
    await rig.mount((fake) => {
      seed(fake);
      fake.seedAsset('base-sheet', '四视图.png');
      fake.references.push({
        referenceId: 'base-ref',
        assetId: 'base-sheet',
        role: 'TURNAROUND',
        targetId: fake.characters[0]?.defaultStateId ?? '',
      });
    });
    await open('角色资产');
    expect(u3().textContent).toContain('待去噪（底图）');
  });

  it('displays 已 Nano 去噪 badge for Nano-refined sheets', async () => {
    await rig.mount((fake) => {
      seed(fake);
      fake.seedAsset('nano-sheet', '默认状态 · sheet (Nano精修)');
      fake.references.push({
        referenceId: 'nano-ref',
        assetId: 'nano-sheet',
        role: 'TURNAROUND',
        targetId: fake.characters[0]?.defaultStateId ?? '',
      });
    });
    await open('角色资产');
    expect(u3().textContent).toContain('已 Nano 去噪');
  });

  it('omits top-header look switcher and lets users switch character state via dropdown beside 四视图', async () => {
    let defaultStateId = '';
    let nightStateId = '';
    await rig.mount((fake) => {
      seed(fake);
      const character = fake.characters[0]!;
      defaultStateId = character.defaultStateId;
      void fake.api.createCharacterState({
        characterId: character.id,
        name: '雨夜外套',
      });
      nightStateId = [...fake.states.values()].find((s) => s.name === '雨夜外套')?.id ?? '';
      fake.seedAsset('sheet-default', '默认状态 · sheet (Nano精修)');
      fake.references.push({
        referenceId: 'ref-default',
        assetId: 'sheet-default',
        role: 'TURNAROUND',
        targetId: defaultStateId,
      });
      fake.seedAsset('sheet-night', '雨夜外套 · 四视图.png');
      fake.references.push({
        referenceId: 'ref-night',
        assetId: 'sheet-night',
        role: 'TURNAROUND',
        targetId: nightStateId,
      });
    });
    await open('角色资产');
    expect(u3().querySelector('.chead .look-switcher')).toBeNull();
    const select = u3().querySelector(
      '.character-assets-heading [data-od-id="assets-look-select"]',
    ) as HTMLSelectElement | null;
    expect(select).not.toBeNull();
    expect(select?.value).toBe(defaultStateId);
    expect([...(select?.options ?? [])].map((option) => option.value)).toEqual([
      defaultStateId,
      nightStateId,
    ]);
    expect(u3().textContent).toContain('已 Nano 去噪');

    await selectOption(select, nightStateId);
    await settle(6);
    const updatedSelect = u3().querySelector(
      '.character-assets-heading [data-od-id="assets-look-select"]',
    ) as HTMLSelectElement | null;
    expect(updatedSelect?.value).toBe(nightStateId);
    expect(u3().textContent).toContain('待去噪（底图）');
  });

  it('closes NanoRefineDialog via × button, footer 关闭 button, backdrop mousedown, and Escape', async () => {
    const previousAgent = window.hairuiboAgent;
    const cancelRefineSheet = vi.fn(async () => undefined);
    window.hairuiboAgent = {
      status: vi.fn(async () => ({
        address: null,
        hosts: [],
        port: 0,
        clients: [],
        image: { baseUrl: '', model: '', configured: false },
        nanoRefine: { available: true, autoAfterSheet: true, mode: 'sheet_and_closeup' as const },
        projectId: null,
        codexStdioConfig: '',
      })),
      start: vi.fn(),
      stop: vi.fn(),
      issue: vi.fn(),
      revoke: vi.fn(),
      saveImage: vi.fn(),
      generate: vi.fn(),
      saveNanoRefine: vi.fn(async () => ({}) as never),
      refineSheet: vi.fn(),
      cancelRefineSheet,
      revertRefinedSheet: vi.fn(),
      onAssetsChanged: vi.fn(() => () => undefined),
    };
    try {
      await rig.mount((fake) => {
        seed(fake);
        fake.seedAsset('nano-sheet', '默认状态 · sheet (Nano精修)');
        fake.references.push({
          referenceId: 'nano-ref',
          assetId: 'nano-sheet',
          role: 'TURNAROUND',
          targetId: fake.characters[0]?.defaultStateId ?? '',
        });
      });
      await open('角色资产');

      await press(byText(u3(), 'button', 'Nano 真人精修'));
      await settle();
      const dlg = document.querySelector('[data-od-id="nano-refine-dialog"]');
      expect(dlg).not.toBeNull();
      expect(dlg?.querySelector('[data-od-id="dialog-close-x"]')).not.toBeNull();
      expect(dlg?.querySelector('textarea.textarea')).not.toBeNull();
      expect(byText(dlg ?? document, 'button', '还原原图')).not.toBeNull();
      expect(byText(dlg ?? document, 'button', '关闭')).not.toBeNull();

      await press(dlg?.querySelector('[data-od-id="dialog-close-x"]') ?? null);
      expect(document.querySelector('[data-od-id="nano-refine-dialog"]')).toBeNull();

      await press(byText(u3(), 'button', 'Nano 真人精修'));
      await settle();
      await press(byText(document.querySelector('.dialog .foot') ?? document, 'button', '关闭'));
      expect(document.querySelector('[data-od-id="nano-refine-dialog"]')).toBeNull();

      await press(byText(u3(), 'button', 'Nano 真人精修'));
      await settle();
      const backdrop = document.querySelector('.backdrop');
      await act(async () => {
        backdrop?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      });
      expect(document.querySelector('[data-od-id="nano-refine-dialog"]')).toBeNull();

      await press(byText(u3(), 'button', 'Nano 真人精修'));
      await settle();
      await act(async () => {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
      });
      expect(document.querySelector('[data-od-id="nano-refine-dialog"]')).toBeNull();
    } finally {
      window.hairuiboAgent = previousAgent;
    }
  });

  it('opens 管理关联资产 modal to select and remove Props, Sounds, and Scenes for the character state', async () => {
    await rig.mount((fake) => {
      seed(fake);
      const workId = fake.works[0]?.storyId ?? '';
      fake.seedAsset('asset-prop-cover', '防风手电筒.png');
      fake.seedAsset('asset-sound-vp', '林见月声纹图.png');
      fake.seedAsset('asset-sound-wav', '林见月语音样本.wav');
      fake.seedAsset('asset-scene-cover', '雾港灯塔夜景.png');

      fake.workEntries.push(
        {
          id: 'we-prop-1',
          projectId: 'p-1',
          workId,
          libraryKey: 'PROP',
          categoryPath: ['随身物品'],
          name: '红漆防风手电筒',
          description: '七十年代旧式铁皮手电筒',
          fields: {},
          tags: [],
          createdAt: '2026-10-21T00:00:00.000Z',
          updatedAt: '2026-10-21T00:00:00.000Z',
        },
        {
          id: 'we-prop-2',
          projectId: 'p-1',
          workId,
          libraryKey: 'PROP',
          categoryPath: [],
          name: '旧笔记本',
          description: '尚未配图的记者笔记',
          fields: {},
          tags: [],
          createdAt: '2026-10-21T00:00:00.000Z',
          updatedAt: '2026-10-21T00:00:00.000Z',
        },
        {
          id: 'we-sound-1',
          projectId: 'p-1',
          workId,
          libraryKey: 'SOUND',
          categoryPath: ['角色声纹'],
          name: '林见月（声纹）',
          description: '清亮温润女声试音',
          fields: {},
          tags: [],
          createdAt: '2026-10-21T00:00:00.000Z',
          updatedAt: '2026-10-21T00:00:00.000Z',
        },
        {
          id: 'we-scene-1',
          projectId: 'p-1',
          workId,
          libraryKey: 'SCENE',
          categoryPath: ['外景'],
          name: '雾港灯塔码头',
          description: '海雾笼罩的夜港码头',
          fields: {},
          tags: [],
          createdAt: '2026-10-21T00:00:00.000Z',
          updatedAt: '2026-10-21T00:00:00.000Z',
        },
      );

      fake.references.push(
        {
          referenceId: 'we-ref-prop-1',
          assetId: 'asset-prop-cover',
          role: 'COVER',
          targetId: 'we-prop-1',
          targetType: 'WORK_ENTRY',
        },
        {
          referenceId: 'we-ref-sound-vp',
          assetId: 'asset-sound-vp',
          role: 'COVER',
          targetId: 'we-sound-1',
          targetType: 'WORK_ENTRY',
        },
        {
          referenceId: 'we-ref-sound-wav',
          assetId: 'asset-sound-wav',
          role: 'REFERENCE',
          targetId: 'we-sound-1',
          targetType: 'WORK_ENTRY',
        },
        {
          referenceId: 'we-ref-scene-1',
          assetId: 'asset-scene-cover',
          role: 'COVER',
          targetId: 'we-scene-1',
          targetType: 'WORK_ENTRY',
        },
      );
    });

    await open('角色资产');
    await button('管理关联资产');
    await settle(6);

    const dlg = document.querySelector('[data-od-id="character-manage-related-dialog"]');
    expect(dlg).not.toBeNull();
    expect(dlg?.textContent).toContain('红漆防风手电筒');
    expect(dlg?.textContent).toContain('旧笔记本');
    expect(dlg?.textContent).toContain('林见月（声纹）');
    expect(dlg?.textContent).toContain('雾港灯塔码头');

    // Switch to 场景 tab -> only Scene entries visible
    await press(dlg?.querySelector('[data-od-id="cmr-tab-scene"]') ?? null);
    expect(dlg?.querySelector('[data-od-id="cmr-entry-we-scene-1"]')).not.toBeNull();
    expect(dlg?.querySelector('[data-od-id="cmr-entry-we-prop-1"]')).toBeNull();

    // Filter by search input within 场景 tab
    await typeInto(dlg?.querySelector('input[type="search"]') as HTMLInputElement | null, '码头');
    expect(dlg?.querySelector('[data-od-id="cmr-entry-we-scene-1"]')).not.toBeNull();
    await typeInto(dlg?.querySelector('input[type="search"]') as HTMLInputElement | null, '');

    // Switch back to 全部 and select 1 Prop, 1 Sound, and 1 Scene
    await press(dlg?.querySelector('[data-od-id="cmr-tab-all"]') ?? null);
    await press(dlg?.querySelector('[data-od-id="cmr-entry-we-prop-1"]') ?? null);
    await press(dlg?.querySelector('[data-od-id="cmr-entry-we-sound-1"]') ?? null);
    await press(dlg?.querySelector('[data-od-id="cmr-entry-we-scene-1"]') ?? null);
    expect(dlg?.textContent).toContain('已选 3 项');

    await press(dlg?.querySelector('[data-od-id="cmr-save"]') ?? null);
    await settle(10);

    expect(document.querySelector('[data-od-id="character-manage-related-dialog"]')).toBeNull();
    expect(rig.fake.api.attachAssetReference).toHaveBeenCalledWith(
      expect.objectContaining({ targetId: stateId(), assetId: 'asset-prop-cover', role: 'PROP' }),
    );
    expect(rig.fake.api.attachAssetReference).toHaveBeenCalledWith(
      expect.objectContaining({
        targetId: stateId(),
        assetId: 'asset-sound-vp',
        role: 'VOICEPRINT',
      }),
    );
    expect(rig.fake.api.attachAssetReference).toHaveBeenCalledWith(
      expect.objectContaining({
        targetId: stateId(),
        assetId: 'asset-sound-wav',
        role: 'VOICE_SAMPLE',
      }),
    );
    expect(rig.fake.api.attachAssetReference).toHaveBeenCalledWith(
      expect.objectContaining({
        targetId: stateId(),
        assetId: 'asset-scene-cover',
        role: 'BACKGROUND',
      }),
    );

    const saved = await rig.fake.api.getCharacterState({ stateId: stateId() });
    const parsedMeta = JSON.parse(saved.state.metadata ?? '{}') as {
      relatedAssetCards?: { id: string; role: string; workEntryId?: string }[];
    };
    expect(parsedMeta.relatedAssetCards?.some((c) => c.workEntryId === 'we-prop-1')).toBe(true);
    expect(parsedMeta.relatedAssetCards?.some((c) => c.workEntryId === 'we-sound-1')).toBe(true);
    expect(
      parsedMeta.relatedAssetCards?.some(
        (c) => c.workEntryId === 'we-scene-1' && c.role === 'BACKGROUND',
      ),
    ).toBe(true);

    // Re-open dialog: 3 items pre-checked; uncheck Scene and save to remove
    await button('管理关联资产');
    await settle(6);
    const dlg2 = document.querySelector('[data-od-id="character-manage-related-dialog"]');
    expect(
      dlg2?.querySelector('[data-od-id="cmr-entry-we-prop-1"]')?.getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      dlg2?.querySelector('[data-od-id="cmr-entry-we-sound-1"]')?.getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      dlg2?.querySelector('[data-od-id="cmr-entry-we-scene-1"]')?.getAttribute('aria-checked'),
    ).toBe('true');

    await press(dlg2?.querySelector('[data-od-id="cmr-entry-we-scene-1"]') ?? null);
    expect(dlg2?.textContent).toContain('已选 2 项');
    await press(dlg2?.querySelector('[data-od-id="cmr-save"]') ?? null);
    await settle(10);

    const afterRemove = await rig.fake.api.getCharacterState({ stateId: stateId() });
    const parsedAfter = JSON.parse(afterRemove.state.metadata ?? '{}') as {
      relatedAssetCards?: { workEntryId?: string }[];
    };
    expect(parsedAfter.relatedAssetCards?.some((c) => c.workEntryId === 'we-scene-1')).toBe(false);
    expect(parsedAfter.relatedAssetCards?.some((c) => c.workEntryId === 'we-prop-1')).toBe(true);
    expect(rig.fake.api.detachAssetReference).toHaveBeenCalled();
  });

  it('auto-matches unbound PROP cards against work-entry cover images via listWorkEntries(limit <= 100)', async () => {
    await rig.mount((fake) => {
      seed(fake);
      const workId = fake.works[0]?.storyId ?? '';
      fake.seedAsset('asset-keychain', '黄铜大门钥匙串.png');
      fake.workEntries.push({
        id: 'we-keychain',
        projectId: 'p-1',
        workId,
        libraryKey: 'PROP',
        categoryPath: ['随身物品'],
        name: '老周的黄铜大门钥匙串',
        description: '三十余把老式黄铜钥匙',
        fields: {},
        tags: [],
        createdAt: '2026-10-21T00:00:00.000Z',
        updatedAt: '2026-10-21T00:00:00.000Z',
      });
      fake.references.push({
        referenceId: 'we-ref-keychain',
        assetId: 'asset-keychain',
        role: 'COVER',
        targetId: 'we-keychain',
        targetType: 'WORK_ENTRY',
      });
      const existing = fake.states.get(fake.characters[0]!.defaultStateId)!;
      fake.states.set(existing.id, {
        ...existing,
        metadata: JSON.stringify({
          relatedAssetCards: [
            {
              id: 'item',
              role: 'PROP',
              referenceId: null,
              label: '黄铜大门钥匙串与旧蒲扇',
              notes: '三十余把老式黄铜钥匙穿在粗铜环上',
            },
          ],
        }),
      });
    });

    await open('角色资产');
    await settle(6);

    const card = u3().querySelector('.character-related-card[data-role="PROP"]');
    expect(card?.textContent).toContain('道具库关联');
    expect(card?.querySelector('img')?.getAttribute('src')).toBe('blob:character-picture');

    // Auto-matched (unbound) entry must NOT appear pre-checked inside 管理关联资产
    await button('管理关联资产');
    await settle(6);
    const manageDlg = document.querySelector('[data-od-id="character-manage-related-dialog"]');
    expect(manageDlg).not.toBeNull();
    expect(
      manageDlg?.querySelector('[data-od-id="cmr-entry-we-keychain"]')?.getAttribute('aria-checked'),
    ).toBe('false');
    await press(manageDlg?.querySelector('[data-od-id="cmr-entry-we-keychain"]') ?? null);
    await press(manageDlg?.querySelector('[data-od-id="cmr-save"]') ?? null);
    await settle(10);

    // Explicitly confirming an auto-matched card upgrades it in place instead of duplicating
    expect(u3().querySelectorAll('.character-related-card[data-role="PROP"]')).toHaveLength(1);
    const savedAfterConfirm = await rig.fake.api.getCharacterState({ stateId: stateId() });
    const parsedConfirm = JSON.parse(savedAfterConfirm.state.metadata ?? '{}') as {
      relatedAssetCards?: { workEntryId?: string; referenceId?: string | null }[];
    };
    expect(parsedConfirm.relatedAssetCards).toHaveLength(1);
    expect(parsedConfirm.relatedAssetCards?.[0]?.workEntryId).toBe('we-keychain');
    expect(parsedConfirm.relatedAssetCards?.[0]?.referenceId).toBeTruthy();
  });

  it('keeps OUTFIT_DETAIL cards on the character look sheet instead of stealing unrelated PROP entries', async () => {
    await rig.mount((fake) => {
      seed(fake);
      const workId = fake.works[0]?.storyId ?? '';
      fake.seedAsset('asset-sheet', '林见月四视图.png');
      fake.references.push({
        referenceId: 'ref-sheet',
        assetId: 'asset-sheet',
        role: 'TURNAROUND',
        targetId: fake.characters[0]!.defaultStateId,
      });
      fake.seedAsset('asset-ebike', '外卖电瓶车.png');
      fake.workEntries.push({
        id: 'we-ebike',
        projectId: 'p-1',
        workId,
        libraryKey: 'PROP',
        categoryPath: ['交通'],
        name: '赵小满的叠齐白衬衫与外卖电瓶车（含U型锁）',
        description: '纯白长袖衬衫与外卖电动车',
        fields: { ownerOrLocation: '赵小满（103室）' },
        tags: [],
        createdAt: '2026-10-21T00:00:00.000Z',
        updatedAt: '2026-10-21T00:00:00.000Z',
      });
      fake.references.push({
        referenceId: 'we-ref-ebike',
        assetId: 'asset-ebike',
        role: 'COVER',
        targetId: 'we-ebike',
        targetType: 'WORK_ENTRY',
      });
      const existing = fake.states.get(fake.characters[0]!.defaultStateId)!;
      fake.states.set(existing.id, {
        ...existing,
        metadata: JSON.stringify({
          relatedAssetCards: [
            {
              id: 'clothing',
              role: 'OUTFIT_DETAIL',
              referenceId: null,
              label: '修身白衬衫与西装裤',
              notes: '职场采访穿着的白衬衫',
            },
          ],
        }),
      });
    });

    await open('角色资产');
    await settle(6);

    const card = u3().querySelector('.character-related-card[data-role="OUTFIT_DETAIL"]');
    expect(card?.textContent).toContain('来自当前造型四视图');
    expect(card?.textContent).not.toContain('电瓶车');
  });
});

describe('角色库 特征行为', () => {
  it('reads FACS AU codes only from the expression’s own composition', () => {
    expect(auCodesOf(undefined)).toEqual([]);
    expect(auCodesOf({ facsCompositionJson: '[{"auNumber":"4"},{"au":12},"6"]' } as never)).toEqual(
      ['4', '12', '6'],
    );
    expect(auCodesOf({ facsCompositionJson: '{"aus":[{"auNumber":"1"}]}' } as never)).toEqual([
      '1',
    ]);
    expect(auCodesOf({ facsCompositionJson: 'not json' } as never)).toEqual([]);
    expect(auCodesOf({ facsCompositionJson: '{"x":1}' } as never)).toEqual([]);
  });

  it('shows three separated authoring flows: modal for signature sequences and inline cards for habits and micro-expressions', async () => {
    await rig.mount((fake) => {
      seed(fake);
      const characterId = fake.characters[0]?.id ?? '';
      // Add a second state (post-transformation look) on the character
      void fake.api.createCharacterState({
        characterId,
        name: '炎龙铠甲形态',
      });
    });
    await open('特征行为');
    await settle();
    expect(u3().querySelector('[data-od-id="behavior-add"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="behavior-group-signature"]')).not.toBeNull();
    expect(u3().querySelector('[data-od-id="behavior-group-habit"]')).not.toBeNull();
    expect(u3().querySelector('[data-od-id="behavior-group-expression"]')).not.toBeNull();

    // 1. Signature sequence uses its dedicated beat-choreography modal (no type switcher)
    await press(u3().querySelector('[data-od-id="behavior-add-signature"]'));
    await settle();
    const sigDlg = document.querySelector('[data-od-id="signature-sequence-dialog"]')!;
    expect(sigDlg).not.toBeNull();
    expect(sigDlg.querySelector('[aria-label="行为类型"]')).toBeNull();
    await typeInto(document.querySelector('#sig-name'), '炎龙铠甲变身');
    await typeInto(document.querySelector('#sig-triggers'), '变身, 召唤铠甲');
    await typeInto(document.querySelector('#sig-context'), '危机时刻');
    await typeInto(document.querySelector('[aria-label="第1拍标题"]'), '亮出召唤器');
    await typeInto(
      document.querySelector('[aria-label="第1拍动作细节"]'),
      '右手抬至胸前激活炎龙召唤器，火晶石旋转发光',
    );
    await typeInto(document.querySelector('[aria-label="第1拍镜头特效"]'), '特写推镜，火星四溅');

    // Synthesize video prompt from beats
    await press(byText(document, '.dialog button', '由分拍合成提示词'));
    const videoPromptInput = document.querySelector<HTMLTextAreaElement>('#sig-video-prompt');
    expect(videoPromptInput?.value).toContain('第1拍 · 亮出召唤器');
    expect(videoPromptInput?.value).toContain('炎龙召唤器');

    // Link target transformation look
    const armorOption = [
      ...(document.querySelectorAll('#sig-target-state option') as NodeListOf<HTMLOptionElement>),
    ].find((o) => o.textContent === '炎龙铠甲形态');
    expect(armorOption).toBeDefined();
    await selectOption(document.querySelector('#sig-target-state'), armorOption!.value);

    await dialogButton('保存');
    await settle();

    const sigGroup = u3().querySelector('[data-od-id="behavior-group-signature"]')!;
    expect(sigGroup.textContent).toContain('炎龙铠甲变身');
    expect(sigGroup.textContent).toContain('变身');
    expect(sigGroup.textContent).toContain('召唤铠甲');
    expect([...sigGroup.querySelectorAll('.char-beh-trigger-chip')].map((el) => el.textContent)).toEqual(
      ['变身', '召唤铠甲'],
    );
    expect(sigGroup.textContent).toContain('变身 → 炎龙铠甲形态');
    expect(sigGroup.textContent).toContain('亮出召唤器');

    // Deposit signature sequence into current work library
    await press(byText(sigGroup, 'button', '存入本作品库'));
    await settle();
    expect(rig.fake.workEntries).toHaveLength(1);
    expect(rig.fake.workEntries[0]).toMatchObject({
      libraryKey: 'ACTION',
      name: '炎龙铠甲变身',
      tags: ['变身', '召唤铠甲'],
    });
    expect(rig.fake.workEntries[0]?.fields['triggers']).toBe('变身，召唤铠甲');
    expect(rig.fake.workEntries[0]?.fields['beatsJson']).toContain('亮出召唤器');
    expect(sigGroup.textContent).toContain('已存入本作品库');

    // 2. Habitual small action uses lightweight inline form (no beats, no target state)
    await press(u3().querySelector('[data-od-id="behavior-add-habit"]'));
    await settle();
    const habitForm = u3().querySelector('[data-od-id="habit-inline-form"]')!;
    expect(habitForm).not.toBeNull();
    expect(habitForm.querySelector('#sig-target-state')).toBeNull();
    expect(habitForm.querySelector('[aria-label="第1拍标题"]')).toBeNull();
    await typeInto(habitForm.querySelector('[aria-label="习惯动作名称"]'), '思考时推眼镜');
    await typeInto(habitForm.querySelector('[aria-label="习惯动作情境"]'), '遇到疑点或准备反驳前');
    await press(byText(habitForm, 'button', '保存'));
    await settle();

    const habitGroup = u3().querySelector('[data-od-id="behavior-group-habit"]')!;
    expect(habitGroup.textContent).toContain('思考时推眼镜');
    expect(habitGroup.textContent).toContain('遇到疑点或准备反驳前');

    // 3. Subconscious micro-expression uses its own inline form and supports inline edit
    await press(u3().querySelector('[data-od-id="behavior-add-expression"]'));
    await settle();
    const exprForm = u3().querySelector('[data-od-id="expression-inline-form"]')!;
    expect(exprForm).not.toBeNull();
    expect(exprForm.querySelector('#sig-target-state')).toBeNull();
    expect(exprForm.querySelector('[aria-label="第1拍标题"]')).toBeNull();
    await typeInto(exprForm.querySelector('[aria-label="微表情名称"]'), '单边挑眉冷笑');
    await typeInto(exprForm.querySelector('[aria-label="微表情触发情绪"]'), '察觉对方说谎');
    await press(byText(exprForm, 'button', '保存'));
    await settle();

    const exprGroup = u3().querySelector('[data-od-id="behavior-group-expression"]')!;
    expect(exprGroup.textContent).toContain('单边挑眉冷笑');

    await press(exprGroup.querySelector('[aria-label="编辑 单边挑眉冷笑"]'));
    await settle();
    const editExprForm = exprGroup.querySelector('[data-od-id="expression-inline-form"]')!;
    expect(editExprForm).not.toBeNull();
    await press(byText(editExprForm, 'button', '取消'));
    await settle();
  });

  it('imports behaviors from 本作品库 and 通用总库 via BehaviorImportDialog', async () => {
    await rig.mount((fake) => {
      seed(fake);
      const work = fake.works[0];
      if (work) {
        fake.workEntries.push({
          id: 'we-sig-1',
          projectId: 'p-1',
          workId: work.storyId,
          libraryKey: 'ACTION',
          categoryPath: ['招牌动作'],
          name: '烈焰斩起手',
          description: '双手握剑自右下向左上劈斩并迸发烈焰弧光',
          fields: {
            triggers: '烈焰斩',
            promptDescription: '双手握炎龙烈焰剑斜斩并爆出半月形火浪',
          },
          tags: ['烈焰斩'],
          createdAt: '',
          updatedAt: '',
        });
      }
    });
    await open('特征行为');
    await settle();

    await press(u3().querySelector('[data-od-id="behavior-import"]'));
    await settle();
    const dlg = document.querySelector('[data-od-id="behavior-import-dialog"]')!;
    expect(dlg.textContent).toContain('本作品库 · 1');
    expect(dlg.textContent).toContain('烈焰斩起手');

    // Import from 本作品库 directly
    await press(dlg.querySelector('.char-beh-import-row .btn-primary'));
    await settle();
    expect(u3().textContent).toContain('烈焰斩起手');

    // Open again and switch to 通用总库 tab
    await press(u3().querySelector('[data-od-id="behavior-import"]'));
    await settle();
    const dlg2 = document.querySelector('[data-od-id="behavior-import-dialog"]')!;
    await press(byText(dlg2, '[role="tab"]', '通用总库'));
    await settle();
    expect(dlg2.textContent).toContain('转动录音笔');
    const targetRow = [...dlg2.querySelectorAll('.char-beh-import-row')].find((row) =>
      row.textContent?.includes('转动录音笔'),
    );
    await press(targetRow?.querySelector('.btn-primary'));
    await settle();
    expect(u3().querySelector('[data-od-id="behavior-group-habit"]')?.textContent).toContain(
      '转动录音笔',
    );
  });

  it('seamlessly displays and manages legacy expression bindings and action links without data loss', async () => {
    await rig.mount(seed);
    const characterId = rig.fake.characters[0]?.id ?? '';
    rig.fake.bindings.push({
      id: 'b-edit',
      characterId,
      expressionId: 'x-1',
      referenceRole: 'EMOTION',
      isDefault: 0,
      syncState: 'UPDATE_AVAILABLE',
      notes: '审讯对峙时压低眉峰',
    });
    await rig.fake.api.updateCharacterState({
      projectId: 'p-1',
      stateId: stateId(),
      actionLinks: {
        add: [
          {
            actionId: 'a-2',
            name: '转动录音笔',
            category: '手部',
            bodyRegion: '手腕',
            promptDescription: '拇指轻拨录音笔金属尾帽',
          },
        ],
      },
    });

    await open('特征行为');
    await settle();

    // Legacy action link renders in Group 2
    const habitGroup = u3().querySelector('[data-od-id="behavior-group-habit"]')!;
    expect(habitGroup.textContent).toContain('转动录音笔');
    expect(habitGroup.textContent).toContain('拇指轻拨录音笔金属尾帽');

    // Legacy expression binding renders in Group 3 with AU chips + default button + sync button
    const exprGroup = u3().querySelector('[data-od-id="behavior-group-expression"]')!;
    expect(exprGroup.textContent).toContain('警觉');
    expect(exprGroup.textContent).toContain('AU4');
    expect(exprGroup.textContent).toContain('AU5');

    await press(byText(exprGroup, 'button', '设为默认'));
    await settle();
    expect(rig.fake.api.setCharacterDefaultExpression).toHaveBeenCalledWith({
      characterId,
      referenceId: 'b-edit',
    });

    await press(byText(exprGroup, 'button', '同步表情库更新'));
    await settle();
    expect(rig.fake.api.refreshCharacterExpressionSync).toHaveBeenCalledWith({
      referenceId: 'b-edit',
    });

    // Header sync check still works cleanly
    await press(u3().querySelector('.chead [data-act="sync"]'));
    await settle();
    expect(document.body.textContent).toContain('表情已是最新');
  });

  it('uses behavior-first look bindings without header StateLookSelect and auto-inherits FROM_TIMELINE to future looks', async () => {
    let injuredStateId = '';
    let defaultStateId = '';
    await rig.mount(async (fake) => {
      seed(fake);
      const character = fake.characters[0]!;
      defaultStateId = character.defaultStateId;
      const base = fake.states.get(defaultStateId);
      if (base) fake.states.set(defaultStateId, { ...base, ageLabel: '25岁' });
      const created = await fake.api.createCharacterState({
        characterId: character.id,
        name: '断腿术后态',
      });
      injuredStateId = created.state.id;
      const injured = fake.states.get(injuredStateId);
      if (injured) fake.states.set(injuredStateId, { ...injured, ageLabel: '26岁' });
    });

    await open('特征行为');
    await settle();

    // Behavior-first header: no top look-switcher select locking the tab; filter bar appears instead
    expect(u3().querySelector('[data-od-id="behavior-look-select"]')).toBeNull();
    expect(u3().querySelector('[data-od-id="behavior-look-filter"]')).not.toBeNull();

    // Author an innate habit (ALL looks)
    await press(u3().querySelector('[data-od-id="behavior-add-habit"]'));
    await settle();
    const innateForm = u3().querySelector('[data-od-id="habit-inline-form"]')!;
    await typeInto(innateForm.querySelector('[aria-label="习惯动作名称"]'), '天生搓指思考');
    await press(byText(innateForm, 'button', '保存'));
    await settle();

    // Author a timeline-inherited habit anchored from 断腿术后态
    await press(u3().querySelector('[data-od-id="behavior-add-habit"]'));
    await settle();
    const limpForm = u3().querySelector('[data-od-id="habit-inline-form"]')!;
    await typeInto(limpForm.querySelector('[aria-label="习惯动作名称"]'), '右腿跛行步态');
    await press(limpForm.querySelector('[aria-label="常驻习惯"]'));
    await press(limpForm.querySelector('[data-od-id="scope-mode-timeline"]'));
    await settle();

    await selectOption(
      limpForm.querySelector('[data-od-id="scope-timeline-anchor"]'),
      `state:${injuredStateId}`,
    );
    await settle();

    const preview = limpForm.querySelector('[data-od-id="scope-timeline-preview"]')!;
    expect(preview.textContent).toContain('断腿术后态');
    expect(preview.textContent).toContain('后续新增形象自动继承');

    await press(byText(limpForm, 'button', '保存'));
    await settle();

    // Filter by pre-injury default look -> innate habit shown, limp habit excluded
    await press(u3().querySelector(`[data-od-id="behavior-filter-${defaultStateId}"]`));
    await settle();
    expect(u3().textContent).toContain('天生搓指思考');
    expect(u3().textContent).not.toContain('右腿跛行步态');

    // Filter by injured look -> both shown
    await press(u3().querySelector(`[data-od-id="behavior-filter-${injuredStateId}"]`));
    await settle();
    expect(u3().textContent).toContain('天生搓指思考');
    expect(u3().textContent).toContain('右腿跛行步态');

    // Now add a brand-new future look later -> FROM_TIMELINE behavior auto-binds it!
    const createdFuture = await rig.fake.api.createCharacterState({
      characterId: rig.fake.characters[0]!.id,
      name: '康复冬装',
    });
    const futureId = createdFuture.state.id;
    await press(u3().querySelector('.chead [data-act="sync"]'));
    await settle(6);

    await press(u3().querySelector(`[data-od-id="behavior-filter-${futureId}"]`));
    await settle();
    expect(u3().textContent).toContain('右腿跛行步态');
    expect(u3().textContent).toContain('天生搓指思考');
  });

  it('aggregates legacy non-default state behaviors as SPECIFIC bindings and deletes cleanly without resurrection', async () => {
    let defaultStateId = '';
    let rainStateId = '';
    await rig.mount(async (fake) => {
      seed(fake);
      const character = fake.characters[0]!;
      defaultStateId = character.defaultStateId;
      const rain = await fake.api.createCharacterState({
        characterId: character.id,
        name: '雨夜防风装',
      });
      rainStateId = rain.state.id;
      await fake.api.updateCharacterState({
        stateId: rainStateId,
        metadata: JSON.stringify({
          characterBehaviors: [
            {
              id: 'beh-legacy-rain',
              kind: 'HABIT_ACTION',
              name: '雨夜攥紧伞柄',
              triggers: ['打伞'],
              videoPrompt: '右手戴手套紧攥黑色长柄伞骨边缘',
            },
          ],
        }),
      });
    });

    await open('特征行为');
    await settle();

    // Shown in unified library scoped to 雨夜防风装
    const scopeStrip = u3().querySelector('[data-od-id="behavior-scope-beh-legacy-rain"]')!;
    expect(scopeStrip).not.toBeNull();
    expect(scopeStrip.textContent).toContain('雨夜防风装');

    // Hidden when filtering by default look, shown when filtering by 雨夜防风装
    await press(u3().querySelector(`[data-od-id="behavior-filter-${defaultStateId}"]`));
    await settle();
    expect(u3().textContent).not.toContain('雨夜攥紧伞柄');

    await press(u3().querySelector(`[data-od-id="behavior-filter-${rainStateId}"]`));
    await settle();
    expect(u3().textContent).toContain('雨夜攥紧伞柄');

    // Delete and confirm non-default state legacy metadata is pruned so it stays deleted
    await press(u3().querySelector('[aria-label="删除 雨夜攥紧伞柄"]'));
    await settle();
    await dialogButton('删除');
    await settle(6);

    expect(u3().textContent).not.toContain('雨夜攥紧伞柄');
    const savedRain = await rig.fake.api.getCharacterState({ stateId: rainStateId });
    const parsedRainMeta = JSON.parse(savedRain.state.metadata ?? '{}') as {
      characterBehaviors?: unknown[];
    };
    expect(parsedRainMeta.characterBehaviors ?? []).toHaveLength(0);
  });
});

describe('角色库 角色时间线', () => {
  it('copies checked looks in order and retries only the looks that failed', async () => {
    const reuse = vi.fn();
    let retry = false;
    await rig.mount((fake) => {
      seed(fake);
      const actor = fake.characters[0]!;
      const state = fake.states.get(actor.defaultStateId)!;
      reuse.mockImplementation(async ({ sourceStateId }: { sourceStateId: string }) => {
        if (sourceStateId === 'ip-look' && !retry) throw new Error('素材暂不可用');
        const made = { ...state, id: 'reused-' + sourceStateId, name: sourceStateId === 'ip-look' ? '通用礼服' : '港口雨衣' };
        fake.states.set(made.id, made);
        return { state: made };
      });
      Object.assign(fake.api, {
        reuseCharacterLook: reuse,
        listCharacterLookReuseOptions: vi.fn(async () => ({ options: [
          { source: 'work', stateId: 'earlier-look', workTitle: '前作港湾', stateName: '港口雨衣', characterName: actor.name, preview: '青色油布' },
          { source: 'ip', stateId: 'ip-look', workTitle: '个人 IP', stateName: '通用礼服', characterName: actor.name, preview: '' },
        ] })),
      });
    });
    await open('角色时间线');
    const labels = [...u3().querySelectorAll('.look-heading button')].map((button) => button.textContent?.trim());
    expect(labels.slice(-3)).toEqual(['助手规划换装', '复用形象', '＋ 新增形象']);
    await press(byText(u3(), 'button', '复用形象'));
    const picker = document.querySelector('[data-od-id="character-look-reuse-dialog"]');
    expect(picker?.textContent).toContain('前作港湾');
    for (const checkbox of picker?.querySelectorAll('input[type="checkbox"]') ?? []) await press(checkbox);
    await dialogButton('复制形象');
    expect(reuse).toHaveBeenCalledWith({
      projectId: 'p-1', target: 'work', characterId: rig.fake.characters[0]!.id, source: 'work', sourceStateId: 'earlier-look',
    });
    expect(picker?.querySelector('[role="alert"]')?.textContent).toContain('通用礼服');
    expect(picker?.querySelectorAll('input[type="checkbox"]:disabled')).toHaveLength(1);
    retry = true;
    await dialogButton('复制形象');
    expect(reuse.mock.calls.map(([request]) => request.sourceStateId)).toEqual(['earlier-look', 'ip-look', 'ip-look']);
    expect(document.querySelector('[data-od-id="character-look-reuse-dialog"]')).toBeNull();
    expect(u3().textContent).toContain('港口雨衣');
    expect(u3().textContent).toContain('通用礼服');
  });
  it('shows the nodes in the engine’s order, or the empty state', async () => {
    await rig.mount(seed);
    const characterId = rig.fake.characters[0]?.id;
    await open('角色时间线');
    expect(u3().textContent).toContain('暂无经历节点');
    rig.fake.events.push(
      {
        id: 'e-2',
        projectId: 'p-1',
        eventType: 'LIFE_EVENT',
        title: '追查',
        description: '与陆沉舟结盟',
        storyTimeLabel: '第 3 集',
        exactDate: null,
        orderIndex: 2,
        metadata: null,
        createdAt: '',
        updatedAt: '',
        characterIds: [characterId ?? ''],
      },
      {
        id: 'e-1',
        projectId: 'p-1',
        eventType: 'LIFE_EVENT',
        title: '警觉',
        description: null,
        storyTimeLabel: '第 1 集',
        exactDate: null,
        orderIndex: 1,
        metadata: null,
        createdAt: '',
        updatedAt: '',
        characterIds: [characterId ?? ''],
      },
    );
    await press(byText(u3(), '.tab', '基础资料'));
    await press(byText(u3(), '.tab', '角色时间线'));
    await settle();
    const titles = [...u3().querySelectorAll('.tline .tn b')].map((el) => el.textContent);
    expect(titles).toEqual(['警觉', '追查']);
    expect(u3().querySelector('.tline')?.textContent).toContain('第 3 集');
  });

  it('renders Chinese labels and descriptions for AI screenplay timeline event types', async () => {
    await rig.mount(seed);
    const characterId = rig.fake.characters[0]?.id ?? '';
    const mk = (id: string, eventType: string, title: string, orderIndex: number) => ({
      id,
      projectId: 'p-1',
      eventType,
      title,
      description: `${title}详细经历说明`,
      storyTimeLabel: '第 1 集 · 开篇',
      exactDate: '2026-01-05',
      orderIndex,
      metadata: null,
      createdAt: '',
      updatedAt: '',
      characterIds: [characterId],
    });
    rig.fake.events.push(
      mk('ev-back', 'BACKSTORY', '早年积蓄受损', 1),
      mk('ev-story', 'STORY_EVENT', '首次报案受阻', 2),
      mk('ev-turn', 'TURNING_POINT', '决定联合维权', 3),
      mk('ev-climax', 'CLIMAX', '法庭当庭对质', 4),
      mk('ev-res', 'RESOLUTION', '领回血汗薪金', 5),
    );
    await open('角色时间线');
    const types = [...u3().querySelectorAll('.character-timeline-type')].map((el) => el.textContent);
    expect(types).toEqual(['前史', '剧情', '转折', '高潮', '结局']);
    expect(u3().querySelector('[data-od-id="character-timeline"]')?.textContent).toContain(
      '法庭当庭对质详细经历说明',
    );
    expect(u3().querySelector('[data-od-id="character-lifeline"]')?.textContent).not.toContain(
      'BACKSTORY',
    );
  });

  it('shows unassigned-look hint, dispatches wardrobe prompts, and renders inline scene headings + 全选未分配 in LookDialog', async () => {
    await rig.mount(async (fake) => {
      seed(fake);
      const col = fake.collections[0];
      if (!col) throw new Error('missing collection');
      if (!fake.works.some((w) => w.collectionId === col.id)) {
        fake.works.push({
          storyId: 'story-1',
          projectId: 'p-1',
          title: '雾巷旧事',
          category: 'MOVIE',
          locked: true,
          collectionId: col.id,
          inPortfolio: true,
          createdAt: '',
          updatedAt: '',
        });
      }
      const charId = fake.characters[0]?.id ?? '';
      await fake.api.createCharacterState({
        characterId: charId,
        name: '雨夜防风装',
      });
      (
        fake.api.listScriptDocuments as unknown as {
          mockResolvedValue: (val: unknown) => void;
        }
      ).mockResolvedValue({
        records: [{ id: 'doc-1', status: 'ACTIVE' }],
        total: 1,
      });
      (fake.api as unknown as { getScriptDocument: unknown }).getScriptDocument = vi.fn(
        async () => ({
          document: {
            id: 'doc-1',
            storyId: 'story-1',
            title: '主剧本',
            documentType: 'MAIN',
            status: 'ACTIVE',
          },
          blocks: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              index: 0,
              type: 'SCENE_HEADING',
              text: '第1场 内景 栖霞里天井 日（梅雨）',
              sceneId: null,
            },
            { id: 'b-1', index: 1, type: 'ACTION', text: '林见月拎着伞走进天井。', sceneId: null },
            {
              id: '22222222-2222-4222-8222-222222222222',
              index: 2,
              type: 'SCENE_HEADING',
              text: '第2场 外景 老城街角 雨夜',
              sceneId: null,
            },
            { id: 'b-2', index: 3, type: 'ACTION', text: '林见月站在路灯下。', sceneId: null },
          ],
        }),
      );
    });
    await open('角色时间线');
    expect(u3().textContent).toContain('另有 1 套形象未指定场次');

    const listener = vi.fn();
    window.addEventListener('hairuibo:assistant:compose', listener);
    try {
      await press(byText(u3(), '.script-changes-hint button', '助手规划换装'));
      expect(listener).toHaveBeenCalledOnce();
      const detail = (listener.mock.calls[0]?.[0] as CustomEvent<{ text: string }>).detail;
      expect(detail.text).toContain('writing.scriptScenes');
      expect(detail.text).toContain('metadata.sceneLooks');

      await press(byText(u3(), 'button', '全组换装'));
      expect(listener).toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener('hairuibo:assistant:compose', listener);
    }

    const altCard = [...u3().querySelectorAll('.look-card')].find((el) =>
      el.textContent?.includes('雨夜防风装'),
    );
    await press(altCard?.querySelector('summary') ?? null);
    await act(async () => {
      if (altCard instanceof HTMLDetailsElement) {
        altCard.open = true;
        altCard.dispatchEvent(new Event('toggle'));
      }
    });
    await settle(4);
    await press(byText(altCard ?? u3(), 'button', '编辑形象'));
    const scenePicker = document.querySelector('.look-scene-col');
    expect(scenePicker?.textContent).toContain('栖霞里天井 日（梅雨）');
    expect(scenePicker?.textContent).toContain('老城街角 雨夜');
    await press(byText(scenePicker!, 'button', '全选未分配'));
    expect(scenePicker?.textContent).toContain('已选 2 场');
  });
});

describe('角色库 更多操作', () => {
  it('offers rename, copy, sync and delete in the header menu', async () => {
    await rig.mount(seed);
    await open('基础资料');
    await press(u3().querySelector('.chead [aria-label="更多操作"]'));
    const items = [...document.querySelectorAll('.menu button')].map((el) => el.textContent);
    expect(items.join('|')).toContain('重命名');
    expect(items.join('|')).toContain('复制为独立副本');
    expect(items.join('|')).toContain('一键同步');
    expect(items.join('|')).toContain('删除角色');
    await act(async () => document.body.click());
  });
});
