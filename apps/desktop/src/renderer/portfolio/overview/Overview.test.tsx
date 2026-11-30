/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { FeedbackProvider } from '../../shell/FeedbackProvider';
import { byText, press, settle, typeInto } from '../../testing/dom-helpers';
import { createFakeWritingApi } from '../../writing-desk/testing/fake-writing-api';
import { GraphPane } from './GraphPane';
import { IntroPane } from './IntroPane';
import { fakeAssets } from '../../work-intro/testing/fake-poster-assets';
import { clearPictureCache } from '../../work-intro/use-work-poster';
import { OutlinePane } from './OutlinePane';
import { openInWritingDesk, workOfRoute } from './jump-to-writing';

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  clearPictureCache();
  let blobs = 0;
  URL.createObjectURL = vi.fn(() => `blob:poster-${(blobs += 1)}`);
  URL.revokeObjectURL = vi.fn();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const mount = async (element: React.ReactElement): Promise<void> => {
  await act(async () => root.render(createElement(FeedbackProvider, null, element)));
  await settle(8);
};

function fakeWithWork() {
  const fake = createFakeWritingApi({ projectId: 'p-1' });
  const work = fake.seedWork('潮汐之下', 'MOVIE', {
    logline: '观测员追寻失踪的父亲',
    synopsis: '她循着线索回到故乡。',
    genre: '悬疑',
  });
  const assets = fakeAssets();
  Object.assign(window, { hairuiboAPI: { ...fake.api, ...assets.api } });
  return { fake, work, assets };
}

describe('作品海报 (poster upload)', () => {
  const posterButton = (): HTMLButtonElement | null => host.querySelector('.poster');
  const mountIntro = async (storyId: string): Promise<void> =>
    mount(<IntroPane projectId="p-1" storyId={storyId} onOpenWriting={vi.fn()} />);

  it('uploads a picture, attaches it to the work as its POSTER and shows it', async () => {
    const { work, assets } = fakeWithWork();
    await mountIntro(work.storyId);
    expect(posterButton()?.querySelector('img')).toBeNull();
    expect(assets.api.listAssetReferences).toHaveBeenCalledWith({
      projectId: 'p-1',
      targetType: 'STORY',
      targetId: work.storyId,
      role: 'POSTER',
    });

    assets.choose({ assetId: 'a-1', type: 'IMAGE' });
    await press(posterButton());
    await settle(8);
    // the dialog offers pictures only; the picture becomes a reference of the work's Story
    expect(assets.api.importAsset).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p-1', accept: 'IMAGE' }),
    );
    expect(assets.api.attachAssetReference).toHaveBeenCalledWith({
      projectId: 'p-1',
      assetId: 'a-1',
      domainType: 'STORY',
      targetType: 'STORY',
      targetId: work.storyId,
      role: 'POSTER',
    });
    expect(posterButton()?.querySelector('img')?.getAttribute('src')).toBe('blob:poster-1');
    expect(host.querySelector('[data-od-id="work-poster-problem"]')).toBeNull();
  });

  it('shows the stored poster when the page is opened again (it persists)', async () => {
    const { work, assets } = fakeWithWork();
    await mountIntro(work.storyId);
    assets.choose({ assetId: 'a-1', type: 'IMAGE' });
    await press(posterButton());
    await settle(8);
    await act(async () => root.unmount());
    root = createRoot(host);
    await mountIntro(work.storyId);
    expect(posterButton()?.querySelector('img')).not.toBeNull();
    expect(assets.api.readAssetVersionBytes).toHaveBeenCalledWith({
      projectId: 'p-1',
      assetId: 'a-1',
      assetVersionId: 'v-a-1',
    });
  });

  it('replacing the poster attaches the new one and releases the old reference', async () => {
    const { work, assets } = fakeWithWork();
    await mountIntro(work.storyId);
    assets.choose({ assetId: 'a-1', type: 'IMAGE' });
    await press(posterButton());
    await settle(8);
    assets.choose({ assetId: 'a-2', type: 'IMAGE' });
    await press(posterButton());
    await settle(8);
    expect(assets.references.map((item) => item.assetId)).toEqual(['a-2']);
    expect(posterButton()?.querySelector('img')?.getAttribute('src')).toBe('blob:poster-2');
  });

  it('cancelling the dialog changes nothing and shows no error', async () => {
    const { work, assets } = fakeWithWork();
    await mountIntro(work.storyId);
    assets.choose('CANCEL');
    await press(posterButton());
    await settle(8);
    expect(assets.api.attachAssetReference).not.toHaveBeenCalled();
    expect(posterButton()?.querySelector('img')).toBeNull();
    expect(host.querySelector('[data-od-id="work-poster-problem"]')).toBeNull();
  });

  it('refuses a file that is not a picture and says so', async () => {
    const { work, assets } = fakeWithWork();
    await mountIntro(work.storyId);
    assets.choose({ assetId: 'a-9', type: 'VIDEO' });
    await press(posterButton());
    await settle(8);
    expect(assets.api.attachAssetReference).not.toHaveBeenCalled();
    expect(host.querySelector('[data-od-id="work-poster-problem"]')?.textContent).toContain(
      '海报需要是图片文件',
    );
  });

  it('uses the existing Asset when the same picture was imported before', async () => {
    const { work, assets } = fakeWithWork();
    await mountIntro(work.storyId);
    assets.choose({ assetId: 'a-1', type: 'IMAGE' });
    await press(posterButton());
    await settle(8);
    assets.choose('DUPLICATE');
    await press(posterButton());
    await settle(8);
    expect(assets.api.importAsset).toHaveBeenLastCalledWith({
      projectId: 'p-1',
      stagingId: 'stage-1',
      duplicateDecision: 'SKIP',
    });
    // still exactly one reference: the same picture is not attached twice
    expect(assets.references).toHaveLength(1);
  });

  it('tells the author why it did not work (for example a read-only project) and keeps the old poster', async () => {
    const { work, assets } = fakeWithWork();
    await mountIntro(work.storyId);
    assets.choose({ assetId: 'a-1', type: 'IMAGE' });
    await press(posterButton());
    await settle(8);
    assets.api.importAsset.mockRejectedValueOnce(
      new Error(
        JSON.stringify({ code: 'HAIRUIBO_ASSET_E_0001', message: '当前项目为只读，无法修改素材' }),
      ),
    );
    await press(posterButton());
    await settle(8);
    expect(host.querySelector('[data-od-id="work-poster-problem"]')?.textContent).not.toBe('');
    expect(posterButton()?.querySelector('img')).not.toBeNull();
  });
});

describe('作品简介 (the unified page, 作品集 entrance)', () => {
  const value = (label: string): HTMLInputElement | HTMLTextAreaElement | undefined =>
    [...host.querySelectorAll('.field')]
      .find((field) => field.querySelector('label')?.textContent === label)
      ?.querySelector('input, textarea') ?? undefined;

  it('has no lock notice row, and keeps 在写作台修改 at the bottom of the poster’s row, not in the 完整简介 row', async () => {
    const { work } = fakeWithWork();
    const open = vi.fn();
    await mount(<IntroPane projectId="p-1" storyId={work.storyId} onOpenWriting={open} />);
    expect(host.textContent).not.toContain('作品简介来自写作台');
    expect(host.querySelector('.note')).toBeNull();
    // the button closes the right-hand column of the poster's row: its bottom edge is the poster's bottom edge
    // (the layout is measured in the real window; here: it is the last block of that column, below the fields)
    const main = host.querySelector('.intro > .intro-main') as Element;
    expect(main.lastElementChild?.classList.contains('intro-jump')).toBe(true);
    expect(main.firstElementChild?.classList.contains('grid2')).toBe(true);
    expect(main.querySelector('.intro-jump button')?.textContent).toBe('在写作台修改');
    const row = host.querySelector('.sect-head') as Element;
    expect(row.querySelector('h2')?.textContent).toBe('完整简介');
    expect(row.querySelector('button.btn')).toBeNull();
    expect(row.querySelector('.seg')).toBeNull();
    await press(byText(host, 'button', '在写作台修改'));
    expect(open).toHaveBeenCalled();
  });

  it('has no Logline field, and leaves the stored Logline alone', async () => {
    const { fake, work } = fakeWithWork();
    await mount(<IntroPane projectId="p-1" storyId={work.storyId} onOpenWriting={vi.fn()} />);
    expect(host.querySelector('[data-bind="logline"]')).toBeNull();
    expect(host.textContent).not.toContain('Logline');
    expect(fake.api.updateStory).not.toHaveBeenCalled();
    expect(fake.stories.get(work.storyId)?.logline).toBe('观测员追寻失踪的父亲');
  });

  it('shows every story module beside the poster, filled from the stored story and profile', async () => {
    const { fake, work } = fakeWithWork();
    fake.profiles.set(work.storyId, {
      storyId: work.storyId,
      theme: '真相',
      coreConflict: '身世',
      targetDurationMinutes: 95,
      targetEpisodeCount: 3,
      targetAudience: '成年观众',
      updatedAt: '',
    });
    const stored = fake.stories.get(work.storyId);
    if (stored) stored.tone = '冷峻';
    await mount(<IntroPane projectId="p-1" storyId={work.storyId} onOpenWriting={vi.fn()} />);
    expect(value('作品名（中文）')?.value).toBe('潮汐之下');
    expect(value('类型 / 题材')?.value).toBe('悬疑');
    expect(value('基调')?.value).toBe('冷峻');
    expect(value('目标集数')?.value).toBe('3');
    expect(value('总时长（分钟）')?.value).toBe('95');
    expect(value('目标观众')?.value).toBe('成年观众');
    expect(value('主题')?.value).toBe('真相');
    expect(value('核心冲突')?.value).toBe('身世');
    expect(value('故事梗概')?.value).toBe('她循着线索回到故乡。');
    // the modules sit to the right of the poster, in the same grid
    expect(host.querySelector('.intro .poster')).not.toBeNull();
    expect(host.querySelector('.intro .grid2 [data-bind="tone"]')).not.toBeNull();
    for (const unavailable of ['作品名（English）', '状态']) {
      expect(value(unavailable)).toBeUndefined();
    }
    expect(host.querySelector<HTMLButtonElement>('.poster')?.disabled).toBe(false);
    expect(host.querySelector('.seg')).toBeNull();
  });

  it('is editable from the 作品集: a field is written to the same stored story and the save indicator follows', async () => {
    const { fake, work } = fakeWithWork();
    const status: string[] = [];
    await mount(
      <IntroPane
        projectId="p-1"
        storyId={work.storyId}
        onOpenWriting={vi.fn()}
        onSaveStatus={(next) => status.push(next)}
      />,
    );
    vi.useFakeTimers();
    await typeInto(host.querySelector('[data-bind="tone"]'), '温柔');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    vi.useRealTimers();
    await settle();
    expect(fake.api.updateStory).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: work.storyId,
      tone: '温柔',
    });
    expect(fake.stories.get(work.storyId)?.tone).toBe('温柔');
    expect(status[status.length - 1]).toBe('saved');
  });

  it('renames through the work service and tells the 作品集 to re-read its names', async () => {
    const { fake, work } = fakeWithWork();
    const renamed = vi.fn();
    await mount(
      <IntroPane
        projectId="p-1"
        storyId={work.storyId}
        onOpenWriting={vi.fn()}
        onRenamed={renamed}
      />,
    );
    await typeInto(host.querySelector('[data-bind="story|title"]'), '潮汐之下（修订）');
    await act(async () => {
      host
        .querySelector('[data-bind="story|title"]')
        ?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    await settle();
    expect(fake.api.renameWork).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: work.storyId,
      title: '潮汐之下（修订）',
    });
    expect(renamed).toHaveBeenCalled();
  });
});

describe('大纲 (read-only mirror)', () => {
  const outline = (fake: ReturnType<typeof fakeWithWork>['fake'], storyId: string): void => {
    fake.seedOutline(storyId, [
      {
        title: '第一幕 · 抵达',
        summary: '她抵达雾港',
        scenes: [{ title: '场 1 · 渡轮站 清晨', summary: '汽笛' }],
      },
      {
        title: '第二幕 · 追查',
        summary: '线索浮现',
        scenes: [{ title: '场 2 · 档案馆 夜', summary: '翻档案' }],
      },
    ]);
  };

  it('lists acts and scenes, searches, and collapses', async () => {
    const { fake, work } = fakeWithWork();
    outline(fake, work.storyId);
    await mount(<OutlinePane projectId="p-1" storyId={work.storyId} unit="幕" onJump={vi.fn()} />);
    const titles = (): string[] =>
      [...host.querySelectorAll('.ol-row .ttl')].map((el) => el.textContent ?? '');
    expect(titles()).toEqual([
      '第一幕 · 抵达',
      '场 1 · 渡轮站 清晨',
      '第二幕 · 追查',
      '场 2 · 档案馆 夜',
    ]);
    expect(host.textContent).toContain('大纲只读，来自写作台');
    await typeInto(host.querySelector('input[aria-label="搜索大纲"]'), '档案');
    expect(titles()).toEqual(['第二幕 · 追查', '场 2 · 档案馆 夜']);
    await typeInto(host.querySelector('input[aria-label="搜索大纲"]'), '');
    await press(byText(host, 'button', '折叠全部'));
    expect(titles()).toEqual(['第一幕 · 抵达', '第二幕 · 追查']);
    await press(byText(host, 'button', '展开全部'));
    expect(titles()).toHaveLength(4);
  });

  it('跳转修改 names the node it was clicked on', async () => {
    const { fake, work } = fakeWithWork();
    outline(fake, work.storyId);
    const jump = vi.fn();
    await mount(<OutlinePane projectId="p-1" storyId={work.storyId} unit="幕" onJump={jump} />);
    await press(host.querySelectorAll('.ol-row .go')[1]);
    expect(jump).toHaveBeenCalledWith(fake.scenes[0]?.id);
  });

  it('says so when the work has no outline', async () => {
    const { work } = fakeWithWork();
    await mount(<OutlinePane projectId="p-1" storyId={work.storyId} unit="集" onJump={vi.fn()} />);
    expect(host.textContent).toContain('该作品暂无大纲');
  });
});

describe('角色关系图 (relations of the 角色库)', () => {
  const relation = (
    id: string,
    from: string,
    fromName: string,
    to: string,
    toName: string,
    label: string,
    tone: string,
  ) => ({
    id,
    projectId: 'p-1',
    fromCharacterId: from,
    fromName,
    toCharacterId: to,
    toName,
    label,
    tone,
    note: null as string | null,
    createdAt: '',
    updatedAt: '',
  });
  const withRelations = (records: ReturnType<typeof relation>[]): { storyId: string } => {
    const { work } = fakeWithWork();
    const names = new Map(
      records.flatMap((edge) => [
        [edge.fromCharacterId, edge.fromName] as const,
        [edge.toCharacterId, edge.toName] as const,
      ]),
    );
    Object.assign(window.hairuiboAPI, {
      listCharacterRelations: vi.fn(async () => ({ records })),
      listStoryCast: vi.fn(async () => ({
        records: [...names].map(([characterId, name]) => ({ characterId, name })),
      })),
    });
    return { storyId: work.storyId };
  };

  it('draws every related character and relation, filters by tone and by search', async () => {
    const { storyId } = withRelations([
      relation('r1', 'c-1', '林见月', 'c-2', '陆沉舟', '同盟', 'POSITIVE'),
      relation('r2', 'c-1', '林见月', 'c-3', '周叙', '对立', 'NEGATIVE'),
    ]);
    await mount(<GraphPane projectId="p-1" storyId={storyId} />);
    expect(
      [...host.querySelectorAll('[data-node]')].map((el) => el.getAttribute('data-node')),
    ).toEqual(expect.arrayContaining(['林见月', '陆沉舟', '周叙']));
    expect(host.querySelectorAll('[data-edge]')).toHaveLength(2);

    await press(host.querySelector('[data-od-id="graph-filter-trigger"]'));
    await press(byText(host, '.rg-filter', '对立'));
    expect(host.querySelectorAll('[data-edge]')).toHaveLength(1);
    expect(host.querySelector('[data-od-id="graph-filter-trigger"]')?.textContent).toContain(
      '筛选 · 1',
    );
    await press(byText(host, '.rg-filter', '对立'));
    await press(host.querySelector('[data-od-id="graph-filter-trigger"]'));

    await typeInto(host.querySelector('input[aria-label="搜索关系图"]'), '周叙');
    expect(host.textContent).toContain('匹配 1 位人物');
    expect(host.querySelector('[data-node="陆沉舟"]')?.classList.contains('dim')).toBe(true);
    expect(host.querySelector('[data-node="周叙"]')?.classList.contains('dim')).toBe(false);
  });

  it('switches from 2D to 3D with the same selection, faction and tone filter', async () => {
    const { storyId } = withRelations([
      { ...relation('r1', 'c-1', '林见月', 'c-2', '陆沉舟', '同盟', 'POSITIVE'), note: '交换线索' },
      relation('r2', 'c-2', '陆沉舟', 'c-1', '林见月', '嫌疑', 'NEGATIVE'),
      relation('r3', 'c-3', '周叙', 'c-1', '林见月', '旧识', 'NEUTRAL'),
    ]);
    Object.assign(window.hairuiboAPI, {
      listWritingWorld: vi.fn(async () => ({
        records: [{ id: 'f-1', title: '调查组', links: [{ characterId: 'c-1' }] }],
      })),
    });
    await mount(<GraphPane projectId="p-1" storyId={storyId} />);
    await press(host.querySelector('[data-od-id="graph-filter-trigger"]'));
    await press(byText(host, '.rg-filter', '对立'));
    await press(host.querySelector('[data-od-id="graph-filter-trigger"]'));
    await press(host.querySelector('[data-node="林见月"]'));
    expect(host.querySelector('.rg-details h3')?.textContent).toBe('林见月');
    expect(host.querySelector('.rg-details')?.textContent).toContain('交换线索');
    expect(host.querySelector('.rg-details [aria-label="来自 周叙"]')).not.toBeNull();
    expect(host.querySelector('[data-faction="调查组"]')).not.toBeNull();
    expect(host.querySelector('.rg-breadcrumb')?.textContent).toContain('林见月');

    const before = host.querySelector('[data-node="陆沉舟"]')?.getAttribute('transform');
    await press(host.querySelector('[data-od-id="graph-view-trigger"]'));
    const three = byText(host, '.seg button', '3D') as HTMLButtonElement;
    expect(three.disabled).toBe(false);
    await press(three);
    expect(three.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('svg[aria-label="3D 角色关系图"]')).not.toBeNull();
    expect(host.querySelector('[data-node="陆沉舟"]')?.getAttribute('transform')).not.toBe(before);
    expect(host.querySelector('.rg-details h3')?.textContent).toBe('林见月');
    expect(host.querySelector('[data-edge="嫌疑"]')).toBeNull();
    expect(host.querySelector('[data-faction="调查组"]')).not.toBeNull();
    await press(host.querySelector('.rg-details [aria-label="指向 陆沉舟"]'));
    expect(host.querySelector('.rg-details h3')?.textContent).toBe('陆沉舟');

    await press(byText(host, '.seg button', '2D'));
    expect(host.querySelector('svg[aria-label="2D 角色关系图"]')).not.toBeNull();
    expect(host.querySelector('.rg-details h3')?.textContent).toBe('陆沉舟');
  });

  it('tells users where to add relations when the graph is empty', async () => {
    const { storyId } = withRelations([]);
    await mount(<GraphPane projectId="p-1" storyId={storyId} />);
    expect(host.textContent).toContain('还没有人物关系');
    expect(host.textContent).toContain('在角色库添加人物关系');
  });

  it('supports in-graph bidirectional relation creation, edge inspection, edit, and delete', async () => {
    const { storyId } = withRelations([
      relation('r1', 'c-1', '林见月', 'c-2', '陆沉舟', '同盟', 'POSITIVE'),
    ]);
    const createCharacterRelation = vi.fn(async (req: Record<string, unknown>) => ({
      id: `new-${String(req['fromCharacterId'])}`,
      projectId: 'p-1',
      fromCharacterId: req['fromCharacterId'],
      fromName:
        req['fromCharacterId'] === 'c-1'
          ? '林见月'
          : req['fromCharacterId'] === 'c-2'
            ? '陆沉舟'
            : '周叙',
      toCharacterId: req['toCharacterId'],
      toName:
        req['toCharacterId'] === 'c-1'
          ? '林见月'
          : req['toCharacterId'] === 'c-2'
            ? '陆沉舟'
            : '周叙',
      label: req['label'],
      tone: req['tone'],
      note: req['note'] ?? null,
      createdAt: '',
      updatedAt: '',
    }));
    const updateCharacterRelation = vi.fn(async (req: Record<string, unknown>) => ({
      ...relation(
        'r1',
        'c-1',
        '林见月',
        'c-2',
        '陆沉舟',
        String(req['label']),
        String(req['tone']),
      ),
      note: (req['note'] as string | null) ?? null,
    }));
    const deleteCharacterRelation = vi.fn(async () => ({ removed: true }));
    Object.assign(window.hairuiboAPI, {
      listStoryCast: vi.fn(async () => ({ records: [] })),
      listWorks: vi.fn(async () => ({
        records: [{ storyId, collectionId: 'col-1', category: 'MOVIE' }],
      })),
      listCharactersByProject: vi.fn(async () => ({
        records: [
          {
            id: 'c-1',
            name: '林见月',
            collectionId: 'col-1',
            roleLabel: '主角',
            defaultStateId: 'st-1',
          },
          {
            id: 'c-2',
            name: '陆沉舟',
            collectionId: 'col-1',
            roleLabel: '反派',
            defaultStateId: 'st-2',
          },
          {
            id: 'c-3',
            name: '周叙',
            collectionId: 'col-1',
            roleLabel: '配角',
            defaultStateId: 'st-3',
          },
        ],
      })),
      createCharacterRelation,
      updateCharacterRelation,
      deleteCharacterRelation,
    });

    await mount(<GraphPane projectId="p-1" storyId={storyId} />);
    // Isolated character 周叙 renders inside the bottom tray when 含未连线 is active
    expect(
      host.querySelector('[data-od-id="graph-unlinked-tray"] [data-node="周叙"]'),
    ).not.toBeNull();

    // Open Edge Inspector by clicking an edge
    await press(host.querySelector('[data-edge="同盟"]'));
    expect(host.querySelector('.rg-details')?.textContent).toContain('起点：林见月');
    expect(host.querySelector('.rg-details')?.textContent).toContain('目标：陆沉舟');

    // Open in-graph Create Dialog & verify existing relation hint + bidirectional preview
    await press(host.querySelector('[data-od-id="graph-add-relation"]'));
    const dlg = document.querySelector('[data-od-id="relation-editor-dialog"]')!;
    expect(dlg).not.toBeNull();
    expect(dlg.querySelector('.rg-existing-hint')?.textContent).toContain('同盟');
    await press(byText(dlg, '.rg-preset-chip', '宿敌'));
    expect(
      dlg.querySelector('.rg-tone-btn[data-tone="NEGATIVE"]')?.getAttribute('aria-pressed'),
    ).toBe('true');
    const biCheck = dlg.querySelector<HTMLInputElement>('.rg-check-row input[type="checkbox"]')!;
    await act(async () => biCheck.click());
    expect(dlg.querySelector('.rg-bi-preview')?.textContent).toContain('宿敌');
    await press(byText(dlg, 'button', '添加'));
    await settle(8);
    expect(createCharacterRelation).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ label: '宿敌', reverseLabel: '宿敌', tone: 'NEGATIVE' }),
    );

    // Switch layout mode to 力导向 via 视图 popover
    await press(host.querySelector('[data-od-id="graph-view-trigger"]'));
    await press(byText(host, '.rg-layout-seg button', '力导向'));
    expect(byText(host, '.rg-layout-seg button', '力导向')?.getAttribute('aria-pressed')).toBe(
      'true',
    );
    await press(host.querySelector('[data-od-id="graph-view-trigger"]'));

    // Delete via Node Inspector
    await press(host.querySelector('[data-node="林见月"]'));
    await press(host.querySelector('.rg-details [aria-label="删除关系 同盟"]'));
    const confirmDlg = [...document.querySelectorAll('[role="dialog"]')].at(-1)!;
    await press(byText(confirmDlg, 'button', '删除'));
    await settle(8);
    expect(deleteCharacterRelation).toHaveBeenCalledWith({ projectId: 'p-1', relationId: 'r1' });
  });

  it('merges bidirectional edges visually and shows both directions inside the drawer', async () => {
    const { storyId } = withRelations([
      relation('r1', 'c-1', '林见月', 'c-2', '陆沉舟', '师父', 'POSITIVE'),
      relation('r2', 'c-2', '陆沉舟', 'c-1', '林见月', '徒弟', 'POSITIVE'),
    ]);
    await mount(<GraphPane projectId="p-1" storyId={storyId} />);
    expect(host.querySelectorAll('[data-edge]')).toHaveLength(1);
    await press(host.querySelector('[data-edge="师父"]'));
    expect(host.querySelector('.rg-drawer.is-open')).not.toBeNull();
    expect(host.querySelector('.rg-details')?.textContent).toContain('双向关系详情');
    expect(host.querySelector('.rg-details')?.textContent).toContain('师父');
    expect(host.querySelector('.rg-details')?.textContent).toContain('徒弟');
    await press(host.querySelector('.rg-bc-close'));
    expect(host.querySelector('.rg-drawer.is-open')).toBeNull();
  });

  it('keeps the unlinked tray inside the exact work collection when the cast is unavailable', async () => {
    const { storyId } = withRelations([
      relation('r1', 'c-1', '林见月', 'c-2', '陆沉舟', '同盟', 'POSITIVE'),
    ]);
    Object.assign(window.hairuiboAPI, {
      listStoryCast: vi.fn(async () => {
        throw new Error('cast unavailable');
      }),
      listWorks: vi.fn(async () => ({
        records: [{ storyId, collectionId: 'current', category: 'MOVIE' }],
      })),
      listCharacterCollections: vi.fn(async () => ({
        collections: [
          { id: 'current', platform: 'MOVIE' },
          { id: 'other-film', platform: 'MOVIE' },
          { id: 'other-drama', platform: 'SHORT_DRAMA' },
        ],
      })),
      listCharactersByProject: vi.fn(async () => ({
        characters: [
          { id: 'c-1', name: '林见月', collectionId: 'current' },
          { id: 'c-2', name: '陆沉舟', collectionId: 'current' },
          { id: 'c-3', name: '本片未连线', collectionId: 'current' },
          { id: 'c-4', name: '其他电影角色', collectionId: 'other-film' },
          { id: 'c-5', name: '其他短剧角色', collectionId: 'other-drama' },
        ],
      })),
    });
    await mount(<GraphPane projectId="p-1" storyId={storyId} />);
    const tray = '[data-od-id="graph-unlinked-tray"]';
    expect(host.querySelector(tray)?.textContent).toContain('本片未连线');
    expect(host.querySelector(tray)?.textContent).not.toContain('其他电影角色');
    expect(host.querySelector(tray)?.textContent).not.toContain('其他短剧角色');

    await press(byText(host, '.rg-scope-seg button', '全项目'));
    expect(host.querySelector(tray)?.textContent).toContain('其他电影角色');
    expect(host.querySelector(tray)?.textContent).toContain('其他短剧角色');
    await press(byText(host, '.rg-scope-seg button', '本作品'));
    expect(host.querySelector(tray)?.textContent).not.toContain('其他电影角色');
  });

  it.each([false, true])(
    'never substitutes the project when the work is empty or unreadable (%s)',
    async (unavailable) => {
      const { storyId } = withRelations([
        relation('r1', 'c-1', '其他作品甲', 'c-2', '其他作品乙', '同盟', 'POSITIVE'),
      ]);
      const fail = async () => {
        throw new Error('unavailable');
      };
      Object.assign(window.hairuiboAPI, {
        listStoryCast: unavailable ? fail : vi.fn(async () => ({ records: [] })),
        listWorks: unavailable
          ? fail
          : vi.fn(async () => ({
              records: [{ storyId, collectionId: 'empty-work', category: 'MOVIE' }],
            })),
        listCharactersByProject: vi.fn(async () => ({
          characters: [
            { id: 'c-1', name: '其他作品甲', collectionId: 'other' },
            { id: 'c-2', name: '其他作品乙', collectionId: 'other' },
            { id: 'c-3', name: '其他作品未连线', collectionId: 'other' },
          ],
        })),
      });
      await mount(<GraphPane projectId="p-1" storyId={storyId} />);
      expect(byText(host, '.rg-scope-seg button', '本作品')?.getAttribute('aria-pressed')).toBe(
        'true',
      );
      expect(host.querySelectorAll('[data-node], [data-edge]')).toHaveLength(0);
      expect(
        (host.querySelector('[data-od-id="graph-add-relation"]') as HTMLButtonElement).disabled,
      ).toBe(true);
      expect(host.textContent).toContain(unavailable ? '无法读取本作品角色名单' : '还没有人物关系');

      await press(byText(host, '.rg-scope-seg button', '全项目'));
      expect(host.querySelector('[data-node="其他作品未连线"]')).not.toBeNull();
      expect(host.querySelectorAll('[data-edge]')).toHaveLength(1);
      await press(byText(host, '.rg-scope-seg button', '本作品'));
      expect(host.querySelectorAll('[data-node], [data-edge]')).toHaveLength(0);
    },
  );

  it('scopes characters by work cast vs whole project and toggles 1-hop vs 2-hop focus', async () => {
    const { storyId } = withRelations([
      relation('r1', 'c-1', '林见月', 'c-2', '陆沉舟', '同盟', 'POSITIVE'),
      relation('r2', 'c-2', '陆沉舟', 'c-3', '周叙', '师徒', 'POSITIVE'),
      relation('r3', 'c-3', '周叙', 'c-4', '陈望', '旧识', 'NEUTRAL'),
    ]);
    Object.assign(window.hairuiboAPI, {
      listStoryCast: vi.fn(async () => ({
        records: [
          { id: 'cast-1', storyId, characterId: 'c-1', name: '林见月', roleLabel: '主角' },
          { id: 'cast-2', storyId, characterId: 'c-2', name: '陆沉舟', roleLabel: '反派' },
        ],
      })),
    });
    await mount(<GraphPane projectId="p-1" storyId={storyId} />);
    // Default 本作品 scope excludes 陈望 & 周叙
    expect(host.querySelector('[data-node="陈望"]')).toBeNull();
    expect(host.querySelectorAll('[data-edge]')).toHaveLength(1);

    // Switch to 全项目 scope
    await press(byText(host, '.rg-scope-seg button', '全项目'));
    expect(host.querySelector('[data-node="陈望"]')).not.toBeNull();
    expect(host.querySelectorAll('[data-edge]')).toHaveLength(3);

    // 1-hop hides 周叙, 2-hop includes 周叙 while still dimming 陈望
    await press(host.querySelector('[data-node="林见月"]'));
    expect(host.querySelector('[data-node="周叙"]')?.classList.contains('dim')).toBe(true);
    await press(byText(host, '.rg-hop-toggle button', '2 跳'));
    expect(host.querySelector('[data-node="周叙"]')?.classList.contains('dim')).toBe(false);
    expect(host.querySelector('[data-node="陈望"]')?.classList.contains('dim')).toBe(true);
  });
});

describe('跳转修改 route', () => {
  it('stores the 大纲 tab and node for the work and names a route the 写作台 understands', async () => {
    const { fake, work } = fakeWithWork();
    const route = await openInWritingDesk('p-1', work.storyId, 'node-9');
    expect(fake.api.setWritingWorkspaceState).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: work.storyId,
      state: { tab: 'outline', nodeId: 'node-9' },
    });
    expect(workOfRoute(route)).toBe(work.storyId);
    expect(workOfRoute('map')).toBeNull();
    expect(workOfRoute(null)).toBeNull();
  });

  it('opens the 作品简介 (the page both entrances share) when asked for it', async () => {
    const { fake, work } = fakeWithWork();
    await openInWritingDesk('p-1', work.storyId, undefined, 'story');
    expect(fake.api.setWritingWorkspaceState).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: work.storyId,
      state: { tab: 'story' },
    });
  });
});
